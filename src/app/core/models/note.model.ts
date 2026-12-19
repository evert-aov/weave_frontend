import { Block } from './block.model';

export type DocType = 'block' | 'sheet' | 'doc' | 'canvas' | 'slide' | 'latex' | 'pdf';
export type NoteStatus = 'draft' | 'review' | 'final';

/**
 * Modelo de documento / nota en Weave.
 */
export interface Note {
  _id: string;
  userId: string;
  title: string;
  lead?: string;
  space: string;
  docType?: DocType;
  docUrl?: string;
  docData?: any;
  tags: string[];
  isFavorite?: boolean;
  status?: NoteStatus;
  deletedAt?: string | null;
  blocks: Block[];
  createdAt?: string;
  updatedAt?: string;
}

/** Metadatos de navegación: nunca se usan como documento editable ni como payload de guardado. */
export type NoteSummary = Omit<Note, 'blocks' | 'docData'>;

export interface NoteSearchResult extends NoteSummary {
  snippet?: string;
}

export interface NoteVersionSummary {
  _id: string;
  noteId: string;
  userId: string;
  label: string;
  source: 'auto' | 'manual' | 'restore';
  title: string;
  docType: string;
  sizeBytes: number;
  excerpt: string;
  createdAt: string;
}

export interface NoteVersionDetail extends NoteVersionSummary {
  plainText: string;
  blocksCount: number;
}

export interface KnowledgeGraphNode {
  id: string;
  title: string;
  space: string;
  docType: string;
  isFavorite: boolean;
  status: string;
  degree: number;
}

export interface KnowledgeGraphEdge {
  source: string;
  target: string;
}

export interface KnowledgeGraphPayload {
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
}

export interface WorkspaceBackupPayload {
  format?: string;
  version: number;
  exportedAt?: string;
  spaces: Array<{ name: string; path?: string; color?: string; icon?: string }>;
  notes: Array<{
    title: string;
    lead?: string;
    space?: string;
    docType?: string;
    tags?: string[];
    isFavorite?: boolean;
    status?: NoteStatus;
    blocks?: Block[];
    docData?: any;
    createdAt?: string;
    updatedAt?: string;
  }>;
}
