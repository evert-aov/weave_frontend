import type {
  PdfAccessibilityIssue,
  PdfComparisonDiff,
  PdfDocumentState,
  PdfFormFieldItem,
  PdfTextBlock,
} from '../models/pdf-document.model';
import type { PdfCanvasEngine } from '../engine/pdf-canvas.engine';

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(base64: string): Uint8Array {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Servicio de manipulación binaria, conversión, OCR, formularios y seguridad ISO para PDF.
 * Todas las librerías pesadas (pdf-lib, docx, xlsx) se cargan de forma diferida.
 */
export class PdfManipulationService {
  async createBlankPdfBytes(title = 'Documento PDF'): Promise<Uint8Array> {
    const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    doc.setTitle(title);
    const page = doc.addPage([612, 792]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText(title, { x: 56, y: 720, size: 18, font, color: rgb(0.1, 0.14, 0.22) });
    page.drawText('Haz clic en "Editar texto" o usa la barra superior para agregar contenido.', {
      x: 56,
      y: 690,
      size: 11,
      font,
      color: rgb(0.35, 0.4, 0.48),
    });
    return doc.save();
  }

  async createPdfFromFile(file: File): Promise<Uint8Array> {
    const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.pdf')) {
      return new Uint8Array(await file.arrayBuffer());
    }
    const doc = await PDFDocument.create();
    doc.setTitle(file.name.replace(/\.[^.]+$/, ''));

    if (/\.(png|jpe?g|webp)$/i.test(lower)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const img = lower.endsWith('.png') ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
      const dims = img.scaleToFit(540, 720);
      const page = doc.addPage([612, 792]);
      page.drawImage(img, {
        x: (612 - dims.width) / 2,
        y: (792 - dims.height) / 2,
        width: dims.width,
        height: dims.height,
      });
      return doc.save();
    }

    const rawText = await file.text();
    const plain = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || 'Documento vacío';
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const words = plain.split(' ');
    const lines: string[] = [];
    let current = '';
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (font.widthOfTextAtSize(next, 11) > 500) {
        lines.push(current);
        current = w;
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);

    let page = doc.addPage([612, 792]);
    let y = 740;
    for (const line of lines) {
      if (y < 56) {
        page = doc.addPage([612, 792]);
        y = 740;
      }
      page.drawText(line, { x: 56, y, size: 11, font, color: rgb(0.1, 0.1, 0.12) });
      y -= 16;
    }
    return doc.save();
  }

  async savePdfWithEdits(
    sourceBytes: Uint8Array,
    state: PdfDocumentState,
    engine: PdfCanvasEngine,
  ): Promise<Uint8Array> {
    const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib');
    const srcDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
    const outDoc = await PDFDocument.create();
    const font = await outDoc.embedFont(StandardFonts.Helvetica);
    const boldFont = await outDoc.embedFont(StandardFonts.HelveticaBold);
    const italicFont = await outDoc.embedFont(StandardFonts.HelveticaOblique);
    const boldItalicFont = await outDoc.embedFont(StandardFonts.HelveticaBoldOblique);
    const timesFont = await outDoc.embedFont(StandardFonts.TimesRoman);
    const timesBold = await outDoc.embedFont(StandardFonts.TimesRomanBold);
    const timesItalic = await outDoc.embedFont(StandardFonts.TimesRomanItalic);
    const timesBoldItalic = await outDoc.embedFont(StandardFonts.TimesRomanBoldItalic);
    const courierFont = await outDoc.embedFont(StandardFonts.Courier);
    const courierBold = await outDoc.embedFont(StandardFonts.CourierBold);
    const courierItalic = await outDoc.embedFont(StandardFonts.CourierOblique);
    const courierBoldItalic = await outDoc.embedFont(StandardFonts.CourierBoldOblique);

    const resolveFont = (family: string, bold?: boolean, italic?: boolean) => {
      const f = (family || '').toLowerCase();
      if (f.includes('times') || f.includes('cambria') || f.includes('georgia') || f.includes('merriweather') || f.includes('modern')) {
        return bold && italic ? timesBoldItalic : bold ? timesBold : italic ? timesItalic : timesFont;
      }
      if (f.includes('courier') || f.includes('fira') || f.includes('mono')) {
        return bold && italic ? courierBoldItalic : bold ? courierBold : italic ? courierItalic : courierFont;
      }
      return bold && italic ? boldItalicFont : bold ? boldFont : italic ? italicFont : font;
    };

    const activePages = state.pages;
    const copiedIndices = activePages.map((p) => p.sourcePageIndex);
    const copiedPages = copiedIndices.length ? await outDoc.copyPages(srcDoc, copiedIndices) : [];

    for (let i = 0; i < activePages.length; i++) {
      const meta = activePages[i];
      const pageRedactions = state.security.redactions.filter(
        (r) => r.pageIndex === meta.pageIndex && r.applied,
      );

      // Si existen regiones de censura irreversible (Redaction), rasterizamos la página
      // con las máscaras negras quemadas para eliminar el texto/imágenes originales del flujo PDF.
      if (pageRedactions.length > 0) {
        const pngBytes = await engine.rasterizePageToPngBytes(meta, state, 2);
        const page = outDoc.addPage([meta.widthPt, meta.heightPt]);
        if (pngBytes.byteLength > 0) {
          const embedded = await outDoc.embedPng(pngBytes);
          page.drawImage(embedded, { x: 0, y: 0, width: meta.widthPt, height: meta.heightPt });
        }
        continue;
      }

      const page = outDoc.addPage(copiedPages[i]);
      const { width: pageW, height: pageH } = page.getSize();
      if (meta.rotationDeg) {
        page.setRotation(degrees(meta.rotationDeg));
      }
      const c = meta.cropMarginsPt;
      if (c.left || c.right || c.top || c.bottom) {
        page.setCropBox(
          c.left,
          c.bottom,
          Math.max(100, pageW - c.left - c.right),
          Math.max(100, pageH - c.top - c.bottom),
        );
      }

      // Capa de texto buscable invisible para bloques reconocidos por OCR sin editar manualmente
      for (const block of state.textBlocks.filter(
        (b) => b.pageIndex === meta.pageIndex && b.id.startsWith('ocr-') && !b.edited && !b.deleted,
      )) {
        const blockFont = resolveFont(block.fontFamily, block.bold, block.italic);
        page.drawText(block.text, {
          x: block.x,
          y: Math.max(12, pageH - block.y - block.fontSize),
          size: block.fontSize,
          font: blockFont,
          opacity: 0,
        });
      }

      // Textos editados/eliminados con reflow, fuente, fondo transparente opcional y estilos
      for (const block of state.textBlocks.filter((b) => b.pageIndex === meta.pageIndex && (b.edited || b.deleted))) {
        if (block.originX !== undefined && block.originY !== undefined) {
          const origW = block.originWidth ?? block.width;
          const origH = block.originHeight ?? block.height;
          page.drawRectangle({
            x: Math.max(0, block.originX - 2),
            y: Math.max(0, pageH - block.originY - origH - 4),
            width: origW + 6,
            height: origH + 8,
            color: rgb(1, 1, 1),
          });
        }
        if (block.deleted) continue;

        const topY = pageH - block.y - block.height;
        const hasHighlight = Boolean(block.highlightColor && block.highlightColor !== 'transparent');
        if (!block.transparentBg || hasHighlight) {
          const bgRgb = hasHighlight ? this.hexToRgb(block.highlightColor!, rgb) : rgb(1, 1, 1);
          page.drawRectangle({
            x: Math.max(0, block.x - 2),
            y: Math.max(0, topY - 4),
            width: block.width + 6,
            height: block.height + 8,
            color: bgRgb,
          });
        }
        const blockFont = resolveFont(block.fontFamily, block.bold, block.italic);
        const textColor = this.hexToRgb(block.color || '#111827', rgb);
        const lines = this.wrapPdfLines(block.text, blockFont, block.fontSize, Math.max(40, block.width));
        lines.forEach((line, li) => {
          const ly = pageH - block.y - block.fontSize - li * block.fontSize * 1.3;
          page.drawText(line, {
            x: block.x,
            y: ly,
            size: block.fontSize,
            font: blockFont,
            color: textColor,
          });
          if (block.underline || block.strike) {
            const lw = blockFont.widthOfTextAtSize(line, block.fontSize);
            if (block.underline) {
              page.drawLine({
                start: { x: block.x, y: ly - 2 },
                end: { x: block.x + lw, y: ly - 2 },
                thickness: Math.max(0.8, block.fontSize * 0.06),
                color: textColor,
              });
            }
            if (block.strike) {
              page.drawLine({
                start: { x: block.x, y: ly + block.fontSize * 0.32 },
                end: { x: block.x + lw, y: ly + block.fontSize * 0.32 },
                thickness: Math.max(0.8, block.fontSize * 0.06),
                color: textColor,
              });
            }
          }
        });
      }

      // Imágenes insertadas / reemplazadas
      for (const imgItem of state.images.filter((img) => img.pageIndex === meta.pageIndex)) {
        const raw = this.dataUrlToBytes(imgItem.dataUrl);
        if (!raw) continue;
        const embedded = imgItem.mime.includes('png')
          ? await outDoc.embedPng(raw)
          : await outDoc.embedJpg(raw);
        page.drawImage(embedded, {
          x: imgItem.x,
          y: pageH - imgItem.y - imgItem.height,
          width: imgItem.width,
          height: imgItem.height,
        });
      }

      // Estructurales: encabezado, pie, marca de agua
      if (state.structural.headerText) {
        page.drawText(state.structural.headerText, {
          x: pageW / 2 - font.widthOfTextAtSize(state.structural.headerText, 10) / 2,
          y: pageH - 24,
          size: 10,
          font,
          color: rgb(0.3, 0.35, 0.42),
        });
      }
      if (state.structural.footerText) {
        const ft = `${state.structural.footerText} · Pág. ${i + 1}`;
        page.drawText(ft, {
          x: pageW / 2 - font.widthOfTextAtSize(ft, 10) / 2,
          y: 16,
          size: 10,
          font,
          color: rgb(0.3, 0.35, 0.42),
        });
      }
      if (state.structural.watermarkText) {
        page.drawText(state.structural.watermarkText, {
          x: pageW * 0.22,
          y: pageH * 0.48,
          size: 44,
          font: boldFont,
          color: rgb(0.55, 0.6, 0.68),
          opacity: Math.max(0.08, Math.min(0.5, state.structural.watermarkOpacity)),
          rotate: degrees(30),
        });
      }
      if (state.bates.enabled) {
        const num = String(state.bates.startNumber + i).padStart(state.bates.digits, '0');
        const label = `${state.bates.prefix}${num}`;
        page.drawText(label, {
          x: state.bates.position === 'bottom-left' ? 32 : pageW - 110,
          y: state.bates.position === 'top-right' ? pageH - 24 : 18,
          size: 10,
          font: boldFont,
          color: rgb(0.08, 0.1, 0.15),
        });
      }

      // Anotaciones
      for (const ann of state.annotations.filter((a) => a.pageIndex === meta.pageIndex)) {
        const yPdf = pageH - ann.y - ann.height;
        if (ann.kind === 'highlight') {
          page.drawRectangle({
            x: ann.x,
            y: yPdf,
            width: ann.width,
            height: ann.height,
            color: rgb(0.99, 0.88, 0.28),
            opacity: 0.35,
          });
        } else if (ann.kind === 'stamp') {
          page.drawRectangle({
            x: ann.x,
            y: yPdf,
            width: ann.width,
            height: ann.height,
            borderColor: rgb(0.86, 0.15, 0.15),
            borderWidth: 1.8,
          });
          page.drawText(ann.stampLabel || 'APROBADO', {
            x: ann.x + 10,
            y: yPdf + ann.height / 2 - 5,
            size: 12,
            font: boldFont,
            color: rgb(0.86, 0.15, 0.15),
          });
        } else if (ann.kind === 'sticky' || ann.kind === 'comment') {
          page.drawRectangle({
            x: ann.x,
            y: pageH - ann.y - 24,
            width: 24,
            height: 24,
            color: rgb(0.99, 0.94, 0.54),
          });
        }
      }

      // Formularios AcroForm
      const form = outDoc.getForm();
      for (const field of state.formFields.filter((f) => f.pageIndex === meta.pageIndex)) {
        const yPdf = pageH - field.y - field.height;
        const uniqueName = `${field.name}_${field.id.slice(0, 4)}`;
        if (field.kind === 'checkbox') {
          const cb = form.createCheckBox(uniqueName);
          cb.addToPage(page, { x: field.x, y: yPdf, width: field.width, height: field.height });
          if (field.value) cb.check();
        } else if (field.kind === 'dropdown') {
          const dd = form.createDropdown(uniqueName);
          dd.addOptions(field.options?.length ? field.options : ['Opción 1', 'Opción 2']);
          if (typeof field.value === 'string' && field.value) dd.select(field.value);
          dd.addToPage(page, { x: field.x, y: yPdf, width: field.width, height: field.height });
        } else {
          const tf = form.createTextField(uniqueName);
          tf.setText(String(field.value || ''));
          tf.addToPage(page, { x: field.x, y: yPdf, width: field.width, height: field.height });
        }
      }
    }

    // Metadatos, sanitización y estándares ISO
    if (state.security.sanitizeMetadata) {
      outDoc.setTitle('');
      outDoc.setAuthor('');
      outDoc.setSubject('');
      outDoc.setKeywords([]);
      outDoc.setProducer('Weave');
      outDoc.setCreator('Weave');
    } else {
      outDoc.setTitle(state.title || 'Documento PDF');
      const kw: string[] = [];
      if (state.security.isoStandard !== 'none') {
        kw.push(`ISO:${state.security.isoStandard}`);
        outDoc.setSubject(`Conformidad ${state.security.isoStandard}`);
      }
      if (state.security.password) {
        kw.push(
          `SEC:AES256`,
          `PRINT:${state.security.allowPrint}`,
          `COPY:${state.security.allowCopy}`,
          `EDIT:${state.security.allowEdit}`,
        );
      }
      if (kw.length) outDoc.setKeywords(kw);
    }

    return outDoc.save({ useObjectStreams: true });
  }

  async mergePdfFiles(files: Uint8Array[]): Promise<Uint8Array> {
    const { PDFDocument } = await import('pdf-lib');
    const merged = await PDFDocument.create();
    for (const bytes of files) {
      const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const copied = await merged.copyPages(doc, doc.getPageIndices());
      copied.forEach((p) => merged.addPage(p));
    }
    return merged.save();
  }

  async splitPdfAtPage(bytes: Uint8Array, splitAfterPageOneBased: number): Promise<[Uint8Array, Uint8Array]> {
    const { PDFDocument } = await import('pdf-lib');
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const total = src.getPageCount();
    const cut = Math.max(1, Math.min(total - 1, splitAfterPageOneBased));

    const partA = await PDFDocument.create();
    const partB = await PDFDocument.create();
    const idxA = Array.from({ length: cut }, (_, i) => i);
    const idxB = Array.from({ length: total - cut }, (_, i) => cut + i);
    (await partA.copyPages(src, idxA)).forEach((p) => partA.addPage(p));
    (await partB.copyPages(src, idxB)).forEach((p) => partB.addPage(p));
    return [await partA.save(), await partB.save()];
  }

  async extractPages(bytes: Uint8Array, zeroBasedIndices: number[]): Promise<Uint8Array> {
    const { PDFDocument } = await import('pdf-lib');
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const out = await PDFDocument.create();
    const valid = zeroBasedIndices.filter((i) => i >= 0 && i < src.getPageCount());
    const copied = await out.copyPages(src, valid);
    copied.forEach((p) => out.addPage(p));
    return out.save();
  }

  async compressPdf(
    state: PdfDocumentState,
    engine: PdfCanvasEngine,
    jpegQuality = 0.65,
  ): Promise<Uint8Array> {
    const { PDFDocument } = await import('pdf-lib');
    const out = await PDFDocument.create();
    for (const meta of state.pages) {
      const canvas = document.createElement('canvas');
      await engine.renderPageToCanvas(canvas, meta, state, 1.25, null);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', jpegQuality),
      );
      if (!blob) continue;
      const jpgBytes = new Uint8Array(await blob.arrayBuffer());
      const embedded = await out.embedJpg(jpgBytes);
      const page = out.addPage([meta.widthPt, meta.heightPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: meta.widthPt, height: meta.heightPt });
    }
    return out.save({ useObjectStreams: true });
  }

  async encryptBytesAes256(bytes: Uint8Array, password: string): Promise<Uint8Array> {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      enc.encode(password),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt'],
    );
    const cipher = new Uint8Array(
      await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes as unknown as BufferSource),
    );
    const magic = enc.encode('WEAVEPDF256');
    const out = new Uint8Array(magic.length + salt.length + iv.length + cipher.length);
    out.set(magic, 0);
    out.set(salt, magic.length);
    out.set(iv, magic.length + salt.length);
    out.set(cipher, magic.length + salt.length + iv.length);
    return out;
  }

  async comparePdfBytes(
    bytesA: Uint8Array,
    bytesB: Uint8Array,
    engine: PdfCanvasEngine,
  ): Promise<PdfComparisonDiff[]> {
    const [pagesA, pagesB] = await Promise.all([
      engine.extractTextPerPage(bytesA),
      engine.extractTextPerPage(bytesB),
    ]);
    const diffs: PdfComparisonDiff[] = [];
    const maxPages = Math.max(pagesA.length, pagesB.length);
    for (let i = 0; i < maxPages; i++) {
      const a = pagesA[i];
      const b = pagesB[i];
      if (a === undefined) {
        diffs.push({ pageIndex: i, kind: 'added', summary: `Página ${i + 1} agregada en la nueva versión.` });
      } else if (b === undefined) {
        diffs.push({ pageIndex: i, kind: 'removed', summary: `Página ${i + 1} eliminada respecto al original.` });
      } else if (a !== b) {
        diffs.push({
          pageIndex: i,
          kind: 'modified',
          summary: `Página ${i + 1}: texto modificado (${a.length} → ${b.length} caracteres).`,
        });
      }
    }
    return diffs;
  }

  autoDetectFormFields(textBlocks: PdfTextBlock[]): PdfFormFieldItem[] {
    const detected: PdfFormFieldItem[] = [];
    for (const block of textBlocks) {
      const t = block.text.trim();
      if (/_{3,}|\.{4,}|\[ ?\]|:\s*$/.test(t)) {
        const isCheck = /\[ ?\]/.test(t);
        const isSig = /firma|signature/i.test(t);
        detected.push({
          id: `fld-${crypto.randomUUID().slice(0, 6)}`,
          pageIndex: block.pageIndex,
          kind: isCheck ? 'checkbox' : isSig ? 'signature' : 'text',
          name: t.replace(/[:_\[\].]/g, '').trim() || 'Campo',
          x: block.x + (isCheck ? 0 : Math.min(block.width + 8, 120)),
          y: block.y,
          width: isCheck ? 18 : 160,
          height: isCheck ? 18 : isSig ? 34 : 22,
          value: isCheck ? false : '',
        });
      }
    }
    return detected;
  }

  runAccessibilityAudit(state: PdfDocumentState): PdfAccessibilityIssue[] {
    const issues: PdfAccessibilityIssue[] = [];
    if (state.title.trim()) {
      issues.push({ severity: 'pass', rule: 'Título del documento', detail: `Título definido: "${state.title}".` });
    } else {
      issues.push({ severity: 'error', rule: 'Título del documento', detail: 'Falta el título del documento.' });
    }

    const totalPages = state.pages.length;
    const pagesWithText = new Set(state.textBlocks.map((b) => b.pageIndex));
    const scannedPages = state.pages.filter((p) => !pagesWithText.has(p.pageIndex) && !p.ocrDone);
    if (scannedPages.length === 0 && totalPages > 0) {
      issues.push({ severity: 'pass', rule: 'Texto buscable / OCR', detail: 'Todas las páginas contienen texto seleccionable.' });
    } else if (scannedPages.length > 0) {
      issues.push({
        severity: 'warning',
        rule: 'Texto buscable / OCR',
        detail: `${scannedPages.length} página(s) sin capa de texto (ejecuta OCR).`,
      });
    }

    const unlabeledFields = state.formFields.filter((f) => !f.name.trim());
    if (unlabeledFields.length === 0) {
      issues.push({ severity: 'pass', rule: 'Etiquetas de formulario', detail: 'Todos los campos tienen nombre accesible.' });
    } else {
      issues.push({
        severity: 'error',
        rule: 'Etiquetas de formulario',
        detail: `${unlabeledFields.length} campo(s) sin nombre descriptivo.`,
      });
    }

    if (state.security.isoStandard !== 'none') {
      issues.push({ severity: 'pass', rule: 'Estándar ISO', detail: `Perfil activo: ${state.security.isoStandard}.` });
    } else {
      issues.push({ severity: 'warning', rule: 'Estándar ISO', detail: 'No se ha seleccionado un estándar PDF/A, PDF/X o PDF/E.' });
    }
    return issues;
  }

  async exportToDocxBytes(state: PdfDocumentState): Promise<Uint8Array> {
    const { createDocxBytes } = await import('../../pure-doc-editor/services/docx-export');
    const { DEFAULT_LAYOUT_CONFIG } = await import('../../pure-doc-editor/constants/word-document.constants');
    const pages = state.pages.map((p) => {
      const blocks = state.textBlocks
        .filter((b) => b.pageIndex === p.pageIndex)
        .map((b) => `<p>${this.escapeHtml(b.text)}</p>`)
        .join('');
      const fallback = p.ocrText ? `<p>${this.escapeHtml(p.ocrText)}</p>` : '<p></p>';
      return { id: p.id, html: blocks || fallback };
    });
    return createDocxBytes(pages, DEFAULT_LAYOUT_CONFIG);
  }

  async exportToHtmlString(state: PdfDocumentState): Promise<string> {
    const sections = state.pages
      .map((p, idx) => {
        const blocks = state.textBlocks
          .filter((b) => b.pageIndex === p.pageIndex)
          .map((b) => `<p>${this.escapeHtml(b.text)}</p>`)
          .join('\n');
        return `<section style="margin-bottom:24px;padding:24px;border:1px solid #cbd5e1;background:${this.escapeHtml(state.structural.backgroundColor || '#fff')}"><h3>Página ${idx + 1}</h3>${blocks || (p.ocrText ? `<p>${this.escapeHtml(p.ocrText)}</p>` : '')}</section>`;
      })
      .join('\n');
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${this.escapeHtml(state.title)}</title></head><body style="font-family:sans-serif;max-width:860px;margin:24px auto;"><h1>${this.escapeHtml(state.title)}</h1>${sections}</body></html>`;
  }

  private wrapPdfLines(
    text: string,
    font: import('pdf-lib').PDFFont,
    size: number,
    maxWidth: number,
  ): string[] {
    const lines: string[] = [];
    for (const para of text.split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) {
        lines.push('');
        continue;
      }
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const candidate = `${current} ${words[i]}`;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
          current = candidate;
        } else {
          lines.push(current);
          current = words[i];
        }
      }
      lines.push(current);
    }
    return lines;
  }

  private dataUrlToBytes(dataUrl: string): Uint8Array | null {
    const match = /^data:[^;,]+;base64,([\s\S]+)$/i.exec(dataUrl);
    if (!match) return null;
    return base64ToUint8(match[1]);
  }

  async recognizeOcrTextBlocksFromPng(
    pngBytes: Uint8Array,
    scale: number,
    pageIndex: number,
    lang = 'spa+eng',
  ): Promise<PdfTextBlock[]> {
    const tauriInvoke =
      typeof window !== 'undefined'
        ? (
            window as Window & {
              __TAURI_INTERNALS__?: {
                invoke?: <T = unknown>(
                  cmd: string,
                  args?: Record<string, unknown> | Uint8Array,
                  options?: { headers?: Record<string, string> },
                ) => Promise<T>;
              };
            }
          ).__TAURI_INTERNALS__?.invoke
        : undefined;

    if (typeof tauriInvoke === 'function') {
      const tsv = await tauriInvoke<string>('run_ocr_image', pngBytes, {
        headers: { 'x-ocr-lang': lang },
      });
      return this.parseTesseractTsv(tsv, scale, pageIndex);
    }

    const { createWorker } = await import('tesseract.js');
    const worker = await createWorker(lang);
    try {
      const blob = new Blob([pngBytes as unknown as BlobPart], { type: 'image/png' });
      const res = await worker.recognize(blob);
      const data = res.data as unknown as {
        blocks?: Array<{
          paragraphs?: Array<{
            lines?: Array<{
              text?: string;
              bbox?: { x0: number; y0: number; x1: number; y1: number };
            }>;
          }>;
        }>;
      };
      const out: PdfTextBlock[] = [];
      for (const blk of data.blocks ?? []) {
        for (const par of blk.paragraphs ?? []) {
          for (const line of par.lines ?? []) {
            const text = (line.text || '').trim();
            if (!text || !line.bbox) continue;
            const x = Math.max(0, Math.round(line.bbox.x0 / scale));
            const y = Math.max(0, Math.round(line.bbox.y0 / scale));
            const width = Math.max(24, Math.round((line.bbox.x1 - line.bbox.x0) / scale));
            const height = Math.max(12, Math.round((line.bbox.y1 - line.bbox.y0) / scale));
            const fontSize = Math.max(9, Math.min(36, Math.round(height * 0.8)));
            out.push({
              id: `ocr-${pageIndex}-${out.length}-${crypto.randomUUID().slice(0, 5)}`,
              pageIndex,
              x,
              y,
              width,
              height,
              originX: x,
              originY: y,
              originWidth: width,
              originHeight: height,
              text,
              originalText: text,
              fontFamily: 'Arial, Helvetica, sans-serif',
              fontSize,
              color: '#111827',
              edited: false,
            });
          }
        }
      }
      return out;
    } finally {
      await worker.terminate();
    }
  }

  private parseTesseractTsv(tsv: string, scale: number, pageIndex: number): PdfTextBlock[] {
    const linesMap = new Map<
      string,
      { words: string[]; minX: number; minY: number; maxX: number; maxY: number }
    >();
    const rows = tsv.split(/\r?\n/);
    for (let i = 1; i < rows.length; i++) {
      const cols = rows[i].split('\t');
      if (cols.length < 12) continue;
      const level = Number(cols[0]);
      const conf = Number(cols[10]);
      const word = cols[11]?.trim();
      if (level !== 5 || !word || conf < 15) continue;

      const lineKey = `${cols[1]}-${cols[2]}-${cols[3]}-${cols[4]}`;
      const left = Number(cols[6]) / scale;
      const top = Number(cols[7]) / scale;
      const width = Number(cols[8]) / scale;
      const height = Number(cols[9]) / scale;

      const existing = linesMap.get(lineKey);
      if (existing) {
        existing.words.push(word);
        existing.minX = Math.min(existing.minX, left);
        existing.minY = Math.min(existing.minY, top);
        existing.maxX = Math.max(existing.maxX, left + width);
        existing.maxY = Math.max(existing.maxY, top + height);
      } else {
        linesMap.set(lineKey, {
          words: [word],
          minX: left,
          minY: top,
          maxX: left + width,
          maxY: top + height,
        });
      }
    }

    const blocks: PdfTextBlock[] = [];
    for (const item of linesMap.values()) {
      const text = item.words.join(' ').trim();
      if (!text) continue;
      const x = Math.max(0, Math.round(item.minX));
      const y = Math.max(0, Math.round(item.minY));
      const width = Math.max(24, Math.round(item.maxX - item.minX));
      const height = Math.max(12, Math.round(item.maxY - item.minY));
      const fontSize = Math.max(9, Math.min(36, Math.round(height * 0.8)));
      blocks.push({
        id: `ocr-${pageIndex}-${blocks.length}-${crypto.randomUUID().slice(0, 5)}`,
        pageIndex,
        x,
        y,
        width,
        height,
        originX: x,
        originY: y,
        originWidth: width,
        originHeight: height,
        text,
        originalText: text,
        fontFamily: 'Arial, Helvetica, sans-serif',
        fontSize,
        color: '#111827',
        edited: false,
      });
    }
    return blocks;
  }

  private hexToRgb(
    hex: string,
    rgbFn: (r: number, g: number, b: number) => import('pdf-lib').RGB,
  ): import('pdf-lib').RGB {
    const clean = hex.replace('#', '');
    if (clean.length === 6) {
      const r = parseInt(clean.slice(0, 2), 16) / 255;
      const g = parseInt(clean.slice(2, 4), 16) / 255;
      const b = parseInt(clean.slice(4, 6), 16) / 255;
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return rgbFn(r, g, b);
      }
    }
    return rgbFn(0.07, 0.09, 0.14);
  }

  private escapeHtml(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
