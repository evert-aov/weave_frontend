import { describe, expect, it } from 'vitest';
import {
  buildLiveEmbedTableHtml,
  extractLiveChartFromSheet,
  extractLiveRangeFromSheet,
  extractLiveStyledSheetSlice,
  parseSheetQualifiedRange,
} from './live-sheet-embed';

describe('live-sheet-embed', () => {
  const docData = {
    sheets: [
      {
        id: 's1',
        name: 'Resumen',
        data: {
          A1: { raw: 'Mes' },
          B1: { raw: 'Ventas' },
          A2: { raw: 'Ene' },
          B2: { raw: '=100+20', computed: 120 },
          A3: { raw: 'Feb' },
          B3: { raw: '250' },
        },
        charts: [
          {
            id: 'ch1',
            chartTitle: 'Ventas Mensuales',
            range: { startCol: 0, startRow: 0, endCol: 1, endRow: 2 },
            dataConfig: { xColumn: 0, seriesColumns: [1], hasHeaders: true },
          },
        ],
      },
      {
        id: 's2',
        name: 'INVE Total',
        colWidths: { 1: 240, 2: 140 },
        rowHeights: { 1: 30, 2: 26 },
        merges: [{ startCol: 1, startRow: 1, endCol: 2, endRow: 1 }],
        data: {
          B2: {
            raw: 'CUADRO DE INVERSIÓN',
            style: { bold: true, bgColor: '#d1fae5', align: 'center' },
          },
          B3: { raw: 'Inversión Fija', style: { bold: true } },
          C3: {
            raw: '=SUM(C5:C9)',
            computed: 148100.4,
            style: { numberFormat: 'currency', decimals: 2, align: 'right' },
          },
        },
        charts: [],
      },
    ],
  };

  it('extracts headers, computed cell values and charts from sheet docData', () => {
    const table = extractLiveRangeFromSheet(docData, 'Resumen', 'A1:B3');
    expect(table.headers).toEqual(['Mes', 'Ventas']);
    expect(table.rows).toEqual([
      ['Ene', '120'],
      ['Feb', '250'],
    ]);

    const chart = extractLiveChartFromSheet(docData, 'Resumen', 'ch1');
    expect(chart.title).toBe('Ventas Mensuales');
    expect(chart.labels).toEqual(['Ene', 'Feb']);
    expect(chart.series[0].values).toEqual([120, 250]);
  });

  it('extracts styled sheet slice preserving styles, merges, column widths, row heights and resolved formulas rebased to A1', () => {
    const slice = extractLiveStyledSheetSlice(docData, 'Resumen', "'INVE Total'!B2:C3", 'table');
    expect(slice.sheetName).toBe('INVE Total');
    expect(slice.rangeA1).toBe('B2:C3');
    expect(slice.sheets).toHaveLength(1);
    const s = slice.sheets[0];
    expect(s.colWidths).toEqual({ 0: 240, 1: 140 });
    expect(s.rowHeights).toEqual({ 0: 30, 1: 26 });
    expect(s.merges).toEqual([{ startCol: 0, startRow: 0, endCol: 1, endRow: 0 }]);
    expect(s.data['A1']?.style?.bgColor).toBe('#d1fae5');
    expect(s.data['B2']).toMatchObject({
      raw: '148100.4',
      computed: 148100.4,
      style: { numberFormat: 'currency', decimals: 2, align: 'right' },
    });
  });

  it('extracts standalone selectedChart and evaluated chartGrid without duplicating the whole sheet in chart mode', () => {
    const chartSlice = extractLiveStyledSheetSlice(docData, 'Resumen', 'A1:B3', 'chart', 'ch1');
    expect(chartSlice.sheets).toEqual([]);
    expect(chartSlice.selectedChart?.id).toBe('ch1');
    expect(chartSlice.selectedChart?.chartTitle).toBe('Ventas Mensuales');
    expect(chartSlice.chartGrid['B2']?.computed).toBe(120);
  });

  it('supports sheet-qualified ranges such as Sheet2!A1:B2 and quoted sheet names', () => {
    expect(parseSheetQualifiedRange("INVE!B2:F25", 'Sheet1')).toEqual({
      sheetName: 'INVE',
      rangeA1: 'B2:F25',
    });
    expect(parseSheetQualifiedRange("'INVE Total'!B2:C3", 'Resumen')).toEqual({
      sheetName: 'INVE Total',
      rangeA1: 'B2:C3',
    });
  });

  it('builds escaped HTML table with data-weave-live-source attribute', () => {
    const html = buildLiveEmbedTableHtml('s123', 'Resumen', 'A1:B2', ['Col<1>'], [['Val"1"']]);
    expect(html).toContain('data-weave-live-source="sheet:s123:Resumen:A1:B2"');
    expect(html).toContain('&lt;1&gt;');
    expect(html).toContain('&quot;1&quot;');
  });
});
