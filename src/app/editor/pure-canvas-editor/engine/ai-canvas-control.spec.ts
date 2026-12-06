import { describe, expect, it } from 'vitest';
import {
  applyCanvasOperations,
  buildCanvasControlSummary,
  parseCanvasControlOperations,
} from './ai-canvas-control';
import { normalizeCanvasScene } from './canvas-model';

describe('ai-canvas-control', () => {
  it('builds summary, parses operations, and mutates canvas scene cleanly', () => {
    const initial = normalizeCanvasScene({});
    const summaryRaw = buildCanvasControlSummary(initial);
    const parsedSummary = JSON.parse(summaryRaw);
    expect(parsedSummary.engine).toBe('weave-canvas');
    expect(parsedSummary.elementCount).toBe(0);

    const ops = parseCanvasControlOperations(
      JSON.stringify({
        operations: [
          {
            type: 'addElements',
            elements: [
              { id: 'box-1', type: 'rectangle', x: 80, y: 100, width: 180, height: 80, text: 'Cliente' },
              { id: 'box-2', type: 'sticky', x: 360, y: 100, text: 'Nota adhesiva' },
            ],
          },
          {
            type: 'connectElements',
            connections: [{ fromId: 'box-1', toId: 'box-2', label: 'HTTP' }],
          },
          {
            type: 'updateElements',
            updates: [{ id: 'box-1', text: 'Cliente Web', fillColor: '#dbeafe' }],
          },
        ],
      }),
    );

    const next = applyCanvasOperations(initial, ops);
    expect(next.elements.length).toBe(3);

    const box1 = next.elements.find((el) => el.id === 'box-1')!;
    const sticky = next.elements.find((el) => el.id === 'box-2')!;
    const arrow = next.elements.find((el) => el.type === 'arrow')!;

    expect(box1.text).toBe('Cliente Web');
    expect(box1.backgroundColor).toBe('#dbeafe');
    expect(sticky.type).toBe('rectangle');
    expect(sticky.backgroundColor).toBe('#fef08a');
    expect(arrow.startBinding?.elementId).toBe('box-1');
    expect(arrow.endBinding?.elementId).toBe('box-2');
    expect(arrow.text).toBe('HTTP');

    const afterDelete = applyCanvasOperations(next, [{ type: 'deleteElements', ids: ['box-2'] }]);
    expect(afterDelete.elements.some((el) => el.id === 'box-2')).toBe(false);

    const cleared = applyCanvasOperations(afterDelete, [{ type: 'clearCanvas' }]);
    expect(cleared.elements).toEqual([]);
  });

  it('rejects malformed JSON payloads for canvas:control', () => {
    expect(() => parseCanvasControlOperations('no es json')).toThrow();
    expect(() => parseCanvasControlOperations('{"foo":1}')).toThrow();
  });
});
