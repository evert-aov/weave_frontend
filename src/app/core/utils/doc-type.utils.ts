import type { DocType } from '../models/note.model';
import type { IconName } from '../../shared/components/icon/icon.component';

export const DEFAULT_DOC_TITLES: Record<DocType, string> = {
  block: 'Untitled note',
  sheet: 'Nueva Hoja de Cálculo',
  doc: 'Nuevo Documento',
  canvas: 'Nuevo Lienzo',
  slide: 'Nueva Presentación PowerPoint',
  latex: 'Nuevo documento LaTeX',
  pdf: 'Documento PDF',
};

export function getNoteIcon(docType?: string): IconName {
  switch (docType) {
    case 'latex':
      return 'sigma';
    case 'sheet':
      return 'sheet';
    case 'doc':
      return 'file-text';
    case 'canvas':
      return 'canvas';
    case 'slide':
      return 'presentation';
    case 'pdf':
      return 'file-text';
    default:
      return 'file-text';
  }
}
