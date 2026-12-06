import {
  SLIDE_THEMES,
  SlideElement,
  SlidePage,
  SlideThemeId,
} from './slide-deck.model';

export const SLIDE_WIDTH = 960;
export const SLIDE_HEIGHT = 540;
const HANDLE_SIZE = 10;

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const paragraphs = (text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

export function drawSlideCanvas(
  ctx: CanvasRenderingContext2D,
  slide: SlidePage,
  themeId: SlideThemeId,
  selectedElementId: string | null,
  imageCache: Map<string, HTMLImageElement>,
  showSelection = true,
): void {
  const palette = SLIDE_THEMES[themeId] ?? SLIDE_THEMES.modern;
  ctx.clearRect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT);
  ctx.fillStyle = slide.background || palette.background;
  ctx.fillRect(0, 0, SLIDE_WIDTH, SLIDE_HEIGHT);

  for (const el of slide.elements) {
    if (el.kind === 'rect') {
      ctx.fillStyle = el.fill || palette.shapeFill;
      ctx.fillRect(el.x, el.y, el.width, el.height);
      if (el.stroke) {
        ctx.strokeStyle = el.stroke;
        ctx.lineWidth = 2;
        ctx.strokeRect(el.x, el.y, el.width, el.height);
      }
    } else if (el.kind === 'ellipse') {
      ctx.beginPath();
      ctx.ellipse(
        el.x + el.width / 2,
        el.y + el.height / 2,
        Math.max(1, el.width / 2),
        Math.max(1, el.height / 2),
        0,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = el.fill || palette.shapeFill;
      ctx.fill();
      if (el.stroke) {
        ctx.strokeStyle = el.stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    } else if (el.kind === 'image' && el.src) {
      const img = imageCache.get(el.src);
      if (img && img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, el.x, el.y, el.width, el.height);
      } else {
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(el.x, el.y, el.width, el.height);
      }
    } else if (el.kind === 'text') {
      const fontSize = el.fontSize || 20;
      const weight = el.bold ? '700' : '400';
      ctx.font = `${weight} ${fontSize}px "DM Sans", sans-serif`;
      ctx.fillStyle = el.color || palette.bodyColor;
      ctx.textBaseline = 'top';
      const align = el.align || 'left';
      ctx.textAlign = align;
      const lines = wrapLines(ctx, el.text || '', Math.max(40, el.width - 12));
      const lineHeight = fontSize * 1.32;
      const anchorX =
        align === 'center'
          ? el.x + el.width / 2
          : align === 'right'
          ? el.x + el.width - 6
          : el.x + 6;
      lines.forEach((line, idx) => {
        const ly = el.y + 6 + idx * lineHeight;
        if (ly + fontSize <= el.y + el.height + 16) {
          ctx.fillText(line, anchorX, ly);
        }
      });
    }

    if (showSelection && el.id === selectedElementId) {
      ctx.save();
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(el.x - 2, el.y - 2, el.width + 4, el.height + 4);
      ctx.setLineDash([]);
      ctx.fillStyle = '#2563eb';
      ctx.fillRect(
        el.x + el.width - HANDLE_SIZE / 2,
        el.y + el.height - HANDLE_SIZE / 2,
        HANDLE_SIZE,
        HANDLE_SIZE,
      );
      ctx.restore();
    }
  }
}

export function hitTestSlideElement(
  slide: SlidePage,
  x: number,
  y: number,
  selectedElementId: string | null,
): { element: SlideElement | null; isResizeHandle: boolean } {
  if (selectedElementId) {
    const selected = slide.elements.find((e) => e.id === selectedElementId);
    if (selected) {
      const hx = selected.x + selected.width;
      const hy = selected.y + selected.height;
      if (Math.abs(x - hx) <= HANDLE_SIZE && Math.abs(y - hy) <= HANDLE_SIZE) {
        return { element: selected, isResizeHandle: true };
      }
    }
  }
  for (let i = slide.elements.length - 1; i >= 0; i--) {
    const el = slide.elements[i];
    if (x >= el.x && x <= el.x + el.width && y >= el.y && y <= el.y + el.height) {
      return { element: el, isResizeHandle: false };
    }
  }
  return { element: null, isResizeHandle: false };
}
