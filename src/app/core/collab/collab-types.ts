export const COLLAB_COLORS = [
  '#2563eb',
  '#dc2626',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#db2777',
  '#0891b2',
  '#4f46e5',
  '#65a30d',
  '#ea580c',
] as const;

export function pickUserColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return COLLAB_COLORS[Math.abs(hash) % COLLAB_COLORS.length];
}

export interface CollabUserInfo {
  name: string;
  color: string;
}

export interface DocAwarenessCursor {
  nodeId: string;
  offset: number;
  pageIndex?: number;
  anchorNodeId?: string;
  anchorOffset?: number;
}

export interface SheetAwarenessSelection {
  sheetId: string;
  rowId: string;
  colId: string;
  endRowId?: string;
  endColId?: string;
}

export interface CanvasAwarenessCursor {
  x: number;
  y: number;
}

export interface CanvasAwarenessDragBox {
  x: number;
  y: number;
  width: number;
  height: number;
  elementIds: string[];
}

export interface CollabAwarenessState {
  user?: CollabUserInfo;
  docCursor?: DocAwarenessCursor | null;
  sheetSelection?: SheetAwarenessSelection | null;
  canvasCursor?: CanvasAwarenessCursor | null;
  canvasDragBox?: CanvasAwarenessDragBox | null;
}

export interface CollabSessionConfig {
  noteId: string;
  authToken?: string | null;
  getAuthToken?: () => string | null;
  shareToken?: string | null;
  userName: string;
  readOnly?: boolean;
}
