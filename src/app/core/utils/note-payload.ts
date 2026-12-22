import type { Note } from '../models/note.model';

/**
 * Construye el payload serializable de sincronización/guardado de una nota.
 */
export function buildNoteSyncPayload(
  note: Pick<
    Note,
    'title' | 'lead' | 'space' | 'docType' | 'docUrl' | 'docData' | 'tags' | 'isFavorite' | 'status' | 'blocks'
  >,
): Record<string, unknown> {
  return {
    title: note.title,
    lead: note.lead,
    space: note.space,
    docType: note.docType,
    docUrl: note.docUrl,
    docData: note.docData,
    tags: note.tags,
    isFavorite: Boolean(note.isFavorite),
    status: note.status ?? 'draft',
    blocks: note.blocks,
  };
}
