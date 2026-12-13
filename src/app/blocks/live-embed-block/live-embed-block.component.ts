import { Component, Input, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Block } from '../../core/models/block.model';
import { Note, NoteSummary } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { LiveEmbedPickerService } from '../../core/services/live-embed-picker.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { BlockVerticalResizeComponent } from '../../shared/components/block-vertical-resize/block-vertical-resize.component';
import { PureSheetEditorComponent } from '../../editor/pure-sheet-editor/pure-sheet-editor.component';
import { ExcelChartRendererComponent } from '../../editor/pure-sheet-editor/components/excel-chart-renderer/excel-chart-renderer.component';
import type { EmbeddedChart, Sheet, SheetGrid } from '../../editor/pure-sheet-editor/models/excel.model';
import {
  bindWorkbookFormulaContext,
  evaluateCellValueCached,
  FormulaCalculationCache,
} from '../../editor/pure-sheet-editor/services/formula-engine.service';
import {
  LiveEmbedChartData,
  colToLetters,
  extractLiveStyledSheetSlice,
  normalizeSheetsFromDocData,
  parseSheetQualifiedRange,
} from '../../shared/utils/live-sheet-embed';

@Component({
  selector: 'app-live-embed-block',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IconComponent,
    PureSheetEditorComponent,
    ExcelChartRendererComponent,
    BlockVerticalResizeComponent,
  ],
  templateUrl: './live-embed-block.component.html',
  styleUrl: './live-embed-block.component.css',
})
export class LiveEmbedBlockComponent implements OnInit {
  private readonly blockState = signal<Block | null>(null);

  @Input({ required: true })
  set block(value: Block) {
    this.blockState.set(value);
  }
  get block(): Block {
    return this.blockState()!;
  }

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  private readonly liveEmbedPicker = inject(LiveEmbedPickerService, { optional: true });

  readonly availableSheets = signal<NoteSummary[]>([]);
  readonly sheetNames = signal<string[]>([]);
  readonly isSyncing = signal<boolean>(false);
  readonly syncError = signal<string>('');
  readonly heightPx = signal<number>(300);

  private ownerNoteId?: string;
  private ownerNoteTitle = '';

  readonly sourceNoteId = computed<string>(() =>
    String(this.blockState()?.content?.['sourceNoteId'] || ''),
  );
  readonly sourceTitle = computed<string>(() =>
    String(this.blockState()?.content?.['sourceTitle'] || ''),
  );
  readonly sheetName = computed<string>(() =>
    String(this.blockState()?.content?.['sheetName'] || ''),
  );
  readonly range = computed<string>(() =>
    String(this.blockState()?.content?.['range'] || 'A1:D6'),
  );
  readonly mode = computed<'table' | 'chart'>(() =>
    this.blockState()?.content?.['mode'] === 'chart' ? 'chart' : 'table',
  );
  readonly chartId = computed<string>(() =>
    String(this.blockState()?.content?.['chartId'] || ''),
  );
  readonly headers = computed<string[]>(() => {
    const raw = this.blockState()?.content?.['headers'];
    return Array.isArray(raw) ? raw : [];
  });
  readonly rows = computed<string[][]>(() => {
    const raw = this.blockState()?.content?.['rows'];
    return Array.isArray(raw) ? raw : [];
  });
  readonly chartData = computed<LiveEmbedChartData | null>(() =>
    this.blockState()?.content?.['chartData'] ?? null,
  );
  readonly previewSheets = computed<Sheet[]>(() => {
    const raw = this.blockState()?.content?.['previewSheets'];
    return Array.isArray(raw) ? (raw as Sheet[]) : [];
  });
  readonly previewChart = computed<EmbeddedChart | null>(() => {
    const direct = this.blockState()?.content?.['previewChart'] as EmbeddedChart | null | undefined;
    if (direct && typeof direct === 'object') return direct;
    const legacyCharts = this.previewSheets()[0]?.charts;
    if (!Array.isArray(legacyCharts) || legacyCharts.length === 0) return null;
    return legacyCharts.find((c) => c.id === this.chartId()) ?? legacyCharts[0] ?? null;
  });
  readonly previewChartGrid = computed<SheetGrid>(() => {
    const direct = this.blockState()?.content?.['previewChartGrid'] as SheetGrid | undefined;
    if (direct && typeof direct === 'object' && Object.keys(direct).length > 0) return direct;
    return this.previewSheets()[0]?.data || {};
  });
  readonly chartRevision = computed<number>(() => {
    const synced = this.lastSyncedAt() || '';
    const ch = this.previewChart()?.id || '';
    return synced.length + ch.length + Object.keys(this.previewChartGrid()).length;
  });
  readonly lastSyncedAt = computed<string | null>(() =>
    this.blockState()?.content?.['lastSyncedAt'] ?? null,
  );
  readonly hasSyncedContent = computed<boolean>(
    () =>
      Boolean(this.previewChart()) ||
      this.previewSheets().length > 0 ||
      this.headers().length > 0 ||
      this.rows().length > 0 ||
      Boolean(this.chartData()?.series?.length),
  );

  readonly syntheticNote = computed<Note>(() => {
    const now = new Date().toISOString();
    return {
      _id: this.blockState()?.id || 'live-embed-sheet',
      userId: '',
      title: this.sourceTitle(),
      space: 'work',
      blocks: [],
      tags: [],
      isFavorite: false,
      docType: 'sheet',
      createdAt: now,
      updatedAt: now,
    };
  });

  readonly embeddedContent = computed<Record<string, any> | null>(() => {
    const sheets = this.previewSheets();
    if (sheets.length > 0) {
      const activeSheetId = String(
        this.blockState()?.content?.['previewActiveSheetId'] || sheets[0].id,
      );
      return { sheets, activeSheetId };
    }
    const hdrs = this.headers();
    const rws = this.rows();
    if (hdrs.length === 0 && rws.length === 0) return null;
    const grid: SheetGrid = {};
    hdrs.forEach((h, c) => {
      grid[`${colToLetters(c)}1`] = { raw: h, style: { bold: true } };
    });
    rws.forEach((row, rIdx) => {
      row.forEach((val, c) => {
        grid[`${colToLetters(c)}${rIdx + 2}`] = { raw: val };
      });
    });
    const fallbackSheet: Sheet = {
      id: 'live-legacy',
      name: this.sheetName() || 'Sheet1',
      type: 'grid',
      data: grid,
    };
    return { sheets: [fallbackSheet], activeSheetId: fallbackSheet.id };
  });

  readonly activeHeightPx = computed<number>(() => {
    const saved = this.blockState()?.content?.['heightPx'];
    if (typeof saved === 'number' && Number.isFinite(saved)) {
      return Math.max(160, Math.min(1000, Math.round(saved)));
    }
    return this.heightPx();
  });

  ngOnInit(): void {
    const current = this.notesService.currentNote();
    this.ownerNoteId = current?._id;
    this.ownerNoteTitle = current?.title || '';
    const savedH = this.blockState()?.content?.['heightPx'];
    if (typeof savedH === 'number' && Number.isFinite(savedH)) {
      this.heightPx.set(Math.max(160, Math.min(1000, Math.round(savedH))));
    }
    this.notesService.getAllNotesSummary().subscribe({
      next: (all) => {
        this.availableSheets.set(all.filter((n) => n.docType === 'sheet'));
      },
    });
    const initialSource = this.sourceNoteId();
    if (initialSource) {
      this.loadSheetNames(initialSource);
    }
  }

  onSourceChange(noteId: string): void {
    const found = this.availableSheets().find((s) => s._id === noteId);
    const wasEmpty = !this.hasSyncedContent();
    this.sheetNames.set([]);
    this.applyContentPatch({
      sourceNoteId: noteId,
      sourceTitle: found?.title || '',
      sheetName: '',
      chartId: '',
    });
    if (!noteId) return;
    if (wasEmpty && this.canUseGraphicalPicker()) {
      this.pickInExcel(noteId, found?.title || '');
      return;
    }
    this.syncFromSource(noteId);
  }

  onConfigChange(patch: Record<string, unknown>): void {
    const nextPatch: Record<string, unknown> = { ...patch };

    if (typeof nextPatch['range'] === 'string') {
      const parsed = parseSheetQualifiedRange(nextPatch['range'], this.sheetName());
      nextPatch['range'] = parsed.rangeA1;
      if (parsed.sheetName) {
        const matched = this.sheetNames().find(
          (name) => name.trim().toLowerCase() === parsed.sheetName.trim().toLowerCase(),
        );
        nextPatch['sheetName'] = matched ?? parsed.sheetName;
      }
    }

    if (typeof nextPatch['sheetName'] === 'string' && this.range().includes('!')) {
      nextPatch['range'] = parseSheetQualifiedRange(this.range()).rangeA1;
    }

    this.applyContentPatch(nextPatch);
    if (this.sourceNoteId()) {
      this.syncFromSource();
    }
  }

  pickInExcel(explicitSourceId?: string, explicitTitle?: string): void {
    const targetId = explicitSourceId ?? this.sourceNoteId();
    const sourceDocId = this.ownerNoteId || this.notesService.currentNote()?._id;
    if (!targetId || !sourceDocId || !this.liveEmbedPicker) return;
    const foundTitle =
      explicitTitle ||
      this.sourceTitle() ||
      this.availableSheets().find((s) => s._id === targetId)?.title ||
      '';
    this.liveEmbedPicker.startPicking({
      sourceDocId,
      sourceDocTitle: this.ownerNoteTitle || this.notesService.currentNote()?.title || '',
      blockId: this.block.id,
      targetWorkbookId: targetId,
      targetWorkbookTitle: foundTitle,
      initialSheetName: this.sheetName() || undefined,
      initialRange: this.range() || undefined,
    });
  }

  syncFromSource(explicitSourceId?: string): void {
    const targetId = explicitSourceId ?? this.sourceNoteId();
    if (!targetId) return;
    this.isSyncing.set(true);
    this.syncError.set('');

    this.notesService.fetchFreshNoteById(targetId).subscribe({
      next: (sheetNote) => {
        const rawSheets = normalizeSheetsFromDocData(sheetNote.docData).map(
          (s): Sheet => ({
            id: s.id,
            name: s.name,
            type: s.type,
            data: s.data,
            merges: s.merges,
            colWidths: s.colWidths,
            rowHeights: s.rowHeights,
            conditionalRules: s.conditionalRules,
            charts: s.charts,
          }),
        );
        const names = rawSheets.map((s) => s.name);
        this.sheetNames.set(names);

        const qualified = parseSheetQualifiedRange(this.range(), this.sheetName());
        const matchedSheet = names.find(
          (n) => n.trim().toLowerCase() === (qualified.sheetName || '').trim().toLowerCase(),
        );
        const chosenSheet = matchedSheet ?? names[0] ?? '';

        bindWorkbookFormulaContext(rawSheets);
        const calcCache: FormulaCalculationCache = new WeakMap();
        const slice = extractLiveStyledSheetSlice(
          sheetNote.docData,
          chosenSheet,
          qualified.rangeA1,
          this.mode(),
          this.chartId(),
          (sheet, cellId) => evaluateCellValueCached(cellId, sheet.data, calcCache),
        );

        const savedHeight = this.blockState()?.content?.['heightPx'];
        const nextHeight =
          typeof savedHeight === 'number' && Number.isFinite(savedHeight)
            ? savedHeight
            : slice.recommendedHeightPx;

        this.heightPx.set(nextHeight);
        this.applyContentPatch({
          sourceNoteId: targetId,
          sourceTitle: sheetNote.title || this.sourceTitle(),
          sheetName: slice.sheetName,
          range: slice.rangeA1,
          chartId: slice.chartId,
          previewSheets: slice.sheets,
          previewActiveSheetId: slice.activeSheetId,
          previewChart: slice.selectedChart,
          previewChartGrid: slice.chartGrid,
          headers: slice.headers,
          rows: slice.rows,
          chartData: slice.chartData,
          heightPx: nextHeight,
          lastSyncedAt: new Date().toISOString(),
        });
        this.isSyncing.set(false);
      },
      error: () => {
        this.syncError.set(
          this.i18n.currentLang() === 'es'
            ? 'No se pudo leer el libro Excel de origen.'
            : 'Could not read source Excel workbook.',
        );
        this.isSyncing.set(false);
      },
    });
  }

  onHeightCommit(nextHeight: number): void {
    this.heightPx.set(nextHeight);
    this.applyContentPatch({ heightPx: nextHeight });
  }

  openSourceWorkbook(): void {
    const id = this.sourceNoteId();
    if (id) this.notesService.loadNoteById(id).subscribe();
  }

  private canUseGraphicalPicker(): boolean {
    return Boolean(this.liveEmbedPicker && (this.ownerNoteId || this.notesService.currentNote()?._id));
  }

  private loadSheetNames(noteId: string): void {
    this.notesService.fetchFreshNoteById(noteId).subscribe({
      next: (sheetNote) => {
        const names = normalizeSheetsFromDocData(sheetNote.docData).map((s) => s.name);
        if (names.length > 0) {
          this.sheetNames.set(names);
        }
      },
      error: () => undefined,
    });
  }

  private applyContentPatch(patch: Record<string, unknown>): void {
    const current = this.blockState();
    if (!current) return;
    this.blockState.set({
      ...current,
      content: { ...(current.content || {}), ...patch },
    });
    this.notesService.updateBlockContent(current.id, patch, this.ownerNoteId);
  }
}
