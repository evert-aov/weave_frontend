import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, expect, it, vi } from 'vitest';
import { DocumentExportBridgeService } from './document-export-bridge.service';
import { ExportService } from './export.service';
import { Note } from '../../core/models/note.model';

describe('DocumentExportBridgeService + ExportService', () => {
  function setup() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    return {
      bridge: TestBed.inject(DocumentExportBridgeService),
      exportService: TestBed.inject(ExportService),
    };
  }

  it('exposes native Word export formats when a Word document is registered and delegates execution', async () => {
    const { bridge, exportService } = setup();
    const exportWord = vi.fn().mockResolvedValue(undefined);
    const exportPdf = vi.fn().mockResolvedValue(undefined);
    const wordNote: Note = {
      _id: 'word-1',
      userId: 'u1',
      title: 'Tesis',
      space: 'Research',
      docType: 'doc',
      tags: [],
      blocks: [],
    };

    const dispose = bridge.register({
      owner: () => 'word-1',
      strategies: () => [
        {
          format: 'docx',
          label: 'Word (.docx)',
          description: 'DOCX',
          extension: '.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          icon: 'file-text',
          export: exportWord,
        },
        {
          format: 'pdf',
          label: 'PDF Word',
          description: 'Word PDF',
          extension: '.pdf',
          mimeType: 'application/pdf',
          icon: 'file',
          export: exportPdf,
        },
      ],
    });

    const strategies = exportService.getAvailableStrategies('doc', 'word-1');
    expect(strategies.map((s) => s.format)).toEqual(['docx', 'pdf', 'json']);

    await exportService.exportNote(wordNote, 'docx');
    expect(exportWord).toHaveBeenCalledOnce();

    await exportService.exportNote(wordNote, 'pdf');
    expect(exportPdf).toHaveBeenCalledOnce();

    dispose();
    expect(exportService.getAvailableStrategies('block', 'word-1').map((s) => s.format)).toEqual([
      'pdf',
      'markdown',
      'html',
      'json',
    ]);
  });

  it('adds PDF and JSON fallbacks alongside native Excel formats (xlsx/csv)', async () => {
    const { bridge, exportService } = setup();
    const exportXlsx = vi.fn().mockResolvedValue(undefined);
    const sheetNote: Note = {
      _id: 'sheet-1',
      userId: 'u1',
      title: 'Budget',
      space: 'Work',
      docType: 'sheet',
      tags: [],
      blocks: [],
    };

    bridge.register({
      owner: () => 'sheet-1',
      strategies: () => [
        {
          format: 'xlsx',
          label: 'Excel (.xlsx)',
          description: 'XLSX',
          extension: '.xlsx',
          mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          icon: 'sheet',
          export: exportXlsx,
        },
        {
          format: 'csv',
          label: 'CSV',
          description: 'CSV',
          extension: '.csv',
          mimeType: 'text/csv',
          icon: 'file-text',
          export: vi.fn(),
        },
      ],
    });

    const strategies = exportService.getAvailableStrategies('sheet', 'sheet-1');
    expect(strategies.map((s) => s.format)).toEqual(['xlsx', 'csv', 'pdf', 'json']);

    await exportService.exportNote(sheetNote, 'xlsx');
    expect(exportXlsx).toHaveBeenCalledOnce();
  });
});
