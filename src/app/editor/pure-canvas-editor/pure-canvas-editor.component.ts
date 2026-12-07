import { Component, DestroyRef, Input, ViewChild, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Note } from '../../core/models/note.model';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { DocumentExportBridgeService } from '../../export/services/document-export-bridge.service';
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
  private readonly i18n = inject(I18nService, { optional: true });
  private readonly exportBridge = inject(DocumentExportBridgeService, { optional: true });
  private readonly aiDocuments = inject(AiDocumentService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    const unregisterExport = this.exportBridge?.register({
      owner: () => this.note?._id || undefined,
      strategies: () => [
        {
          format: 'png',
          label: this.i18n?.currentLang() === 'es' ? 'Imagen PNG' : 'PNG Image',
          description: this.i18n?.currentLang() === 'es'
            ? 'Renderiza todo el lienzo de dibujo vectorial a una imagen PNG de alta resolución.'
            : 'Renders the entire drawing canvas as a high-resolution PNG image.',
          extension: '.png',
          mimeType: 'image/png',
          icon: 'image',
          export: async () => { this.canvasComponent?.exportPng(); },
        },
      ],
    });
    if (unregisterExport) {
      this.destroyRef.onDestroy(unregisterExport);
    }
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
