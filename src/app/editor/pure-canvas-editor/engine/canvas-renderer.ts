import {
  CanvasBounds,
  CanvasElement,
  CanvasLayoutMode,
  CanvasPaperMode,
  getElementBounds,
  getElementsBounds,
} from './canvas-model';
import { BranchDirection, isConnectableShape } from './canvas-graph';
import { drawCanvasShape } from './canvas-shapes';
import { environment } from '../../../../environments/environment';

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface ImageCacheEntry {
  img: HTMLImageElement;
  status: 'loading' | 'loaded' | 'error';
  listeners: Set<() => void>;
}

const imageCache = new Map<string, ImageCacheEntry>();

export function resolveCanvasImageUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (/^(data:|blob:|https?:\/\/)/i.test(trimmed)) return trimmed;
  const base = environment.serverBaseUrl?.replace(/\/+$/, '') || '';
  if (!base) return trimmed;
  return `${base}${trimmed.startsWith('/') ? trimmed : '/' + trimmed}`;
}

export function registerCachedCanvasImage(url: string, img: HTMLImageElement): void {
  const src = resolveCanvasImageUrl(url);
  if (!src || !img.complete || img.naturalWidth <= 0) return;
  imageCache.set(src, { img, status: 'loaded', listeners: new Set() });
}

function getCachedCanvasImage(url: string, onLoad?: () => void): ImageCacheEntry | null {
  const src = resolveCanvasImageUrl(url);
  if (!src) return null;
  const existing = imageCache.get(src);
  if (existing) {
    if (existing.status === 'loading' && onLoad) {
      existing.listeners.add(onLoad);
    }
    return existing;
  }

  const isRemoteHttp = /^https?:\/\//i.test(src);
  const entry: ImageCacheEntry = {
    img: new Image(),
    status: 'loading',
    listeners: new Set(onLoad ? [onLoad] : []),
  };
  imageCache.set(src, entry);

  const notify = () => {
    const callbacks = Array.from(entry.listeners);
    entry.listeners.clear();
    for (const cb of callbacks) cb();
  };

  let retriedWithoutCors = false;
  const startLoad = (withCors: boolean) => {
    const img = new Image();
    if (withCors) img.crossOrigin = 'anonymous';
    img.onload = () => {
      entry.img = img;
      entry.status = 'loaded';
      notify();
    };
    img.onerror = () => {
      if (withCors && !retriedWithoutCors) {
        retriedWithoutCors = true;
        startLoad(false);
        return;
      }
      entry.status = 'error';
      notify();
    };
    img.src = src;
  };

  startLoad(isRemoteHttp);
  return entry;
}

export interface RenderViewport {
  scrollX: number;
  scrollY: number;
  zoom: number;
  width: number;
  height: number;
  dark: boolean;
  backgroundColor?: string;
  paperMode: CanvasPaperMode;
  layoutMode: CanvasLayoutMode;
  notebookWidth: number;
  notebookBaseHeight: number;
}

export interface RemoteCanvasCursorOverlay {
  clientId: number;
  name: string;
  color: string;
  x: number;
  y: number;
}

export interface RemoteCanvasDragBoxOverlay {
  clientId: number;
  name: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RenderOverlayState {
  selectedIds: ReadonlySet<string>;
  marquee?: { x1: number; y1: number; x2: number; y2: number } | null;
  editingElementId?: string | null;
  snapTargetId?: string | null;
  readOnly?: boolean;
  remoteCursors?: readonly RemoteCanvasCursorOverlay[];
  remoteDragBoxes?: readonly RemoteCanvasDragBoxOverlay[];
}

const HANDLE_SIZE = 8;

export function screenToWorld(
  sx: number,
  sy: number,
  vp: Pick<RenderViewport, 'scrollX' | 'scrollY' | 'zoom'>,
): { x: number; y: number } {
  return {
    x: sx / vp.zoom - vp.scrollX,
    y: sy / vp.zoom - vp.scrollY,
  };
}

export function worldToScreen(
  wx: number,
  wy: number,
  vp: Pick<RenderViewport, 'scrollX' | 'scrollY' | 'zoom'>,
): { x: number; y: number } {
  return {
    x: (wx + vp.scrollX) * vp.zoom,
    y: (wy + vp.scrollY) * vp.zoom,
  };
}

function resolveStrokeColor(color: string, dark: boolean): string {
  if (!dark) return color;
  const norm = color.trim().toLowerCase();
  if (norm === '#1e293b' || norm === '#000000' || norm === '#0f172a' || norm === '#1e1e1e') {
    return '#e2e8f0';
  }
  return color;
}

function applyStrokeDash(ctx: CanvasRenderingContext2D, style: CanvasElement['strokeStyle'], width: number): void {
  if (style === 'dashed') {
    ctx.setLineDash([Math.max(8, width * 3.5), Math.max(5, width * 2.2)]);
  } else if (style === 'dotted') {
    ctx.setLineDash([Math.max(2, width), Math.max(4, width * 2)]);
  } else {
    ctx.setLineDash([]);
  }
}

export function drawElement(
  ctx: CanvasRenderingContext2D,
  el: CanvasElement,
  dark: boolean,
  hideText = false,
  onImageLoad?: () => void,
): void {
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, (el.opacity ?? 100) / 100));
  const stroke = resolveStrokeColor(el.strokeColor || '#1e293b', dark);
  ctx.strokeStyle = stroke;
  ctx.fillStyle = el.backgroundColor || 'transparent';
  ctx.lineWidth = el.strokeWidth || 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  applyStrokeDash(ctx, el.strokeStyle, el.strokeWidth || 2);

  const hasFill = Boolean(el.backgroundColor && el.backgroundColor !== 'transparent');

  if (el.type === 'rectangle') {
    const b = getElementBounds(el);
    if (el.shapeKind) {
      drawCanvasShape(ctx, el.shapeKind, b.minX, b.minY, b.width, b.height, hasFill);
    } else {
      const r = Math.min(el.roundness ?? 8, b.width / 2, b.height / 2);
      ctx.beginPath();
      if (r > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(b.minX, b.minY, b.width, b.height, r);
      } else {
        ctx.rect(b.minX, b.minY, b.width, b.height);
      }
      if (hasFill) ctx.fill();
      ctx.stroke();
    }
    if (!hideText && el.text) {
      drawCenteredLabel(ctx, el.text, b, stroke, el.fontSize || 16, el.fontFamily);
    }
  } else if (el.type === 'diamond') {
    const b = getElementBounds(el);
    const cx = b.minX + b.width / 2;
    const cy = b.minY + b.height / 2;
    ctx.beginPath();
    ctx.moveTo(cx, b.minY);
    ctx.lineTo(b.maxX, cy);
    ctx.lineTo(cx, b.maxY);
    ctx.lineTo(b.minX, cy);
    ctx.closePath();
    if (hasFill) ctx.fill();
    ctx.stroke();
    if (!hideText && el.text) {
      drawCenteredLabel(ctx, el.text, b, stroke, el.fontSize || 16, el.fontFamily);
    }
  } else if (el.type === 'ellipse') {
    const b = getElementBounds(el);
    const cx = b.minX + b.width / 2;
    const cy = b.minY + b.height / 2;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(0.5, b.width / 2), Math.max(0.5, b.height / 2), 0, 0, Math.PI * 2);
    if (hasFill) ctx.fill();
    ctx.stroke();
    if (!hideText && el.text) {
      drawCenteredLabel(ctx, el.text, b, stroke, el.fontSize || 16, el.fontFamily);
    }
  } else if (el.type === 'line' || el.type === 'arrow') {
    const pts = el.points && el.points.length >= 2 ? el.points : [[0, 0], [el.width, el.height]];
    ctx.beginPath();
    let angle = 0;
    const lastPt = pts[pts.length - 1];
    const endX = el.x + lastPt[0];
    const endY = el.y + lastPt[1];

    if (el.routing === 'curved' && pts.length === 3) {
      const x0 = el.x + pts[0][0];
      const y0 = el.y + pts[0][1];
      const cx = el.x + pts[1][0];
      const cy = el.y + pts[1][1];
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, endX, endY);
      angle = Math.atan2(endY - cy, endX - cx);
    } else if (el.routing === 'elbow' && pts.length >= 3) {
      ctx.moveTo(el.x + pts[0][0], el.y + pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const prevX = el.x + pts[i - 1][0];
        const prevY = el.y + pts[i - 1][1];
        const currX = el.x + pts[i][0];
        const currY = el.y + pts[i][1];
        const nextX = el.x + pts[i + 1][0];
        const nextY = el.y + pts[i + 1][1];
        const d1 = Math.hypot(currX - prevX, currY - prevY);
        const d2 = Math.hypot(nextX - currX, nextY - currY);
        const radius = Math.min(12, d1 / 2, d2 / 2);
        if (radius > 1) {
          ctx.arcTo(currX, currY, nextX, nextY, radius);
        } else {
          ctx.lineTo(currX, currY);
        }
      }
      ctx.lineTo(endX, endY);
      const prev = pts[pts.length - 2];
      angle = Math.atan2(lastPt[1] - prev[1], lastPt[0] - prev[0]);
    } else {
      ctx.moveTo(el.x + pts[0][0], el.y + pts[0][1]);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(el.x + pts[i][0], el.y + pts[i][1]);
      }
      const prev = pts[pts.length - 2];
      angle = Math.atan2(lastPt[1] - prev[1], lastPt[0] - prev[0]);
    }
    ctx.stroke();

    if (el.type === 'arrow' && pts.length >= 2) {
      const headLen = Math.max(10, (el.strokeWidth || 2) * 4.2);
      const spread = Math.PI / 6.5;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - headLen * Math.cos(angle - spread), endY - headLen * Math.sin(angle - spread));
      ctx.moveTo(endX, endY);
      ctx.lineTo(endX - headLen * Math.cos(angle + spread), endY - headLen * Math.sin(angle + spread));
      ctx.stroke();
    }
  } else if (el.type === 'freedraw') {
    const pts = el.points;
    if (pts && pts.length > 0) {
      ctx.beginPath();
      if (pts.length === 1) {
        ctx.fillStyle = stroke;
        ctx.arc(el.x + pts[0][0], el.y + pts[0][1], Math.max(1, (el.strokeWidth || 2) / 2), 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(el.x + pts[0][0], el.y + pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = el.x + (pts[i][0] + pts[i + 1][0]) / 2;
          const midY = el.y + (pts[i][1] + pts[i + 1][1]) / 2;
          ctx.quadraticCurveTo(el.x + pts[i][0], el.y + pts[i][1], midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(el.x + last[0], el.y + last[1]);
        ctx.stroke();
      }
    }
  } else if (el.type === 'text' && !hideText) {
    const fontSize = el.fontSize || 18;
    const fontFamily = el.fontFamily || 'Inter, system-ui, -apple-system, sans-serif';
    ctx.setLineDash([]);
    ctx.font = `500 ${fontSize}px ${fontFamily}`;
    ctx.fillStyle = stroke;
    ctx.textBaseline = 'top';
    ctx.textAlign = el.textAlign || 'left';
    const lines = (el.text || '').split('\n');
    const lineHeight = fontSize * 1.35;
    const anchorX =
      el.textAlign === 'center'
        ? el.x + el.width / 2
        : el.textAlign === 'right'
          ? el.x + el.width
          : el.x;
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], anchorX, el.y + i * lineHeight);
    }
  } else if (el.type === 'image') {
    const b = getElementBounds(el);
    const r = Math.min(el.roundness ?? 0, b.width / 2, b.height / 2);
    const entry = el.imageUrl ? getCachedCanvasImage(el.imageUrl, onImageLoad) : null;

    ctx.save();
    ctx.beginPath();
    if (r > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(b.minX, b.minY, b.width, b.height, r);
    } else {
      ctx.rect(b.minX, b.minY, b.width, b.height);
    }
    ctx.clip();

    if (entry && entry.status === 'loaded' && entry.img.naturalWidth > 0) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(entry.img, b.minX, b.minY, b.width, b.height);
    } else {
      ctx.fillStyle = dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(148, 163, 184, 0.14)';
      ctx.fillRect(b.minX, b.minY, b.width, b.height);
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = dark ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.38)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(b.minX + 1, b.minY + 1, Math.max(1, b.width - 2), Math.max(1, b.height - 2));
      if (entry?.status === 'error') {
        const cx = b.minX + b.width / 2;
        const cy = b.minY + b.height / 2;
        const arm = Math.min(12, Math.min(b.width, b.height) * 0.25);
        ctx.setLineDash([]);
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - arm, cy - arm);
        ctx.lineTo(cx + arm, cy + arm);
        ctx.moveTo(cx + arm, cy - arm);
        ctx.lineTo(cx - arm, cy + arm);
        ctx.stroke();
      }
    }
    ctx.restore();

    if (el.strokeWidth > 0 && el.strokeColor && el.strokeColor !== 'transparent') {
      ctx.beginPath();
      if (r > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(b.minX, b.minY, b.width, b.height, r);
      } else {
        ctx.rect(b.minX, b.minY, b.width, b.height);
      }
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawCenteredLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  bounds: CanvasBounds,
  color: string,
  fontSize: number,
  fontFamily?: string,
): void {
  ctx.save();
  ctx.setLineDash([]);
  ctx.font = `500 ${fontSize}px ${fontFamily || 'Inter, system-ui, -apple-system, sans-serif'}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = text.split('\n');
  const lineHeight = fontSize * 1.3;
  const totalHeight = lines.length * lineHeight;
  const cx = bounds.minX + bounds.width / 2;
  const startY = bounds.minY + bounds.height / 2 - totalHeight / 2 + lineHeight / 2;
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, startY + i * lineHeight, Math.max(20, bounds.width - 16));
  }
  ctx.restore();
}

export function renderCanvasScene(
  canvas: HTMLCanvasElement,
  elements: readonly CanvasElement[],
  vp: RenderViewport,
  overlay: RenderOverlayState,
  onImageLoad?: () => void,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx || vp.width <= 0 || vp.height <= 0) return;

  const dpr = Math.min(3, Math.max(2, window.devicePixelRatio || 1));
  const targetW = Math.round(vp.width * dpr);
  const targetH = Math.round(vp.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  canvas.style.width = `${vp.width}px`;
  canvas.style.height = `${vp.height}px`;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (vp.layoutMode === 'notebook') {
    // Fondo exterior estilo escritorio/visor PDF
    ctx.fillStyle = vp.dark ? '#0c0d11' : '#e5e7eb';
    ctx.fillRect(0, 0, vp.width, vp.height);

    const contentBounds = getElementsBounds(elements);
    const visibleBottomWorld = vp.height / vp.zoom - vp.scrollY;
    const sheetWorldH = Math.max(
      vp.notebookBaseHeight,
      contentBounds ? contentBounds.maxY + 260 : 0,
      visibleBottomWorld + 140,
    );
    const topLeft = worldToScreen(0, 0, vp);
    const sheetW = vp.notebookWidth * vp.zoom;
    const sheetH = sheetWorldH * vp.zoom;

    // Hoja de papel con sombra y borde fino
    ctx.save();
    ctx.shadowColor = vp.dark ? 'rgba(0, 0, 0, 0.45)' : 'rgba(15, 23, 42, 0.14)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
    ctx.fillStyle = vp.dark ? '#181920' : (vp.backgroundColor || '#ffffff');
    ctx.fillRect(topLeft.x, topLeft.y, sheetW, sheetH);
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = vp.dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.10)';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      Math.round(topLeft.x) + 0.5,
      Math.round(topLeft.y) + 0.5,
      Math.round(sheetW),
      Math.round(sheetH),
    );
    ctx.restore();

    // Patrón de cuaderno recortado exactamente al área de la hoja
    if (vp.paperMode !== 'blank') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(topLeft.x, topLeft.y, sheetW, sheetH);
      ctx.clip();
      drawPaperPatternInRegion(ctx, vp, topLeft.x, topLeft.y, sheetW, sheetH);
      ctx.restore();
    }
  } else {
    ctx.fillStyle = vp.dark ? '#14151a' : (vp.backgroundColor || '#ffffff');
    ctx.fillRect(0, 0, vp.width, vp.height);

    if (vp.paperMode !== 'blank') {
      drawPaperPatternInRegion(ctx, vp, 0, 0, vp.width, vp.height);
    }
  }

  ctx.save();
  ctx.scale(vp.zoom, vp.zoom);
  ctx.translate(vp.scrollX, vp.scrollY);

  for (const el of elements) {
    drawElement(ctx, el, vp.dark, overlay.editingElementId === el.id, onImageLoad);
  }

  ctx.restore();

  // Highlight snap target when connecting an arrow to a node
  if (overlay.snapTargetId) {
    const snapEl = elements.find((el) => el.id === overlay.snapTargetId);
    if (snapEl) {
      const sb = getElementBounds(snapEl);
      const tl = worldToScreen(sb.minX, sb.minY, vp);
      const br = worldToScreen(sb.maxX, sb.maxY, vp);
      ctx.save();
      ctx.strokeStyle = '#3b82f6';
      ctx.fillStyle = 'rgba(59, 130, 246, 0.08)';
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.fillRect(tl.x - 8, tl.y - 8, br.x - tl.x + 16, br.y - tl.y + 16);
      ctx.strokeRect(tl.x - 8, tl.y - 8, br.x - tl.x + 16, br.y - tl.y + 16);
      ctx.restore();
    }
  }

  // Selection overlays in screen space for crisp 1px lines regardless of zoom
  const selectedElements = elements.filter((el) => overlay.selectedIds.has(el.id));
  if (selectedElements.length > 0) {
    const selBounds = getElementsBounds(selectedElements);
    if (selBounds) {
      const singleConnectable =
        selectedElements.length === 1 && !overlay.readOnly && isConnectableShape(selectedElements[0]);
      drawSelectionOverlay(ctx, selBounds, vp, !overlay.readOnly, singleConnectable);
    }
  }

  if (overlay.marquee) {
    const p1 = worldToScreen(overlay.marquee.x1, overlay.marquee.y1, vp);
    const p2 = worldToScreen(overlay.marquee.x2, overlay.marquee.y2, vp);
    const x = Math.min(p1.x, p2.x);
    const y = Math.min(p1.y, p2.y);
    const w = Math.abs(p2.x - p1.x);
    const h = Math.abs(p2.y - p1.y);
    ctx.save();
    ctx.fillStyle = 'rgba(59, 130, 246, 0.10)';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // Awareness efímero: cajas de arrastre remotas (nunca guardadas en Y.Doc ni DB)
  if (overlay.remoteDragBoxes?.length) {
    for (const box of overlay.remoteDragBoxes) {
      const tl = worldToScreen(box.x, box.y, vp);
      const br = worldToScreen(box.x + box.width, box.y + box.height, vp);
      const bx = Math.min(tl.x, br.x) - 4;
      const by = Math.min(tl.y, br.y) - 4;
      const bw = Math.abs(br.x - tl.x) + 8;
      const bh = Math.abs(br.y - tl.y) + 8;
      ctx.save();
      ctx.strokeStyle = box.color;
      ctx.fillStyle = `${box.color}18`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);
      ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
      const labelW = ctx.measureText(box.name).width + 10;
      ctx.fillStyle = box.color;
      ctx.beginPath();
      ctx.roundRect(bx, Math.max(4, by - 20), labelW, 17, 4);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(box.name, bx + 5, Math.max(4, by - 20) + 8.5);
      ctx.restore();
    }
  }

  // Awareness efímero: cursores de colaboradores conectados
  if (overlay.remoteCursors?.length) {
    for (const cursor of overlay.remoteCursors) {
      const pt = worldToScreen(cursor.x, cursor.y, vp);
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.fillStyle = cursor.color;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 15);
      ctx.lineTo(4.2, 11.4);
      ctx.lineTo(10.5, 11.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = '600 11px "DM Sans", system-ui, sans-serif';
      const textW = ctx.measureText(cursor.name).width;
      const pillX = 11;
      const pillY = 12;
      ctx.fillStyle = cursor.color;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, textW + 10, 18, 5);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(cursor.name, pillX + 5, pillY + 9);
      ctx.restore();
    }
  }
}

function drawPaperPatternInRegion(
  ctx: CanvasRenderingContext2D,
  vp: RenderViewport,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
): void {
  const xMin = Math.max(0, rx);
  const yMin = Math.max(0, ry);
  const xMax = Math.min(vp.width, rx + rw);
  const yMax = Math.min(vp.height, ry + rh);
  if (xMax <= xMin || yMax <= yMin) return;

  if (vp.paperMode === 'dots') {
    const baseStep = 24;
    let step = baseStep * vp.zoom;
    while (step < 14) step *= 2;
    while (step > 56) step /= 2;

    const originX = vp.scrollX * vp.zoom;
    const originY = vp.scrollY * vp.zoom;
    const startX = originX + Math.ceil((xMin - originX) / step) * step;
    const startY = originY + Math.ceil((yMin - originY) / step) * step;

    ctx.save();
    ctx.fillStyle = vp.dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.28)';
    for (let x = startX; x <= xMax; x += step) {
      for (let y = startY; y <= yMax; y += step) {
        ctx.fillRect(Math.round(x), Math.round(y), 1.5, 1.5);
      }
    }
    ctx.restore();
    return;
  }

  if (vp.paperMode === 'lined') {
    const rowStepWorld = 32;
    const step = rowStepWorld * vp.zoom;
    if (step >= 8) {
      const originY = vp.scrollY * vp.zoom;
      const startY = originY + Math.ceil((yMin - originY) / step) * step;
      ctx.save();
      ctx.strokeStyle = vp.dark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(59, 130, 246, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = startY; y <= yMax; y += step) {
        const py = Math.round(y) + 0.5;
        ctx.moveTo(xMin, py);
        ctx.lineTo(xMax, py);
      }
      ctx.stroke();

      // Margen vertical estilo cuaderno a 76px del borde izquierdo de la hoja
      const marginScreenX = (76 + vp.scrollX) * vp.zoom;
      if (marginScreenX >= xMin && marginScreenX <= xMax) {
        const mx = Math.round(marginScreenX) + 0.5;
        ctx.strokeStyle = vp.dark ? 'rgba(248, 113, 113, 0.30)' : 'rgba(239, 68, 68, 0.34)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(mx, yMin);
        ctx.lineTo(mx, yMax);
        ctx.stroke();
      }
      ctx.restore();
    }
    return;
  }

  if (vp.paperMode === 'grid') {
    const baseWorld = 24;
    let step = baseWorld * vp.zoom;
    while (step < 12) step *= 2;
    while (step > 64) step /= 2;

    const originX = vp.scrollX * vp.zoom;
    const originY = vp.scrollY * vp.zoom;
    const startX = originX + Math.ceil((xMin - originX) / step) * step;
    const startY = originY + Math.ceil((yMin - originY) / step) * step;

    ctx.save();
    ctx.strokeStyle = vp.dark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(100, 116, 139, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = startX; x <= xMax; x += step) {
      const px = Math.round(x) + 0.5;
      ctx.moveTo(px, yMin);
      ctx.lineTo(px, yMax);
    }
    for (let y = startY; y <= yMax; y += step) {
      const py = Math.round(y) + 0.5;
      ctx.moveTo(xMin, py);
      ctx.lineTo(xMax, py);
    }
    ctx.stroke();

    const majorStep = step * 5;
    const majorStartX = originX + Math.ceil((xMin - originX) / majorStep) * majorStep;
    const majorStartY = originY + Math.ceil((yMin - originY) / majorStep) * majorStep;
    ctx.strokeStyle = vp.dark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.28)';
    ctx.beginPath();
    for (let x = majorStartX; x <= xMax; x += majorStep) {
      const px = Math.round(x) + 0.5;
      ctx.moveTo(px, yMin);
      ctx.lineTo(px, yMax);
    }
    for (let y = majorStartY; y <= yMax; y += majorStep) {
      const py = Math.round(y) + 0.5;
      ctx.moveTo(xMin, py);
      ctx.lineTo(xMax, py);
    }
    ctx.stroke();
    ctx.restore();
  }
}

export function getSelectionHandleCoords(
  bounds: CanvasBounds,
  vp: Pick<RenderViewport, 'scrollX' | 'scrollY' | 'zoom'>,
): Record<ResizeHandle, { x: number; y: number }> {
  const tl = worldToScreen(bounds.minX, bounds.minY, vp);
  const br = worldToScreen(bounds.maxX, bounds.maxY, vp);
  const pad = 6;
  const x1 = tl.x - pad;
  const y1 = tl.y - pad;
  const x2 = br.x + pad;
  const y2 = br.y + pad;
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;

  return {
    nw: { x: x1, y: y1 },
    n: { x: mx, y: y1 },
    ne: { x: x2, y: y1 },
    e: { x: x2, y: my },
    se: { x: x2, y: y2 },
    s: { x: mx, y: y2 },
    sw: { x: x1, y: y2 },
    w: { x: x1, y: my },
  };
}

export function getBranchHandleCoords(
  bounds: CanvasBounds,
  vp: Pick<RenderViewport, 'scrollX' | 'scrollY' | 'zoom'>,
): Record<BranchDirection, { x: number; y: number }> {
  const tl = worldToScreen(bounds.minX, bounds.minY, vp);
  const br = worldToScreen(bounds.maxX, bounds.maxY, vp);
  const offset = 24;
  const mx = (tl.x + br.x) / 2;
  const my = (tl.y + br.y) / 2;
  return {
    up: { x: mx, y: tl.y - offset },
    right: { x: br.x + offset, y: my },
    down: { x: mx, y: br.y + offset },
    left: { x: tl.x - offset, y: my },
  };
}

export function hitTestBranchHandle(
  sx: number,
  sy: number,
  selectedElements: readonly CanvasElement[],
  vp: Pick<RenderViewport, 'scrollX' | 'scrollY' | 'zoom'>,
): BranchDirection | null {
  if (selectedElements.length !== 1 || !isConnectableShape(selectedElements[0])) return null;
  const bounds = getElementBounds(selectedElements[0]);
  const coords = getBranchHandleCoords(bounds, vp);
  for (const [dir, pt] of Object.entries(coords) as [BranchDirection, { x: number; y: number }][]) {
    if (Math.hypot(sx - pt.x, sy - pt.y) <= 11) {
      return dir;
    }
  }
  return null;
}

function drawSelectionOverlay(
  ctx: CanvasRenderingContext2D,
  bounds: CanvasBounds,
  vp: RenderViewport,
  showHandles: boolean,
  showBranchHandles = false,
): void {
  const tl = worldToScreen(bounds.minX, bounds.minY, vp);
  const br = worldToScreen(bounds.maxX, bounds.maxY, vp);
  const pad = 6;
  const x = tl.x - pad;
  const y = tl.y - pad;
  const w = br.x - tl.x + pad * 2;
  const h = br.y - tl.y + pad * 2;

  ctx.save();
  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(x, y, w, h);

  if (showHandles) {
    const handles = getSelectionHandleCoords(bounds, vp);
    const half = HANDLE_SIZE / 2;
    ctx.fillStyle = vp.dark ? '#1e293b' : '#ffffff';
    ctx.strokeStyle = '#3b82f6';
    ctx.lineWidth = 1.5;
    for (const pt of Object.values(handles)) {
      ctx.beginPath();
      ctx.rect(pt.x - half, pt.y - half, HANDLE_SIZE, HANDLE_SIZE);
      ctx.fill();
      ctx.stroke();
    }
  }

  if (showBranchHandles) {
    const branchCoords = getBranchHandleCoords(bounds, vp);
    for (const pt of Object.values(branchCoords)) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 9, 0, Math.PI * 2);
      ctx.fillStyle = vp.dark ? '#1e293b' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 1.3;
      ctx.stroke();

      // "+" icon inside circle
      ctx.beginPath();
      ctx.moveTo(pt.x - 4, pt.y);
      ctx.lineTo(pt.x + 4, pt.y);
      ctx.moveTo(pt.x, pt.y - 4);
      ctx.lineTo(pt.x, pt.y + 4);
      ctx.strokeStyle = '#3b82f6';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function hitTestResizeHandle(
  sx: number,
  sy: number,
  selectedElements: readonly CanvasElement[],
  vp: Pick<RenderViewport, 'scrollX' | 'scrollY' | 'zoom'>,
): ResizeHandle | null {
  if (selectedElements.length === 0) return null;
  const bounds = getElementsBounds(selectedElements);
  if (!bounds) return null;
  const handles = getSelectionHandleCoords(bounds, vp);
  const hitRadius = HANDLE_SIZE + 2;
  for (const [key, pt] of Object.entries(handles) as [ResizeHandle, { x: number; y: number }][]) {
    if (Math.abs(sx - pt.x) <= hitRadius && Math.abs(sy - pt.y) <= hitRadius) {
      return key;
    }
  }
  return null;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function hitTestElement(
  wx: number,
  wy: number,
  elements: readonly CanvasElement[],
  zoom: number,
): CanvasElement | null {
  const tolerance = Math.max(6, 10 / zoom);
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.type === 'freedraw' || el.type === 'line' || el.type === 'arrow') {
      const pts = el.points && el.points.length >= 2 ? el.points : [[0, 0], [el.width, el.height]];
      const threshold = tolerance + (el.strokeWidth || 2) / 2;
      for (let j = 0; j < pts.length - 1; j++) {
        const d = distanceToSegment(
          wx,
          wy,
          el.x + pts[j][0],
          el.y + pts[j][1],
          el.x + pts[j + 1][0],
          el.y + pts[j + 1][1],
        );
        if (d <= threshold) return el;
      }
      if (pts.length === 1 && Math.hypot(wx - (el.x + pts[0][0]), wy - (el.y + pts[0][1])) <= threshold) {
        return el;
      }
      continue;
    }

    const b = getElementBounds(el);
    if (
      wx >= b.minX - tolerance &&
      wx <= b.maxX + tolerance &&
      wy >= b.minY - tolerance &&
      wy <= b.maxY + tolerance
    ) {
      if (el.type === 'text' || el.type === 'image') return el;
      const hasFill = Boolean(el.backgroundColor && el.backgroundColor !== 'transparent');
      if (hasFill || el.text) return el;
      // Also allow clicking inside small shapes or near border
      if (b.width <= 48 || b.height <= 48) return el;
      const nearBorder =
        Math.abs(wx - b.minX) <= tolerance ||
        Math.abs(wx - b.maxX) <= tolerance ||
        Math.abs(wy - b.minY) <= tolerance ||
        Math.abs(wy - b.maxY) <= tolerance;
      if (el.type === 'rectangle' && nearBorder) return el;
      if (el.type === 'ellipse') {
        const rx = b.width / 2;
        const ry = b.height / 2;
        const nx = (wx - (b.minX + rx)) / Math.max(1, rx);
        const ny = (wy - (b.minY + ry)) / Math.max(1, ry);
        const dist = Math.hypot(nx, ny);
        if (Math.abs(dist - 1) <= tolerance / Math.min(rx, ry) + 0.15) return el;
      }
      if (el.type === 'diamond') {
        const cx = b.minX + b.width / 2;
        const cy = b.minY + b.height / 2;
        const norm = Math.abs(wx - cx) / Math.max(1, b.width / 2) + Math.abs(wy - cy) / Math.max(1, b.height / 2);
        if (Math.abs(norm - 1) <= 0.25) return el;
      }
      // Fallback: allow clicking interior of shapes so moving them feels effortless
      return el;
    }
  }
  return null;
}

export function elementsInBox(
  elements: readonly CanvasElement[],
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): CanvasElement[] {
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const maxX = Math.max(x1, x2);
  const maxY = Math.max(y1, y2);
  return elements.filter((el) => {
    const b = getElementBounds(el);
    return b.maxX >= minX && b.minX <= maxX && b.maxY >= minY && b.minY <= maxY;
  });
}

export function exportSceneToPngDataUrl(
  elements: readonly CanvasElement[],
  dark: boolean,
  padding = 32,
  notebook?: { width: number; baseHeight: number; paperMode: CanvasPaperMode },
  backgroundColor = '#ffffff',
): string | null {
  const bounds = getElementsBounds(elements);
  if (!bounds && !notebook) return null;

  const scale = 2;
  if (notebook) {
    const w = Math.ceil(notebook.width);
    const h = Math.ceil(Math.max(notebook.baseHeight, bounds ? bounds.maxY + 48 : 0));
    const offscreen = document.createElement('canvas');
    offscreen.width = w * scale;
    offscreen.height = h * scale;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;
    ctx.scale(scale, scale);
    ctx.fillStyle = dark ? '#181920' : (backgroundColor || '#ffffff');
    ctx.fillRect(0, 0, w, h);
    if (notebook.paperMode !== 'blank') {
      drawPaperPatternInRegion(
        ctx,
        {
          scrollX: 0,
          scrollY: 0,
          zoom: 1,
          width: w,
          height: h,
          dark,
          paperMode: notebook.paperMode,
          layoutMode: 'notebook',
          notebookWidth: w,
          notebookBaseHeight: h,
        },
        0,
        0,
        w,
        h,
      );
    }
    for (const el of elements) {
      drawElement(ctx, el, dark, false);
    }
    try {
      return offscreen.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  if (!bounds) return null;
  const w = Math.ceil(bounds.width + padding * 2);
  const h = Math.ceil(bounds.height + padding * 2);
  const offscreen = document.createElement('canvas');
  offscreen.width = w * scale;
  offscreen.height = h * scale;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return null;

  ctx.scale(scale, scale);
  ctx.fillStyle = dark ? '#14151a' : (backgroundColor || '#ffffff');
  ctx.fillRect(0, 0, w, h);
  ctx.translate(-bounds.minX + padding, -bounds.minY + padding);
  for (const el of elements) {
    drawElement(ctx, el, dark, false);
  }
  try {
    return offscreen.toDataURL('image/png');
  } catch {
    return null;
  }
}

/** Paints a vector CanvasScene element list scaled to fit inside (targetWidth, targetHeight). */
export function paintCanvasSceneFit(
  ctx: CanvasRenderingContext2D,
  elements: readonly CanvasElement[],
  targetWidth: number,
  targetHeight: number,
  dark: boolean,
  padding = 12,
): void {
  const bounds = getElementsBounds(elements);
  if (!bounds || targetWidth <= 0 || targetHeight <= 0) return;
  const contentW = Math.max(1, bounds.width + padding * 2);
  const contentH = Math.max(1, bounds.height + padding * 2);
  const scale = Math.min(targetWidth / contentW, targetHeight / contentH);
  const offsetX = (targetWidth - contentW * scale) / 2;
  const offsetY = (targetHeight - contentH * scale) / 2;
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(scale, scale);
  ctx.translate(-bounds.minX + padding, -bounds.minY + padding);
  for (const el of elements) {
    drawElement(ctx, el, dark, false);
  }
  ctx.restore();
}
