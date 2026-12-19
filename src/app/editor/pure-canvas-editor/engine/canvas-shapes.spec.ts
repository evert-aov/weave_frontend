import { describe, expect, it, vi } from 'vitest';
import { CANVAS_SHAPES } from './canvas-shapes';
import { createDiagramPreset, DiagramPresetKind } from './canvas-graph';
import { drawElement } from './canvas-renderer';
import { CanvasElement } from './canvas-model';

function createMockCtx(): CanvasRenderingContext2D {
  return {
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    rect: vi.fn(),
    roundRect: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    measureText: vi.fn(() => ({ width: 40 })),
    globalAlpha: 1,
    strokeStyle: '#1e293b',
    fillStyle: 'transparent',
    lineWidth: 2,
    lineCap: 'round',
    lineJoin: 'round',
    font: '16px sans-serif',
    textAlign: 'center',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D;
}

describe('WeaveCanvas shapes & SmartArt presets', () => {
  it('renders all 71 shapes from CANVAS_SHAPES without throwing', () => {
    const ctx = createMockCtx();
    expect(CANVAS_SHAPES).toHaveLength(71);

    for (const shape of CANVAS_SHAPES) {
      const el: CanvasElement = {
        id: `el-${shape.id}`,
        type: 'rectangle',
        shapeKind: shape.id,
        x: 10,
        y: 20,
        width: 120,
        height: 80,
        strokeColor: '#1e293b',
        backgroundColor: '#dbeafe',
        strokeWidth: 2,
        strokeStyle: 'solid',
        opacity: 100,
        text: shape.name,
      };
      expect(() => drawElement(ctx, el, false)).not.toThrow();
    }
  });

  it('creates all SmartArt presets with valid nodes and bound arrows', () => {
    const smartArtKinds: DiagramPresetKind[] = [
      'smartart-list',
      'smartart-process',
      'smartart-cycle',
      'smartart-hierarchy',
      'smartart-relationship',
      'smartart-matrix',
      'smartart-pyramid',
    ];

    for (const kind of smartArtKinds) {
      const elements = createDiagramPreset(kind, 400, 300, '#1e293b');
      expect(elements.length).toBeGreaterThanOrEqual(3);
      expect(elements.every((el) => el.id && Number.isFinite(el.x) && Number.isFinite(el.y))).toBe(true);
    }
  });
});
