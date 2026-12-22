import type {
  CellData,
  ConditionalRule,
  EmbeddedChart,
  MergeRegion,
  Sheet,
  SheetGrid,
} from '../../editor/pure-sheet-editor/models/excel.model';
import { escapeHtml } from '../../core/utils/text-escape';

export interface LiveEmbedChartSeries {
  name: string;
  color: string;
  values: number[];
}

export interface LiveEmbedChartData {
  title: string;
  labels: string[];
  series: LiveEmbedChartSeries[];
  charts: Array<{ id: string; title: string }>;
}

export interface LiveStyledSheetSliceResult {
  sheets: Sheet[];
  activeSheetId: string;
  sheetName: string;
  sheetNames: string[];
  rangeA1: string;
  chartId: string;
  selectedChart: EmbeddedChart | null;
  chartGrid: SheetGrid;
  headers: string[];
  rows: string[][];
  chartData: LiveEmbedChartData;
  recommendedHeightPx: number;
}

interface NormalizedSheet {
  id: string;
  name: string;
  type: 'grid' | 'chart';
  data: Record<string, any>;
  merges: MergeRegion[];
  colWidths: Record<number, number>;
  rowHeights: Record<number, number>;
  conditionalRules: ConditionalRule[];
  charts: EmbeddedChart[];
}

const DEFAULT_PALETTE = ['#2563eb', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'];

export function colToLetters(col: number): string {
  let n = col + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function lettersToCol(letters: string): number {
  let col = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    col = col * 26 + (upper.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function parseSheetQualifiedRange(
  rawRange: string,
  fallbackSheetName = '',
): { sheetName: string; rangeA1: string } {
  const trimmed = (rawRange || '').trim();
  const bangIdx = trimmed.indexOf('!');
  if (bangIdx <= 0) {
    return { sheetName: fallbackSheetName, rangeA1: trimmed || 'A1:D6' };
  }
  let sheetPart = trimmed.slice(0, bangIdx).trim();
  const rangePart = trimmed.slice(bangIdx + 1).trim();
  if (sheetPart.startsWith("'") && sheetPart.endsWith("'") && sheetPart.length >= 2) {
    sheetPart = sheetPart.slice(1, -1).replace(/''/g, "'");
  }
  return {
    sheetName: sheetPart || fallbackSheetName,
    rangeA1: rangePart || 'A1:D6',
  };
}

export function parseRangeA1(range: string): {
  startCol: number;
  startRow: number;
  endCol: number;
  endRow: number;
} {
  const { rangeA1 } = parseSheetQualifiedRange(range);
  const clean = (rangeA1 || 'A1:D6').trim().toUpperCase().replace(/\$/g, '');
  const match = /^([A-Z]{1,3})(\d{1,5})(?::([A-Z]{1,3})(\d{1,5}))?$/.exec(clean);
  if (!match) {
    return { startCol: 0, startRow: 0, endCol: 3, endRow: 5 };
  }
  const c1 = lettersToCol(match[1]);
  const r1 = Math.max(0, Number(match[2]) - 1);
  const c2 = match[3] ? lettersToCol(match[3]) : c1;
  const r2 = match[4] ? Math.max(0, Number(match[4]) - 1) : r1;
  const startCol = Math.min(c1, c2);
  const endCol = Math.min(startCol + 25, Math.max(c1, c2));
  const startRow = Math.min(r1, r2);
  const endRow = Math.min(startRow + 99, Math.max(r1, r2));
  return { startCol, startRow, endCol, endRow };
}

export function normalizeSheetsFromDocData(docData: any): NormalizedSheet[] {
  const raw = docData?.sheets;
  if (!raw) {
    if (docData?.data && typeof docData.data === 'object') {
      return [
        {
          id: 'sheet1',
          name: 'Sheet1',
          type: 'grid',
          data: docData.data as Record<string, any>,
          merges: [],
          colWidths: {},
          rowHeights: {},
          conditionalRules: [],
          charts: [],
        },
      ];
    }
    return [];
  }
  const arr = Array.isArray(raw) ? raw : Object.values(raw);
  return arr
    .filter((s): s is Record<string, any> => Boolean(s && typeof s === 'object'))
    .map((s, idx) => ({
      id: String(s['id'] || `sheet-${idx + 1}`),
      name: String(s['name'] || `Hoja ${idx + 1}`),
      type: s['type'] === 'chart' ? 'chart' : 'grid',
      data: (s['data'] ?? s['cellData'] ?? {}) as Record<string, any>,
      merges: Array.isArray(s['merges']) ? s['merges'] : [],
      colWidths: s['colWidths'] && typeof s['colWidths'] === 'object' ? s['colWidths'] : {},
      rowHeights: s['rowHeights'] && typeof s['rowHeights'] === 'object' ? s['rowHeights'] : {},
      conditionalRules: Array.isArray(s['conditionalRules']) ? s['conditionalRules'] : [],
      charts: Array.isArray(s['charts']) ? s['charts'] : [],
    }));
}

function readCellDisplay(grid: Record<string, any>, col: number, row: number): string {
  const key = `${colToLetters(col)}${row + 1}`;
  const cell = grid[key];
  if (!cell || typeof cell !== 'object') return '';
  const val = cell.computed ?? cell.value ?? cell.v ?? cell.m ?? cell.raw;
  return val == null ? '' : String(val);
}

function cloneCellForSlice(
  cell: Record<string, any>,
  evaluatedOverride?: unknown,
): CellData {
  const rawStr = cell['raw'] == null ? '' : String(cell['raw']);
  const isFormula = rawStr.startsWith('=');
  const resolvedVal =
    evaluatedOverride !== undefined
      ? evaluatedOverride
      : (cell['computed'] ?? cell['value'] ?? cell['v'] ?? cell['m']);

  const cloned: CellData = {
    raw:
      isFormula && resolvedVal !== undefined && resolvedVal !== null
        ? String(resolvedVal)
        : rawStr || (resolvedVal != null ? String(resolvedVal) : ''),
  };

  if (resolvedVal !== undefined && resolvedVal !== null && (typeof resolvedVal === 'number' || typeof resolvedVal === 'string')) {
    cloned.computed = resolvedVal;
  }
  if (cell['hyperlink']) {
    cloned.hyperlink = String(cell['hyperlink']);
  }
  if (cell['xlsxType'] === 'text' || cell['xlsxType'] === 'date') {
    cloned.xlsxType = cell['xlsxType'];
  }
  if (cell['style'] && typeof cell['style'] === 'object') {
    cloned.style = JSON.parse(JSON.stringify(cell['style']));
  }
  return cloned;
}

export function extractLiveRangeFromSheet(
  docData: any,
  sheetName: string,
  rangeA1: string,
): { headers: string[]; rows: string[][]; sheetNames: string[] } {
  const sheets = normalizeSheetsFromDocData(docData);
  const sheetNames = sheets.map((s) => s.name);
  if (sheets.length === 0) return { headers: [], rows: [], sheetNames: [] };

  const qualified = parseSheetQualifiedRange(rangeA1, sheetName);
  const wantedSheet = (qualified.sheetName || '').trim().toLowerCase();
  const target =
    sheets.find((s) => s.name.trim().toLowerCase() === wantedSheet) ?? sheets[0];
  const bounds = parseRangeA1(qualified.rangeA1);
  const matrix: string[][] = [];
  for (let r = bounds.startRow; r <= bounds.endRow; r++) {
    const rowVals: string[] = [];
    for (let c = bounds.startCol; c <= bounds.endCol; c++) {
      rowVals.push(readCellDisplay(target.data, c, r));
    }
    matrix.push(rowVals);
  }

  if (matrix.length === 0) return { headers: [], rows: [], sheetNames };
  const headers = matrix[0];
  const rows = matrix.slice(1);
  return { headers, rows, sheetNames };
}

export function extractLiveChartFromSheet(
  docData: any,
  sheetName: string,
  chartId?: string,
): LiveEmbedChartData {
  const sheets = normalizeSheetsFromDocData(docData);
  const target =
    sheets.find((s) => s.name.trim().toLowerCase() === (sheetName || '').trim().toLowerCase()) ??
    sheets[0];
  if (!target) return { title: '', labels: [], series: [], charts: [] };

  const chartsMeta = target.charts.map((ch: any, idx: number) => ({
    id: String(ch?.id || `chart-${idx}`),
    title: String(ch?.chartTitle || ch?.title || `Gráfico ${idx + 1}`),
  }));
  const chart =
    target.charts.find((ch: any) => String(ch?.id) === chartId) ?? target.charts[0];
  if (!chart || !chart.range) {
    return { title: '', labels: [], series: [], charts: chartsMeta };
  }

  const r = chart.range;
  const startCol = Number(r.startCol ?? 0);
  const startRow = Number(r.startRow ?? 0);
  const endCol = Number(r.endCol ?? startCol + 1);
  const endRow = Number(r.endRow ?? startRow + 4);
  const hasHeaders = chart.dataConfig?.hasHeaders !== false;
  const xCol = Number(chart.dataConfig?.xColumn ?? startCol);
  const seriesCols: number[] = Array.isArray(chart.dataConfig?.seriesColumns)
    ? chart.dataConfig.seriesColumns
    : Array.from({ length: Math.max(1, endCol - startCol) }, (_, i) => startCol + 1 + i).filter(
        (c) => c <= endCol,
      );

  const dataStartRow = hasHeaders ? startRow + 1 : startRow;
  const labels: string[] = [];
  for (let row = dataStartRow; row <= endRow; row++) {
    labels.push(readCellDisplay(target.data, xCol, row) || `${row + 1}`);
  }

  const series: LiveEmbedChartSeries[] = seriesCols.map((col, idx) => {
    const name = hasHeaders
      ? readCellDisplay(target.data, col, startRow) || `Serie ${idx + 1}`
      : `Serie ${idx + 1}`;
    const values: number[] = [];
    for (let row = dataStartRow; row <= endRow; row++) {
      const raw = readCellDisplay(target.data, col, row).replace(/,/g, '');
      const num = Number(raw);
      values.push(Number.isFinite(num) ? num : 0);
    }
    const customColor = chart.seriesColors?.[`column:${col}`];
    return {
      name,
      color: typeof customColor === 'string' && customColor ? customColor : DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length],
      values,
    };
  });

  return {
    title: String(chart.chartTitle || chart.title || 'Gráfico'),
    labels,
    series,
    charts: chartsMeta,
  };
}

/**
 * Extrae una porción fiel del libro Excel (celdas con estilos, formatos numéricos,
 * fórmulas ya evaluadas, combinaciones, anchos, alturas y gráficos) lista para renderizarse
 * con el motor nativo de hojas de cálculo (`PureSheetEditorComponent`).
 */
export function extractLiveStyledSheetSlice(
  docData: any,
  sheetName: string,
  rangeA1: string,
  mode: 'table' | 'chart' = 'table',
  chartId?: string,
  resolveCellValue?: (sheet: Sheet, cellId: string) => unknown,
): LiveStyledSheetSliceResult {
  const normalizedSheets = normalizeSheetsFromDocData(docData);
  const sheetNames = normalizedSheets.map((s) => s.name);
  const qualified = parseSheetQualifiedRange(rangeA1, sheetName);
  const wanted = (qualified.sheetName || '').trim().toLowerCase();
  const target =
    normalizedSheets.find((s) => s.name.trim().toLowerCase() === wanted) ?? normalizedSheets[0];
  const cleanRange = qualified.rangeA1;

  if (!target) {
    const emptySheet: Sheet = { id: 'live-empty', name: 'Sheet1', type: 'grid', data: {} };
    return {
      sheets: [emptySheet],
      activeSheetId: emptySheet.id,
      sheetName: '',
      sheetNames: [],
      rangeA1: cleanRange,
      chartId: '',
      selectedChart: null,
      chartGrid: {},
      headers: [],
      rows: [],
      chartData: { title: '', labels: [], series: [], charts: [] },
      recommendedHeightPx: 260,
    };
  }

  const rawSheetList = Array.isArray(docData?.sheets) ? (docData.sheets as Sheet[]) : [];
  const rawTargetSheet =
    rawSheetList.find((s) => s.id === target.id || s.name === target.name) ??
    ({ id: target.id, name: target.name, type: target.type, data: target.data } as Sheet);

  const bounds = parseRangeA1(cleanRange);
  const tableSummary = extractLiveRangeFromSheet(docData, target.name, cleanRange);
  const chartSummary = extractLiveChartFromSheet(docData, target.name, chartId);

  if (mode === 'chart') {
    const chosenChart =
      target.charts.find((c) => c.id === chartId) ?? target.charts[0] ?? null;
    const dataSourceNorm = chosenChart?.sourceSheetId
      ? (normalizedSheets.find((s) => s.id === chosenChart.sourceSheetId) ?? target)
      : target;
    const dataSourceRaw =
      rawSheetList.find((s) => s.id === dataSourceNorm.id || s.name === dataSourceNorm.name) ??
      rawTargetSheet;

    const evaluatedGrid: SheetGrid = {};
    if (chosenChart?.range) {
      const cr = chosenChart.range;
      const minC = Math.max(0, Math.min(cr.startCol, cr.endCol));
      const maxC = Math.max(cr.startCol, cr.endCol);
      const minR = Math.max(0, Math.min(cr.startRow, cr.endRow));
      const maxR = Math.max(cr.startRow, cr.endRow);
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          const cellId = `${colToLetters(c)}${r + 1}`;
          const cell = dataSourceNorm.data[cellId];
          if (!cell || typeof cell !== 'object') continue;
          const evaluated = resolveCellValue ? resolveCellValue(dataSourceRaw, cellId) : undefined;
          evaluatedGrid[cellId] = cloneCellForSlice(cell, evaluated);
        }
      }
    }

    const clonedChart: EmbeddedChart | null = chosenChart
      ? JSON.parse(JSON.stringify(chosenChart))
      : null;

    const chartH = chosenChart?.height ? Number(chosenChart.height) + 24 : 340;
    return {
      sheets: [],
      activeSheetId: target.id,
      sheetName: target.name,
      sheetNames,
      rangeA1: cleanRange,
      chartId: clonedChart?.id || '',
      selectedChart: clonedChart,
      chartGrid: evaluatedGrid,
      headers: tableSummary.headers,
      rows: tableSummary.rows,
      chartData: chartSummary,
      recommendedHeightPx: Math.max(240, Math.min(620, Math.round(chartH))),
    };
  }

  const slicedData: SheetGrid = {};
  for (let r = bounds.startRow; r <= bounds.endRow; r++) {
    for (let c = bounds.startCol; c <= bounds.endCol; c++) {
      const origKey = `${colToLetters(c)}${r + 1}`;
      const cell = target.data[origKey];
      if (!cell || typeof cell !== 'object') continue;
      const evaluated = resolveCellValue ? resolveCellValue(rawTargetSheet, origKey) : undefined;
      const destKey = `${colToLetters(c - bounds.startCol)}${r - bounds.startRow + 1}`;
      slicedData[destKey] = cloneCellForSlice(cell, evaluated);
    }
  }

  const slicedMerges: MergeRegion[] = [];
  for (const m of target.merges) {
    if (
      m.endCol < bounds.startCol ||
      m.startCol > bounds.endCol ||
      m.endRow < bounds.startRow ||
      m.startRow > bounds.endRow
    ) {
      continue;
    }
    const sCol = Math.max(m.startCol, bounds.startCol) - bounds.startCol;
    const eCol = Math.min(m.endCol, bounds.endCol) - bounds.startCol;
    const sRow = Math.max(m.startRow, bounds.startRow) - bounds.startRow;
    const eRow = Math.min(m.endRow, bounds.endRow) - bounds.startRow;
    if (eCol > sCol || eRow > sRow) {
      slicedMerges.push({ startCol: sCol, endCol: eCol, startRow: sRow, endRow: eRow });
    }
  }

  const slicedColWidths: Record<number, number> = {};
  for (let c = bounds.startCol; c <= bounds.endCol; c++) {
    const w = target.colWidths[c];
    if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
      slicedColWidths[c - bounds.startCol] = w;
    }
  }

  const slicedRowHeights: Record<number, number> = {};
  let totalRowsHeight = 0;
  for (let r = bounds.startRow; r <= bounds.endRow; r++) {
    const h = target.rowHeights[r];
    if (typeof h === 'number' && Number.isFinite(h) && h > 0) {
      slicedRowHeights[r - bounds.startRow] = h;
      totalRowsHeight += h;
    } else {
      totalRowsHeight += 24;
    }
  }

  const slicedRules: ConditionalRule[] = [];
  for (const rule of target.conditionalRules) {
    const rr = rule.range;
    if (
      !rr ||
      rr.endCol < bounds.startCol ||
      rr.startCol > bounds.endCol ||
      rr.endRow < bounds.startRow ||
      rr.startRow > bounds.endRow
    ) {
      continue;
    }
    slicedRules.push({
      ...JSON.parse(JSON.stringify(rule)),
      range: {
        startCol: Math.max(rr.startCol, bounds.startCol) - bounds.startCol,
        endCol: Math.min(rr.endCol, bounds.endCol) - bounds.startCol,
        startRow: Math.max(rr.startRow, bounds.startRow) - bounds.startRow,
        endRow: Math.min(rr.endRow, bounds.endRow) - bounds.startRow,
      },
    });
  }

  const slicedSheet: Sheet = {
    id: `live-${target.id}`,
    name: target.name,
    type: 'grid',
    data: slicedData,
    ...(slicedMerges.length ? { merges: slicedMerges } : {}),
    ...(Object.keys(slicedColWidths).length ? { colWidths: slicedColWidths } : {}),
    ...(Object.keys(slicedRowHeights).length ? { rowHeights: slicedRowHeights } : {}),
    ...(slicedRules.length ? { conditionalRules: slicedRules } : {}),
  };

  return {
    sheets: [slicedSheet],
    activeSheetId: slicedSheet.id,
    sheetName: target.name,
    sheetNames,
    rangeA1: cleanRange,
    chartId: chartSummary.charts[0]?.id || '',
    selectedChart: null,
    chartGrid: {},
    headers: tableSummary.headers,
    rows: tableSummary.rows,
    chartData: chartSummary,
    recommendedHeightPx: Math.max(190, Math.min(560, Math.round(totalRowsHeight + 46))),
  };
}

export function buildLiveSheetEmbedPatch(params: {
  sourceNoteId: string;
  sourceTitle: string;
  slice: LiveStyledSheetSliceResult;
  mode?: 'table' | 'chart';
  heightPx?: number;
}): Record<string, unknown> {
  return {
    sourceNoteId: params.sourceNoteId,
    sourceTitle: params.sourceTitle,
    sheetName: params.slice.sheetName,
    range: params.slice.rangeA1,
    ...(params.mode !== undefined ? { mode: params.mode } : {}),
    chartId: params.slice.chartId,
    previewSheets: params.slice.sheets,
    previewActiveSheetId: params.slice.activeSheetId,
    previewChart: params.slice.selectedChart,
    previewChartGrid: params.slice.chartGrid,
    headers: params.slice.headers,
    rows: params.slice.rows,
    chartData: params.slice.chartData,
    heightPx: params.heightPx ?? params.slice.recommendedHeightPx,
    lastSyncedAt: new Date().toISOString(),
  };
}

export function buildLiveEmbedTableHtml(
  sourceNoteId: string,
  sheetName: string,
  range: string,
  headers: string[],
  rows: string[][],
): string {
  const attr = `sheet:${escapeHtml(sourceNoteId)}:${escapeHtml(sheetName)}:${escapeHtml(range)}`;
  const thead = headers.length
    ? `<thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead>`
    : '';
  const tbody = `<tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`)
    .join('')}</tbody>`;
  return `<table data-weave-live-source="${attr}">${thead}${tbody}</table>`;
}
