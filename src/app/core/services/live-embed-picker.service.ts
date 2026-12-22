import { Injectable, inject, signal } from '@angular/core';
import type { Sheet } from '../../editor/pure-sheet-editor/models/excel.model';
import { buildLiveSheetEmbedPatch, extractLiveStyledSheetSlice } from '../../shared/utils/live-sheet-embed';
import { NotesService } from './notes.service';

export interface LiveEmbedPickSession {
  sourceDocId: string;
  sourceDocTitle: string;
  blockId: string;
  targetWorkbookId: string;
  targetWorkbookTitle: string;
  initialSheetName?: string;
  initialRange?: string;
}

@Injectable({ providedIn: 'root' })
export class LiveEmbedPickerService {
  private readonly notesService = inject(NotesService);

  readonly activeSession = signal<LiveEmbedPickSession | null>(null);

  startPicking(session: LiveEmbedPickSession): void {
    this.activeSession.set(session);
    if (this.notesService.currentNote()?._id !== session.targetWorkbookId) {
      this.notesService.loadNoteById(session.targetWorkbookId).subscribe();
    }
  }

  confirmSelection(payload: {
    workbookTitle?: string;
    sheets: Sheet[];
    activeSheetName: string;
    rangeA1: string;
    mode: 'table' | 'chart';
    chartId?: string;
    resolveCellValue?: (sheet: Sheet, cellId: string) => unknown;
  }): void {
    const session = this.activeSession();
    if (!session) return;

    const slice = extractLiveStyledSheetSlice(
      { sheets: payload.sheets },
      payload.activeSheetName,
      payload.rangeA1,
      payload.mode,
      payload.chartId,
      payload.resolveCellValue,
    );

    this.activeSession.set(null);

    this.notesService.updateBlockContent(
      session.blockId,
      buildLiveSheetEmbedPatch({
        sourceNoteId: session.targetWorkbookId,
        sourceTitle: payload.workbookTitle || session.targetWorkbookTitle,
        slice,
        mode: payload.mode,
      }),
      session.sourceDocId,
    );

    this.notesService.loadNoteById(session.sourceDocId).subscribe();
  }

  cancel(): void {
    const session = this.activeSession();
    this.activeSession.set(null);
    if (session?.sourceDocId) {
      this.notesService.loadNoteById(session.sourceDocId).subscribe();
    }
  }
}
