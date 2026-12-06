import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflineSyncService } from './offline-sync.service';
import { Note } from '../models/note.model';

describe('OfflineSyncService', () => {
  let service: OfflineSyncService;

  const sampleNote: Note = {
    _id: 'n-off-1',
    userId: 'u1',
    title: 'Offline Draft',
    space: 'Research',
    docType: 'block',
    tags: ['local'],
    isFavorite: true,
    status: 'draft',
    blocks: [{ id: 'b1', type: 'text', order: 0, content: { html: '<p>Saved offline</p>' } }],
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [OfflineSyncService] });
    service = TestBed.inject(OfflineSyncService);
    await service.clearAll();
  });

  it('queues edits locally and flushes them in order when online', async () => {
    const flushedIds: string[] = [];
    service.registerFlushHandler(async (entry) => {
      flushedIds.push(entry.noteId);
    });

    await service.enqueue(sampleNote);
    expect(service.pendingCount()).toBe(1);

    const pending = await service.listPending();
    expect(pending[0].title).toBe('Offline Draft');
    expect(pending[0].payload['isFavorite']).toBe(true);

    service.isOnline.set(true);
    const synced = await service.flushPending();
    expect(synced).toBe(1);
    expect(flushedIds).toEqual(['n-off-1']);
    expect(service.pendingCount()).toBe(0);
  });

  it('retains queued saves if flush handler fails', async () => {
    service.registerFlushHandler(vi.fn().mockRejectedValue(new Error('Network down')));
    await service.enqueue(sampleNote);
    service.isOnline.set(true);

    const synced = await service.flushPending();
    expect(synced).toBe(0);
    expect(service.pendingCount()).toBe(1);
  });
});
