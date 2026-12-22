import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { I18nService } from '../../../../core/services/i18n.service';
import { WeaveCanvasComponent } from '../../../pure-canvas-editor/components/weave-canvas/weave-canvas.component';
import {
  CanvasSceneData,
  getElementsBounds,
} from '../../../pure-canvas-editor/engine/canvas-model';

export interface WordDrawingSavePayload {
  scene: CanvasSceneData;
  width: number;
  height: number;
}

@Component({
  selector: 'app-word-drawing-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, WeaveCanvasComponent],
  templateUrl: './word-drawing-modal.component.html',
  styleUrl: './word-drawing-modal.component.css',
})
export class WordDrawingModalComponent {
  @Input() isOpen = false;
  @Input() darkMode = false;
  @Input() editing = false;
  @Input() initialScene: CanvasSceneData | null = null;
  @Input() sceneKey = 'doc-drawing';

  @Output() save = new EventEmitter<WordDrawingSavePayload>();
  @Output() close = new EventEmitter<void>();

  @ViewChild('canvasRef') canvasRef?: WeaveCanvasComponent;

  private readonly i18n = inject(I18nService, { optional: true });

  readonly emptyNotice = signal<string | null>(null);

  get isEs(): boolean {
    return (this.i18n?.currentLang() ?? 'es') === 'es';
  }

  onSceneActivity(): void {
    if (this.emptyNotice()) this.emptyNotice.set(null);
  }

  onBackdropMouseDown(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.onClose();
    }
  }

  onClose(): void {
    this.emptyNotice.set(null);
    this.close.emit();
  }

  onSaveAndClose(): void {
    const scene = this.canvasRef?.getSceneSnapshot();
    if (!scene || !scene.elements.length) {
      this.emptyNotice.set(this.isEs ? 'Dibuja al menos una figura antes de guardar.' : 'Draw at least one shape before saving.');
      return;
    }
    const bounds = getElementsBounds(scene.elements);
    const pad = 16;
    const rawW = bounds ? bounds.width + pad : 280;
    const rawH = bounds ? bounds.height + pad : 180;
    const maxW = 620;
    const maxH = 480;
    const scale = Math.min(1, maxW / Math.max(1, rawW), maxH / Math.max(1, rawH));
    const width = Math.max(96, Math.round(rawW * scale));
    const height = Math.max(72, Math.round(rawH * scale));
    this.emptyNotice.set(null);
    this.save.emit({ scene, width, height });
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (!this.isOpen) return;
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT')) return;
    event.preventDefault();
    this.onClose();
  }
}
