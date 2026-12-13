import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { LiveEmbedBlockComponent } from './live-embed-block.component';
import { LiveEmbedPickerService } from '../../core/services/live-embed-picker.service';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { AiService } from '../../core/services/ai.service';

describe('LiveEmbedBlockComponent & LiveEmbedPickerService', () => {
  const prepaWorkbook = {
    _id: 'sheet-prepa',
    title: 'prepa',
    docType: 'sheet' as const,
    space: 'ECO449-SA',
    docData: {
      sheets: [
        {
          id: 's1',
          name: 'Sheet1',
          type: 'grid' as const,
          data: {
            A1: { raw: 'Concepto', style: { bold: true } },
            B1: { raw: 'Valor', style: { bold: true } },
            A2: { raw: 'Base' },
            B2: { raw: '=10+20', computed: 30, style: { bgColor: '#bbf7d0' } },
          },
        },
        {
          id: 's2',
          name: 'INVE',
          type: 'grid' as const,
          colWidths: { 0: 180, 1: 120 },
          data: {
            A1: { raw: 'Categoría', style: { bold: true, bgColor: '#22c55e' } },
            B1: { raw: 'Inversión', style: { bold: true } },
            A2: { raw: 'Total' },
            B2: { raw: '=SUM(C2:C4)', computed: 332092.18, style: { numberFormat: 'currency', decimals: 2 } },
          },
        },
      ],
    },
  };

  it('redirects to source workbook on initial pick and mounts PureSheetEditorComponent with exact styled slice after confirmation', () => {
    const updateBlockContent = vi.fn();
    const loadNoteById = vi.fn(() => of({} as any));
    const notesMock = {
      currentNote: signal({ _id: 'doc-prueba', title: 'prueba', docType: 'doc' }),
      isReadingMode: signal(false),
      documentZoom: signal(1),
      getAllNotesSummary: () =>
        of([{ _id: 'sheet-prepa', title: 'prepa', docType: 'sheet', space: 'ECO449-SA' }]),
      fetchFreshNoteById: vi.fn(() => of(prepaWorkbook)),
      updateBlockContent,
      updateDocData: vi.fn(),
      loadNoteById,
    };

    TestBed.configureTestingModule({
      imports: [LiveEmbedBlockComponent],
      providers: [
        LiveEmbedPickerService,
        { provide: NotesService, useValue: notesMock },
        { provide: I18nService, useValue: { currentLang: signal<'es' | 'en'>('es'), t: (k: string) => k } },
        { provide: ThemeService, useValue: { isDark: signal(false) } },
        { provide: AiDocumentService, useValue: { register: vi.fn(() => () => {}) } },
        { provide: AiService, useValue: { busy: signal(false) } },
      ],
    });

    const picker = TestBed.inject(LiveEmbedPickerService);
    const fixture = TestBed.createComponent(LiveEmbedBlockComponent);
    const component = fixture.componentInstance;
    component.block = {
      id: 'blk-live-1',
      type: 'live-embed',
      order: 0,
      content: {},
    };
    fixture.detectChanges();

    // Selecting workbook for the first time starts graphical range picking in Excel
    component.onSourceChange('sheet-prepa');
    expect(picker.activeSession()).toMatchObject({
      sourceDocId: 'doc-prueba',
      sourceDocTitle: 'prueba',
      blockId: 'blk-live-1',
      targetWorkbookId: 'sheet-prepa',
      targetWorkbookTitle: 'prepa',
    });
    expect(loadNoteById).toHaveBeenCalledWith('sheet-prepa');

    // Confirming graphical range on INVE extracts styled slice & redirects back to prueba
    picker.confirmSelection({
      workbookTitle: 'prepa',
      sheets: prepaWorkbook.docData.sheets as any,
      activeSheetName: 'INVE',
      rangeA1: 'A1:B2',
      mode: 'table',
    });

    expect(picker.activeSession()).toBeNull();
    expect(updateBlockContent).toHaveBeenCalledWith(
      'blk-live-1',
      expect.objectContaining({
        sourceNoteId: 'sheet-prepa',
        sheetName: 'INVE',
        range: 'A1:B2',
        previewSheets: expect.arrayContaining([
          expect.objectContaining({
            name: 'INVE',
            colWidths: { 0: 180, 1: 120 },
          }),
        ]),
      }),
      'doc-prueba',
    );
    expect(loadNoteById).toHaveBeenLastCalledWith('doc-prueba');

    // Syncing updated block renders inside the real PureSheetEditorComponent canvas engine
    const lastCallPatch = updateBlockContent.mock.calls.at(-1)![1];
    component.block = {
      id: 'blk-live-1',
      type: 'live-embed',
      order: 0,
      content: lastCallPatch,
    };
    fixture.detectChanges();

    const embeddedSheet = fixture.nativeElement.querySelector('app-pure-sheet-editor');
    expect(embeddedSheet).not.toBeNull();
    expect(component.embeddedContent()?.['sheets']?.[0]?.data?.['A1']?.style?.bgColor).toBe('#22c55e');
    expect(component.embeddedContent()?.['sheets']?.[0]?.data?.['B2']?.style?.numberFormat).toBe('currency');

    // Switching to Chart mode renders standalone ExcelChartRendererComponent without spreadsheet grid
    component.block = {
      id: 'blk-live-1',
      type: 'live-embed',
      order: 0,
      content: {
        ...lastCallPatch,
        mode: 'chart',
        previewSheets: [],
        previewChart: {
          id: 'ch-scatter',
          title: 'Punto de Equilibrio',
          chartTitle: 'Punto de Equilibrio Operativo',
          category: 'scatter',
          subType: 'scatter',
          range: { startCol: 0, startRow: 0, endCol: 1, endRow: 1 },
          x: 0,
          y: 0,
          width: 480,
          height: 300,
        },
        previewChartGrid: {
          A1: { raw: 'X' },
          B1: { raw: 'Y' },
          A2: { raw: '100', computed: 100 },
          B2: { raw: '200', computed: 200 },
        },
      },
    };
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-excel-chart-renderer')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-pure-sheet-editor')).toBeNull();
  });
});
