import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent, IconName } from '../icon/icon.component';

/**
 * Shell estructural reutilizable para todos los modales de Weave:
 * backdrop con blur, caja redondeada, encabezado con ícono/título/cerrar, `Esc`, cuerpo y slot `[modalFooter]`.
 */
@Component({
  selector: 'app-modal-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  template: `
    <div class="wms-backdrop" (click)="closeOnBackdrop && closed.emit()">
      <div
        class="wms-dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="title"
        [style.maxWidth]="maxWidth"
        (click)="$event.stopPropagation()"
      >
        <header class="wms-header">
          <div class="wms-header-left">
            @if (icon) {
              <span class="wms-icon">
                <app-icon [name]="icon" [size]="18" />
              </span>
            }
            <div class="wms-copy">
              <h2>{{ title }}</h2>
              @if (subtitle) {
                <p>{{ subtitle }}</p>
              }
            </div>
          </div>
          <button type="button" class="wms-close" (click)="closed.emit()" aria-label="Close">
            <app-icon name="close" [size]="18" />
          </button>
        </header>

        <div class="wms-body">
          <ng-content></ng-content>
        </div>

        <footer class="wms-footer">
          <ng-content select="[modalFooter]"></ng-content>
        </footer>
      </div>
    </div>
  `,
  styles: `
    .wms-backdrop {
      position: fixed;
      inset: 0;
      z-index: 120;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: rgb(15 23 42 / 38%);
      backdrop-filter: blur(4px);
    }
    .wms-dialog {
      width: 100%;
      max-height: min(720px, calc(100dvh - 40px));
      display: flex;
      flex-direction: column;
      overflow: hidden;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      box-shadow: 0 24px 64px -12px rgb(15 23 42 / 28%);
    }
    .wms-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 18px 22px;
      border-bottom: 1px solid var(--border);
      background: var(--bg);
    }
    .wms-header-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .wms-icon {
      width: 38px;
      height: 38px;
      flex: 0 0 38px;
      border-radius: 11px;
      display: grid;
      place-items: center;
      background: var(--accent);
      color: var(--bg);
    }
    .wms-copy h2 {
      margin: 0;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: var(--text);
    }
    .wms-copy p {
      margin: 2px 0 0;
      font-size: 12.5px;
      color: var(--muted);
    }
    .wms-close {
      width: 32px;
      height: 32px;
      display: grid;
      place-items: center;
      border-radius: 8px;
      color: var(--muted);
      transition: background-color 140ms ease, color 140ms ease;
    }
    .wms-close:hover {
      background: var(--soft);
      color: var(--text);
    }
    .wms-body {
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .wms-footer:empty {
      display: none;
    }
    .wms-footer {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
      padding: 14px 22px 18px;
      border-top: 1px solid var(--border);
      background: var(--bg);
    }
    @media (max-width: 767px) {
      .wms-backdrop {
        padding: 0;
        align-items: flex-end;
      }
      .wms-dialog {
        width: 100vw;
        max-width: 100vw !important;
        max-height: 92dvh;
        border-radius: 16px 16px 0 0;
        border-left: 0;
        border-right: 0;
        border-bottom: 0;
      }
      .wms-header {
        padding: 14px 16px;
      }
      .wms-footer {
        flex-direction: column;
        align-items: stretch;
        padding: 12px 16px calc(14px + env(safe-area-inset-bottom, 0px));
      }
    }
  `,
})
export class ModalShellComponent {
  @Input() title = '';
  @Input() subtitle = '';
  @Input() icon?: IconName;
  @Input() maxWidth = '980px';
  @Input() closeOnBackdrop = true;
  @Output() closed = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
