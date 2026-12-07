import { Injectable } from '@angular/core';
import type { ExportStrategy } from '../models/export.model';

export interface ExportProviderEntry {
  owner: () => string | undefined;
  strategies: () => ExportStrategy[];
}

/**
 * Registro ligero que permite a cada editor especializado activo (Word, Excel,
 * Lienzo, Presentaciones) exponer sus propios motores de exportación nativos
 * hacia la barra superior y el modal unificado Exportar.
 */
@Injectable({ providedIn: 'root' })
export class DocumentExportBridgeService {
  private readonly providers = new Set<ExportProviderEntry>();

  register(entry: ExportProviderEntry): () => void {
    this.providers.add(entry);
    return () => {
      this.providers.delete(entry);
    };
  }

  getStrategiesForNote(noteId?: string): ExportStrategy[] {
    if (!noteId) return [];
    for (const provider of this.providers) {
      if (provider.owner() === noteId) {
        return provider.strategies();
      }
    }
    return [];
  }
}
