import type { PageThemeId } from '../models/excel.model';

export interface ExcelThemePreset {
  id: PageThemeId;
  name: string;
  headerBg: string;
  accent: string;
  selectionFill: string;
  fontFamily: string;
  fontLabel: string;
  chartPalette: readonly string[];
}

export const EXCEL_THEME_PRESETS: readonly ExcelThemePreset[] = [
  {
    id: 'office',
    name: 'Office (Predeterminado)',
    headerBg: '#1f4e78',
    accent: '#059669',
    selectionFill: 'rgba(16, 185, 129, 0.20)',
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    fontLabel: 'Inter',
    chartPalette: ['#059669', '#2563eb', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2'],
  },
  {
    id: 'facet',
    name: 'Facet (Esmeralda)',
    headerBg: '#1b5e20',
    accent: '#2e7d32',
    selectionFill: 'rgba(46, 125, 50, 0.18)',
    fontFamily: 'Calibri, system-ui, sans-serif',
    fontLabel: 'Calibri',
    chartPalette: ['#2e7d32', '#00897b', '#66bb6a', '#fbc02d', '#5d4037', '#0288d1'],
  },
  {
    id: 'integral',
    name: 'Integral (Azul Marino)',
    headerBg: '#0f172a',
    accent: '#0284c7',
    selectionFill: 'rgba(2, 132, 199, 0.18)',
    fontFamily: 'Arial, sans-serif',
    fontLabel: 'Arial',
    chartPalette: ['#0284c7', '#1e3a8a', '#0ea5e9', '#64748b', '#0f766e', '#f59e0b'],
  },
  {
    id: 'ion',
    name: 'Ion (Púrpura Moderno)',
    headerBg: '#4c1d95',
    accent: '#7c3aed',
    selectionFill: 'rgba(124, 58, 237, 0.18)',
    fontFamily: 'Calibri, system-ui, sans-serif',
    fontLabel: 'Calibri',
    chartPalette: ['#7c3aed', '#ec4899', '#6366f1', '#14b8a6', '#f59e0b', '#4c1d95'],
  },
  {
    id: 'organic',
    name: 'Organic (Tierra)',
    headerBg: '#78350f',
    accent: '#d97706',
    selectionFill: 'rgba(217, 119, 6, 0.18)',
    fontFamily: 'Georgia, serif',
    fontLabel: 'Georgia',
    chartPalette: ['#d97706', '#65a30d', '#92400e', '#0d9488', '#ca8a04', '#57534e'],
  },
  {
    id: 'retrospect',
    name: 'Retrospect (Coral)',
    headerBg: '#9a3412',
    accent: '#ea580c',
    selectionFill: 'rgba(234, 88, 12, 0.18)',
    fontFamily: 'Consolas, monospace',
    fontLabel: 'Consolas',
    chartPalette: ['#ea580c', '#e11d48', '#f59e0b', '#475569', '#0284c7', '#9a3412'],
  },
];

export function getExcelThemePreset(themeId?: PageThemeId | null): ExcelThemePreset {
  if (!themeId) return EXCEL_THEME_PRESETS[0];
  return EXCEL_THEME_PRESETS.find((t) => t.id === themeId) ?? EXCEL_THEME_PRESETS[0];
}
