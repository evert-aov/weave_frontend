import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CanvasEditSession } from '../engine/canvas-edit-session';
import { attachCanvasPdfNavigation } from '../engine/canvas-pdf-links';
import { NativePdfDocument } from '../../../shared/pdf/native-pdf-writer';
import {
  parseCanvasPdfFont,
  pdfDeadline,
  renderWordCanvasPdf,
  renderWordPdf,
  snapshotWordSheets,
  toWinAnsiPdfText,
} from './word-pdf-export';

const pdfCalls = vi.hoisted(() => ({
  enableEmbeddedFonts: false,
  addFileToVFS: vi.fn(),
  addFont: vi.fn(),
  addPage: vi.fn(),
  addImage: vi.fn(),
  deletePage: vi.fn(),
  setFont: vi.fn(),
  setFontSize: vi.fn(),
  setTextColor: vi.fn(),
  setFillColor: vi.fn(),
  setDrawColor: vi.fn(),
  setLineWidth: vi.fn(),
  rect: vi.fn(),
  line: vi.fn(),
  text: vi.fn(),
  setPage: vi.fn(),
  link: vi.fn(),
  outlineAdd: vi.fn(),
}));

beforeEach(() => {
  const proto = NativePdfDocument.prototype;
  const origAddPage = proto.addPage;
  vi.spyOn(proto, 'addPage').mockImplementation(function (this: NativePdfDocument, ...args: [any?, any?]) {
    pdfCalls.addPage(...args);
    return origAddPage.apply(this, args);
  });
  const origAddImage = proto.addImage;
  vi.spyOn(proto, 'addImage').mockImplementation(function (this: NativePdfDocument, ...args: Parameters<NativePdfDocument['addImage']>) {
    pdfCalls.addImage(...args);
    return origAddImage.apply(this, args);
  });
  const origDeletePage = proto.deletePage;
  vi.spyOn(proto, 'deletePage').mockImplementation(function (this: NativePdfDocument, n: number) {
    pdfCalls.deletePage(n);
    return origDeletePage.call(this, n);
  });
  const origSetFont = proto.setFont;
  vi.spyOn(proto, 'setFont').mockImplementation(function (this: NativePdfDocument, ...args: Parameters<NativePdfDocument['setFont']>) {
    pdfCalls.setFont(...args);
    return origSetFont.apply(this, args);
  });
  const origSetFontSize = proto.setFontSize;
  vi.spyOn(proto, 'setFontSize').mockImplementation(function (this: NativePdfDocument, s: number) {
    pdfCalls.setFontSize(s);
    return origSetFontSize.call(this, s);
  });
  const origText = proto.text;
  vi.spyOn(proto, 'text').mockImplementation(function (this: NativePdfDocument, ...args: Parameters<NativePdfDocument['text']>) {
    pdfCalls.text(...args);
    return origText.apply(this, args);
  });
  const origSetPage = proto.setPage;
  vi.spyOn(proto, 'setPage').mockImplementation(function (this: NativePdfDocument, p: number) {
    pdfCalls.setPage(p);
    return origSetPage.call(this, p);
  });
  const origLink = proto.link;
  vi.spyOn(proto, 'link').mockImplementation(function (this: NativePdfDocument, ...args: Parameters<NativePdfDocument['link']>) {
    pdfCalls.link(...args);
    return origLink.apply(this, args);
  });
  const origOutput = proto.output;
  vi.spyOn(proto, 'output').mockImplementation(function (this: NativePdfDocument, type: any) {
    const out = this.outline;
    if (out && !(out as any).__spied) {
      const origAdd = out.add.bind(out);
      out.add = ((parent: any, title: string, opts: { pageNumber: number }) => {
        const node = origAdd(parent, title, opts);
        pdfCalls.outlineAdd(parent, title, opts);
        return node;
      }) as any;
      (out as any).__spied = true;
    }
    return origOutput.call(this, type);
  });
  vi.spyOn(proto, 'addFileToVFS').mockImplementation(function (this: NativePdfDocument, f: string, b: string) {
    pdfCalls.addFileToVFS(f, b);
    return this;
  });
  vi.spyOn(proto, 'addFont').mockImplementation(function (this: NativePdfDocument, f: string, fam: string, st?: any) {
    if (!pdfCalls.enableEmbeddedFonts) throw new Error('disabled');
    pdfCalls.addFont(f, fam, st);
    return this;
  });
  vi.spyOn(proto, 'getFont').mockImplementation(() => {
    if (!pdfCalls.enableEmbeddedFonts) return {};
    return {
      metadata: {
        cmap: new Map([[0x2192, 1]]),
        characterToGlyph(cp: number) {
          return cp <= 0xff || this.cmap.has(cp) ? cp : 0;
        },
      },
    };
  });
});

afterEach(() => {
  pdfCalls.enableEmbeddedFonts = false;
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('Word PDF layout snapshot', () => {
  it('preserves sheet and table dimensions without mutating the zoomed editable document', () => {
    const host = document.createElement('div');
    host.style.transform = 'scale(1.5)';
    host.innerHTML = '<section style="width:816px;height:1056px;padding:48px;box-sizing:border-box"><button class="no-print">Eliminar</button><table style="width:600px"><tr style="height:27px"><td contenteditable="true" style="padding:2px 4px;width:120px"><p style="margin:0;line-height:16px">10:00</p></td></tr></table></section>';
    document.body.append(host);
    const sheet = host.firstElementChild as HTMLElement;
    const original = host.outerHTML;
    const [clone] = snapshotWordSheets([sheet]);
    expect(clone.style.width).toBe('816px');
    expect(clone.style.height).toBe('1056px');
    for (const selector of ['table', 'tr', 'td', 'p']) {
      const source = sheet.querySelector(selector)!;
      const copy = clone.querySelector(selector) as HTMLElement;
      for (const property of ['width', 'height', 'padding-top', 'padding-bottom', 'line-height']) {
        expect(copy.style.getPropertyValue(property)).toBe(getComputedStyle(source).getPropertyValue(property));
      }
    }
    expect(clone.querySelector('.no-print')).toBeNull();
    expect(clone.querySelector('[contenteditable]')).toBeNull();
    expect(host.outerHTML).toBe(original);
  });

  it('finishes a multipage export without waiting for animation frames or loading app stylesheets', async () => {
    vi.stubGlobal('requestAnimationFrame', () => { throw new Error('background tab cannot advance'); });
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '', fillRect: vi.fn(), drawImage: vi.fn(),
    } as any);
    const sheets = Array.from({ length: 2 }, () => {
      const sheet = document.createElement('section');
      sheet.style.cssText = 'width:816px;height:1056px';
      return sheet;
    });
    const progress = vi.fn();
    const pdf = await renderWordPdf(sheets, progress);
    expect(pdf.size).toBeGreaterThan(0);
    expect(pdfCalls.addPage).toHaveBeenCalledTimes(2);
    expect(pdfCalls.addPage).toHaveBeenCalledWith([612, 792], 'portrait');
    expect(pdfCalls.addImage).toHaveBeenCalledTimes(2);
    expect(progress).toHaveBeenCalledWith('Exportando página 2 de 2…');
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('reports a rejected browser image load instead of waiting forever', async () => {
    vi.stubGlobal('Image', class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(value: string) { if (value) queueMicrotask(() => this.onerror?.()); }
    });
    const sheet = document.createElement('section');
    sheet.style.cssText = 'width:816px;height:1056px';
    await expect(renderWordPdf([sheet])).rejects.toThrow('El navegador no pudo dibujar');
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('bounds an unresponsive resource and clears its timeout', async () => {
    vi.useFakeTimers();
    const pending = pdfDeadline(new Promise(() => {}), 'imagen', 100);
    const assertion = expect(pending).rejects.toThrow('Tiempo agotado: imagen');
    await vi.advanceTimersByTimeAsync(100);
    await assertion;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('renders Canvas display lists with an invisible searchable/selectable PDF text layer', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      font: '',
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      setTransform: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      textBaseline: 'alphabetic',
    } as any);
    const progress = vi.fn();
    const pdf = await renderWordCanvasPdf(
      [
        {
          id: 'p1',
          revision: 1,
          width: 816,
          height: 1056,
          commands: [
            { kind: 'text', text: 'Capítulo 1', x: 96, y: 120, font: 'bold 16px "Times New Roman"', color: '#000' },
            { kind: 'text', text: 'Contenido APA.', x: 96, y: 160, font: 'italic 16px Arial', color: '#000' },
          ],
        },
        {
          id: 'p2',
          revision: 1,
          width: 816,
          height: 1056,
          commands: [
            { kind: 'text', text: 'Segunda página', x: 96, y: 120, font: '12px "Courier New", monospace', color: '#000' },
          ],
        },
      ],
      816,
      1056,
      progress,
    );
    expect(pdf.size).toBeGreaterThan(0);
    expect(pdfCalls.addPage).toHaveBeenCalledTimes(2);
    expect(pdfCalls.addImage).not.toHaveBeenCalled();
    expect(pdfCalls.setFont).toHaveBeenNthCalledWith(1, 'times', 'bold');
    expect(pdfCalls.setFont).toHaveBeenNthCalledWith(2, 'helvetica', 'italic');
    expect(pdfCalls.setFont).toHaveBeenNthCalledWith(3, 'courier', 'normal');
    expect(pdfCalls.setFontSize).toHaveBeenCalledWith(12);
    expect(pdfCalls.setFontSize).toHaveBeenCalledWith(9);
    expect(pdfCalls.text).toHaveBeenNthCalledWith(1, 'Capítulo 1', 72, 90, { baseline: 'alphabetic' });
    expect(pdfCalls.text).toHaveBeenNthCalledWith(2, 'Contenido APA.', 72, 120, { baseline: 'alphabetic' });
    expect(pdfCalls.text).toHaveBeenNthCalledWith(3, 'Segunda página', 72, 90, { baseline: 'alphabetic' });
    expect(progress).toHaveBeenCalledWith('Exportando página 2 de 2…');
  });

  it('adds clickable PDF TOC/anchor links and hierarchical outline bookmarks after deletePage(1)', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      font: '',
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      setTransform: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      textBaseline: 'alphabetic',
    } as any);

    const geometry = { width: 400, height: 140, top: 10, right: 10, bottom: 10, left: 10 };
    const measure = (s: string) => ({ width: [...s].length * 7, ascent: 8, descent: 2 });
    const session = new CanvasEditSession(geometry, { font: '10px serif', lineHeight: 14 }, measure);
    session.load([
      {
        id: 'toc-sec',
        html:
          '<div class="word-toc-page-section">' +
          '<p class="word-toc-header">Índice</p>' +
          '<p class="word-toc-entry" data-toc-target-id="h-intro" data-toc-page="99">' +
          '<span class="word-toc-title">1. Introducción</span>' +
          '<span class="word-toc-page">100</span>' +
          '</p>' +
          '<table class="word-toc-table"><tr><td><a href="#h-method">1.1 Método ..... 99</a></td></tr></table>' +
          '</div>',
      },
      {
        id: 'body-1',
        breakBefore: 'manual',
        html:
          '<h1 id="h-intro">1. Introducción</h1>' +
          '<p>Ir a <a href="#h-detail">detalle</a>.</p>' +
          '<h2 id="h-method">1.1 Método</h2>',
      },
      {
        id: 'body-2',
        breakBefore: 'manual',
        html: '<h3 id="h-detail">1.1.1 Detalle experimental</h3><p>Texto de cierre.</p>',
      },
    ]);

    const enriched = attachCanvasPdfNavigation(session.displayLists, session.engine.getSections());
    expect(enriched.length).toBeGreaterThanOrEqual(3);
    const introPageIdx = enriched[0].pdfLinks?.find(l => l.title?.includes('Introducción'))?.targetPageIndex;
    const detailPageIdx = enriched[0].pdfLinks?.find(l => l.title?.includes('Método'))?.targetPageIndex;
    expect(introPageIdx).toBeGreaterThanOrEqual(1);
    expect(detailPageIdx).toBeGreaterThanOrEqual(introPageIdx!);

    await renderWordCanvasPdf(enriched, geometry.width, geometry.height);

    expect(pdfCalls.deletePage).toHaveBeenCalledWith(1);
    const deleteOrder = pdfCalls.deletePage.mock.invocationCallOrder[0];
    expect(pdfCalls.setPage).toHaveBeenCalledWith(1);
    expect(pdfCalls.setPage.mock.invocationCallOrder[0]).toBeGreaterThan(deleteOrder);

    // Coordinates are converted px -> pt (0.75) and target pages are 1-based live pages
    const introLink = enriched[0].pdfLinks!.find(l => l.title?.includes('Introducción'))!;
    expect(pdfCalls.link).toHaveBeenCalledWith(
      introLink.x * 0.75,
      introLink.y * 0.75,
      introLink.width * 0.75,
      introLink.height * 0.75,
      { pageNumber: introPageIdx! + 1 },
    );
    const linkTargets = pdfCalls.link.mock.calls.map(c => (c[4] as { pageNumber: number }).pageNumber);
    expect(linkTargets).toContain(introPageIdx! + 1);
    expect(linkTargets).toContain(enriched.length);

    // Outline tracking: spy on outline.add before applyPdfNavigation runs; here we verify real PDF bytes + links
    // Wait: let's also spy on outline.add from the instance via prototype getter or verify real /Outlines in PDF blob!
    const bytes = new Uint8Array(await (await renderWordCanvasPdf(enriched, geometry.width, geometry.height)).arrayBuffer());
    const textPdf = new TextDecoder('latin1').decode(bytes);
    expect(textPdf).toContain('%PDF-1.4');
    expect(textPdf).toContain('/Subtype /Link');
    expect(textPdf).toContain('/Type /Outlines');
  });

  it('coalesces contiguous same-line glyphs in the PDF text layer instead of emitting one text call per character', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      font: '',
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      setTransform: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      textBaseline: 'alphabetic',
    } as any);

    await renderWordCanvasPdf(
      [
        {
          id: 'p1',
          revision: 1,
          width: 400,
          height: 300,
          commands: [
            { kind: 'text', text: 'H', x: 40, y: 80, font: '12px "Times New Roman"', color: '#000', source: { start: { nodeId: 't1', offset: 0 }, end: { nodeId: 't1', offset: 1 }, top: 68, width: 8, height: 14 } },
            { kind: 'text', text: 'o', x: 48, y: 80, font: '12px "Times New Roman"', color: '#000', source: { start: { nodeId: 't1', offset: 1 }, end: { nodeId: 't1', offset: 2 }, top: 68, width: 8, height: 14 } },
            { kind: 'text', text: 'l', x: 56, y: 80, font: '12px "Times New Roman"', color: '#000', source: { start: { nodeId: 't1', offset: 2 }, end: { nodeId: 't1', offset: 3 }, top: 68, width: 4, height: 14 } },
            { kind: 'text', text: 'a', x: 60, y: 80, font: '12px "Times New Roman"', color: '#000', source: { start: { nodeId: 't1', offset: 3 }, end: { nodeId: 't1', offset: 4 }, top: 68, width: 8, height: 14 } },
            { kind: 'text', text: '12', x: 300, y: 80, font: '12px "Times New Roman"', color: '#000', source: { start: { nodeId: 't2', offset: 0 }, end: { nodeId: 't2', offset: 2 }, top: 68, width: 14, height: 14 } },
          ],
        },
      ],
      400,
      300,
    );

    expect(pdfCalls.text).toHaveBeenCalledTimes(2);
    expect(pdfCalls.text).toHaveBeenNthCalledWith(1, 'Hola', 30, 60, expect.objectContaining({ baseline: 'alphabetic' }));
    expect(pdfCalls.text).toHaveBeenNthCalledWith(2, '12', 225, 60, expect.objectContaining({ baseline: 'alphabetic' }));
  });

  it('adds clickable PDF links, outline bookmarks for Table/Figure indexes, and searchable bottom-of-page footnotes', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      font: '',
      fillRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      setTransform: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      textBaseline: 'alphabetic',
    } as any);

    const geometry = { width: 595, height: 842, top: 60, right: 60, bottom: 60, left: 60 };
    const session = new CanvasEditSession(
      geometry,
      { font: '12px "Times New Roman"', lineHeight: 20 },
      (txt: string) => ({ width: [...txt].length * 6, ascent: 10, descent: 3 }),
    );
    session.load([
      {
        id: 'body-1',
        html:
          '<h1>1. Análisis</h1>' +
          '<p>Texto con nota.<a data-word-note-id="fn-pdf-1" data-note-kind="footnote" data-note-content="Nota visible en PDF.">1</a></p>' +
          '<table id="tbl-a" data-word-object-id="tbl-a" data-apa-captioned="true" data-apa-title="Resultados A"><thead><tr><th>C1</th></tr></thead><tbody><tr><td>10</td></tr></tbody></table>',
      },
      {
        id: 'body-2',
        breakBefore: 'manual',
        html:
          '<figure><img id="fig-a" data-word-object-id="fig-a" src="fig.png" width="120" height="80"><figcaption>Figura 1: Flujo de datos</figcaption></figure>',
      },
    ]);

    session.rebuildObjectIndex('table', true, 0);
    session.rebuildObjectIndex('figure', true, 0);
    const enriched = attachCanvasPdfNavigation(session.displayLists, session.engine.getSections());

    const FakeImage = class {
      crossOrigin = '';
      naturalWidth = 120;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    };
    vi.stubGlobal('Image', FakeImage as unknown as typeof Image);
    try {
      await renderWordCanvasPdf(enriched, geometry.width, geometry.height);
    } finally {
      vi.unstubAllGlobals();
    }

    // Table Index (p1) & Figure Index (p2) have clickable pdfLinks to live table/figure pages
    expect(enriched[0].pdfLinks?.some(l => l.title?.includes('Resultados A') && l.targetPageIndex === 2)).toBe(true);
    expect(enriched[1].pdfLinks?.some(l => l.title?.includes('Flujo de datos') && l.targetPageIndex === 3)).toBe(true);

    // Bottom-of-page footnote text is rendered into the searchable PDF text layer
    const renderedPdfTexts = pdfCalls.text.mock.calls.map(c => c[0] as string).join(' ');
    expect(renderedPdfTexts).toContain('Nota visible en PDF.');
  });

  it('transliterates non-WinAnsi Unicode symbols so jsPDF Type1 fonts never corrupt code blocks or nested bullets', () => {
    expect(toWinAnsiPdfText('[Comunicación] → [Planeación]')).toBe('[Comunicación] -> [Planeación]');
    expect(toWinAnsiPdfText('A ➔ B ➜ C ⟶ D ↦ E')).toBe('A -> B -> C -> D |-> E');
    expect(toWinAnsiPdfText('◦ Roles: Product Owner')).toBe('- Roles: Product Owner');
    expect(toWinAnsiPdfText('• Scrum — versión “1.0”')).toBe('• Scrum — versión “1.0”');
  });

  it('resolves distinct embedded PDF font families and mirrors browser fallback when a CSS font is missing', () => {
    const calibriAvailable = (name: string) => name.toLowerCase() === 'calibri' || name.toLowerCase() === 'serif';
    const allAvailable = () => true;

    const heading = parseCanvasPdfFont('bold 24px "Calibri", serif', calibriAvailable);
    expect(heading).toEqual({
      family: 'helvetica',
      embeddedFamily: 'dejavu-sans',
      style: 'bold',
      sizePt: 18,
    });

    // When "Inter" is missing from the browser, canvas falls back to serif -> PDF matches serif
    const bodyMissingInter = parseCanvasPdfFont('13.33px "Inter", serif', calibriAvailable);
    expect(bodyMissingInter.embeddedFamily).toBe('liberation-serif');
    expect(bodyMissingInter.family).toBe('times');

    // When "Inter" IS available, it maps to liberation-sans (still distinct from Calibri's dejavu-sans)
    const bodyWithInter = parseCanvasPdfFont('13.33px "Inter", serif', allAvailable);
    expect(bodyWithInter.embeddedFamily).toBe('liberation-sans');
    expect(bodyWithInter.family).toBe('helvetica');

    const code = parseCanvasPdfFont('13.33px "JetBrains Mono", monospace', allAvailable);
    expect(code.embeddedFamily).toBe('jetbrains-mono');
    expect(code.family).toBe('courier');
  });

  it('lazily embeds only used TrueType fonts and preserves native UTF-8 glyphs like → in code blocks', async () => {
    pdfCalls.enableEmbeddedFonts = true;
    const fakeTtfBytes = new Uint8Array(2048).fill(0x41).buffer;
    const fetchMock = vi.fn(async () => ({
      ok: true,
      arrayBuffer: async () => fakeTtfBytes,
    }));
    vi.stubGlobal('fetch', fetchMock);

    await renderWordCanvasPdf(
      [
        {
          id: 'p1',
          revision: 1,
          width: 816,
          height: 1056,
          commands: [
            { kind: 'text', text: 'PARTE I: APUNTES', x: 96, y: 120, font: 'bold 24px "Calibri", serif', color: '#0f172a' },
            { kind: 'text', text: 'Texto normal con acentos.', x: 96, y: 160, font: '13.33px "Inter", serif', color: '#1e293b' },
            { kind: 'text', text: '[Comunicación] → [Planeación] ⇒ [Fin]', x: 96, y: 210, font: '13.33px "JetBrains Mono", monospace', color: '#0f172a' },
          ],
        },
      ],
      816,
      1056,
    );

    const registeredFonts = pdfCalls.addFont.mock.calls.map(c => `${c[1]}:${c[2]}`);
    expect(registeredFonts).toEqual(
      expect.arrayContaining(['dejavu-sans:bold', 'liberation-sans:normal', 'jetbrains-mono:normal']),
    );
    expect(registeredFonts).toHaveLength(3);
    expect(pdfCalls.addFileToVFS).toHaveBeenCalledTimes(3);

    expect(pdfCalls.setFont).toHaveBeenNthCalledWith(1, 'dejavu-sans', 'bold');
    expect(pdfCalls.setFont).toHaveBeenNthCalledWith(2, 'liberation-sans', 'normal');
    expect(pdfCalls.setFont).toHaveBeenNthCalledWith(3, 'jetbrains-mono', 'normal');

    // → is supported by the embedded font cmap so it stays native UTF-8; ⇒ is absent so it falls back to =>
    expect(pdfCalls.text).toHaveBeenNthCalledWith(
      3,
      '[Comunicación] → [Planeación] => [Fin]',
      72,
      157.5,
      { baseline: 'alphabetic' },
    );
  });
});
