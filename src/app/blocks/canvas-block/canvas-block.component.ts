import { Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Block } from '../../core/models/block.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { WeaveCanvasComponent } from '../../editor/pure-canvas-editor/components/weave-canvas/weave-canvas.component';
import type { CanvasSceneData } from '../../editor/pure-canvas-editor/engine/canvas-model';

/**
 * Bloque de Pizarra y Dibujo.
 * Impulsado por el motor HTML5 Canvas 2D nativo y ligero de Weave.
 */
@Component({
  selector: 'app-canvas-block',
  standalone: true,
  imports: [CommonModule, IconComponent, WeaveCanvasComponent],
  templateUrl: './canvas-block.component.html',
  styleUrls: ['./canvas-block.component.css'],
})
export class CanvasBlockComponent {
  @Input({ required: true }) block!: Block;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  onSceneChange(scene: CanvasSceneData): void {
    if (!this.block?.id) return;
    this.notesService.updateBlockContent(this.block.id, {
      snapshot: scene,
      elements: scene.elements,
      appState: scene.appState,
    });
  }
}
