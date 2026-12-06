import { Component, DestroyRef, Input, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Note } from '../../core/models/note.model';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { NotesService } from '../../core/services/notes.service';
import { WeaveCanvasComponent } from './components/weave-canvas/weave-canvas.component';
import type { CanvasSceneData } from './engine/canvas-model';
import {
  applyCanvasOperations,
  buildCanvasControlSummary,
  parseCanvasControlOperations,
} from './engine/ai-canvas-control';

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
  @ViewChild(WeaveCanvasComponent) canvasComponent?: WeaveCanvasComponent;

  private readonly notesService = inject(NotesService);
  private readonly aiDocuments = inject(AiDocumentService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const unregister = this.aiDocuments?.register({
      owner: () => this.note?._id || undefined,
      fields: () => {
        const scene = this.canvasComponent?.getSceneSnapshot() ?? this.note?.docData;
        return [{ id: 'canvas:control', text: buildCanvasControlSummary(scene) }];
      },
      apply: (changes) => {
        const scene = this.canvasComponent?.getSceneSnapshot() ?? this.note?.docData;
        let nextScene = scene;
        for (const [id, after] of changes) {
          if (id !== 'canvas:control') continue;
          const operations = parseCanvasControlOperations(after);
          nextScene = applyCanvasOperations(nextScene, operations);
        }
        if (!nextScene) return;
        if (this.canvasComponent) {
          this.canvasComponent.replaceSceneFromAi(nextScene as CanvasSceneData);
        } else {
          this.onSceneChange(nextScene as CanvasSceneData);
        }
      },
    });
    if (unregister) {
      this.destroyRef.onDestroy(unregister);
    }
  }

  onSceneChange(scene: CanvasSceneData): void {
    if (!this.note?._id) return;
    this.notesService.updateDocData(scene, this.note._id);
  }
}
