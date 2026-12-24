import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { I18nService } from '../../../../core/services/i18n.service';

export type WordImageWrapMode = 'inline' | 'square' | 'tight' | 'behind' | 'infront';
export type WordImageAlignMode = 'left' | 'center' | 'right';

export interface WordSelectedImageProps {
  nodeId: string;
  width: number;
  height: number;
  x: number;
  y: number;
  pageIndex: number;
  pageCount: number;
  wrap: WordImageWrapMode;
  align: WordImageAlignMode;
  sheetId: string | null;
  isDrawing: boolean;
  maxWidth: number;
  pageWidth: number;
  pageHeight: number;
}

@Component({
  selector: 'app-word-image-properties-sidebar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './word-image-properties-sidebar.component.html',
  styleUrl: './word-image-properties-sidebar.component.css',
})
export class WordImagePropertiesSidebarComponent implements OnChanges {
  @Input() isOpen = false;
  @Input() darkMode = false;
  @Input() image: WordSelectedImageProps | null = null;

  @Output() close = new EventEmitter<void>();
  @Output() resizeImage = new EventEmitter<{ width: number; height: number }>();
  @Output() wrapChange = new EventEmitter<WordImageWrapMode>();
  @Output() alignChange = new EventEmitter<WordImageAlignMode>();
  @Output() positionChange = new EventEmitter<{ x: number; y: number; pageIndex?: number }>();
  @Output() editChart = new EventEmitter<string>();
  @Output() editDrawing = new EventEmitter<void>();
  @Output() addCaption = new EventEmitter<void>();
  @Output() deleteImage = new EventEmitter<void>();

  private readonly i18n = inject(I18nService, { optional: true });

  readonly lockAspect = signal(true);
  widthDraft = 300;
  heightDraft = 200;
  xDraft = 0;
  yDraft = 0;
  pageDraft = 1;

  readonly wrapOptions: ReadonlyArray<{ id: WordImageWrapMode; labelKey: string; labelFallback: string; hintKey: string; hintFallback: string }> = [
    { id: 'inline', labelKey: 'word.image.wrap_inline_short', labelFallback: 'En línea', hintKey: 'word.image.wrap_inline_hint', hintFallback: 'Se comporta como texto dentro del párrafo' },
    { id: 'square', labelKey: 'word.image.wrap_square_short', labelFallback: 'Al lado', hintKey: 'word.image.wrap_square_hint', hintFallback: 'El texto rodea el cuadro del objeto' },
    { id: 'tight', labelKey: 'word.image.wrap_tight_short', labelFallback: 'Entre el texto', hintKey: 'word.image.wrap_tight_hint', hintFallback: 'El texto se ajusta cerca de los bordes' },
    { id: 'behind', labelKey: 'word.image.wrap_behind', labelFallback: 'Detrás del texto', hintKey: 'word.image.wrap_behind_hint', hintFallback: 'Queda detrás y puede moverse libremente' },
    { id: 'infront', labelKey: 'word.image.wrap_infront', labelFallback: 'Delante del texto', hintKey: 'word.image.wrap_infront_hint', hintFallback: 'Flota delante y se arrastra a cualquier lugar' },
  ];

  t(key: string, fallback: string): string {
    return this.i18n?.tf ? this.i18n.tf(key, fallback) : fallback;
  }

  readonly widthPresets = [25, 50, 75, 100];

  ngOnChanges(): void {
    if (!this.image) return;
    this.widthDraft = Math.round(this.image.width);
    this.heightDraft = Math.round(this.image.height);
    this.xDraft = Math.round(this.image.x);
    this.yDraft = Math.round(this.image.y);
    this.pageDraft = this.image.pageIndex + 1;
  }

  get isFreePositionMode(): boolean {
    return this.image?.wrap === 'infront' || this.image?.wrap === 'behind';
  }

  onWidthInput(raw: number): void {
    if (!this.image || !Number.isFinite(raw)) return;
    const nextW = Math.max(24, Math.min(1400, Math.round(raw)));
    let nextH = this.heightDraft;
    if (this.lockAspect() && this.image.width > 0 && this.image.height > 0) {
      const ratio = this.image.height / this.image.width;
      nextH = Math.max(24, Math.min(1400, Math.round(nextW * ratio)));
    }
    this.widthDraft = nextW;
    this.heightDraft = nextH;
    this.resizeImage.emit({ width: nextW, height: nextH });
  }

  onHeightInput(raw: number): void {
    if (!this.image || !Number.isFinite(raw)) return;
    const nextH = Math.max(24, Math.min(1400, Math.round(raw)));
    let nextW = this.widthDraft;
    if (this.lockAspect() && this.image.width > 0 && this.image.height > 0) {
      const ratio = this.image.width / this.image.height;
      nextW = Math.max(24, Math.min(1400, Math.round(nextH * ratio)));
    }
    this.widthDraft = nextW;
    this.heightDraft = nextH;
    this.resizeImage.emit({ width: nextW, height: nextH });
  }

  applyWidthPercent(pct: number): void {
    if (!this.image) return;
    const targetW = Math.max(40, Math.round((this.image.maxWidth * pct) / 100));
    this.onWidthInput(targetW);
  }

  onPageInput(raw: number | string): void {
    const parsed = Number(raw);
    if (!this.image || !Number.isFinite(parsed)) return;
    const nextPage = Math.max(1, Math.min(Math.max(1, this.image.pageCount), Math.round(parsed)));
    if (nextPage === this.pageDraft) return;
    this.pageDraft = nextPage;
    this.onPositionInput();
  }

  onPositionInput(): void {
    if (!this.image) return;
    const nextX = Math.max(0, Math.min(Math.max(0, Math.round(this.image.pageWidth - this.image.width)), Math.round(this.xDraft || 0)));
    const nextY = Math.max(0, Math.min(Math.max(0, Math.round(this.image.pageHeight - this.image.height)), Math.round(this.yDraft || 0)));
    const nextPage = Math.max(1, Math.min(Math.max(1, this.image.pageCount), Math.round(this.pageDraft || 1)));
    this.xDraft = nextX;
    this.yDraft = nextY;
    this.pageDraft = nextPage;
    this.positionChange.emit({ x: nextX, y: nextY, pageIndex: nextPage - 1 });
  }
}
