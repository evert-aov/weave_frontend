import * as Y from 'yjs';
import type {
  CellData,
  EmbeddedChart,
  Sheet,
  SheetGrid,
} from '../../editor/pure-sheet-editor/models/excel.model';
import {
  colIndexToLetter,
  getCellId,
  parseCellId,
} from '../../editor/pure-sheet-editor/services/formula-engine.service';
import type { CollabConnectionStatus, CollabPeer } from '../services/collab-presence.service';
import { CollabAwarenessState, CollabSessionConfig, SheetAwarenessSelection } from './collab-types';
import { RafDirtyScheduler } from './raf-scheduler';
import { LOCAL_ORIGIN, YjsWsProvider } from './yjs-ws-provider';

export interface RemoteSheetSelection {
  clientId: number;
  name: string;
  color: string;
  sheetId: string;
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

function makeRowId(): string {
  return `r_${Math.random().toString(36).slice(2, 8)}`;
}

function makeColId(): string {
  return `c_${Math.random().toString(36).slice(2, 8)}`;
}

function cellEqual(a: CellData | undefined, b: CellData | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

function isEmptyCell(cell: CellData | undefined | null): boolean {
  if (!cell) return true;
  if (cell.raw !== '' && cell.raw !== undefined) return false;
  if (cell.hyperlink) return false;
  if (cell.style && Object.keys(cell.style).length > 0) return false;
  return true;
}

export interface SheetYjsAdapterCallbacks {
  onRemoteSheets?: (sheets: Sheet[]) => void;
  onRemoteSelections?: (selections: RemoteSheetSelection[]) => void;
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onPeersChange?: (peers: CollabPeer[]) => void;
  onSynced?: () => void;
}

/**
 * Adaptador Yjs para hojas de cálculo (Sheets).
 * Evita claves tipo "A1": usa un `Y.Map` disperso indexado por `rowId:colId`
 * (ej. "r_8a2:c_1f4") y dos `Y.Array` aparte (`rowOrder` y `colOrder`).
 * Insertar o borrar filas/columnas modifica solo `rowOrder`/`colOrder` sin reescribir celdas.
 */
export class SheetYjsAdapter {
  readonly ydoc: Y.Doc;
  readonly sheetOrder: Y.Array<string>;
  readonly sheetsMap: Y.Map<Y.Map<unknown>>;
  readonly provider: YjsWsProvider | null;
  readonly scheduler: RafDirtyScheduler;

  private pendingSheets: Sheet[] | null = null;
  private pendingSelections: RemoteSheetSelection[] | null = null;
  private readonly callbacks: SheetYjsAdapterCallbacks;
  private selectionThrottle: ReturnType<typeof setTimeout> | null = null;

  constructor(
    config?: CollabSessionConfig,
    callbacks: SheetYjsAdapterCallbacks = {},
    existingDoc?: Y.Doc,
  ) {
    this.ydoc = existingDoc ?? new Y.Doc();
    this.sheetOrder = this.ydoc.getArray<string>('sheetOrder');
    this.sheetsMap = this.ydoc.getMap<Y.Map<unknown>>('sheets');
    this.callbacks = callbacks;

    this.scheduler = new RafDirtyScheduler((regions) => {
      if (regions.has('sheet') && this.pendingSheets) {
        const sheets = this.pendingSheets;
        this.pendingSheets = null;
        this.callbacks.onRemoteSheets?.(sheets);
      }
      if ((regions.has('awareness') || regions.has('sheet')) && this.provider) {
        const selections = this.pendingSelections ?? this.resolveRemoteSelections();
        this.pendingSelections = null;
        this.callbacks.onRemoteSelections?.(selections);
      }
    });

    this.sheetOrder.observe(this.handleRemoteUpdate);
    this.sheetsMap.observeDeep(this.handleRemoteUpdate);

    if (config) {
      this.provider = new YjsWsProvider(this.ydoc, config, {
        onStatusChange: callbacks.onStatusChange,
        onPeersChange: callbacks.onPeersChange,
        onSynced: callbacks.onSynced,
      });
      this.provider.awareness.on('change', this.handleAwarenessChange);
    } else {
      this.provider = null;
    }
  }

  private readonly handleRemoteUpdate = (_event: unknown, tx: Y.Transaction): void => {
    if (tx.origin === LOCAL_ORIGIN) return;
    this.pendingSheets = this.readSheets();
    this.scheduler.markDirty('sheet');
  };

  private readonly handleAwarenessChange = (): void => {
    if (!this.provider) return;
    this.pendingSelections = this.resolveRemoteSelections();
    this.scheduler.markDirty('awareness');
  };

  private getOrCreateSheetYMap(sheet: Pick<Sheet, 'id' | 'name' | 'type'>): Y.Map<unknown> {
    let ySheet = this.sheetsMap.get(sheet.id);
    if (!ySheet) {
      ySheet = new Y.Map<unknown>();
      ySheet.set('id', sheet.id);
      ySheet.set('name', sheet.name);
      ySheet.set('type', sheet.type || 'grid');
      ySheet.set('rowOrder', new Y.Array<string>());
      ySheet.set('colOrder', new Y.Array<string>());
      ySheet.set('cells', new Y.Map<CellData>());
      ySheet.set('rowHeights', new Y.Map<number>());
      ySheet.set('colWidths', new Y.Map<number>());
      ySheet.set('charts', new Y.Map<EmbeddedChart>());
      ySheet.set('meta', new Y.Map<unknown>());
      this.sheetsMap.set(sheet.id, ySheet);
      if (!this.sheetOrder.toArray().includes(sheet.id)) {
        this.sheetOrder.push([sheet.id]);
      }
    }
    return ySheet;
  }

  private ensureAxisSize(axis: Y.Array<string>, minLength: number, idGen: () => string): void {
    const missing = minLength - axis.length;
    if (missing <= 0) return;
    const ids: string[] = [];
    for (let i = 0; i < missing; i++) ids.push(idGen());
    axis.push(ids);
  }

  private buildIndexMap(axis: Y.Array<string>): Map<string, number> {
    const map = new Map<string, number>();
    for (let i = 0; i < axis.length; i++) {
      map.set(axis.get(i), i);
    }
    return map;
  }

  seedFromWorkbook(sheets: readonly Sheet[]): void {
    this.ydoc.transact(() => {
      for (const sheet of sheets) {
        const ySheet = this.getOrCreateSheetYMap(sheet);
        const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
        const colOrder = ySheet.get('colOrder') as Y.Array<string>;
        const cells = ySheet.get('cells') as Y.Map<CellData>;
        const rowHeights = ySheet.get('rowHeights') as Y.Map<number>;
        const colWidths = ySheet.get('colWidths') as Y.Map<number>;
        const charts = ySheet.get('charts') as Y.Map<EmbeddedChart>;
        const meta = ySheet.get('meta') as Y.Map<unknown>;

        let maxRow = 0;
        let maxCol = 0;
        const parsedEntries: Array<{ col: number; row: number; cell: CellData }> = [];
        for (const [key, cell] of Object.entries(sheet.data || {})) {
          if (isEmptyCell(cell)) continue;
          const pos = parseCellId(key);
          if (!pos) continue;
          if (pos.row + 1 > maxRow) maxRow = pos.row + 1;
          if (pos.col + 1 > maxCol) maxCol = pos.col + 1;
          parsedEntries.push({ col: pos.col, row: pos.row, cell });
        }
        for (const r of Object.keys(sheet.rowHeights || {})) {
          maxRow = Math.max(maxRow, Number(r) + 1);
        }
        for (const c of Object.keys(sheet.colWidths || {})) {
          maxCol = Math.max(maxCol, Number(c) + 1);
        }

        this.ensureAxisSize(rowOrder, Math.max(maxRow, 1), makeRowId);
        this.ensureAxisSize(colOrder, Math.max(maxCol, 1), makeColId);

        for (const entry of parsedEntries) {
          const rowId = rowOrder.get(entry.row);
          const colId = colOrder.get(entry.col);
          cells.set(`${rowId}:${colId}`, structuredClone(entry.cell));
        }
        for (const [rIdx, h] of Object.entries(sheet.rowHeights || {})) {
          const rowId = rowOrder.get(Number(rIdx));
          if (rowId) rowHeights.set(rowId, h);
        }
        for (const [cIdx, w] of Object.entries(sheet.colWidths || {})) {
          const colId = colOrder.get(Number(cIdx));
          if (colId) colWidths.set(colId, w);
        }
        for (const chart of sheet.charts || []) {
          charts.set(chart.id, structuredClone(chart));
        }
        this.writeSheetMeta(meta, sheet);
      }
    }, LOCAL_ORIGIN);
  }

  private writeSheetMeta(meta: Y.Map<unknown>, sheet: Sheet): void {
    const keys: Array<keyof Sheet> = [
      'merges',
      'freezePanes',
      'tabColor',
      'conditionalRules',
      'tables',
      'validations',
      'comments',
      'sparklines',
      'hiddenCols',
      'hiddenRows',
      'rowGroups',
      'colGroups',
      'protected',
      'filtersEnabled',
      'pivotTables',
      'artwork',
      'inkStrokes',
      'pageLayout',
      'definedNames',
      'workbookNames',
    ];
    for (const k of keys) {
      const val = sheet[k];
      if (val === undefined) {
        if (meta.has(k)) meta.delete(k);
      } else {
        const prev = meta.get(k);
        if (JSON.stringify(prev) !== JSON.stringify(val)) {
          meta.set(k, structuredClone(val));
        }
      }
    }
  }

  /**
   * Operación O(1): insertar filas modifica únicamente `rowOrder`, sin reescribir celdas.
   */
  insertRows(sheetId: string, index: number, count = 1): string[] {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet || count <= 0) return [];
    const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
    const newIds: string[] = [];
    for (let i = 0; i < count; i++) newIds.push(makeRowId());
    this.ydoc.transact(() => {
      const clamped = Math.max(0, Math.min(index, rowOrder.length));
      rowOrder.insert(clamped, newIds);
    }, LOCAL_ORIGIN);
    return newIds;
  }

  deleteRows(sheetId: string, index: number, count = 1): void {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet || count <= 0) return;
    const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
    const cells = ySheet.get('cells') as Y.Map<CellData>;
    const rowHeights = ySheet.get('rowHeights') as Y.Map<number>;
    this.ydoc.transact(() => {
      const start = Math.max(0, Math.min(index, rowOrder.length));
      const actualCount = Math.min(count, rowOrder.length - start);
      if (actualCount <= 0) return;
      const removed = new Set(rowOrder.slice(start, start + actualCount));
      rowOrder.delete(start, actualCount);
      for (const id of removed) rowHeights.delete(id);
      for (const key of Array.from(cells.keys())) {
        const rowId = key.split(':')[0];
        if (removed.has(rowId)) cells.delete(key);
      }
    }, LOCAL_ORIGIN);
  }

  /**
   * Operación O(1): insertar columnas modifica únicamente `colOrder`, sin reescribir celdas.
   */
  insertCols(sheetId: string, index: number, count = 1): string[] {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet || count <= 0) return [];
    const colOrder = ySheet.get('colOrder') as Y.Array<string>;
    const newIds: string[] = [];
    for (let i = 0; i < count; i++) newIds.push(makeColId());
    this.ydoc.transact(() => {
      const clamped = Math.max(0, Math.min(index, colOrder.length));
      colOrder.insert(clamped, newIds);
    }, LOCAL_ORIGIN);
    return newIds;
  }

  deleteCols(sheetId: string, index: number, count = 1): void {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet || count <= 0) return;
    const colOrder = ySheet.get('colOrder') as Y.Array<string>;
    const cells = ySheet.get('cells') as Y.Map<CellData>;
    const colWidths = ySheet.get('colWidths') as Y.Map<number>;
    this.ydoc.transact(() => {
      const start = Math.max(0, Math.min(index, colOrder.length));
      const actualCount = Math.min(count, colOrder.length - start);
      if (actualCount <= 0) return;
      const removed = new Set(colOrder.slice(start, start + actualCount));
      colOrder.delete(start, actualCount);
      for (const id of removed) colWidths.delete(id);
      for (const key of Array.from(cells.keys())) {
        const colId = key.split(':')[1];
        if (removed.has(colId)) cells.delete(key);
      }
    }, LOCAL_ORIGIN);
  }

  setCell(sheetId: string, colIndex: number, rowIndex: number, cell: CellData | null): void {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet) return;
    const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
    const colOrder = ySheet.get('colOrder') as Y.Array<string>;
    const cells = ySheet.get('cells') as Y.Map<CellData>;
    this.ydoc.transact(() => {
      this.ensureAxisSize(rowOrder, rowIndex + 1, makeRowId);
      this.ensureAxisSize(colOrder, colIndex + 1, makeColId);
      const key = `${rowOrder.get(rowIndex)}:${colOrder.get(colIndex)}`;
      if (isEmptyCell(cell)) {
        cells.delete(key);
      } else {
        cells.set(key, structuredClone(cell!));
      }
    }, LOCAL_ORIGIN);
  }

  /**
   * Sincroniza diferencias del libro local hacia `Y.Doc` respetando las claves estables `rowId:colId`.
   */
  syncWorkbookDiff(sheets: readonly Sheet[]): void {
    this.ydoc.transact(() => {
      const nextOrder = sheets.map((s) => s.id);
      const currentOrder = this.sheetOrder.toArray();
      if (JSON.stringify(currentOrder) !== JSON.stringify(nextOrder)) {
        this.sheetOrder.delete(0, this.sheetOrder.length);
        this.sheetOrder.push(nextOrder);
      }
      const nextIds = new Set(nextOrder);
      for (const id of Array.from(this.sheetsMap.keys())) {
        if (!nextIds.has(id)) this.sheetsMap.delete(id);
      }

      for (const sheet of sheets) {
        const ySheet = this.getOrCreateSheetYMap(sheet);
        if (ySheet.get('name') !== sheet.name) ySheet.set('name', sheet.name);
        if (ySheet.get('type') !== (sheet.type || 'grid')) ySheet.set('type', sheet.type || 'grid');

        const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
        const colOrder = ySheet.get('colOrder') as Y.Array<string>;
        const cells = ySheet.get('cells') as Y.Map<CellData>;
        const rowHeights = ySheet.get('rowHeights') as Y.Map<number>;
        const colWidths = ySheet.get('colWidths') as Y.Map<number>;
        const charts = ySheet.get('charts') as Y.Map<EmbeddedChart>;
        const meta = ySheet.get('meta') as Y.Map<unknown>;

        let maxRow = 0;
        let maxCol = 0;
        const incomingKeys = new Set<string>();
        for (const [a1, cell] of Object.entries(sheet.data || {})) {
          if (isEmptyCell(cell)) continue;
          const pos = parseCellId(a1);
          if (!pos) continue;
          if (pos.row + 1 > maxRow) maxRow = pos.row + 1;
          if (pos.col + 1 > maxCol) maxCol = pos.col + 1;
        }
        this.ensureAxisSize(rowOrder, Math.max(maxRow, 1), makeRowId);
        this.ensureAxisSize(colOrder, Math.max(maxCol, 1), makeColId);

        for (const [a1, cell] of Object.entries(sheet.data || {})) {
          if (isEmptyCell(cell)) continue;
          const pos = parseCellId(a1);
          if (!pos) continue;
          const key = `${rowOrder.get(pos.row)}:${colOrder.get(pos.col)}`;
          incomingKeys.add(key);
          const prev = cells.get(key);
          if (!cellEqual(prev, cell)) {
            cells.set(key, structuredClone(cell));
          }
        }
        for (const existingKey of Array.from(cells.keys())) {
          if (!incomingKeys.has(existingKey)) {
            cells.delete(existingKey);
          }
        }

        const heightKeys = new Set<string>();
        for (const [rIdx, h] of Object.entries(sheet.rowHeights || {})) {
          const r = Number(rIdx);
          this.ensureAxisSize(rowOrder, r + 1, makeRowId);
          const rId = rowOrder.get(r);
          heightKeys.add(rId);
          if (rowHeights.get(rId) !== h) rowHeights.set(rId, h);
        }
        for (const k of Array.from(rowHeights.keys())) {
          if (!heightKeys.has(k)) rowHeights.delete(k);
        }

        const widthKeys = new Set<string>();
        for (const [cIdx, w] of Object.entries(sheet.colWidths || {})) {
          const c = Number(cIdx);
          this.ensureAxisSize(colOrder, c + 1, makeColId);
          const cId = colOrder.get(c);
          widthKeys.add(cId);
          if (colWidths.get(cId) !== w) colWidths.set(cId, w);
        }
        for (const k of Array.from(colWidths.keys())) {
          if (!widthKeys.has(k)) colWidths.delete(k);
        }

        const chartIds = new Set<string>();
        for (const chart of sheet.charts || []) {
          chartIds.add(chart.id);
          const prev = charts.get(chart.id);
          if (JSON.stringify(prev) !== JSON.stringify(chart)) {
            charts.set(chart.id, structuredClone(chart));
          }
        }
        for (const k of Array.from(charts.keys())) {
          if (!chartIds.has(k)) charts.delete(k);
        }

        this.writeSheetMeta(meta, sheet);
      }
    }, LOCAL_ORIGIN);
  }

  readSheets(): Sheet[] {
    const order = this.sheetOrder.toArray();
    const out: Sheet[] = [];
    for (const sheetId of order) {
      const ySheet = this.sheetsMap.get(sheetId);
      if (!ySheet) continue;
      const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
      const colOrder = ySheet.get('colOrder') as Y.Array<string>;
      const cells = ySheet.get('cells') as Y.Map<CellData>;
      const rowHeights = ySheet.get('rowHeights') as Y.Map<number>;
      const colWidths = ySheet.get('colWidths') as Y.Map<number>;
      const charts = ySheet.get('charts') as Y.Map<EmbeddedChart>;
      const meta = ySheet.get('meta') as Y.Map<unknown>;

      const rowIndexById = this.buildIndexMap(rowOrder);
      const colIndexById = this.buildIndexMap(colOrder);

      const grid: SheetGrid = {};
      cells.forEach((cell, key) => {
        const sep = key.indexOf(':');
        if (sep < 0) return;
        const rIdx = rowIndexById.get(key.slice(0, sep));
        const cIdx = colIndexById.get(key.slice(sep + 1));
        if (rIdx === undefined || cIdx === undefined) return;
        grid[getCellId(cIdx, rIdx)] = structuredClone(cell);
      });

      const resolvedHeights: Record<number, number> = {};
      rowHeights.forEach((h, rId) => {
        const rIdx = rowIndexById.get(rId);
        if (rIdx !== undefined) resolvedHeights[rIdx] = h;
      });

      const resolvedWidths: Record<number, number> = {};
      colWidths.forEach((w, cId) => {
        const cIdx = colIndexById.get(cId);
        if (cIdx !== undefined) resolvedWidths[cIdx] = w;
      });

      const sheet: Sheet = {
        id: sheetId,
        name: (ySheet.get('name') as string) || sheetId,
        type: ((ySheet.get('type') as 'grid' | 'chart') || 'grid'),
        data: grid,
      };
      if (Object.keys(resolvedHeights).length > 0) sheet.rowHeights = resolvedHeights;
      if (Object.keys(resolvedWidths).length > 0) sheet.colWidths = resolvedWidths;
      if (charts.size > 0) {
        sheet.charts = Array.from(charts.values()).map((c) => structuredClone(c));
      }
      meta.forEach((val, k) => {
        (sheet as unknown as Record<string, unknown>)[k] = structuredClone(val);
      });
      out.push(sheet);
    }
    return out;
  }

  getRowId(sheetId: string, rowIndex: number): string | null {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet) return null;
    const rowOrder = ySheet.get('rowOrder') as Y.Array<string>;
    if (rowIndex < 0) return null;
    if (rowIndex >= rowOrder.length) {
      this.ydoc.transact(() => this.ensureAxisSize(rowOrder, rowIndex + 1, makeRowId), LOCAL_ORIGIN);
    }
    return rowOrder.get(rowIndex);
  }

  getColId(sheetId: string, colIndex: number): string | null {
    const ySheet = this.sheetsMap.get(sheetId);
    if (!ySheet) return null;
    const colOrder = ySheet.get('colOrder') as Y.Array<string>;
    if (colIndex < 0) return null;
    if (colIndex >= colOrder.length) {
      this.ydoc.transact(() => this.ensureAxisSize(colOrder, colIndex + 1, makeColId), LOCAL_ORIGIN);
    }
    return colOrder.get(colIndex);
  }

  setLocalSelection(
    sheetId: string,
    startCol: number,
    startRow: number,
    endCol = startCol,
    endRow = startRow,
  ): void {
    if (!this.provider) return;
    if (this.selectionThrottle) return;
    const rowId = this.getRowId(sheetId, startRow);
    const colId = this.getColId(sheetId, startCol);
    if (!rowId || !colId) return;
    const endRowId = this.getRowId(sheetId, endRow) ?? rowId;
    const endColId = this.getColId(sheetId, endCol) ?? colId;
    const sel: SheetAwarenessSelection = { sheetId, rowId, colId, endRowId, endColId };
    this.provider.awareness.setLocalStateField('sheetSelection', sel);
    this.selectionThrottle = setTimeout(() => {
      this.selectionThrottle = null;
    }, 30);
  }

  resolveRemoteSelections(): RemoteSheetSelection[] {
    if (!this.provider) return [];
    const results: RemoteSheetSelection[] = [];
    this.provider.awareness.getStates().forEach((raw, clientId) => {
      if (clientId === this.ydoc.clientID) return;
      const state = raw as CollabAwarenessState;
      const sel = state?.sheetSelection;
      if (!sel || !state.user?.name) return;
      const ySheet = this.sheetsMap.get(sel.sheetId);
      if (!ySheet) return;
      const rowMap = this.buildIndexMap(ySheet.get('rowOrder') as Y.Array<string>);
      const colMap = this.buildIndexMap(ySheet.get('colOrder') as Y.Array<string>);
      const sr = rowMap.get(sel.rowId);
      const sc = colMap.get(sel.colId);
      if (sr === undefined || sc === undefined) return;
      const er = sel.endRowId ? (rowMap.get(sel.endRowId) ?? sr) : sr;
      const ec = sel.endColId ? (colMap.get(sel.endColId) ?? sc) : sc;
      results.push({
        clientId,
        name: state.user.name,
        color: state.user.color || '#2563eb',
        sheetId: sel.sheetId,
        startRow: Math.min(sr, er),
        startCol: Math.min(sc, ec),
        endRow: Math.max(sr, er),
        endCol: Math.max(sc, ec),
      });
    });
    return results;
  }

  static cellRefForLog(col: number, row: number): string {
    return `${colIndexToLetter(col)}${row + 1}`;
  }

  destroy(): void {
    if (this.selectionThrottle) {
      clearTimeout(this.selectionThrottle);
      this.selectionThrottle = null;
    }
    this.sheetOrder.unobserve(this.handleRemoteUpdate);
    this.sheetsMap.unobserveDeep(this.handleRemoteUpdate);
    if (this.provider) {
      this.provider.awareness.off('change', this.handleAwarenessChange);
      this.provider.destroy();
    }
    this.scheduler.destroy();
    this.ydoc.destroy();
  }
}
