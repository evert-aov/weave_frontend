import {
  CanvasElement,
  CanvasElementType,
  CanvasSceneData,
  cloneElements,
  createCanvasId,
  normalizeCanvasScene,
} from './canvas-model';
import {
  computeConnectorPoints,
  getShapeAnchor,
  isConnectableShape,
  syncBoundArrows,
} from './canvas-graph';

export interface CanvasAiElementSpec {
  id?: string;
  type: CanvasElementType | 'sticky';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  text?: string;
  strokeColor?: string;
  fillColor?: string;
  backgroundColor?: string;
  strokeWidth?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  fontSize?: number;
  opacity?: number;
  roundness?: number;
  routing?: 'straight' | 'curved' | 'elbow';
  startId?: string;
  endId?: string;
  points?: [number, number][];
}

export type CanvasAiOperation =
  | { type: 'clearCanvas' }
  | { type: 'addElements'; elements: CanvasAiElementSpec[] }
  | {
      type: 'updateElements';
      updates: Array<Partial<CanvasAiElementSpec> & { id: string }>;
    }
  | { type: 'deleteElements'; ids: string[] }
  | {
      type: 'connectElements';
      connections: Array<{
        fromId: string;
        toId: string;
        id?: string;
        label?: string;
        strokeColor?: string;
        routing?: 'straight' | 'curved' | 'elbow';
      }>;
    };

export function buildCanvasControlSummary(rawScene: unknown): string {
  const scene = normalizeCanvasScene(rawScene);
  const summary = {
    engine: 'weave-canvas',
    layoutMode: scene.appState.layoutMode || 'infinite',
    elementCount: scene.elements.length,
    elements: scene.elements.slice(0, 250).map((el) => ({
      id: el.id,
      type: el.type,
      x: Math.round(el.x),
      y: Math.round(el.y),
      width: Math.round(el.width),
      height: Math.round(el.height),
      strokeColor: el.strokeColor,
      fillColor: el.backgroundColor,
      ...(el.text ? { text: el.text } : {}),
      ...(el.fontSize ? { fontSize: el.fontSize } : {}),
      ...(el.startBinding?.elementId ? { startId: el.startBinding.elementId } : {}),
      ...(el.endBinding?.elementId ? { endId: el.endBinding.elementId } : {}),
      ...(el.routing ? { routing: el.routing } : {}),
    })),
  };
  return JSON.stringify(summary);
}

export function parseCanvasControlOperations(rawAfter: string): CanvasAiOperation[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawAfter);
  } catch {
    throw new Error('La respuesta de IA para la pizarra no contiene JSON válido.');
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { operations?: unknown }).operations)) {
    throw new Error('El JSON de canvas:control debe incluir un arreglo "operations".');
  }
  return (parsed as { operations: CanvasAiOperation[] }).operations;
}

const DIRECT_TYPES = new Set<CanvasElementType>([
  'rectangle',
  'diamond',
  'ellipse',
  'arrow',
  'line',
  'text',
  'freedraw',
  'image',
]);

function normalizeSpecToElement(
  spec: CanvasAiElementSpec,
  existingById: Map<string, CanvasElement>,
): CanvasElement {
  const isSticky = spec.type === 'sticky';
  const resolvedType: CanvasElementType = isSticky
    ? 'rectangle'
    : DIRECT_TYPES.has(spec.type as CanvasElementType)
      ? (spec.type as CanvasElementType)
      : 'rectangle';

  const id = typeof spec.id === 'string' && spec.id.trim() ? spec.id.trim() : createCanvasId();
  const x = typeof spec.x === 'number' && Number.isFinite(spec.x) ? spec.x : 120;
  const y = typeof spec.y === 'number' && Number.isFinite(spec.y) ? spec.y : 120;
  const defaultWidth = resolvedType === 'text' ? 220 : isSticky ? 180 : 200;
  const defaultHeight = resolvedType === 'text' ? 48 : isSticky ? 140 : 88;
  const width = typeof spec.width === 'number' && Number.isFinite(spec.width) ? spec.width : defaultWidth;
  const height = typeof spec.height === 'number' && Number.isFinite(spec.height) ? spec.height : defaultHeight;

  const strokeColor =
    typeof spec.strokeColor === 'string' && spec.strokeColor.trim()
      ? spec.strokeColor.trim()
      : isSticky
        ? '#eab308'
        : '#1e293b';
  const backgroundColor =
    typeof spec.fillColor === 'string' && spec.fillColor.trim()
      ? spec.fillColor.trim()
      : typeof spec.backgroundColor === 'string' && spec.backgroundColor.trim()
        ? spec.backgroundColor.trim()
        : isSticky
          ? '#fef08a'
          : resolvedType === 'text'
            ? 'transparent'
            : '#f8fafc';

  const base: CanvasElement = {
    id,
    type: resolvedType,
    x,
    y,
    width,
    height,
    strokeColor,
    backgroundColor,
    strokeWidth: typeof spec.strokeWidth === 'number' ? spec.strokeWidth : resolvedType === 'text' ? 1 : 2,
    strokeStyle: spec.strokeStyle === 'dashed' || spec.strokeStyle === 'dotted' ? spec.strokeStyle : 'solid',
    opacity: typeof spec.opacity === 'number' ? Math.max(5, Math.min(100, spec.opacity)) : 100,
    roundness: typeof spec.roundness === 'number' ? spec.roundness : resolvedType === 'rectangle' ? 8 : 0,
    fontSize: typeof spec.fontSize === 'number' && spec.fontSize > 0 ? spec.fontSize : 16,
    textAlign: 'center',
    ...(typeof spec.text === 'string' ? { text: spec.text } : {}),
  };

  if (resolvedType === 'arrow' || resolvedType === 'line') {
    const startEl = spec.startId ? existingById.get(spec.startId) : undefined;
    const endEl = spec.endId ? existingById.get(spec.endId) : undefined;
    const routing = spec.routing || 'elbow';
    if (startEl && endEl && isConnectableShape(startEl) && isConnectableShape(endEl)) {
      const startCx = startEl.x + startEl.width / 2;
      const startCy = startEl.y + startEl.height / 2;
      const endCx = endEl.x + endEl.width / 2;
      const endCy = endEl.y + endEl.height / 2;
      const startAnchor = getShapeAnchor(startEl, endCx, endCy);
      const endAnchor = getShapeAnchor(endEl, startCx, startCy);
      base.x = startAnchor.x;
      base.y = startAnchor.y;
      base.routing = routing;
      base.startBinding = { elementId: startEl.id };
      base.endBinding = { elementId: endEl.id };
      base.points = computeConnectorPoints(
        startAnchor.x,
        startAnchor.y,
        endAnchor.x,
        endAnchor.y,
        routing,
        startAnchor.side,
        endAnchor.side,
      );
      base.width = Math.abs(endAnchor.x - startAnchor.x);
      base.height = Math.abs(endAnchor.y - startAnchor.y);
    } else if (Array.isArray(spec.points) && spec.points.length >= 2) {
      base.points = spec.points;
      base.routing = routing;
    } else {
      base.points = [
        [0, 0],
        [Math.max(40, width), height],
      ];
      base.routing = routing;
    }
  }

  return base;
}

export function applyCanvasOperations(
  rawScene: unknown,
  operations: CanvasAiOperation[],
): CanvasSceneData {
  const baseScene = normalizeCanvasScene(rawScene);
  let elements = cloneElements(baseScene.elements);

  const rebuildIndex = () => new Map(elements.map((el) => [el.id, el]));

  for (const op of operations) {
    if (!op || typeof op !== 'object') continue;
    switch (op.type) {
      case 'clearCanvas': {
        elements = [];
        break;
      }
      case 'addElements': {
        if (!Array.isArray(op.elements)) break;
        const byId = rebuildIndex();
        for (const spec of op.elements) {
          if (!spec || typeof spec !== 'object') continue;
          const next = normalizeSpecToElement(spec, byId);
          byId.set(next.id, next);
          elements.push(next);
        }
        break;
      }
      case 'updateElements': {
        if (!Array.isArray(op.updates)) break;
        const updatesMap = new Map(
          op.updates.filter((u) => u && typeof u.id === 'string').map((u) => [u.id, u]),
        );
        elements = elements.map((el) => {
          const patch = updatesMap.get(el.id);
          if (!patch) return el;
          const fillColor =
            typeof patch.fillColor === 'string'
              ? patch.fillColor
              : typeof patch.backgroundColor === 'string'
                ? patch.backgroundColor
                : el.backgroundColor;
          return {
            ...el,
            ...(typeof patch.x === 'number' ? { x: patch.x } : {}),
            ...(typeof patch.y === 'number' ? { y: patch.y } : {}),
            ...(typeof patch.width === 'number' ? { width: patch.width } : {}),
            ...(typeof patch.height === 'number' ? { height: patch.height } : {}),
            ...(typeof patch.text === 'string' ? { text: patch.text } : {}),
            ...(typeof patch.strokeColor === 'string' ? { strokeColor: patch.strokeColor } : {}),
            backgroundColor: fillColor,
            ...(typeof patch.fontSize === 'number' ? { fontSize: patch.fontSize } : {}),
            ...(typeof patch.opacity === 'number' ? { opacity: Math.max(5, Math.min(100, patch.opacity)) } : {}),
            ...(typeof patch.roundness === 'number' ? { roundness: patch.roundness } : {}),
          };
        });
        break;
      }
      case 'deleteElements': {
        if (!Array.isArray(op.ids)) break;
        const dropIds = new Set(op.ids);
        elements = elements.filter((el) => !dropIds.has(el.id));
        break;
      }
      case 'connectElements': {
        if (!Array.isArray(op.connections)) break;
        const byId = rebuildIndex();
        for (const conn of op.connections) {
          if (!conn?.fromId || !conn?.toId) continue;
          const arrow = normalizeSpecToElement(
            {
              id: conn.id,
              type: 'arrow',
              startId: conn.fromId,
              endId: conn.toId,
              text: conn.label,
              strokeColor: conn.strokeColor || '#334155',
              routing: conn.routing || 'elbow',
            },
            byId,
          );
          byId.set(arrow.id, arrow);
          elements.push(arrow);
        }
        break;
      }
    }
  }

  return {
    ...baseScene,
    elements: syncBoundArrows(elements),
  };
}
