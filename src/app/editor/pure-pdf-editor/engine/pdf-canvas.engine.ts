import type {
  PdfAnnotationItem,
  PdfBatesConfig,
  PdfDocumentState,
  PdfImageOverlay,
  PdfOutlineNode,
  PdfPageLink,
  PdfPageMeta,
  PdfSearchMatch,
  PdfStructuralConfig,
  PdfTextBlock,
  PdfTextSpan,
} from '../models/pdf-document.model';

export interface PdfLiveAnnotationPreview {
  pageIndex: number;
  kind: 'highlight' | 'draw';
  color: string;
  strokeWidth?: number;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  points?: Array<{ x: number; y: number }>;
}

type PdfJsLib = typeof import('pdfjs-dist');
type PdfJsDocument = import('pdfjs-dist').PDFDocumentProxy;

/**
 * Motor Canvas de renderizado y extracción PDF basado en pdfjs-dist.
 * Mantiene el renderizado base en Canvas HiDPI y superpone capas editables
 * (párrafos con reflow, imágenes, anotaciones, formularios, Bates y censura).
 */
export class PdfCanvasEngine {
  private pdfjs: PdfJsLib | null = null;
  private docProxy: PdfJsDocument | null = null;
  private readonly pageCache = new Map<number, import('pdfjs-dist').PDFPageProxy>();
  private readonly baseBitmapCache = new Map<string, HTMLCanvasElement>();
  private readonly activeRenders = new Map<HTMLCanvasElement, { pageIndex: number; task: import('pdfjs-dist').RenderTask }>();
  private readonly loadedTextPages = new Set<number>();
  private readonly imageCache = new Map<string, HTMLImageElement>();
  private readonly textSpanCache = new Map<string, PdfTextSpan[]>();
  private readonly pageLinkCache = new Map<string, PdfPageLink[]>();
  private readonly maxCachedPages = 3;
  private readonly maxBaseBitmaps = 2;
  private thumbScratchCanvas: HTMLCanvasElement | null = null;
  private nativeDocId: string | null = null;

  setNativePdfDoc(docId: string | null): void {
    this.nativeDocId = docId;
  }

  hasNativePdfDoc(): boolean {
    return Boolean(this.nativeDocId);
  }

  renderNativeThumbnailUrl(pageMeta: PdfPageMeta, maxWidth = 96): string | null {
    if (!this.nativeDocId) return null;
    const scale = Math.max(64, Math.round(maxWidth * 1.4));
    return `weavepdf://localhost/page?doc=${encodeURIComponent(this.nativeDocId)}&page=${Math.max(0, pageMeta.sourcePageIndex)}&scale=${scale}&fmt=jpeg`;
  }

  private async renderNativePageToCanvas(
    canvas: HTMLCanvasElement,
    pageMeta: PdfPageMeta,
    state: PdfDocumentState,
    zoom: number,
    selectedId: string | null,
    livePreview: PdfLiveAnnotationPreview | null = null,
  ): Promise<void> {
    if (!this.nativeDocId) return;
    const crop = pageMeta.cropMarginsPt;
    const visibleW = Math.max(120, pageMeta.widthPt - crop.left - crop.right);
    const visibleH = Math.max(120, pageMeta.heightPt - crop.top - crop.bottom);
    const cssW = Math.round(visibleW * zoom);
    const cssH = Math.round(visibleH * zoom);
    const rawDpr = typeof window !== 'undefined' ? Math.max(2, Math.min(window.devicePixelRatio || 1, 2.5)) : 2;
    const maxPixels = 16_000_000;
    const dpr = Math.max(1, Math.min(rawDpr, Math.sqrt(maxPixels / Math.max(1, cssW * cssH))));
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    const dpi = Math.max(144, Math.min(300, Math.round(72 * zoom * dpr)));
    const url = `weavepdf://localhost/page?doc=${encodeURIComponent(this.nativeDocId)}&page=${Math.max(0, pageMeta.sourcePageIndex)}&dpi=${dpi}&fmt=jpeg`;

    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = url;
    });
    if (!img) return;

    canvas.style.width = `${cssW}px`;
    const pageImages = state.images.filter((im) => im.pageIndex === pageMeta.pageIndex);
    await this.preloadPageAssets(pageImages, state.structural.media, pageMeta.pageIndex);

    canvas.style.height = `${cssH}px`;
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bgColor = state.structural.backgroundColor || '#ffffff';
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    if (bgColor.toLowerCase() !== '#ffffff' && bgColor.toLowerCase() !== '#fff') {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = bgColor;
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.restore();
    }
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);

    // Capas editables de Weave encima de la página rasterizada nativamente (100% síncrono: cero parpadeo)
    this.maskMovedOrDeletedOrigins(ctx, pageImages, state.structural, state.annotations, pageMeta.pageIndex, bgColor);
    this.drawImagesSync(ctx, pageImages.filter((im) => !im.deleted && im.layer === 'behind'), selectedId, true);

    const pageTextBlocks = state.textBlocks.filter((b) => b.pageIndex === pageMeta.pageIndex);
    this.drawEditedTextBlocks(ctx, pageTextBlocks, selectedId);

    this.drawImagesSync(ctx, pageImages.filter((im) => !im.deleted && im.layer !== 'behind'), selectedId, false);

    this.drawStructuralLayer(ctx, visibleW, visibleH, pageMeta.pageIndex, state.pages.length || 1, state.structural, selectedId);
    if (state.bates.enabled) {
      this.drawBatesStamp(ctx, visibleW, visibleH, pageMeta.pageIndex, state.bates);
    }
    const pageAnns = state.annotations.filter((a) => a.pageIndex === pageMeta.pageIndex && !a.deleted);
    this.drawAnnotations(ctx, pageAnns, selectedId, livePreview?.pageIndex === pageMeta.pageIndex ? livePreview : null);

    ctx.restore();
  }

  private getCachedBaseBitmap(key: string): HTMLCanvasElement | null {
    const existing = this.baseBitmapCache.get(key);
    if (!existing) return null;
    this.baseBitmapCache.delete(key);
    this.baseBitmapCache.set(key, existing);
    return existing;
  }

  private setCachedBaseBitmap(key: string, offscreen: HTMLCanvasElement): void {
    this.baseBitmapCache.set(key, offscreen);
    while (this.baseBitmapCache.size > this.maxBaseBitmaps) {
      const oldestKey = this.baseBitmapCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.baseBitmapCache.get(oldestKey);
      this.baseBitmapCache.delete(oldestKey);
      if (oldest) {
        oldest.width = 0;
        oldest.height = 0;
      }
    }
  }

  private async getManagedPage(pdfPageNum: number): Promise<import('pdfjs-dist').PDFPageProxy> {
    if (!this.docProxy) throw new Error('PDF no cargado');
    const existing = this.pageCache.get(pdfPageNum);
    if (existing) {
      // Refrescar orden LRU
      this.pageCache.delete(pdfPageNum);
      this.pageCache.set(pdfPageNum, existing);
      return existing;
    }
    const page = await this.docProxy.getPage(pdfPageNum);
    this.pageCache.set(pdfPageNum, page);
    while (this.pageCache.size > this.maxCachedPages) {
      const oldestKey = this.pageCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = this.pageCache.get(oldestKey);
      this.pageCache.delete(oldestKey);
      oldest?.cleanup();
    }
    return page;
  }

  async loadDocument(bytes: Uint8Array): Promise<{
    pages: PdfPageMeta[];
    textBlocks: PdfTextBlock[];
  }> {
    const lib = await this.ensurePdfJs();
    await this.dispose();

    const loadingTask = lib.getDocument({
      data: bytes,
      verbosity: 0,
      useSystemFonts: true,
      fontExtraProperties: true,
      disableAutoFetch: true,
    });
    this.docProxy = await loadingTask.promise;
    return this.buildInitialMetadata();
  }

  /**
   * Lectura bajo demanda por rangos de bytes (como HTTP Range Requests en navegadores):
   * PDF.js lee únicamente el xref y los rangos de las páginas visibles sin cargar el archivo completo en RAM.
   */
  async loadDocumentFromRangeReader(
    fileSize: number,
    readRange: (offset: number, length: number) => Promise<Uint8Array>,
  ): Promise<{
    pages: PdfPageMeta[];
    textBlocks: PdfTextBlock[];
  }> {
    const lib = await this.ensurePdfJs();
    await this.dispose();

    const RangeTransportCtor = (
      lib as unknown as {
        PDFDataRangeTransport: new (
          length: number,
          initialData: Uint8Array | null,
        ) => {
          requestDataRange: (begin: number, end: number) => void;
          onDataRange: (begin: number, chunk: Uint8Array) => void;
          abort: () => void;
        };
      }
    ).PDFDataRangeTransport;

    const initialChunkLen = Math.min(fileSize, 65536);
    const initialData = await readRange(0, initialChunkLen);
    const transport = new RangeTransportCtor(fileSize, initialData);
    transport.requestDataRange = (begin: number, end: number) => {
      const length = Math.max(0, end - begin);
      if (!length) return;
      void readRange(begin, length).then((chunk) => {
        transport.onDataRange(begin, chunk);
      });
    };

    const loadingTask = lib.getDocument({
      range: transport as unknown as import('pdfjs-dist').PDFDataRangeTransport,
      rangeChunkSize: 65536,
      disableAutoFetch: true,
      disableStream: true,
      fontExtraProperties: true,
      verbosity: 0,
      useSystemFonts: true,
    });
    this.docProxy = await loadingTask.promise;
    return this.buildInitialMetadata();
  }

  private async buildInitialMetadata(): Promise<{
    pages: PdfPageMeta[];
    textBlocks: PdfTextBlock[];
  }> {
    if (!this.docProxy) return { pages: [], textBlocks: [] };
    // Solo consultamos la página 1 al abrir para evitar cargar/decodificar cientos de páginas en RAM.
    const firstPage = await this.docProxy.getPage(1);
    const firstViewport = firstPage.getViewport({ scale: 1 });
    const defaultW = Math.round(firstViewport.width) || 612;
    const defaultH = Math.round(firstViewport.height) || 792;
    const defaultRot = ((firstPage.rotate || 0) % 360) as 0 | 90 | 180 | 270;

    const pages: PdfPageMeta[] = Array.from({ length: this.docProxy.numPages }, (_, i) => ({
      id: `pdf-page-${i + 1}-${crypto.randomUUID().slice(0, 6)}`,
      pageIndex: i,
      sourcePageIndex: i,
      widthPt: defaultW,
      heightPt: defaultH,
      rotationDeg: i === 0 ? defaultRot : 0,
      cropMarginsPt: { top: 0, right: 0, bottom: 0, left: 0 },
    }));

    const fontColorMap = await this.extractFontColorsFromOperators(firstPage);
    const firstContent = await firstPage.getTextContent();
    const firstFontIds = new Set<string>();
    for (const raw of firstContent.items) {
      const fn = (raw as { fontName?: string }).fontName;
      if (fn) firstFontIds.add(fn);
    }
    const fontDescriptors = await this.resolvePageFontDescriptors(firstPage, firstFontIds);
    const textBlocks = this.groupTextItemsIntoParagraphs(
      firstContent.items,
      firstContent.styles as Record<string, { fontFamily?: string }>,
      firstPage.commonObjs,
      firstViewport,
      0,
      fontColorMap,
      fontDescriptors,
    );
    this.loadedTextPages.add(0);
    this.pageCache.set(1, firstPage);

    return { pages, textBlocks };
  }

  /** Cancela cualquier render en curso fuera del rango visible para evitar saturar CPU/RAM al hacer scroll rápido. */
  cancelRendersOutside(minPageIndex: number, maxPageIndex: number): void {
    for (const [canvas, entry] of this.activeRenders.entries()) {
      if (entry.pageIndex < minPageIndex || entry.pageIndex > maxPageIndex) {
        try { entry.task.cancel(); } catch { /* ignore */ }
        this.activeRenders.delete(canvas);
        canvas.width = 0;
        canvas.height = 0;
      }
    }
  }

  /** Libera explícitamente el backing store RGBA del canvas al salir del viewport. */
  releaseCanvas(canvas: HTMLCanvasElement): void {
    const active = this.activeRenders.get(canvas);
    if (active) {
      try { active.task.cancel(); } catch { /* ignore */ }
      this.activeRenders.delete(canvas);
    }
    canvas.width = 0;
    canvas.height = 0;
  }

  /** Extrae los bloques de texto editables de una página bajo demanda (sin cargar todo el PDF). */
  async ensurePageTextBlocks(pageMeta: PdfPageMeta): Promise<PdfTextBlock[]> {
    if (!this.docProxy || this.loadedTextPages.has(pageMeta.pageIndex)) return [];
    const pdfPageNum = Math.max(1, Math.min(this.docProxy.numPages, pageMeta.sourcePageIndex + 1));
    const page = await this.getManagedPage(pdfPageNum);
    const viewport = page.getViewport({ scale: 1 });
    const fontColorMap = await this.extractFontColorsFromOperators(page);
    const content = await page.getTextContent();
    const fontIds = new Set<string>();
    for (const raw of content.items) {
      const fn = (raw as { fontName?: string }).fontName;
      if (fn) fontIds.add(fn);
    }
    const fontDescriptors = await this.resolvePageFontDescriptors(page, fontIds);
    const blocks = this.groupTextItemsIntoParagraphs(
      content.items,
      content.styles as Record<string, { fontFamily?: string }>,
      page.commonObjs,
      viewport,
      pageMeta.pageIndex,
      fontColorMap,
      fontDescriptors,
    );
    this.loadedTextPages.add(pageMeta.pageIndex);
    return blocks;
  }

  async extractTextPerPage(bytes: Uint8Array): Promise<string[]> {
    const lib = await this.ensurePdfJs();
    const task = lib.getDocument({ data: bytes.slice(), verbosity: 0 });
    const proxy = await task.promise;
    const out: string[] = [];
    try {
      for (let i = 1; i <= proxy.numPages; i++) {
        const page = await proxy.getPage(i);
        const tc = await page.getTextContent();
        const line = tc.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        out.push(line);
        page.cleanup();
      }
    } finally {
      await (proxy as unknown as { destroy?: () => Promise<void> }).destroy?.();
    }
    return out;
  }

  async renderPageToCanvas(
    canvas: HTMLCanvasElement,
    pageMeta: PdfPageMeta,
    state: PdfDocumentState,
    zoom = 1,
    selectedId: string | null = null,
    livePreview: PdfLiveAnnotationPreview | null = null,
    fixedDpr?: number,
  ): Promise<void> {
    if (this.nativeDocId) {
      await this.renderNativePageToCanvas(canvas, pageMeta, state, zoom, selectedId, livePreview);
      return;
    }
    if (!this.docProxy) return;
    const prevEntry = this.activeRenders.get(canvas);
    if (prevEntry) {
      try { prevEntry.task.cancel(); } catch { /* ignore */ }
      this.activeRenders.delete(canvas);
    }
    const pdfPageNum = Math.max(1, Math.min(this.docProxy.numPages, pageMeta.sourcePageIndex + 1));
    const page = await this.getManagedPage(pdfPageNum);

    const baseViewport = page.getViewport({ scale: 1, rotation: pageMeta.rotationDeg });
    const crop = pageMeta.cropMarginsPt;
    const visibleW = Math.max(120, baseViewport.width - crop.left - crop.right);
    const visibleH = Math.max(120, baseViewport.height - crop.top - crop.bottom);

    const cssW = Math.round(visibleW * zoom);
    const cssH = Math.round(visibleH * zoom);
    // Supersampling mínimo 2x en Canvas (incluso en monitores 1080p con dpr=1) hasta 16 MP para texto nítido desde 100% hasta 400%.
    const rawDpr =
      fixedDpr !== undefined
        ? fixedDpr
        : typeof window !== 'undefined'
          ? Math.max(2, Math.min(window.devicePixelRatio || 1, 2.5))
          : 2;
    const maxPixels = 16_000_000;
    const dpr = Math.max(1, Math.min(rawDpr, Math.sqrt(maxPixels / Math.max(1, cssW * cssH))));
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));

    const bgColor = state.structural.backgroundColor || '#ffffff';
    const baseKey = `${pageMeta.id}:${pdfPageNum}:${pageMeta.rotationDeg}:${crop.top},${crop.right},${crop.bottom},${crop.left}:${targetW}x${targetH}:${bgColor}`;
    let baseBitmap = this.getCachedBaseBitmap(baseKey);

    if (!baseBitmap) {
      const offscreen = document.createElement('canvas');
      offscreen.width = targetW;
      offscreen.height = targetH;
      const offCtx = offscreen.getContext('2d', { alpha: false });
      if (!offCtx) return;
      const renderScale = zoom * dpr;
      const renderViewport = page.getViewport({ scale: renderScale, rotation: pageMeta.rotationDeg });
      offCtx.save();
      offCtx.setTransform(1, 0, 0, 1, 0, 0);
      offCtx.fillStyle = bgColor;
      offCtx.fillRect(0, 0, targetW, targetH);
      if (crop.left || crop.top) {
        offCtx.translate(-crop.left * renderScale, -crop.top * renderScale);
      }
      const renderTask = page.render({
        canvasContext: offCtx,
        viewport: renderViewport,
        canvas: offscreen,
      });
      this.activeRenders.set(canvas, { pageIndex: pageMeta.pageIndex, task: renderTask });
      try {
        await renderTask.promise;
      } catch (err) {
        if ((err as { name?: string })?.name === 'RenderingCancelledException') {
          offscreen.width = 0;
          offscreen.height = 0;
          return;
        }
        throw err;
      } finally {
        if (this.activeRenders.get(canvas)?.task === renderTask) {
          this.activeRenders.delete(canvas);
        }
      }
      if (bgColor.toLowerCase() !== '#ffffff' && bgColor.toLowerCase() !== '#fff') {
        offCtx.setTransform(1, 0, 0, 1, 0, 0);
        offCtx.globalCompositeOperation = 'multiply';
        offCtx.fillStyle = bgColor;
        offCtx.fillRect(0, 0, targetW, targetH);
      }
      offCtx.restore();
      this.setCachedBaseBitmap(baseKey, offscreen);
      baseBitmap = offscreen;
    }

    const pageImages = state.images.filter((img) => img.pageIndex === pageMeta.pageIndex);
    await this.preloadPageAssets(pageImages, state.structural.media, pageMeta.pageIndex);

    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(baseBitmap, 0, 0);
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);

    // 3a. Enmascarar copias aplanadas de elementos reimportados si se movieron/eliminaron + imágenes detrás del texto
    this.maskMovedOrDeletedOrigins(ctx, pageImages, state.structural, state.annotations, pageMeta.pageIndex, bgColor);
    this.drawImagesSync(ctx, pageImages.filter((img) => !img.deleted && img.layer === 'behind'), selectedId, true);

    // 3b. Capas editables de texto con reflow automático + indicador visual de selección
    const pageTextBlocks = state.textBlocks.filter((b) => b.pageIndex === pageMeta.pageIndex);
    this.drawEditedTextBlocks(ctx, pageTextBlocks, selectedId);

    // 4. Imágenes delante del texto
    this.drawImagesSync(ctx, pageImages.filter((img) => !img.deleted && img.layer !== 'behind'), selectedId, false);

    // 5. Elementos estructurales (encabezado, pie, marca de agua, enlaces, multimedia)
    this.drawStructuralLayer(ctx, visibleW, visibleH, pageMeta.pageIndex, state.pages.length || 1, state.structural, selectedId);

    // 6. Numeración Bates
    if (state.bates.enabled) {
      this.drawBatesStamp(ctx, visibleW, visibleH, pageMeta.pageIndex, state.bates);
    }

    // 7. Anotaciones (resaltado, notas adhesivas, sellos, dibujo a mano alzada) + vista previa en vivo
    const pageAnns = state.annotations.filter((a) => a.pageIndex === pageMeta.pageIndex && !a.deleted);
    this.drawAnnotations(ctx, pageAnns, selectedId, livePreview?.pageIndex === pageMeta.pageIndex ? livePreview : null);

    ctx.restore();
  }

  async renderThumbnailDataUrl(pageMeta: PdfPageMeta, maxWidth = 96): Promise<string | null> {
    if (this.nativeDocId) {
      return this.renderNativeThumbnailUrl(pageMeta, maxWidth);
    }
    if (!this.docProxy || typeof document === 'undefined') return null;
    const pdfPageNum = Math.max(1, Math.min(this.docProxy.numPages, pageMeta.sourcePageIndex + 1));
    const page = await this.docProxy.getPage(pdfPageNum);
    const base = page.getViewport({ scale: 1, rotation: pageMeta.rotationDeg });
    const scale = maxWidth / Math.max(1, base.width);
    const vp = page.getViewport({ scale, rotation: pageMeta.rotationDeg });
    const canvas = this.thumbScratchCanvas ?? document.createElement('canvas');
    this.thumbScratchCanvas = canvas;
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      if (!this.pageCache.has(pdfPageNum)) page.cleanup();
      return null;
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas }).promise;
    const url = canvas.toDataURL('image/jpeg', 0.65);
    if (!this.pageCache.has(pdfPageNum)) {
      page.cleanup();
    }
    return url;
  }

  async rasterizePageToPngBytes(
    pageMeta: PdfPageMeta,
    state: PdfDocumentState,
    scale = 2,
  ): Promise<Uint8Array> {
    const canvas = document.createElement('canvas');
    try {
      await this.renderPageToCanvas(canvas, pageMeta, state, scale, null);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) return new Uint8Array(0);
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  /** Rasteriza rápido una página a WebP/JPEG para exportación HTML fiel y liviana (sin doble supersampling). */
  async rasterizePageToDataUrl(
    pageMeta: PdfPageMeta,
    state: PdfDocumentState,
    scale = 1.6,
    quality = 0.92,
  ): Promise<string> {
    const canvas = document.createElement('canvas');
    try {
      await this.renderPageToCanvas(canvas, pageMeta, state, scale, null, null, 1);
      const webp = canvas.toDataURL('image/webp', quality);
      if (webp.startsWith('data:image/webp')) return webp;
      return canvas.toDataURL('image/jpeg', quality);
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async dispose(): Promise<void> {
    for (const [canvas, entry] of this.activeRenders.entries()) {
      try { entry.task.cancel(); } catch { /* ignore */ }
      canvas.width = 0;
      canvas.height = 0;
    }
    this.activeRenders.clear();
    this.loadedTextPages.clear();
    this.imageCache.clear();
    this.textSpanCache.clear();
    this.pageLinkCache.clear();
    if (this.thumbScratchCanvas) {
      this.thumbScratchCanvas.width = 0;
      this.thumbScratchCanvas.height = 0;
      this.thumbScratchCanvas = null;
    }
    for (const bmp of this.baseBitmapCache.values()) {
      bmp.width = 0;
      bmp.height = 0;
    }
    this.baseBitmapCache.clear();
    for (const page of this.pageCache.values()) {
      page.cleanup();
    }
    this.pageCache.clear();
    if (this.docProxy) {
      await (this.docProxy as unknown as { destroy?: () => Promise<void> }).destroy?.();
      this.docProxy = null;
    }
  }

  private async ensurePdfJs(): Promise<PdfJsLib> {
    if (this.pdfjs) return this.pdfjs;
    const lib = (await import('pdfjs-dist/build/pdf.min.mjs' as string)) as PdfJsLib;
    if (typeof window !== 'undefined' && lib.GlobalWorkerOptions) {
      lib.GlobalWorkerOptions.workerSrc = 'assets/pdfjs/pdf.worker.min.mjs';
    }
    this.pdfjs = lib;
    return lib;
  }

  /**
   * Ejecuta getOperatorList() para poblar page.commonObjs con los nombres reales
   * de las fuentes embebidas y extraer el color real de relleno por fuente.
   */
  private async extractFontColorsFromOperators(
    page: import('pdfjs-dist').PDFPageProxy,
  ): Promise<Map<string, string>> {
    const colorByFont = new Map<string, string>();
    try {
      const lib = await this.ensurePdfJs();
      const OPS = lib.OPS;
      const opList = await page.getOperatorList();
      const fnArray = opList.fnArray;
      const argsArray = opList.argsArray;

      let fillHex = '#111827';
      let currentFont = '';
      const stack: string[] = [];

      const toHex = (r: number, g: number, b: number): string => {
        const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v <= 1 && r <= 1 && g <= 1 && b <= 1 ? v * 255 : v)));
        const hr = clamp(r).toString(16).padStart(2, '0');
        const hg = clamp(g).toString(16).padStart(2, '0');
        const hb = clamp(b).toString(16).padStart(2, '0');
        return `#${hr}${hg}${hb}`;
      };

      for (let i = 0; i < fnArray.length; i++) {
        const fn = fnArray[i];
        const args = argsArray[i];
        if (fn === OPS.save) {
          stack.push(fillHex);
        } else if (fn === OPS.restore) {
          if (stack.length) fillHex = stack.pop()!;
        } else if (fn === OPS.setFillRGBColor && Array.isArray(args) && args.length >= 3) {
          fillHex = toHex(Number(args[0]), Number(args[1]), Number(args[2]));
        } else if (fn === OPS.setFillGray && Array.isArray(args) && args.length >= 1) {
          const g = Number(args[0]);
          const byte = g <= 1 ? Math.round(g * 255) : Math.round(g);
          const h = Math.max(0, Math.min(255, byte)).toString(16).padStart(2, '0');
          fillHex = `#${h}${h}${h}`;
        } else if (fn === OPS.setFillCMYKColor && Array.isArray(args) && args.length >= 4) {
          const [c, m, y, k] = args.map((v: unknown) => Number(v));
          const r = 255 * (1 - c) * (1 - k);
          const g = 255 * (1 - m) * (1 - k);
          const b = 255 * (1 - y) * (1 - k);
          fillHex = toHex(r, g, b);
        } else if (fn === OPS.setFont && Array.isArray(args) && typeof args[0] === 'string') {
          currentFont = args[0];
        } else if (
          currentFont &&
          (fn === OPS.showText ||
            fn === OPS.showSpacedText ||
            fn === OPS.nextLineShowText ||
            fn === OPS.nextLineSetSpacingShowText)
        ) {
          if (!colorByFont.has(currentFont)) {
            colorByFont.set(currentFont, fillHex);
          }
        }
      }
    } catch {
      // Si el PDF tiene operadores no estándar, seguimos con el fallback seguro.
    }
    return colorByFont;
  }

  /**
   * Resuelve de forma asíncrona los descriptores reales de fuentes en page.commonObjs
   * (en pdfjs-dist muchos objetos llegan vía callback tras getOperatorList).
   */
  private async resolvePageFontDescriptors(
    page: import('pdfjs-dist').PDFPageProxy,
    fontIds: Set<string>,
  ): Promise<Map<string, { name?: string; bold?: boolean; italic?: boolean }>> {
    const out = new Map<string, { name?: string; bold?: boolean; italic?: boolean }>();
    const commonObjs = page.commonObjs as unknown as {
      has?: (id: string) => boolean;
      get?: (id: string, cb?: (obj: unknown) => void) => unknown;
    };
    if (!commonObjs?.get || fontIds.size === 0) return out;

    await Promise.all(
      Array.from(fontIds).map(
        (id) =>
          new Promise<void>((resolve) => {
            if (commonObjs.has?.(id)) {
              try {
                const obj = commonObjs.get?.(id) as { name?: string; bold?: boolean; italic?: boolean } | undefined;
                if (obj) out.set(id, obj);
              } catch {
                // ignore
              }
              resolve();
              return;
            }
            let settled = false;
            const timer = setTimeout(() => {
              if (!settled) {
                settled = true;
                resolve();
              }
            }, 250);
            try {
              commonObjs.get?.(id, (obj: unknown) => {
                if (!settled) {
                  settled = true;
                  clearTimeout(timer);
                  if (obj && typeof obj === 'object') {
                    out.set(id, obj as { name?: string; bold?: boolean; italic?: boolean });
                  }
                  resolve();
                }
              });
            } catch {
              clearTimeout(timer);
              resolve();
            }
          }),
      ),
    );
    return out;
  }

  private resolvePdfFontMetadata(
    rawPdfFontName: string,
    styleFontFamily: string,
    fontObj?: { name?: string; bold?: boolean; italic?: boolean },
  ): { fontFamily: string; bold: boolean; italic: boolean } {
    const clean = (rawPdfFontName || fontObj?.name || '').replace(/^[A-Z]{6}\+/, '');
    const lower = clean.toLowerCase();
    const bold = Boolean(fontObj?.bold) || /bold|black|heavy|semibold|demibold|medi(um)?|[-_]bd\b/.test(lower);
    const italic = Boolean(fontObj?.italic) || /italic|oblique|slant|[-_]it\b/.test(lower);

    let fontFamily = 'Arial, "Liberation Sans", Helvetica, sans-serif';
    if (/segoe/.test(lower)) fontFamily = '"Segoe UI", "Noto Sans", system-ui, -apple-system, sans-serif';
    else if (/notosans|noto[\s-]?sans/.test(lower)) fontFamily = '"Noto Sans", "Liberation Sans", Arial, sans-serif';
    else if (/roboto/.test(lower)) fontFamily = 'Roboto, "Noto Sans", "Liberation Sans", Arial, sans-serif';
    else if (/opensans|open[\s-]?sans/.test(lower)) fontFamily = '"Open Sans", "Noto Sans", Arial, sans-serif';
    else if (/lato/.test(lower)) fontFamily = 'Lato, "Noto Sans", Arial, sans-serif';
    else if (/montserrat/.test(lower)) fontFamily = 'Montserrat, "Noto Sans", Arial, sans-serif';
    else if (/times|roman/.test(lower)) fontFamily = '"Times New Roman", "Liberation Serif", Times, serif';
    else if (/calibri/.test(lower)) fontFamily = 'Calibri, "Noto Sans", Candara, Segoe, Optima, sans-serif';
    else if (/aptos/.test(lower)) fontFamily = 'Aptos, Calibri, "Noto Sans", Inter, sans-serif';
    else if (/arialblack|arial-black/.test(lower)) fontFamily = '"Arial Black", "Liberation Sans", Arial, sans-serif';
    else if (/arial|helvetica|nimbus/.test(lower)) fontFamily = 'Arial, "Liberation Sans", Helvetica, sans-serif';
    else if (/cambria/.test(lower)) fontFamily = 'Cambria, "Liberation Serif", Georgia, serif';
    else if (/georgia|garamond/.test(lower)) fontFamily = 'Georgia, "Liberation Serif", serif';
    else if (/merriweather/.test(lower)) fontFamily = 'Merriweather, "Liberation Serif", serif';
    else if (/verdana/.test(lower)) fontFamily = 'Verdana, Geneva, "Noto Sans", sans-serif';
    else if (/tahoma/.test(lower)) fontFamily = 'Tahoma, Geneva, "Noto Sans", sans-serif';
    else if (/courier|consolas/.test(lower)) fontFamily = '"Courier New", "JetBrains Mono", Courier, monospace';
    else if (/fira/.test(lower)) fontFamily = '"Fira Code", "JetBrains Mono", monospace';
    else if (/inter/.test(lower)) fontFamily = 'Inter, "Noto Sans", sans-serif';
    else if (styleFontFamily === 'serif') fontFamily = '"Times New Roman", "Liberation Serif", Times, serif';
    else if (styleFontFamily === 'monospace') fontFamily = '"Courier New", "JetBrains Mono", Courier, monospace';

    return { fontFamily, bold, italic };
  }

  private groupTextItemsIntoParagraphs(
    items: Array<unknown>,
    styles: Record<string, { fontFamily?: string }> | undefined,
    commonObjs: { has?: (id: string) => boolean; get?: (id: string) => unknown } | undefined,
    viewport: import('pdfjs-dist').PageViewport,
    pageIndex: number,
    fontColorMap?: Map<string, string>,
    fontDescriptors?: Map<string, { name?: string; bold?: boolean; italic?: boolean }>,
  ): PdfTextBlock[] {
    interface RawLine {
      x: number;
      y: number;
      width: number;
      height: number;
      fontSize: number;
      fontFamily: string;
      bold: boolean;
      italic: boolean;
      color: string;
      rotationDeg: number;
      text: string;
    }
    const rawLines: RawLine[] = [];
    for (const raw of items) {
      const item = raw as {
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
        fontName?: string;
      };
      const str = (item.str || '').trim();
      if (!str || !Array.isArray(item.transform)) continue;
      const [a, b, , , tx, ty] = item.transform;
      const fontSize = Math.max(8, Math.round(Math.hypot(a, b) || 12));
      // Ángulo en coordenadas de pantalla (Y hacia abajo): (a, -b)
      let deg = Math.round((Math.atan2(-b, a) * 180) / Math.PI);
      if (Math.abs(deg) <= 2) deg = 0;
      else if (Math.abs(deg + 90) <= 2) deg = -90;
      else if (Math.abs(deg - 90) <= 2) deg = 90;
      else if (Math.abs(Math.abs(deg) - 180) <= 2) deg = 180;

      const bx = tx;
      const by = viewport.height - ty;
      const textLen = Math.max(12, item.width || str.length * fontSize * 0.55);
      const textH = Math.max(fontSize * 1.25, item.height || fontSize * 1.25);

      let x: number;
      let y: number;
      let width: number;
      let height: number;
      if (deg === -90) {
        // Texto vertical de abajo hacia arriba (ej. certificados impresos en vertical)
        x = bx - fontSize;
        y = by - textLen;
        width = textH;
        height = textLen;
      } else if (deg === 90) {
        // Texto vertical de arriba hacia abajo
        x = bx - textH * 0.2;
        y = by;
        width = textH;
        height = textLen;
      } else if (deg === 180) {
        x = bx - textLen;
        y = by;
        width = textLen;
        height = textH;
      } else {
        x = bx;
        y = by - fontSize;
        width = textLen;
        height = textH;
      }

      let fontObj: { name?: string; bold?: boolean; italic?: boolean } | undefined =
        item.fontName ? fontDescriptors?.get(item.fontName) : undefined;
      if (!fontObj && item.fontName && commonObjs?.has?.(item.fontName)) {
        try {
          fontObj = commonObjs.get?.(item.fontName) as { name?: string; bold?: boolean; italic?: boolean } | undefined;
        } catch {
          fontObj = undefined;
        }
      }
      const rawPdfName = String(fontObj?.name || '');
      const styleFamily = item.fontName ? String(styles?.[item.fontName]?.fontFamily || '') : '';
      const meta = this.resolvePdfFontMetadata(rawPdfName || item.fontName || '', styleFamily, fontObj);
      const detectedColor = (item.fontName && fontColorMap?.get(item.fontName)) || '#111827';

      const prev = rawLines[rawLines.length - 1];
      let merged = false;
      if (prev && prev.rotationDeg === deg && Math.abs(prev.fontSize - fontSize) <= 2) {
        if (deg === 0 && Math.abs(prev.y - y) <= fontSize * 0.55 && x - (prev.x + prev.width) < fontSize * 1.5) {
          const gap = x - (prev.x + prev.width);
          prev.text += gap > fontSize * 0.15 ? ` ${str}` : str;
          prev.width = Math.max(prev.width, x + width - prev.x);
          merged = true;
        } else if (deg === -90 && Math.abs(prev.x - x) <= fontSize * 0.55 && prev.y - (y + height) < fontSize * 1.5 && prev.y - (y + height) > -fontSize * 0.8) {
          const gap = prev.y - (y + height);
          prev.text += gap > fontSize * 0.15 ? ` ${str}` : str;
          const prevBottom = prev.y + prev.height;
          prev.y = Math.min(prev.y, y);
          prev.height = Math.max(prevBottom - prev.y, height);
          merged = true;
        } else if (deg === 90 && Math.abs(prev.x - x) <= fontSize * 0.55 && y - (prev.y + prev.height) < fontSize * 1.5 && y - (prev.y + prev.height) > -fontSize * 0.8) {
          const gap = y - (prev.y + prev.height);
          prev.text += gap > fontSize * 0.15 ? ` ${str}` : str;
          prev.height = Math.max(prev.height, y + height - prev.y);
          merged = true;
        }
      }

      if (!merged) {
        rawLines.push({
          x,
          y,
          width,
          height,
          fontSize,
          fontFamily: meta.fontFamily,
          bold: meta.bold,
          italic: meta.italic,
          color: detectedColor,
          rotationDeg: deg,
          text: str,
        });
      }
    }

    const blocks: PdfTextBlock[] = [];
    for (const line of rawLines) {
      const prevBlock = blocks[blocks.length - 1];
      const sameStyle =
        prevBlock &&
        (prevBlock.rotationDeg ?? 0) === line.rotationDeg &&
        Math.abs(prevBlock.fontSize - line.fontSize) <= 2 &&
        prevBlock.bold === line.bold &&
        prevBlock.italic === line.italic &&
        prevBlock.fontFamily === line.fontFamily;

      if (
        sameStyle &&
        line.rotationDeg === 0 &&
        Math.abs(prevBlock.x - line.x) < 28 &&
        line.y - (prevBlock.y + prevBlock.height) < line.fontSize * 0.9
      ) {
        prevBlock.text += `\n${line.text}`;
        prevBlock.originalText = prevBlock.text;
        prevBlock.width = Math.max(prevBlock.width, line.width);
        prevBlock.height = line.y + line.height - prevBlock.y;
      } else {
        blocks.push({
          id: `txt-${pageIndex}-${blocks.length}-${crypto.randomUUID().slice(0, 5)}`,
          pageIndex,
          x: line.x,
          y: line.y,
          width: line.width,
          height: line.height,
          originX: line.x,
          originY: line.y,
          originWidth: line.width,
          originHeight: line.height,
          text: line.text,
          originalText: line.text,
          fontFamily: line.fontFamily,
          fontSize: line.fontSize,
          color: line.color,
          bold: line.bold,
          italic: line.italic,
          rotationDeg: line.rotationDeg,
          edited: false,
        });
      }
    }
    return blocks;
  }

  private drawEditedTextBlocks(
    ctx: CanvasRenderingContext2D,
    blocks: PdfTextBlock[],
    selectedId: string | null,
  ): void {
    for (const block of blocks) {
      const isSelected = selectedId === block.id;
      if (block.deleted) {
        if (block.originX !== undefined && block.originY !== undefined) {
          ctx.save();
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(
            block.originX - 2,
            block.originY - 2,
            (block.originWidth ?? block.width) + 6,
            (block.originHeight ?? block.height) + 6,
          );
          ctx.restore();
        }
        continue;
      }
      if (!block.edited && !isSelected) continue;

      ctx.save();
      if (block.edited) {
        // Cubrir la posición original del texto en el PDF para evitar duplicados al mover/editar.
        if (block.originX !== undefined && block.originY !== undefined) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(
            block.originX - 2,
            block.originY - 2,
            (block.originWidth ?? block.width) + 6,
            (block.originHeight ?? block.height) + 6,
          );
        }
        const weight = block.bold ? 'bold ' : '';
        const slant = block.italic ? 'italic ' : '';
        ctx.font = `${slant}${weight}${block.fontSize}px ${block.fontFamily || 'Arial, Helvetica, sans-serif'}`;
        ctx.textBaseline = 'top';
        const rot = block.rotationDeg ?? 0;
        const isVertical = rot === -90 || rot === 90;
        const wrapLimit = Math.max(40, isVertical ? block.height : block.width);
        const lines = this.wrapText(ctx, block.text, wrapLimit);
        const lineStep = block.fontSize * 1.3;
        const drawnWidth = isVertical ? Math.max(block.width, lines.length * lineStep) : block.width;
        const drawnHeight = isVertical ? block.height : Math.max(block.height, lines.length * lineStep);

        const hasHighlight = Boolean(block.highlightColor && block.highlightColor !== 'transparent');
        if (!block.transparentBg || hasHighlight) {
          ctx.fillStyle = hasHighlight ? block.highlightColor! : '#ffffff';
          ctx.fillRect(block.x - 2, block.y - 2, drawnWidth + 4, drawnHeight + 6);
        }

        ctx.fillStyle = block.color || '#111827';
        ctx.save();
        if (rot === -90) {
          ctx.translate(block.x, block.y + drawnHeight);
          ctx.rotate(-Math.PI / 2);
        } else if (rot === 90) {
          ctx.translate(block.x + drawnWidth, block.y);
          ctx.rotate(Math.PI / 2);
        } else if (rot === 180) {
          ctx.translate(block.x + drawnWidth, block.y + drawnHeight);
          ctx.rotate(Math.PI);
        } else {
          ctx.translate(block.x, block.y);
        }

        lines.forEach((line, idx) => {
          const ly = idx * lineStep;
          ctx.fillText(line, 0, ly);
          if (block.underline || block.strike) {
            const tw = ctx.measureText(line).width;
            ctx.strokeStyle = block.color || '#111827';
            ctx.lineWidth = Math.max(1, block.fontSize * 0.07);
            ctx.beginPath();
            if (block.underline) {
              ctx.moveTo(0, ly + block.fontSize * 1.02);
              ctx.lineTo(tw, ly + block.fontSize * 1.02);
            }
            if (block.strike) {
              ctx.moveTo(0, ly + block.fontSize * 0.55);
              ctx.lineTo(tw, ly + block.fontSize * 0.55);
            }
            ctx.stroke();
          }
        });
        ctx.restore();

        if (isSelected) {
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(block.x - 3, block.y - 3, drawnWidth + 6, drawnHeight + 6);
          this.drawTextResizeHandles(ctx, block.x - 3, block.y - 3, drawnWidth + 6, drawnHeight + 6);
        }
      } else if (isSelected) {
        ctx.fillStyle = 'rgba(37, 99, 235, 0.10)';
        ctx.fillRect(block.x - 3, block.y - 3, block.width + 6, block.height + 6);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 2]);
        ctx.strokeRect(block.x - 3, block.y - 3, block.width + 6, block.height + 6);
        ctx.setLineDash([]);
        this.drawTextResizeHandles(ctx, block.x - 3, block.y - 3, block.width + 6, block.height + 6);
      }
      ctx.restore();
    }
  }

  private drawTextResizeHandles(
    ctx: CanvasRenderingContext2D,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
  ): void {
    const size = 7;
    const half = size / 2;
    const handles: Array<[number, number]> = [
      [rx + rw, ry + rh / 2], // Borde derecho (ensanchar)
      [rx + rw, ry + rh],     // Esquina inferior derecha (ancho y alto)
    ];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    for (const [hx, hy] of handles) {
      ctx.fillRect(hx - half, hy - half, size, size);
      ctx.strokeRect(hx - half, hy - half, size, size);
    }
  }

  private drawImageResizeHandles(
    ctx: CanvasRenderingContext2D,
    rx: number,
    ry: number,
    rw: number,
    rh: number,
  ): void {
    const size = 7;
    const half = size / 2;
    const handles: Array<[number, number]> = [
      [rx, ry],                   // nw
      [rx + rw / 2, ry],          // n
      [rx + rw, ry],              // ne
      [rx + rw, ry + rh / 2],     // e
      [rx + rw, ry + rh],         // se
      [rx + rw / 2, ry + rh],     // s
      [rx, ry + rh],              // sw
      [rx, ry + rh / 2],          // w
    ];
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 1.5;
    for (const [hx, hy] of handles) {
      ctx.fillRect(hx - half, hy - half, size, size);
      ctx.strokeRect(hx - half, hy - half, size, size);
    }
  }

  private wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
    const paragraphs = text.split('\n');
    const result: string[] = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) {
        result.push('');
        continue;
      }
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const candidate = `${current} ${words[i]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
          current = candidate;
        } else {
          result.push(current);
          current = words[i];
        }
      }
      result.push(current);
    }
    return result;
  }

  private drawImagesSync(
    ctx: CanvasRenderingContext2D,
    images: PdfImageOverlay[],
    selectedId: string | null,
    behindText = false,
  ): void {
    for (const imgItem of images) {
      const img = this.imageCache.get(imgItem.dataUrl);
      if (!img) continue;
      const sx = (imgItem.cropLeftPct / 100) * img.naturalWidth;
      const sy = (imgItem.cropTopPct / 100) * img.naturalHeight;
      const sw = Math.max(1, img.naturalWidth * (1 - (imgItem.cropLeftPct + imgItem.cropRightPct) / 100));
      const sh = Math.max(1, img.naturalHeight * (1 - (imgItem.cropTopPct + imgItem.cropBottomPct) / 100));
      const rot = imgItem.rotationDeg ?? 0;
      const alpha = imgItem.opacity !== undefined ? Math.max(0.1, Math.min(1, imgItem.opacity)) : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (behindText) {
        ctx.globalCompositeOperation = 'multiply';
      }
      if (rot) {
        const cx = imgItem.x + imgItem.width / 2;
        const cy = imgItem.y + imgItem.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate((rot * Math.PI) / 180);
        ctx.drawImage(img, sx, sy, sw, sh, -imgItem.width / 2, -imgItem.height / 2, imgItem.width, imgItem.height);
      } else {
        ctx.drawImage(img, sx, sy, sw, sh, imgItem.x, imgItem.y, imgItem.width, imgItem.height);
      }
      ctx.restore();

      if (selectedId === imgItem.id) {
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(imgItem.x, imgItem.y, imgItem.width, imgItem.height);
        this.drawImageResizeHandles(ctx, imgItem.x, imgItem.y, imgItem.width, imgItem.height);
        ctx.restore();
      }
    }
  }

  private loadHtmlImage(dataUrl: string): Promise<HTMLImageElement | null> {
    const cached = this.imageCache.get(dataUrl);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.onload = () => {
        this.imageCache.set(dataUrl, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  private maskMovedOrDeletedOrigins(
    ctx: CanvasRenderingContext2D,
    pageImages: PdfImageOverlay[],
    structural: PdfStructuralConfig,
    annotations: PdfAnnotationItem[],
    pageIndex: number,
    bgColor: string,
  ): void {
    const maskIfNeeded = (
      item: {
        x: number;
        y: number;
        width?: number;
        height?: number;
        originX?: number;
        originY?: number;
        originWidth?: number;
        originHeight?: number;
        deleted?: boolean;
      },
      fallbackW: number,
      fallbackH: number,
    ) => {
      if (item.originX === undefined || item.originY === undefined) return;
      const ow = item.originWidth ?? item.width ?? fallbackW;
      const oh = item.originHeight ?? item.height ?? fallbackH;
      const moved =
        item.deleted ||
        item.x !== item.originX ||
        item.y !== item.originY ||
        (item.width ?? fallbackW) !== ow ||
        (item.height ?? fallbackH) !== oh;
      if (!moved) return;
      ctx.save();
      ctx.fillStyle = bgColor || '#ffffff';
      ctx.fillRect(Math.max(0, item.originX - 4), Math.max(0, item.originY - 4), ow + 8, oh + 8);
      ctx.restore();
    };
    for (const im of pageImages) maskIfNeeded(im, im.width, im.height);
    for (const l of structural.links.filter((x) => x.pageIndex === pageIndex)) maskIfNeeded(l, l.width, l.height);
    for (const m of structural.media.filter((x) => x.pageIndex === pageIndex)) {
      maskIfNeeded(m, m.kind === 'video' ? 320 : 240, m.kind === 'video' ? 180 : 44);
    }
    for (const a of annotations.filter((x) => x.pageIndex === pageIndex)) {
      maskIfNeeded(a, a.width, a.height);
    }
  }

  private async preloadPageAssets(
    pageImages: PdfImageOverlay[],
    media: PdfStructuralConfig['media'],
    pageIndex: number,
  ): Promise<void> {
    const urls: string[] = [];
    for (const im of pageImages) {
      if (im.dataUrl && !this.imageCache.has(im.dataUrl)) {
        urls.push(im.dataUrl);
      }
    }
    for (const m of media) {
      if (m.pageIndex === pageIndex && m.posterDataUrl && !this.imageCache.has(m.posterDataUrl)) {
        urls.push(m.posterDataUrl);
      }
    }
    if (!urls.length) return;
    await Promise.all(urls.map((u) => this.loadHtmlImage(u)));
  }

  private drawStructuralLayer(
    ctx: CanvasRenderingContext2D,
    pageW: number,
    pageH: number,
    pageIndex: number,
    totalPages: number,
    structural: PdfStructuralConfig,
    selectedId: string | null = null,
  ): void {
    ctx.save();
    const marginX = 36;
    const fontSize = Math.max(8, Math.min(18, structural.headerFooterFontSize || 10));
    const showDivider = structural.showHeaderFooterDivider !== false;
    const alignToX = (align: 'left' | 'center' | 'right') =>
      align === 'left' ? marginX : align === 'right' ? pageW - marginX : pageW / 2;

    if (structural.headerText) {
      const hAlign = structural.headerAlign || 'center';
      ctx.font = `${fontSize}px "Noto Sans", "Liberation Sans", sans-serif`;
      ctx.fillStyle = '#475569';
      ctx.textAlign = hAlign;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(structural.headerText, alignToX(hAlign), 24);
      if (showDivider) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.moveTo(marginX, 31);
        ctx.lineTo(pageW - marginX, 31);
        ctx.stroke();
      }
    }

    const showNums = structural.showPageNumbers ?? Boolean(structural.footerText);
    const footerParts: string[] = [];
    if (structural.footerText) footerParts.push(structural.footerText);
    if (showNums) footerParts.push(`Pág. ${pageIndex + 1} de ${totalPages}`);
    if (footerParts.length) {
      const fAlign = structural.footerAlign || 'center';
      if (showDivider) {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.moveTo(marginX, pageH - 28);
        ctx.lineTo(pageW - marginX, pageH - 28);
        ctx.stroke();
      }
      ctx.font = `${fontSize}px "Noto Sans", "Liberation Sans", sans-serif`;
      ctx.fillStyle = '#475569';
      ctx.textAlign = fAlign;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(footerParts.join(' · '), alignToX(fAlign), pageH - 14);
    }
    if (structural.pageBorderStyle && structural.pageBorderStyle !== 'none') {
      const inset = 18;
      const bw = Math.max(1, Math.min(8, structural.pageBorderWidth || 1.5));
      ctx.save();
      ctx.strokeStyle = structural.pageBorderColor || '#334155';
      ctx.lineWidth = bw;
      if (structural.pageBorderStyle === 'dashed') {
        ctx.setLineDash([6, 4]);
      }
      ctx.strokeRect(inset, inset, pageW - inset * 2, pageH - inset * 2);
      if (structural.pageBorderStyle === 'double') {
        const inner = inset + bw + 3;
        ctx.lineWidth = Math.max(0.8, bw * 0.7);
        ctx.strokeRect(inner, inner, pageW - inner * 2, pageH - inner * 2);
      }
      ctx.restore();
    }
    if (structural.watermarkText) {
      ctx.save();
      ctx.translate(pageW / 2, pageH / 2);
      ctx.rotate(-Math.PI / 6);
      ctx.globalAlpha = Math.max(0.05, Math.min(0.6, structural.watermarkOpacity));
      ctx.font = 'bold 46px sans-serif';
      ctx.fillStyle = '#64748b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(structural.watermarkText, 0, 0);
      ctx.restore();
    }
    for (const link of structural.links.filter((l) => l.pageIndex === pageIndex && !l.deleted)) {
      ctx.save();
      const isSelected = selectedId === link.id;
      if (link.style === 'area') {
        ctx.fillStyle = isSelected ? 'rgba(37, 99, 235, 0.14)' : 'rgba(2, 132, 199, 0.08)';
        ctx.fillRect(link.x, link.y, link.width, link.height);
        ctx.strokeStyle = isSelected ? '#2563eb' : '#0284c7';
        ctx.lineWidth = isSelected ? 1.5 : 1;
        ctx.setLineDash([4, 2]);
        ctx.strokeRect(link.x, link.y, link.width, link.height);
        ctx.setLineDash([]);
      } else {
        const fs = Math.max(9, Math.min(28, link.fontSize || 12));
        const label = (link.label || link.url || 'Enlace').trim();
        ctx.font = `${fs}px "Noto Sans", "Liberation Sans", sans-serif`;
        ctx.fillStyle = '#1d4ed8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.save();
        ctx.beginPath();
        ctx.rect(link.x, link.y, link.width, link.height);
        ctx.clip();
        const textY = link.y + link.height / 2;
        ctx.fillText(label, link.x + 2, textY);
        const tw = Math.min(link.width - 4, ctx.measureText(label).width);
        ctx.strokeStyle = '#1d4ed8';
        ctx.lineWidth = Math.max(0.8, fs * 0.07);
        ctx.beginPath();
        ctx.moveTo(link.x + 2, textY + fs * 0.48);
        ctx.lineTo(link.x + 2 + tw, textY + fs * 0.48);
        ctx.stroke();
        ctx.restore();
      }
      if (isSelected) {
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(link.x - 1, link.y - 1, link.width + 2, link.height + 2);
        this.drawTextResizeHandles(ctx, link.x - 1, link.y - 1, link.width + 2, link.height + 2);
      }
      ctx.restore();
    }
    for (const m of structural.media.filter((item) => item.pageIndex === pageIndex && !item.deleted)) {
      ctx.save();
      const mw = Math.max(120, m.width || (m.kind === 'video' ? 320 : 240));
      const mh = Math.max(m.kind === 'video' ? 80 : 34, m.height || (m.kind === 'video' ? 180 : 44));
      const isSelected = selectedId === m.id;
      const accent = m.kind === 'audio' ? '#d97706' : '#7c3aed';

      ctx.beginPath();
      ctx.roundRect(m.x, m.y, mw, mh, 8);
      ctx.fillStyle = '#0f172a';
      ctx.fill();

      if (m.kind === 'video') {
        // Clip dentro de la tarjeta redondeada para dibujar el preview (cover)
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(m.x, m.y, mw, mh, 8);
        ctx.clip();

        const posterImg = m.posterDataUrl ? this.imageCache.get(m.posterDataUrl) : undefined;
        if (posterImg && posterImg.naturalWidth > 0 && posterImg.naturalHeight > 0) {
          const imgRatio = posterImg.naturalWidth / posterImg.naturalHeight;
          const boxRatio = mw / mh;
          let sx = 0;
          let sy = 0;
          let sw = posterImg.naturalWidth;
          let sh = posterImg.naturalHeight;
          if (imgRatio > boxRatio) {
            sw = posterImg.naturalHeight * boxRatio;
            sx = (posterImg.naturalWidth - sw) / 2;
          } else {
            sh = posterImg.naturalWidth / boxRatio;
            sy = (posterImg.naturalHeight - sh) / 2;
          }
          ctx.drawImage(posterImg, sx, sy, sw, sh, m.x, m.y, mw, mh);
        } else {
          const grad = ctx.createLinearGradient(m.x, m.y, m.x + mw, m.y + mh);
          grad.addColorStop(0, '#1e293b');
          grad.addColorStop(1, '#0f172a');
          ctx.fillStyle = grad;
          ctx.fillRect(m.x, m.y, mw, mh);
        }

        // Degradado inferior para legibilidad del título
        const barH = Math.min(34, mh * 0.34);
        const scrim = ctx.createLinearGradient(0, m.y + mh - barH - 12, 0, m.y + mh);
        scrim.addColorStop(0, 'rgba(15, 23, 42, 0)');
        scrim.addColorStop(1, 'rgba(15, 23, 42, 0.84)');
        ctx.fillStyle = scrim;
        ctx.fillRect(m.x, m.y + mh - barH - 12, mw, barH + 12);

        // Botón Play central estilo reproductor
        const playCx = m.x + mw / 2;
        const playCy = m.y + mh / 2 - 4;
        const playR = Math.max(16, Math.min(26, Math.min(mw, mh) * 0.16));
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.beginPath();
        ctx.arc(playCx, playCy, playR, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 1.8;
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        const tri = playR * 0.42;
        ctx.beginPath();
        ctx.moveTo(playCx - tri * 0.55, playCy - tri);
        ctx.lineTo(playCx + tri * 1.15, playCy);
        ctx.lineTo(playCx - tri * 0.55, playCy + tri);
        ctx.closePath();
        ctx.fill();

        // Título inferior
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 11px "Noto Sans", "Liberation Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.title || 'Video', m.x + 10, m.y + mh - barH / 2);
        ctx.restore();
      } else {
        // Tarjeta de audio con botón Play izquierdo y barra de onda simulada
        const playCx = m.x + 20;
        const playCy = m.y + mh / 2;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(playCx, playCy, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(playCx - 3, playCy - 5);
        ctx.lineTo(playCx + 5.5, playCy);
        ctx.lineTo(playCx - 3, playCy + 5);
        ctx.closePath();
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        ctx.rect(m.x + 38, m.y, Math.max(20, mw - 46), mh);
        ctx.clip();
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 11px "Noto Sans", "Liberation Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(m.title || 'Audio', m.x + 38, m.y + mh / 2);
        ctx.restore();
      }

      ctx.strokeStyle = isSelected ? '#2563eb' : 'rgba(148, 163, 184, 0.5)';
      ctx.lineWidth = isSelected ? 2 : 1;
      ctx.beginPath();
      ctx.roundRect(m.x, m.y, mw, mh, 8);
      ctx.stroke();

      if (isSelected) {
        this.drawTextResizeHandles(ctx, m.x, m.y, mw, mh);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  private drawBatesStamp(
    ctx: CanvasRenderingContext2D,
    pageW: number,
    pageH: number,
    pageIndex: number,
    bates: PdfBatesConfig,
  ): void {
    const num = String(bates.startNumber + pageIndex).padStart(bates.digits, '0');
    const label = `${bates.prefix}${num}`;
    ctx.save();
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#0f172a';
    const y = bates.position === 'top-right' ? 24 : pageH - 18;
    const x = bates.position === 'bottom-left' ? 32 : pageW - 32;
    ctx.textAlign = bates.position === 'bottom-left' ? 'left' : 'right';
    ctx.fillText(label, x, y);
    ctx.restore();
  }

  private drawAnnotations(
    ctx: CanvasRenderingContext2D,
    anns: PdfAnnotationItem[],
    selectedId: string | null,
    livePreview: PdfLiveAnnotationPreview | null = null,
  ): void {
    for (const ann of anns) {
      ctx.save();
      if (ann.kind === 'highlight') {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = ann.color || '#fde047';
        ctx.fillRect(ann.x, ann.y, ann.width, ann.height);
      } else if (ann.kind === 'sticky') {
        const x = ann.x;
        const y = ann.y;
        const w = Math.max(26, ann.width || 28);
        const h = Math.max(26, ann.height || 28);
        ctx.fillStyle = ann.color || '#fef08a';
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 5);
        ctx.fill();
        ctx.strokeStyle = '#ca8a04';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // Líneas sutiles simulando nota
        ctx.strokeStyle = '#92400e';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(x + 6, y + 9);
        ctx.lineTo(x + w - 6, y + 9);
        ctx.moveTo(x + 6, y + 14);
        ctx.lineTo(x + w - 8, y + 14);
        ctx.moveTo(x + 6, y + 19);
        ctx.lineTo(x + w - 11, y + 19);
        ctx.stroke();
        if (selectedId === ann.id && ann.text) {
          const preview = ann.text.length > 42 ? `${ann.text.slice(0, 42)}…` : ann.text;
          ctx.font = '11px "Noto Sans", "Liberation Sans", sans-serif';
          const tw = Math.min(220, ctx.measureText(preview).width + 14);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          ctx.beginPath();
          ctx.roundRect(x + w + 6, y, tw, 24, 5);
          ctx.fill();
          ctx.fillStyle = '#f8fafc';
          ctx.textBaseline = 'middle';
          ctx.fillText(preview, x + w + 13, y + 12);
        }
      } else if (ann.kind === 'stamp') {
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(ann.x, ann.y, ann.width, ann.height, 4);
        ctx.stroke();
        ctx.fillStyle = ann.color || '#dc2626';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ann.stampLabel || 'APROBADO', ann.x + ann.width / 2, ann.y + ann.height / 2);
      } else if (ann.kind === 'draw' && ann.points && ann.points.length > 1) {
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.lineWidth = Math.max(1, ann.strokeWidth || 2.5);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(ann.points[0].x, ann.points[0].y);
        for (let i = 1; i < ann.points.length; i++) {
          ctx.lineTo(ann.points[i].x, ann.points[i].y);
        }
        ctx.stroke();
      }
      if (selectedId === ann.id) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 2]);
        ctx.strokeRect(ann.x - 3, ann.y - 3, ann.width + 6, ann.height + 6);
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    if (livePreview) {
      ctx.save();
      if (livePreview.kind === 'highlight' && livePreview.width && livePreview.height) {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = livePreview.color || '#fde047';
        ctx.fillRect(livePreview.x ?? 0, livePreview.y ?? 0, livePreview.width, livePreview.height);
        ctx.globalAlpha = 0.9;
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1;
        ctx.strokeRect(livePreview.x ?? 0, livePreview.y ?? 0, livePreview.width, livePreview.height);
      } else if (livePreview.kind === 'draw' && livePreview.points && livePreview.points.length > 1) {
        ctx.strokeStyle = livePreview.color || '#dc2626';
        ctx.lineWidth = Math.max(1, livePreview.strokeWidth || 2.5);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(livePreview.points[0].x, livePreview.points[0].y);
        for (let i = 1; i < livePreview.points.length; i++) {
          ctx.lineTo(livePreview.points[i].x, livePreview.points[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** Extrae los metadatos editables incrustados por Weave (`weave-pdf-state.json`) si existen en el PDF. */
  async extractWeaveEmbeddedState(): Promise<Partial<PdfDocumentState> | null> {
    if (!this.docProxy) return null;
    try {
      const getAttachments = (this.docProxy as unknown as {
        getAttachments?: () => Promise<Record<string, { filename?: string; content?: Uint8Array }> | null>;
      }).getAttachments;
      if (!getAttachments) return null;
      const attachments = await getAttachments.call(this.docProxy);
      if (!attachments) return null;
      const entry =
        attachments['weave-pdf-state.json'] ??
        Object.values(attachments).find((a) => a?.filename === 'weave-pdf-state.json');
      if (!entry?.content) return null;
      const jsonText = new TextDecoder().decode(entry.content);
      const parsed = JSON.parse(jsonText) as Partial<PdfDocumentState>;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  /** Extrae el árbol de marcadores/índice (Outline) del PDF digital si existe. */
  async getOutline(): Promise<PdfOutlineNode[]> {
    if (!this.docProxy) return [];
    try {
      const raw = await this.docProxy.getOutline();
      if (!raw || !raw.length) return [];
      const mapItems = async (items: typeof raw, prefix: string): Promise<PdfOutlineNode[]> => {
        const out: PdfOutlineNode[] = [];
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const id = `${prefix}-${i}`;
          const pageIndex = item.dest ? await this.resolveDestToPageIndex(item.dest) : null;
          const children = item.items?.length ? await mapItems(item.items, id) : [];
          out.push({
            id,
            title: (item.title || '').trim() || 'Sin título',
            pageIndex,
            url: item.url || undefined,
            bold: item.bold,
            italic: item.italic,
            items: children,
          });
        }
        return out;
      };
      return await mapItems(raw, 'ol');
    } catch {
      return [];
    }
  }

  private async resolveDestToPageIndex(dest: unknown): Promise<number | null> {
    if (!this.docProxy || !dest) return null;
    try {
      const resolved = typeof dest === 'string' ? await this.docProxy.getDestination(dest) : dest;
      if (!Array.isArray(resolved) || resolved.length === 0) return null;
      const ref = resolved[0];
      if (typeof ref === 'number') return ref;
      if (ref && typeof ref === 'object') {
        return await this.docProxy.getPageIndex(ref as Parameters<PdfJsDocument['getPageIndex']>[0]);
      }
      return null;
    } catch {
      return null;
    }
  }

  /** Extrae spans ligeros para selección de texto nativa (solo páginas visibles, LRU max 5). */
  async getPageTextSpans(pageMeta: PdfPageMeta): Promise<PdfTextSpan[]> {
    if (!this.docProxy) return [];
    const cacheKey = `${pageMeta.id}:${pageMeta.rotationDeg}`;
    const cached = this.textSpanCache.get(cacheKey);
    if (cached) {
      this.textSpanCache.delete(cacheKey);
      this.textSpanCache.set(cacheKey, cached);
      return cached;
    }

    const lib = await this.ensurePdfJs();
    const pdfPageNum = Math.max(1, Math.min(this.docProxy.numPages, pageMeta.sourcePageIndex + 1));
    const page = await this.getManagedPage(pdfPageNum);
    const viewport = page.getViewport({ scale: 1, rotation: pageMeta.rotationDeg });
    const content = await page.getTextContent();
    const styles = content.styles as Record<string, { fontFamily?: string }> | undefined;

    const spans: PdfTextSpan[] = [];
    for (const raw of content.items) {
      const item = raw as { str?: string; transform?: number[]; width?: number; height?: number; fontName?: string };
      if (!item.str || !Array.isArray(item.transform)) continue;
      const tx = lib.Util.transform(viewport.transform, item.transform);
      const fontSize = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12);
      let rotationDeg = Math.round((Math.atan2(tx[1], tx[0]) * 180) / Math.PI);
      if (Math.abs(rotationDeg) <= 2) rotationDeg = 0;
      else if (Math.abs(rotationDeg + 90) <= 2) rotationDeg = -90;
      else if (Math.abs(rotationDeg - 90) <= 2) rotationDeg = 90;
      else if (Math.abs(Math.abs(rotationDeg) - 180) <= 2) rotationDeg = 180;

      const x = tx[4];
      const y = rotationDeg === 0 ? tx[5] - fontSize : tx[5];
      const width = Math.max(4, item.width || item.str.length * fontSize * 0.55);
      const height = Math.max(fontSize * 1.15, item.height || fontSize * 1.15);
      const styleFamily = item.fontName ? String(styles?.[item.fontName]?.fontFamily || 'sans-serif') : 'sans-serif';
      spans.push({ str: item.str, x, y, width, height, fontSize, fontFamily: styleFamily, rotationDeg });
    }

    this.textSpanCache.set(cacheKey, spans);
    while (this.textSpanCache.size > 5) {
      const oldest = this.textSpanCache.keys().next().value;
      if (oldest === undefined) break;
      this.textSpanCache.delete(oldest);
    }
    return spans;
  }

  /** Extrae enlaces navegables internos/externos de la página (anotaciones Link del PDF). */
  async getPageLinks(pageMeta: PdfPageMeta): Promise<PdfPageLink[]> {
    if (!this.docProxy) return [];
    const cacheKey = `${pageMeta.id}:${pageMeta.rotationDeg}`;
    const cached = this.pageLinkCache.get(cacheKey);
    if (cached) {
      this.pageLinkCache.delete(cacheKey);
      this.pageLinkCache.set(cacheKey, cached);
      return cached;
    }

    const pdfPageNum = Math.max(1, Math.min(this.docProxy.numPages, pageMeta.sourcePageIndex + 1));
    const page = await this.getManagedPage(pdfPageNum);
    const viewport = page.getViewport({ scale: 1, rotation: pageMeta.rotationDeg });
    const annotations = await page.getAnnotations();
    const links: PdfPageLink[] = [];

    for (let i = 0; i < annotations.length; i++) {
      const ann = annotations[i] as {
        subtype?: string;
        rect?: number[];
        dest?: unknown;
        url?: string;
      };
      if (ann.subtype !== 'Link' || !Array.isArray(ann.rect) || ann.rect.length < 4) continue;
      const p1 = viewport.convertToViewportPoint(ann.rect[0], ann.rect[1]);
      const p2 = viewport.convertToViewportPoint(ann.rect[2], ann.rect[3]);
      const x = Math.min(p1[0], p2[0]);
      const y = Math.min(p1[1], p2[1]);
      const width = Math.abs(p2[0] - p1[0]);
      const height = Math.abs(p2[1] - p1[1]);
      if (width < 2 || height < 2) continue;

      const targetPageIndex = ann.dest ? await this.resolveDestToPageIndex(ann.dest) : null;
      const url = typeof ann.url === 'string' && ann.url.trim() ? ann.url.trim() : undefined;
      if (targetPageIndex === null && !url) continue;

      links.push({
        id: `link-${pageMeta.pageIndex}-${i}`,
        x,
        y,
        width,
        height,
        targetPageIndex,
        url,
      });
    }

    this.pageLinkCache.set(cacheKey, links);
    while (this.pageLinkCache.size > 6) {
      const oldest = this.pageLinkCache.keys().next().value;
      if (oldest === undefined) break;
      this.pageLinkCache.delete(oldest);
    }
    return links;
  }

  /** Busca texto en todo el PDF liberando páginas no cacheadas para mantener baja la RAM. */
  async searchDocument(
    query: string,
    pages: PdfPageMeta[],
    extraTextBlocks: PdfTextBlock[],
  ): Promise<PdfSearchMatch[]> {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const lib = await this.ensurePdfJs();
    const matches: PdfSearchMatch[] = [];
    const pagesWithNativeText = new Set<number>();

    if (this.docProxy) {
      for (let i = 0; i < pages.length; i++) {
        const pageMeta = pages[i];
        const pdfPageNum = Math.max(1, Math.min(this.docProxy.numPages, pageMeta.sourcePageIndex + 1));
        const wasCached = this.pageCache.has(pdfPageNum);
        const page = wasCached ? this.pageCache.get(pdfPageNum)! : await this.docProxy.getPage(pdfPageNum);
        try {
          const viewport = page.getViewport({ scale: 1, rotation: pageMeta.rotationDeg });
          const content = await page.getTextContent();
          for (let j = 0; j < content.items.length; j++) {
            const item = content.items[j] as { str?: string; transform?: number[]; width?: number; height?: number };
            const str = item.str || '';
            if (!str || !Array.isArray(item.transform)) continue;
            pagesWithNativeText.add(pageMeta.pageIndex);
            const lower = str.toLowerCase();
            let pos = lower.indexOf(q);
            while (pos !== -1) {
              const tx = lib.Util.transform(viewport.transform, item.transform);
              const fontSize = Math.max(6, Math.hypot(tx[2], tx[3]) || Math.hypot(tx[0], tx[1]) || 12);
              const totalW = Math.max(8, item.width || str.length * fontSize * 0.55);
              const charW = totalW / Math.max(1, str.length);
              matches.push({
                id: `m-${pageMeta.pageIndex}-${j}-${pos}`,
                pageIndex: pageMeta.pageIndex,
                x: tx[4] + pos * charW,
                y: tx[5] - fontSize,
                width: Math.max(8, q.length * charW),
                height: Math.max(fontSize * 1.2, item.height || fontSize * 1.2),
                excerpt: str.trim(),
              });
              pos = lower.indexOf(q, pos + q.length);
            }
          }
        } finally {
          if (!wasCached) {
            page.cleanup();
          }
        }
      }
    }

    for (const block of extraTextBlocks) {
      if (block.deleted) continue;
      if (pagesWithNativeText.has(block.pageIndex) && !block.edited && block.originalText !== '') continue;
      const lower = block.text.toLowerCase();
      if (lower.includes(q)) {
        matches.push({
          id: `mb-${block.id}`,
          pageIndex: block.pageIndex,
          x: block.x,
          y: block.y,
          width: block.width,
          height: block.height,
          excerpt: block.text.slice(0, 80),
        });
      }
    }

    return matches;
  }
}
