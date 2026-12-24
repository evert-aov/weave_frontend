import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { I18nService } from '../../../../core/services/i18n.service';
import type { Note } from '../../../../core/models/note.model';
import { escapeHtml } from '../../../../core/utils/text-escape';
import { PureSheetEditorComponent } from '../../../pure-sheet-editor/pure-sheet-editor.component';
import {
  createDefaultPageLayoutConfig,
  type Sheet,
  type SheetGrid,
} from '../../../pure-sheet-editor/models/excel.model';
import {
  bindWorkbookFormulaContext,
  colIndexToLetter,
  evaluateCellValueCached,
  parseCellId,
  type FormulaCalculationCache,
} from '../../../pure-sheet-editor/services/formula-engine.service';
import {
  formatSheetCellDisplay,
  renderEmbeddedChartToDataUrl,
  renderSheetToCanvasDataUrl,
} from '../../../pure-sheet-editor/services/sheet-canvas-export';

export type WordSheetInsertMode = 'table' | 'chart' | 'both';

export interface WordSheetSavedState {
  sheets: Sheet[];
  activeSheetId: string;
  mode: WordSheetInsertMode;
}

export interface WordSheetInsertPayload {
  id: string;
  mode: WordSheetInsertMode;
  html: string;
  state: WordSheetSavedState;
  editing: boolean;
  saveInPlace?: boolean;
  tableHtml?: string;
  chartDataUrl?: string;
  chartTitle?: string;
}

function createStarterMetricsGrid(): SheetGrid {
  return {
    A1: { raw: 'Indicador (KPI)', style: { bold: true, bgColor: '#eff6ff', textColor: '#1e3a8a' } },
    B1: { raw: 'Q1', style: { bold: true, align: 'right', bgColor: '#eff6ff', textColor: '#1e3a8a' } },
    C1: { raw: 'Q2', style: { bold: true, align: 'right', bgColor: '#eff6ff', textColor: '#1e3a8a' } },
    D1: { raw: 'Total', style: { bold: true, align: 'right', bgColor: '#eff6ff', textColor: '#1e3a8a' } },
    A2: { raw: 'Adopción de Clientes' },
    B2: { raw: '64', style: { align: 'right' } },
    C2: { raw: '88', style: { align: 'right' } },
    D2: { raw: '=B2+C2', style: { bold: true, align: 'right' } },
    A3: { raw: 'Eficiencia Operativa' },
    B3: { raw: '72', style: { align: 'right' } },
    C3: { raw: '94', style: { align: 'right' } },
    D3: { raw: '=B3+C3', style: { bold: true, align: 'right' } },
    A4: { raw: 'Promedio', style: { bold: true } },
    B4: { raw: '=PROMEDIO(B2:B3)', style: { bold: true, align: 'right' } },
    C4: { raw: '=PROMEDIO(C2:C3)', style: { bold: true, align: 'right' } },
    D4: { raw: '=PROMEDIO(D2:D3)', style: { bold: true, align: 'right' } },
  };
}

function createInitialSheetNote(initial?: WordSheetSavedState | null): Note {
  if (initial?.sheets?.length) {
    return {
      _id: 'word-sheet-modal-temp',
      userId: '',
      space: 'Word',
      title: 'Métricas',
      docType: 'sheet',
      blocks: [],
      tags: [],
      docData: {
        sheets: JSON.parse(JSON.stringify(initial.sheets)),
        activeSheetId: initial.activeSheetId || initial.sheets[0].id,
      },
    };
  }
  const starterSheet: Sheet = {
    id: 'metrics-sheet-1',
    name: 'Métricas',
    type: 'grid',
    data: createStarterMetricsGrid(),
    colWidths: { 0: 190, 1: 100, 2: 100, 3: 110 },
    rowHeights: {},
    merges: [],
    charts: [],
    pageLayout: createDefaultPageLayoutConfig(),
  };
  return {
    _id: 'word-sheet-modal-temp',
    userId: '',
    space: 'Word',
    title: 'Métricas',
    docType: 'sheet',
    blocks: [],
    tags: [],
    docData: {
      sheets: [starterSheet],
      activeSheetId: starterSheet.id,
    },
  };
}

export function buildWeaveSheetTableHtml(
  sheet: Sheet,
  allSheets: Sheet[],
  embedId: string,
): string {
  const grid = sheet.data || {};
  const keys = Object.keys(grid);
  if (!keys.length) return '';

  let maxRow = -1;
  let maxCol = -1;
  for (const id of keys) {
    const cell = grid[id];
    if (!cell || (cell.raw === '' && !cell.style?.bgColor)) continue;
    const pos = parseCellId(id);
    if (!pos) continue;
    if (pos.row > maxRow) maxRow = pos.row;
    if (pos.col > maxCol) maxCol = pos.col;
  }
  for (const m of sheet.merges || []) {
    if (m.endRow > maxRow) maxRow = m.endRow;
    if (m.endCol > maxCol) maxCol = m.endCol;
  }
  if (maxRow < 0 || maxCol < 0) return '';

  bindWorkbookFormulaContext(allSheets);
  const cache: FormulaCalculationCache = new WeakMap();

  const mergeRoots = new Map<string, { rowSpan: number; colSpan: number }>();
  const covered = new Set<string>();
  for (const m of sheet.merges || []) {
    const rowSpan = m.endRow - m.startRow + 1;
    const colSpan = m.endCol - m.startCol + 1;
    mergeRoots.set(`${m.startRow},${m.startCol}`, { rowSpan, colSpan });
    for (let r = m.startRow; r <= m.endRow; r++) {
      for (let c = m.startCol; c <= m.endCol; c++) {
        if (r !== m.startRow || c !== m.startCol) covered.add(`${r},${c}`);
      }
    }
  }

  const rowsHtml: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    const cellsHtml: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      if (covered.has(`${r},${c}`)) continue;
      const cellId = `${colIndexToLetter(c)}${r + 1}`;
      const cell = grid[cellId];
      const st = cell?.style;
      const evaluated = cell ? evaluateCellValueCached(cellId, grid, cache) : '';
      const display = cell ? formatSheetCellDisplay(evaluated, st) : '';
      const merge = mergeRoots.get(`${r},${c}`);
      const spanAttrs = `${merge && merge.rowSpan > 1 ? ` rowspan="${merge.rowSpan}"` : ''}${merge && merge.colSpan > 1 ? ` colspan="${merge.colSpan}"` : ''}`;
      const styles: string[] = [
        'border:1px solid #cbd5e1',
        'padding:6px 10px',
        `text-align:${st?.align || 'left'}`,
      ];
      if (st?.bold) styles.push('font-weight:700');
      if (st?.italic) styles.push('font-style:italic');
      if (st?.bgColor) styles.push(`background-color:${st.bgColor}`);
      if (st?.textColor) styles.push(`color:${st.textColor}`);
      const tag = r === 0 ? 'th' : 'td';
      cellsHtml.push(`<${tag}${spanAttrs} style="${styles.join(';')}">${escapeHtml(display)}</${tag}>`);
    }
    rowsHtml.push(`<tr>${cellsHtml.join('')}</tr>`);
  }

  return `<table data-weave-sheet-id="${escapeHtml(embedId)}" data-weave-sheet-mode="table" style="border-collapse:collapse;width:100%;margin:12px 0;"><tbody>${rowsHtml.join('')}</tbody></table>`;
}

@Component({
  selector: 'app-word-sheet-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, PureSheetEditorComponent],
  templateUrl: './word-sheet-modal.component.html',
  styleUrl: './word-sheet-modal.component.css',
})
export class WordSheetModalComponent implements OnChanges, OnDestroy {
  @Input() isOpen = false;
  @Input() darkMode = false;
  @Input() editingId: string | null = null;
  @Input() initialState: WordSheetSavedState | null = null;

  @Output() insert = new EventEmitter<WordSheetInsertPayload>();
  @Output() close = new EventEmitter<void>();

  @ViewChild(PureSheetEditorComponent) sheetEditor?: PureSheetEditorComponent;
  @ViewChild('sheetHost') set sheetHostRef(el: ElementRef<HTMLElement> | undefined) {
    this.hostObserver?.disconnect();
    this.hostObserver = undefined;
    if (!el?.nativeElement) return;
    const node = el.nativeElement;
    const sync = () => {
      const h = Math.floor(node.getBoundingClientRect().height);
      if (h > 100 && h !== this.hostHeight()) {
        this.hostHeight.set(h);
      }
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') {
      this.hostObserver = new ResizeObserver(() => sync());
      this.hostObserver.observe(node);
    }
  }

  private readonly i18n = inject(I18nService, { optional: true });
  private hostObserver?: ResizeObserver;

  readonly notice = signal<string | null>(null);
  readonly workingNote = signal<Note>(createInitialSheetNote());
  readonly workingContent = signal<Record<string, any>>({});
  readonly modalKey = signal<number>(0);
  readonly isFullscreen = signal<boolean>(false);
  readonly hostHeight = signal<number>(620);

  get isEs(): boolean {
    return (this.i18n?.currentLang() ?? 'es') === 'es';
  }

  t(key: string, fallback: string): string {
    return this.i18n?.tf ? this.i18n.tf(key, fallback) : fallback;
  }

  toggleFullscreen(): void {
    this.isFullscreen.update((v) => !v);
    queueMicrotask(() => this.sheetEditor?.refreshViewport?.());
  }

  ngOnDestroy(): void {
    this.hostObserver?.disconnect();
  }

  ngOnChanges(): void {
    if (this.isOpen) {
      this.notice.set(null);
      const note = createInitialSheetNote(this.initialState);
      this.workingNote.set(note);
      this.workingContent.set({
        sheets: JSON.parse(JSON.stringify(note.docData?.['sheets'] || [])),
        activeSheetId: note.docData?.['activeSheetId'],
      });
      this.modalKey.update((k) => k + 1);
    } else {
      this.isFullscreen.set(false);
    }
  }

  onBackdropMouseDown(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.onClose();
    }
  }

  onClose(): void {
    this.notice.set(null);
    this.close.emit();
  }

  onSaveInPlace(): void {
    const editor = this.sheetEditor;
    if (!editor || !this.editingId) return;
    editor.commitCellEdit?.();
    const sheet = editor.activeSheet;
    if (!sheet) return;

    const id = this.editingId;
    const snapshotSheets: Sheet[] = JSON.parse(JSON.stringify(editor.sheets));
    const state: WordSheetSavedState = {
      sheets: snapshotSheets,
      activeSheetId: sheet.id,
      mode: this.initialState?.mode || 'both',
    };

    const tableHtml = buildWeaveSheetTableHtml(sheet, editor.sheets, id) || undefined;
    const chart =
      editor.selectedChart ||
      sheet.charts?.[0] ||
      editor.sheets.find((s) => s.charts && s.charts.length > 0)?.charts?.[0];
    const sourceSheetForChart =
      editor.sheets.find((s) => s.charts?.some((c) => c.id === chart?.id)) || sheet;
    const rendered = chart
      ? renderEmbeddedChartToDataUrl(chart, sourceSheetForChart, editor.sheets, 3)
      : renderSheetToCanvasDataUrl(sheet, editor.sheets, { gridlines: true, headings: false, scale: 3 });

    this.notice.set(null);
    this.insert.emit({
      id,
      mode: state.mode,
      html: tableHtml || '',
      state,
      editing: true,
      saveInPlace: true,
      tableHtml,
      chartDataUrl: rendered?.dataUrl,
      chartTitle: rendered?.sheetName,
    });
  }

  onInsert(mode: WordSheetInsertMode): void {
    const editor = this.sheetEditor;
    if (!editor) return;
    editor.commitCellEdit?.();
    const sheet = editor.activeSheet;
    if (!sheet) return;

    const id = this.editingId || `wsheet-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const snapshotSheets: Sheet[] = JSON.parse(JSON.stringify(editor.sheets));
    const state: WordSheetSavedState = {
      sheets: snapshotSheets,
      activeSheetId: sheet.id,
      mode,
    };

    const parts: string[] = [];

    if (mode === 'table' || mode === 'both') {
      const tableHtml = buildWeaveSheetTableHtml(sheet, editor.sheets, id);
      if (!tableHtml && mode === 'table') {
        this.notice.set(
          this.isEs ? 'Agrega datos en la hoja antes de insertar.' : 'Add data to the sheet before inserting.',
        );
        return;
      }
      if (tableHtml) parts.push(tableHtml);
    }

    if (mode === 'chart' || mode === 'both') {
      const chart = editor.selectedChart || sheet.charts?.[0];
      const rendered = chart
        ? renderEmbeddedChartToDataUrl(chart, sheet, editor.sheets, 3)
        : mode === 'both'
          ? renderSheetToCanvasDataUrl(sheet, editor.sheets, { gridlines: true, headings: false, scale: 3 })
          : null;

      if (!rendered) {
        if (mode === 'chart') {
          this.notice.set(
            this.isEs
              ? 'Primero crea un gráfico desde la pestaña Insertar de la hoja.'
              : 'Create a chart first from the sheet Insert tab.',
          );
          return;
        }
      } else {
        const maxW = 620;
        const scale = Math.min(1, maxW / Math.max(1, rendered.width));
        const width = Math.max(120, Math.round(rendered.width * scale));
        const height = Math.max(80, Math.round(rendered.height * scale));
        const safeTitle = escapeHtml(rendered.sheetName || 'Gráfico');
        parts.push(
          `<p style="text-align:center;"><img data-weave-sheet-id="${escapeHtml(id)}" data-weave-sheet-mode="${mode}" src="${rendered.dataUrl}" alt="${safeTitle}" style="width:${width}px;height:${height}px;max-width:100%;" /></p>`,
        );
      }
    }

    if (!parts.length) return;
    this.notice.set(null);
    this.insert.emit({
      id,
      mode,
      html: `${parts.join('')}<p><br/></p>`,
      state,
      editing: Boolean(this.editingId),
    });
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (!this.isOpen) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) return;
    event.preventDefault();
    this.onClose();
  }
}
