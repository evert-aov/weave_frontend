import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnChanges,
  Output,
  ViewChild,
} from '@angular/core';
import type { DocFloatingArtwork } from '../../models/word-document.model';
import { paintFloatingArtworkItem } from '../../../pure-sheet-editor/services/artwork-canvas-renderer';
import { paintCanvasSceneFit } from '../../../pure-canvas-editor/engine/canvas-renderer';

@Component({
  selector: 'app-word-floating-artwork',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="doc-artwork"
      role="img"
      [attr.aria-label]="artwork.kind === 'drawing' ? 'Dibujo vectorial' : artwork.kind === 'icon' ? 'Icono ' + artwork.itemId : 'Forma ' + artwork.itemId"
      [class.selected]="selected"
      [class.readonly]="readOnly"
      (pointerdown)="begin($event, false)"
      (dblclick)="onDoubleClick($event)"
    >
      <canvas #artworkCanvas class="doc-artwork-canvas"></canvas>
      @if (selected && !readOnly) {
        <div class="doc-artwork-actions" (pointerdown)="$event.stopPropagation()">
          @if (artwork.kind === 'drawing') {
            <button
              type="button"
              class="doc-artwork-action-btn"
              aria-label="Editar dibujo"
              title="Editar dibujo en lienzo"
              (click)="onEdit($event)"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
              <span>Editar</span>
            </button>
          }
          <button
            type="button"
            class="doc-artwork-delete"
            aria-label="Eliminar dibujo"
            title="Eliminar"
            (click)="onRemove($event)"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
        <button
          type="button"
          class="doc-artwork-resize"
          aria-label="Cambiar tamaño del dibujo"
          title="Arrastrar para cambiar tamaño"
          (pointerdown)="begin($event, true)"
        ></button>
      }
    </div>
  `,
  styles: [`
    :host {
      display: block;
      position: absolute;
      z-index: 35;
      pointer-events: auto;
    }
    .doc-artwork {
      position: relative;
      width: 100%;
      height: 100%;
      cursor: move;
      user-select: none;
      border-radius: 4px;
      transition: outline-color 140ms ease;
    }
    .doc-artwork.readonly {
      cursor: default;
    }
    .doc-artwork.selected {
      outline: 2px solid var(--accent, #2563eb);
      outline-offset: 2px;
    }
    .doc-artwork-canvas {
      display: block;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    .doc-artwork-actions {
      position: absolute;
      top: -30px;
      right: -2px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .doc-artwork-action-btn {
      height: 24px;
      padding: 0 8px;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border-radius: 6px;
      background: var(--bg, #ffffff);
      color: var(--text, #0f172a);
      border: 1px solid var(--border-strong, #cbd5e1);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
      font-size: 11px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
    }
    .doc-artwork-action-btn:hover {
      background: var(--soft, #f1f5f9);
      border-color: var(--accent, #2563eb);
      color: var(--accent, #2563eb);
    }
    .doc-artwork-delete {
      width: 24px;
      height: 24px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: 6px;
      background: var(--bg, #ffffff);
      color: var(--muted, #475569);
      border: 1px solid var(--border-strong, #cbd5e1);
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.1);
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
    }
    .doc-artwork-delete:hover {
      background: var(--soft, #f1f5f9);
      color: #dc2626;
      border-color: #fca5a5;
    }
    .doc-artwork-action-btn:focus-visible,
    .doc-artwork-delete:focus-visible,
    .doc-artwork-resize:focus-visible {
      outline: 2px solid var(--accent, #2563eb);
      outline-offset: 2px;
    }
    .doc-artwork-resize {
      position: absolute;
      right: -6px;
      bottom: -6px;
      width: 12px;
      height: 12px;
      padding: 0;
      background: var(--accent, #2563eb);
      border: 2px solid var(--bg, #ffffff);
      border-radius: 999px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
      cursor: nwse-resize;
      transition: transform 140ms ease;
    }
    .doc-artwork-resize:hover {
      transform: scale(1.15);
    }
    @media (prefers-reduced-motion: reduce) {
      .doc-artwork,
      .doc-artwork-delete,
      .doc-artwork-resize {
        transition: none;
      }
    }
  `],
})
export class WordFloatingArtworkComponent implements AfterViewInit, OnChanges {
  @Input({ required: true }) artwork!: DocFloatingArtwork;
  @Input() selected = false;
  @Input() zoom = 1;
  @Input() readOnly = false;
  @Input() darkMode = false;

  @Output() select = new EventEmitter<void>();
  @Output() beginChange = new EventEmitter<void>();
  @Output() geometryChange = new EventEmitter<Pick<DocFloatingArtwork, 'x' | 'y' | 'width' | 'height'>>();
  @Output() endChange = new EventEmitter<void>();
  @Output() remove = new EventEmitter<void>();
  @Output() edit = new EventEmitter<void>();

  private canvasEl?: HTMLCanvasElement;
  private drag?: {
    clientX: number;
    clientY: number;
    x: number;
    y: number;
    width: number;
    height: number;
    resize: boolean;
  };

  @ViewChild('artworkCanvas') set artworkCanvas(el: ElementRef<HTMLCanvasElement> | undefined) {
    this.canvasEl = el?.nativeElement;
    if (this.canvasEl) this.paintCanvas();
  }

  ngAfterViewInit(): void {
    this.paintCanvas();
  }

  ngOnChanges(): void {
    this.paintCanvas();
  }

  paintCanvas(): void {
    const canvas = this.canvasEl;
    if (!canvas || !this.artwork) return;
    const w = Math.max(16, Math.round(this.artwork.width));
    const h = Math.max(16, Math.round(this.artwork.height));
    const dpr = Math.min(2, (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW) canvas.width = targetW;
    if (canvas.height !== targetH) canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    const art = this.artwork;
    if (art.kind === 'drawing') {
      if (art.sceneData?.elements?.length) {
        paintCanvasSceneFit(ctx, art.sceneData.elements, w, h, this.darkMode, 10);
      }
    } else {
      paintFloatingArtworkItem(ctx, { ...art, kind: art.kind }, {
        x: 0,
        y: 0,
        selected: false,
        isDark: this.darkMode,
        interactiveButtons: false,
      });
    }
    ctx.restore();
  }

  begin(event: PointerEvent, resize: boolean): void {
    if (this.readOnly || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    this.select.emit();
    this.beginChange.emit();
    this.drag = {
      clientX: event.clientX,
      clientY: event.clientY,
      x: this.artwork.x,
      y: this.artwork.y,
      width: this.artwork.width,
      height: this.artwork.height,
      resize,
    };
  }

  onRemove(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.remove.emit();
  }

  onEdit(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.edit.emit();
  }

  onDoubleClick(event: MouseEvent): void {
    if (this.readOnly || this.artwork.kind !== 'drawing') return;
    event.preventDefault();
    event.stopPropagation();
    this.edit.emit();
  }

  @HostListener('window:pointermove', ['$event'])
  move(event: PointerEvent): void {
    if (!this.drag) return;
    const d = this.drag;
    const scale = Math.max(0.1, this.zoom || 1);
    const dx = (event.clientX - d.clientX) / scale;
    const dy = (event.clientY - d.clientY) / scale;
    this.geometryChange.emit(
      d.resize
        ? {
            x: d.x,
            y: d.y,
            width: Math.max(24, Math.round(d.width + dx)),
            height: Math.max(24, Math.round(d.height + dy)),
          }
        : {
            x: Math.max(0, Math.round(d.x + dx)),
            y: Math.max(0, Math.round(d.y + dy)),
            width: d.width,
            height: d.height,
          },
    );
  }

  @HostListener('window:pointerup')
  @HostListener('window:pointercancel')
  finish(): void {
    if (!this.drag) return;
    this.drag = undefined;
    this.endChange.emit();
  }
}
