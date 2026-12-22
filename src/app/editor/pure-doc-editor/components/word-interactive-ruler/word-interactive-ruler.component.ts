import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  Output,
  EventEmitter,
  ViewChild,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';

const PX_PER_CM = 96 / 2.54;
const PX_PER_PT = 96 / 72;

export type RulerHandleKind = 'firstLine' | 'leftIndent' | 'rightIndent';

export interface RulerIndentPatch {
  indentLeftCm?: number;
  indentRightCm?: number;
  firstLineIndentPt?: number;
}

@Component({
  selector: 'app-word-interactive-ruler',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
  templateUrl: './word-interactive-ruler.component.html',
  styleUrl: './word-interactive-ruler.component.css',
})
export class WordInteractiveRulerComponent implements OnDestroy {
  @Input() darkMode = false;
  @Input() readOnly = false;
  @Input() sheetWidthPx = 816;
  @Input() zoom = 100;
  @Input() marginLeftPx = 96;
  @Input() marginRightPx = 96;
  @Input() indentLeftCm = 0;
  @Input() indentRightCm = 0;
  @Input() firstLineIndentPt = 0;

  @Output() indentChange = new EventEmitter<RulerIndentPatch>();

  @ViewChild('track') trackRef?: ElementRef<HTMLDivElement>;

  readonly rulerTicks = Array.from({ length: 22 }, (_, i) => i);
  readonly draggingKind = signal<RulerHandleKind | null>(null);
  readonly dragPreviewLeftCm = signal<number | null>(null);
  readonly dragPreviewRightCm = signal<number | null>(null);
  readonly dragPreviewPt = signal<number | null>(null);

  private moveListener: ((ev: PointerEvent) => void) | null = null;
  private upListener: ((ev: PointerEvent) => void) | null = null;

  scale(): number {
    return Math.max(0.25, (this.zoom || 100) / 100);
  }

  scaledWidthPx(): number {
    return this.sheetWidthPx * this.scale();
  }

  leftMarkerPx(): number {
    const leftCm = this.dragPreviewLeftCm() ?? (this.indentLeftCm || 0);
    const x = (this.marginLeftPx + leftCm * PX_PER_CM) * this.scale();
    return Math.max(6, Math.min(this.scaledWidthPx() - 24, x));
  }

  firstLineMarkerPx(): number {
    const leftCm = this.dragPreviewLeftCm() ?? (this.indentLeftCm || 0);
    const firstPt = this.dragPreviewPt() ?? (this.firstLineIndentPt || 0);
    const x = (this.marginLeftPx + leftCm * PX_PER_CM + firstPt * PX_PER_PT) * this.scale();
    return Math.max(6, Math.min(this.scaledWidthPx() - 24, x));
  }

  rightMarkerPx(): number {
    const rightCm = this.dragPreviewRightCm() ?? (this.indentRightCm || 0);
    const x = (this.sheetWidthPx - this.marginRightPx - rightCm * PX_PER_CM) * this.scale();
    return Math.max(24, Math.min(this.scaledWidthPx() - 6, x));
  }

  toggleApaHangingIndent(): void {
    if (this.readOnly) return;
    if (this.firstLineIndentPt === 36) {
      // Switch from APA body (36pt) to APA References hanging (-36pt + 1.27cm left)
      this.indentChange.emit({ indentLeftCm: 1.27, firstLineIndentPt: -36 });
    } else if (this.firstLineIndentPt === -36) {
      // Reset to 0
      this.indentChange.emit({ indentLeftCm: 0, firstLineIndentPt: 0 });
    } else {
      // Set APA standard 36pt (0.5 in) first-line indent
      this.indentChange.emit({ indentLeftCm: 0, firstLineIndentPt: 36 });
    }
  }

  startDrag(kind: RulerHandleKind, event: PointerEvent): void {
    if (this.readOnly) return;
    event.preventDefault();
    event.stopPropagation();
    this.cleanupListeners();

    const startX = event.clientX;
    const startLeftCm = this.indentLeftCm || 0;
    const startRightCm = this.indentRightCm || 0;
    const startFirstPt = this.firstLineIndentPt || 0;
    const contentWidthCm = Math.max(2, (this.sheetWidthPx - this.marginLeftPx - this.marginRightPx) / PX_PER_CM - 2);
    const scale = this.scale();

    this.draggingKind.set(kind);
    this.dragPreviewLeftCm.set(startLeftCm);
    this.dragPreviewRightCm.set(startRightCm);
    this.dragPreviewPt.set(startFirstPt);

    const onMove = (ev: PointerEvent) => {
      const dxUnscaled = (ev.clientX - startX) / scale;
      if (kind === 'leftIndent') {
        const nextCm = Math.max(0, Math.min(contentWidthCm, Math.round((startLeftCm + dxUnscaled / PX_PER_CM) * 20) / 20));
        this.dragPreviewLeftCm.set(nextCm);
      } else if (kind === 'rightIndent') {
        const nextCm = Math.max(0, Math.min(contentWidthCm, Math.round((startRightCm - dxUnscaled / PX_PER_CM) * 20) / 20));
        this.dragPreviewRightCm.set(nextCm);
      } else {
        const nextPt = Math.max(-72, Math.min(144, Math.round((startFirstPt + dxUnscaled / PX_PER_PT) / 2) * 2));
        this.dragPreviewPt.set(nextPt);
      }
    };

    const onUp = () => {
      if (kind === 'leftIndent') {
        this.indentChange.emit({ indentLeftCm: this.dragPreviewLeftCm() ?? startLeftCm });
      } else if (kind === 'rightIndent') {
        this.indentChange.emit({ indentRightCm: this.dragPreviewRightCm() ?? startRightCm });
      } else {
        this.indentChange.emit({ firstLineIndentPt: this.dragPreviewPt() ?? startFirstPt });
      }
      this.cleanupListeners();
    };

    this.moveListener = onMove;
    this.upListener = onUp;
    if (typeof window !== 'undefined') {
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp, { once: true });
    }
  }

  private cleanupListeners(): void {
    this.draggingKind.set(null);
    this.dragPreviewLeftCm.set(null);
    this.dragPreviewRightCm.set(null);
    this.dragPreviewPt.set(null);
    if (typeof window !== 'undefined') {
      if (this.moveListener) window.removeEventListener('pointermove', this.moveListener);
      if (this.upListener) window.removeEventListener('pointerup', this.upListener);
    }
    this.moveListener = null;
    this.upListener = null;
  }

  ngOnDestroy(): void {
    this.cleanupListeners();
  }
}
