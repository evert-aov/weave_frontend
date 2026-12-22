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
  templateUrl: './word-floating-artwork.component.html',
  styleUrl: './word-floating-artwork.component.css',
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
