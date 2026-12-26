import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

export type EditorToastTone = 'loading' | 'info' | 'success' | 'error';

/**
 * Notificación flotante compartida para todos los editores de Weave (Word, PDF, Excel, Pizarra, etc.).
 * Ubicada de forma discreta abajo a la derecha, respetando tema claro/oscuro y sin obstruir la edición.
 */
@Component({
  selector: 'app-editor-toast',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    @if (text) {
      <div class="wet-container no-print" role="status" aria-live="polite">
        <div
          class="wet-card"
          [class.wet-dark]="darkMode"
          [class.wet-loading]="tone === 'loading'"
          [class.wet-info]="tone === 'info'"
          [class.wet-success]="tone === 'success'"
          [class.wet-error]="tone === 'error'"
        >
          @if (tone === 'loading') {
            <svg class="wet-icon wet-spin wet-icon-loading" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="3" opacity="0.25"></circle>
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round"></path>
            </svg>
          } @else if (tone === 'success') {
            <svg class="wet-icon wet-icon-success" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"></circle>
              <path d="m9 12 2 2 4-4"></path>
            </svg>
          } @else if (tone === 'error') {
            <svg class="wet-icon wet-icon-error" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          } @else {
            <svg class="wet-icon wet-icon-info" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="16" x2="12" y2="12"></line>
              <line x1="12" y1="8" x2="12.01" y2="8"></line>
            </svg>
          }

          <span class="wet-text">{{ text }}</span>

          @if (dismissible) {
            <button
              type="button"
              class="wet-close"
              (click)="dismiss.emit()"
              aria-label="Cerrar notificación"
              title="Cerrar"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          }
        </div>
      </div>
    }
  `,
  styles: `
    .wet-container {
      position: fixed;
      bottom: 44px;
      right: 20px;
      z-index: 70;
      max-width: min(380px, calc(100vw - 32px));
      pointer-events: none;
    }
    .wet-card {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 14px;
      border-radius: 8px;
      border: 1px solid #e2e8f0;
      background: rgba(255, 255, 255, 0.96);
      color: #334155;
      font-size: 12px;
      font-weight: 500;
      line-height: 1.35;
      box-shadow: 0 10px 24px -6px rgba(15, 23, 42, 0.16);
      backdrop-filter: blur(6px);
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }
    .wet-card.wet-dark {
      background: rgba(15, 23, 42, 0.96);
      border-color: #334155;
      color: #f1f5f9;
    }
    .wet-card.wet-success {
      background: rgba(236, 253, 245, 0.96);
      border-color: #a7f3d0;
      color: #047857;
    }
    .wet-card.wet-dark.wet-success {
      background: rgba(6, 78, 59, 0.96);
      border-color: #065f46;
      color: #a7f3d0;
    }
    .wet-card.wet-error {
      background: rgba(254, 242, 242, 0.96);
      border-color: #fecaca;
      color: #b91c1c;
    }
    .wet-card.wet-dark.wet-error {
      background: rgba(69, 10, 10, 0.96);
      border-color: #991b1b;
      color: #fecaca;
    }
    .wet-icon {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    .wet-icon-loading { color: #059669; }
    .wet-icon-success { color: #10b981; }
    .wet-icon-error { color: #ef4444; }
    .wet-icon-info { color: #3b82f6; }
    .wet-spin {
      animation: wetSpin 0.75s linear infinite;
    }
    @keyframes wetSpin {
      to { transform: rotate(360deg); }
    }
    .wet-text {
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .wet-close {
      margin-left: 4px;
      padding: 2px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: currentColor;
      opacity: 0.65;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .wet-close:hover {
      opacity: 1;
    }
    .wet-close svg {
      width: 14px;
      height: 14px;
    }
  `,
})
export class EditorToastComponent {
  @Input() text: string | null = null;
  @Input() tone: EditorToastTone = 'info';
  @Input() dismissible = false;
  @Input() darkMode = false;
  @Output() dismiss = new EventEmitter<void>();
}
