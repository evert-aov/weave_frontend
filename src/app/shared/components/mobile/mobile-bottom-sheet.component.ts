import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent } from '../icon/icon.component';
import { ViewportService } from '../../../core/services/viewport.service';

export type MobileSheetState = 'collapsed' | 'half' | 'expanded';

/**
 * Bottom sheet colapsable reutilizable para herramientas de editores en móvil.
 * Cuando se abre el teclado virtual, pasa automáticamente a una barra compacta
 * de una sola fila con scroll horizontal para mantener accesibles las opciones
 * de la sección activa sin tapar el área de escritura.
 */
@Component({
  selector: 'app-mobile-bottom-sheet',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  template: `
    <section
      class="mbs-root"
      [class.mbs-collapsed]="!isKeyboardBar() && effectiveState() === 'collapsed'"
      [class.mbs-expanded]="!isKeyboardBar() && effectiveState() === 'expanded'"
      [class.mbs-keyboard-bar]="isKeyboardBar()"
      [attr.aria-label]="ariaLabel"
    >
      @if (!isKeyboardBar()) {
        <div
          class="mbs-handle-zone"
          (pointerdown)="onHandlePointerDown($event)"
          (pointerup)="onHandlePointerUp($event)"
          (click)="onHandleClick()"
        >
          <span class="mbs-handle" aria-hidden="true"></span>
        </div>

        <div class="mbs-header">
          <div class="mbs-header-left">
            <div class="mbs-title-anchor">
              <button
                type="button"
                class="mbs-title-btn"
                (click)="onTitleClick()"
                [attr.aria-expanded]="showTitleChevron ? titleMenuOpen : effectiveState() !== 'collapsed'"
              >
                <span class="mbs-title">{{ title }}</span>
                @if (showTitleChevron) {
                  <app-icon [name]="titleMenuOpen ? 'up' : 'down'" [size]="14"></app-icon>
                }
              </button>
              <ng-content select="[sheetTitleMenu]"></ng-content>
            </div>

            @if (showAiButton) {
              <button
                type="button"
                class="mbs-ai-chip"
                (click)="aiClick.emit()"
                [title]="aiLabel"
              >
                <span>{{ aiLabel }}</span>
                <app-icon name="sparkles" [size]="13"></app-icon>
              </button>
            }

            <ng-content select="[sheetHeaderExtra]"></ng-content>
          </div>

          <div class="mbs-header-right">
            <button
              type="button"
              class="mbs-icon-btn"
              (click)="toggleCollapsed()"
              [attr.aria-label]="effectiveState() === 'collapsed' ? 'Expandir herramientas' : 'Contraer herramientas'"
              [title]="effectiveState() === 'collapsed' ? 'Expandir' : 'Contraer'"
            >
              <app-icon [name]="effectiveState() === 'collapsed' ? 'maximize' : 'minimize'" [size]="15"></app-icon>
            </button>

            @if (showSearchButton) {
              <button
                type="button"
                class="mbs-icon-btn"
                (click)="searchClick.emit()"
                aria-label="Buscar"
                title="Buscar"
              >
                <app-icon name="search" [size]="16"></app-icon>
              </button>
            }
          </div>
        </div>
      }

      @if (isKeyboardBar() || effectiveState() !== 'collapsed') {
        <div class="mbs-body" [class.mbs-body-single-row]="isKeyboardBar()">
          <ng-content></ng-content>
        </div>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
      z-index: 25;
    }
    .mbs-root {
      display: flex;
      flex-direction: column;
      background: var(--bg);
      color: var(--text);
      border-top: 1px solid var(--border);
      border-radius: 16px 16px 0 0;
      box-shadow: 0 -6px 20px rgb(0 0 0 / 8%);
      transition: max-height 160ms ease;
    }
    .mbs-root.mbs-keyboard-bar {
      border-radius: 0;
      box-shadow: 0 -2px 10px rgb(0 0 0 / 6%);
    }
    :host-context(body.dark) .mbs-root {
      box-shadow: none;
      border-top-color: var(--border-strong);
    }
    .mbs-handle-zone {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 8px 0 4px;
      cursor: pointer;
      touch-action: none;
    }
    .mbs-handle {
      width: 34px;
      height: 4px;
      border-radius: 999px;
      background: var(--border-strong);
    }
    .mbs-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 2px 12px 8px;
    }
    .mbs-collapsed .mbs-header {
      padding-bottom: 6px;
    }
    .mbs-header-left,
    .mbs-header-right {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }
    .mbs-title-anchor {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .mbs-title-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 6px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 600;
      color: var(--text);
      transition: background-color 120ms ease;
    }
    .mbs-title-btn:hover {
      background: var(--soft);
    }
    .mbs-title-btn:focus-visible,
    .mbs-ai-chip:focus-visible,
    .mbs-icon-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .mbs-ai-chip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 4px 10px;
      border-radius: 8px;
      background: var(--soft);
      border: 1px solid var(--border);
      color: var(--text);
      font-size: 12px;
      font-weight: 600;
      transition: background-color 120ms ease, border-color 120ms ease;
    }
    .mbs-ai-chip:hover {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
    }
    .mbs-icon-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 34px;
      height: 34px;
      border-radius: 8px;
      color: var(--muted);
      transition: background-color 120ms ease, color 120ms ease;
    }
    .mbs-icon-btn:hover {
      background: var(--soft);
      color: var(--text);
    }
    .mbs-body {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 0 12px 10px;
      max-height: min(38dvh, 260px);
      overflow-y: auto;
      overscroll-behavior: contain;
      scrollbar-width: thin;
    }
    .mbs-expanded .mbs-body {
      max-height: min(56dvh, 420px);
    }
    .mbs-body.mbs-body-single-row {
      flex-direction: row;
      flex-wrap: nowrap;
      align-items: center;
      gap: 6px;
      padding: 6px 10px;
      max-height: 48px;
      overflow-x: auto;
      overflow-y: hidden;
      touch-action: pan-x;
      scrollbar-width: none;
    }
    .mbs-body.mbs-body-single-row::-webkit-scrollbar {
      display: none;
    }
    @media (prefers-reduced-motion: reduce) {
      .mbs-root {
        transition: none;
      }
    }
  `,
})
export class MobileBottomSheetComponent {
  private readonly viewport = inject(ViewportService);

  @Input() title = 'Home';
  @Input() ariaLabel = 'Herramientas móviles';
  @Input() showTitleChevron = false;
  @Input() titleMenuOpen = false;
  @Input() showAiButton = true;
  @Input() aiLabel = 'AI';
  @Input() showSearchButton = true;
  @Input() collapseOnKeyboard = true;

  @Input()
  set state(value: MobileSheetState) {
    this.internalState.set(value);
  }

  @Output() readonly stateChange = new EventEmitter<MobileSheetState>();
  @Output() readonly titleClick = new EventEmitter<void>();
  @Output() readonly aiClick = new EventEmitter<void>();
  @Output() readonly searchClick = new EventEmitter<void>();

  readonly internalState = signal<MobileSheetState>('half');
  private pointerStartY: number | null = null;
  private dragged = false;

  isKeyboardBar(): boolean {
    return this.collapseOnKeyboard && this.viewport.keyboardOpen();
  }

  effectiveState(): MobileSheetState {
    return this.internalState();
  }

  toggleCollapsed(): void {
    const next: MobileSheetState = this.internalState() === 'collapsed' ? 'half' : 'collapsed';
    this.setState(next);
  }

  onTitleClick(): void {
    if (this.internalState() === 'collapsed') {
      this.setState('half');
    } else {
      this.titleClick.emit();
    }
  }

  onHandlePointerDown(event: PointerEvent): void {
    this.pointerStartY = event.clientY;
    this.dragged = false;
  }

  onHandlePointerUp(event: PointerEvent): void {
    if (this.pointerStartY === null) return;
    const deltaY = event.clientY - this.pointerStartY;
    this.pointerStartY = null;
    if (Math.abs(deltaY) < 22) return;
    this.dragged = true;
    const current = this.internalState();
    if (deltaY > 0) {
      this.setState(current === 'expanded' ? 'half' : 'collapsed');
    } else {
      this.setState(current === 'collapsed' ? 'half' : 'expanded');
    }
  }

  onHandleClick(): void {
    if (this.dragged) {
      this.dragged = false;
      return;
    }
    this.toggleCollapsed();
  }

  private setState(next: MobileSheetState): void {
    this.internalState.set(next);
    this.stateChange.emit(next);
  }
}
