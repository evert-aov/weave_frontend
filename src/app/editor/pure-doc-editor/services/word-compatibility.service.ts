import { escapeAcademicHtml } from '../utils/apa-references';
import { apaHeaderHtml } from '../utils/apa-layout';
import { resolveTocBaseLevel, tocEntryLayout } from '../utils/table-of-contents';
import { Injectable, inject } from '@angular/core';
import {
  DocxDocumentProperties,
  DocumentLayoutConfig,
  DocumentPage,
  HeadingItem,
} from '../models/word-document.model';
import { DEFAULT_LAYOUT_CONFIG, PAPER_FORMAT_PRESETS } from '../constants/word-document.constants';
import { downloadBlob } from '../../../core/utils/download';
import { DocxParserService } from './docx-parser.service';
import { createDocxBytes, createDocxFile } from './docx-export';
import { snapshotWordSheets } from './word-pdf-export';
import type { PageDisplayList } from '../engine/canvas-page-renderer';












export function formatCleanHeadingTitle(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^(\d+(?:\.\d+)*\.?)(?=[A-Za-zÁÉÍÓÚÑáéíóúñ])/g, '$1 ')
    .trim();
}

@Injectable({ providedIn: 'root' })
export class WordCompatibilityService {
  private readonly docxParser = inject(DocxParserService);

  /**
   * Normalizes heading text so section numbers like "1.CAPÍTULO" or "1.1.2Arquitectura"
   * always have a clean space ("1. CAPÍTULO", "1.1.2 Arquitectura").
   */
  formatCleanHeadingTitle(raw: string): string {
    return formatCleanHeadingTitle(raw);
  }
  /**
   * Generates a single TOC entry row HTML that looks identical to Microsoft Word's Table of Contents
   * (Title on left + dotted leader line + page number on right, all on one line)
   * and carries `data-toc-target-id` and `data-toc-page` so clicking it in the editor jumps to that section!
   */
  buildSingleTocEntryHtml(
    h: HeadingItem,
    pageNumberOffset: number = 0,
    baseLevelOrHasChapters: number | boolean = 1,
    addTopSpacing: boolean = true,
  ): string {
    const baseLevel = typeof baseLevelOrHasChapters === 'boolean'
      ? (baseLevelOrHasChapters ? 0 : 1)
      : baseLevelOrHasChapters;
    const { indentPt, isTopLevel } = tocEntryLayout(h.level, baseLevel);
    const cleanTitle = escapeAcademicHtml(this.formatCleanHeadingTitle(h.text));
    const displayPageNum = h.pageIndex + 1 + pageNumberOffset;

    return `<div class="word-toc-entry" contenteditable="false" data-toc-target-id="${escapeAcademicHtml(h.id)}" data-toc-page="${
      displayPageNum - 1
    }" data-toc-level="${h.level}" style="padding-left: ${indentPt}pt; font-weight: ${
      isTopLevel ? '700' : '400'
    }; margin-top: ${isTopLevel && addTopSpacing ? '4pt' : '0pt'};" title="Haz clic para ir a: ${cleanTitle.replace(/"/g, '&quot;')} (Página ${displayPageNum})">
      <span class="word-toc-title">${cleanTitle}</span>
      <span class="word-toc-dots"></span>
      <span class="word-toc-page">${displayPageNum}</span>
    </div>`;
  }
  /**
   * Builds multi-page Table of Contents chunks (WITHOUT any scrollbars) so that if a document has
   * 40, 80, or 150 headings, the Table of Contents automatically spans across the exact number of pages
   * needed while respecting the physical height of each sheet.
   */
  buildPaginatedTocPagesHtml(
    headings: HeadingItem[],
    entriesPerPage: number = 28,
    extraPagesInsertedShift: number = 0
  ): string[] {
    if (headings.length === 0) {
      return [
        `<div class="word-toc-page-section" contenteditable="false">
          <div class="word-toc-header">ÍNDICE DE CONTENIDO</div>
          <p style="text-align: center; color: #64748b; font-style: italic;">No se encontraron encabezados (H1–H6) en el documento. Aplica estilos H1–H6 desde la barra superior para generar el índice.</p>
        </div><p><br/></p>`,
      ];
    }

    const pagesHtml: string[] = [];
    let cursor = 0;
    let pageSeq = 0;

    while (cursor < headings.length) {
      // First TOC page has the main title header so it fits slightly fewer rows than continuation pages
      const limit = pageSeq === 0 ? Math.max(1, entriesPerPage - 2) : entriesPerPage;
      const slice = headings.slice(cursor, cursor + limit);
      cursor += limit;

      const headerMarkup = pageSeq === 0
        ? `<div class="word-toc-header" contenteditable="false">ÍNDICE DE CONTENIDO</div>` : '';

      const baseLevel = resolveTocBaseLevel(headings);
      const rowsMarkup = slice
        .map((h, idx) => this.buildSingleTocEntryHtml(h, extraPagesInsertedShift, baseLevel, idx > 0 || pageSeq > 0))
        .join('\n');

      pagesHtml.push(
        `<div class="word-toc-page-section" contenteditable="false">\n${headerMarkup}\n${rowsMarkup}\n</div><p><br/></p>`
      );
      pageSeq++;
    }

    return pagesHtml;
  }
  buildInlineTocHtml(headings: HeadingItem[]): string {
    const chunks = this.buildPaginatedTocPagesHtml(headings, 28, 0);
    return chunks[0];
  }
  /**
   * Generates a fully compatible Microsoft Word (.doc) file from multiple pages,
   * preserving the selected paper size (Carta, Oficio, Legal, A4, etc.), orientation,
   * margins, page borders, headers/footers, embedded images, and H1-H6 outline levels.
   */
  async exportToWordDoc(
    title: string,
    pages: DocumentPage[],
    layout: DocumentLayoutConfig = DEFAULT_LAYOUT_CONFIG
  ): Promise<void> {
    const sanitizedTitle = (title || 'Documento').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';

    const preset = PAPER_FORMAT_PRESETS[layout.paperFormatId] || PAPER_FORMAT_PRESETS.letter;
    const pageWidthCm = layout.orientation === 'landscape' ? preset.heightCm : preset.widthCm;
    const pageHeightCm = layout.orientation === 'landscape' ? preset.widthCm : preset.heightCm;

    const topCm = (layout.margins.topPx / 28.35).toFixed(2);
    const rightCm = (layout.margins.rightPx / 28.35).toFixed(2);
    const bottomCm = (layout.margins.bottomPx / 28.35).toFixed(2);
    const leftCm = (layout.margins.leftPx / 28.35).toFixed(2);

    const borderCss =
      layout.pageBorder.style !== 'none'
        ? `border: ${layout.pageBorder.widthPt}pt ${
            layout.pageBorder.style === 'thick' ? 'solid' : layout.pageBorder.style
          } ${layout.pageBorder.color}; padding: 12pt;`
        : '';

    const resolvedPagesHtml: string[] = [];
    for (let idx = 0; idx < pages.length; idx++) {
      const p = pages[idx];
      const htmlWithEmbeddedImages = await this.docxParser.convertBlobUrlsInHtmlToBase64(p.html);
      const headerBlock =
        layout.apa ? apaHeaderHtml(layout, idx + 1) : layout.showHeaderFooter && layout.headerHtml
          ? `<div style="border-bottom: 1px solid #e2e8f0; padding-bottom: 6pt; margin-bottom: 14pt;">${layout.headerHtml}</div>`
          : '';
      const footerBlock =
        !layout.apa && layout.showHeaderFooter && layout.footerHtml
          ? `<div style="border-top: 1px solid #e2e8f0; padding-top: 6pt; margin-top: 18pt;">${layout.footerHtml} <div style="text-align:right;font-size:8.5pt;color:#94a3b8;">Página ${
              idx + 1
            } de ${pages.length}</div></div>`
          : '';
      resolvedPagesHtml.push(`<div style="position:relative;${borderCss}">${headerBlock}${htmlWithEmbeddedImages}${footerBlock}</div>`);
    }

    const multiPageHtmlContent = resolvedPagesHtml.join(
      '\n<br clear="all" style="mso-special-character:line-break; page-break-before:always" />\n'
    );

    const wordDocumentWrapper = `
      <html xmlns:o='urn:schemas-microsoft-com:office:office'
            xmlns:w='urn:schemas-microsoft-com:office:word'
            xmlns='http://www.w3.org/TR/REC-html40'>
      <head>
        <meta charset="utf-8">
        <title>${sanitizedTitle}</title>
        <!--[if gte mso 9]>
        <xml>
          <w:WordDocument>
            <w:View>Print</w:View>
            <w:Zoom>100</w:Zoom>
            <w:DoNotOptimizeForBrowser/>
          </w:WordDocument>
        </xml>
        <![endif]-->
        <style>
          @page Section1 {
            size: ${pageWidthCm}cm ${pageHeightCm}cm;
            margin: ${topCm}cm ${rightCm}cm ${bottomCm}cm ${leftCm}cm;
            mso-page-orientation: ${layout.orientation};
          }
          div.Section1 {
            page: Section1;
          }
          body {
            font-family: 'Times New Roman', 'Calibri', serif;
            font-size: 11pt;
            line-height: 1.5;
            color: #0f172a;
          }
          h1 {
            font-size: 18pt;
            font-weight: bold;
            color: #0f172a;
            margin-top: 14pt;
            margin-bottom: 6pt;
            mso-outline-level: 1;
          }
          h2 {
            font-size: 15pt;
            font-weight: bold;
            color: #1e293b;
            margin-top: 12pt;
            margin-bottom: 4pt;
            mso-outline-level: 2;
          }
          h3 {
            font-size: 13pt;
            font-weight: bold;
            color: #334155;
            margin-top: 10pt;
            margin-bottom: 4pt;
            mso-outline-level: 3;
          }
          h4 {
            font-size: 11.5pt;
            font-weight: bold;
            color: #334155;
            margin-top: 8pt;
            margin-bottom: 2pt;
            mso-outline-level: 4;
          }
          h5 {
            font-size: 11pt;
            font-weight: bold;
            color: #475569;
            margin-top: 6pt;
            margin-bottom: 2pt;
            mso-outline-level: 5;
          }
          h6 {
            font-size: 10pt;
            font-weight: bold;
            color: #64748b;
            margin-top: 6pt;
            margin-bottom: 2pt;
            mso-outline-level: 6;
          }
          p {
            margin-top: 0pt;
            margin-bottom: 6pt;
          }
          .word-toc-header {
            font-size: 14pt;
            font-weight: bold;
            text-align: center;
            margin-bottom: 12pt;
          }
          .word-toc-entry {
            margin-bottom: 4pt;
          }
          table {
            border-collapse: collapse;
            width: 100%;
            table-layout: fixed;
            margin: 6pt 0;
          }
          th, td {
            border: 1pt solid #000000;
            padding: 2pt 4pt;
            word-wrap: break-word;
          }
          blockquote {
            border-left: 3pt solid #2563eb;
            padding-left: 10pt;
            color: #475569;
            font-style: italic;
            margin: 10pt 0;
          }
          pre {
            background-color: #f1f5f9;
            padding: 8pt;
            font-family: 'Courier New', monospace;
            font-size: 9.5pt;
            border: 1pt solid #cbd5e1;
          }
        </style>
      </head>
      <body>
        <div class="Section1">
          ${multiPageHtmlContent}
        </div>
      </body>
      </html>
    `;

    const blob = new Blob(['﻿', wordDocumentWrapper], {
      type: 'application/msword;charset=utf-8',
    });
    this.triggerDownload(blob, `${sanitizedTitle}.doc`);
  }

  async buildDocxBytes(pages: DocumentPage[], layout: DocumentLayoutConfig = DEFAULT_LAYOUT_CONFIG): Promise<Uint8Array> {
    return createDocxBytes(pages, layout);
  }

  async buildDocxBlob(pages: DocumentPage[], layout: DocumentLayoutConfig = DEFAULT_LAYOUT_CONFIG): Promise<Blob> {
    return createDocxFile(pages, layout);
  }

  async exportToDocxFile(title: string, pages: DocumentPage[], layout: DocumentLayoutConfig = DEFAULT_LAYOUT_CONFIG): Promise<void> {
    const sanitizedTitle = (title || 'Documento').replace(/(?:\.docx?)+$/i, '').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';
    this.triggerDownload(await this.buildDocxBlob(pages, layout), `${sanitizedTitle}.docx`);
  }

  async exportToPdf(title: string, sheets: HTMLElement[], progress?: (message: string) => void): Promise<void> {
    const snapshots = snapshotWordSheets(sheets);
    const { extractDomPdfNavigation, renderWordPdf } = await import('./word-pdf-export');
    const navigation = extractDomPdfNavigation(sheets);
    const blob = await renderWordPdf(snapshots, progress, navigation);
    const filename = (title || 'Documento').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';
    this.triggerDownload(blob, `${filename}.pdf`);
  }

  async exportCanvasToPdf(
    title: string,
    displayLists: PageDisplayList[],
    width: number,
    height: number,
    progress?: (message: string) => void
  ): Promise<void> {
    const { renderWordCanvasPdf } = await import('./word-pdf-export');
    const blob = await renderWordCanvasPdf(displayLists, width, height, progress);
    const filename = (title || 'Documento').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';
    this.triggerDownload(blob, `${filename}.pdf`);
  }
  async exportToHtmlFile(
    title: string,
    pages: DocumentPage[],
    layout: DocumentLayoutConfig = DEFAULT_LAYOUT_CONFIG
  ): Promise<void> {
    const sanitizedTitle = (title || 'Documento').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';
    const preset = PAPER_FORMAT_PRESETS[layout.paperFormatId] || PAPER_FORMAT_PRESETS.letter;
    const baseW = layout.customWidthPx || preset.widthPx;
    const baseH = layout.customHeightPx || preset.heightPx;
    const wPx = layout.orientation === 'landscape' ? baseH : baseW;
    const hPx = layout.orientation === 'landscape' ? baseW : baseH;
    const pageBg = layout.pageColor || '#ffffff';
    const baseFont = layout.apa?.fontFamily || "'Times New Roman', 'Calibri', 'Inter', serif";
    const baseFontSize = layout.apa?.fontSizePt ? `${layout.apa.fontSizePt}pt` : '11pt';
    const baseLineHeight = layout.apa ? '2' : '1.15';

    const pb = layout.pageBorder;
    const hasBorder = pb && pb.style && pb.style !== 'none';
    const borderCssLine = hasBorder ? `${Math.max(1, pb.widthPt || 1)}pt ${pb.style} ${pb.color || '#0f172a'}` : 'none';
    const borderInset = Math.max(8, pb?.offsetPx ?? 24);
    const borderOverlayCss = hasBorder
      ? `
      .page-border-frame {
        position: absolute;
        inset: ${borderInset}px;
        pointer-events: none;
        z-index: 1;
        border-top: ${pb.top ? borderCssLine : 'none'};
        border-right: ${pb.right ? borderCssLine : 'none'};
        border-bottom: ${pb.bottom ? borderCssLine : 'none'};
        border-left: ${pb.left ? borderCssLine : 'none'};
      }`
      : '';
    const watermarkText = (layout.watermarkText || '').trim();
    const escapedWatermark = watermarkText
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const formatPageNumber = (num: number): string => {
      const fmt = layout.pageNumberFormat || 'decimal';
      if (fmt === 'decimal' || num <= 0) return String(num);
      const table: Array<[number, string]> = [
        [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'],
        [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'],
        [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
      ];
      let n = num;
      let out = '';
      for (const [val, sym] of table) {
        while (n >= val) { out += sym; n -= val; }
      }
      return fmt === 'roman-lower' ? out.toLowerCase() : out;
    };

    const interpolateHeaderFooter = (rawHtml: string, pageNum: number, totalPages: number): string => {
      if (!rawHtml) return '';
      const formattedPage = formatPageNumber(pageNum);
      const formattedTotal = formatPageNumber(totalPages);
      return rawHtml
        .replace(/\{\{\s*page\s*\}\}/gi, formattedPage)
        .replace(/\{\{\s*(?:total|pages|totalPages)\s*\}\}/gi, formattedTotal)
        .replace(/\{\{\s*title\s*\}\}/gi, sanitizedTitle);
    };

    const hasVisibleContent = (html: string): boolean => {
      const text = html.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, '').trim();
      return text.length > 0 || /<img\b/i.test(html);
    };

    const startNum = layout.pageNumberStart ?? 1;
    const totalPages = pages.length;

    // Primera pasada: incrustar imágenes en Base64 y recolectar encabezados para hacer la TOC navegable
    const processedBodies: string[] = [];
    const existingIds = new Set<string>();
    const headingIdByText = new Map<string, string>();

    for (let idx = 0; idx < pages.length; idx++) {
      const embedded = await this.embedAllImagesAsBase64(pages[idx].html);
      processedBodies.push(this.prepareHeadingAnchorsForHtml(embedded, idx, existingIds, headingIdByText));
    }

    const sections: string[] = [];
    for (let idx = 0; idx < pages.length; idx++) {
      const htmlWithTocLinks = this.linkifyTocEntriesForHtml(processedBodies[idx], existingIds, headingIdByText);
      const hideHf = Boolean(layout.differentFirstPage && idx === 0);
      const pageNum = startNum + idx;
      const resolvedHeader = await this.embedAllImagesAsBase64(
        interpolateHeaderFooter(layout.headerHtml || '', pageNum, totalPages),
      );
      const resolvedFooter = await this.embedAllImagesAsBase64(
        interpolateHeaderFooter(layout.footerHtml || '', pageNum, totalPages),
      );
      const headerBlock = layout.apa
        ? apaHeaderHtml(layout, pageNum)
        : !hideHf && layout.showHeaderFooter && hasVisibleContent(resolvedHeader)
          ? `<header class="page-header">${resolvedHeader}</header>`
          : '';
      const footerBlock =
        !layout.apa && !hideHf && layout.showHeaderFooter && hasVisibleContent(resolvedFooter)
          ? `<footer class="page-footer">${resolvedFooter}</footer>`
          : '';
      sections.push(
        `<section id="page-${idx + 1}" class="page${layout.apa ? ' is-apa' : ''}" data-page="${idx + 1}" data-break-before="${pages[idx].breakBefore ?? 'auto'}">
          ${hasBorder ? '<div class="page-border-frame" aria-hidden="true"></div>' : ''}
          ${watermarkText ? `<div class="page-watermark" aria-hidden="true">${escapedWatermark}</div>` : ''}
          ${headerBlock}
          <div class="page-body word-editor-canvas">${htmlWithTocLinks}</div>
          ${footerBlock}
        </section>`
      );
    }

    const fullHtml = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${sanitizedTitle}</title>
  <style>
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      background: #e2e8f0;
      margin: 0;
      padding: 32px 16px;
      color: #0f172a;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 28px;
      font-family: ${baseFont};
    }
    .page {
      position: relative;
      background: ${pageBg};
      width: ${wPx}px;
      min-height: ${hPx}px;
      padding: ${layout.margins.topPx}px ${layout.margins.rightPx}px ${layout.margins.bottomPx}px ${layout.margins.leftPx}px;
      box-shadow: 0 8px 28px rgba(15, 23, 42, 0.12);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      flex-shrink: 0;
      ${layout.hyphenation ? 'hyphens: auto;' : ''}
    }
    ${borderOverlayCss}
    .page-watermark {
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 64pt;
      font-weight: 700;
      color: rgba(100, 116, 139, 0.16);
      transform: rotate(-35deg);
      pointer-events: none;
      user-select: none;
      z-index: 0;
      white-space: nowrap;
    }
    .page-header {
      position: relative;
      z-index: 2;
      padding-bottom: 6px;
      margin-bottom: 12px;
      font-size: 9.5pt;
      color: #475569;
    }
    .page-footer {
      position: relative;
      z-index: 2;
      padding-top: 6px;
      margin-top: 12px;
      font-size: 9.5pt;
      color: #475569;
    }
    .page-body.word-editor-canvas {
      position: relative;
      z-index: 2;
      flex: 1 1 auto;
      width: 100%;
      font-family: ${baseFont};
      font-size: ${baseFontSize};
      line-height: ${baseLineHeight};
      color: #0f172a;
      overflow-wrap: break-word;
    }
    .word-editor-canvas p { margin: 0 0 3pt 0; min-height: 1.1em; }
    .page.is-apa .word-editor-canvas p { margin-bottom: 0; line-height: 2; }
    .word-editor-canvas h1 { font-size: 16pt; font-weight: 700; margin: 10pt 0 6pt; line-height: 1.2; }
    .word-editor-canvas h2 { font-size: 14pt; font-weight: 700; margin: 8pt 0 4pt; line-height: 1.2; }
    .word-editor-canvas h3 { font-size: 12pt; font-weight: 700; margin: 6pt 0 4pt; line-height: 1.2; }
    .word-editor-canvas h4 { font-size: 11pt; font-weight: 700; margin: 6pt 0 2pt; color: #1e293b; }
    .word-editor-canvas h5 { font-size: 11pt; font-weight: 700; margin: 4pt 0 2pt; color: #334155; }
    .word-editor-canvas h6 { font-size: 10pt; font-weight: 700; margin: 4pt 0 2pt; color: #475569; }
    .word-editor-canvas ul, .word-editor-canvas ol { margin: 4pt 0 6pt 0; padding-left: 22pt; }
    .word-editor-canvas li { margin-bottom: 2pt; }
    .word-editor-canvas [data-word-continuation] { margin-top: 0 !important; text-indent: 0 !important; }
    .word-editor-canvas li[data-word-continuation] { list-style-type: none; }
    .word-editor-canvas img { max-width: 100%; height: auto; }
    .word-editor-canvas [data-word-note-list="footnote"] { position: absolute; bottom: 0; left: 0; right: 0; font-size: 9pt; border-top: 1px solid #cbd5e1; padding-top: 6px; }
    .word-toc-header { font-size: 14pt; font-weight: bold; text-align: center; margin-bottom: 14pt; }
    .word-toc-entry { display: flex; align-items: baseline; width: 100%; margin-bottom: 4pt; text-decoration: none; color: inherit; cursor: pointer; }
    a.word-toc-entry:hover { color: #2563eb; }
    .word-toc-dots { flex: 1; border-bottom: 1px dotted #64748b; margin: 0 8px; }
    table { width: 100%; max-width: 100%; table-layout: fixed; border-collapse: collapse; margin: 6pt 0; }
    th, td { border: 1px solid #0f172a; padding: 3px 6px; word-wrap: break-word; overflow-wrap: anywhere; vertical-align: top; }
    blockquote { border-left: 4px solid #3b82f6; margin: 10pt 0; padding: 6pt 12pt; background: #f8fafc; }
    pre { background: #0f172a; color: #f8fafc; padding: 10pt; border-radius: 6px; overflow-x: auto; font-family: 'Fira Code', monospace; font-size: 9.5pt; }
    @page { size: ${wPx}px ${hPx}px; margin: 0; }
    @media print {
      body { background: #ffffff; padding: 0; gap: 0; }
      .page { box-shadow: none; page-break-after: always; break-after: page; }
    }
  </style>
</head>
<body>
${sections.join('\n')}
</body>
</html>`;
    const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
    this.triggerDownload(blob, `${sanitizedTitle}.html`);
  }
  exportToPlainText(title: string, textContent: string): void {
    const sanitizedTitle = (title || 'Documento').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';
    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    this.triggerDownload(blob, `${sanitizedTitle}.txt`);
  }
  exportToMarkdown(title: string, pages: DocumentPage[]): void {
    const sanitizedTitle = (title || 'Documento').replace(/[^a-z0-9-_áéíóúñ\s]/gi, '').trim() || 'Documento';
    let md = '';

    pages.forEach((page, pageIdx) => {
      if (pageIdx > 0) {
        md += `\n---\n\n`;
      }
      const temp = document.createElement('div');
      temp.innerHTML = page.html;

      temp.childNodes.forEach((node) => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          const tag = el.tagName.toLowerCase();
          const text = el.innerText.trim();
          if (tag === 'h1') md += `# ${text}\n\n`;
          else if (tag === 'h2') md += `## ${text}\n\n`;
          else if (tag === 'h3') md += `### ${text}\n\n`;
          else if (tag === 'h4') md += `#### ${text}\n\n`;
          else if (tag === 'h5') md += `##### ${text}\n\n`;
          else if (tag === 'h6') md += `###### ${text}\n\n`;
          else if (tag === 'blockquote') md += `> ${text}\n\n`;
          else if (tag === 'ul') {
            el.querySelectorAll('li').forEach((li) => {
              md += `- ${li.innerText.trim()}\n`;
            });
            md += '\n';
          } else if (tag === 'ol') {
            el.querySelectorAll('li').forEach((li, idx) => {
              md += `${idx + 1}. ${li.innerText.trim()}\n`;
            });
            md += '\n';
          } else {
            md += `${text}\n\n`;
          }
        }
      });
    });

    const blob = new Blob([md.trim()], { type: 'text/markdown;charset=utf-8' });
    this.triggerDownload(blob, `${sanitizedTitle}.md`);
  }
  private triggerDownload(blob: Blob, filename: string): void {
    downloadBlob(blob, filename);
  }
  async parseImportedFile(file: File): Promise<{
    title: string;
    pages: DocumentPage[];
    docxProperties?: DocxDocumentProperties;
    detectedLayout?: DocumentLayoutConfig;
    extractedTocHeadings?: HeadingItem[];
  }> {
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.docx')) {
      const docxResult = await this.docxParser.parseDocxFile(file);
      return {
        title: docxResult.title,
        pages: docxResult.pages,
        docxProperties: docxResult.properties,
        detectedLayout: docxResult.detectedLayout,
        extractedTocHeadings: docxResult.extractedTocHeadings,
      };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (lowerName.endsWith('.doc') && bytes.length >= 8
      && bytes.slice(0, 8).every((value, index) => value === [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1][index])) {
      throw new Error('Este .doc usa el formato binario antiguo de Word. Weave puede importar .docx y .doc basado en HTML; convierte este archivo a .docx desde Word o LibreOffice para conservar su contenido.');
    }
    const rawText = new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, '');
    const baseName = file.name.replace(/\.[^/.]+$/, '');

    if (
      lowerName.endsWith('.html') ||
      lowerName.endsWith('.htm') ||
      lowerName.endsWith('.doc') ||
      rawText.includes('<html') ||
      rawText.includes('<body') ||
      rawText.includes('<p') ||
      rawText.includes('<h1')
    ) {
      const parser = new DOMParser();
      const doc = parser.parseFromString(rawText, 'text/html');

      const pageSections = doc.querySelectorAll('section.page');
      if (pageSections.length > 0) {
        const extractedPages: DocumentPage[] = Array.from(pageSections).map((sec, idx) => {
          const bodyEl = sec.querySelector('.page-body');
          return {
            id: `imported-page-${idx + 1}-${Date.now()}`,
            html: (bodyEl ? bodyEl.innerHTML : sec.innerHTML).trim() || '<p><br/></p>',
            ...(sec.getAttribute('data-break-before') === 'manual' ? { breakBefore: 'manual' as const } : {}),
          };
        });
        return { title: baseName, pages: extractedPages };
      }

      const section = doc.querySelector('.Section1, [class*="Section"]');
      const bodyHtml = section?.innerHTML || (doc.body ? doc.body.innerHTML : rawText);
      const rawChunks = bodyHtml.split(/<br[^>]*page-break-before:\s*always[^>]*>/i);
      const pages: DocumentPage[] = rawChunks.map((chunk, i) => ({
        id: `imported-page-${i + 1}-${Date.now()}`,
        html: chunk.trim() || '<p><br/></p>',
        ...(i > 0 ? { breakBefore: 'manual' as const } : {}),
      }));

      return {
        title: baseName,
        pages: pages.length > 0 ? pages : [{ id: 'page-1', html: `<p>${rawText}</p>` }],
      };
    }

    if (lowerName.endsWith('.md')) {
      const lines = rawText.split(/\r?\n/);
      const htmlLines: string[] = [];
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        if (trimmed === '---') {
          htmlLines.push('__PAGE_BREAK__');
          continue;
        }
        if (trimmed.startsWith('###### ')) htmlLines.push(`<h6>${trimmed.slice(7)}</h6>`);
        else if (trimmed.startsWith('##### ')) htmlLines.push(`<h5>${trimmed.slice(6)}</h5>`);
        else if (trimmed.startsWith('#### ')) htmlLines.push(`<h4>${trimmed.slice(5)}</h4>`);
        else if (trimmed.startsWith('### ')) htmlLines.push(`<h3>${trimmed.slice(4)}</h3>`);
        else if (trimmed.startsWith('## ')) htmlLines.push(`<h2>${trimmed.slice(3)}</h2>`);
        else if (trimmed.startsWith('# ')) htmlLines.push(`<h1>${trimmed.slice(2)}</h1>`);
        else if (trimmed.startsWith('> ')) htmlLines.push(`<blockquote>${trimmed.slice(2)}</blockquote>`);
        else if (trimmed.startsWith('- ') || trimmed.startsWith('* '))
          htmlLines.push(`<ul><li>${trimmed.slice(2)}</li></ul>`);
        else htmlLines.push(`<p>${trimmed}</p>`);
      }

      const pagesHtml = htmlLines
        .join('\n')
        .split('__PAGE_BREAK__')
        .map((s) => s.trim())
        .filter(Boolean);

      return {
        title: baseName,
        pages: (pagesHtml.length ? pagesHtml : ['<p><br/></p>']).map((html, idx) => ({
          id: `md-page-${idx + 1}-${Date.now()}`,
          html,
        })),
      };
    }

    const paragraphs = rawText
      .split(/\r?\n\r?\n/)
      .map((p) => `<p>${p.replace(/\r?\n/g, '<br/>')}</p>`)
      .filter(Boolean);

    const pages: DocumentPage[] = [];
    const chunkSize = 18;
    for (let i = 0; i < paragraphs.length; i += chunkSize) {
      pages.push({
        id: `txt-page-${pages.length + 1}-${Date.now()}`,
        html: paragraphs.slice(i, i + chunkSize).join('\n'),
      });
    }

    return {
      title: baseName,
      pages: pages.length > 0 ? pages : [{ id: 'page-1', html: '<p><br/></p>' }],
    };
  }

  /**
   * Convierte todas las imágenes (`blob:`, rutas relativas `/uploads/...` y `http(s)://...`)
   * en URIs `data:image/...;base64,...` incrustadas para que el HTML exportado sea 100% autocontenido.
   */
  private async embedAllImagesAsBase64(html: string): Promise<string> {
    if (!html || !/<img\b/i.test(html)) return html;
    const withBlobs = await this.docxParser.convertBlobUrlsInHtmlToBase64(html);
    if (typeof DOMParser === 'undefined') return withBlobs;

    const doc = new DOMParser().parseFromString(`<div>${withBlobs}</div>`, 'text/html');
    const container = doc.body.firstElementChild;
    if (!container) return withBlobs;

    const imgs = Array.from(container.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        const src = (img.getAttribute('src') || '').trim();
        if (!src || src.startsWith('data:')) return;
        try {
          const resp = await fetch(src, { credentials: 'include' });
          if (!resp.ok) return;
          const blob = await resp.blob();
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
          if (dataUrl.startsWith('data:')) {
            img.setAttribute('src', dataUrl);
          }
        } catch {
          // Si CORS impide fetch directo, conservamos el src original
        }
      }),
    );

    return container.innerHTML;
  }

  private normalizeHeadingKey(text: string): string {
    return (text || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  private prepareHeadingAnchorsForHtml(
    html: string,
    pageIndex: number,
    existingIds: Set<string>,
    headingIdByText: Map<string, string>,
  ): string {
    if (!html || typeof DOMParser === 'undefined') return html;
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const container = doc.body.firstElementChild;
    if (!container) return html;

    container.querySelectorAll<HTMLElement>('[id]').forEach((el) => {
      if (el.id) existingIds.add(el.id);
    });

    let autoIdx = 0;
    container.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6').forEach((h) => {
      if (!h.id) {
        autoIdx++;
        h.id = `doc-h-${pageIndex + 1}-${autoIdx}`;
      }
      existingIds.add(h.id);
      const key = this.normalizeHeadingKey(h.textContent || '');
      if (key && !headingIdByText.has(key)) {
        headingIdByText.set(key, h.id);
      }
    });

    return container.innerHTML;
  }

  private linkifyTocEntriesForHtml(
    html: string,
    existingIds: Set<string>,
    headingIdByText: Map<string, string>,
  ): string {
    if (!html || !html.includes('word-toc-entry') || typeof DOMParser === 'undefined') return html;
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
    const container = doc.body.firstElementChild;
    if (!container) return html;

    container.querySelectorAll<HTMLElement>('.word-toc-entry').forEach((entry) => {
      const targetIdAttr = (entry.getAttribute('data-toc-target-id') || '').trim();
      const titleText = entry.querySelector('.word-toc-title')?.textContent || entry.textContent || '';
      const titleKey = this.normalizeHeadingKey(titleText);
      const rawPage = Number.parseInt(entry.getAttribute('data-toc-page') || '', 10);

      let href = '';
      if (targetIdAttr && existingIds.has(targetIdAttr)) {
        href = `#${targetIdAttr}`;
      } else if (titleKey && headingIdByText.has(titleKey)) {
        href = `#${headingIdByText.get(titleKey)!}`;
      } else if (Number.isFinite(rawPage) && rawPage >= 0) {
        href = `#page-${rawPage + 1}`;
      }
      if (!href) return;

      const anchor = doc.createElement('a');
      for (const attr of Array.from(entry.attributes)) {
        if (attr.name !== 'contenteditable') {
          anchor.setAttribute(attr.name, attr.value);
        }
      }
      anchor.setAttribute('href', href);
      anchor.innerHTML = entry.innerHTML;
      entry.replaceWith(anchor);
    });

    return container.innerHTML;
  }
}
