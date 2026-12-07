import { Component, Input, OnChanges, OnInit, SimpleChanges, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Block } from '../../core/models/block.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { WeaveCanvasComponent } from '../../editor/pure-canvas-editor/components/weave-canvas/weave-canvas.component';
import type { CanvasSceneData } from '../../editor/pure-canvas-editor/engine/canvas-model';
import { BlockVerticalResizeComponent } from '../../shared/components/block-vertical-resize/block-vertical-resize.component';

/**
 * Bloque de Pizarra y Dibujo.
 * Impulsado por el motor HTML5 Canvas 2D nativo y ligero de Weave.
 */
@Component({
  selector: 'app-canvas-block',
  standalone: true,
  imports: [CommonModule, IconComponent, WeaveCanvasComponent, BlockVerticalResizeComponent],
  templateUrl: './canvas-block.component.html',
  styleUrls: ['./canvas-block.component.css'],
})
export class CanvasBlockComponent implements OnInit, OnChanges {
  @Input({ required: true }) block!: Block;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  readonly heightPx = signal<number>(560);

  ngOnInit(): void {
    this.syncHeightFromBlock();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['block']) {
      this.syncHeightFromBlock();
    }
  }

  onSceneChange(scene: CanvasSceneData): void {
    if (!this.block?.id) return;
    this.notesService.updateBlockContent(this.block.id, {
      snapshot: scene,
      elements: scene.elements,
      appState: scene.appState,
      heightPx: this.heightPx(),
    });
  }

  onHeightCommit(nextHeight: number): void {
    this.heightPx.set(nextHeight);
    if (!this.block?.id) return;
    this.notesService.updateBlockContent(this.block.id, {
      ...(this.block.content || {}),
      heightPx: nextHeight,
    });
  }

  private syncHeightFromBlock(): void {
    const saved = this.block?.content?.['heightPx'];
    if (typeof saved === 'number' && Number.isFinite(saved)) {
      this.heightPx.set(Math.max(200, Math.min(1200, Math.round(saved))));
    }
  }
}
