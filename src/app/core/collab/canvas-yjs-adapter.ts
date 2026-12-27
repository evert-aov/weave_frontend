import * as Y from 'yjs';
import type {
  CanvasAppState,
  CanvasElement,
} from '../../editor/pure-canvas-editor/engine/canvas-model';
import type { CollabConnectionStatus, CollabPeer } from '../services/collab-presence.service';
import {
  CanvasAwarenessCursor,
  CanvasAwarenessDragBox,
  CollabAwarenessState,
  CollabSessionConfig,
} from './collab-types';
import { RafDirtyScheduler } from './raf-scheduler';
import { LOCAL_ORIGIN, YjsWsProvider } from './yjs-ws-provider';

export interface RemoteCanvasCursor extends CanvasAwarenessCursor {
  clientId: number;
  name: string;
  color: string;
}

export interface RemoteCanvasDragBox extends CanvasAwarenessDragBox {
  clientId: number;
  name: string;
  color: string;
}

export interface CanvasYjsAdapterCallbacks {
  onRemoteScene?: (elements: CanvasElement[], appState: Partial<CanvasAppState>) => void;
  onRemoteAwareness?: (
    cursors: RemoteCanvasCursor[],
    dragBoxes: RemoteCanvasDragBox[],
  ) => void;
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onSynced?: () => void;
}

const ELEMENT_KEYS: Array<keyof CanvasElement> = [
  'id',
  'type',
  'x',
  'y',
  'width',
  'height',
  'strokeColor',
  'backgroundColor',
  'strokeWidth',
  'strokeStyle',
  'opacity',
  'roughness',
  'roundness',
  'shapeKind',
  'points',
  'startBinding',
  'endBinding',
  'routing',
  'text',
  'fontSize',
  'fontFamily',
  'textAlign',
  'imageUrl',
  'naturalWidth',
  'naturalHeight',
  'isDeleted',
];

const APP_STATE_KEYS: Array<keyof CanvasAppState> = [
  'viewBackgroundColor',
  'paperMode',
  'layoutMode',
  'pageSize',
  'orientation',
];

/**
 * Adaptador Yjs para pizarra/elementos gráficos (Canvas).
 * Modela los objetos como `Y.Map<Y.Map>` indexado por `id`, donde cada figura guarda
 * sus propiedades geométricas/de estilo y `zIndex`.
 * Los bordes de arrastre y cursores viven exclusivamente en `awareness`.
 */
export class CanvasYjsAdapter {
  readonly ydoc: Y.Doc;
  readonly elementsMap: Y.Map<Y.Map<unknown>>;
  readonly appStateMap: Y.Map<unknown>;
  readonly provider: YjsWsProvider | null;
  readonly scheduler: RafDirtyScheduler;

  private pendingScene: { elements: CanvasElement[]; appState: Partial<CanvasAppState> } | null = null;
  private pendingAwareness: { cursors: RemoteCanvasCursor[]; dragBoxes: RemoteCanvasDragBox[] } | null = null;
  private lastCursorEmit = 0;
  private lastDragEmit = 0;
  private readonly callbacks: CanvasYjsAdapterCallbacks;

  constructor(
    config?: CollabSessionConfig,
    callbacks: CanvasYjsAdapterCallbacks = {},
    existingDoc?: Y.Doc,
  ) {
    this.ydoc = existingDoc ?? new Y.Doc();
    this.elementsMap = this.ydoc.getMap<Y.Map<unknown>>('elements');
    this.appStateMap = this.ydoc.getMap<unknown>('appState');
    this.callbacks = callbacks;

    this.scheduler = new RafDirtyScheduler((regions) => {
      if (regions.has('canvas') && this.pendingScene) {
        const scene = this.pendingScene;
        this.pendingScene = null;
        this.callbacks.onRemoteScene?.(scene.elements, scene.appState);
      }
      if (regions.has('awareness') && this.pendingAwareness) {
        const aw = this.pendingAwareness;
        this.pendingAwareness = null;
        this.callbacks.onRemoteAwareness?.(aw.cursors, aw.dragBoxes);
      }
    });

    this.elementsMap.observeDeep(this.handleRemoteUpdate);
    this.appStateMap.observe(this.handleRemoteUpdate);

    if (config) {
      this.provider = new YjsWsProvider(this.ydoc, config, {
        onStatusChange: callbacks.onStatusChange,
        onPeersChange: callbacks.onPeersChange,
        onSynced: callbacks.onSynced,
      });
      this.provider.awareness.on('change', this.handleAwarenessChange);
    } else {
      this.provider = null;
    }
  }

  private readonly handleRemoteUpdate = (_event: unknown, tx: Y.Transaction): void => {
    if (tx.origin === LOCAL_ORIGIN) return;
    this.pendingScene = {
      elements: this.readElements(),
      appState: this.readAppState(),
    };
    this.scheduler.markDirty('canvas');
  };

  private readonly handleAwarenessChange = (): void => {
    if (!this.provider) return;
    const cursors: RemoteCanvasCursor[] = [];
    const dragBoxes: RemoteCanvasDragBox[] = [];
    this.provider.awareness.getStates().forEach((raw, clientId) => {
      if (clientId === this.ydoc.clientID) return;
      const state = raw as CollabAwarenessState;
      const name = state?.user?.name;
      if (!name) return;
      const color = state.user?.color || '#2563eb';
      if (state.canvasCursor) {
        cursors.push({ clientId, name, color, ...state.canvasCursor });
      }
      if (state.canvasDragBox) {
        dragBoxes.push({ clientId, name, color, ...state.canvasDragBox });
      }
    });
    this.pendingAwareness = { cursors, dragBoxes };
    this.scheduler.markDirty('awareness');
  };

  pushElements(elements: readonly CanvasElement[], appState?: Partial<CanvasAppState>): void {
    this.ydoc.transact(() => {
      const nextIds = new Set(elements.map((e) => e.id));
      for (const existingId of Array.from(this.elementsMap.keys())) {
        if (!nextIds.has(existingId)) {
          this.elementsMap.delete(existingId);
        }
      }

      elements.forEach((el, index) => {
        let yEl = this.elementsMap.get(el.id);
        if (!yEl) {
          yEl = new Y.Map<unknown>();
          this.elementsMap.set(el.id, yEl);
        }
        if (yEl.get('zIndex') !== index) {
          yEl.set('zIndex', index);
        }
        for (const key of ELEMENT_KEYS) {
          const val = el[key];
          const prev = yEl.get(key);
          if (val === undefined) {
            if (yEl.has(key)) yEl.delete(key);
          } else if (typeof val === 'object' && val !== null) {
            if (JSON.stringify(prev) !== JSON.stringify(val)) {
              yEl.set(key, structuredClone(val));
            }
          } else if (prev !== val) {
            yEl.set(key, val);
          }
        }
      });

      if (appState) {
        for (const key of APP_STATE_KEYS) {
          const val = appState[key];
          if (val !== undefined && this.appStateMap.get(key) !== val) {
            this.appStateMap.set(key, val);
          }
        }
      }
    }, LOCAL_ORIGIN);
  }

  readElements(): CanvasElement[] {
    const entries: Array<{ zIndex: number; element: CanvasElement }> = [];
    this.elementsMap.forEach((yEl) => {
      if (!(yEl instanceof Y.Map)) return;
      const obj: Record<string, unknown> = {};
      for (const key of ELEMENT_KEYS) {
        if (yEl.has(key)) obj[key] = structuredClone(yEl.get(key));
      }
      if (!obj['id'] || !obj['type']) return;
      entries.push({
        zIndex: Number(yEl.get('zIndex') ?? 0),
        element: obj as unknown as CanvasElement,
      });
    });
    entries.sort((a, b) => a.zIndex - b.zIndex);
    return entries.map((e) => e.element);
  }

  readAppState(): Partial<CanvasAppState> {
    const state: Partial<CanvasAppState> = {};
    for (const key of APP_STATE_KEYS) {
      if (this.appStateMap.has(key)) {
        (state as Record<string, unknown>)[key] = this.appStateMap.get(key);
      }
    }
    return state;
  }

  setLocalCursor(cursor: CanvasAwarenessCursor | null): void {
    if (!this.provider) return;
    const now = Date.now();
    if (cursor && now - this.lastCursorEmit < 30) return;
    this.lastCursorEmit = now;
    this.provider.awareness.setLocalStateField('canvasCursor', cursor);
  }

  /**
   * Publica el bounding box de arrastre SOLO en awareness (efímero, fuera del Y.Doc/UndoManager).
   */
  setLocalDragBox(box: CanvasAwarenessDragBox | null): void {
    if (!this.provider) return;
    const now = Date.now();
    if (box && now - this.lastDragEmit < 30) return;
    this.lastDragEmit = now;
    this.provider.awareness.setLocalStateField('canvasDragBox', box);
  }

  destroy(): void {
    this.elementsMap.unobserveDeep(this.handleRemoteUpdate);
    this.appStateMap.unobserve(this.handleRemoteUpdate);
    if (this.provider) {
      this.provider.awareness.off('change', this.handleAwarenessChange);
      this.provider.destroy();
    }
    this.scheduler.destroy();
    this.ydoc.destroy();
  }
}
