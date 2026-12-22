import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  QueryList,
  SimpleChanges,
  ViewChildren,
} from '@angular/core';
import { BigOpCommand, VisualSlot } from '../../utils/visual-formula-builder';

const BIG_OP_GLYPH: Record<BigOpCommand, string> = {
  '\\sum': '∑',
  '\\prod': '∏',
  '\\int': '∫',
  '\\iint': '∬',
  '\\iiint': '∭',
  '\\oint': '∮',
  '\\lim': 'lim',
};

@Component({
  selector: 'app-visual-slot-editor',
  standalone: true,
  imports: [CommonModule, VisualSlotEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './visual-slot-editor.component.html',
  styleUrl: './visual-slot-editor.component.css',
})
export class VisualSlotEditorComponent implements OnChanges {
  @Input({ required: true }) slot!: VisualSlot;
  @Input() activeSlotId = '';
  @Input() focusRequestId: string | null = null;
  @Input() darkMode = false;
  @Input() compact = false;

  @Output() slotFocus = new EventEmitter<{ slotId: string; pieceId?: string }>();
  @Output() textChange = new EventEmitter<{ slotId: string; pieceId: string; value: string }>();
  @Output() removePiece = new EventEmitter<string>();

  @ViewChildren('slotInput') slotInputs?: QueryList<ElementRef<HTMLInputElement>>;

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['focusRequestId'] && this.focusRequestId && this.focusRequestId === this.slot.id) {
      setTimeout(() => {
        const match = this.slotInputs?.find(
          (el) => el.nativeElement.getAttribute('data-slot-id') === this.slot.id
        );
        match?.nativeElement.focus();
      }, 15);
    }
  }

  computeInputWidthCh(val: string, placeholder?: string): number {
    const len = Math.max(val?.length || 0, placeholder?.length || 0);
    return Math.min(28, Math.max(4, len + 1.5));
  }

  bigOpGlyph(op: BigOpCommand): string {
    return BIG_OP_GLYPH[op] || op;
  }

  isLimitOp(op: BigOpCommand): boolean {
    return op === '\\lim';
  }

  cleanDelim(delim: string): string {
    return delim.replace('\\', '');
  }

  matrixOpenDelim(env: string): string {
    if (env === 'bmatrix') return '[';
    if (env === 'vmatrix') return '|';
    if (env === 'cases') return '{';
    return '(';
  }

  matrixCloseDelim(env: string): string {
    if (env === 'bmatrix') return ']';
    if (env === 'vmatrix') return '|';
    if (env === 'cases') return '';
    return ')';
  }
}
