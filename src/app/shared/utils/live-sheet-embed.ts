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

interface NormalizedSheet {
  id: string;
  name: string;
  data: Record<string, any>;
  charts: any[];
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

export function parseRangeA1(range: string): {
  startCol: number;
  startRow: number;
  endCol: number;
  endRow: number;
} {
  const clean = (range || 'A1:D6').trim().toUpperCase();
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
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : Object.values(raw);
  return arr
    .filter((s): s is Record<string, any> => Boolean(s && typeof s === 'object'))
    .map((s, idx) => ({
      id: String(s['id'] || `sheet-${idx + 1}`),
      name: String(s['name'] || `Hoja ${idx + 1}`),
      data: (s['data'] ?? s['cellData'] ?? {}) as Record<string, any>,
      charts: Array.isArray(s['charts']) ? s['charts'] : [],
    }));
}

function readCellDisplay(grid: Record<string, any>, col: number, row: number): string {
  const key = `${colToLetters(col)}${row + 1}`;
  const cell = grid[key];
  if (!cell || typeof cell !== 'object') return '';
  const val = cell.value ?? cell.v ?? cell.m ?? cell.raw;
  return val == null ? '' : String(val);
}

export function extractLiveRangeFromSheet(
  docData: any,
  sheetName: string,
  rangeA1: string,
): { headers: string[]; rows: string[][]; sheetNames: string[] } {
  const sheets = normalizeSheetsFromDocData(docData);
  const sheetNames = sheets.map((s) => s.name);
  if (sheets.length === 0) return { headers: [], rows: [], sheetNames: [] };

  const target =
    sheets.find((s) => s.name.toLowerCase() === (sheetName || '').toLowerCase()) ?? sheets[0];
  const bounds = parseRangeA1(rangeA1);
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
    sheets.find((s) => s.name.toLowerCase() === (sheetName || '').toLowerCase()) ?? sheets[0];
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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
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
