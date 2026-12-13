import { Injectable, inject, signal } from '@angular/core';
import type { Sheet } from '../../editor/pure-sheet-editor/models/excel.model';
import { extractLiveStyledSheetSlice } from '../../shared/utils/live-sheet-embed';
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
      {
        sourceNoteId: session.targetWorkbookId,
        sourceTitle: payload.workbookTitle || session.targetWorkbookTitle,
        sheetName: slice.sheetName,
        range: slice.rangeA1,
        mode: payload.mode,
        chartId: slice.chartId,
        previewSheets: slice.sheets,
        previewActiveSheetId: slice.activeSheetId,
        previewChart: slice.selectedChart,
        previewChartGrid: slice.chartGrid,
        headers: slice.headers,
        rows: slice.rows,
        chartData: slice.chartData,
        heightPx: slice.recommendedHeightPx,
        lastSyncedAt: new Date().toISOString(),
      },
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
