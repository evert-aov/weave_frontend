import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

/**
 * Barra de estado móvil compacta de una sola línea (ej. "Pág. 1 de 102 • Guardado local • Carta").
 */
@Component({
  selector: 'app-mobile-status-bar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    <footer class="msb-root" role="status" aria-live="polite">
      <div class="msb-items">
        @for (item of items; track $index; let last = $last) {
          @if (item) {
            <span class="msb-item">{{ item }}</span>
            @if (!last) {
              <span class="msb-dot" aria-hidden="true">•</span>
            }
          }
        }
      </div>
      <ng-content></ng-content>
    </footer>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
    }
    .msb-root {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 14px calc(6px + env(safe-area-inset-bottom, 0px));
      background: var(--bg);
      border-top: 1px solid var(--border);
      color: var(--muted);
      font-size: 11px;
      line-height: 1.3;
      font-variant-numeric: tabular-nums;
    }
    .msb-items {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      overflow-x: auto;
      white-space: nowrap;
      scrollbar-width: none;
    }
    .msb-items::-webkit-scrollbar {
      display: none;
    }
    .msb-item {
      flex-shrink: 0;
    }
    .msb-dot {
      color: var(--faint);
      flex-shrink: 0;
    }
  `,
})
export class MobileStatusBarComponent {
  @Input() items: string[] = [];
}
