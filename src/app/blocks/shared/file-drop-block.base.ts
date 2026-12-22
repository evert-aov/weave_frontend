import { Directive, Input, inject, signal } from '@angular/core';
import { Block } from '../../core/models/block.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';

/**
 * Base compartida para bloques de carga de archivos con soporte de selección y drag-and-drop.
 */
@Directive()
export abstract class FileDropBlockBase {
  @Input({ required: true }) block!: Block;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  readonly isDragging = signal<boolean>(false);

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files[0]) {
      this.handlePickedFile(input.files[0]);
    }
  }

  onDragOver(e: DragEvent): void {
    e.preventDefault();
    this.isDragging.set(true);
  }

  onDragLeave(e: DragEvent): void {
    e.preventDefault();
    this.isDragging.set(false);
  }

  onDrop(e: DragEvent): void {
    e.preventDefault();
    this.isDragging.set(false);
    if (e.dataTransfer?.files && e.dataTransfer.files[0]) {
      this.handlePickedFile(e.dataTransfer.files[0]);
    }
  }

  protected abstract handlePickedFile(file: File): void;
}
