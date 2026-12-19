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
  template: `
    @if (isOpen) {
      <div
        class="drawing-modal-backdrop"
        [class.dark]="darkMode"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="isEs ? (editing ? 'Editar dibujo en lienzo' : 'Nuevo dibujo en lienzo') : (editing ? 'Edit canvas drawing' : 'New canvas drawing')"
        (mousedown)="onBackdropMouseDown($event)"
      >
        <div class="drawing-modal-shell" (mousedown)="$event.stopPropagation()">
          <header class="drawing-modal-header">
            <div class="drawing-modal-title-group">
              <span class="drawing-modal-icon" aria-hidden="true">
                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <circle cx="17.5" cy="17.5" r="3.5" />
                </svg>
              </span>
              <div>
                <h2 class="drawing-modal-title">{{ isEs ? (editing ? 'Editar dibujo' : 'Dibujo en lienzo') : (editing ? 'Edit drawing' : 'Canvas drawing') }}</h2>
                <p class="drawing-modal-subtitle">{{ isEs ? 'Crea figuras, flechas o diagramas vectoriales e insértalos en el documento.' : 'Create vector shapes, arrows or diagrams and insert them into the document.' }}</p>
              </div>
            </div>

            <div class="drawing-modal-actions">
              @if (emptyNotice()) {
                <span class="drawing-empty-notice" role="status">{{ emptyNotice() }}</span>
              }
              <button type="button" class="btn-secondary" (click)="onClose()">
                {{ isEs ? 'Cancelar' : 'Cancel' }}
              </button>
              <button type="button" class="btn-primary" (click)="onSaveAndClose()">
                {{ isEs ? 'Guardar y cerrar' : 'Save and close' }}
              </button>
            </div>
          </header>

          <div class="drawing-modal-canvas-host">
            <app-weave-canvas
              #canvasRef
              [sceneData]="initialScene"
              [sceneKey]="sceneKey"
              [compact]="false"
              (sceneChange)="onSceneActivity()"
            />
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .drawing-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1200;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: rgba(15, 23, 42, 0.48);
      backdrop-filter: blur(2px);
    }
    .drawing-modal-shell {
      width: min(1100px, 95vw);
      height: min(740px, 88vh);
      display: flex;
      flex-direction: column;
      background: var(--bg, #ffffff);
      color: var(--text, #0f172a);
      border: 1px solid var(--border, #e2e8f0);
      border-radius: 14px;
      box-shadow: 0 20px 50px -12px rgba(15, 23, 42, 0.28);
      overflow: hidden;
    }
    .drawing-modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 16px;
      background: var(--panel, #f8fafc);
      border-bottom: 1px solid var(--border, #e2e8f0);
      flex-shrink: 0;
    }
    .drawing-modal-title-group {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .drawing-modal-icon {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--accent-soft, rgba(37, 99, 235, 0.1));
      color: var(--accent, #2563eb);
      flex-shrink: 0;
    }
    .drawing-modal-title {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.25;
      color: var(--text, #0f172a);
    }
    .drawing-modal-subtitle {
      margin: 2px 0 0;
      font-size: 12px;
      color: var(--muted, #64748b);
      line-height: 1.3;
    }
    .drawing-modal-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-shrink: 0;
    }
    .drawing-empty-notice {
      font-size: 12px;
      color: #dc2626;
      margin-right: 4px;
    }
    .btn-secondary,
    .btn-primary {
      height: 34px;
      padding: 0 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease, opacity 140ms ease;
    }
    .btn-secondary {
      background: var(--bg, #ffffff);
      color: var(--text, #0f172a);
      border: 1px solid var(--border-strong, #cbd5e1);
    }
    .btn-secondary:hover {
      background: var(--soft, #f1f5f9);
    }
    .btn-primary {
      background: var(--accent, #2563eb);
      color: #ffffff;
      border: 1px solid transparent;
    }
    .btn-primary:hover {
      opacity: 0.92;
    }
    .btn-secondary:focus-visible,
    .btn-primary:focus-visible {
      outline: 2px solid var(--accent, #2563eb);
      outline-offset: 2px;
    }
    .drawing-modal-canvas-host {
      flex: 1;
      min-height: 0;
      position: relative;
      display: flex;
    }
    .drawing-modal-canvas-host app-weave-canvas {
      flex: 1;
      width: 100%;
      height: 100%;
      min-height: 0;
    }
    @media (prefers-reduced-motion: reduce) {
      .btn-secondary,
      .btn-primary {
        transition: none;
      }
    }
  `],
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
