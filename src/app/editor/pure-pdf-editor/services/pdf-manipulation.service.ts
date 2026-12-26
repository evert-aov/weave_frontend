import type {
  PdfComparisonDiff,
  PdfDocumentState,
  PdfTextBlock,
} from '../models/pdf-document.model';
import type { PdfCanvasEngine } from '../engine/pdf-canvas.engine';
import { isTauriRuntime, tauriInvoke } from '../../../core/utils/tauri';
import { escapeHtml } from '../../../core/utils/text-escape';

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
    const { PDFDocument, StandardFonts, rgb, degrees, PDFName, PDFString, PDFArray } = await import('pdf-lib');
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

      // Enmascarar posiciones originales de imágenes/enlaces/multimedia movidos o eliminados (reimportados de Weave)
      const maskBg = this.hexToRgb(state.structural.backgroundColor || '#ffffff', rgb);
      const maskMovedOrDeleted = (item: { x: number; y: number; width?: number; height?: number; originX?: number; originY?: number; originWidth?: number; originHeight?: number; deleted?: boolean }, fallbackW: number, fallbackH: number) => {
        if (item.originX === undefined || item.originY === undefined) return;
        const ow = item.originWidth ?? item.width ?? fallbackW;
        const oh = item.originHeight ?? item.height ?? fallbackH;
        const moved = item.deleted || item.x !== item.originX || item.y !== item.originY || (item.width ?? fallbackW) !== ow || (item.height ?? fallbackH) !== oh;
        if (!moved) return;
        page.drawRectangle({
          x: Math.max(0, item.originX - 2),
          y: Math.max(0, pageH - item.originY - oh - 2),
          width: ow + 4,
          height: oh + 4,
          color: maskBg,
        });
      };
      for (const imgItem of state.images.filter((img) => img.pageIndex === meta.pageIndex)) {
        maskMovedOrDeleted(imgItem, imgItem.width, imgItem.height);
      }
      for (const lnk of state.structural.links.filter((l) => l.pageIndex === meta.pageIndex)) {
        maskMovedOrDeleted(lnk, lnk.width, lnk.height);
      }
      for (const m of state.structural.media.filter((item) => item.pageIndex === meta.pageIndex)) {
        maskMovedOrDeleted(m, m.kind === 'video' ? 320 : 240, m.kind === 'video' ? 180 : 44);
      }
      for (const a of state.annotations.filter((ann) => ann.pageIndex === meta.pageIndex)) {
        maskMovedOrDeleted(a, a.width, a.height);
      }

      // Imágenes detrás del texto
      for (const imgItem of state.images.filter((img) => img.pageIndex === meta.pageIndex && !img.deleted && img.layer === 'behind')) {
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
          opacity: imgItem.opacity ?? 0.85,
          rotate: imgItem.rotationDeg ? degrees(-imgItem.rotationDeg) : undefined,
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
        const rot = block.rotationDeg ?? 0;
        const isVertical = rot === -90 || rot === 90;
        const wrapLimit = Math.max(40, isVertical ? block.height : block.width);
        const lines = this.wrapPdfLines(block.text, blockFont, block.fontSize, wrapLimit);
        const lineStep = block.fontSize * 1.3;
        lines.forEach((line, li) => {
          if (rot === -90) {
            const lx = block.x + block.fontSize + li * lineStep;
            const ly = pageH - (block.y + block.height);
            page.drawText(line, {
              x: lx,
              y: ly,
              size: block.fontSize,
              font: blockFont,
              color: textColor,
              rotate: degrees(90),
            });
          } else if (rot === 90) {
            const lx = block.x + block.width - block.fontSize - li * lineStep;
            const ly = pageH - block.y;
            page.drawText(line, {
              x: lx,
              y: ly,
              size: block.fontSize,
              font: blockFont,
              color: textColor,
              rotate: degrees(-90),
            });
          } else if (rot === 180) {
            const lx = block.x + block.width;
            const ly = pageH - block.y - block.height + block.fontSize + li * lineStep;
            page.drawText(line, {
              x: lx,
              y: ly,
              size: block.fontSize,
              font: blockFont,
              color: textColor,
              rotate: degrees(180),
            });
          } else {
            const ly = pageH - block.y - block.fontSize - li * lineStep;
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
          }
        });
      }

      // Imágenes delante del texto
      for (const imgItem of state.images.filter((img) => img.pageIndex === meta.pageIndex && !img.deleted && img.layer !== 'behind')) {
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
          opacity: imgItem.opacity ?? 1,
          rotate: imgItem.rotationDeg ? degrees(-imgItem.rotationDeg) : undefined,
        });
      }

      // Estructurales: encabezado, pie, marca de agua (estilo Word)
      const hfSize = state.structural.headerFooterFontSize || 9.5;
      const hfMargin = 36;
      const showDivider = state.structural.showHeaderFooterDivider !== false;
      const showPageNums = state.structural.showPageNumbers !== false;
      if (state.structural.headerText) {
        const ht = state.structural.headerText;
        const hAlign = state.structural.headerAlign ?? 'center';
        const hw = font.widthOfTextAtSize(ht, hfSize);
        const hx = hAlign === 'left' ? hfMargin : hAlign === 'right' ? pageW - hfMargin - hw : (pageW - hw) / 2;
        page.drawText(ht, {
          x: hx,
          y: pageH - 22,
          size: hfSize,
          font,
          color: rgb(0.39, 0.45, 0.55),
        });
        if (showDivider) {
          page.drawLine({
            start: { x: hfMargin, y: pageH - 30 },
            end: { x: pageW - hfMargin, y: pageH - 30 },
            thickness: 0.75,
            color: rgb(0.8, 0.84, 0.88),
          });
        }
      }
      const footerParts: string[] = [];
      if (state.structural.footerText) footerParts.push(state.structural.footerText);
      if (showPageNums && (state.structural.footerText || state.structural.headerText)) {
        footerParts.push(`Pág. ${i + 1} de ${activePages.length}`);
      }
      if (footerParts.length > 0) {
        const ft = footerParts.join('  ·  ');
        const fAlign = state.structural.footerAlign ?? 'center';
        const fw = font.widthOfTextAtSize(ft, hfSize);
        const fx = fAlign === 'left' ? hfMargin : fAlign === 'right' ? pageW - hfMargin - fw : (pageW - fw) / 2;
        if (showDivider) {
          page.drawLine({
            start: { x: hfMargin, y: 28 },
            end: { x: pageW - hfMargin, y: 28 },
            thickness: 0.75,
            color: rgb(0.8, 0.84, 0.88),
          });
        }
        page.drawText(ft, {
          x: fx,
          y: 14,
          size: hfSize,
          font,
          color: rgb(0.39, 0.45, 0.55),
        });
      }
      if (state.structural.pageBorderStyle && state.structural.pageBorderStyle !== 'none') {
        const inset = 18;
        const bw = Math.max(1, Math.min(8, state.structural.pageBorderWidth || 1.5));
        const borderColor = this.hexToRgb(state.structural.pageBorderColor || '#334155', rgb);
        page.drawRectangle({
          x: inset,
          y: inset,
          width: pageW - inset * 2,
          height: pageH - inset * 2,
          borderColor,
          borderWidth: bw,
          borderDashArray: state.structural.pageBorderStyle === 'dashed' ? [6, 4] : undefined,
        });
        if (state.structural.pageBorderStyle === 'double') {
          const inner = inset + bw + 3;
          page.drawRectangle({
            x: inner,
            y: inner,
            width: pageW - inner * 2,
            height: pageH - inner * 2,
            borderColor,
            borderWidth: Math.max(0.8, bw * 0.7),
          });
        }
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

      // Enlaces interactivos (anotación /Link real + texto azul subrayado)
      const addUriAnnotation = (rect: [number, number, number, number], rawUrl: string) => {
        const cleanUrl = rawUrl.trim();
        if (!/^https?:\/\//i.test(cleanUrl) && !/^mailto:/i.test(cleanUrl)) return;
        const linkAnnot = outDoc.context.obj({
          Type: 'Annot',
          Subtype: 'Link',
          Rect: rect,
          Border: [0, 0, 0],
          A: {
            Type: 'Action',
            S: 'URI',
            URI: PDFString.of(cleanUrl),
          },
        });
        const linkRef = outDoc.context.register(linkAnnot);
        const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
        if (existingAnnots) {
          existingAnnots.push(linkRef);
        } else {
          page.node.set(PDFName.of('Annots'), outDoc.context.obj([linkRef]));
        }
      };

      for (const lnk of state.structural.links.filter((l) => l.pageIndex === meta.pageIndex && !l.deleted)) {
        const yPdf = pageH - lnk.y - lnk.height;
        if (lnk.style !== 'area') {
          const fs = Math.max(9, Math.min(28, lnk.fontSize || 12));
          const label = (lnk.label || lnk.url || 'Enlace').trim();
          const textY = yPdf + (lnk.height - fs) / 2 + 2;
          const linkColor = rgb(0.11, 0.31, 0.85);
          page.drawText(label, {
            x: lnk.x + 2,
            y: textY,
            size: fs,
            font,
            color: linkColor,
          });
          const tw = Math.min(lnk.width - 4, font.widthOfTextAtSize(label, fs));
          page.drawLine({
            start: { x: lnk.x + 2, y: textY - 2 },
            end: { x: lnk.x + 2 + tw, y: textY - 2 },
            thickness: Math.max(0.75, fs * 0.06),
            color: linkColor,
          });
        }
        addUriAnnotation([lnk.x, yPdf, lnk.x + lnk.width, yPdf + lnk.height], lnk.url);
      }

      // Multimedia (solo preview en imagen + enlace clickeable si tiene URL externa; nunca incrusta el video)
      for (const m of state.structural.media.filter((item) => item.pageIndex === meta.pageIndex && !item.deleted)) {
        const mw = Math.max(120, m.width || (m.kind === 'video' ? 320 : 240));
        const mh = Math.max(m.kind === 'video' ? 80 : 34, m.height || (m.kind === 'video' ? 180 : 44));
        const yPdf = pageH - m.y - mh;
        const accent = m.kind === 'audio' ? rgb(0.85, 0.47, 0.02) : rgb(0.49, 0.23, 0.93);
        page.drawRectangle({
          x: m.x,
          y: yPdf,
          width: mw,
          height: mh,
          color: rgb(0.06, 0.09, 0.16),
          borderColor: accent,
          borderWidth: 1.2,
        });
        if (m.posterDataUrl) {
          const poster = await this.fetchImageBytes(m.posterDataUrl);
          if (poster) {
            try {
              const posterImg = poster.isPng
                ? await outDoc.embedPng(poster.bytes)
                : await outDoc.embedJpg(poster.bytes);
              page.drawImage(posterImg, { x: m.x, y: yPdf, width: mw, height: mh });
            } catch {
              // Si el formato no es PNG/JPG estándar, mantenemos la tarjeta oscura limpia
            }
          }
        }
        // Barra inferior semitransparente para legibilidad del título
        const barH = m.kind === 'video' ? Math.min(26, mh * 0.28) : mh;
        page.drawRectangle({
          x: m.x,
          y: yPdf,
          width: mw,
          height: barH,
          color: rgb(0.06, 0.09, 0.16),
          opacity: m.kind === 'video' ? 0.78 : 0.92,
        });
        if (m.kind === 'video') {
          const playR = Math.max(14, Math.min(22, Math.min(mw, mh) * 0.14));
          page.drawCircle({
            x: m.x + mw / 2,
            y: yPdf + mh / 2 + 4,
            size: playR,
            color: rgb(0.06, 0.09, 0.16),
            opacity: 0.72,
            borderColor: rgb(1, 1, 1),
            borderWidth: 1.5,
          });
          page.drawText('>', {
            x: m.x + mw / 2 - 4,
            y: yPdf + mh / 2 - 1,
            size: 14,
            font: boldFont,
            color: rgb(1, 1, 1),
          });
        }
        const label = m.title || (m.kind === 'audio' ? 'Audio' : 'Video');
        page.drawText(label, {
          x: m.x + 10,
          y: yPdf + (barH - 10) / 2 + 2,
          size: 10,
          font: boldFont,
          color: rgb(0.97, 0.98, 0.99),
        });
        if (m.url && /^https?:\/\//i.test(m.url)) {
          addUriAnnotation([m.x, yPdf, m.x + mw, yPdf + mh], m.url);
        }
      }

      // Anotaciones (resaltado, dibujo a mano alzada, sellos y notas adhesivas /Text)
      for (const ann of state.annotations.filter((a) => a.pageIndex === meta.pageIndex && !a.deleted)) {
        const yPdf = pageH - ann.y - ann.height;
        const annColor = this.hexToRgb(ann.color || '#fde047', rgb);
        if (ann.kind === 'highlight') {
          page.drawRectangle({
            x: ann.x,
            y: yPdf,
            width: ann.width,
            height: ann.height,
            color: annColor,
            opacity: 0.35,
          });
        } else if (ann.kind === 'draw' && ann.points && ann.points.length > 1) {
          const thickness = Math.max(1, ann.strokeWidth || 2.5);
          for (let pi = 1; pi < ann.points.length; pi++) {
            const p0 = ann.points[pi - 1];
            const p1 = ann.points[pi];
            page.drawLine({
              start: { x: p0.x, y: pageH - p0.y },
              end: { x: p1.x, y: pageH - p1.y },
              thickness,
              color: annColor,
            });
          }
        } else if (ann.kind === 'stamp') {
          page.drawRectangle({
            x: ann.x,
            y: yPdf,
            width: ann.width,
            height: ann.height,
            borderColor: annColor,
            borderWidth: 1.8,
          });
          const label = ann.stampLabel || 'APROBADO';
          const tw = boldFont.widthOfTextAtSize(label, 12);
          page.drawText(label, {
            x: ann.x + Math.max(6, (ann.width - tw) / 2),
            y: yPdf + ann.height / 2 - 4,
            size: 12,
            font: boldFont,
            color: annColor,
          });
        } else if (ann.kind === 'sticky') {
          const nw = Math.max(26, ann.width || 28);
          const nh = Math.max(26, ann.height || 28);
          const ny = pageH - ann.y - nh;
          page.drawRectangle({
            x: ann.x,
            y: ny,
            width: nw,
            height: nh,
            color: annColor,
            borderColor: rgb(0.79, 0.54, 0.02),
            borderWidth: 1.1,
          });
          if (ann.text?.trim()) {
            const textAnnot = outDoc.context.obj({
              Type: 'Annot',
              Subtype: 'Text',
              Rect: [ann.x, ny, ann.x + nw, ny + nh],
              Contents: PDFString.of(ann.text.trim()),
              T: PDFString.of(ann.author || 'Weave'),
              Name: PDFName.of('Comment'),
            });
            const annotRef = outDoc.context.register(textAnnot);
            const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
            if (existingAnnots) {
              existingAnnots.push(annotRef);
            } else {
              page.node.set(PDFName.of('Annots'), outDoc.context.obj([annotRef]));
            }
          }
        }
      }
    }

    // Incrustar metadatos editables ligeros de Weave (sin binarios de video/audio) para reimportación 100% editable
    try {
      const editableSnapshot = {
        version: 1,
        images: state.images
          .filter((im) => !im.deleted)
          .map((im) => ({
            ...im,
            originX: im.x,
            originY: im.y,
            originWidth: im.width,
            originHeight: im.height,
          })),
        structural: {
          ...state.structural,
          links: state.structural.links
            .filter((l) => !l.deleted)
            .map((l) => ({
              ...l,
              originX: l.x,
              originY: l.y,
              originWidth: l.width,
              originHeight: l.height,
            })),
          media: state.structural.media
            .filter((m) => !m.deleted)
            .map((m) => ({
              ...m,
              url: m.url?.startsWith('blob:') ? '' : m.url,
              sourceType: m.url?.startsWith('http') ? 'url' : m.sourceType,
              originX: m.x,
              originY: m.y,
              originWidth: m.width || (m.kind === 'video' ? 320 : 240),
              originHeight: m.height || (m.kind === 'video' ? 180 : 44),
            })),
        },
        annotations: state.annotations
          .filter((a) => !a.deleted)
          .map((a) => ({
            ...a,
            originX: a.x,
            originY: a.y,
            originWidth: a.width,
            originHeight: a.height,
          })),
        bates: state.bates,
      };
      const jsonBytes = new TextEncoder().encode(JSON.stringify(editableSnapshot));
      await outDoc.attach(jsonBytes, 'weave-pdf-state.json', {
        mimeType: 'application/json',
        description: 'Weave editable PDF layers metadata',
      });
    } catch {
      // No bloquear la exportación del PDF si el adjunto de metadatos falla
    }

    outDoc.setTitle(state.title || 'Documento PDF');
    outDoc.setProducer('Weave PDF Suite');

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

  async addBlankPageAfter(
    bytes: Uint8Array,
    afterZeroBasedIndex: number,
    widthPt = 612,
    heightPt = 792,
  ): Promise<Uint8Array> {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const insertAt = Math.max(0, Math.min(doc.getPageCount(), afterZeroBasedIndex + 1));
    doc.insertPage(insertAt, [Math.max(120, widthPt), Math.max(120, heightPt)]);
    return doc.save({ useObjectStreams: true });
  }

  async duplicatePageAt(bytes: Uint8Array, zeroBasedIndex: number): Promise<Uint8Array> {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const idx = Math.max(0, Math.min(doc.getPageCount() - 1, zeroBasedIndex));
    const [copied] = await doc.copyPages(doc, [idx]);
    doc.insertPage(idx + 1, copied);
    return doc.save({ useObjectStreams: true });
  }

  async compressPdf(
    state: PdfDocumentState,
    engine: PdfCanvasEngine,
    jpegQuality = 0.65,
  ): Promise<Uint8Array> {
    const { PDFDocument } = await import('pdf-lib');
    const out = await PDFDocument.create();
    const clampedQ = Math.max(0.3, Math.min(0.95, jpegQuality));
    // Escala de compresión real (sin inflar por el supersampling 2x del visor)
    const targetScale = clampedQ <= 0.5 ? 0.95 : clampedQ <= 0.75 ? 1.15 : 1.35;
    for (const meta of state.pages) {
      const renderCanvas = document.createElement('canvas');
      await engine.renderPageToCanvas(renderCanvas, meta, state, 1, null);
      const outW = Math.max(120, Math.round(meta.widthPt * targetScale));
      const outH = Math.max(120, Math.round(meta.heightPt * targetScale));
      const downCanvas = document.createElement('canvas');
      downCanvas.width = outW;
      downCanvas.height = outH;
      const dCtx = downCanvas.getContext('2d', { alpha: false });
      if (!dCtx) continue;
      dCtx.fillStyle = state.structural.backgroundColor || '#ffffff';
      dCtx.fillRect(0, 0, outW, outH);
      dCtx.imageSmoothingEnabled = true;
      dCtx.imageSmoothingQuality = 'high';
      dCtx.drawImage(renderCanvas, 0, 0, outW, outH);
      renderCanvas.width = 0;
      renderCanvas.height = 0;

      const blob = await new Promise<Blob | null>((resolve) =>
        downCanvas.toBlob(resolve, 'image/jpeg', clampedQ),
      );
      downCanvas.width = 0;
      downCanvas.height = 0;
      if (!blob) continue;
      const jpgBytes = new Uint8Array(await blob.arrayBuffer());
      const embedded = await out.embedJpg(jpgBytes);
      const page = out.addPage([meta.widthPt, meta.heightPt]);
      page.drawImage(embedded, { x: 0, y: 0, width: meta.widthPt, height: meta.heightPt });
    }
    return out.save({ useObjectStreams: true });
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

  private async collectAllPageBlocks(
    state: PdfDocumentState,
    engine?: PdfCanvasEngine,
  ): Promise<Map<number, PdfTextBlock[]>> {
    const byPage = new Map<number, PdfTextBlock[]>();
    for (const p of state.pages) {
      const existing = state.textBlocks.filter((b) => b.pageIndex === p.pageIndex && !b.deleted);
      let blocks = existing;
      if (!blocks.length && engine) {
        const extracted = await engine.ensurePageTextBlocks(p);
        if (extracted.length) {
          blocks = extracted.filter((b) => !b.deleted);
        }
      }
      const sorted = [...blocks].sort((a, b) => (Math.abs(a.y - b.y) > 4 ? a.y - b.y : a.x - b.x));
      byPage.set(p.pageIndex, sorted);
    }
    return byPage;
  }

  private formatBlockHtml(block: PdfTextBlock): string {
    let content = escapeHtml(block.text).replace(/\n/g, '<br>');
    if (block.bold) content = `<strong>${content}</strong>`;
    if (block.italic) content = `<em>${content}</em>`;
    if (block.underline) content = `<u>${content}</u>`;
    if (block.strike) content = `<s>${content}</s>`;
    const styles: string[] = [];
    if (block.fontSize) styles.push(`font-size:${Math.round(block.fontSize)}pt`);
    if (block.color && block.color !== '#111827') styles.push(`color:${escapeHtml(block.color)}`);
    const styleAttr = styles.length ? ` style="${styles.join(';')}"` : '';
    return `<p${styleAttr}>${content}</p>`;
  }

  async exportToDocxBytes(state: PdfDocumentState, engine?: PdfCanvasEngine): Promise<Uint8Array> {
    const { createDocxBytes } = await import('../../pure-doc-editor/services/docx-export');
    const { DEFAULT_LAYOUT_CONFIG } = await import('../../pure-doc-editor/constants/word-document.constants');
    const byPage = await this.collectAllPageBlocks(state, engine);
    const pages = state.pages.map((p) => {
      const blocks = (byPage.get(p.pageIndex) ?? []).map((b) => this.formatBlockHtml(b)).join('');
      const fallback = p.ocrText ? `<p>${escapeHtml(p.ocrText)}</p>` : '<p></p>';
      return { id: p.id, html: blocks || fallback };
    });
    return createDocxBytes(pages, DEFAULT_LAYOUT_CONFIG);
  }

  async exportToHtmlString(
    state: PdfDocumentState,
    engine?: PdfCanvasEngine,
    onProgress?: (page: number, total: number) => void,
  ): Promise<string> {
    if (engine) {
      const pageHtmlParts: string[] = [];
      const total = state.pages.length;
      for (let idx = 0; idx < total; idx++) {
        onProgress?.(idx + 1, total);
        const meta = state.pages[idx];
        const crop = meta.cropMarginsPt;
        const visibleW = Math.max(120, Math.round(meta.widthPt - (crop?.left || 0) - (crop?.right || 0)));
        const visibleH = Math.max(120, Math.round(meta.heightPt - (crop?.top || 0) - (crop?.bottom || 0)));
        const [bgDataUrl, nativeSpans, nativeLinks] = await Promise.all([
          engine.rasterizePageToDataUrl(meta, state, 1.6, 0.92),
          engine.getPageTextSpans(meta),
          engine.getPageLinks(meta),
        ]);

        // Capa de texto seleccionable transparente en coordenadas exactas
        const textLayerHtml = (nativeSpans.length
          ? nativeSpans
          : state.textBlocks
              .filter((b) => b.pageIndex === meta.pageIndex && !b.deleted)
              .map((b) => ({
                str: b.text,
                x: b.x,
                y: b.y,
                width: b.width,
                height: b.height,
                fontSize: b.fontSize,
                fontFamily: b.fontFamily,
                rotationDeg: b.rotationDeg,
              }))
        )
          .map((sp) => {
            const rot = sp.rotationDeg ? `transform-origin:0 0;transform:rotate(${sp.rotationDeg}deg) translateY(${-sp.fontSize}px);` : '';
            return `<span class="pdf-text-span" style="left:${sp.x}px;top:${sp.y}px;font-size:${sp.fontSize}px;line-height:${sp.height}px;font-family:${escapeHtml(sp.fontFamily || 'sans-serif')};${rot}">${escapeHtml(sp.str)}</span>`;
          })
          .join('');

        // Enlaces nativos del PDF + enlaces insertados por el usuario
        const nativeLinksHtml = nativeLinks
          .map((lnk) => {
            const href = lnk.targetPageIndex !== null ? `#pdf-page-${lnk.targetPageIndex + 1}` : (lnk.url || '#');
            const target = lnk.targetPageIndex !== null ? '' : ' target="_blank" rel="noopener noreferrer"';
            return `<a class="pdf-hotspot" href="${escapeHtml(href)}"${target} style="left:${lnk.x}px;top:${lnk.y}px;width:${lnk.width}px;height:${lnk.height}px;" title="${escapeHtml(lnk.url || `Página ${(lnk.targetPageIndex ?? 0) + 1}`)}"></a>`;
          })
          .join('');

        const userLinksHtml = state.structural.links
          .filter((l) => l.pageIndex === meta.pageIndex && !l.deleted)
          .map(
            (l) =>
              `<a class="pdf-hotspot" href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" style="left:${l.x}px;top:${l.y}px;width:${l.width}px;height:${l.height}px;" title="${escapeHtml(l.url)}"></a>`,
          )
          .join('');

        // Notas adhesivas con tooltip del texto
        const notesHtml = state.annotations
          .filter((a) => a.pageIndex === meta.pageIndex && !a.deleted && a.kind === 'sticky' && a.text)
          .map(
            (a) =>
              `<div class="pdf-note-hotspot" style="left:${a.x}px;top:${a.y}px;width:${Math.max(26, a.width)}px;height:${Math.max(26, a.height)}px;" title="${escapeHtml(`${a.author || 'Nota'}: ${a.text}`)}"></div>`,
          )
          .join('');

        // Multimedia clickeable (si tiene URL externa)
        const mediaHtml = state.structural.media
          .filter((m) => m.pageIndex === meta.pageIndex && !m.deleted && m.url && /^https?:\/\//i.test(m.url))
          .map((m) => {
            const mw = Math.max(120, m.width || (m.kind === 'video' ? 320 : 240));
            const mh = Math.max(m.kind === 'video' ? 80 : 34, m.height || (m.kind === 'video' ? 180 : 44));
            return `<a class="pdf-hotspot" href="${escapeHtml(m.url)}" target="_blank" rel="noopener noreferrer" style="left:${m.x}px;top:${m.y}px;width:${mw}px;height:${mh}px;" title="${escapeHtml(m.title || m.url)}"></a>`;
          })
          .join('');

        pageHtmlParts.push(
          `<section id="pdf-page-${idx + 1}" class="pdf-page" style="width:${visibleW}px;height:${visibleH}px;">
            ${bgDataUrl ? `<img class="pdf-page-bg" src="${bgDataUrl}" alt="Página ${idx + 1}" />` : ''}
            <div class="pdf-text-layer">${textLayerHtml}</div>
            <div class="pdf-overlay-layer">${nativeLinksHtml}${userLinksHtml}${notesHtml}${mediaHtml}</div>
          </section>`,
        );
      }

      return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(state.title || 'Documento PDF')}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 28px 16px;
      background: #e2e8f0;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 24px;
      font-family: 'Noto Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    .pdf-page {
      position: relative;
      background: ${escapeHtml(state.structural.backgroundColor || '#ffffff')};
      box-shadow: 0 8px 28px rgba(15, 23, 42, 0.14);
      overflow: hidden;
      flex-shrink: 0;
    }
    .pdf-page-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
      user-select: none;
      pointer-events: none;
    }
    .pdf-text-layer {
      position: absolute;
      inset: 0;
      z-index: 2;
      overflow: hidden;
    }
    .pdf-text-span {
      position: absolute;
      color: transparent;
      white-space: pre;
      cursor: text;
      user-select: text;
    }
    .pdf-text-span::selection {
      background: rgba(37, 99, 235, 0.28);
    }
    .pdf-overlay-layer {
      position: absolute;
      inset: 0;
      z-index: 3;
      pointer-events: none;
    }
    .pdf-hotspot,
    .pdf-note-hotspot {
      position: absolute;
      pointer-events: auto;
      display: block;
    }
    .pdf-hotspot:hover {
      background: rgba(37, 99, 235, 0.12);
      border-radius: 3px;
    }
    @media print {
      body { background: #ffffff; padding: 0; gap: 0; }
      .pdf-page { box-shadow: none; page-break-after: always; break-after: page; }
    }
  </style>
</head>
<body>
${pageHtmlParts.join('\n')}
</body>
</html>`;
    }

    // Fallback sin engine (tests unitarios)
    const byPage = await this.collectAllPageBlocks(state);
    const sections = state.pages
      .map((p, idx) => {
        const blocks = (byPage.get(p.pageIndex) ?? []).map((b) => this.formatBlockHtml(b)).join('\n');
        const imgs = state.images
          .filter((im) => im.pageIndex === p.pageIndex && !im.deleted && im.dataUrl)
          .map((im) => `<div style="margin:12px 0;"><img src="${escapeHtml(im.dataUrl)}" alt="Imagen" style="max-width:100%;height:auto;" /></div>`)
          .join('\n');
        return `<section style="margin-bottom:24px;padding:24px;border:1px solid #cbd5e1;background:${escapeHtml(state.structural.backgroundColor || '#fff')}"><h3>Página ${idx + 1}</h3>${blocks || (p.ocrText ? `<p>${escapeHtml(p.ocrText)}</p>` : '')}${imgs}</section>`;
      })
      .join('\n');
    return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(state.title)}</title></head><body style="font-family:sans-serif;max-width:860px;margin:24px auto;"><h1>${escapeHtml(state.title)}</h1>${sections}</body></html>`;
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

  private async fetchImageBytes(url: string): Promise<{ bytes: Uint8Array; isPng: boolean } | null> {
    if (!url) return null;
    if (url.startsWith('data:image/')) {
      const bytes = this.dataUrlToBytes(url);
      return bytes ? { bytes, isPng: url.includes('image/png') } : null;
    }
    if (/^https?:\/\//i.test(url)) {
      try {
        const resp = await fetch(url);
        if (!resp.ok) return null;
        const ct = resp.headers.get('content-type') || '';
        const buf = new Uint8Array(await resp.arrayBuffer());
        const isPng = ct.includes('png') || (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50);
        return { bytes: buf, isPng };
      } catch {
        return null;
      }
    }
    return null;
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
    if (isTauriRuntime()) {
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
            out.push(
              this.buildOcrTextBlock(
                pageIndex,
                out.length,
                text,
                line.bbox.x0 / scale,
                line.bbox.y0 / scale,
                line.bbox.x1 / scale,
                line.bbox.y1 / scale,
              ),
            );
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
      blocks.push(
        this.buildOcrTextBlock(pageIndex, blocks.length, text, item.minX, item.minY, item.maxX, item.maxY),
      );
    }
    return blocks;
  }

  private buildOcrTextBlock(
    pageIndex: number,
    index: number,
    text: string,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): PdfTextBlock {
    const x = Math.max(0, Math.round(x0));
    const y = Math.max(0, Math.round(y0));
    const width = Math.max(24, Math.round(x1 - x0));
    const height = Math.max(12, Math.round(y1 - y0));
    const fontSize = Math.max(9, Math.min(36, Math.round(height * 0.8)));
    return {
      id: `ocr-${pageIndex}-${index}-${crypto.randomUUID().slice(0, 5)}`,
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
    };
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
}
