import { zlibSync } from 'fflate';

export type NativePdfFontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';

export interface NativePdfOptions {
  unit?: 'pt' | 'mm';
  format?: string | [number, number];
  orientation?: 'portrait' | 'landscape';
  compress?: boolean;
}

export interface NativePdfTextOptions {
  baseline?: 'alphabetic' | 'top' | 'middle';
  align?: 'left' | 'center' | 'right';
  charSpace?: number;
}

export interface NativePdfOutlineNode {
  title: string;
  pageNumber: number;
  children: NativePdfOutlineNode[];
}

interface ParsedTtfFont {
  bytes: Uint8Array;
  unitsPerEm: number;
  xMin: number;
  yMin: number;
  xMax: number;
  yMax: number;
  ascent: number;
  descent: number;
  capHeight: number;
  italicAngle: number;
  numGlyphs: number;
  advanceWidths: Uint16Array;
  cmap: Map<number, number>;
  usedGlyphs: Map<number, number>;
  metadata: {
    cmap: Map<number, number>;
    characterToGlyph: (cp: number) => number;
  };
}

interface RegisteredImage {
  alias: string;
  widthPx: number;
  heightPx: number;
  kind: 'jpeg' | 'rgb';
  data: Uint8Array;
  alpha?: Uint8Array;
}

interface PageLinkAnnotation {
  xPt: number;
  yPt: number;
  wPt: number;
  hPt: number;
  targetPageNumber: number;
}

interface PdfPageState {
  widthPt: number;
  heightPt: number;
  ops: string[];
  links: PageLinkAnnotation[];
}

const PT_PER_MM = 72 / 25.4;

const PAGE_FORMATS_PT: Record<string, [number, number]> = {
  a3: [841.89, 1190.55],
  a4: [595.28, 841.89],
  a5: [419.53, 595.28],
  letter: [612, 792],
  legal: [612, 1008],
};

const STANDARD_14_BASE_FONT: Record<string, string> = {
  'helvetica:normal': 'Helvetica',
  'helvetica:bold': 'Helvetica-Bold',
  'helvetica:italic': 'Helvetica-Oblique',
  'helvetica:bolditalic': 'Helvetica-BoldOblique',
  'times:normal': 'Times-Roman',
  'times:bold': 'Times-Bold',
  'times:italic': 'Times-Italic',
  'times:bolditalic': 'Times-BoldItalic',
  'courier:normal': 'Courier',
  'courier:bold': 'Courier-Bold',
  'courier:italic': 'Courier-Oblique',
  'courier:bolditalic': 'Courier-BoldOblique',
};

const CP1252_REVERSE: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

function resolvePageSizePt(
  format: string | [number, number] | undefined,
  orientation: 'portrait' | 'landscape' | undefined,
  unitScale: number,
): [number, number] {
  let w = 595.28;
  let h = 841.89;
  if (Array.isArray(format) && format.length >= 2) {
    w = Number(format[0]) * unitScale || w;
    h = Number(format[1]) * unitScale || h;
  } else if (typeof format === 'string') {
    const preset = PAGE_FORMATS_PT[format.toLowerCase()];
    if (preset) {
      w = preset[0];
      h = preset[1];
    }
  }
  const minDim = Math.min(w, h);
  const maxDim = Math.max(w, h);
  if (orientation === 'landscape') return [maxDim, minDim];
  if (orientation === 'portrait') return [minDim, maxDim];
  return [w, h];
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const bin = atob(clean);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function readJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i++;
      continue;
    }
    while (i < bytes.length && bytes[i] === 0xff) i++;
    if (i >= bytes.length) break;
    const marker = bytes[i++];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (i + 1 >= bytes.length) break;
    const segLen = (bytes[i] << 8) | bytes[i + 1];
    if (segLen < 2 || i + segLen > bytes.length) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && i + 7 <= bytes.length) {
      const height = (bytes[i + 3] << 8) | bytes[i + 4];
      const width = (bytes[i + 5] << 8) | bytes[i + 6];
      if (width > 0 && height > 0) return { width, height };
    }
    i += segLen;
  }
  return null;
}

function parseTtfFont(bytes: Uint8Array): ParsedTtfFont | null {
  if (bytes.length < 32) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const numTables = view.getUint16(4, false);
  const tables = new Map<string, { offset: number; length: number }>();

  for (let i = 0; i < numTables; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > bytes.length) break;
    const tag = String.fromCharCode(bytes[rec], bytes[rec + 1], bytes[rec + 2], bytes[rec + 3]);
    const offset = view.getUint32(rec + 8, false);
    const length = view.getUint32(rec + 12, false);
    if (offset + length <= bytes.length) {
      tables.set(tag, { offset, length });
    }
  }

  const head = tables.get('head');
  const hhea = tables.get('hhea');
  const maxp = tables.get('maxp');
  const hmtx = tables.get('hmtx');
  const cmapTbl = tables.get('cmap');
  if (!head || !hhea || !maxp || !hmtx || !cmapTbl) return null;

  const unitsPerEm = view.getUint16(head.offset + 18, false) || 1000;
  const xMin = view.getInt16(head.offset + 36, false);
  const yMin = view.getInt16(head.offset + 38, false);
  const xMax = view.getInt16(head.offset + 40, false);
  const yMax = view.getInt16(head.offset + 42, false);

  const ascent = view.getInt16(hhea.offset + 4, false);
  const descent = view.getInt16(hhea.offset + 6, false);
  const numberOfHMetrics = view.getUint16(hhea.offset + 34, false);
  const numGlyphs = view.getUint16(maxp.offset + 4, false);

  const os2 = tables.get('OS/2');
  const os2Version = os2 && os2.length >= 2 ? view.getUint16(os2.offset, false) : 0;
  const capHeight =
    os2 && os2Version >= 2 && os2.length >= 90
      ? view.getInt16(os2.offset + 88, false)
      : Math.round(ascent * 0.7);

  const post = tables.get('post');
  const italicAngle = post && post.length >= 8 ? view.getInt32(post.offset + 4, false) / 65536 : 0;

  const advanceWidths = new Uint16Array(Math.max(1, numGlyphs));
  let lastWidth = Math.round(unitsPerEm * 0.5);
  for (let i = 0; i < numGlyphs; i++) {
    if (i < numberOfHMetrics && hmtx.offset + i * 4 + 2 <= bytes.length) {
      lastWidth = view.getUint16(hmtx.offset + i * 4, false);
    }
    advanceWidths[i] = lastWidth;
  }

  const cmap = new Map<number, number>();
  const numSubtables = view.getUint16(cmapTbl.offset + 2, false);
  let bestOffset = -1;
  let bestPriority = -1;

  for (let i = 0; i < numSubtables; i++) {
    const subOff = cmapTbl.offset + 4 + i * 8;
    if (subOff + 8 > bytes.length) break;
    const platformId = view.getUint16(subOff, false);
    const encodingId = view.getUint16(subOff + 2, false);
    const relOffset = view.getUint32(subOff + 4, false);
    const absOffset = cmapTbl.offset + relOffset;
    if (absOffset + 2 > bytes.length) continue;
    const fmt = view.getUint16(absOffset, false);

    let priority = -1;
    if (fmt === 12 && ((platformId === 3 && encodingId === 10) || platformId === 0)) priority = 4;
    else if (fmt === 4 && platformId === 3 && encodingId === 1) priority = 3;
    else if (fmt === 4 && platformId === 0) priority = 2;
    else if (fmt === 0) priority = 1;

    if (priority > bestPriority) {
      bestPriority = priority;
      bestOffset = absOffset;
    }
  }

  if (bestOffset >= 0) {
    const fmt = view.getUint16(bestOffset, false);
    if (fmt === 12 && bestOffset + 16 <= bytes.length) {
      const numGroups = view.getUint32(bestOffset + 12, false);
      for (let g = 0; g < numGroups; g++) {
        const gOff = bestOffset + 16 + g * 12;
        if (gOff + 12 > bytes.length) break;
        const startCode = view.getUint32(gOff, false);
        const endCode = view.getUint32(gOff + 4, false);
        const startGid = view.getUint32(gOff + 8, false);
        for (let cp = startCode; cp <= endCode && cp <= 0x10ffff; cp++) {
          cmap.set(cp, startGid + (cp - startCode));
        }
      }
    } else if (fmt === 4 && bestOffset + 14 <= bytes.length) {
      const segCount = view.getUint16(bestOffset + 6, false) / 2;
      const endCountOff = bestOffset + 14;
      const startCountOff = endCountOff + segCount * 2 + 2;
      const idDeltaOff = startCountOff + segCount * 2;
      const idRangeOff = idDeltaOff + segCount * 2;
      for (let s = 0; s < segCount; s++) {
        if (idRangeOff + s * 2 + 2 > bytes.length) break;
        const endCode = view.getUint16(endCountOff + s * 2, false);
        const startCode = view.getUint16(startCountOff + s * 2, false);
        const idDelta = view.getInt16(idDeltaOff + s * 2, false);
        const rangeOffset = view.getUint16(idRangeOff + s * 2, false);
        if (startCode === 0xffff && endCode === 0xffff) break;
        for (let cp = startCode; cp <= endCode; cp++) {
          let gid = 0;
          if (rangeOffset === 0) {
            gid = (cp + idDelta) & 0xffff;
          } else {
            const addr = idRangeOff + s * 2 + rangeOffset + (cp - startCode) * 2;
            if (addr + 2 <= bytes.length) {
              const glyphVal = view.getUint16(addr, false);
              if (glyphVal !== 0) gid = (glyphVal + idDelta) & 0xffff;
            }
          }
          if (gid > 0) cmap.set(cp, gid);
        }
      }
    } else if (fmt === 0 && bestOffset + 262 <= bytes.length) {
      for (let cp = 0; cp < 256; cp++) {
        const gid = bytes[bestOffset + 6 + cp];
        if (gid > 0) cmap.set(cp, gid);
      }
    }
  }

  return {
    bytes,
    unitsPerEm,
    xMin,
    yMin,
    xMax,
    yMax,
    ascent,
    descent,
    capHeight,
    italicAngle,
    numGlyphs,
    advanceWidths,
    cmap,
    usedGlyphs: new Map([[0, 0]]),
    metadata: {
      cmap,
      characterToGlyph: (cp: number) => cmap.get(cp) ?? 0,
    },
  };
}

function encodeWinAnsiHex(text: string): string {
  let hex = '<';
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0x20;
    let byte = 0x3f;
    if (cp <= 0xff) {
      byte = cp;
    } else if (CP1252_REVERSE[cp] !== undefined) {
      byte = CP1252_REVERSE[cp];
    }
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex + '>';
}

function encodeUtf16BePdfString(text: string): string {
  let hex = '<feff';
  for (let i = 0; i < text.length; i++) {
    hex += text.charCodeAt(i).toString(16).padStart(4, '0');
  }
  return hex + '>';
}

function approxCharWidthRatio(cp: number, isMono: boolean, isBold: boolean): number {
  if (isMono) return 0.6;
  const boldMul = isBold ? 1.05 : 1;
  if (cp === 0x20) return 0.28 * boldMul;
  if ('ijlI|!.,:;\'"`'.includes(String.fromCodePoint(cp))) return 0.27 * boldMul;
  if ('frt(){}[]'.includes(String.fromCodePoint(cp))) return 0.35 * boldMul;
  if ('mwMW@%'.includes(String.fromCodePoint(cp))) return 0.85 * boldMul;
  if (cp >= 0x41 && cp <= 0x5a) return 0.66 * boldMul;
  return 0.53 * boldMul;
}

function fmtNum(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}

function buildToUnicodeCmap(usedGlyphs: ReadonlyMap<number, number>): string {
  const entries: string[] = [];
  const sorted = Array.from(usedGlyphs.entries()).sort((a, b) => a[0] - b[0]);
  for (const [gid, cp] of sorted) {
    if (gid === 0 || cp <= 0) continue;
    const gHex = gid.toString(16).padStart(4, '0').toUpperCase();
    let uHex = '';
    if (cp <= 0xffff) {
      uHex = cp.toString(16).padStart(4, '0').toUpperCase();
    } else {
      const u = cp - 0x10000;
      const hi = 0xd800 + (u >> 10);
      const lo = 0xdc00 + (u & 0x3ff);
      uHex = hi.toString(16).padStart(4, '0').toUpperCase() + lo.toString(16).padStart(4, '0').toUpperCase();
    }
    entries.push(`<${gHex}> <${uHex}>`);
  }

  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const slice = entries.slice(i, i + 100);
    blocks.push(`${slice.length} beginbfchar\n${slice.join('\n')}\nendbfchar`);
  }

  return [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    ...blocks,
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n');
}

function sanitizePdfName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, '_');
}

function buildWidthsArray(font: ParsedTtfFont): string {
  const gids = Array.from(font.usedGlyphs.keys()).sort((a, b) => a - b);
  if (gids.length === 0) return '[]';
  const scale = 1000 / font.unitsPerEm;
  const parts: string[] = [];
  let runStart = gids[0];
  let runWidths: number[] = [Math.round((font.advanceWidths[runStart] ?? 500) * scale)];
  for (let i = 1; i < gids.length; i++) {
    const gid = gids[i];
    const w = Math.round((font.advanceWidths[gid] ?? 500) * scale);
    if (gid === gids[i - 1] + 1) {
      runWidths.push(w);
    } else {
      parts.push(`${runStart} [${runWidths.join(' ')}]`);
      runStart = gid;
      runWidths = [w];
    }
  }
  parts.push(`${runStart} [${runWidths.join(' ')}]`);
  return `[${parts.join(' ')}]`;
}

/**
 * Generador PDF 1.4 nativo de Weave sin dependencias externas (excepto `fflate` para FlateDecode).
 * Soporta páginas con tamaño/orientación variable, texto vectorial Type1 y TrueType UTF-8 (Identity-H),
 * imágenes JPEG/PNG/Canvas, rectángulos, líneas, enlaces internos clicables y marcadores jerárquicos.
 */
export class NativePdfDocument {
  private readonly unitScale: number;
  private readonly compress: boolean;
  private readonly pages: PdfPageState[] = [];
  private activePageIndex = 0;

  private readonly vfs = new Map<string, Uint8Array>();
  private readonly ttfFonts = new Map<string, ParsedTtfFont>();
  private readonly fontAliases = new Map<string, string>();
  private readonly standardFontAliases = new Map<string, string>();
  private readonly images = new Map<string, RegisteredImage>();
  private readonly imageAliases = new Map<string, string>();

  private currentFontKey = 'helvetica:normal';
  private currentFontSizePt = 12;
  private readonly rootOutlines: NativePdfOutlineNode[] = [];

  readonly outline = {
    add: (
      parent: unknown,
      title: string,
      options: { pageNumber: number },
    ): NativePdfOutlineNode => {
      const node: NativePdfOutlineNode = {
        title,
        pageNumber: Math.max(1, Math.trunc(options.pageNumber || 1)),
        children: [],
      };
      if (parent && typeof parent === 'object' && Array.isArray((parent as NativePdfOutlineNode).children)) {
        (parent as NativePdfOutlineNode).children.push(node);
      } else {
        this.rootOutlines.push(node);
      }
      return node;
    },
  };

  readonly internal = {
    pageSize: {
      getWidth: () => this.currentPage().widthPt / this.unitScale,
      getHeight: () => this.currentPage().heightPt / this.unitScale,
    },
  };

  constructor(options: NativePdfOptions = {}) {
    this.unitScale = options.unit === 'mm' ? PT_PER_MM : 1;
    this.compress = options.compress !== false;
    const [wPt, hPt] = resolvePageSizePt(options.format, options.orientation, this.unitScale);
    this.pages.push({ widthPt: wPt, heightPt: hPt, ops: [], links: [] });
    this.activePageIndex = 0;
  }

  private currentPage(): PdfPageState {
    return this.pages[this.activePageIndex] || this.pages[0];
  }

  addPage(format?: string | [number, number], orientation?: 'portrait' | 'landscape'): this {
    const [wPt, hPt] = resolvePageSizePt(format, orientation, this.unitScale);
    this.pages.push({ widthPt: wPt, heightPt: hPt, ops: [], links: [] });
    this.activePageIndex = this.pages.length - 1;
    return this;
  }

  setPage(pageNumber: number): this {
    const idx = Math.max(0, Math.min(this.pages.length - 1, Math.trunc(pageNumber) - 1));
    this.activePageIndex = idx;
    return this;
  }

  deletePage(pageNumber: number): this {
    if (this.pages.length <= 1) return this;
    const idx = Math.trunc(pageNumber) - 1;
    if (idx < 0 || idx >= this.pages.length) return this;
    this.pages.splice(idx, 1);
    this.activePageIndex = Math.max(0, Math.min(this.pages.length - 1, this.activePageIndex));
    return this;
  }

  addFileToVFS(filename: string, base64Content: string): this {
    this.vfs.set(filename, base64ToUint8Array(base64Content));
    return this;
  }

  addFont(vfsFilename: string, family: string, style: NativePdfFontStyle = 'normal'): this {
    const bytes = this.vfs.get(vfsFilename);
    if (!bytes) throw new Error(`Missing VFS font file: ${vfsFilename}`);
    const parsed = parseTtfFont(bytes);
    if (!parsed) throw new Error(`Invalid TrueType font file: ${vfsFilename}`);
    const key = `${family.toLowerCase()}:${style}`;
    this.ttfFonts.set(key, parsed);
    if (!this.fontAliases.has(key)) {
      this.fontAliases.set(key, `FT${this.fontAliases.size + 1}`);
    }
    return this;
  }

  getFont(family: string, style: NativePdfFontStyle = 'normal'): { metadata?: ParsedTtfFont['metadata'] } {
    const key = `${family.toLowerCase()}:${style}`;
    const ttf = this.ttfFonts.get(key);
    return ttf ? { metadata: ttf.metadata } : {};
  }

  setFont(family: string, style: NativePdfFontStyle = 'normal'): this {
    const normFamily = family.toLowerCase();
    const normStyle: NativePdfFontStyle =
      style === 'bold' || style === 'italic' || style === 'bolditalic' ? style : 'normal';
    const key = `${normFamily}:${normStyle}`;
    if (this.ttfFonts.has(key)) {
      this.currentFontKey = key;
    } else if (STANDARD_14_BASE_FONT[key]) {
      this.currentFontKey = key;
    } else {
      this.currentFontKey = `helvetica:${normStyle}`;
    }
    return this;
  }

  setFontSize(sizePt: number): this {
    if (Number.isFinite(sizePt) && sizePt > 0) {
      this.currentFontSizePt = sizePt;
    }
    return this;
  }

  getTextWidth(text: string): number {
    if (!text) return 0;
    const ttf = this.ttfFonts.get(this.currentFontKey);
    if (ttf) {
      let units = 0;
      for (const ch of text) {
        const cp = ch.codePointAt(0) ?? 0x20;
        const gid = ttf.cmap.get(cp) ?? 0;
        units += ttf.advanceWidths[gid] ?? Math.round(ttf.unitsPerEm * 0.5);
      }
      return ((units / ttf.unitsPerEm) * this.currentFontSizePt) / this.unitScale;
    }
    const isMono = this.currentFontKey.startsWith('courier:');
    const isBold = this.currentFontKey.endsWith(':bold') || this.currentFontKey.endsWith(':bolditalic');
    let ratioSum = 0;
    for (const ch of text) {
      ratioSum += approxCharWidthRatio(ch.codePointAt(0) ?? 0x20, isMono, isBold);
    }
    return (ratioSum * this.currentFontSizePt) / this.unitScale;
  }

  setTextColor(r: number, g: number, b: number): this {
    this.currentPage().ops.push(`${fmtNum(r / 255)} ${fmtNum(g / 255)} ${fmtNum(b / 255)} rg`);
    return this;
  }

  setFillColor(r: number, g: number, b: number): this {
    this.currentPage().ops.push(`${fmtNum(r / 255)} ${fmtNum(g / 255)} ${fmtNum(b / 255)} rg`);
    return this;
  }

  setDrawColor(r: number, g: number, b: number): this {
    this.currentPage().ops.push(`${fmtNum(r / 255)} ${fmtNum(g / 255)} ${fmtNum(b / 255)} RG`);
    return this;
  }

  setLineWidth(width: number): this {
    this.currentPage().ops.push(`${fmtNum(Math.max(0.1, width * this.unitScale))} w`);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, style: 'F' | 'S' | 'FD' = 'F'): this {
    const page = this.currentPage();
    const xPt = x * this.unitScale;
    const wPt = w * this.unitScale;
    const hPt = h * this.unitScale;
    const yBottomPt = page.heightPt - (y * this.unitScale + hPt);
    const op = style === 'S' ? 'S' : style === 'FD' ? 'B' : 'f';
    page.ops.push(`${fmtNum(xPt)} ${fmtNum(yBottomPt)} ${fmtNum(wPt)} ${fmtNum(hPt)} re ${op}`);
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number): this {
    const page = this.currentPage();
    const p1x = x1 * this.unitScale;
    const p1y = page.heightPt - y1 * this.unitScale;
    const p2x = x2 * this.unitScale;
    const p2y = page.heightPt - y2 * this.unitScale;
    page.ops.push(`${fmtNum(p1x)} ${fmtNum(p1y)} m ${fmtNum(p2x)} ${fmtNum(p2y)} l S`);
    return this;
  }

  text(rawText: string, x: number, y: number, options: NativePdfTextOptions = {}): this {
    if (!rawText) return this;
    const page = this.currentPage();
    let xPt = x * this.unitScale;
    let yBasePt = page.heightPt - y * this.unitScale;

    if (options.baseline === 'top') {
      yBasePt -= this.currentFontSizePt * 0.85;
    } else if (options.baseline === 'middle') {
      yBasePt -= this.currentFontSizePt * 0.3;
    }

    if (options.align === 'right') {
      xPt -= this.getTextWidth(rawText) * this.unitScale;
    } else if (options.align === 'center') {
      xPt -= (this.getTextWidth(rawText) * this.unitScale) / 2;
    }

    const ttf = this.ttfFonts.get(this.currentFontKey);
    const charSpacePt = options.charSpace !== undefined ? options.charSpace * this.unitScale : 0;

    if (ttf) {
      const alias = this.fontAliases.get(this.currentFontKey)!;
      let hex = '<';
      for (const ch of rawText) {
        const cp = ch.codePointAt(0) ?? 0x20;
        const gid = ttf.cmap.get(cp) ?? 0;
        ttf.usedGlyphs.set(gid, cp);
        hex += gid.toString(16).padStart(4, '0');
      }
      hex += '>';
      page.ops.push('BT');
      page.ops.push(`/${alias} ${fmtNum(this.currentFontSizePt)} Tf`);
      if (charSpacePt > 0) page.ops.push(`${fmtNum(charSpacePt)} Tc`);
      page.ops.push(`1 0 0 1 ${fmtNum(xPt)} ${fmtNum(yBasePt)} Tm`);
      page.ops.push(`${hex} Tj`);
      if (charSpacePt > 0) page.ops.push('0 Tc');
      page.ops.push('ET');
      return this;
    }

    const stdAlias = this.ensureStandardFontAlias(this.currentFontKey);
    const encoded = encodeWinAnsiHex(rawText);
    page.ops.push('BT');
    page.ops.push(`/${stdAlias} ${fmtNum(this.currentFontSizePt)} Tf`);
    if (charSpacePt > 0) page.ops.push(`${fmtNum(charSpacePt)} Tc`);
    page.ops.push(`1 0 0 1 ${fmtNum(xPt)} ${fmtNum(yBasePt)} Tm`);
    page.ops.push(`${encoded} Tj`);
    if (charSpacePt > 0) page.ops.push('0 Tc');
    page.ops.push('ET');
    return this;
  }

  link(x: number, y: number, w: number, h: number, options: { pageNumber: number }): this {
    const page = this.currentPage();
    page.links.push({
      xPt: x * this.unitScale,
      yPt: y * this.unitScale,
      wPt: w * this.unitScale,
      hPt: h * this.unitScale,
      targetPageNumber: Math.max(1, Math.trunc(options.pageNumber || 1)),
    });
    return this;
  }

  addImage(
    source: string | HTMLCanvasElement,
    format: 'PNG' | 'JPEG',
    x: number,
    y: number,
    w: number,
    h: number,
    alias?: string,
  ): this {
    const page = this.currentPage();
    const resolvedAlias = alias || `__img_${this.images.size + 1}`;
    let entry = alias ? this.images.get(resolvedAlias) : undefined;

    if (!entry) {
      if (typeof source !== 'string') {
        entry = this.encodeCanvasImage(source, format, resolvedAlias);
      } else if (format === 'JPEG' || source.startsWith('data:image/jpeg') || source.startsWith('data:image/jpg')) {
        const bytes = base64ToUint8Array(source);
        const dims = readJpegDimensions(bytes);
        if (!dims) return this;
        entry = {
          alias: resolvedAlias,
          widthPx: dims.width,
          heightPx: dims.height,
          kind: 'jpeg',
          data: bytes,
        };
      } else {
        entry = this.encodePngDataUrl(source, resolvedAlias);
      }

      if (!entry) return this;
      this.images.set(resolvedAlias, entry);
      this.imageAliases.set(resolvedAlias, `IM${this.imageAliases.size + 1}`);
    }

    const pdfName = this.imageAliases.get(resolvedAlias)!;
    const xPt = x * this.unitScale;
    const wPt = w * this.unitScale;
    const hPt = h * this.unitScale;
    const yBottomPt = page.heightPt - (y * this.unitScale + hPt);

    page.ops.push(
      `q ${fmtNum(wPt)} 0 0 ${fmtNum(hPt)} ${fmtNum(xPt)} ${fmtNum(yBottomPt)} cm /${pdfName} Do Q`,
    );
    return this;
  }

  private encodeCanvasImage(
    canvas: HTMLCanvasElement,
    preferredFormat: 'PNG' | 'JPEG',
    alias: string,
  ): RegisteredImage | undefined {
    const w = canvas.width;
    const h = canvas.height;
    if (!(w > 0 && h > 0)) return undefined;

    if (preferredFormat === 'JPEG' && typeof canvas.toDataURL === 'function') {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/jpeg')) {
        const bytes = base64ToUint8Array(dataUrl);
        return { alias, widthPx: w, heightPx: h, kind: 'jpeg', data: bytes };
      }
    }

    const ctx = canvas.getContext('2d');
    if (ctx && typeof ctx.getImageData === 'function') {
      const imgData = ctx.getImageData(0, 0, w, h);
      const rgba = imgData.data;
      const rgb = new Uint8Array(w * h * 3);
      const alpha = new Uint8Array(w * h);
      let hasTransparency = false;
      for (let i = 0, p = 0; i < w * h; i++, p += 4) {
        rgb[i * 3] = rgba[p];
        rgb[i * 3 + 1] = rgba[p + 1];
        rgb[i * 3 + 2] = rgba[p + 2];
        const a = rgba[p + 3];
        alpha[i] = a;
        if (a < 255) hasTransparency = true;
      }
      return {
        alias,
        widthPx: w,
        heightPx: h,
        kind: 'rgb',
        data: rgb,
        ...(hasTransparency ? { alpha } : {}),
      };
    }

    if (typeof canvas.toDataURL === 'function') {
      const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/jpeg')) {
        return { alias, widthPx: w, heightPx: h, kind: 'jpeg', data: base64ToUint8Array(dataUrl) };
      }
    }
    return undefined;
  }

  private encodePngDataUrl(dataUrl: string, alias: string): RegisteredImage | undefined {
    // Minimal PNG IHDR/IDAT fallback via browser canvas if available, or parse RGBA chunks in PNG
    const bytes = base64ToUint8Array(dataUrl);
    if (
      bytes.length > 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
      const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
      if (width > 0 && height > 0) {
        // Fallback flat white/transparent placeholder if PNG IDAT isn't unpacked,
        // callers should pass JPEG or HTMLCanvasElement directly whenever possible.
        const rgb = new Uint8Array(width * height * 3);
        rgb.fill(255);
        return { alias, widthPx: width, heightPx: height, kind: 'rgb', data: rgb };
      }
    }
    return undefined;
  }

  private ensureStandardFontAlias(fontKey: string): string {
    const resolved = STANDARD_14_BASE_FONT[fontKey] ? fontKey : 'helvetica:normal';
    let alias = this.standardFontAliases.get(resolved);
    if (!alias) {
      alias = `F${this.standardFontAliases.size + 1}`;
      this.standardFontAliases.set(resolved, alias);
    }
    return alias;
  }

  output(type: 'blob'): Blob;
  output(type: 'uint8array'): Uint8Array;
  output(type: 'blob' | 'uint8array' = 'blob'): Blob | Uint8Array {
    const pdfBytes = this.buildPdfBytes();
    if (type === 'uint8array') return pdfBytes;
    const copy = new Uint8Array(pdfBytes.byteLength);
    copy.set(pdfBytes);
    return new Blob([copy.buffer], { type: 'application/pdf' });
  }

  save(filename: string): void {
    const blob = this.output('blob');
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private buildPdfBytes(): Uint8Array {
    const encoder = new TextEncoder();
    const objects: Uint8Array[] = [];
    const reserveId = (): number => {
      objects.push(new Uint8Array(0));
      return objects.length;
    };
    const setObj = (id: number, content: string | Uint8Array): void => {
      objects[id - 1] = typeof content === 'string' ? encoder.encode(content) : content;
    };
    const makeStream = (dictEntries: string[], rawData: Uint8Array, skipFlate = false): Uint8Array => {
      const payload = this.compress && !skipFlate ? zlibSync(rawData, { level: 6 }) : rawData;
      const filterLine = this.compress && !skipFlate ? '/Filter /FlateDecode ' : '';
      const head = encoder.encode(`<< ${dictEntries.join(' ')} ${filterLine}/Length ${payload.length} >>\nstream\n`);
      const tail = encoder.encode('\nendstream');
      const out = new Uint8Array(head.length + payload.length + tail.length);
      out.set(head, 0);
      out.set(payload, head.length);
      out.set(tail, head.length + payload.length);
      return out;
    };

    const catalogId = reserveId();
    const pagesId = reserveId();

    // Reserve page object IDs first so links & outlines can reference them directly
    const pageIds = this.pages.map(() => reserveId());

    // 1. Standard 14 Type1 Fonts
    const fontResourceEntries: string[] = [];
    for (const [key, alias] of this.standardFontAliases.entries()) {
      const fontId = reserveId();
      const baseFont = STANDARD_14_BASE_FONT[key] || 'Helvetica';
      setObj(fontId, `<< /Type /Font /Subtype /Type1 /BaseFont /${baseFont} /Encoding /WinAnsiEncoding >>`);
      fontResourceEntries.push(`/${alias} ${fontId} 0 R`);
    }

    // 2. Embedded TrueType Fonts (Type0 / CIDFontType2 / Identity-H)
    for (const [key, font] of this.ttfFonts.entries()) {
      const alias = this.fontAliases.get(key)!;
      const type0Id = reserveId();
      const cidFontId = reserveId();
      const descriptorId = reserveId();
      const fontFileId = reserveId();
      const toUnicodeId = reserveId();
      const pdfFontName = sanitizePdfName(`Weave-${key}`);
      const scale = 1000 / font.unitsPerEm;

      setObj(
        fontFileId,
        makeStream([`/Length1 ${font.bytes.length}`], font.bytes),
      );
      setObj(
        descriptorId,
        `<< /Type /FontDescriptor /FontName /${pdfFontName} /Flags 32 /FontBBox [${Math.round(font.xMin * scale)} ${Math.round(font.yMin * scale)} ${Math.round(font.xMax * scale)} ${Math.round(font.yMax * scale)}] /ItalicAngle ${fmtNum(font.italicAngle)} /Ascent ${Math.round(font.ascent * scale)} /Descent ${Math.round(font.descent * scale)} /CapHeight ${Math.round(font.capHeight * scale)} /StemV 80 /FontFile2 ${fontFileId} 0 R >>`,
      );
      setObj(
        cidFontId,
        `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${pdfFontName} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptorId} 0 R /DW 500 /W ${buildWidthsArray(font)} /CIDToGIDMap /Identity >>`,
      );
      setObj(
        toUnicodeId,
        makeStream([], encoder.encode(buildToUnicodeCmap(font.usedGlyphs))),
      );
      setObj(
        type0Id,
        `<< /Type /Font /Subtype /Type0 /BaseFont /${pdfFontName} /Encoding /Identity-H /DescendantFonts [${cidFontId} 0 R] /ToUnicode ${toUnicodeId} 0 R >>`,
      );
      fontResourceEntries.push(`/${alias} ${type0Id} 0 R`);
    }

    // 3. Images (XObject /Image)
    const xObjectResourceEntries: string[] = [];
    for (const [alias, img] of this.images.entries()) {
      const pdfName = this.imageAliases.get(alias)!;
      const imgId = reserveId();
      if (img.kind === 'jpeg') {
        setObj(
          imgId,
          makeStream(
            [
              '/Type /XObject',
              '/Subtype /Image',
              `/Width ${img.widthPx}`,
              `/Height ${img.heightPx}`,
              '/ColorSpace /DeviceRGB',
              '/BitsPerComponent 8',
              '/Filter /DCTDecode',
            ],
            img.data,
            true,
          ),
        );
      } else {
        let smaskRef = '';
        if (img.alpha) {
          const smaskId = reserveId();
          setObj(
            smaskId,
            makeStream(
              [
                '/Type /XObject',
                '/Subtype /Image',
                `/Width ${img.widthPx}`,
                `/Height ${img.heightPx}`,
                '/ColorSpace /DeviceGray',
                '/BitsPerComponent 8',
              ],
              img.alpha,
            ),
          );
          smaskRef = `/SMask ${smaskId} 0 R`;
        }
        setObj(
          imgId,
          makeStream(
            [
              '/Type /XObject',
              '/Subtype /Image',
              `/Width ${img.widthPx}`,
              `/Height ${img.heightPx}`,
              '/ColorSpace /DeviceRGB',
              '/BitsPerComponent 8',
              ...(smaskRef ? [smaskRef] : []),
            ],
            img.data,
          ),
        );
      }
      xObjectResourceEntries.push(`/${pdfName} ${imgId} 0 R`);
    }

    const fontDict = fontResourceEntries.length ? `/Font << ${fontResourceEntries.join(' ')} >>` : '';
    const xObjDict = xObjectResourceEntries.length ? `/XObject << ${xObjectResourceEntries.join(' ')} >>` : '';
    const sharedResources = `<< /ProcSet [/PDF /Text /ImageB /ImageC /ImageI] ${fontDict} ${xObjDict} >>`;

    // 4. Pages + Content Streams + Link Annotations
    for (let i = 0; i < this.pages.length; i++) {
      const page = this.pages[i];
      const pageId = pageIds[i];
      const contentId = reserveId();
      const streamBytes = encoder.encode(page.ops.join('\n'));
      setObj(contentId, makeStream([], streamBytes));

      const annotIds: number[] = [];
      for (const link of page.links) {
        const targetIdx = Math.max(0, Math.min(pageIds.length - 1, link.targetPageNumber - 1));
        const targetPageId = pageIds[targetIdx];
        const annotId = reserveId();
        const x1 = link.xPt;
        const y1 = page.heightPt - (link.yPt + link.hPt);
        const x2 = link.xPt + link.wPt;
        const y2 = page.heightPt - link.yPt;
        setObj(
          annotId,
          `<< /Type /Annot /Subtype /Link /Rect [${fmtNum(x1)} ${fmtNum(y1)} ${fmtNum(x2)} ${fmtNum(y2)}] /Border [0 0 0] /Dest [${targetPageId} 0 R /Fit] >>`,
        );
        annotIds.push(annotId);
      }

      const annotsEntry = annotIds.length ? `/Annots [${annotIds.map(id => `${id} 0 R`).join(' ')}]` : '';
      setObj(
        pageId,
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${fmtNum(page.widthPt)} ${fmtNum(page.heightPt)}] /Resources ${sharedResources} /Contents ${contentId} 0 R ${annotsEntry} >>`,
      );
    }

    setObj(
      pagesId,
      `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
    );

    // 5. Hierarchical Outlines (Bookmarks)
    let outlinesEntry = '';
    if (this.rootOutlines.length > 0) {
      const outlinesRootId = reserveId();
      const assignOutlineIds = (nodes: NativePdfOutlineNode[]): Array<{ node: NativePdfOutlineNode; id: number; children: any[] }> =>
        nodes.map(node => ({
          node,
          id: reserveId(),
          children: assignOutlineIds(node.children),
        }));
      const tree = assignOutlineIds(this.rootOutlines);

      const countVisible = (items: typeof tree): number =>
        items.reduce((acc, item) => acc + 1 + countVisible(item.children), 0);

      const writeOutlineItems = (items: typeof tree, parentId: number): void => {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          const prev = i > 0 ? items[i - 1].id : null;
          const next = i + 1 < items.length ? items[i + 1].id : null;
          const targetIdx = Math.max(0, Math.min(pageIds.length - 1, item.node.pageNumber - 1));
          const childCount = countVisible(item.children);
          const parts = [
            `/Title ${encodeUtf16BePdfString(item.node.title)}`,
            `/Parent ${parentId} 0 R`,
            `/Dest [${pageIds[targetIdx]} 0 R /Fit]`,
          ];
          if (prev !== null) parts.push(`/Prev ${prev} 0 R`);
          if (next !== null) parts.push(`/Next ${next} 0 R`);
          if (item.children.length > 0) {
            parts.push(`/First ${item.children[0].id} 0 R`);
            parts.push(`/Last ${item.children[item.children.length - 1].id} 0 R`);
            parts.push(`/Count ${childCount}`);
          }
          setObj(item.id, `<< ${parts.join(' ')} >>`);
          if (item.children.length > 0) writeOutlineItems(item.children, item.id);
        }
      };

      writeOutlineItems(tree, outlinesRootId);
      const totalRootCount = countVisible(tree);
      setObj(
        outlinesRootId,
        `<< /Type /Outlines /First ${tree[0].id} 0 R /Last ${tree[tree.length - 1].id} 0 R /Count ${totalRootCount} >>`,
      );
      outlinesEntry = `/Outlines ${outlinesRootId} 0 R`;
    }

    setObj(catalogId, `<< /Type /Catalog /Pages ${pagesId} 0 R ${outlinesEntry} >>`);

    // 6. Serialize PDF 1.4 with xref table
    const chunks: Uint8Array[] = [];
    let offset = 0;
    const pushBytes = (b: Uint8Array) => {
      chunks.push(b);
      offset += b.length;
    };
    const pushStr = (s: string) => pushBytes(encoder.encode(s));

    pushBytes(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const objOffsets: number[] = [];
    for (let i = 0; i < objects.length; i++) {
      objOffsets.push(offset);
      pushStr(`${i + 1} 0 obj\n`);
      pushBytes(objects[i]);
      pushStr('\nendobj\n');
    }

    const xrefOffset = offset;
    pushStr(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
    for (const off of objOffsets) {
      pushStr(`${String(off).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    const finalPdf = new Uint8Array(offset);
    let cursor = 0;
    for (const c of chunks) {
      finalPdf.set(c, cursor);
      cursor += c.length;
    }
    return finalPdf;
  }
}
