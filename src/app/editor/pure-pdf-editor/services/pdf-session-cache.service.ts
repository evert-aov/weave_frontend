import { Injectable } from '@angular/core';
import type { PdfDocumentState, PdfViewMode } from '../models/pdf-document.model';

export interface PdfSessionDraft {
  state: PdfDocumentState;
  undoStack: PdfDocumentState[];
  redoStack: PdfDocumentState[];
  activePageIndex: number;
  zoom: number;
  viewMode: PdfViewMode;
  dirty: boolean;
}

/**
 * Caché en memoria de sesiones PDF abiertas entre cambios de pestaña.
 * Mantiene los cambios no guardados y el historial Undo/Redo mientras la app siga abierta,
 * sin escribir en disco ni en BD hasta que el usuario presione Ctrl+S / Guardar.
 */
@Injectable({ providedIn: 'root' })
export class PdfSessionCacheService {
  private readonly drafts = new Map<string, PdfSessionDraft>();

  get(noteId: string): PdfSessionDraft | null {
    return this.drafts.get(noteId) ?? null;
  }

  set(noteId: string, draft: PdfSessionDraft): void {
    this.drafts.set(noteId, draft);
  }

  markSaved(noteId: string, state: PdfDocumentState): void {
    const existing = this.drafts.get(noteId);
    if (existing) {
      this.drafts.set(noteId, { ...existing, state, dirty: false });
    }
  }

  delete(noteId: string): void {
    this.drafts.delete(noteId);
  }
}
