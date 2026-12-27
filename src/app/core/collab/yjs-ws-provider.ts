import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import { environment } from '../../../environments/environment';
import type { CollabConnectionStatus, CollabPeer } from '../services/collab-presence.service';
import { CollabAwarenessState, CollabSessionConfig, pickUserColor } from './collab-types';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const RECONNECT_MIN_MS = 600;
const RECONNECT_MAX_MS = 8000;
const COLLAB_WS_SUBPROTOCOL = 'weave-yjs-v1';

export const REMOTE_ORIGIN = 'yjs-ws-remote';
export const LOCAL_ORIGIN = 'yjs-local';

export interface YjsWsProviderCallbacks {
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onSynced?: () => void;
}

export function buildCollabWsUrl(
  config: Pick<CollabSessionConfig, 'noteId' | 'authToken' | 'getAuthToken' | 'shareToken'>,
): string {
  const base = environment.serverBaseUrl?.replace(/\/+$/, '');
  let wsBase: string;
  if (base) {
    wsBase = base.replace(/^http/i, (m) => (m.toLowerCase() === 'https' ? 'wss' : 'ws'));
  } else if (typeof window !== 'undefined') {
    const isLocalDevProxy =
      !environment.production &&
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
      window.location.port === '5000';
    if (isLocalDevProxy) {
      // Conectar directo a 127.0.0.1:5001 en dev (evita EPIPE del proxy y squatting IPv6 en [::1], S-04).
      wsBase = 'ws://127.0.0.1:5001';
    } else {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      wsBase = `${proto}//${window.location.host}`;
    }
  } else {
    wsBase = 'ws://127.0.0.1:5001';
  }
  // M-02: No exponer tokens JWT ni shareTokens en la URL del WebSocket.
  return `${wsBase}/ws/collab/${encodeURIComponent(config.noteId)}`;
}

export function buildCollabWsProtocols(
  config: Pick<CollabSessionConfig, 'authToken' | 'getAuthToken' | 'shareToken'>,
): string[] {
  const resolvedToken = config.getAuthToken?.() ?? config.authToken;
  if (resolvedToken) {
    return [COLLAB_WS_SUBPROTOCOL, `weave-bearer.${resolvedToken}`];
  }
  if (config.shareToken) {
    return [COLLAB_WS_SUBPROTOCOL, `weave-share.${config.shareToken}`];
  }
  return [COLLAB_WS_SUBPROTOCOL];
}

/**
 * Proveedor WebSocket binario puro compatible con el protocolo de y-websocket.
 * Envía y recibe `Uint8Array` (sync + awareness) sin serialización JSON intermedia.
 */
export class YjsWsProvider {
  readonly awareness: awarenessProtocol.Awareness;
  readonly whenSynced: Promise<void>;
  synced = false;

  private ws: WebSocket | null = null;
  private destroyed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private resolveSynced: (() => void) | null = null;
  private readonly color: string;

  constructor(
    readonly doc: Y.Doc,
    private readonly config: CollabSessionConfig,
    private readonly callbacks: YjsWsProviderCallbacks = {},
  ) {
    this.awareness = new awarenessProtocol.Awareness(doc);
    this.color = pickUserColor(`${config.userName}-${doc.clientID}`);
    this.whenSynced = new Promise<void>((resolve) => {
      this.resolveSynced = resolve;
    });

    this.awareness.setLocalStateField('user', {
      name: config.userName || 'Usuario',
      color: this.color,
    });

    this.doc.on('update', this.handleDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
    this.awareness.on('change', this.emitPeers);
    this.emitPeers();

    if (typeof WebSocket !== 'undefined') {
      this.connect();
    }
  }

  private readonly handleDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === REMOTE_ORIGIN || this.config.readOnly) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MESSAGE_SYNC);
    syncProtocol.writeUpdate(enc, update);
    this.sendBinary(encoding.toUint8Array(enc));
  };

  private readonly handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin === REMOTE_ORIGIN) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const changed = added.concat(updated, removed);
    if (changed.length === 0) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      enc,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, changed),
    );
    this.sendBinary(encoding.toUint8Array(enc));
  };

  private readonly emitPeers = (): void => {
    if (!this.callbacks.onPeersChange) return;
    const peers: CollabPeer[] = [];
    this.awareness.getStates().forEach((raw, clientId) => {
      const state = raw as CollabAwarenessState;
      if (!state?.user?.name) return;
      peers.push({
        clientId,
        name: state.user.name,
        color: state.user.color || pickUserColor(String(clientId)),
        isLocal: clientId === this.doc.clientID,
      });
    });
    this.callbacks.onPeersChange(peers);
  };

  private connect(): void {
    if (this.destroyed) return;
    const liveToken = this.config.getAuthToken?.() ?? this.config.authToken;
    if (!liveToken && !this.config.shareToken) return;

    this.callbacks.onStatusChange?.('connecting');
    try {
      const ws = new WebSocket(buildCollabWsUrl(this.config), buildCollabWsProtocols(this.config));
      ws.binaryType = 'arraybuffer';
      this.ws = ws;

      ws.onopen = () => {
        if (this.destroyed || this.ws !== ws) return;
        this.reconnectAttempts = 0;
        this.callbacks.onStatusChange?.('connected');

        const syncEnc = encoding.createEncoder();
        encoding.writeVarUint(syncEnc, MESSAGE_SYNC);
        syncProtocol.writeSyncStep1(syncEnc, this.doc);
        this.sendBinary(encoding.toUint8Array(syncEnc));

        const awEnc = encoding.createEncoder();
        encoding.writeVarUint(awEnc, MESSAGE_AWARENESS);
        encoding.writeVarUint8Array(
          awEnc,
          awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
        );
        this.sendBinary(encoding.toUint8Array(awEnc));
      };

      ws.onmessage = (event: MessageEvent) => {
        if (this.destroyed || this.ws !== ws) return;
        if (!(event.data instanceof ArrayBuffer)) return;
        this.handleIncomingFrame(new Uint8Array(event.data));
      };

      ws.onclose = () => {
        if (this.ws === ws) this.ws = null;
        if (this.destroyed) return;
        this.callbacks.onStatusChange?.('disconnected');
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        if (this.ws === ws) {
          ws.close();
        }
      };
    } catch {
      this.callbacks.onStatusChange?.('disconnected');
      this.scheduleReconnect();
    }
  }

  private handleIncomingFrame(bytes: Uint8Array): void {
    if (bytes.byteLength === 0) return;
    try {
      const dec = decoding.createDecoder(bytes);
      const messageType = decoding.readVarUint(dec);

      if (messageType === MESSAGE_SYNC) {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MESSAGE_SYNC);
        const syncType = syncProtocol.readSyncMessage(dec, enc, this.doc, REMOTE_ORIGIN);
        if (encoding.length(enc) > 1 && !this.config.readOnly) {
          this.sendBinary(encoding.toUint8Array(enc));
        }
        if (syncType === syncProtocol.messageYjsSyncStep2 && !this.synced) {
          this.synced = true;
          this.callbacks.onStatusChange?.('synced');
          this.callbacks.onSynced?.();
          this.resolveSynced?.();
          this.resolveSynced = null;
        }
        return;
      }

      if (messageType === MESSAGE_AWARENESS) {
        const update = decoding.readVarUint8Array(dec);
        awarenessProtocol.applyAwarenessUpdate(this.awareness, update, REMOTE_ORIGIN);
      }
    } catch {
      // Ignora frames binarios truncados o inválidos sin interrumpir la sesión.
    }
  }

  private sendBinary(frame: Uint8Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(frame as Uint8Array<ArrayBuffer>);
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    const delay = Math.min(
      RECONNECT_MAX_MS,
      RECONNECT_MIN_MS * Math.pow(1.6, this.reconnectAttempts),
    );
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.doc.off('update', this.handleDocUpdate);
    this.awareness.off('update', this.handleAwarenessUpdate);
    this.awareness.off('change', this.emitPeers);
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], LOCAL_ORIGIN);
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onclose = null;
      this.ws.onerror = null;
      this.ws.close();
      this.ws = null;
    }
    this.awareness.destroy();
    this.callbacks.onStatusChange?.('disconnected');
    this.callbacks.onPeersChange?.([]);
  }
}
