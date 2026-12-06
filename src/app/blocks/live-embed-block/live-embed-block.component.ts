import { Component, Input, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Block } from '../../core/models/block.model';
import { NoteSummary } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import {
  LiveEmbedChartData,
  extractLiveChartFromSheet,
  extractLiveRangeFromSheet,
  normalizeSheetsFromDocData,
} from '../../shared/utils/live-sheet-embed';

@Component({
  selector: 'app-live-embed-block',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './live-embed-block.component.html',
  styleUrl: './live-embed-block.component.css',
})
export class LiveEmbedBlockComponent implements OnInit {
  @Input({ required: true }) block!: Block;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  readonly availableSheets = signal<NoteSummary[]>([]);
  readonly sheetNames = signal<string[]>([]);
  readonly isSyncing = signal<boolean>(false);
  readonly syncError = signal<string>('');

  readonly sourceNoteId = computed<string>(() => String(this.block?.content?.['sourceNoteId'] || ''));
  readonly sourceTitle = computed<string>(() => String(this.block?.content?.['sourceTitle'] || ''));
  readonly sheetName = computed<string>(() => String(this.block?.content?.['sheetName'] || ''));
  readonly range = computed<string>(() => String(this.block?.content?.['range'] || 'A1:D6'));
  readonly mode = computed<'table' | 'chart'>(() =>
    this.block?.content?.['mode'] === 'chart' ? 'chart' : 'table',
  );
  readonly chartId = computed<string>(() => String(this.block?.content?.['chartId'] || ''));
  readonly headers = computed<string[]>(() =>
    Array.isArray(this.block?.content?.['headers']) ? this.block.content['headers'] : [],
  );
  readonly rows = computed<string[][]>(() =>
    Array.isArray(this.block?.content?.['rows']) ? this.block.content['rows'] : [],
  );
  readonly chartData = computed<LiveEmbedChartData | null>(() =>
    this.block?.content?.['chartData'] ?? null,
  );
  readonly lastSyncedAt = computed<string | null>(() =>
    this.block?.content?.['lastSyncedAt'] ?? null,
  );

  readonly chartMaxVal = computed<number>(() => {
    const cd = this.chartData();
    if (!cd) return 1;
    let max = 1;
    for (const s of cd.series) {
      for (const v of s.values) {
        if (Math.abs(v) > max) max = Math.abs(v);
      }
    }
    return max;
  });

  ngOnInit(): void {
    this.notesService.getAllNotesSummary().subscribe({
      next: (all) => {
        this.availableSheets.set(all.filter((n) => n.docType === 'sheet'));
      },
    });
  }

  onSourceChange(noteId: string): void {
    const found = this.availableSheets().find((s) => s._id === noteId);
    this.notesService.updateBlockContent(this.block.id, {
      sourceNoteId: noteId,
      sourceTitle: found?.title || '',
    });
    if (noteId) this.syncFromSource();
  }

  onConfigChange(patch: Record<string, unknown>): void {
    this.notesService.updateBlockContent(this.block.id, patch);
    if (this.sourceNoteId()) {
      this.syncFromSource();
    }
  }

  syncFromSource(): void {
    const targetId = this.sourceNoteId();
    if (!targetId) return;
    this.isSyncing.set(true);
    this.syncError.set('');

    this.notesService.fetchFreshNoteById(targetId).subscribe({
      next: (sheetNote) => {
        const sheets = normalizeSheetsFromDocData(sheetNote.docData);
        const names = sheets.map((s) => s.name);
        this.sheetNames.set(names);
        const chosenSheet = names.includes(this.sheetName()) ? this.sheetName() : names[0] || '';
        const extractedTable = extractLiveRangeFromSheet(sheetNote.docData, chosenSheet, this.range());
        const extractedChart = extractLiveChartFromSheet(sheetNote.docData, chosenSheet, this.chartId());

        this.notesService.updateBlockContent(this.block.id, {
          sourceTitle: sheetNote.title || this.sourceTitle(),
          sheetName: chosenSheet,
          headers: extractedTable.headers,
          rows: extractedTable.rows,
          chartData: extractedChart,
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

  openSourceWorkbook(): void {
    const id = this.sourceNoteId();
    if (id) this.notesService.loadNoteById(id).subscribe();
  }

  barHeight(value: number): number {
    const max = this.chartMaxVal();
    return Math.max(2, Math.round((Math.abs(value) / max) * 140));
  }

  groupStep(count: number): number {
    return 460 / (count > 0 ? count : 1);
  }
}
