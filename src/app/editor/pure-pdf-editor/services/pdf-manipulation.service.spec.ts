import { PdfManipulationService } from './pdf-manipulation.service';
import { createDefaultPdfState } from '../models/pdf-document.model';

describe('PdfManipulationService (CU-29)', () => {
  const service = new PdfManipulationService();

  it('creates, merges, splits and extracts PDF pages cleanly', async () => {
    const pdfA = await service.createBlankPdfBytes('Documento A');
    const pdfB = await service.createBlankPdfBytes('Documento B');
    expect(pdfA.byteLength).toBeGreaterThan(200);

    const merged = await service.mergePdfFiles([pdfA, pdfB]);
    expect(merged.byteLength).toBeGreaterThan(pdfA.byteLength);

    const [part1, part2] = await service.splitPdfAtPage(merged, 1);
    expect(part1.byteLength).toBeGreaterThan(200);
    expect(part2.byteLength).toBeGreaterThan(200);

    const extracted = await service.extractPages(merged, [1]);
    expect(extracted.byteLength).toBeGreaterThan(200);
  });

  it('detects form fields, audits accessibility, encrypts AES-256 and exports DOCX/HTML', async () => {
    const state = createDefaultPdfState('Contrato Prueba', 'contrato.pdf');
    state.pages = [
      {
        id: 'p1',
        pageIndex: 0,
        sourcePageIndex: 0,
        widthPt: 612,
        heightPt: 792,
        rotationDeg: 0,
        cropMarginsPt: { top: 0, right: 0, bottom: 0, left: 0 },
      },
    ];
    state.textBlocks = [
      {
        id: 'tb1',
        pageIndex: 0,
        x: 60,
        y: 100,
        width: 140,
        height: 20,
        text: 'Nombre:',
        originalText: 'Nombre:',
        fontFamily: 'Helvetica',
        fontSize: 12,
        color: '#111827',
        edited: false,
      },
      {
        id: 'tb2',
        pageIndex: 0,
        x: 60,
        y: 140,
        width: 140,
        height: 20,
        text: '[ ] Acepto términos',
        originalText: '[ ] Acepto términos',
        fontFamily: 'Helvetica',
        fontSize: 12,
        color: '#111827',
        edited: false,
      },
    ];

    const detected = service.autoDetectFormFields(state.textBlocks);
    expect(detected.length).toBe(2);
    expect(detected[0].kind).toBe('text');
    expect(detected[1].kind).toBe('checkbox');

    const audit = service.runAccessibilityAudit(state);
    expect(audit.some((i) => i.rule === 'Título del documento' && i.severity === 'pass')).toBe(true);

    const enc = await service.encryptBytesAes256(new Uint8Array([1, 2, 3, 4]), 'ClaveSegura256');
    expect(new TextDecoder().decode(enc.subarray(0, 10))).toBe('WEAVEPDF25');

    const docx = await service.exportToDocxBytes(state);
    expect(docx.byteLength).toBeGreaterThan(200);

    const html = await service.exportToHtmlString(state);
    expect(html).toContain('Contrato Prueba');
  });
});
