import { renderFormula } from '../../shared/latex/render-formula';
import { Injectable, inject } from '@angular/core';
import { DialogService } from '../../core/services/dialog.service';
import { NotesService } from '../../core/services/notes.service';
import { escapeHtml, sanitizeFilename } from '../../core/utils/text-escape';
import { createSyntheticSheetBlock, renderSheetBlockToHtml } from '../utils/sheet-html-export';
import { NativePdfDocument } from '../../shared/pdf/native-pdf-writer';
import { createNativeHtmlRasterizer } from '../../shared/pdf/native-html-rasterizer';
import { Note } from '../../core/models/note.model';
import { Block } from '../../core/models/block.model';
import { ExportOptions, ExportStrategy } from '../models/export.model';
import { isLatexDocument, normalizeLatexAlignment, normalizeLatexFontSize } from '../../shared/utils/latex';

@Injectable({
  providedIn: 'root',
})
export class PdfExportStrategy implements ExportStrategy {
  private readonly dialogs = inject(DialogService);
  private readonly notesService = inject(NotesService, { optional: true });
  readonly format = 'pdf';
  readonly label = 'Documento PDF';
  readonly description = 'Exportación de alta fidelidad con fórmulas KaTeX, código y tablas maquetadas.';
  readonly extension = '.pdf';
  readonly mimeType = 'application/pdf';
  readonly icon = 'file';

  async export(note: Note, options: ExportOptions = {}): Promise<void> {
    const filename = options.filename || sanitizeFilename(note.title || 'documento');
    const previousWidthMode = this.notesService?.documentWidthMode();
    const switchedToNotebook = previousWidthMode === 'full';

    if (switchedToNotebook) {
      this.notesService!.documentWidthMode.set('notebook');
      await this.waitForNotebookReflow();
    }

    try {
      const effectiveNote = switchedToNotebook ? (this.notesService?.currentNote() ?? note) : note;
      if (options.method === 'print') {
        await this.printViaBrowser(effectiveNote, options);
        return;
      }

      await this.generateDirectPdfDownload(effectiveNote, filename, options);
    } finally {
      if (switchedToNotebook && this.notesService?.documentWidthMode() === 'notebook') {
        this.notesService.documentWidthMode.set('full');
      }
    }
  }

  private async waitForNotebookReflow(): Promise<void> {
    if (typeof requestAnimationFrame === 'function') {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 60));
  }

  /**
   * Genera y descarga un archivo .pdf directo con paginación inteligente por límites de elementos:
   * - Respeta límites entre párrafos, encabezados, tablas y fórmulas KaTeX sin cortar texto a la mitad.
   * - Incluye estilos completos de fuentes y KaTeX en el contenedor de rasterizado.
   */
  private async generateDirectPdfDownload(
    note: Note,
    filename: string,
    options: ExportOptions,
  ): Promise<void> {
    const format = (options.pageSize || 'a4').toLowerCase();
    const orientation = options.orientation || 'portrait';
    const pdf = new NativePdfDocument({
      orientation,
      unit: 'mm',
      format,
    });

    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();

    // Márgenes físicos estándar para cada página del documento PDF (concordancia exacta con modo impresión)
    const marginTopMm = 16;
    const marginBottomMm = 20;
    const marginLeftMm = 18;
    const marginRightMm = 18;

    const contentWidthMm = pageWidthMm - marginLeftMm - marginRightMm;
    const contentHeightMm = pageHeightMm - marginTopMm - marginBottomMm;

    // Proporción exacta a 96 DPI estándar de pantalla para concordancia 1:1 física con el tamaño de página
    const pxPerMm = 96 / 25.4;
    const contentWidthPx = Math.round(contentWidthMm * pxPerMm);

    const renderContainer = document.createElement('div');
    renderContainer.className = 'weave-pdf-export-render-box';
    renderContainer.style.position = 'fixed';
    renderContainer.style.top = '0';
    renderContainer.style.left = '0';
    renderContainer.style.width = `${contentWidthPx}px`;
    renderContainer.style.maxWidth = `${contentWidthPx}px`;
    renderContainer.style.minWidth = `${contentWidthPx}px`;
    renderContainer.style.background = '#ffffff';
    renderContainer.style.color = '#111827';
    renderContainer.style.padding = '0';
    renderContainer.style.margin = '0';
    renderContainer.style.fontFamily = "'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
    renderContainer.style.boxSizing = 'border-box';
    renderContainer.style.zIndex = '-9999';
    renderContainer.style.pointerEvents = 'none';

    const contentHtml = await this.buildNoteHtmlContentAsync(note, options);

    renderContainer.innerHTML = `
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css" />
      <link rel="preconnect" href="https://fonts.googleapis.com">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,600;0,9..40,700;1,9..40,400&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
      <style>${this.getPdfStyles()}</style>
      <div class="weave-pdf-document" style="box-sizing: border-box; padding: 0; width: 100%; margin: 0;">
        ${contentHtml}
      </div>
    `;
    document.body.appendChild(renderContainer);

    try {
      if ((document as any).fonts?.ready) {
        await (document as any).fonts.ready;
      }
      await new Promise((resolve) => setTimeout(resolve, 150));

      const scale = 2;
      const rasterizer = await createNativeHtmlRasterizer(renderContainer, contentWidthPx);
      const maxPageHeightCssPx = (contentHeightMm * contentWidthPx) / contentWidthMm;

      const containerRect = renderContainer.getBoundingClientRect();
      const breakableNodes = Array.from(
        renderContainer.querySelectorAll<HTMLElement>(
          '.pdf-doc-header, .pdf-text-block > *, .pdf-sheet-wrapper, .pdf-sheet-table tr, .pdf-latex-block, .pdf-code-block, .pdf-image-block, .pdf-canvas-block, .pdf-doc-footer'
        )
      );

      const elementBounds = breakableNodes
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            top: r.top - containerRect.top,
            bottom: r.bottom - containerRect.top,
            isHeading: ['H1', 'H2', 'H3', 'H4', 'H5', 'H6'].includes(el.tagName),
          };
        })
        .filter((b) => b.bottom > b.top);

      let currentY = 0;
      const totalHeightCssPx = rasterizer.totalHeightCssPx;
      let pageIndex = 0;

      while (currentY < totalHeightCssPx) {
        const theoreticalBottom = currentY + maxPageHeightCssPx;
        let breakY = theoreticalBottom;

        if (theoreticalBottom < totalHeightCssPx) {
          // Si un elemento queda partido por la mitad al final de la página, cortar antes de él
          const crossing = elementBounds.find(
            (b) => b.top < theoreticalBottom && b.bottom > theoreticalBottom
          );

          if (crossing && crossing.top > currentY + 60) {
            breakY = crossing.top;
          } else {
            // Evitar encabezados huérfanos al pie de página
            const orphanHeading = elementBounds.find(
              (b) => b.isHeading && b.top < theoreticalBottom && b.top > theoreticalBottom - 70
            );
            if (orphanHeading && orphanHeading.top > currentY + 60) {
              breakY = orphanHeading.top;
            }
          }
        } else {
          breakY = totalHeightCssPx;
        }

        if (breakY <= currentY) {
          breakY = Math.min(currentY + maxPageHeightCssPx, totalHeightCssPx);
        }

        const sliceHeightCssPx = breakY - currentY;
        const sliceHeightMm = (sliceHeightCssPx * contentWidthMm) / contentWidthPx;
        const pageCanvas = await rasterizer.renderSlice(currentY, sliceHeightCssPx, scale);

        try {
          if (pageIndex > 0) {
            pdf.addPage(format, orientation);
          }
          const imgData = pageCanvas.toDataURL('image/jpeg', 0.98);
          pdf.addImage(imgData, 'JPEG', marginLeftMm, marginTopMm, contentWidthMm, sliceHeightMm);
          pageIndex++;
        } finally {
          pageCanvas.width = pageCanvas.height = 0;
        }

        currentY = breakY;
      }

      pdf.save(`${filename}.pdf`);
    } finally {
      if (document.body.contains(renderContainer)) {
        document.body.removeChild(renderContainer);
      }
    }
  }

  /**
   * Abre la ventana nativa de impresión del navegador con estilos optimizados para PDF vectorial.
   * Flujo continuo sin páginas en blanco artificiales y supresión de encabezados/pies del navegador.
   */
  private async printViaBrowser(note: Note, options: ExportOptions): Promise<void> {
    const printWindow = window.open('', '_blank');
    if (!printWindow) {
      this.dialogs.notice('Impresión bloqueada', 'Permite las ventanas emergentes para imprimir el documento.');
      return;
    }

    const contentHtml = await this.buildNoteHtmlContentAsync(note, options);

    const pageRuleCss = `
      @page {
        size: ${options.pageSize || 'A4'} ${options.orientation || 'portrait'};
        margin: 16mm 18mm 20mm 18mm;
        @top-left-corner { content: ""; }
        @top-left { content: ""; }
        @top-center { content: ""; }
        @top-right { content: ""; }
        @top-right-corner { content: ""; }
        @bottom-left-corner { content: ""; }
        @bottom-left { content: ""; }
        @bottom-center { content: ""; }
        @bottom-right { content: ""; }
        @bottom-right-corner { content: ""; }
      }`;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html lang="es">
        <head>
          <meta charset="utf-8" />
          <title></title>
          <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css" />
          <link rel="preconnect" href="https://fonts.googleapis.com">
          <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
          <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,600;0,9..40,700;1,9..40,400&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
          <style>
            ${pageRuleCss}
            body {
              font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              color: #111827;
              background: #ffffff;
              line-height: 1.65;
              font-size: 14px;
              margin: 0;
              padding: 0;
            }
            .weave-pdf-document {
              max-width: 794px;
              margin: 0 auto;
            }
            @media print {
              ${pageRuleCss}
              body {
                padding: 0;
                margin: 0;
              }
              .pdf-blocks-container {
                display: block !important;
              }
              .pdf-block,
              .pdf-text-block {
                display: block !important;
                page-break-inside: auto !important;
                break-inside: auto !important;
              }
              .page-break-avoid,
              .pdf-sheet-wrapper,
              .pdf-sheet-table tr,
              .pdf-latex-block,
              .pdf-code-block,
              .pdf-image-block,
              .pdf-canvas-block {
                page-break-inside: avoid !important;
                break-inside: avoid !important;
              }
            }
            ${this.getPdfStyles()}
          </style>
        </head>
        <body>
          <div class="weave-pdf-document">
            ${contentHtml}
          </div>
        </body>
      </html>
    `);

    printWindow.onload = () => printWindow.setTimeout(() => printWindow.print(), 400);
    printWindow.document.close();
  }

  /**
   * Genera el HTML semántico del documento con todos sus bloques transformados para impresión.
   */
  private buildDocumentHeaderHtml(note: Note, options: ExportOptions): string {
    const includeTitle = options.includeTitle !== false;
    const includeMeta = options.includeMetadata !== false;
    const includeTags = options.includeTags !== false;

    let html = '<header class="pdf-doc-header page-break-avoid">';
    if (includeMeta && note.space) {
      html += `<div class="pdf-space-badge">${escapeHtml(note.space)}</div>`;
    }
    if (includeTitle) {
      html += `<h1 class="pdf-doc-title">${escapeHtml(note.title || 'Untitled Note')}</h1>`;
    }
    if (note.lead) {
      html += `<p class="pdf-doc-lead">${escapeHtml(note.lead)}</p>`;
    }
    if (includeTags && note.tags && note.tags.length > 0) {
      html += '<div class="pdf-tags-row">';
      note.tags.forEach((tag) => {
        html += `<span class="pdf-tag-chip">#${escapeHtml(tag)}</span>`;
      });
      html += '</div>';
    }
    html += '<hr class="pdf-header-divider" />';
    html += '</header>';
    return html;
  }

  private buildNoteHtmlContent(note: Note, options: ExportOptions): string {
    let html = this.buildDocumentHeaderHtml(note, options);

    // Cuerpo con bloques
    html += '<main class="pdf-blocks-container">';
    if (note.blocks && note.blocks.length > 0) {
      const sortedBlocks = [...note.blocks].sort((a, b) => a.order - b.order);
      for (const block of sortedBlocks) {
        html += this.renderBlockToHtml(block);
      }
    } else if (note.docType && note.docType !== 'block') {
      html += this.renderPureDocToHtml(note);
    }
    html += '</main>';

    // Pie de página
    html += '<footer class="pdf-doc-footer page-break-avoid">';
    html += `<span class="pdf-footer-brand">Weave Notes</span>`;
    html += `<span class="pdf-footer-date">${new Date(note.updatedAt || Date.now()).toLocaleDateString()}</span>`;
    html += '</footer>';

    return html;
  }

  /**
   * Versión asíncrona que comparte el renderizador Canvas de hojas de cálculo
   * (celdas, gráficos, formas e ink) cargándolo bajo demanda para conservar
   * los límites de carga diferida.
   */
  private async buildNoteHtmlContentAsync(note: Note, options: ExportOptions): Promise<string> {
    const hasSheetBlocks = Boolean(note.blocks?.some((b) => b.type === 'sheet'));
    const isPureSheet = note.docType === 'sheet' && Boolean(note.docData);
    if (!hasSheetBlocks && !isPureSheet) {
      return this.buildNoteHtmlContent(note, options);
    }

    let canvasExport: typeof import('../../editor/pure-sheet-editor/services/sheet-canvas-export') | null = null;
    try {
      canvasExport = await import('../../editor/pure-sheet-editor/services/sheet-canvas-export');
    } catch {
      return this.buildNoteHtmlContent(note, options);
    }

    let html = this.buildDocumentHeaderHtml(note, options);

    html += '<main class="pdf-blocks-container">';
    if (note.blocks && note.blocks.length > 0) {
      const sortedBlocks = [...note.blocks].sort((a, b) => a.order - b.order);
      for (const block of sortedBlocks) {
        if (block.type === 'sheet') {
          const rendered = canvasExport.renderSheetBlockToCanvasImage(block.content, { scale: 2 });
          if (rendered) {
            html += this.wrapCanvasSheetHtml(rendered.dataUrl, rendered.sheetName, false);
            continue;
          }
        }
        html += this.renderBlockToHtml(block);
      }
    } else if (isPureSheet) {
      const pages = canvasExport.renderSheetWorkbookToCanvasPages(note.docData, { scale: 2 });
      if (pages.length > 0) {
        const showSheetTitle = pages.length > 1;
        for (const page of pages) {
          html += this.wrapCanvasSheetHtml(page.dataUrl, page.sheetName, showSheetTitle);
        }
      } else {
        html += this.renderPureDocToHtml(note);
      }
    } else if (note.docType && note.docType !== 'block') {
      html += this.renderPureDocToHtml(note);
    }
    html += '</main>';

    html += '<footer class="pdf-doc-footer page-break-avoid">';
    html += `<span class="pdf-footer-brand">Weave Notes</span>`;
    html += `<span class="pdf-footer-date">${new Date(note.updatedAt || Date.now()).toLocaleDateString()}</span>`;
    html += '</footer>';

    return html;
  }

  private wrapCanvasSheetHtml(dataUrl: string, sheetName: string, showSheetTitle: boolean): string {
    const titleHtml = showSheetTitle
      ? `<div style="font-size:12px;font-weight:600;color:#334155;margin-bottom:6px;">${escapeHtml(sheetName)}</div>`
      : '';
    return `
      <div class="pdf-block pdf-sheet-wrapper pdf-canvas-block page-break-avoid">
        ${titleHtml}
        <div class="pdf-canvas-card" style="background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;padding:6px;">
          <img src="${dataUrl}" alt="${escapeHtml(sheetName)}" class="pdf-canvas-img" style="width:100%;height:auto;display:block;" />
        </div>
      </div>
    `;
  }

  private renderBlockToHtml(block: Block): string {
    const content = block.content || {};
    switch (block.type) {
      case 'text': {
        const docPages = (content['docData'] as { pages?: { html?: string }[] } | undefined)?.pages;
        const textContent = content['html']
          || (Array.isArray(docPages) && docPages.length
            ? docPages.map((p) => p.html || '').join('\n')
            : '<p></p>');
        const blockStyles = content['blockStyles'];
        const blockClass = `pdf-text-${block.id}`;

        let scopedStyles = '';
        let inlineStyleVars = '';
        if (blockStyles) {
          const tags = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const;
          tags.forEach((tag) => {
            const rule = blockStyles[tag];
            if (rule) {
              const parts: string[] = [];
              if (rule.color) {
                parts.push(`color: ${rule.color} !important;`);
                inlineStyleVars += `--custom-${tag}-color: ${rule.color}; `;
              }
              if (rule.fontSize) {
                parts.push(`font-size: ${rule.fontSize} !important;`);
                inlineStyleVars += `--custom-${tag}-size: ${rule.fontSize}; `;
              }
              if (rule.fontFamily) {
                parts.push(`font-family: ${rule.fontFamily} !important;`);
                inlineStyleVars += `--custom-${tag}-font: ${rule.fontFamily}; `;
              }
              if (parts.length > 0) {
                scopedStyles += `.${blockClass} ${tag} { ${parts.join(' ')} }\n`;
                if (tag === 'p') {
                  scopedStyles += `.${blockClass} li { ${parts.join(' ')} }\n`;
                }
              }
            }
          });
        }

        const styleTag = scopedStyles ? `<style>${scopedStyles}</style>` : '';
        return `
          <div class="pdf-block pdf-text-block ${blockClass}" style="${inlineStyleVars}">
            ${styleTag}
            ${textContent}
          </div>
        `;
      }

      case 'latex': {
        const rawFormula = content['formula'] || '';
        if (content['mode'] === 'document' || isLatexDocument(rawFormula)) {
          return `<div class="block"><p>LaTeX avanzado — código fuente. Descarga el PDF desde la vista previa del bloque.</p><pre><code>${escapeHtml(rawFormula)}</code></pre></div>`;
        }
        let renderedMath = '';
        try {
          renderedMath = renderFormula(rawFormula, content);
        } catch {
          renderedMath = `<code>${escapeHtml(rawFormula)}</code>`;
        }
        return `
          <div class="pdf-block pdf-latex-block page-break-avoid">
            <div class="pdf-latex-inner" style="font-size: ${normalizeLatexFontSize(content['fontSizePx'])}px; text-align: ${normalizeLatexAlignment(content['alignment'])};">${renderedMath}</div>
          </div>
        `;
      }

      case 'code': {
        const code = content['code'] || '';
        const lang = content['language'] || 'plaintext';
        return `
          <div class="pdf-block pdf-code-block page-break-avoid">
            <div class="pdf-code-header">
              <span class="pdf-code-lang">${escapeHtml(lang)}</span>
            </div>
            <pre class="pdf-code-pre"><code>${escapeHtml(code)}</code></pre>
          </div>
        `;
      }

      case 'sheet': {
        return this.renderSheetToHtmlTable(block);
      }

      case 'image': {
        const url = content['url'] || '';
        const caption = content['caption'] || '';
        if (!url) return '';
        return `
          <figure class="pdf-block pdf-image-block page-break-avoid">
            <img src="${escapeHtml(url)}" alt="${escapeHtml(caption)}" class="pdf-image" />
            ${caption ? `<figcaption class="pdf-image-caption">${escapeHtml(caption)}</figcaption>` : ''}
          </figure>
        `;
      }

      case 'mermaid': {
        const blockEl = typeof document !== 'undefined' ? document.querySelector(`[data-block-id="${block.id}"]`) : null;
        const svgEl = blockEl?.querySelector('.svg-container svg');
        if (svgEl) {
          const rawSvg = svgEl.outerHTML;
          // Remover estilos que limitan max-width y asegurar que el SVG se expanda responsivamente al ancho de página
          const responsiveSvg = rawSvg
            .replace(/style="[^"]*max-width:[^"]*"/i, 'style="width: 100%; height: auto;"')
            .replace(/max-width:[^;"]+;?/gi, '');

          return `
            <div class="pdf-block pdf-mermaid-block page-break-avoid">
              <div class="pdf-mermaid-svg-box">
                ${responsiveSvg}
              </div>
            </div>
          `;
        }
        const chart = content['chart'] || content['chartDefinition'] || '';
        return `
          <div class="pdf-block pdf-mermaid-block page-break-avoid">
            <div class="pdf-mermaid-header">Diagrama Mermaid</div>
            <pre class="pdf-code-pre"><code>${escapeHtml(chart)}</code></pre>
          </div>
        `;
      }

      case 'canvas': {
        const dataUrl = this.getCanvasBlockImage(block.id);
        if (dataUrl) {
          return `
            <div class="pdf-block pdf-canvas-block page-break-avoid">
              <div class="pdf-canvas-card">
                <img src="${dataUrl}" alt="Lienzo de dibujo" class="pdf-canvas-img" />
              </div>
            </div>
          `;
        }
        return `
          <div class="pdf-block pdf-canvas-placeholder page-break-avoid">
            <div class="pdf-canvas-badge">Lienzo Vectorial</div>
            <div class="pdf-canvas-note">Contenido interactivo sincronizado en Weave</div>
          </div>
        `;
      }

      default:
        return '';
    }
  }

  /**
   * Captura en vivo los trazos del lienzo montado en el DOM,
   * exportándolo a una imagen PNG de alta resolución.
   */
  private getCanvasBlockImage(blockId: string): string | null {
    if (typeof document === 'undefined') return null;
    const blockEl = document.querySelector(`[data-block-id="${blockId}"]`);
    if (!blockEl) return null;

    const canvases = Array.from(blockEl.querySelectorAll('canvas')) as HTMLCanvasElement[];
    if (canvases.length === 0) return null;

    try {
      const primaryCanvas = canvases.find((c) => c.width > 0 && c.height > 0) || canvases[0];
      if (!primaryCanvas || primaryCanvas.width === 0 || primaryCanvas.height === 0) return null;

      const offscreen = document.createElement('canvas');
      offscreen.width = primaryCanvas.width;
      offscreen.height = primaryCanvas.height;
      const ctx = offscreen.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, offscreen.width, offscreen.height);

      for (const canvas of canvases) {
        if (canvas.width > 0 && canvas.height > 0) {
          ctx.drawImage(canvas, 0, 0);
        }
      }

      return offscreen.toDataURL('image/png');
    } catch (err) {
      console.warn('No se pudo capturar canvas vectorial:', err);
      return null;
    }
  }

  /**
   * Transforma el snapshot de Univer Spreadsheet en una tabla HTML limpia para impresión,
   * preservando celdas combinadas (rowspan y colspan) y texto enriquecido con saltos de línea.
   */
  private renderSheetToHtmlTable(block: Block): string {
    return renderSheetBlockToHtml(block, {
      wrapperClass: 'pdf-block pdf-sheet-wrapper page-break-avoid',
      tableClass: 'pdf-sheet-table',
      tableStyle: 'table-layout: fixed; width: 100%; border-collapse: collapse;',
      cellClass: 'pdf-sheet-td',
    });
  }

  private getPdfStyles(): string {
    return `
      .weave-pdf-document {
        width: 100%;
        max-width: 100%;
        box-sizing: border-box;
        margin: 0 auto;
        color: #111827;
      }
      .pdf-doc-header {
        margin-bottom: 20px;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .pdf-space-badge {
        display: inline-block;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #6366f1;
        background: #eef2ff;
        padding: 3px 9px;
        border-radius: 4px;
        margin-bottom: 10px;
      }
      .pdf-doc-title {
        font-size: 28px;
        font-weight: 700;
        margin: 4px 0 10px 0;
        color: #111827;
        line-height: 1.25;
      }
      .pdf-doc-lead {
        font-size: 15px;
        color: #4b5563;
        margin: 0 0 12px 0;
        line-height: 1.5;
      }
      .pdf-tags-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 14px;
      }
      .pdf-tag-chip {
        font-size: 11px;
        color: #4b5563;
        background: #f3f4f6;
        padding: 2px 7px;
        border-radius: 3px;
      }
      .pdf-header-divider {
        border: 0;
        border-top: 1px solid #e5e7eb;
        margin: 16px 0;
      }
      .pdf-blocks-container {
        display: block;
      }
      .pdf-block {
        display: block;
        margin: 12px 0;
        page-break-inside: auto !important;
        break-inside: auto !important;
      }
      .pdf-text-block {
        display: block;
        page-break-inside: auto !important;
        break-inside: auto !important;
        font-size: 16.8px;
        line-height: 1.68;
      }
      .page-break-avoid,
      .pdf-sheet-wrapper,
      .pdf-sheet-table tr,
      .pdf-latex-block,
      .pdf-code-block,
      .pdf-image-block,
      .pdf-canvas-block {
        page-break-inside: avoid !important;
        break-inside: avoid !important;
      }
      .pdf-text-block p {
        margin: 0 0 10px 0;
        font-size: 16.8px;
        line-height: 1.68;
        color: #1f2937;
        orphans: 2;
        widows: 2;
      }
      .pdf-text-block h1 {
        font-size: 26.4px;
        font-weight: 700;
        margin: 22px 0 10px;
        color: #111827;
        border-bottom: 1px solid #e5e7eb;
        padding-bottom: 4px;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .pdf-text-block h2 {
        font-size: 21.6px;
        font-weight: 700;
        margin: 18px 0 8px;
        color: #111827;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .pdf-text-block h3 {
        font-size: 18px;
        font-weight: 600;
        margin: 14px 0 6px;
        color: #1f2937;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .pdf-text-block h4 {
        font-size: 16.8px;
        font-weight: 600;
        margin: 12px 0 4px;
        color: #1f2937;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .pdf-text-block h5 {
        font-size: 15.6px;
        font-weight: 600;
        margin: 10px 0 4px;
        color: #374151;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .pdf-text-block h6 {
        font-size: 14.4px;
        font-weight: 600;
        margin: 10px 0 4px;
        color: #4b5563;
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
      .pdf-text-block ul, .pdf-text-block ol {
        margin: 6px 0 12px 20px;
        padding: 0;
      }
      .pdf-text-block li {
        margin-bottom: 5px;
        font-size: 16.8px;
        orphans: 2;
        widows: 2;
      }
      .pdf-text-block blockquote {
        margin: 14px 0;
        padding: 10px 18px;
        font-size: 16px;
        background: #f9fafb;
        border-left: 3px solid #6366f1;
        color: #4b5563;
        font-style: italic;
      }
      .pdf-latex-block {
        background: #f9fafb;
        border: 1px solid #e5e7eb;
        border-radius: 6px;
        padding: 10px 16px;
        margin: 10px 0;
        font-size: 11.5px;
      }
      .pdf-latex-inner {
        display: block;
        text-align: center;
        overflow-x: auto;
        font-size: 11.5px;
      }
      .pdf-latex-inner .katex-display, .pdf-latex-inner .katex-display > .katex { text-align: inherit; }
      .pdf-latex-block .katex {
        font-size: 1em !important;
      }
      .pdf-code-block {
        background: #1f2937;
        border-radius: 6px;
        overflow: hidden;
        margin: 12px 0;
      }
      .pdf-code-header {
        background: #111827;
        padding: 5px 12px;
        font-size: 11px;
        color: #9ca3af;
        font-family: monospace;
      }
      .pdf-code-pre {
        margin: 0;
        padding: 12px;
        font-family: 'JetBrains Mono', monospace;
        font-size: 12px;
        color: #f3f4f6;
        line-height: 1.5;
        overflow-x: auto;
      }
      .pdf-sheet-wrapper {
        margin: 12px 0;
        border: 1px solid #d1d5db;
        border-radius: 6px;
        overflow-x: auto;
        background: #ffffff;
      }
      .pdf-sheet-table {
        width: 100%;
        border-collapse: collapse;
        border-spacing: 0;
        font-size: 11.5px;
        font-family: 'DM Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      }
      .pdf-sheet-td {
        border: 1px solid #e5e7eb;
        padding: 0;
        color: #1f2937;
        box-sizing: border-box;
        word-break: normal;
        overflow-wrap: break-word;
        vertical-align: top;
        line-height: 1.4;
      }
      .pdf-sheet-td.text-right {
        text-align: right;
      }
      .pdf-image-block {
        margin: 14px 0;
        text-align: center;
      }
      .pdf-image {
        max-width: 100%;
        border-radius: 6px;
        border: 1px solid #e5e7eb;
      }
      .pdf-image-caption {
        font-size: 12px;
        color: #6b7280;
        margin-top: 6px;
        font-style: italic;
      }
      .pdf-canvas-block {
        margin: 14px 0;
        text-align: center;
      }
      .pdf-canvas-card {
        border: 1px solid #e5e7eb;
        border-radius: 8px;
        background: #ffffff;
        padding: 8px;
        display: inline-block;
        max-width: 100%;
      }
      .pdf-canvas-img {
        max-width: 100%;
        height: auto;
        display: block;
        border-radius: 4px;
        margin: 0 auto;
      }
      .pdf-canvas-placeholder {
        padding: 16px;
        background: #f9fafb;
        border: 1px dashed #d1d5db;
        border-radius: 6px;
        text-align: center;
      }
      .pdf-canvas-badge {
        font-weight: 600;
        color: #374151;
        font-size: 13px;
      }
      .pdf-canvas-note {
        font-size: 11.5px;
        color: #6b7280;
        margin-top: 4px;
      }
      .pdf-mermaid-block {
        margin: 16px 0;
        text-align: center;
        width: 100%;
      }
      .pdf-mermaid-svg-box {
        display: block;
        width: 100%;
        background: #ffffff;
        padding: 12px 14px;
        border-radius: 8px;
        border: 1px solid #e5e7eb;
        box-sizing: border-box;
      }
      .pdf-mermaid-svg-box svg {
        width: 100% !important;
        max-width: 100% !important;
        min-width: 100% !important;
        height: auto !important;
        display: block;
        margin: 0 auto;
      }
      .pdf-doc-footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-top: 32px;
        padding-top: 12px;
        border-top: 1px solid #e5e7eb;
        font-size: 11px;
        color: #9ca3af;
      }
    `;
  }

  /**
   * Renderiza documentos especializados puros (hojas de cálculo, word, canvas, slides)
   * que no utilizan bloques individuales tradicionales.
   */
  private renderPureDocToHtml(note: Note): string {
    const docType = note.docType;
    const docData = note.docData;
    if (!docData) return '';

    if (docType === 'sheet') {
      return this.renderSheetToHtmlTable(createSyntheticSheetBlock(note));
    }

    if (docType === 'canvas') {
      const mountedCanvas = typeof document !== 'undefined'
        ? ((document.querySelector('.weave-canvas-surface') ||
            document.querySelector('.pure-canvas-workspace canvas')) as HTMLCanvasElement | null)
        : null;
      if (mountedCanvas && mountedCanvas.width > 0 && mountedCanvas.height > 0) {
        try {
          const imgUrl = mountedCanvas.toDataURL('image/png');
          return `
            <div class="pdf-block pdf-canvas-block page-break-avoid">
              <div class="pdf-canvas-card">
                <img src="${imgUrl}" alt="Lienzo Vectorial" class="pdf-canvas-img" />
              </div>
            </div>
          `;
        } catch {}
      }
      return `
        <div class="pdf-block pdf-canvas-placeholder page-break-avoid">
          <div class="pdf-canvas-badge">Lienzo Vectorial</div>
          <div class="pdf-canvas-note">${docData.elements?.length || 0} elementos guardados en Weave</div>
        </div>
      `;
    }

    if (docType === 'doc') {
      let htmlContent = '';
      if (Array.isArray(docData.pages) && docData.pages.length > 0) {
        htmlContent = docData.pages.map((p: { html?: string }) => p.html || '').join('\n');
      } else if (docData.type === 'doc' && Array.isArray(docData.content)) {
        htmlContent = this.proseMirrorToHtml(docData.content);
      } else if (docData.body?.dataStream) {
        const text = String(docData.body.dataStream).replace(/\r\n/g, '\n');
        htmlContent = text
          .split('\n')
          .filter((t) => t.trim().length > 0)
          .map((p) => `<p>${escapeHtml(p)}</p>`)
          .join('');
      } else if (typeof docData === 'string') {
        htmlContent = `<p>${escapeHtml(docData)}</p>`;
      }
      return `
        <div class="pdf-block pdf-text-block">
          ${htmlContent || '<p>Documento sin contenido</p>'}
        </div>
      `;
    }

    if (docType === 'slide') {
      return `
        <div class="pdf-block pdf-canvas-placeholder page-break-avoid">
          <div class="pdf-canvas-badge">📊 Presentación PowerPoint (.pptx)</div>
          <div class="pdf-canvas-note">Documento de diapositivas interactivo registrado en Weave</div>
        </div>
      `;
    }

    return '';
  }

  private proseMirrorToHtml(contentArray: any[]): string {
    return contentArray
      .map((node) => {
        if (node.type === 'paragraph') {
          const text = (node.content || []).map((c: any) => escapeHtml(c.text || '')).join('');
          return `<p>${text || '&nbsp;'}</p>`;
        }
        if (node.type && typeof node.type === 'string' && node.type.startsWith('heading')) {
          const level = node.attrs?.level || 1;
          const text = (node.content || []).map((c: any) => escapeHtml(c.text || '')).join('');
          return `<h${level}>${text}</h${level}>`;
        }
        return '';
      })
      .join('');
  }
}
