import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Input, OnChanges, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideDynamicIcon, provideLucideIcons } from '../../../../shared/components/ng-lucide-icon.directive';
import {
  lucideAlignCenter,
  lucideAlignLeft,
  lucideAlignRight,
  lucideBookOpen,
  lucideCheck,
  lucideChevronDown,
  lucideImage,
  lucideLock,
  lucideLockOpen,
  lucidePencil,
  lucidePlus,
  lucideTrash2,
} from '@ng-icons/lucide';
import { I18nService } from '../../../../core/services/i18n.service';

export type WordImageWrapMode = 'inline' | 'square' | 'tight' | 'behind' | 'infront';

@Component({
  selector: 'app-word-image-toolbar',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, LucideDynamicIcon],
  providers: [
    provideLucideIcons({
      lucideImage,
      lucideAlignLeft,
      lucideAlignCenter,
      lucideAlignRight,
      lucideCheck,
      lucideChevronDown,
      lucideLock,
      lucideLockOpen,
      lucidePencil,
      lucidePlus,
      lucideTrash2,
      lucideBookOpen,
    }),
  ],
  templateUrl: './word-image-toolbar.component.html',
  styleUrl: './word-image-toolbar.component.css',
})
export class WordImageToolbarComponent implements OnChanges {
  readonly i18n = inject(I18nService, { optional: true });

  @Input() darkMode = false;
  @Input() hasActiveImage = false;
  @Input() imageTitle = '';
  @Input() imageWidth = 0;
  @Input() imageHeight = 0;
  @Input() imageWrap: WordImageWrapMode = 'inline';
  @Input() imageAlign: 'left' | 'center' | 'right' = 'left';
  @Input() isDrawing = false;

  @Output() insertImage = new EventEmitter<void>();
  @Output() setImageTitle = new EventEmitter<string>();
  @Output() resizeImage = new EventEmitter<{ width: number; height: number }>();
  @Output() alignImage = new EventEmitter<'left' | 'center' | 'right'>();
  @Output() setImageWrap = new EventEmitter<WordImageWrapMode>();
  @Output() addCaption = new EventEmitter<void>();
  @Output() editDrawing = new EventEmitter<void>();
  @Output() deleteImage = new EventEmitter<void>();
  @Output() openReferences = new EventEmitter<void>();

  draftTitle = '';
  draftWidth = 0;
  draftHeight = 0;
  lockAspect = true;
  readonly wrapMenuOpen = signal(false);

  readonly wrapOptions: { id: WordImageWrapMode; labelKey: string; fallback: string }[] = [
    { id: 'inline', labelKey: 'word.image.wrap_inline', fallback: 'Alineado con el texto' },
    { id: 'square', labelKey: 'word.image.wrap_square', fallback: 'Ajustar' },
    { id: 'tight', labelKey: 'word.image.wrap_tight', fallback: 'Intercalar' },
    { id: 'behind', labelKey: 'word.image.wrap_behind', fallback: 'Detrás del texto' },
    { id: 'infront', labelKey: 'word.image.wrap_infront', fallback: 'Delante del texto' },
  ];

  ngOnChanges(): void {
    this.draftTitle = this.imageTitle || '';
    this.draftWidth = Math.round(this.imageWidth || 0);
    this.draftHeight = Math.round(this.imageHeight || 0);
    if (!this.hasActiveImage) {
      this.wrapMenuOpen.set(false);
    }
  }

  t(key: string, fallback = ''): string {
    if (!this.i18n?.t) return fallback || key;
    const val = this.i18n.t(key);
    return val !== key ? val : (fallback || key);
  }

  applyTitle(): void {
    const trimmed = this.draftTitle.trim();
    if (!trimmed) return;
    this.setImageTitle.emit(trimmed);
  }

  onWidthInput(nextW: number): void {
    const w = Math.max(24, Math.min(1400, Math.round(Number(nextW) || 0)));
    if (!w) return;
    if (this.lockAspect && this.imageWidth > 0 && this.imageHeight > 0) {
      const ratio = this.imageHeight / this.imageWidth;
      this.draftHeight = Math.max(24, Math.round(w * ratio));
    }
    this.draftWidth = w;
  }

  onHeightInput(nextH: number): void {
    const h = Math.max(24, Math.min(1400, Math.round(Number(nextH) || 0)));
    if (!h) return;
    if (this.lockAspect && this.imageWidth > 0 && this.imageHeight > 0) {
      const ratio = this.imageWidth / this.imageHeight;
      this.draftWidth = Math.max(24, Math.round(h * ratio));
    }
    this.draftHeight = h;
  }

  applySize(): void {
    const w = Math.max(24, Math.min(1400, Math.round(Number(this.draftWidth) || 0)));
    const h = Math.max(24, Math.min(1400, Math.round(Number(this.draftHeight) || 0)));
    if (w >= 24 && h >= 24) {
      this.resizeImage.emit({ width: w, height: h });
    }
  }

  selectWrap(mode: WordImageWrapMode): void {
    this.wrapMenuOpen.set(false);
    this.setImageWrap.emit(mode);
  }

  currentWrapLabel(): string {
    const opt = this.wrapOptions.find(o => o.id === this.imageWrap) ?? this.wrapOptions[0];
    return this.t(opt.labelKey, opt.fallback);
  }
}
