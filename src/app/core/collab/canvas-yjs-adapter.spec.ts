import * as Y from 'yjs';
import { describe, expect, it, vi } from 'vitest';
import type { CanvasElement } from '../../editor/pure-canvas-editor/engine/canvas-model';
import { CanvasYjsAdapter } from './canvas-yjs-adapter';

function connectPair(a: Y.Doc, b: Y.Doc): void {
  a.on('update', (update, origin) => {
    if (origin !== 'pair') Y.applyUpdate(b, update, 'pair');
  });
  b.on('update', (update, origin) => {
    if (origin !== 'pair') Y.applyUpdate(a, update, 'pair');
  });
}

describe('CanvasYjsAdapter', () => {
  it('syncs elements as Y.Map<Y.Map> keyed by id with zIndex ordering', () => {
    const d1 = new Y.Doc();
    const d2 = new Y.Doc();
    connectPair(d1, d2);

    const a1 = new CanvasYjsAdapter(undefined, {}, d1);
    const a2 = new CanvasYjsAdapter(undefined, {}, d2);

    const els: CanvasElement[] = [
      {
        id: 'el-rect',
        type: 'rectangle',
        x: 10,
        y: 20,
        width: 120,
        height: 80,
        strokeColor: '#1e293b',
        backgroundColor: '#dbeafe',
        strokeWidth: 2,
        strokeStyle: 'solid',
        opacity: 100,
      },
      {
        id: 'el-ellipse',
        type: 'ellipse',
        x: 200,
        y: 50,
        width: 90,
        height: 90,
        strokeColor: '#dc2626',
        backgroundColor: 'transparent',
        strokeWidth: 3,
        strokeStyle: 'dashed',
        opacity: 80,
      },
    ];

    a1.pushElements(els, { paperMode: 'grid' });

    expect(a1.elementsMap.get('el-rect')).toBeInstanceOf(Y.Map);
    expect(a1.elementsMap.get('el-rect')?.get('zIndex')).toBe(0);
    expect(a1.elementsMap.get('el-ellipse')?.get('zIndex')).toBe(1);

    const remoteEls = a2.readElements();
    expect(remoteEls.map((e) => e.id)).toEqual(['el-rect', 'el-ellipse']);
    expect(remoteEls[1].strokeColor).toBe('#dc2626');
    expect(a2.readAppState().paperMode).toBe('grid');

    // Reordenar zIndex
    a1.pushElements([els[1], els[0]]);
    expect(a2.readElements().map((e) => e.id)).toEqual(['el-ellipse', 'el-rect']);

    a1.destroy();
    a2.destroy();
  });

  it('keeps drag bounding boxes purely in awareness without emitting Y.Doc updates', () => {
    const d1 = new Y.Doc();
    const updateSpy = vi.fn();
    d1.on('update', updateSpy);

    const adapter = new CanvasYjsAdapter(
      { noteId: 'note-1', userName: 'Ana', readOnly: false },
      {},
      d1,
    );

    adapter.setLocalDragBox({
      x: 50,
      y: 60,
      width: 140,
      height: 90,
      elementIds: ['el-rect'],
    });

    expect(updateSpy).not.toHaveBeenCalled();
    const localAwareness = adapter.provider?.awareness.getLocalState() as {
      canvasDragBox?: { x: number; y: number; width: number; height: number };
    };
    expect(localAwareness?.canvasDragBox).toEqual({
      x: 50,
      y: 60,
      width: 140,
      height: 90,
      elementIds: ['el-rect'],
    });

    adapter.destroy();
  });
});
