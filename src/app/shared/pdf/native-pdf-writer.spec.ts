import { describe, expect, it } from 'vitest';
import { NativePdfDocument } from './native-pdf-writer';

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

describe('NativePdfDocument', () => {
  it('embeds a real TrueType font with Identity-H, ToUnicode CMap, links, outlines, and JPEG images', async () => {
    // @ts-ignore
    const fs = await import('node:fs');
    const fontPath = fs.existsSync('public/fonts/pdf/liberation-sans-normal.ttf')
      ? 'public/fonts/pdf/liberation-sans-normal.ttf'
      : 'frontend/public/fonts/pdf/liberation-sans-normal.ttf';
    const ttfBytes = new Uint8Array(fs.readFileSync(fontPath));
    const pdf = new NativePdfDocument({ unit: 'pt', format: 'a4', orientation: 'portrait', compress: false });

    pdf.addFileToVFS('liberation-sans-normal.ttf', uint8ToBase64(ttfBytes));
    pdf.addFont('liberation-sans-normal.ttf', 'liberation-sans', 'normal');
    pdf.setFont('liberation-sans', 'normal');
    pdf.setFontSize(12);

    const fontMeta = pdf.getFont('liberation-sans', 'normal').metadata;
    expect(fontMeta).toBeDefined();
    expect(fontMeta!.characterToGlyph('→'.codePointAt(0)!)).toBeGreaterThan(0);
    expect(pdf.getTextWidth('Hola → Weave')).toBeGreaterThan(20);

    pdf.text('Hola → Weave áéíóúñ', 72, 100);
    pdf.setFillColor(37, 99, 235);
    pdf.rect(72, 120, 100, 20, 'F');
    pdf.link(72, 120, 100, 20, { pageNumber: 2 });

    const rootItem = pdf.outline.add(null, 'Capítulo 1', { pageNumber: 1 });
    pdf.outline.add(rootItem, 'Sección 1.1', { pageNumber: 2 });

    pdf.addPage('a4', 'portrait');
    const minimalJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
      0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x03, 0x01, 0x22,
      0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9,
    ]);
    pdf.addImage(`data:image/jpeg;base64,${uint8ToBase64(minimalJpeg)}`, 'JPEG', 40, 40, 100, 80, 'img1');
    pdf.text('Página 2', 72, 150);

    const bytes = pdf.output('uint8array');
    const raw = new TextDecoder('latin1').decode(bytes);

    expect(raw.startsWith('%PDF-1.4')).toBe(true);
    expect(raw).toContain('/Subtype /Type0');
    expect(raw).toContain('/Encoding /Identity-H');
    expect(raw).toContain('/FontFile2');
    expect(raw).toContain('/ToUnicode');
    expect(raw).toContain('/Subtype /Link');
    expect(raw).toContain('/Type /Outlines');
    expect(raw).toContain('/Filter /DCTDecode');
    expect(raw).toContain('%%EOF');
  });
});
