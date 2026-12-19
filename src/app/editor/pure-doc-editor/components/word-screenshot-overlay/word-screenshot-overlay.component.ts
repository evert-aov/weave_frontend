import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  Output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';

export interface DocumentCaptureBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

@Component({
  selector: 'app-word-screenshot-overlay',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    @if (isOpen) {
      <div
        class="screenshot-overlay"
        role="dialog"
        aria-modal="true"
        aria-label="Seleccionar área de captura del documento"
        (pointerdown)="onPointerDown($event)"
      >
        <div class="screenshot-hint-pill" (pointerdown)="$event.stopPropagation()">
          <span class="screenshot-hint-dot" aria-hidden="true"></span>
          <span>Arrastra para capturar (desliza hacia los bordes para captura panorámica)</span>
          <button type="button" class="screenshot-cancel-btn" (click)="onCancel()">Cancelar</button>
        </div>

        @if (viewportRect(); as r) {
          <div
            class="screenshot-selection-box"
            [style.left.px]="r.left"
            [style.top.px]="r.top"
            [style.width.px]="r.width"
            [style.height.px]="r.height"
          >
            <span class="screenshot-size-badge">{{ Math.round(r.docWidth) }} × {{ Math.round(r.docHeight) }} px</span>
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .screenshot-overlay {
      position: fixed;
      inset: 0;
      z-index: 1150;
      cursor: crosshair;
      background: rgba(15, 23, 42, 0.22);
      user-select: none;
      touch-action: none;
    }
    .screenshot-hint-pill {
      position: fixed;
      top: 16px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1160;
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 999px;
      background: var(--bg, #ffffff);
      color: var(--text, #0f172a);
      border: 1px solid var(--border-strong, #cbd5e1);
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.16);
      font-size: 12.5px;
      font-weight: 500;
    }
    .screenshot-hint-dot {
      width: 8px;
      height: 8px;
      border-radius: 999px;
      background: var(--accent, #2563eb);
      flex-shrink: 0;
    }
    .screenshot-cancel-btn {
      padding: 3px 10px;
      border-radius: 6px;
      border: 1px solid var(--border-strong, #cbd5e1);
      background: var(--soft, #f1f5f9);
      color: var(--text, #0f172a);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .screenshot-cancel-btn:hover {
      border-color: var(--accent, #2563eb);
      color: var(--accent, #2563eb);
    }
    .screenshot-cancel-btn:focus-visible {
      outline: 2px solid var(--accent, #2563eb);
      outline-offset: 2px;
    }
    .screenshot-selection-box {
      position: fixed;
      border: 2px solid var(--accent, #2563eb);
      background: rgba(37, 99, 235, 0.08);
      box-shadow: 0 0 0 9999px rgba(15, 23, 42, 0.25);
      pointer-events: none;
    }
    .screenshot-size-badge {
      position: absolute;
      right: 6px;
      bottom: 6px;
      padding: 2px 7px;
      border-radius: 4px;
      background: var(--bg, #ffffff);
      color: var(--text, #0f172a);
      border: 1px solid var(--border, #e2e8f0);
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-variant-numeric: tabular-nums;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.12);
    }
  `],
})
export class WordScreenshotOverlayComponent implements OnDestroy {
  @Input() isOpen = false;
  @Input() scrollElement: HTMLElement | null = null;

  @Output() capture = new EventEmitter<DocumentCaptureBounds>();
  @Output() cancel = new EventEmitter<void>();

  protected readonly Math = Math;

  readonly viewportRect = signal<{
    left: number;
    top: number;
    width: number;
    height: number;
    docWidth: number;
    docHeight: number;
  } | null>(null);

  private dragging = false;
  private startDocX = 0;
  private startDocY = 0;
  private currentDocX = 0;
  private currentDocY = 0;
  private lastClientX = 0;
  private lastClientY = 0;
  private autoScrollRaf: number | null = null;

  ngOnDestroy(): void {
    this.stopAutoScroll();
    this.detachListeners();
  }

  onCancel(): void {
    this.resetDrag();
    this.cancel.emit();
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEscape(event: Event): void {
    if (!this.isOpen) return;
    event.preventDefault();
    this.onCancel();
  }

  onPointerDown(event: PointerEvent): void {
    if (!this.isOpen || event.button !== 0) return;
    event.preventDefault();
    const scrollEl = this.scrollElement;
    const rect = scrollEl?.getBoundingClientRect();
    const scrollLeft = scrollEl?.scrollLeft ?? 0;
    const scrollTop = scrollEl?.scrollTop ?? 0;
    const ox = rect ? rect.left : 0;
    const oy = rect ? rect.top : 0;

    this.dragging = true;
    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;
    this.startDocX = event.clientX - ox + scrollLeft;
    this.startDocY = event.clientY - oy + scrollTop;
    this.currentDocX = this.startDocX;
    this.currentDocY = this.startDocY;
    this.updateVisualRect();
    this.attachListeners();
    this.startAutoScrollLoop();
  }

  private readonly onWindowPointerMove = (event: PointerEvent): void => {
    if (!this.dragging) return;
    this.lastClientX = event.clientX;
    this.lastClientY = event.clientY;
    this.syncCurrentFromClient();
    this.updateVisualRect();
  };

  private readonly onWindowWheel = (event: WheelEvent): void => {
    if (!this.dragging || !this.scrollElement) return;
    this.scrollElement.scrollTop += event.deltaY;
    this.scrollElement.scrollLeft += event.deltaX;
    this.syncCurrentFromClient();
    this.updateVisualRect();
  };

  private readonly onWindowPointerUp = (): void => {
    if (!this.dragging) return;
    const left = Math.min(this.startDocX, this.currentDocX);
    const top = Math.min(this.startDocY, this.currentDocY);
    const width = Math.abs(this.currentDocX - this.startDocX);
    const height = Math.abs(this.currentDocY - this.startDocY);
    this.resetDrag();
    if (width >= 8 && height >= 8) {
      this.capture.emit({ left, top, width, height });
    }
  };

  private syncCurrentFromClient(): void {
    const scrollEl = this.scrollElement;
    const rect = scrollEl?.getBoundingClientRect();
    const scrollLeft = scrollEl?.scrollLeft ?? 0;
    const scrollTop = scrollEl?.scrollTop ?? 0;
    const ox = rect ? rect.left : 0;
    const oy = rect ? rect.top : 0;
    this.currentDocX = this.lastClientX - ox + scrollLeft;
    this.currentDocY = this.lastClientY - oy + scrollTop;
  }

  private updateVisualRect(): void {
    const scrollEl = this.scrollElement;
    const rect = scrollEl?.getBoundingClientRect();
    const scrollLeft = scrollEl?.scrollLeft ?? 0;
    const scrollTop = scrollEl?.scrollTop ?? 0;
    const ox = rect ? rect.left : 0;
    const oy = rect ? rect.top : 0;

    const minDocX = Math.min(this.startDocX, this.currentDocX);
    const minDocY = Math.min(this.startDocY, this.currentDocY);
    const docWidth = Math.abs(this.currentDocX - this.startDocX);
    const docHeight = Math.abs(this.currentDocY - this.startDocY);

    const viewLeft = minDocX - scrollLeft + ox;
    const viewTop = minDocY - scrollTop + oy;
    const viewRight = viewLeft + docWidth;
    const viewBottom = viewTop + docHeight;

    const clipLeft = rect ? Math.max(rect.left, viewLeft) : Math.max(0, viewLeft);
    const clipTop = rect ? Math.max(rect.top, viewTop) : Math.max(0, viewTop);
    const clipRight = rect ? Math.min(rect.right, viewRight) : viewRight;
    const clipBottom = rect ? Math.min(rect.bottom, viewBottom) : viewBottom;

    this.viewportRect.set({
      left: clipLeft,
      top: clipTop,
      width: Math.max(0, clipRight - clipLeft),
      height: Math.max(0, clipBottom - clipTop),
      docWidth,
      docHeight,
    });
  }

  private startAutoScrollLoop(): void {
    const tick = () => {
      if (!this.dragging) return;
      const scrollEl = this.scrollElement;
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect();
        const edge = 48;
        let dy = 0;
        if (this.lastClientY > rect.bottom - edge) {
          dy = Math.min(24, Math.max(6, (this.lastClientY - (rect.bottom - edge)) * 0.45));
        } else if (this.lastClientY < rect.top + edge) {
          dy = -Math.min(24, Math.max(6, (rect.top + edge - this.lastClientY) * 0.45));
        }
        if (dy !== 0) {
          const prevTop = scrollEl.scrollTop;
          scrollEl.scrollTop += dy;
          if (scrollEl.scrollTop !== prevTop) {
            this.syncCurrentFromClient();
            this.updateVisualRect();
          }
        }
      }
      this.autoScrollRaf = requestAnimationFrame(tick);
    };
    this.autoScrollRaf = requestAnimationFrame(tick);
  }

  private stopAutoScroll(): void {
    if (this.autoScrollRaf !== null) {
      cancelAnimationFrame(this.autoScrollRaf);
      this.autoScrollRaf = null;
    }
  }

  private attachListeners(): void {
    window.addEventListener('pointermove', this.onWindowPointerMove);
    window.addEventListener('pointerup', this.onWindowPointerUp, { once: true });
    window.addEventListener('pointercancel', this.onWindowPointerUp, { once: true });
    window.addEventListener('wheel', this.onWindowWheel, { passive: true });
  }

  private detachListeners(): void {
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    window.removeEventListener('pointercancel', this.onWindowPointerUp);
    window.removeEventListener('wheel', this.onWindowWheel);
  }

  private resetDrag(): void {
    this.dragging = false;
    this.stopAutoScroll();
    this.detachListeners();
    this.viewportRect.set(null);
  }
}
