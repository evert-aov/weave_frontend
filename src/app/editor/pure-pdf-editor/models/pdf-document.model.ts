export type PdfRibbonTab =
  | 'file'
  | 'home'
  | 'edit'
  | 'pages'
  | 'review'
  | 'forms'
  | 'convert'
  | 'security'
  | 'ai';

export type PdfViewMode = 'scroll' | 'single';

export type PdfToolMode =
  | 'select'
  | 'select-text'
  | 'hand'
  | 'edit-text'
  | 'add-image'
  | 'highlight'
  | 'underline'
  | 'strike'
  | 'sticky'
  | 'stamp'
  | 'draw'
  | 'redact'
  | 'form-field'
  | 'sign';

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
  dataUrl: string;
  mime: string;
  cropTopPct: number;
  cropRightPct: number;
  cropBottomPct: number;
  cropLeftPct: number;
}

export interface PdfLinkItem {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  url: string;
  label: string;
}

export interface PdfMediaItem {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  kind: 'audio' | 'video';
  title: string;
  url: string;
}

export interface PdfStructuralConfig {
  headerText: string;
  footerText: string;
  watermarkText: string;
  watermarkOpacity: number;
  backgroundColor: string;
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
  kind: 'highlight' | 'underline' | 'strike' | 'sticky' | 'comment' | 'stamp' | 'draw';
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  text?: string;
  author: string;
  createdAt: string;
  points?: Array<{ x: number; y: number }>;
  stampLabel?: string;
}

export interface PdfFormFieldItem {
  id: string;
  pageIndex: number;
  kind: 'text' | 'checkbox' | 'dropdown' | 'signature';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  value: string | boolean;
  options?: string[];
  required?: boolean;
}

export interface PdfSignatureRequest {
  id: string;
  recipientName: string;
  recipientEmail: string;
  status: 'pending' | 'sent' | 'signed';
  requestedAt: string;
}

export interface PdfRedactionRegion {
  id: string;
  pageIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  applied: boolean;
}

export type PdfIsoStandard = 'none' | 'PDF/A-1b' | 'PDF/A-2b' | 'PDF/X-1a' | 'PDF/E-1';

export interface PdfSecurityProfile {
  password: string;
  allowPrint: boolean;
  allowCopy: boolean;
  allowEdit: boolean;
  sanitizeMetadata: boolean;
  isoStandard: PdfIsoStandard;
  redactions: PdfRedactionRegion[];
}

export interface PdfComparisonDiff {
  pageIndex: number;
  kind: 'added' | 'removed' | 'modified' | 'layout';
  summary: string;
}

export interface PdfAccessibilityIssue {
  severity: 'pass' | 'warning' | 'error';
  rule: string;
  detail: string;
}

export interface PdfAiSpaceEntry {
  noteId: string;
  title: string;
  pageCount: number;
  excerpt: string;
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
  formFields: PdfFormFieldItem[];
  signatureRequests: PdfSignatureRequest[];
  security: PdfSecurityProfile;
  aiSpaceNotes: PdfAiSpaceEntry[];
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
    formFields: [],
    signatureRequests: [],
    security: {
      password: '',
      allowPrint: true,
      allowCopy: true,
      allowEdit: true,
      sanitizeMetadata: false,
      isoStandard: 'none',
      redactions: [],
    },
    aiSpaceNotes: [],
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
