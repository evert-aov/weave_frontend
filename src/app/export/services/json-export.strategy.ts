import { Injectable } from '@angular/core';
import { Note } from '../../core/models/note.model';
import { downloadJson } from '../../core/utils/download';
import { sanitizeFilename } from '../../core/utils/text-escape';
import { ExportFormat, ExportOptions, ExportStrategy } from '../models/export.model';

@Injectable({
  providedIn: 'root',
})
export class JsonExportStrategy implements ExportStrategy {
  readonly format: ExportFormat = 'json';
  readonly label = 'JSON';
  readonly description = 'Estructura completa del documento (bloques, metadatos y contenido) para respaldo o migración.';
  readonly extension = 'json';
  readonly mimeType = 'application/json';
  readonly icon = 'code';

  async export(note: Note, options?: ExportOptions): Promise<void> {
    const payload = {
      format: 'weave-note-json',
      version: 1,
      exportedAt: new Date().toISOString(),
      note: {
        _id: note._id,
        title: note.title,
        lead: note.lead ?? '',
        space: note.space,
        docType: note.docType || 'block',
        status: note.status || 'draft',
        isFavorite: Boolean(note.isFavorite),
        tags: options?.includeTags === false ? [] : note.tags ?? [],
        blocks: note.blocks ?? [],
        docData: note.docData ?? null,
        ...(options?.includeMetadata === false
          ? {}
          : { createdAt: note.createdAt, updatedAt: note.updatedAt }),
      },
    };

    const filename = sanitizeFilename(options?.filename || note.title || 'weave-note', 'weave-note', false);
    downloadJson(payload, `${filename}.${this.extension}`);
  }
}
