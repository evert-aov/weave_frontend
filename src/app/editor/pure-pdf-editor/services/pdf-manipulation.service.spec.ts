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

  it('adds blank pages, duplicates pages and exports DOCX/HTML cleanly', async () => {
    const pdfA = await service.createBlankPdfBytes('Contrato Prueba');
    const withBlank = await service.addBlankPageAfter(pdfA, 0, 612, 792);
    expect(withBlank.byteLength).toBeGreaterThan(200);

    const duplicated = await service.duplicatePageAt(withBlank, 0);
    expect(duplicated.byteLength).toBeGreaterThan(200);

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
        text: 'Contenido de prueba',
        originalText: 'Contenido de prueba',
        fontFamily: 'Helvetica',
        fontSize: 12,
        color: '#111827',
        edited: false,
      },
    ];

    const docx = await service.exportToDocxBytes(state);
    expect(docx.byteLength).toBeGreaterThan(200);

    const html = await service.exportToHtmlString(state);
    expect(html).toContain('Contrato Prueba');
  });
});
