import { Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { WeaveCanvasComponent } from './components/weave-canvas/weave-canvas.component';
import type { CanvasSceneData } from './engine/canvas-model';

/**
 * Editor Especializado Puro: Lienzo de Dibujo / Pizarra (Canvas).
 * Impulsado por el motor HTML5 Canvas 2D nativo y ligero de Weave.
 */
@Component({
  selector: 'app-pure-canvas-editor',
  standalone: true,
  imports: [CommonModule, WeaveCanvasComponent],
  templateUrl: './pure-canvas-editor.component.html',
  styleUrls: ['./pure-canvas-editor.component.css'],
})
export class PureCanvasEditorComponent {
  @Input({ required: true }) note!: Note;

  private readonly notesService = inject(NotesService);

  onSceneChange(scene: CanvasSceneData): void {
    if (!this.note?._id) return;
    this.notesService.updateDocData(scene, this.note._id);
  }
}
