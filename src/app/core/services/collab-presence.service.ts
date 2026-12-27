import { Injectable, signal } from '@angular/core';

export type CollabConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'synced';

export interface CollabPeer {
  clientId: number;
  name: string;
  color: string;
  isLocal?: boolean;
}

/**
 * Estado ultraligero de presencia colaborativa para la barra superior.
 * NO importa Yjs ni lib0 para mantener limpio el bundle inicial de arranque.
 */
@Injectable({ providedIn: 'root' })
export class CollabPresenceService {
  readonly activeNoteId = signal<string | null>(null);
  readonly status = signal<CollabConnectionStatus>('disconnected');
  readonly peers = signal<CollabPeer[]>([]);

  setSession(noteId: string, status: CollabConnectionStatus, peers: CollabPeer[]): void {
    this.activeNoteId.set(noteId);
    this.status.set(status);
    this.peers.set(peers);
  }

  updateStatus(noteId: string, status: CollabConnectionStatus): void {
    if (this.activeNoteId() && this.activeNoteId() !== noteId) return;
    this.activeNoteId.set(noteId);
    this.status.set(status);
  }

  updatePeers(noteId: string, peers: CollabPeer[]): void {
    if (this.activeNoteId() && this.activeNoteId() !== noteId) return;
    this.activeNoteId.set(noteId);
    this.peers.set(peers);
  }

  clearSession(noteId?: string): void {
    if (noteId && this.activeNoteId() && this.activeNoteId() !== noteId) return;
    this.activeNoteId.set(null);
    this.status.set('disconnected');
    this.peers.set([]);
  }
}
