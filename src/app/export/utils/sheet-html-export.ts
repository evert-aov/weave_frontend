import type { Block } from '../../core/models/block.model';
import type { Note } from '../../core/models/note.model';
import { escapeHtml } from '../../core/utils/text-escape';

export function createSyntheticSheetBlock(note: Note): Block {
  return {
    id: `pure-sheet-${note._id}`,
    type: 'sheet',
    order: 0,
    content: { workbookData: note.docData },
  };
}

export interface SheetHtmlExportOptions {
  wrapperClass?: string;
  tableClass?: string;
  tableStyle?: string;
  cellClass?: string;
  cellBaseStyle?: string;
}

const DEFAULT_TABLE_STYLE = 'width: 100%; table-layout: fixed; border-collapse: collapse; border-spacing: 0;';

function getSheetCellValue(cell: any): string {
  if (!cell) return '';
  if (cell.v !== undefined && cell.v !== null && cell.v !== '') return String(cell.v);
  if (cell.p?.body?.dataStream) return String(cell.p.body.dataStream).replace(/\r?\n$/, '');
  if (cell.m !== undefined && cell.m !== null && cell.m !== '') return String(cell.m);
  return '';
}

function getSheetCellInlineStyle(cell: any, stylesDict: Record<string, any>, isNumeric: boolean): string {
  if (!cell) return isNumeric ? 'text-align: right;' : '';

  let styleObj: any = null;
  if (typeof cell.s === 'string') {
    styleObj = stylesDict[cell.s];
  } else if (typeof cell.s === 'object' && cell.s !== null) {
    styleObj = cell.s;
  }

  const cssProps: string[] = [];

  if (styleObj?.ht !== undefined) {
    if (styleObj.ht === 1) cssProps.push('text-align: left');
    else if (styleObj.ht === 2) cssProps.push('text-align: center');
    else if (styleObj.ht === 3) cssProps.push('text-align: right');
    else if (styleObj.ht === 4) cssProps.push('text-align: justify');
  } else if (isNumeric) {
    cssProps.push('text-align: right');
  }

  const vt = styleObj?.vt ?? styleObj?.va;
  if (vt !== undefined) {
    if (vt === 1) cssProps.push('vertical-align: top');
    else if (vt === 2) cssProps.push('vertical-align: middle');
    else if (vt === 3) cssProps.push('vertical-align: bottom');
  }

  if (styleObj?.bg) {
    const bgVal = typeof styleObj.bg === 'string' ? styleObj.bg : styleObj.bg?.rgb;
    if (bgVal) cssProps.push(`background-color: ${bgVal}`);
  }

  if (styleObj?.cl) {
    const clVal = typeof styleObj.cl === 'string' ? styleObj.cl : styleObj.cl?.rgb;
    if (clVal) cssProps.push(`color: ${clVal}`);
  }

  if (styleObj?.bl === 1 || styleObj?.bl === true) {
    cssProps.push('font-weight: 700');
  }

  if (styleObj?.it === 1 || styleObj?.it === true) {
    cssProps.push('font-style: italic');
  }

  const textDecorations: string[] = [];
  if (styleObj?.ul === 1 || styleObj?.ul === true || styleObj?.ul?.s === 1) {
    textDecorations.push('underline');
  }
  if (styleObj?.st === 1 || styleObj?.st === true || styleObj?.st?.s === 1) {
    textDecorations.push('line-through');
  }
  if (textDecorations.length > 0) {
    cssProps.push(`text-decoration: ${textDecorations.join(' ')}`);
  }

  if (styleObj?.ff) {
    cssProps.push(`font-family: ${styleObj.ff}`);
  }

  if (styleObj?.fs) {
    cssProps.push(`font-size: ${styleObj.fs}pt`);
  }

  if (styleObj?.pd) {
    const t = styleObj.pd.t ?? 0;
    const r = styleObj.pd.r ?? 0;
    const b = styleObj.pd.b ?? 0;
    const l = styleObj.pd.l ?? 0;
    cssProps.push(`padding: ${t}px ${r}px ${b}px ${l}px`);
  }

  if (styleObj?.bd) {
    const getBorderCss = (b: any) => {
      if (!b) return null;
      const color = typeof b.cl === 'string' ? b.cl : b.cl?.rgb || '#d1d5db';
      return `1px solid ${color}`;
    };
    if (styleObj.bd.t) cssProps.push(`border-top: ${getBorderCss(styleObj.bd.t)}`);
    if (styleObj.bd.r) cssProps.push(`border-right: ${getBorderCss(styleObj.bd.r)}`);
    if (styleObj.bd.b) cssProps.push(`border-bottom: ${getBorderCss(styleObj.bd.b)}`);
    if (styleObj.bd.l) cssProps.push(`border-left: ${getBorderCss(styleObj.bd.l)}`);
  }

  return cssProps.length > 0 ? cssProps.join('; ') + ';' : '';
}

/**
 * Transforma un bloque de hoja de cálculo en una tabla HTML preservando
 * combinaciones (rowspan/colspan), anchos de columna y estilos de celda.
 */
export function renderSheetBlockToHtml(block: Block, options: SheetHtmlExportOptions = {}): string {
  const workbookData = block.content?.['workbookData'];
  if (!workbookData?.sheets) return '';

  const sheet = Object.values(workbookData.sheets)[0] as any;
  if (!sheet) return '';

  const cellData = sheet.cellData || {};
  const stylesDict = workbookData.styles || {};
  const mergeData: Array<{
    startRow: number;
    endRow: number;
    startColumn: number;
    endColumn: number;
  }> = sheet.mergeData || [];

  const rowKeys = Object.keys(cellData).map(Number);
  let maxRow = -1;
  let maxCol = -1;

  rowKeys.forEach((r) => {
    const row = cellData[r] || {};
    Object.keys(row).map(Number).forEach((c) => {
      if (getSheetCellValue(row[c]).trim().length > 0) {
        if (r > maxRow) maxRow = r;
        if (c > maxCol) maxCol = c;
      }
    });
  });

  mergeData.forEach((m) => {
    let mergeHasContent = false;
    for (let r = m.startRow; r <= m.endRow; r++) {
      for (let c = m.startColumn; c <= m.endColumn; c++) {
        if (getSheetCellValue(cellData[r]?.[c]).trim().length > 0) {
          mergeHasContent = true;
          break;
        }
      }
      if (mergeHasContent) break;
    }

    if (mergeHasContent) {
      if (m.endRow > maxRow) maxRow = m.endRow;
      if (m.endColumn > maxCol) maxCol = m.endColumn;
    }
  });

  if (maxRow < 0) return '';
  if (maxCol < 0) maxCol = 0;

  const mergeRoots = new Map<string, { rowSpan: number; colSpan: number }>();
  const coveredCells = new Set<string>();

  mergeData.forEach((m) => {
    const rowSpan = m.endRow - m.startRow + 1;
    const colSpan = m.endColumn - m.startColumn + 1;
    mergeRoots.set(`${m.startRow},${m.startColumn}`, { rowSpan, colSpan });
    for (let r = m.startRow; r <= m.endRow; r++) {
      for (let c = m.startColumn; c <= m.endColumn; c++) {
        if (r !== m.startRow || c !== m.startColumn) {
          coveredCells.add(`${r},${c}`);
        }
      }
    }
  });

  const columnData = sheet.columnData || {};
  const defaultColWidth = sheet.defaultColumnWidth || 80;
  const colWidths: number[] = [];
  for (let c = 0; c <= maxCol; c++) {
    const colItem = columnData[c];
    if (colItem?.hd === 1) {
      colWidths.push(0);
    } else if (colItem?.w != null) {
      colWidths.push(Number(colItem.w));
    } else {
      colWidths.push(defaultColWidth);
    }
  }
  const totalColsWidth = colWidths.reduce((sum, w) => sum + w, 0);

  const wrapperClass = options.wrapperClass || 'block table-box';
  const tableClassAttr = options.tableClass ? ` class="${options.tableClass}"` : '';
  const tableStyle = options.tableStyle || DEFAULT_TABLE_STYLE;
  const cellClassAttr = options.cellClass ? ` class="${options.cellClass}"` : '';
  const cellBaseStyle = options.cellBaseStyle ?? '';

  let html = `<div class="${wrapperClass}"><table${tableClassAttr} style="${tableStyle}">`;

  if (totalColsWidth > 0) {
    html += '<colgroup>';
    for (let c = 0; c <= maxCol; c++) {
      const pct = ((colWidths[c] / totalColsWidth) * 100).toFixed(2);
      html += `<col style="width: ${pct}%;" />`;
    }
    html += '</colgroup>';
  }

  html += '<tbody>';
  for (let r = 0; r <= maxRow; r++) {
    const row = cellData[r] || {};
    html += '<tr>';
    for (let c = 0; c <= maxCol; c++) {
      const key = `${r},${c}`;
      if (coveredCells.has(key)) continue;

      const cell = row[c];
      const rawVal = getSheetCellValue(cell);
      const isNumeric = rawVal !== '' && !isNaN(Number(rawVal)) && !rawVal.includes('\n');
      const formattedVal = escapeHtml(rawVal).replace(/\r?\n/g, '<br/>');
      const mergeInfo = mergeRoots.get(key);
      let spanAttrs = '';
      if (mergeInfo) {
        if (mergeInfo.rowSpan > 1) spanAttrs += ` rowspan="${mergeInfo.rowSpan}"`;
        if (mergeInfo.colSpan > 1) spanAttrs += ` colspan="${mergeInfo.colSpan}"`;
      }

      const inlineStyle = getSheetCellInlineStyle(cell, stylesDict, isNumeric);
      const fullStyle = cellBaseStyle
        ? (inlineStyle ? `${cellBaseStyle} ${inlineStyle}` : cellBaseStyle)
        : inlineStyle;
      const styleAttr = fullStyle ? ` style="${fullStyle}"` : '';

      html += `<td${cellClassAttr}${styleAttr}${spanAttrs}>${formattedVal}</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table></div>';
  return html;
}
