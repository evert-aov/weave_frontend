import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { I18nService } from '../../../core/services/i18n.service';

@Component({
  selector: 'app-block-vertical-resize',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  template: `
    @if (!readOnly()) {
      <div
        class="block-vresize-handle"
        [class.is-resizing]="resizing()"
        role="separator"
        aria-orientation="horizontal"
        tabindex="0"
        [attr.aria-label]="labelText()"
        [attr.aria-valuemin]="minHeight()"
        [attr.aria-valuemax]="maxHeight()"
        [attr.aria-valuenow]="height()"
        [title]="hintText()"
        (pointerdown)="onPointerDown($event)"
        (dblclick)="onDoubleClick($event)"
        (keydown)="onKeyDown($event)"
      >
        <span class="block-vresize-grip" aria-hidden="true"></span>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        width: 100%;
      }
      .block-vresize-handle {
        position: relative;
        height: 11px;
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: ns-resize;
        user-select: none;
        touch-action: none;
        background: transparent;
        border-top: 1px solid var(--border, #e2e8f0);
        transition: background-color 0.15s ease;
      }
      .block-vresize-handle:hover,
      .block-vresize-handle:focus-visible,
      .block-vresize-handle.is-resizing {
        background: color-mix(in srgb, var(--accent, #2563eb) 10%, transparent);
        outline: none;
      }
      .block-vresize-grip {
        width: 42px;
        height: 4px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--muted, #94a3b8) 45%, transparent);
        transition: background-color 0.15s ease, width 0.15s ease;
      }
      .block-vresize-handle:hover .block-vresize-grip,
      .block-vresize-handle:focus-visible .block-vresize-grip,
      .block-vresize-handle.is-resizing .block-vresize-grip {
        width: 64px;
        background: var(--accent, #2563eb);
      }
    `,
  ],
})
export class BlockVerticalResizeComponent implements OnDestroy {
  readonly height = input.required<number>();
  readonly minHeight = input<number>(120);
  readonly maxHeight = input<number>(1400);
  readonly defaultHeight = input<number>(460);
  readonly readOnly = input<boolean>(false);

  readonly heightChange = output<number>();
  readonly heightCommit = output<number>();
  readonly resetRequested = output<void>();

  readonly resizing = signal(false);

  private readonly i18n = inject(I18nService, { optional: true });
  private cleanupDrag: (() => void) | null = null;
  private latestHeight = 0;

  labelText(): string {
    return this.i18n?.t('block.resize.label') ?? 'Ajustar altura del bloque';
  }

  hintText(): string {
    return (
      this.i18n?.t('block.resize.hint') ??
      'Arrastra verticalmente para ajustar altura (doble clic para restablecer)'
    );
  }

  onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.readOnly()) return;
    event.preventDefault();
    event.stopPropagation();

    const startY = event.clientY;
    const startHeight = this.height();
    this.latestHeight = startHeight;
    this.resizing.set(true);

    const clamp = (val: number): number =>
      Math.max(this.minHeight(), Math.min(this.maxHeight(), Math.round(val)));

    const onMove = (e: PointerEvent) => {
      const next = clamp(startHeight + (e.clientY - startY));
      if (next !== this.latestHeight) {
        this.latestHeight = next;
        this.heightChange.emit(next);
      }
    };

    const finish = () => {
      this.resizing.set(false);
      this.detachDrag();
      this.heightCommit.emit(this.latestHeight);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finish, { once: true });
    window.addEventListener('pointercancel', finish, { once: true });
    this.cleanupDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }

  onDoubleClick(event: MouseEvent): void {
    if (this.readOnly()) return;
    event.preventDefault();
    event.stopPropagation();
    const fallback = Math.max(this.minHeight(), Math.min(this.maxHeight(), this.defaultHeight()));
    this.heightChange.emit(fallback);
    this.heightCommit.emit(fallback);
    this.resetRequested.emit();
  }

  onKeyDown(event: KeyboardEvent): void {
    if (this.readOnly()) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? 64 : 24;
    const delta = event.key === 'ArrowDown' ? step : -step;
    const next = Math.max(this.minHeight(), Math.min(this.maxHeight(), Math.round(this.height() + delta)));
    this.heightChange.emit(next);
    this.heightCommit.emit(next);
  }

  ngOnDestroy(): void {
    this.detachDrag();
  }

  private detachDrag(): void {
    this.cleanupDrag?.();
    this.cleanupDrag = null;
  }
}
