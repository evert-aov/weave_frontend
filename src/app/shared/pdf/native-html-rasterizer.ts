import { snapshotWordSheets } from '../../editor/pure-doc-editor/services/word-pdf-export';

async function inlineCloneImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    images.map(async img => {
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
      img.removeAttribute('loading');
      const src = img.currentSrc || img.getAttribute('src') || '';
      if (!src || src.startsWith('data:')) return;

      try {
        const response = await fetch(src);
        if (!response.ok) return;
        const blob = await response.blob();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error || new Error('FileReader error'));
          reader.readAsDataURL(blob);
        });
        if (dataUrl) img.src = dataUrl;
      } catch {
        // Fallback: if already loaded with CORS in DOM, leave as-is
      }
    }),
  );
}

function renderSvgMarkupToCanvas(
  markup: string,
  viewX: number,
  viewY: number,
  widthPx: number,
  heightPx: number,
  scale: number,
): Promise<HTMLCanvasElement> {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(widthPx * scale)}" height="${Math.ceil(heightPx * scale)}" viewBox="${viewX} ${viewY} ${widthPx} ${heightPx}">` +
    `<foreignObject x="0" y="0" width="${widthPx}" height="${Math.ceil(viewY + heightPx)}">${markup}</foreignObject>` +
    `</svg>`;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.ceil(widthPx * scale));
        canvas.height = Math.max(1, Math.ceil(heightPx * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('No se pudo obtener el contexto 2D del lienzo para exportar PDF.'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas);
      } finally {
        img.onload = img.onerror = null;
        img.src = '';
      }
    };
    img.onerror = () => {
      img.onload = img.onerror = null;
      img.src = '';
      reject(new Error('El navegador no pudo rasterizar el documento HTML para PDF.'));
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

export interface SnapshotRasterizer {
  totalWidthCssPx: number;
  totalHeightCssPx: number;
  renderSlice(startCssY: number, heightCssPx: number, scale: number): Promise<HTMLCanvasElement>;
}

/**
 * Crea un rasterizador SVG `<foreignObject>` nativo (sin `html2canvas`) a partir de un contenedor HTML montado.
 * Clona los estilos computados e incrusta las imágenes como `data:` URLs una sola vez.
 */
export async function createNativeHtmlRasterizer(
  container: HTMLElement,
  widthCssPx: number,
): Promise<SnapshotRasterizer> {
  const docEl = (container.querySelector('.weave-pdf-document') as HTMLElement | null) || container;
  const totalHeightCssPx = Math.max(1, Math.ceil(docEl.scrollHeight || container.getBoundingClientRect().height || 1));

  const [cloned] = snapshotWordSheets([docEl]);
  cloned.style.setProperty('width', `${widthCssPx}px`, 'important');
  cloned.style.setProperty('height', `${totalHeightCssPx}px`, 'important');
  cloned.style.setProperty('background', '#ffffff', 'important');
  await inlineCloneImages(cloned);

  const markup = new XMLSerializer().serializeToString(cloned);
  let fullCanvasPromise: Promise<HTMLCanvasElement> | null = null;

  return {
    totalWidthCssPx: widthCssPx,
    totalHeightCssPx,
    async renderSlice(startCssY: number, heightCssPx: number, scale: number): Promise<HTMLCanvasElement> {
      const safeH = Math.max(1, heightCssPx);
      if (totalHeightCssPx * scale <= 8192) {
        if (!fullCanvasPromise) {
          fullCanvasPromise = renderSvgMarkupToCanvas(markup, 0, 0, widthCssPx, totalHeightCssPx, scale);
        }
        const fullCanvas = await fullCanvasPromise;
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = fullCanvas.width;
        sliceCanvas.height = Math.max(1, Math.round(safeH * scale));
        const ctx = sliceCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          const sy = Math.max(0, Math.round(startCssY * scale));
          const sh = Math.min(sliceCanvas.height, Math.max(1, fullCanvas.height - sy));
          ctx.drawImage(fullCanvas, 0, sy, fullCanvas.width, sh, 0, 0, sliceCanvas.width, sh);
        }
        return sliceCanvas;
      }
      return renderSvgMarkupToCanvas(markup, 0, startCssY, widthCssPx, safeH, scale);
    },
  };
}
