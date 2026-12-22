import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../icon/icon.component';

/**
 * Control compartido de zoom (- / % / + / Ajustar) para Word, Excel, PDF, Pizarra y Notas.
 */
@Component({
  selector: 'app-zoom-control',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  template: `
    <div class="wzc-root" [class.compact]="compact">
      <button
        type="button"
        class="wzc-btn"
        [disabled]="zoom <= min"
        (click)="stepBy(-step)"
        [title]="zoomOutTitle"
      >
        <app-icon name="zoom-out" [size]="compact ? 12 : 13" />
      </button>
      <button
        type="button"
        class="wzc-label font-mono"
        (click)="reset()"
        title="100%"
      >
        {{ percent }}%
      </button>
      <button
        type="button"
        class="wzc-btn"
        [disabled]="zoom >= max"
        (click)="stepBy(step)"
        [title]="zoomInTitle"
      >
        <app-icon name="zoom-in" [size]="compact ? 12 : 13" />
      </button>
      @if (showFit) {
        <button
          type="button"
          class="wzc-fit"
          (click)="fit.emit()"
        >
          {{ fitLabel }}
        </button>
      }
    </div>
  `,
  styles: `
    .wzc-root {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .wzc-btn,
    .wzc-fit {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      height: 22px;
      padding: 0 6px;
      border-radius: 5px;
      border: 1px solid var(--ribbon-border, var(--border));
      background: var(--ribbon-panel, var(--bg));
      color: var(--ribbon-text, var(--text));
      font-size: 11px;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .wzc-btn:hover:not(:disabled),
    .wzc-fit:hover:not(:disabled) {
      background: var(--ribbon-hover, var(--soft));
      border-color: var(--ribbon-border-strong, var(--border-strong));
    }
    .wzc-btn:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .wzc-label {
      min-width: 42px;
      height: 22px;
      padding: 0 4px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      color: var(--ribbon-text, var(--text));
      font-size: 11px;
      text-align: center;
      font-variant-numeric: tabular-nums;
      cursor: pointer;
    }
    .wzc-label:hover {
      background: var(--ribbon-hover, var(--soft));
    }
  `,
})
export class ZoomControlComponent {
  @Input() zoom = 1;
  @Input() min = 0.4;
  @Input() max = 2.5;
  @Input() step = 0.15;
  @Input() showFit = false;
  @Input() compact = false;
  @Input() fitLabel = 'Ajustar';
  @Input() zoomOutTitle = 'Zoom -';
  @Input() zoomInTitle = 'Zoom +';

  @Output() zoomChange = new EventEmitter<number>();
  @Output() fit = new EventEmitter<void>();

  get percent(): number {
    return Math.round(this.zoom * 100);
  }

  stepBy(delta: number): void {
    const next = Math.max(this.min, Math.min(this.max, Number((this.zoom + delta).toFixed(2))));
    this.zoomChange.emit(next);
  }

  reset(): void {
    this.zoomChange.emit(1);
  }
}
