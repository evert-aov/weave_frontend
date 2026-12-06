import { describe, expect, it } from 'vitest';
import {
  buildLiveEmbedTableHtml,
  extractLiveChartFromSheet,
  extractLiveRangeFromSheet,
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
          B2: { raw: '=100+20', value: '120' },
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
    ],
  };

  it('extracts headers, calculated cell values and charts from sheet docData', () => {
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

  it('builds escaped HTML table with data-weave-live-source attribute', () => {
    const html = buildLiveEmbedTableHtml('s123', 'Resumen', 'A1:B2', ['Col<1>'], [['Val"1"']]);
    expect(html).toContain('data-weave-live-source="sheet:s123:Resumen:A1:B2"');
    expect(html).toContain('&lt;1&gt;');
    expect(html).toContain('&quot;1&quot;');
  });
});
