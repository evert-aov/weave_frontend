export type PdfRibbonTab =
  | 'file'
  | 'home'
  | 'edit'
  | 'design'
  | 'pages'
  | 'review'
  | 'view';

export type PdfViewMode = 'scroll' | 'single';

export type PdfToolMode =
  | 'select'
  | 'select-text'
  | 'hand'
  | 'edit-text'
  | 'highlight'
  | 'sticky'
  | 'stamp'
  | 'draw';

export interface PdfCropMarginsPt {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PdfPageMeta {
  id: string;
  pageIndex: number;
  sourcePageIndex: number;
  widthPt: number;
  heightPt: number;
  rotationDeg: 0 | 90 | 180 | 270;
  cropMarginsPt: PdfCropMarginsPt;
  ocrText?: string;
  ocrDone?: boolean;
}

export interface PdfTextBlock {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  originX?: number;
  originY?: number;
  originWidth?: number;
  originHeight?: number;
  text: string;
  originalText: string;
  fontFamily: string;
  fontSize: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  highlightColor?: string;
  transparentBg?: boolean;
  /** Rotación del bloque de texto en coordenadas de pantalla/Canvas (0, -90, 90, 180). */
  rotationDeg?: number;
  edited: boolean;
  deleted?: boolean;
}

export interface PdfImageOverlay {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  originX?: number;
  originY?: number;
  originWidth?: number;
  originHeight?: number;
  deleted?: boolean;
  dataUrl: string;
  mime: string;
  cropTopPct: number;
  cropRightPct: number;
  cropBottomPct: number;
  cropLeftPct: number;
  /** Capa respecto al texto: delante o detrás. */
  layer?: 'front' | 'behind';
  /** Opacidad de la imagen (0.1 a 1). */
  opacity?: number;
  /** Rotación en grados (0, 90, 180, 270). */
  rotationDeg?: number;
}

export interface PdfLinkItem {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  originX?: number;
  originY?: number;
  originWidth?: number;
  originHeight?: number;
  deleted?: boolean;
  url: string;
  label: string;
  /** 'text' muestra el texto azul subrayado; 'area' crea un área clickeable sobre contenido existente. */
  style?: 'text' | 'area';
  fontSize?: number;
}

export interface PdfMediaItem {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width?: number;
  height?: number;
  originX?: number;
  originY?: number;
  originWidth?: number;
  originHeight?: number;
  deleted?: boolean;
  kind: 'audio' | 'video';
  title: string;
  url: string;
  mime?: string;
  sourceType?: 'file' | 'url';
  /** Miniatura/fotograma de vista previa para videos. */
  posterDataUrl?: string;
}

export interface PdfStructuralConfig {
  headerText: string;
  footerText: string;
  headerAlign?: 'left' | 'center' | 'right';
  footerAlign?: 'left' | 'center' | 'right';
  showPageNumbers?: boolean;
  showHeaderFooterDivider?: boolean;
  headerFooterFontSize?: number;
  watermarkText: string;
  watermarkOpacity: number;
  backgroundColor: string;
  pageBorderStyle?: 'none' | 'solid' | 'double' | 'dashed';
  pageBorderColor?: string;
  pageBorderWidth?: number;
  links: PdfLinkItem[];
  media: PdfMediaItem[];
}

export interface PdfBatesConfig {
  enabled: boolean;
  prefix: string;
  startNumber: number;
  digits: number;
  position: 'bottom-right' | 'bottom-left' | 'top-right';
}

export interface PdfAnnotationItem {
  id: string;
  pageIndex: number;
  kind: 'highlight' | 'sticky' | 'stamp' | 'draw';
  x: number;
  y: number;
  width: number;
  height: number;
  originX?: number;
  originY?: number;
  originWidth?: number;
  originHeight?: number;
  deleted?: boolean;
  color: string;
  strokeWidth?: number;
  text?: string;
  author: string;
  createdAt: string;
  points?: Array<{ x: number; y: number }>;
  stampLabel?: string;
}

export interface PdfComparisonDiff {
  pageIndex: number;
  kind: 'added' | 'removed' | 'modified' | 'layout';
  summary: string;
}

export interface PdfDocumentState {
  v: 1;
  title: string;
  fileName: string;
  isLocal?: boolean;
  pdfBase64?: string;
  pages: PdfPageMeta[];
  textBlocks: PdfTextBlock[];
  images: PdfImageOverlay[];
  structural: PdfStructuralConfig;
  bates: PdfBatesConfig;
  annotations: PdfAnnotationItem[];
}

export function createDefaultPdfState(title = 'Documento PDF', fileName = 'documento.pdf'): PdfDocumentState {
  return {
    v: 1,
    title,
    fileName,
    pages: [],
    textBlocks: [],
    images: [],
    structural: {
      headerText: '',
      footerText: '',
      watermarkText: '',
      watermarkOpacity: 0.18,
      backgroundColor: '#ffffff',
      links: [],
      media: [],
    },
    bates: {
      enabled: false,
      prefix: 'DOC-',
      startNumber: 1,
      digits: 6,
      position: 'bottom-right',
    },
    annotations: [],
  };
}

export interface PdfOutlineNode {
  id: string;
  title: string;
  pageIndex: number | null;
  url?: string;
  bold?: boolean;
  italic?: boolean;
  items: PdfOutlineNode[];
}

export interface PdfTextSpan {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
  rotationDeg?: number;
}

export interface PdfPageLink {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  targetPageIndex: number | null;
  url?: string;
}

export interface PdfSearchMatch {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  excerpt: string;
}
