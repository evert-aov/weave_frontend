import type {
  PdfAnnotationItem,
  PdfBatesConfig,
  PdfDocumentState,
  PdfFormFieldItem,
  PdfImageOverlay,
  PdfOutlineNode,
  PdfPageLink,
  PdfPageMeta,
  PdfRedactionRegion,
  PdfSearchMatch,
  PdfStructuralConfig,
  PdfTextBlock,
  PdfTextSpan,
} from '../models/pdf-document.model';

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
  ): Promise<void> {
    if (!this.nativeDocId) return;
    const crop = pageMeta.cropMarginsPt;
    const visibleW = Math.max(120, pageMeta.widthPt - crop.left - crop.right);
    const visibleH = Math.max(120, pageMeta.heightPt - crop.top - crop.bottom);
    const cssW = Math.round(visibleW * zoom);
    const cssH = Math.round(visibleH * zoom);
    const rawDpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, zoom > 1.25 ? 1 : 1.25) : 1;
    const maxPixels = 1_500_000;
    const dpr = Math.max(0.5, Math.min(rawDpr, Math.sqrt(maxPixels / Math.max(1, cssW * cssH))));
    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    const dpi = Math.max(72, Math.min(180, Math.round(72 * zoom * dpr)));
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
    canvas.style.height = `${cssH}px`;
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;

    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = state.structural.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);

    // Capas editables de Weave encima de la página rasterizada nativamente por Rust + Poppler/Cairo
    const pageTextBlocks = state.textBlocks.filter((b) => b.pageIndex === pageMeta.pageIndex);
    this.drawEditedTextBlocks(ctx, pageTextBlocks, selectedId);

    const pageImages = state.images.filter((im) => im.pageIndex === pageMeta.pageIndex);
    await this.drawImages(ctx, pageImages, selectedId);

    this.drawStructuralLayer(ctx, visibleW, visibleH, pageMeta.pageIndex, state.structural);
    if (state.bates.enabled) {
      this.drawBatesStamp(ctx, visibleW, visibleH, pageMeta.pageIndex, state.bates);
    }
    const pageAnns = state.annotations.filter((a) => a.pageIndex === pageMeta.pageIndex);
    this.drawAnnotations(ctx, pageAnns, selectedId);
    const pageFields = state.formFields.filter((f) => f.pageIndex === pageMeta.pageIndex);
    this.drawFormFields(ctx, pageFields, selectedId);
    const pageRedactions = state.security.redactions.filter((r) => r.pageIndex === pageMeta.pageIndex);
    this.drawRedactions(ctx, pageRedactions, selectedId);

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

    const firstContent = await firstPage.getTextContent();
    const textBlocks = this.groupTextItemsIntoParagraphs(
      firstContent.items,
      firstContent.styles as Record<string, { fontFamily?: string }>,
      firstPage.commonObjs,
      firstViewport,
      0,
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
    const content = await page.getTextContent();
    const blocks = this.groupTextItemsIntoParagraphs(
      content.items,
      content.styles as Record<string, { fontFamily?: string }>,
      page.commonObjs,
      viewport,
      pageMeta.pageIndex,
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
  ): Promise<void> {
    if (this.nativeDocId) {
      await this.renderNativePageToCanvas(canvas, pageMeta, state, zoom, selectedId);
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
    // Presupuesto máximo de píxeles (~1.5 MP ≈ 6 MB RGBA por página) para reducir texturas GPU y GPUReclaim.
    const rawDpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, zoom > 1.25 ? 1 : 1.25) : 1;
    const maxPixels = 1_500_000;
    const dpr = Math.max(0.5, Math.min(rawDpr, Math.sqrt(maxPixels / Math.max(1, cssW * cssH))));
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
      offCtx.save();
      offCtx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      offCtx.fillStyle = bgColor;
      offCtx.fillRect(0, 0, visibleW, visibleH);
      offCtx.translate(-crop.left, -crop.top);
      const renderTask = page.render({
        canvasContext: offCtx,
        viewport: baseViewport,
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
      offCtx.restore();
      this.setCachedBaseBitmap(baseKey, offscreen);
      baseBitmap = offscreen;
    }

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

    // 3. Capas editables de texto con reflow automático + indicador visual de selección
    const pageTextBlocks = state.textBlocks.filter((b) => b.pageIndex === pageMeta.pageIndex);
    this.drawEditedTextBlocks(ctx, pageTextBlocks, selectedId);

    // 4. Imágenes insertadas / reemplazadas / recortadas
    const pageImages = state.images.filter((img) => img.pageIndex === pageMeta.pageIndex);
    await this.drawImages(ctx, pageImages, selectedId);

    // 5. Elementos estructurales (encabezado, pie, marca de agua, enlaces, multimedia)
    this.drawStructuralLayer(ctx, visibleW, visibleH, pageMeta.pageIndex, state.structural);

    // 6. Numeración Bates
    if (state.bates.enabled) {
      this.drawBatesStamp(ctx, visibleW, visibleH, pageMeta.pageIndex, state.bates);
    }

    // 7. Anotaciones (resaltado, subrayado, tachado, notas adhesivas, sellos, dibujo)
    const pageAnns = state.annotations.filter((a) => a.pageIndex === pageMeta.pageIndex);
    this.drawAnnotations(ctx, pageAnns, selectedId);

    // 8. Campos de formulario y firmas
    const pageFields = state.formFields.filter((f) => f.pageIndex === pageMeta.pageIndex);
    this.drawFormFields(ctx, pageFields, selectedId);

    // 9. Regiones de censura (Redaction)
    const pageRedactions = state.security.redactions.filter((r) => r.pageIndex === pageMeta.pageIndex);
    this.drawRedactions(ctx, pageRedactions, selectedId);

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

  private resolvePdfFontMetadata(
    rawPdfFontName: string,
    styleFontFamily: string,
  ): { fontFamily: string; bold: boolean; italic: boolean } {
    const clean = rawPdfFontName.replace(/^[A-Z]{6}\+/, '');
    const lower = clean.toLowerCase();
    const bold = /bold|black|heavy|semibold|demibold|medi(um)?/.test(lower);
    const italic = /italic|oblique|slant/.test(lower);

    let fontFamily = 'Arial, Helvetica, sans-serif';
    if (/times|roman/.test(lower)) fontFamily = '"Times New Roman", Times, serif';
    else if (/calibri/.test(lower)) fontFamily = 'Calibri, Candara, Segoe, Optima, sans-serif';
    else if (/aptos/.test(lower)) fontFamily = 'Aptos, Calibri, Inter, sans-serif';
    else if (/arialblack|arial-black/.test(lower)) fontFamily = '"Arial Black", Arial, sans-serif';
    else if (/arial|helvetica/.test(lower)) fontFamily = 'Arial, Helvetica, sans-serif';
    else if (/cambria/.test(lower)) fontFamily = 'Cambria, Georgia, serif';
    else if (/georgia/.test(lower)) fontFamily = 'Georgia, serif';
    else if (/merriweather/.test(lower)) fontFamily = 'Merriweather, serif';
    else if (/verdana/.test(lower)) fontFamily = 'Verdana, Geneva, sans-serif';
    else if (/tahoma/.test(lower)) fontFamily = 'Tahoma, Geneva, sans-serif';
    else if (/courier|consolas/.test(lower)) fontFamily = '"Courier New", Courier, monospace';
    else if (/fira/.test(lower)) fontFamily = '"Fira Code", monospace';
    else if (/inter/.test(lower)) fontFamily = 'Inter, sans-serif';
    else if (styleFontFamily === 'serif') fontFamily = '"Times New Roman", Times, serif';
    else if (styleFontFamily === 'monospace') fontFamily = '"Courier New", Courier, monospace';

    return { fontFamily, bold, italic };
  }

  private groupTextItemsIntoParagraphs(
    items: Array<unknown>,
    styles: Record<string, { fontFamily?: string }> | undefined,
    commonObjs: { has?: (id: string) => boolean; get?: (id: string) => unknown } | undefined,
    viewport: import('pdfjs-dist').PageViewport,
    pageIndex: number,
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
      const fontSize = Math.max(8, Math.round(Math.hypot(item.transform[0], item.transform[1]) || 12));
      const x = item.transform[4];
      const y = viewport.height - item.transform[5] - fontSize;
      const width = Math.max(24, item.width || str.length * fontSize * 0.55);
      const height = Math.max(fontSize * 1.25, item.height || fontSize * 1.25);

      let rawPdfName = '';
      if (item.fontName && commonObjs?.has?.(item.fontName)) {
        try {
          rawPdfName = String((commonObjs.get?.(item.fontName) as { name?: string })?.name || '');
        } catch {
          rawPdfName = '';
        }
      }
      const styleFamily = item.fontName ? String(styles?.[item.fontName]?.fontFamily || '') : '';
      const meta = this.resolvePdfFontMetadata(rawPdfName || item.fontName || '', styleFamily);

      const prev = rawLines[rawLines.length - 1];
      if (prev && Math.abs(prev.y - y) <= fontSize * 0.55 && x - (prev.x + prev.width) < fontSize * 1.5) {
        prev.text += ` ${str}`;
        prev.width = Math.max(prev.width, x + width - prev.x);
      } else {
        rawLines.push({
          x,
          y,
          width,
          height,
          fontSize,
          fontFamily: meta.fontFamily,
          bold: meta.bold,
          italic: meta.italic,
          text: str,
        });
      }
    }

    const blocks: PdfTextBlock[] = [];
    for (const line of rawLines) {
      const prevBlock = blocks[blocks.length - 1];
      if (
        prevBlock &&
        Math.abs(prevBlock.x - line.x) < 28 &&
        line.y - (prevBlock.y + prevBlock.height) < line.fontSize * 0.9 &&
        Math.abs(prevBlock.fontSize - line.fontSize) <= 2 &&
        prevBlock.bold === line.bold &&
        prevBlock.italic === line.italic &&
        prevBlock.fontFamily === line.fontFamily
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
          color: '#111827',
          bold: line.bold,
          italic: line.italic,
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
        const lines = this.wrapText(ctx, block.text, Math.max(40, block.width));
        const lineStep = block.fontSize * 1.3;
        const drawnHeight = Math.max(block.height, lines.length * lineStep);

        const hasHighlight = Boolean(block.highlightColor && block.highlightColor !== 'transparent');
        if (!block.transparentBg || hasHighlight) {
          ctx.fillStyle = hasHighlight ? block.highlightColor! : '#ffffff';
          ctx.fillRect(block.x - 2, block.y - 2, block.width + 4, drawnHeight + 6);
        }

        ctx.fillStyle = block.color || '#111827';
        lines.forEach((line, idx) => {
          const ly = block.y + idx * lineStep;
          ctx.fillText(line, block.x, ly);
          if (block.underline || block.strike) {
            const tw = ctx.measureText(line).width;
            ctx.strokeStyle = block.color || '#111827';
            ctx.lineWidth = Math.max(1, block.fontSize * 0.07);
            ctx.beginPath();
            if (block.underline) {
              ctx.moveTo(block.x, ly + block.fontSize * 1.02);
              ctx.lineTo(block.x + tw, ly + block.fontSize * 1.02);
            }
            if (block.strike) {
              ctx.moveTo(block.x, ly + block.fontSize * 0.55);
              ctx.lineTo(block.x + tw, ly + block.fontSize * 0.55);
            }
            ctx.stroke();
          }
        });
        if (isSelected) {
          ctx.strokeStyle = '#2563eb';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(block.x - 3, block.y - 3, block.width + 6, drawnHeight + 6);
        }
      } else if (isSelected) {
        ctx.fillStyle = 'rgba(37, 99, 235, 0.10)';
        ctx.fillRect(block.x - 3, block.y - 3, block.width + 6, block.height + 6);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 2]);
        ctx.strokeRect(block.x - 3, block.y - 3, block.width + 6, block.height + 6);
      }
      ctx.restore();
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

  private async drawImages(
    ctx: CanvasRenderingContext2D,
    images: PdfImageOverlay[],
    selectedId: string | null,
  ): Promise<void> {
    for (const imgItem of images) {
      const img = await this.loadHtmlImage(imgItem.dataUrl);
      if (!img) continue;
      const sx = (imgItem.cropLeftPct / 100) * img.naturalWidth;
      const sy = (imgItem.cropTopPct / 100) * img.naturalHeight;
      const sw = Math.max(1, img.naturalWidth * (1 - (imgItem.cropLeftPct + imgItem.cropRightPct) / 100));
      const sh = Math.max(1, img.naturalHeight * (1 - (imgItem.cropTopPct + imgItem.cropBottomPct) / 100));
      ctx.drawImage(img, sx, sy, sw, sh, imgItem.x, imgItem.y, imgItem.width, imgItem.height);
      if (selectedId === imgItem.id) {
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(imgItem.x, imgItem.y, imgItem.width, imgItem.height);
        ctx.restore();
      }
    }
  }

  private loadHtmlImage(dataUrl: string): Promise<HTMLImageElement | null> {
    const cached = this.imageCache.get(dataUrl);
    if (cached) return Promise.resolve(cached);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        this.imageCache.set(dataUrl, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  private drawStructuralLayer(
    ctx: CanvasRenderingContext2D,
    pageW: number,
    pageH: number,
    pageIndex: number,
    structural: PdfStructuralConfig,
  ): void {
    ctx.save();
    if (structural.headerText) {
      ctx.font = '10px sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      ctx.fillText(structural.headerText, pageW / 2, 22);
    }
    if (structural.footerText) {
      ctx.font = '10px sans-serif';
      ctx.fillStyle = '#475569';
      ctx.textAlign = 'center';
      ctx.fillText(`${structural.footerText} · Pág. ${pageIndex + 1}`, pageW / 2, pageH - 14);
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
    for (const link of structural.links.filter((l) => l.pageIndex === pageIndex)) {
      ctx.strokeStyle = '#0284c7';
      ctx.setLineDash([4, 2]);
      ctx.strokeRect(link.x, link.y, link.width, link.height);
      ctx.setLineDash([]);
    }
    for (const m of structural.media.filter((item) => item.pageIndex === pageIndex)) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.fillRect(m.x, m.y, 170, 26);
      ctx.fillStyle = '#ffffff';
      ctx.font = '11px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(`[${m.kind.toUpperCase()}] ${m.title}`, m.x + 8, m.y + 17);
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
  ): void {
    for (const ann of anns) {
      ctx.save();
      if (ann.kind === 'highlight') {
        ctx.globalAlpha = 0.35;
        ctx.fillStyle = ann.color || '#fde047';
        ctx.fillRect(ann.x, ann.y, ann.width, ann.height);
      } else if (ann.kind === 'underline') {
        ctx.strokeStyle = ann.color || '#2563eb';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ann.x, ann.y + ann.height);
        ctx.lineTo(ann.x + ann.width, ann.y + ann.height);
        ctx.stroke();
      } else if (ann.kind === 'strike') {
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ann.x, ann.y + ann.height / 2);
        ctx.lineTo(ann.x + ann.width, ann.y + ann.height / 2);
        ctx.stroke();
      } else if (ann.kind === 'sticky' || ann.kind === 'comment') {
        ctx.fillStyle = ann.color || '#fef08a';
        ctx.fillRect(ann.x, ann.y, 26, 26);
        ctx.strokeStyle = '#ca8a04';
        ctx.strokeRect(ann.x, ann.y, 26, 26);
        ctx.fillStyle = '#713f12';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText('N', ann.x + 8, ann.y + 18);
      } else if (ann.kind === 'stamp') {
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.lineWidth = 2;
        ctx.strokeRect(ann.x, ann.y, ann.width, ann.height);
        ctx.fillStyle = ann.color || '#dc2626';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ann.stampLabel || 'APROBADO', ann.x + ann.width / 2, ann.y + ann.height / 2);
      } else if (ann.kind === 'draw' && ann.points && ann.points.length > 1) {
        ctx.strokeStyle = ann.color || '#dc2626';
        ctx.lineWidth = 2.2;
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
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(ann.x - 2, ann.y - 2, ann.width + 4, ann.height + 4);
      }
      ctx.restore();
    }
  }

  private drawFormFields(
    ctx: CanvasRenderingContext2D,
    fields: PdfFormFieldItem[],
    selectedId: string | null,
  ): void {
    for (const f of fields) {
      ctx.save();
      ctx.fillStyle = 'rgba(219, 234, 254, 0.45)';
      ctx.fillRect(f.x, f.y, f.width, f.height);
      ctx.strokeStyle = selectedId === f.id ? '#1d4ed8' : '#3b82f6';
      ctx.lineWidth = selectedId === f.id ? 2 : 1;
      ctx.strokeRect(f.x, f.y, f.width, f.height);
      ctx.fillStyle = '#0f172a';
      ctx.font = '11px sans-serif';
      ctx.textBaseline = 'middle';
      if (f.kind === 'checkbox') {
        if (f.value) ctx.fillText('X', f.x + 5, f.y + f.height / 2);
      } else if (f.kind === 'signature') {
        ctx.font = 'italic 13px serif';
        ctx.fillText(String(f.value || 'Firma electrónica'), f.x + 6, f.y + f.height / 2);
      } else {
        ctx.fillText(String(f.value || f.name), f.x + 6, f.y + f.height / 2);
      }
      ctx.restore();
    }
  }

  private drawRedactions(
    ctx: CanvasRenderingContext2D,
    redactions: PdfRedactionRegion[],
    selectedId: string | null,
  ): void {
    for (const r of redactions) {
      ctx.save();
      if (r.applied) {
        ctx.fillStyle = '#000000';
        ctx.fillRect(r.x, r.y, r.width, r.height);
      } else {
        ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
        ctx.fillRect(r.x, r.y, r.width, r.height);
        ctx.strokeStyle = selectedId === r.id ? '#991b1b' : '#dc2626';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(r.x, r.y, r.width, r.height);
      }
      ctx.restore();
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
      const x = tx[4];
      const y = tx[5] - fontSize;
      const width = Math.max(4, item.width || item.str.length * fontSize * 0.55);
      const height = Math.max(fontSize * 1.15, item.height || fontSize * 1.15);
      const styleFamily = item.fontName ? String(styles?.[item.fontName]?.fontFamily || 'sans-serif') : 'sans-serif';
      spans.push({ str: item.str, x, y, width, height, fontSize, fontFamily: styleFamily });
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
