import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { PdfExportStrategy } from './pdf-export.strategy';
import { DialogService } from '../../core/services/dialog.service';
import { NotesService } from '../../core/services/notes.service';
import { Note } from '../../core/models/note.model';

describe('PdfExportStrategy notebook auto-adjustment', () => {
  it('temporarily switches full-width block documents to notebook mode during PDF export and restores full-width afterward', async () => {
    const documentWidthMode = signal<'notebook' | 'full'>('full');
    const note: Note = {
      _id: 'n-hybrid',
      userId: 'u1',
      title: 'Hybrid Doc',
      space: 'Research',
      docType: 'block',
      tags: [],
      blocks: [
        {
          id: 'b1',
          type: 'text',
          order: 0,
          content: {
            format: 'word-canvas',
            html: '',
            docData: { v: 3, pages: [{ id: 'p1', html: '<p>Contenido Word</p>' }] },
          },
        },
      ],
    };

    TestBed.configureTestingModule({
      providers: [
        PdfExportStrategy,
        { provide: DialogService, useValue: { notice: vi.fn() } },
        { provide: NotesService, useValue: { documentWidthMode, currentNote: signal(note) } },
      ],
    });

    const strategy = TestBed.inject(PdfExportStrategy);
    let modeDuringGeneration: 'notebook' | 'full' | undefined;
    let renderedHtml = '';

    vi.spyOn(strategy as any, 'generateDirectPdfDownload').mockImplementation(async (exportedNote: unknown) => {
      modeDuringGeneration = documentWidthMode();
      renderedHtml = (strategy as any).buildNoteHtmlContent(exportedNote as Note, {});
    });

    await strategy.export(note);

    expect(modeDuringGeneration).toBe('notebook');
    expect(documentWidthMode()).toBe('full');
    expect(renderedHtml).toContain('Contenido Word');
  });

  it('restores full-width mode even if PDF generation fails', async () => {
    const documentWidthMode = signal<'notebook' | 'full'>('full');
    const note: Note = {
      _id: 'n-fail',
      userId: 'u1',
      title: 'Fail Doc',
      space: 'Research',
      docType: 'block',
      tags: [],
      blocks: [],
    };

    TestBed.configureTestingModule({
      providers: [
        PdfExportStrategy,
        { provide: DialogService, useValue: { notice: vi.fn() } },
        { provide: NotesService, useValue: { documentWidthMode, currentNote: signal(note) } },
      ],
    });

    const strategy = TestBed.inject(PdfExportStrategy);
    vi.spyOn(strategy as any, 'generateDirectPdfDownload').mockRejectedValue(new Error('Export boom'));

    await expect(strategy.export(note)).rejects.toThrow('Export boom');
    expect(documentWidthMode()).toBe('full');
  });
});
