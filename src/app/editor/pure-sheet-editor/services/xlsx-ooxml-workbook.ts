import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import {
  CellBorders,
  CellStyle,
  CellValidationRule,
  ConditionalRule,
  FloatingArtwork,
  IconSetStyle,
  MergeRegion,
  OutlineGroup,
  PresetStyle,
  SelectionRange,
  Sheet,
  SheetTable,
  ValidationOperator,
} from '../models/excel.model';
import {
  bindWorkbookFormulaContext,
  colIndexToLetter,
  evaluateCellValueCached,
  findWorksheetReferences,
  formatWorksheetReference,
  getCellId,
  getCellMatrix,
  getCellSpill,
  parseCellId,
} from './formula-engine.service';
import { GridAxis } from './grid-viewport';
import {
  Xml,
  child,
  children,
  descendants,
  escapeXml,
  exportChartMetadata,
  importChartMetadata,
  importDefinedNames,
  path as resolveOoxmlPath,
  xml,
  xlsxMetadata,
} from './xlsx-charts';
import {
  exportDrawingShapes,
  exportOutlineProperties,
  exportPivotTableMetadata,
  exportSparklineMetadata,
  importDrawingShapes,
  importPivotTableMetadata,
  importSparklineMetadata,
} from './xlsx-ooxml';
import { prepareXlsxReaderBuffer, XLSX_IMPORT_LIMITS, XlsxImportLimitError } from './xlsx-limits';
import { EXCEL_FUNCTIONS } from '../constants/excel.constants';

export function excelFormula(raw: string, modernPrefixes = false): string {
  const aliases = new Map(EXCEL_FUNCTIONS.map(f => [f.nameEs.toUpperCase(), f.nameEn]));
  const known = new Set(EXCEL_FUNCTIONS.map(f => f.nameEn));
  const modern: Record<string, string> = {
    XLOOKUP: '_xlfn.XLOOKUP',
    FILTER: '_xlfn._xlws.FILTER',
    SORT: '_xlfn._xlws.SORT',
    UNIQUE: '_xlfn.UNIQUE',
    SEQUENCE: '_xlfn.SEQUENCE',
    IFS: '_xlfn.IFS',
    IFNA: '_xlfn.IFNA',
    CONCAT: '_xlfn.CONCAT',
  };
  return raw.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|([A-ZÁÉÍÓÚÑ_][A-ZÁÉÍÓÚÑ0-9_.]*)\s*(?=\()|;/gi, (match, name) => {
    if (match.startsWith('"') || match.startsWith("'")) return match;
    if (match === ';') return ',';
    const key = name.toUpperCase().replace(/^_XLFN\.(?:_XLWS\.)?/, '');
    const canonical = aliases.get(key) || key;
    return known.has(canonical) ? (modernPrefixes && modern[canonical]) || canonical : name;
  });
}

const DEFAULT_THEME_COLORS = [
  'FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4',
  'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47',
];

const BUILTIN_NUM_FMTS: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  14: 'mm-dd-yy',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'm/d/yy h:mm',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  44: '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mmss.0',
  48: '##0.0E+0',
  49: '@',
};

const VALIDATION_TO_XLSX_OP: Record<ValidationOperator, string> = {
  between: 'between',
  notBetween: 'notBetween',
  equalTo: 'equal',
  notEqualTo: 'notEqual',
  greaterThan: 'greaterThan',
  lessThan: 'lessThan',
  greaterOrEqual: 'greaterThanOrEqual',
  lessOrEqual: 'lessThanOrEqual',
};

const XLSX_TO_VALIDATION_OP: Record<string, ValidationOperator> = Object.fromEntries(
  Object.entries(VALIDATION_TO_XLSX_OP).map(([k, v]) => [v, k as ValidationOperator]),
) as Record<string, ValidationOperator>;

const CF_PRESET_STYLES: Record<PresetStyle, { bg?: string; fg?: string; bold?: boolean }> = {
  normal: {},
  bad: { bg: '#FFC7CE', fg: '#9C0006' },
  good: { bg: '#C6EFCE', fg: '#006100' },
  neutral: { bg: '#FFEB9C', fg: '#9C6500' },
  calculation: { bg: '#F2F2F2', fg: '#FA7D00', bold: true },
  check: { bg: '#A5A5A5', fg: '#FFFFFF', bold: true },
};

function sanitizeHyperlink(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^(https?:\/\/|mailto:)/i.test(trimmed)) return trimmed;
  return undefined;
}

function resolveColorNode(node: Xml | undefined, palette: string[]): string | undefined {
  if (!node) return undefined;
  let hex: string | undefined;
  const rgb = node.attrs['rgb'];
  if (rgb && /^[0-9A-F]{6,8}$/i.test(rgb)) {
    hex = rgb.slice(-6);
  } else if (node.attrs['theme'] !== undefined) {
    const idx = Number(node.attrs['theme']);
    // OOXML theme index swaps 0/1 (dk1=0, lt1=1) in some producers vs lt1/dk1 order
    const mappedIdx = idx === 0 ? 1 : idx === 1 ? 0 : idx === 2 ? 3 : idx === 3 ? 2 : idx;
    hex = palette[mappedIdx] || palette[idx];
  }
  if (!hex) return undefined;
  const tint = node.attrs['tint'] !== undefined ? Number(node.attrs['tint']) : 0;
  if (!tint || !Number.isFinite(tint)) return `#${hex.toUpperCase()}`;
  return (
    '#' +
    hex
      .match(/../g)!
      .map(part => {
        const comp = parseInt(part, 16);
        const val = tint < 0 ? comp * (1 + tint) : comp + (255 - comp) * tint;
        return Math.max(0, Math.min(255, Math.round(val)))
          .toString(16)
          .padStart(2, '0');
      })
      .join('')
      .toUpperCase()
  );
}

function argb(hex: string): string {
  const clean = hex.replace('#', '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(clean)) return `FF${clean}`;
  if (/^[0-9A-F]{8}$/.test(clean)) return clean;
  return 'FF000000';
}

function parseA1Range(ref: string): SelectionRange | undefined {
  const clean = ref.replace(/\$/g, '').trim();
  const [a, b] = clean.split(':');
  const start = parseCellId(a);
  const end = parseCellId(b || a);
  if (!start || !end) return undefined;
  return {
    startCol: Math.min(start.col, end.col),
    startRow: Math.min(start.row, end.row),
    endCol: Math.max(start.col, end.col),
    endRow: Math.max(start.row, end.row),
  };
}

function formatA1Range(range: SelectionRange): string {
  const minCol = Math.min(range.startCol, range.endCol);
  const maxCol = Math.max(range.startCol, range.endCol);
  const minRow = Math.min(range.startRow, range.endRow);
  const maxRow = Math.max(range.startRow, range.endRow);
  const start = getCellId(minCol, minRow);
  const end = getCellId(maxCol, maxRow);
  return start === end ? start : `${start}:${end}`;
}

function buildOutlineGroups(indices: Set<number>, hiddenSet: Set<number>): OutlineGroup[] | undefined {
  if (!indices.size) return undefined;
  const sorted = Array.from(indices).sort((a, b) => a - b);
  const groups: OutlineGroup[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  const pushGroup = (s: number, e: number) => {
    let allHidden = true;
    for (let i = s; i <= e; i++) {
      if (!hiddenSet.has(i)) {
        allHidden = false;
        break;
      }
    }
    groups.push({ start: s, end: e, ...(allHidden ? { collapsed: true } : {}) });
  };
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === prev + 1) {
      prev = sorted[i];
    } else {
      pushGroup(start, prev);
      start = sorted[i];
      prev = sorted[i];
    }
  }
  pushGroup(start, prev);
  return groups.length ? groups : undefined;
}

function excelSerialToIsoDate(serial: number): string {
  // Excel 1900 date system: serial 25569 === 1970-01-01T00:00:00.000Z
  const ms = Math.round((serial - 25569) * 86400 * 1000);
  return new Date(ms).toISOString();
}

function isoDateToExcelSerial(iso: string): number {
  const ms = Date.parse(iso);
  return ms / 86400000 + 25569;
}

function extractRichText(parent: Xml | undefined): string {
  if (!parent) return '';
  const directT = child(parent, 't');
  if (directT && children(parent, 'r').length === 0) return directT.text;
  const runs = children(parent, 'r');
  if (runs.length > 0) {
    return runs.map(r => child(r, 't')?.text || '').join('');
  }
  return descendants(parent, 't').map(t => t.text).join('');
}

interface ParsedStyles {
  cellStyles: CellStyle[];
  dxfBgColors: Array<string | undefined>;
}

function parseStylesXml(stylesNode: Xml | undefined, palette: string[]): ParsedStyles {
  if (!stylesNode) return { cellStyles: [], dxfBgColors: [] };

  const customFmts = new Map<number, string>();
  for (const nf of children(child(stylesNode, 'numFmts'), 'numFmt')) {
    const id = Number(nf.attrs['numFmtId']);
    if (Number.isFinite(id) && nf.attrs['formatCode']) {
      customFmts.set(id, nf.attrs['formatCode']);
    }
  }

  const fonts = children(child(stylesNode, 'fonts'), 'font').map(f => {
    const name = child(f, 'name')?.attrs['val'];
    const sz = child(f, 'sz')?.attrs['val'];
    const b = child(f, 'b');
    const i = child(f, 'i');
    const u = child(f, 'u');
    const col = resolveColorNode(child(f, 'color'), palette);
    return {
      fontFamily: name || undefined,
      fontSize: sz ? Number(sz) : undefined,
      bold: Boolean(b && b.attrs['val'] !== '0'),
      italic: Boolean(i && i.attrs['val'] !== '0'),
      underline: Boolean(u && u.attrs['val'] !== 'none'),
      textColor: col,
    };
  });

  const fills = children(child(stylesNode, 'fills'), 'fill').map(fill => {
    const pf = child(fill, 'patternFill');
    const pType = pf?.attrs['patternType'];
    if (!pf || !pType || pType === 'none' || pType === 'gray125') return undefined;
    return resolveColorNode(child(pf, 'fgColor'), palette);
  });

  const borders = children(child(stylesNode, 'borders'), 'border').map(border => {
    const out: CellBorders = {};
    let any = false;
    for (const edge of ['top', 'right', 'bottom', 'left'] as const) {
      const edgeNode = child(border, edge);
      const bStyle = edgeNode?.attrs['style'];
      if (bStyle && bStyle !== 'none') {
        any = true;
        out[edge] = {
          style: ['thin', 'medium', 'thick', 'double', 'dashed', 'dotted'].includes(bStyle)
            ? (bStyle as any)
            : 'thin',
          color: resolveColorNode(child(edgeNode, 'color'), palette) || '#000000',
        };
      }
    }
    return any ? out : undefined;
  });

  const cellStyles = children(child(stylesNode, 'cellXfs'), 'xf').map(xf => {
    const s: CellStyle = {};
    const font = fonts[Number(xf.attrs['fontId'] ?? 0)];
    if (font) {
      if (font.fontFamily) s.fontFamily = font.fontFamily;
      if (font.fontSize) s.fontSize = font.fontSize;
      if (font.bold) s.bold = true;
      if (font.italic) s.italic = true;
      if (font.underline) s.underline = true;
      if (font.textColor) s.textColor = font.textColor;
    }

    const bg = fills[Number(xf.attrs['fillId'] ?? 0)];
    if (bg) s.bgColor = bg;

    const border = borders[Number(xf.attrs['borderId'] ?? 0)];
    if (border) s.borders = border;

    const align = child(xf, 'alignment');
    if (align) {
      const h = align.attrs['horizontal'];
      const v = align.attrs['vertical'];
      if (h === 'left' || h === 'center' || h === 'right') s.align = h;
      if (v === 'top' || v === 'middle' || v === 'bottom') s.verticalAlign = v;
      else if (v === 'center') s.verticalAlign = 'middle';
      if (align.attrs['wrapText'] === '1' || align.attrs['wrapText'] === 'true') s.wrapText = true;
      if (align.attrs['textRotation'] !== undefined) {
        const rot = Number(align.attrs['textRotation']);
        if (Number.isFinite(rot) && rot !== 0) {
          s.textRotation = rot > 90 && rot <= 180 ? -(rot - 90) : Math.max(-90, Math.min(90, rot));
        }
      }
    }

    const prot = child(xf, 'protection');
    if (prot && prot.attrs['locked'] === '0') {
      s.locked = false;
    }

    const numFmtId = Number(xf.attrs['numFmtId'] ?? 0);
    const fmt = customFmts.get(numFmtId) ?? BUILTIN_NUM_FMTS[numFmtId] ?? '';
    if (fmt && fmt !== 'General') s.xlsxNumberFormat = fmt;
    const dateMask = fmt.replace(/"[^"]*"|\[[^\]]*\]/g, '');
    if (/[ymdhs]/i.test(dateMask) && !/General/i.test(dateMask)) {
      s.numberFormat = /h|s/i.test(dateMask) ? 'datetime' : 'date';
    } else if (fmt.includes('%')) {
      s.numberFormat = 'percent';
    } else if (/[$€£]/.test(fmt)) {
      s.numberFormat = 'currency';
    } else if (fmt.includes('#,##')) {
      s.numberFormat = 'comma';
    }
    const decimals = fmt.match(/\.([0#]+)/);
    if (decimals) s.decimals = decimals[1].length;

    return s;
  });

  const dxfBgColors = children(child(stylesNode, 'dxfs'), 'dxf').map(dxf => {
    const pf = child(child(dxf, 'fill'), 'patternFill');
    return (
      resolveColorNode(child(pf, 'bgColor'), palette) ||
      resolveColorNode(child(pf, 'fgColor'), palette)
    );
  });

  return { cellStyles, dxfBgColors };
}

function inferPresetFromBg(bg: string | undefined): PresetStyle {
  if (!bg) return 'bad';
  const match = (Object.entries(CF_PRESET_STYLES) as [PresetStyle, { bg?: string }][]).find(
    ([, vis]) => vis.bg === bg,
  );
  return match ? match[0] : 'bad';
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function pxToFracIndex(px: number, axis: GridAxis): number {
  const clamped = Math.max(0, px);
  let idx = 0;
  while (idx < axis.count - 1 && axis.offset(idx + 1) <= clamped) idx++;
  const size = Math.max(1, axis.offset(idx + 1) - axis.offset(idx));
  return idx + (clamped - axis.offset(idx)) / size;
}

function fracIndexToPx(val: number, axis: GridAxis): number {
  const safe = Math.max(0, val);
  const idx = Math.floor(safe);
  const size = axis.offset(idx + 1) - axis.offset(idx);
  return axis.offset(idx) + (safe - idx) * size;
}

function formatValidationOperand(type: string, val: string | undefined): string | undefined {
  if (val === undefined) return undefined;
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  if (type === 'list' && trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  if (type === 'date' && /^\d+(\.\d+)?$/.test(trimmed)) {
    return excelSerialToIsoDate(Number(trimmed)).slice(0, 10);
  }
  return trimmed;
}

function getRelations(files: Record<string, Uint8Array>, partPath: string): Array<{ id: string; type: string; target: string; external: boolean }> {
  const parts = partPath.split('/');
  const file = parts.pop()!;
  const relsPath = [...parts, '_rels', `${file}.rels`].join('/');
  if (!files[relsPath]) return [];
  const relsXml = xml(strFromU8(files[relsPath]));
  return children(relsXml, 'Relationship').map(rel => ({
    id: rel.attrs['Id'],
    type: rel.attrs['Type'] || '',
    target: rel.attrs['TargetMode'] === 'External' ? rel.attrs['Target'] : resolveOoxmlPath(partPath, rel.attrs['Target'] || ''),
    external: rel.attrs['TargetMode'] === 'External',
  }));
}

export async function readXlsx(buffer: ArrayBuffer, existingNames: string[] = []): Promise<Sheet[]> {
  const safeBuffer = prepareXlsxReaderBuffer(buffer);
  const files = unzipSync(new Uint8Array(safeBuffer));
  if (!files['xl/workbook.xml']) throw new Error('El archivo no contiene hojas.');

  const wbXml = xml(strFromU8(files['xl/workbook.xml']));
  const sheetEntries = descendants(wbXml, 'sheet');
  if (!sheetEntries.length) throw new Error('El archivo no contiene hojas.');

  const wbRels = getRelations(files, 'xl/workbook.xml');

  const used = new Set(existingNames.map(n => n.toLowerCase()));
  const names = new Map<string, string>();
  for (const entry of sheetEntries) {
    const origName = entry.attrs['name'] || 'Hoja';
    let name = origName;
    let suffix = 2;
    while (used.has(name.toLowerCase())) name = `${origName.slice(0, 25)} (${suffix++})`;
    used.add(name.toLowerCase());
    names.set(origName.toLowerCase(), name);
  }

  let palette = DEFAULT_THEME_COLORS;
  const themeRel = wbRels.find(r => r.type.endsWith('/theme'));
  const themeFile = (themeRel && files[themeRel.target]) || files['xl/theme/theme1.xml'];
  if (themeFile) {
    const themeStr = strFromU8(themeFile);
    const colorKeys = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
    palette = colorKeys.map((key, idx) => {
      const block = themeStr.match(new RegExp(`<(?:[\\w]+:)?${key}\\b[^>]*>([\\s\\S]*?)<\\/(?:[\\w]+:)?${key}>`, 'i'))?.[1];
      return block?.match(/lastClr="([0-9a-f]{6})"/i)?.[1] || block?.match(/val="([0-9a-f]{6})"/i)?.[1] || DEFAULT_THEME_COLORS[idx];
    });
  }

  const sharedStrings: string[] = [];
  if (files['xl/sharedStrings.xml']) {
    const sst = xml(strFromU8(files['xl/sharedStrings.xml']));
    for (const si of children(sst, 'si')) {
      sharedStrings.push(extractRichText(si));
    }
  }

  const stylesNode = files['xl/styles.xml'] ? xml(strFromU8(files['xl/styles.xml'])) : undefined;
  const parsedStyles = parseStylesXml(stylesNode, palette);

  const rewrite = (formula: string): string => {
    for (const ref of findWorksheetReferences(formula).reverse()) {
      const renamed = ref.sheetName && names.get(ref.sheetName.toLowerCase());
      if (renamed) {
        formula =
          formula.slice(0, ref.index) +
          formatWorksheetReference(renamed, ref.start + (ref.end ? `:${ref.end}` : '')) +
          formula.slice(ref.index + ref.token.length);
      }
    }
    return formula;
  };

  let count = 0;
  const sheets: Sheet[] = [];

  for (const entry of sheetEntries) {
    const origName = entry.attrs['name'] || 'Hoja';
    const rel = wbRels.find(r => r.id === entry.attrs['r:id']);
    if (!rel || !files[rel.target]) continue;

    const wsPath = rel.target;
    const wsRels = getRelations(files, wsPath);
    const wsXml = xml(strFromU8(files[wsPath]));

    const sheet: Sheet = {
      id: crypto.randomUUID(),
      name: names.get(origName.toLowerCase())!,
      type: 'grid',
      data: {},
      merges: [],
      colWidths: {},
      rowHeights: {},
    };

    const sheetPr = child(wsXml, 'sheetPr');
    const tabColor = resolveColorNode(child(sheetPr, 'tabColor'), palette);
    if (tabColor) sheet.tabColor = tabColor;
    if (child(wsXml, 'sheetProtection')?.attrs['sheet'] === '1') sheet.protected = true;
    if (child(wsXml, 'autoFilter')) sheet.filtersEnabled = true;

    const hiddenRowSet = new Set<number>();
    const hiddenColSet = new Set<number>();
    const outlineRowSet = new Set<number>();
    const outlineColSet = new Set<number>();

    for (const colNode of children(child(wsXml, 'cols'), 'col')) {
      const minC = Math.max(1, Number(colNode.attrs['min'] || 1));
      const maxC = Math.min(16384, Number(colNode.attrs['max'] || minC));
      const width = colNode.attrs['width'] !== undefined ? Number(colNode.attrs['width']) : undefined;
      const customWidth = colNode.attrs['customWidth'] === '1' || width !== undefined;
      const hidden = colNode.attrs['hidden'] === '1' || colNode.attrs['hidden'] === 'true';
      const outline = Number(colNode.attrs['outlineLevel'] || 0);
      for (let c = minC; c <= maxC; c++) {
        if (customWidth && width !== undefined && Number.isFinite(width)) {
          sheet.colWidths![c - 1] = Math.round(width * 7 + 5);
        }
        if (hidden) hiddenColSet.add(c - 1);
        if (outline >= 1) outlineColSet.add(c - 1);
      }
    }

    const mergedInteriorSet = new Set<string>();
    for (const mNode of children(child(wsXml, 'mergeCells'), 'mergeCell')) {
      const ref = mNode.attrs['ref'];
      const match = ref?.match(/([A-Z]+)(\d+):([A-Z]+)(\d+)/i);
      if (!match) continue;
      const start = parseCellId(`${match[1]}${match[2]}`);
      const end = parseCellId(`${match[3]}${match[4]}`);
      if (!start || !end) continue;
      const minC = Math.min(start.col, end.col);
      const maxC = Math.max(start.col, end.col);
      const minR = Math.min(start.row, end.row);
      const maxR = Math.max(start.row, end.row);
      sheet.merges!.push({ startCol: minC, startRow: minR, endCol: maxC, endRow: maxR });
      for (let r = minR; r <= maxR; r++) {
        for (let c = minC; c <= maxC; c++) {
          if (r !== minR || c !== minC) mergedInteriorSet.add(getCellId(c, r));
        }
      }
    }

    const hyperlinkMap = new Map<string, string>();
    for (const hl of children(child(wsXml, 'hyperlinks'), 'hyperlink')) {
      const ref = hl.attrs['ref']?.toUpperCase();
      const rId = hl.attrs['r:id'];
      if (!ref || !rId) continue;
      const hRel = wsRels.find(r => r.id === rId);
      const url = sanitizeHyperlink(hRel?.target);
      if (url) hyperlinkMap.set(ref, url);
    }

    const arrayRanges: Array<{ master: string; startCol: number; startRow: number; endCol: number; endRow: number }> = [];
    const sheetData = child(wsXml, 'sheetData');
    const rowNodes = children(sheetData, 'row');

    for (const rowNode of rowNodes) {
      for (const cNode of children(rowNode, 'c')) {
        const fNode = child(cNode, 'f');
        if (fNode && fNode.attrs['t'] === 'array' && fNode.attrs['ref']) {
          const parsed = parseA1Range(fNode.attrs['ref']);
          if (parsed) {
            arrayRanges.push({
              master: cNode.attrs['r'].toUpperCase(),
              ...parsed,
            });
          }
        }
      }
    }

    for (const rowNode of rowNodes) {
      const rNum = Number(rowNode.attrs['r'] || 0);
      if (rNum > 0) {
        if (rowNode.attrs['ht'] !== undefined) {
          const ht = Number(rowNode.attrs['ht']);
          if (Number.isFinite(ht)) sheet.rowHeights![rNum - 1] = (ht * 4) / 3;
        }
        if (rowNode.attrs['hidden'] === '1' || rowNode.attrs['hidden'] === 'true') {
          hiddenRowSet.add(rNum - 1);
        }
        if (Number(rowNode.attrs['outlineLevel'] || 0) >= 1) {
          outlineRowSet.add(rNum - 1);
        }
      }

      for (const cNode of children(rowNode, 'c')) {
        const address = cNode.attrs['r']?.toUpperCase();
        if (!address) continue;
        const coords = parseCellId(address);
        if (!coords) continue;
        if (
          arrayRanges.some(
            rng =>
              address !== rng.master &&
              coords.col >= rng.startCol &&
              coords.col <= rng.endCol &&
              coords.row >= rng.startRow &&
              coords.row <= rng.endRow,
          )
        ) {
          continue;
        }
        if (++count > XLSX_IMPORT_LIMITS.cells) throw new XlsxImportLimitError('cells');

        const mergedInterior = mergedInteriorSet.has(address);
        const sIdx = cNode.attrs['s'] !== undefined ? Number(cNode.attrs['s']) : -1;
        const style = sIdx >= 0 && parsedStyles.cellStyles[sIdx] ? { ...parsedStyles.cellStyles[sIdx] } : {};
        const hyperlink = mergedInterior ? undefined : hyperlinkMap.get(address);

        const fNode = child(cNode, 'f');
        const vNode = child(cNode, 'v');
        const isNode = child(cNode, 'is');
        const tAttr = cNode.attrs['t'] || 'n';

        let raw = '';
        let xlsxType: 'text' | 'date' | undefined;

        if (!mergedInterior && fNode && fNode.text.trim()) {
          raw = `=${rewrite(excelFormula(fNode.text.trim()))}`;
        } else if (!mergedInterior) {
          if (tAttr === 's') {
            const idx = Number(vNode?.text || 0);
            raw = sharedStrings[idx] ?? '';
            xlsxType = 'text';
          } else if (tAttr === 'inlineStr') {
            raw = extractRichText(isNode);
            xlsxType = 'text';
          } else if (tAttr === 'str') {
            raw = vNode?.text || '';
            xlsxType = 'text';
          } else if (tAttr === 'b') {
            raw = vNode?.text === '1' ? 'true' : 'false';
          } else if (tAttr === 'e') {
            raw = vNode?.text || '';
          } else if (vNode && vNode.text !== '') {
            const num = Number(vNode.text);
            if (
              Number.isFinite(num) &&
              (style.numberFormat === 'date' || style.numberFormat === 'datetime')
            ) {
              raw = excelSerialToIsoDate(num);
              xlsxType = 'date';
            } else {
              raw = Number.isFinite(num) ? String(num) : vNode.text;
            }
          }
        }

        sheet.data[address] = {
          raw,
          style,
          ...(hyperlink ? { hyperlink } : {}),
          ...(xlsxType ? { xlsxType } : {}),
        };
      }
    }

    // Comments
    for (const cRel of wsRels.filter(r => r.type.endsWith('/comments'))) {
      if (!files[cRel.target]) continue;
      const cXml = xml(strFromU8(files[cRel.target]));
      for (const cItem of descendants(cXml, 'comment')) {
        const ref = cItem.attrs['ref']?.toUpperCase();
        const text = extractRichText(child(cItem, 'text')).trim();
        if (ref && text && !mergedInteriorSet.has(ref)) {
          (sheet.comments ||= {})[ref] = { text };
        }
      }
    }

    // Data Validations
    for (const dv of children(child(wsXml, 'dataValidations'), 'dataValidation')) {
      const dvType = dv.attrs['type'];
      if (!dvType || !['list', 'whole', 'decimal', 'textLength', 'date'].includes(dvType)) continue;
      const sqref = (dv.attrs['sqref'] || '').trim();
      if (!sqref) continue;
      const opRaw = dv.attrs['operator'];
      const f1 = child(dv, 'formula1')?.text;
      const f2 = child(dv, 'formula2')?.text;
      const rule: CellValidationRule = {
        type: dvType as CellValidationRule['type'],
        ...(opRaw && XLSX_TO_VALIDATION_OP[opRaw] ? { operator: XLSX_TO_VALIDATION_OP[opRaw] } : {}),
        ...(f1 !== undefined ? { formula1: formatValidationOperand(dvType, f1) } : {}),
        ...(f2 !== undefined ? { formula2: formatValidationOperand(dvType, f2) } : {}),
        ...(dv.attrs['allowBlank'] !== undefined ? { allowBlank: dv.attrs['allowBlank'] === '1' || dv.attrs['allowBlank'] === 'true' } : {}),
        ...(dvType === 'list' ? { showDropdown: true } : {}),
        ...(dv.attrs['errorTitle'] ? { errorTitle: dv.attrs['errorTitle'] } : {}),
        ...(dv.attrs['error'] ? { errorMessage: dv.attrs['error'] } : {}),
      };
      for (const addr of sqref.split(/\s+/)) {
        if (!addr) continue;
        if (++count > XLSX_IMPORT_LIMITS.cells) throw new XlsxImportLimitError('cells');
        (sheet.validations ||= {})[addr.toUpperCase()] = { ...rule };
      }
    }

    // Conditional formatting
    for (const cfBlock of children(wsXml, 'conditionalFormatting')) {
      const range = cfBlock.attrs['sqref'] ? parseA1Range(cfBlock.attrs['sqref']) : undefined;
      if (!range) continue;
      for (const rNode of children(cfBlock, 'cfRule')) {
        const rType = rNode.attrs['type'];
        const dxfId = rNode.attrs['dxfId'] !== undefined ? Number(rNode.attrs['dxfId']) : -1;
        const presetStyle = inferPresetFromBg(parsedStyles.dxfBgColors[dxfId]);
        const formulas = children(rNode, 'formula').map(f => f.text);
        const id = crypto.randomUUID();
        let converted: ConditionalRule | undefined;

        if (rType === 'cellIs') {
          const opMap: Record<string, ConditionalRule['type']> = {
            greaterThan: 'greaterThan',
            lessThan: 'lessThan',
            between: 'between',
            equal: 'equalTo',
          };
          const mapped = opMap[rNode.attrs['operator'] || ''];
          if (mapped) {
            const v1 = Number(formulas[0]);
            const v2 = formulas[1] !== undefined ? Number(formulas[1]) : undefined;
            converted = {
              id,
              range,
              type: mapped,
              ...(Number.isFinite(v1) ? { value1: v1 } : {}),
              ...(v2 !== undefined && Number.isFinite(v2) ? { value2: v2 } : {}),
              presetStyle,
            };
          }
        } else if (rType === 'containsText') {
          const rawF = String(rNode.attrs['text'] ?? formulas[0] ?? '');
          const textVal = rawF.startsWith('"') && rawF.endsWith('"') ? rawF.slice(1, -1) : rawF;
          converted = { id, range, type: 'containsText', textValue: textVal, presetStyle };
        } else if (rType === 'expression' && /COUNTIF\([^,]+,[^)]+\)\s*>\s*1/i.test(formulas[0] || '')) {
          converted = { id, range, type: 'duplicates', presetStyle };
        } else if (rType === 'aboveAverage' && rNode.attrs['aboveAverage'] !== '0') {
          converted = { id, range, type: 'aboveAverage', presetStyle };
        } else if (rType === 'dataBar') {
          const barColor = resolveColorNode(child(child(rNode, 'dataBar'), 'color'), palette) || '#0ea5e9';
          converted = { id, range, type: 'dataBar', dataBarColor: barColor };
        } else if (rType === 'colorScale') {
          const colorNodes = children(child(rNode, 'colorScale'), 'color');
          const first = resolveColorNode(colorNodes[0], palette) || '';
          const preset =
            first === '#F8696B'
              ? 'red-yellow-green'
              : first === '#3B82F6' || first === '#5A8AC6'
                ? 'blue-white-red'
                : 'green-yellow-red';
          converted = { id, range, type: 'colorScale', colorScale: preset };
        } else if (rType === 'iconSet') {
          const isNode = child(rNode, 'iconSet');
          const iconSetStyle: IconSetStyle = String(isNode?.attrs['iconSet'] || '').toLowerCase().includes('arrow')
            ? 'arrows'
            : 'trafficLights';
          converted = { id, range, type: 'iconSet', iconSetStyle };
        }
        if (converted) (sheet.conditionalRules ||= []).push(converted);
      }
    }

    // Structured Tables
    const tables: SheetTable[] = [];
    for (const tRel of wsRels.filter(r => r.type.endsWith('/table'))) {
      if (!files[tRel.target]) continue;
      const tXml = xml(strFromU8(files[tRel.target]));
      const range = tXml.attrs['ref'] ? parseA1Range(tXml.attrs['ref']) : undefined;
      if (!range) continue;
      const cols = children(child(tXml, 'tableColumns'), 'tableColumn').map(c => c.attrs['name'] || '');
      tables.push({
        name: tXml.attrs['name'] || tXml.attrs['displayName'] || 'Tabla',
        columns: cols,
        hasHeaders: tXml.attrs['headerRowCount'] !== '0',
        totalsRow: tXml.attrs['totalsRowCount'] === '1',
        range,
      });
    }
    if (tables.length) sheet.tables = tables;

    if (hiddenColSet.size) sheet.hiddenCols = Array.from(hiddenColSet).sort((a, b) => a - b);
    if (hiddenRowSet.size) sheet.hiddenRows = Array.from(hiddenRowSet).sort((a, b) => a - b);
    const colGroups = buildOutlineGroups(outlineColSet, hiddenColSet);
    if (colGroups) sheet.colGroups = colGroups;
    const rowGroups = buildOutlineGroups(outlineRowSet, hiddenRowSet);
    if (rowGroups) sheet.rowGroups = rowGroups;

    // Embedded Images from Drawings
    const colAxis = new GridAxis(16384, 84, sheet.colWidths);
    const rowAxis = new GridAxis(1048576, 24, sheet.rowHeights);
    for (const dRel of wsRels.filter(r => r.type.endsWith('/drawing'))) {
      if (!files[dRel.target]) continue;
      const drawingXml = xml(strFromU8(files[dRel.target]));
      const drawingRels = getRelations(files, dRel.target);
      for (const anchor of drawingXml.children) {
        const pic = child(anchor, 'pic');
        if (!pic) continue;
        const blip = descendants(pic, 'blip')[0];
        const rEmbed = blip?.attrs['r:embed'];
        if (!rEmbed) continue;
        const imgRel = drawingRels.find(r => r.id === rEmbed);
        const mediaBytes = imgRel && files[imgRel.target];
        if (!mediaBytes || mediaBytes.byteLength > 8 * 1024 * 1024) continue;
        const rawExt = (imgRel.target.split('.').pop() || 'png').toLowerCase();
        const mimeExt = rawExt === 'jpg' ? 'jpeg' : ['png', 'jpeg', 'gif'].includes(rawExt) ? rawExt : '';
        if (!mimeExt) continue;

        const from = child(anchor, 'from');
        const to = child(anchor, 'to');
        const ext = child(anchor, 'ext');
        const fromCol = Number(child(from, 'col')?.text || 0) + Number(child(from, 'colOff')?.text || 0) / (9525 * 84);
        const fromRow = Number(child(from, 'row')?.text || 0) + Number(child(from, 'rowOff')?.text || 0) / (9525 * 24);
        const x = from
          ? colAxis.offset(Number(child(from, 'col')?.text || 0)) + Number(child(from, 'colOff')?.text || 0) / 9525
          : fracIndexToPx(fromCol, colAxis);
        const y = from
          ? rowAxis.offset(Number(child(from, 'row')?.text || 0)) + Number(child(from, 'rowOff')?.text || 0) / 9525
          : fracIndexToPx(fromRow, rowAxis);
        let width = 200;
        let height = 150;
        if (ext && (ext.attrs['cx'] || ext.attrs['cy'])) {
          width = Math.max(24, Number(ext.attrs['cx'] || 0) / 9525);
          height = Math.max(24, Number(ext.attrs['cy'] || 0) / 9525);
        } else if (to) {
          const tx = colAxis.offset(Number(child(to, 'col')?.text || 0)) + Number(child(to, 'colOff')?.text || 0) / 9525;
          const ty = rowAxis.offset(Number(child(to, 'row')?.text || 0)) + Number(child(to, 'rowOff')?.text || 0) / 9525;
          width = Math.max(24, tx - x);
          height = Math.max(24, ty - y);
        }

        const cNvPr = descendants(pic, 'cNvPr')[0];
        const art: FloatingArtwork = {
          id: crypto.randomUUID(),
          kind: 'image',
          itemId: cNvPr?.attrs['name'] || `imagen-${(sheet.artwork?.length || 0) + 1}`,
          imageDataUrl: `data:image/${mimeExt};base64,${uint8ToBase64(mediaBytes)}`,
          x: Math.round(x * 100) / 100,
          y: Math.round(y * 100) / 100,
          width: Math.round(width),
          height: Math.round(height),
        };
        (sheet.artwork ||= []).push(art);
      }
    }

    sheets.push(sheet);
  }

  if (!sheets.length) throw new Error('El archivo no contiene hojas.');

  const meta = xlsxMetadata(safeBuffer);
  importDefinedNames(meta, sheets, names, rewrite);
  const report = importChartMetadata(meta, sheets, names, palette);
  importSparklineMetadata(meta, sheets, names);
  importPivotTableMetadata(meta, sheets, names);
  importDrawingShapes(meta, sheets, names);
  sheets[0].xlsxImportReport = { chartsImported: report.imported, chartsSkipped: report.skipped };
  return sheets;
}

class OoxmlStyleRegistry {
  private readonly customNumFmts: string[] = [];
  private readonly customNumFmtIds = new Map<string, number>();

  private readonly fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/></font>'];
  private readonly fontIds = new Map<string, number>();

  private readonly fills: string[] = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
  ];
  private readonly fillIds = new Map<string, number>();

  private readonly borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  private readonly borderIds = new Map<string, number>();

  private readonly xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private readonly xfIds = new Map<string, number>();

  private readonly dxfs: string[] = [];

  private resolveNumFmtId(s: CellStyle): number {
    let fmt = '';
    const decimal = s.decimals ?? (s.numberFormat === 'currency' ? 2 : 0);
    const fraction = decimal ? '.' + '0'.repeat(Math.min(20, decimal)) : '';
    if (s.numberFormat && s.numberFormat !== 'general') {
      if (s.numberFormat === 'date' || s.numberFormat === 'datetime') {
        fmt = s.xlsxNumberFormat || (s.numberFormat === 'date' ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss');
      } else {
        fmt =
          (s.numberFormat === 'currency' ? '"$"#,##0' : s.numberFormat === 'comma' ? '#,##0' : '0') +
          fraction +
          (s.numberFormat === 'percent' ? '%' : '');
      }
    } else if (s.xlsxNumberFormat) {
      fmt = s.xlsxNumberFormat;
    }
    if (!fmt || fmt === 'General') return 0;
    let id = this.customNumFmtIds.get(fmt);
    if (id === undefined) {
      id = 164 + this.customNumFmts.length;
      this.customNumFmtIds.set(fmt, id);
      this.customNumFmts.push(fmt);
    }
    return id;
  }

  registerCellStyle(s?: CellStyle): number {
    if (!s) return 0;
    const numFmtId = this.resolveNumFmtId(s);

    // Font
    let fontId = 0;
    if (s.fontFamily || s.fontSize || s.bold || s.italic || s.underline || s.textColor) {
      const primaryFont = (s.fontFamily || 'Calibri').split(',')[0].replace(/['"]/g, '').trim() || 'Calibri';
      const fXml = `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${s.underline ? '<u/>' : ''}<sz val="${s.fontSize || 11}"/>${s.textColor ? `<color rgb="${argb(s.textColor)}"/>` : ''}<name val="${escapeXml(primaryFont)}"/></font>`;
      const hit = this.fontIds.get(fXml);
      if (hit !== undefined) {
        fontId = hit;
      } else {
        fontId = this.fonts.length;
        this.fonts.push(fXml);
        this.fontIds.set(fXml, fontId);
      }
    }

    // Fill
    let fillId = 0;
    if (s.bgColor) {
      const fillXml = `<fill><patternFill patternType="solid"><fgColor rgb="${argb(s.bgColor)}"/></patternFill></fill>`;
      const hit = this.fillIds.get(fillXml);
      if (hit !== undefined) {
        fillId = hit;
      } else {
        fillId = this.fills.length;
        this.fills.push(fillXml);
        this.fillIds.set(fillXml, fillId);
      }
    }

    // Border
    let borderId = 0;
    const hasAnyBorder =
      s.border ||
      Boolean(s.borders?.top || s.borders?.right || s.borders?.bottom || s.borders?.left);
    if (hasAnyBorder) {
      const sideXml = (side: 'left' | 'right' | 'top' | 'bottom') => {
        const b = s.borders?.[side] || (s.border ? { style: 'thin' as const, color: '#000000' } : undefined);
        return b ? `<${side} style="${b.style}"><color rgb="${argb(b.color)}"/></${side}>` : `<${side}/>`;
      };
      const bXml = `<border>${sideXml('left')}${sideXml('right')}${sideXml('top')}${sideXml('bottom')}<diagonal/></border>`;
      const hit = this.borderIds.get(bXml);
      if (hit !== undefined) {
        borderId = hit;
      } else {
        borderId = this.borders.length;
        this.borders.push(bXml);
        this.borderIds.set(bXml, borderId);
      }
    }

    // Alignment + Protection
    const alignAttrs: string[] = [];
    if (s.align) alignAttrs.push(`horizontal="${s.align}"`);
    if (s.verticalAlign) alignAttrs.push(`vertical="${s.verticalAlign === 'middle' ? 'center' : s.verticalAlign}"`);
    if (s.wrapText) alignAttrs.push('wrapText="1"');
    if (typeof s.textRotation === 'number' && s.textRotation !== 0) {
      const ooxmlRot = s.textRotation < 0 ? 90 + Math.abs(s.textRotation) : s.textRotation;
      alignAttrs.push(`textRotation="${ooxmlRot}"`);
    }
    const alignXml = alignAttrs.length ? `<alignment ${alignAttrs.join(' ')}/>` : '';
    const protXml = s.locked === false ? '<protection locked="0"/>' : '';

    const xfXml = `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" xfId="0"${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${borderId ? ' applyBorder="1"' : ''}${alignXml ? ' applyAlignment="1"' : ''}${protXml ? ' applyProtection="1"' : ''}>${alignXml}${protXml}</xf>`;
    const hit = this.xfIds.get(xfXml);
    if (hit !== undefined) return hit;
    const idx = this.xfs.length;
    this.xfs.push(xfXml);
    this.xfIds.set(xfXml, idx);
    return idx;
  }

  registerCfPreset(preset?: PresetStyle): number {
    const vis = CF_PRESET_STYLES[preset || 'bad'];
    const fontXml =
      vis.fg || vis.bold
        ? `<font>${vis.bold ? '<b/>' : ''}${vis.fg ? `<color rgb="${argb(vis.fg)}"/>` : ''}</font>`
        : '';
    const fillXml = vis.bg
      ? `<fill><patternFill patternType="solid"><bgColor rgb="${argb(vis.bg)}"/></patternFill></fill>`
      : '';
    const dxfXml = `<dxf>${fontXml}${fillXml}</dxf>`;
    const idx = this.dxfs.length;
    this.dxfs.push(dxfXml);
    return idx;
  }

  toXml(): string {
    const numFmtsXml = this.customNumFmts.length
      ? `<numFmts count="${this.customNumFmts.length}">${this.customNumFmts.map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${escapeXml(code)}"/>`).join('')}</numFmts>`
      : '';
    const dxfsXml = this.dxfs.length ? `<dxfs count="${this.dxfs.length}">${this.dxfs.join('')}</dxfs>` : '<dxfs count="0"/>';
    return (
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
      numFmtsXml +
      `<fonts count="${this.fonts.length}">${this.fonts.join('')}</fonts>` +
      `<fills count="${this.fills.length}">${this.fills.join('')}</fills>` +
      `<borders count="${this.borders.length}">${this.borders.join('')}</borders>` +
      `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
      `<cellXfs count="${this.xfs.length}">${this.xfs.join('')}</cellXfs>` +
      `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
      dxfsXml +
      `</styleSheet>`
    );
  }
}

export async function writeXlsx(sheets: Sheet[]): Promise<Uint8Array> {
  bindWorkbookFormulaContext(sheets);
  const calculation = new WeakMap();

  const files: Record<string, Uint8Array> = {};
  const styles = new OoxmlStyleRegistry();
  const sharedStrings: string[] = [];
  const sharedStringMap = new Map<string, number>();
  const internString = (text: string): number => {
    const hit = sharedStringMap.get(text);
    if (hit !== undefined) return hit;
    const idx = sharedStrings.length;
    sharedStrings.push(text);
    sharedStringMap.set(text, idx);
    return idx;
  };

  const contentTypeOverrides: Array<{ partName: string; contentType: string }> = [
    { partName: '/xl/workbook.xml', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' },
    { partName: '/xl/styles.xml', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml' },
    { partName: '/xl/sharedStrings.xml', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml' },
    { partName: '/docProps/core.xml', contentType: 'application/vnd.openxmlformats-package.core-properties+xml' },
    { partName: '/docProps/app.xml', contentType: 'application/vnd.openxmlformats-officedocument.extended-properties+xml' },
  ];
  const mediaExtensions = new Set<string>();

  const wbRels: string[] = [];
  const wbSheetsXml: string[] = [];
  let nextDrawingIdx = 1;
  let nextMediaIdx = 1;
  let nextCommentIdx = 1;
  let nextTableIdx = 1;

  for (let sheetIdx = 0; sheetIdx < sheets.length; sheetIdx++) {
    const sheet = sheets[sheetIdx];
    const sheetNum = sheetIdx + 1;
    const wsPath = `xl/worksheets/sheet${sheetNum}.xml`;
    const wsRelsPath = `xl/worksheets/_rels/sheet${sheetNum}.xml.rels`;
    const wsRels: string[] = [];
    let wsRelCounter = 1;
    const addWsRel = (type: string, target: string, external = false): string => {
      const id = `rId${wsRelCounter++}`;
      wsRels.push(
        `<Relationship Id="${id}" Type="${type}" Target="${escapeXml(target)}"${external ? ' TargetMode="External"' : ''}/>`,
      );
      return id;
    };

    contentTypeOverrides.push({
      partName: `/${wsPath}`,
      contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
    });

    const wbRelId = `rId${sheetNum}`;
    wbRels.push(
      `<Relationship Id="${wbRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNum}.xml"/>`,
    );
    wbSheetsXml.push(`<sheet name="${escapeXml(sheet.name)}" sheetId="${sheetNum}" r:id="${wbRelId}"/>`);

    // Cell entries map keyed by address
    interface CellXmlEntry {
      col: number;
      row: number;
      address: string;
      styleIdx: number;
      typeAttr?: string;
      formulaXml?: string;
      valueXml?: string;
    }
    const cellMap = new Map<string, CellXmlEntry>();

    const setCell = (
      address: string,
      opts: { styleIdx?: number; typeAttr?: string; formulaXml?: string; valueXml?: string },
    ) => {
      const parsed = parseCellId(address);
      if (!parsed) return;
      const existing = cellMap.get(address);
      cellMap.set(address, {
        col: parsed.col,
        row: parsed.row,
        address,
        styleIdx: opts.styleIdx ?? existing?.styleIdx ?? 0,
        typeAttr: opts.typeAttr,
        formulaXml: opts.formulaXml,
        valueXml: opts.valueXml,
      });
    };

    for (const [address, data] of Object.entries(sheet.data)) {
      const raw = data.raw || '';
      const styleIdx = styles.registerCellStyle(data.style);
      if (!raw && !data.hyperlink) {
        const spill = getCellSpill(address, sheet.data, calculation);
        if (spill && spill.owner !== address) {
          if (data.style) setCell(address, { styleIdx });
          continue;
        }
      }

      const link = sanitizeHyperlink(data.hyperlink);
      if (raw.startsWith('=')) {
        const result = evaluateCellValueCached(address, sheet.data, calculation);
        const matrix = getCellMatrix(address, sheet.data, calculation);
        const origin = parseCellId(address)!;
        const fText = excelFormula(raw.slice(1), true);
        const arrayAttrs = matrix
          ? ` t="array" ref="${address}:${getCellId(origin.col + matrix.cols - 1, origin.row + matrix.rows - 1)}"`
          : '';
        const formulaXml = `<f${arrayAttrs}>${escapeXml(fText)}</f>`;
        let typeAttr: string | undefined;
        let valueXml: string | undefined;
        if (!String(result).startsWith('#')) {
          if (typeof result === 'number' && Number.isFinite(result)) {
            valueXml = `<v>${result}</v>`;
          } else if (typeof result === 'boolean') {
            typeAttr = 'b';
            valueXml = `<v>${result ? 1 : 0}</v>`;
          } else if (result !== undefined && result !== null && result !== '') {
            typeAttr = 'str';
            valueXml = `<v>${escapeXml(String(result))}</v>`;
          }
        }
        setCell(address, { styleIdx, typeAttr, formulaXml, valueXml });

        if (matrix) {
          for (let r = 0; r < matrix.rows; r++) {
            for (let c = 0; c < matrix.cols; c++) {
              if (!r && !c) continue;
              const spillAddr = getCellId(origin.col + c, origin.row + r);
              const val = matrix.get(r, c);
              if (typeof val === 'number' && Number.isFinite(val)) {
                setCell(spillAddr, { valueXml: `<v>${val}</v>` });
              } else if (typeof val === 'boolean') {
                setCell(spillAddr, { typeAttr: 'b', valueXml: `<v>${val ? 1 : 0}</v>` });
              } else if (val !== undefined && val !== null && val !== '') {
                const sIdx = internString(String(val));
                setCell(spillAddr, { typeAttr: 's', valueXml: `<v>${sIdx}</v>` });
              }
            }
          }
        }
      } else if (link) {
        const display = raw || link;
        setCell(address, { styleIdx, typeAttr: 's', valueXml: `<v>${internString(display)}</v>` });
      } else if (data.xlsxType === 'date' && /^\d{4}-\d{2}-\d{2}T/.test(raw) && !Number.isNaN(Date.parse(raw))) {
        setCell(address, { styleIdx, valueXml: `<v>${isoDateToExcelSerial(raw)}</v>` });
      } else if (data.xlsxType === 'text') {
        setCell(address, { styleIdx, typeAttr: 's', valueXml: `<v>${internString(raw)}</v>` });
      } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) && !/^0\d/.test(raw)) {
        setCell(address, { styleIdx, valueXml: `<v>${Number(raw)}</v>` });
      } else if (/^(true|false)$/i.test(raw)) {
        setCell(address, { styleIdx, typeAttr: 'b', valueXml: `<v>${raw.toLowerCase() === 'true' ? 1 : 0}</v>` });
      } else if (raw !== '' || data.style) {
        setCell(
          address,
          raw !== ''
            ? { styleIdx, typeAttr: 's', valueXml: `<v>${internString(raw)}</v>` }
            : { styleIdx },
        );
      }
    }

    // Hyperlinks XML
    const hyperlinkTags: string[] = [];
    for (const [address, data] of Object.entries(sheet.data)) {
      const link = sanitizeHyperlink(data.hyperlink);
      if (!link) continue;
      const rId = addWsRel(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink',
        link,
        true,
      );
      hyperlinkTags.push(`<hyperlink ref="${address}" r:id="${rId}"/>`);
    }

    // Row attributes & grouping by row
    const hiddenRows = new Set(sheet.hiddenRows || []);
    const outlineRows = new Set<number>();
    for (const g of sheet.rowGroups || []) {
      for (let r = g.start; r <= g.end; r++) {
        outlineRows.add(r);
        if (g.collapsed) hiddenRows.add(r);
      }
    }

    const rowsByIndex = new Map<number, CellXmlEntry[]>();
    for (const entry of cellMap.values()) {
      const list = rowsByIndex.get(entry.row);
      if (list) list.push(entry);
      else rowsByIndex.set(entry.row, [entry]);
    }

    const rowIndices = new Set<number>(rowsByIndex.keys());
    for (const rStr of Object.keys(sheet.rowHeights || {})) rowIndices.add(Number(rStr));
    for (const r of hiddenRows) rowIndices.add(r);
    for (const r of outlineRows) rowIndices.add(r);

    const sortedRowIndices = Array.from(rowIndices).sort((a, b) => a - b);
    const rowsXml = sortedRowIndices
      .map(rIdx => {
        const rNum = rIdx + 1;
        const heightPx = sheet.rowHeights?.[rIdx];
        const ht = heightPx !== undefined ? (heightPx * 3) / 4 : hiddenRows.has(rIdx) || outlineRows.has(rIdx) ? 18 : undefined;
        const attrs = [
          `r="${rNum}"`,
          ...(ht !== undefined ? [`ht="${ht}"`, 'customHeight="1"'] : []),
          ...(hiddenRows.has(rIdx) ? ['hidden="1"'] : []),
          ...(outlineRows.has(rIdx) ? ['outlineLevel="1"'] : []),
        ];
        const cells = (rowsByIndex.get(rIdx) || []).sort((a, b) => a.col - b.col);
        const cellsXml = cells
          .map(
            c =>
              `<c r="${c.address}"${c.styleIdx ? ` s="${c.styleIdx}"` : ''}${c.typeAttr ? ` t="${c.typeAttr}"` : ''}>${c.formulaXml || ''}${c.valueXml || ''}</c>`,
          )
          .join('');
        return `<row ${attrs.join(' ')}>${cellsXml}</row>`;
      })
      .join('');

    // Columns
    const hiddenCols = new Set(sheet.hiddenCols || []);
    const outlineCols = new Set<number>();
    for (const g of sheet.colGroups || []) {
      for (let c = g.start; c <= g.end; c++) {
        outlineCols.add(c);
        if (g.collapsed) hiddenCols.add(c);
      }
    }
    const colIndices = new Set<number>();
    for (const cStr of Object.keys(sheet.colWidths || {})) colIndices.add(Number(cStr));
    for (const c of hiddenCols) colIndices.add(c);
    for (const c of outlineCols) colIndices.add(c);

    const colsXml = colIndices.size
      ? `<cols>${Array.from(colIndices)
          .sort((a, b) => a - b)
          .map(cIdx => {
            const widthPx = sheet.colWidths?.[cIdx];
            const width = widthPx !== undefined ? Math.max(1, (widthPx - 5) / 7) : 10;
            return `<col min="${cIdx + 1}" max="${cIdx + 1}" width="${width}"${widthPx !== undefined ? ' customWidth="1"' : ''}${hiddenCols.has(cIdx) ? ' hidden="1"' : ''}${outlineCols.has(cIdx) ? ' outlineLevel="1"' : ''}/>`;
          })
          .join('')}</cols>`
      : '';

    // Merges
    const mergesXml = sheet.merges?.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map(m => `<mergeCell ref="${getCellId(m.startCol, m.startRow)}:${getCellId(m.endCol, m.endRow)}"/>`)
          .join('')}</mergeCells>`
      : '';

    // Conditional formatting
    let cfPriority = 1;
    const cfXml = (sheet.conditionalRules || [])
      .map(rule => {
        const ref = formatA1Range(rule.range);
        if (rule.type === 'greaterThan' || rule.type === 'lessThan' || rule.type === 'equalTo' || rule.type === 'between') {
          const op = rule.type === 'equalTo' ? 'equal' : rule.type;
          const dxfId = styles.registerCfPreset(rule.presetStyle);
          const fTags =
            rule.type === 'between'
              ? `<formula>${rule.value1 ?? 0}</formula><formula>${rule.value2 ?? 0}</formula>`
              : `<formula>${rule.value1 ?? 0}</formula>`;
          return `<conditionalFormatting sqref="${ref}"><cfRule type="cellIs" dxfId="${dxfId}" priority="${cfPriority++}" operator="${op}">${fTags}</cfRule></conditionalFormatting>`;
        }
        if (rule.type === 'containsText' && rule.textValue) {
          const dxfId = styles.registerCfPreset(rule.presetStyle);
          return `<conditionalFormatting sqref="${ref}"><cfRule type="containsText" dxfId="${dxfId}" priority="${cfPriority++}" operator="containsText" text="${escapeXml(rule.textValue)}"><formula>${escapeXml(`"${rule.textValue}"`)}</formula></cfRule></conditionalFormatting>`;
        }
        if (rule.type === 'duplicates') {
          const dxfId = styles.registerCfPreset(rule.presetStyle);
          const minCol = Math.min(rule.range.startCol, rule.range.endCol);
          const maxCol = Math.max(rule.range.startCol, rule.range.endCol);
          const minRow = Math.min(rule.range.startRow, rule.range.endRow);
          const maxRow = Math.max(rule.range.startRow, rule.range.endRow);
          const tl = getCellId(minCol, minRow);
          const absRef = `$${getCellId(minCol, minRow).replace(/(\d+)$/, '$$$1')}:$${getCellId(maxCol, maxRow).replace(/(\d+)$/, '$$$1')}`;
          return `<conditionalFormatting sqref="${ref}"><cfRule type="expression" dxfId="${dxfId}" priority="${cfPriority++}"><formula>${escapeXml(`COUNTIF(${absRef},${tl})>1`)}</formula></cfRule></conditionalFormatting>`;
        }
        if (rule.type === 'aboveAverage') {
          const dxfId = styles.registerCfPreset(rule.presetStyle);
          return `<conditionalFormatting sqref="${ref}"><cfRule type="aboveAverage" dxfId="${dxfId}" priority="${cfPriority++}"/></conditionalFormatting>`;
        }
        if (rule.type === 'dataBar') {
          const barRgb = argb(rule.dataBarColor || '#0ea5e9');
          return `<conditionalFormatting sqref="${ref}"><cfRule type="dataBar" priority="${cfPriority++}"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="${barRgb}"/></dataBar></cfRule></conditionalFormatting>`;
        }
        if (rule.type === 'colorScale') {
          const colors =
            rule.colorScale === 'red-yellow-green'
              ? ['FFF8696B', 'FFFFEB84', 'FF63BE7B']
              : rule.colorScale === 'blue-white-red'
                ? ['FF3B82F6', 'FFFFFFFF', 'FFEF4444']
                : ['FF63BE7B', 'FFFFEB84', 'FFF8696B'];
          return `<conditionalFormatting sqref="${ref}"><cfRule type="colorScale" priority="${cfPriority++}"><colorScale><cfvo type="min"/><cfvo type="percentile" val="50"/><cfvo type="max"/>${colors.map(c => `<color rgb="${c}"/>`).join('')}</colorScale></cfRule></conditionalFormatting>`;
        }
        if (rule.type === 'iconSet') {
          const iconSet = rule.iconSetStyle === 'arrows' ? '3Arrows' : '3TrafficLights';
          return `<conditionalFormatting sqref="${ref}"><cfRule type="iconSet" priority="${cfPriority++}"><iconSet iconSet="${iconSet}"><cfvo type="percent" val="0"/><cfvo type="percent" val="33"/><cfvo type="percent" val="67"/></iconSet></cfRule></conditionalFormatting>`;
        }
        return '';
      })
      .join('');

    // Data Validations
    const dvItems: string[] = [];
    for (const [address, dv] of Object.entries(sheet.validations || {})) {
      if (!dv || dv.type === 'any') continue;
      const attrs = [`type="${dv.type}"`, `sqref="${address}"`];
      if (dv.operator && VALIDATION_TO_XLSX_OP[dv.operator]) {
        attrs.push(`operator="${VALIDATION_TO_XLSX_OP[dv.operator]}"`);
      }
      if (dv.allowBlank !== undefined) attrs.push(`allowBlank="${dv.allowBlank ? 1 : 0}"`);
      if (dv.errorTitle || dv.errorMessage) {
        attrs.push('showErrorMessage="1"');
        if (dv.errorTitle) attrs.push(`errorTitle="${escapeXml(dv.errorTitle)}"`);
        if (dv.errorMessage) attrs.push(`error="${escapeXml(dv.errorMessage)}"`);
      }
      let f1Str = '';
      let f2Str = '';
      if (dv.type === 'list') {
        const f1 = (dv.formula1 || '').trim();
        if (f1) f1Str = f1.startsWith('=') ? f1 : `"${f1}"`;
      } else if (dv.type === 'date') {
        if (dv.formula1) f1Str = String(isoDateToExcelSerial(dv.formula1));
        if (dv.formula2 && (dv.operator === 'between' || dv.operator === 'notBetween')) {
          f2Str = String(isoDateToExcelSerial(dv.formula2));
        }
      } else {
        if (dv.formula1 !== undefined && dv.formula1 !== '') f1Str = String(Number(dv.formula1));
        if (dv.formula2 !== undefined && dv.formula2 !== '' && (dv.operator === 'between' || dv.operator === 'notBetween')) {
          f2Str = String(Number(dv.formula2));
        }
      }
      dvItems.push(
        `<dataValidation ${attrs.join(' ')}>${f1Str ? `<formula1>${escapeXml(f1Str)}</formula1>` : ''}${f2Str ? `<formula2>${escapeXml(f2Str)}</formula2>` : ''}</dataValidation>`,
      );
    }
    const dvXml = dvItems.length ? `<dataValidations count="${dvItems.length}">${dvItems.join('')}</dataValidations>` : '';

    // Comments
    const commentEntries = Object.entries(sheet.comments || {}).filter(([, c]) => Boolean(c?.text));
    if (commentEntries.length) {
      const cIdx = nextCommentIdx++;
      const cPath = `xl/comments${cIdx}.xml`;
      addWsRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments', `../comments${cIdx}.xml`);
      contentTypeOverrides.push({
        partName: `/${cPath}`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml',
      });
      files[cPath] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
          `<authors><author>Weave</author></authors>` +
          `<commentList>${commentEntries
            .map(([addr, c]) => `<comment ref="${addr}" authorId="0"><text><r><t>${escapeXml(c.text)}</t></r></text></comment>`)
            .join('')}</commentList></comments>`,
      );
    }

    // Structured Tables
    const tablePartIds: string[] = [];
    for (const tbl of sheet.tables || []) {
      const tIdx = nextTableIdx++;
      const tPath = `xl/tables/table${tIdx}.xml`;
      const tRelId = addWsRel('http://schemas.openxmlformats.org/officeDocument/2006/relationships/table', `../tables/table${tIdx}.xml`);
      tablePartIds.push(tRelId);
      contentTypeOverrides.push({
        partName: `/${tPath}`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml',
      });
      const tRef = formatA1Range(tbl.range);
      files[tPath] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="${tIdx}" name="${escapeXml(tbl.name)}" displayName="${escapeXml(tbl.name)}" ref="${tRef}" headerRowCount="${tbl.hasHeaders ? 1 : 0}" totalsRowCount="${tbl.totalsRow ? 1 : 0}">` +
          `<tableColumns count="${tbl.columns.length}">${tbl.columns.map((col, i) => `<tableColumn id="${i + 1}" name="${escapeXml(col)}"/>`).join('')}</tableColumns>` +
          `<tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/>` +
          `</table>`,
      );
    }
    const tablePartsXml = tablePartIds.length
      ? `<tableParts count="${tablePartIds.length}">${tablePartIds.map(id => `<tablePart r:id="${id}"/>`).join('')}</tableParts>`
      : '';

    // Images (DrawingML)
    const imageArt = (sheet.artwork || []).filter(art => art.kind === 'image' && art.imageDataUrl);
    let drawingXmlTag = '';
    if (imageArt.length) {
      const dIdx = nextDrawingIdx++;
      const drawingPath = `xl/drawings/drawing${dIdx}.xml`;
      const drawingRelsPath = `xl/drawings/_rels/drawing${dIdx}.xml.rels`;
      const dRelId = addWsRel(
        'http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing',
        `../drawings/drawing${dIdx}.xml`,
      );
      drawingXmlTag = `<drawing r:id="${dRelId}"/>`;
      contentTypeOverrides.push({
        partName: `/${drawingPath}`,
        contentType: 'application/vnd.openxmlformats-officedocument.drawing+xml',
      });

      const colAxis = new GridAxis(16384, 84, sheet.colWidths);
      const rowAxis = new GridAxis(1048576, 24, sheet.rowHeights);
      const dRels: string[] = [];
      const anchors: string[] = [];
      let picId = 1;

      for (const art of imageArt) {
        const match = art.imageDataUrl!.match(/^data:image\/(png|jpeg|jpg|gif);base64,([A-Za-z0-9+/=]+)$/i);
        if (!match) continue;
        const ext = match[1].toLowerCase() === 'jpg' ? 'jpeg' : match[1].toLowerCase();
        mediaExtensions.add(ext);
        const mIdx = nextMediaIdx++;
        const mediaPath = `xl/media/image${mIdx}.${ext}`;
        files[mediaPath] = base64ToUint8Array(match[2]);
        const rId = `rId${picId}`;
        dRels.push(
          `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image${mIdx}.${ext}"/>`,
        );

        const fracCol = pxToFracIndex(art.x, colAxis);
        const fracRow = pxToFracIndex(art.y, rowAxis);
        const colIdx = Math.floor(fracCol);
        const rowIdx = Math.floor(fracRow);
        const colOff = Math.round((art.x - colAxis.offset(colIdx)) * 9525);
        const rowOff = Math.round((art.y - rowAxis.offset(rowIdx)) * 9525);
        const cx = Math.round(Math.max(24, art.width) * 9525);
        const cy = Math.round(Math.max(24, art.height) * 9525);

        anchors.push(
          `<xdr:oneCellAnchor>` +
            `<xdr:from><xdr:col>${colIdx}</xdr:col><xdr:colOff>${colOff}</xdr:colOff><xdr:row>${rowIdx}</xdr:row><xdr:rowOff>${rowOff}</xdr:rowOff></xdr:from>` +
            `<xdr:ext cx="${cx}" cy="${cy}"/>` +
            `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${picId++}" name="${escapeXml(art.itemId || `image${mIdx}`)}"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>` +
            `<xdr:clientData/>` +
            `</xdr:oneCellAnchor>`,
        );
      }

      files[drawingPath] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
          `${anchors.join('')}</xdr:wsDr>`,
      );
      files[drawingRelsPath] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${dRels.join('')}</Relationships>`,
      );
    }

    // AutoFilter
    let autoFilterXml = '';
    if (sheet.filtersEnabled) {
      let minCol = 0;
      let maxCol = 0;
      let maxRow = 0;
      let hasData = false;
      for (const id of Object.keys(sheet.data)) {
        const parsed = parseCellId(id);
        if (!parsed) continue;
        if (!hasData) {
          minCol = maxCol = parsed.col;
          maxRow = parsed.row;
          hasData = true;
        } else {
          minCol = Math.min(minCol, parsed.col);
          maxCol = Math.max(maxCol, parsed.col);
          maxRow = Math.max(maxRow, parsed.row);
        }
      }
      autoFilterXml = `<autoFilter ref="${formatA1Range({ startCol: minCol, startRow: 0, endCol: maxCol, endRow: maxRow })}"/>`;
    }

    const sheetPrInner = [
      sheet.tabColor ? `<tabColor rgb="${argb(sheet.tabColor)}"/>` : '',
      outlineRows.size || outlineCols.size ? '<outlinePr summaryBelow="1" summaryRight="1"/>' : '',
    ]
      .filter(Boolean)
      .join('');
    const sheetPrXml = sheetPrInner ? `<sheetPr>${sheetPrInner}</sheetPr>` : '';
    const protXml = sheet.protected ? '<sheetProtection sheet="1" objects="0" scenarios="0" selectLockedCells="0" selectUnlockedCells="0"/>' : '';
    const hlBlock = hyperlinkTags.length ? `<hyperlinks>${hyperlinkTags.join('')}</hyperlinks>` : '';

    // Always disable frozen worksheet views on export (contract verified by tests)
    const wsXmlText =
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      sheetPrXml +
      `<sheetViews><sheetView workbookViewId="0"/></sheetViews>` +
      `<sheetFormatPr defaultRowHeight="15"/>` +
      colsXml +
      `<sheetData>${rowsXml}</sheetData>` +
      protXml +
      autoFilterXml +
      mergesXml +
      cfXml +
      dvXml +
      hlBlock +
      drawingXmlTag +
      tablePartsXml +
      `</worksheet>`;

    files[wsPath] = strToU8(wsXmlText);
    if (wsRels.length) {
      files[wsRelsPath] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wsRels.join('')}</Relationships>`,
      );
    }
  }

  // Workbook + Defined Names
  const stylesRelId = `rId${sheets.length + 1}`;
  const sstRelId = `rId${sheets.length + 2}`;
  wbRels.push(
    `<Relationship Id="${stylesRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    `<Relationship Id="${sstRelId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
  );

  const names = sheets.flatMap((sheet, index) => [
    ...Object.entries(sheet.workbookNames || {}).map(([name, range]) => ({
      name,
      range,
      scope: undefined as number | undefined,
    })),
    ...Object.entries(sheet.definedNames || {}).map(([name, range]) => ({
      name,
      range,
      scope: index as number | undefined,
    })),
  ]);
  const definedNamesXml = names.length
    ? `<definedNames>${names
        .map(
          n =>
            `<definedName name="${escapeXml(n.name)}"${n.scope === undefined ? '' : ` localSheetId="${n.scope}"`}>${escapeXml(excelFormula(n.range.replace(/^=/, ''), true))}</definedName>`,
        )
        .join('')}</definedNames>`
    : '';

  files['xl/workbook.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
      `<sheets>${wbSheetsXml.join('')}</sheets>` +
      definedNamesXml +
      `<calcPr calcId="191029" fullCalcOnLoad="1"/>` +
      `</workbook>`,
  );
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wbRels.join('')}</Relationships>`,
  );
  files['xl/styles.xml'] = strToU8(styles.toXml());
  files['xl/sharedStrings.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">` +
      `${sharedStrings.map(s => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`).join('')}</sst>`,
  );

  files['_rels/.rels'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
      `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
      `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>` +
      `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>` +
      `</Relationships>`,
  );
  files['docProps/core.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Weave</dc:creator></cp:coreProperties>`,
  );
  files['docProps/app.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Weave</Application></Properties>`,
  );

  const mediaDefaults = Array.from(mediaExtensions).map(
    ext => `<Default Extension="${ext}" ContentType="image/${ext}"/>`,
  );
  files['[Content_Types].xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
      `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
      `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
      `<Default Extension="xml" ContentType="application/xml"/>` +
      mediaDefaults.join('') +
      contentTypeOverrides.map(o => `<Override PartName="${o.partName}" ContentType="${o.contentType}"/>`).join('') +
      `</Types>`,
  );

  if (sheets.some(s => Boolean(s.charts?.length))) exportChartMetadata(files, sheets);
  if (sheets.some(s => Boolean(s.artwork?.some(a => a.kind === 'shape')))) exportDrawingShapes(files, sheets);
  if (sheets.some(s => Boolean(s.sparklines && Object.keys(s.sparklines).length))) exportSparklineMetadata(files, sheets);
  if (sheets.some(s => Boolean(s.pivotTables?.length))) exportPivotTableMetadata(files, sheets);
  if (sheets.some(s => Boolean(s.rowGroups?.length || s.colGroups?.length))) exportOutlineProperties(files, sheets);

  return zipSync(files);
}
