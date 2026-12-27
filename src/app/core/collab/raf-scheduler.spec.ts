import { describe, expect, it, vi } from 'vitest';
import { RafDirtyScheduler } from './raf-scheduler';

describe('RafDirtyScheduler', () => {
  it('coalesces 20 synchronous markDirty calls into a single RAF flush', () => {
    let scheduledCb: FrameRequestCallback | null = null;
    const origRaf = globalThis.requestAnimationFrame;
    const origCancel = globalThis.cancelAnimationFrame;

    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      scheduledCb = cb;
      return 1;
    });
    globalThis.cancelAnimationFrame = vi.fn();

    try {
      const flushed: string[][] = [];
      const scheduler = new RafDirtyScheduler((regions) => {
        flushed.push(Array.from(regions));
      });

      for (let i = 0; i < 20; i++) {
        scheduler.markDirty(i % 2 === 0 ? 'doc' : 'awareness');
      }

      expect(scheduler.isDirty).toBe(true);
      expect(flushed.length).toBe(0);
      expect(globalThis.requestAnimationFrame).toHaveBeenCalledTimes(1);

      scheduledCb!(16.6);

      expect(scheduler.isDirty).toBe(false);
      expect(flushed.length).toBe(1);
      expect(flushed[0].sort()).toEqual(['awareness', 'doc']);

      scheduler.destroy();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
      globalThis.cancelAnimationFrame = origCancel;
    }
  });
});
