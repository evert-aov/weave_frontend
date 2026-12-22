import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { I18nService } from '../../../../core/services/i18n.service';
import type { TableStyleRule } from '../../models/word-document.model';
import { DEFAULT_TABLE_STYLE, normalizeTableStyle } from '../../utils/table-styling';
import { FONT_FAMILIES } from '../../constants/word-document.constants';

@Component({
  selector: 'app-word-table-style-editor',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './word-table-style-editor.component.html',
  styleUrl: './word-table-style-editor.component.css',
})
export class WordTableStyleEditorComponent {
  @Input() rule: TableStyleRule = { ...DEFAULT_TABLE_STYLE };
  @Output() ruleChange = new EventEmitter<TableStyleRule>();
  private i18n = inject(I18nService, { optional: true });
  t(es: string, en: string): string { return this.i18n?.currentLang() === 'en' ? en : es; }
  readonly fonts = FONT_FAMILIES.map(f => f.value.replace(/['"]/g, '').split(',')[0].trim());
  get fontOptions(): string[] {
    const current = this.rule.fontFamily;
    return current && !this.fonts.includes(current) ? [current, ...this.fonts] : this.fonts;
  }
  readonly numericFields = [
    { key: 'fontSizePt', es: 'Tamaño (pt)', en: 'Size (pt)', min: 6, max: 96, step: 0.5 },
    { key: 'lineHeight', es: 'Interlineado', en: 'Line spacing', min: 1, max: 4, step: 0.05 },
    { key: 'cellPaddingPt', es: 'Margen de celda (pt)', en: 'Cell padding (pt)', min: 0, max: 24, step: 0.5 },
    { key: 'borderWidthPt', es: 'Grosor del borde (pt)', en: 'Border width (pt)', min: 0, max: 6, step: 0.25 },
  ] as const;
  readonly colorFields = [
    { key: 'color', es: 'Texto', en: 'Text' }, { key: 'backgroundColor', es: 'Fondo', en: 'Background' },
    { key: 'headerColor', es: 'Texto del encabezado', en: 'Header text' }, { key: 'headerBackgroundColor', es: 'Fondo del encabezado', en: 'Header background' },
    { key: 'borderColor', es: 'Color de bordes', en: 'Border color' }, { key: 'bandColor', es: 'Filas alternas', en: 'Alternating rows' },
  ] as const;
  readonly flags = [
    { key: 'header', es: 'Primera fila como encabezado', en: 'First row as header' }, { key: 'headerBold', es: 'Encabezado en negrita', en: 'Bold header' },
    { key: 'bandedRows', es: 'Alternar colores de filas', en: 'Banded rows' }, { key: 'repeatHeader', es: 'Repetir encabezado en cada página', en: 'Repeat header on each page' },
  ] as const;
  readonly alignFields = [{ key: 'align', es: 'Alineación del texto', en: 'Text alignment' }, { key: 'headerAlign', es: 'Alineación del encabezado', en: 'Header alignment' }] as const;
  readonly alignments = [{ id: 'left', es: 'Izquierda', en: 'Left' }, { id: 'center', es: 'Centro', en: 'Center' }, { id: 'right', es: 'Derecha', en: 'Right' }, { id: 'justify', es: 'Justificar', en: 'Justify' }];
  readonly presets = [{ id: 'grid', es: 'Cuadrícula', en: 'Grid' }, { id: 'horizontal', es: 'Líneas horizontales', en: 'Horizontal rules' }, { id: 'striped', es: 'Filas alternas', en: 'Banded rows' }, { id: 'none', es: 'Sin bordes', en: 'No borders' }] as const;
  readonly previewRows = [['Concepto', 'Cantidad', 'Total'], ['Servicio A', '2', '120,00'], ['Servicio B', '1', '80,00'], ['Total', '3', '200,00']];
  update(patch: Partial<TableStyleRule>): void { this.ruleChange.emit(normalizeTableStyle({ ...this.rule, ...patch })); }
  updateNumber(key: typeof this.numericFields[number]['key'], value: string): void { this.update({ [key]: Number(value) }); }
  updateColor(key: typeof this.colorFields[number]['key'], value: string): void { this.update({ [key]: value }); }
  updateFlag(key: typeof this.flags[number]['key'], value: boolean): void { this.update({ [key]: value }); }
  updateAlignment(key: 'align' | 'headerAlign', value: TableStyleRule['align']): void { this.update({ [key]: value }); }
  applyPreset(preset: typeof this.presets[number]['id']): void { this.update({ mode: 'custom', borders: preset === 'striped' ? 'horizontal' : preset, bandedRows: preset === 'striped' }); }
  previewCellStyle(row: number): Record<string, string> {
    const rule = this.rule, header = row === 0 && rule.header;
    const border = rule.borders === 'none' ? 'none' : `${rule.borderWidthPt}pt solid ${rule.borderColor}`;
    return { border: rule.borders === 'grid' ? border : 'none', 'border-bottom': border,
      'border-top': row === 0 ? border : rule.borders === 'grid' ? border : 'none', padding: `${rule.cellPaddingPt}pt`,
      color: header ? rule.headerColor : rule.color, 'background-color': header ? rule.headerBackgroundColor : rule.bandedRows && (row - (rule.header ? 1 : 0)) % 2 === 1 ? rule.bandColor : rule.backgroundColor,
      'font-weight': header && rule.headerBold ? 'bold' : 'normal', 'text-align': header ? rule.headerAlign : rule.align };
  }
}
