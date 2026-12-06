import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import type { Note } from '../models/note.model';

export interface PendingOfflineSave {
  noteId: string;
  title: string;
  payload: Record<string, unknown>;
  updatedAt: number;
}

const DB_NAME = 'weave-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'pending_saves';

@Injectable({
  providedIn: 'root',
})
export class OfflineSyncService {
  readonly isOnline = signal<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  readonly pendingCount = signal<number>(0);
  readonly isSyncing = signal<boolean>(false);

  private readonly fallbackStore = new Map<string, PendingOfflineSave>();
  private flushHandler: ((entry: PendingOfflineSave) => Promise<void>) | null = null;
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor() {
    if (typeof window !== 'undefined') {
      const handleOnline = () => {
        this.isOnline.set(true);
        void this.flushPending();
      };
      const handleOffline = () => {
        this.isOnline.set(false);
      };
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
      inject(DestroyRef).onDestroy(() => {
        window.removeEventListener('online', handleOnline);
        window.removeEventListener('offline', handleOffline);
      });
    }
    void this.refreshCount();
  }

  registerFlushHandler(handler: (entry: PendingOfflineSave) => Promise<void>): void {
    this.flushHandler = handler;
  }

  async enqueue(note: Note): Promise<void> {
    const entry: PendingOfflineSave = {
      noteId: note._id,
      title: note.title || 'Untitled',
      payload: {
        title: note.title,
        lead: note.lead,
        space: note.space,
        docType: note.docType,
        docUrl: note.docUrl,
        docData: note.docData,
        tags: note.tags,
        isFavorite: Boolean(note.isFavorite),
        status: note.status ?? 'draft',
        blocks: note.blocks,
      },
      updatedAt: Date.now(),
    };

    const db = await this.openDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(entry);
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          this.fallbackStore.set(entry.noteId, entry);
          resolve();
        };
      });
    } else {
      this.fallbackStore.set(entry.noteId, entry);
    }
    await this.refreshCount();
  }

  async remove(noteId: string): Promise<void> {
    this.fallbackStore.delete(noteId);
    const db = await this.openDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(noteId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    await this.refreshCount();
  }

  async listPending(): Promise<PendingOfflineSave[]> {
    const db = await this.openDb();
    if (db) {
      const entries = await new Promise<PendingOfflineSave[]>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as PendingOfflineSave[]) ?? []);
        req.onerror = () => resolve(Array.from(this.fallbackStore.values()));
      });
      return entries.sort((a, b) => a.updatedAt - b.updatedAt);
    }
    return Array.from(this.fallbackStore.values()).sort((a, b) => a.updatedAt - b.updatedAt);
  }

  async flushPending(): Promise<number> {
    if (!this.isOnline() || !this.flushHandler || this.isSyncing()) return 0;
    const entries = await this.listPending();
    if (entries.length === 0) return 0;

    this.isSyncing.set(true);
    let synced = 0;
    try {
      for (const entry of entries) {
        if (!this.isOnline()) break;
        try {
          await this.flushHandler(entry);
          await this.remove(entry.noteId);
          synced++;
        } catch {
          break;
        }
      }
    } finally {
      this.isSyncing.set(false);
      await this.refreshCount();
    }
    return synced;
  }

  async clearAll(): Promise<void> {
    this.fallbackStore.clear();
    const db = await this.openDb();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
    this.pendingCount.set(0);
  }

  private async refreshCount(): Promise<void> {
    const items = await this.listPending();
    this.pendingCount.set(items.length);
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    if (this.dbPromise) return this.dbPromise;

    this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'noteId' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    return this.dbPromise;
  }
}
