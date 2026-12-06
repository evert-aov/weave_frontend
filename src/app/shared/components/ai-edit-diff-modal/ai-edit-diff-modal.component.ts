import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  inject,
  signal,
} from '@angular/core';
import type { PendingAiEditReview } from '../../../core/services/ai.service';
import { I18nService } from '../../../core/services/i18n.service';
import { IconComponent } from '../icon/icon.component';

export interface DiffLine {
  type: 'context' | 'removed' | 'added';
  text: string;
}

export function formatDiffValue(target: string, raw: string): string {
  const isControl =
    target === 'word:control' ||
    target === 'workbook:control' ||
    target === 'canvas:control' ||
    target.endsWith(':word:control') ||
    target.endsWith(':workbook:control') ||
    target.endsWith(':canvas:control');
  if (!isControl || !raw.trim()) return raw;
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function computeLineDiff(before: string, after: string): DiffLine[] {
  const left = before ? before.split('\n') : [];
  const right = after ? after.split('\n') : [];
  const m = left.length;
  const n = right.length;

  // Para textos extremadamente largos evita una matriz DP O(m*n) costosa
  if (m * n > 40_000) {
    return [
      ...left.map((text): DiffLine => ({ type: 'removed', text })),
      ...right.map((text): DiffLine => ({ type: 'added', text })),
    ];
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (left[i] === right[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (left[i] === right[j]) {
      diff.push({ type: 'context', text: left[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      diff.push({ type: 'removed', text: left[i] });
      i++;
    } else {
      diff.push({ type: 'added', text: right[j] });
      j++;
    }
  }
  while (i < m) {
    diff.push({ type: 'removed', text: left[i] });
    i++;
  }
  while (j < n) {
    diff.push({ type: 'added', text: right[j] });
    j++;
  }
  return diff;
}

@Component({
  selector: 'app-ai-edit-diff-modal',
  standalone: true,
  imports: [CommonModule, IconComponent],
  templateUrl: './ai-edit-diff-modal.component.html',
  styleUrls: ['./ai-edit-diff-modal.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiEditDiffModalComponent {
  readonly i18n = inject(I18nService);

  private _review!: PendingAiEditReview;
  @Input({ required: true })
  set review(value: PendingAiEditReview) {
    this._review = value;
    this.selectedSet.set(new Set(value.edits.map((_, idx) => idx)));
  }
  get review(): PendingAiEditReview {
    return this._review;
  }

  @Output() apply = new EventEmitter<number[]>();
  @Output() discard = new EventEmitter<void>();

  readonly selectedSet = signal<ReadonlySet<number>>(new Set());

  isSelected(index: number): boolean {
    return this.selectedSet().has(index);
  }

  selectedCount(): number {
    return this.selectedSet().size;
  }

  toggleEdit(index: number): void {
    this.selectedSet.update((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }

  toggleSelectAll(): void {
    const total = this._review?.edits.length ?? 0;
    if (this.selectedSet().size === total) {
      this.selectedSet.set(new Set());
    } else {
      this.selectedSet.set(new Set(this._review.edits.map((_, idx) => idx)));
    }
  }

  diffLinesFor(index: number): DiffLine[] {
    const edit = this._review?.edits[index];
    if (!edit) return [];
    const before = formatDiffValue(edit.target, edit.before || '');
    const after = formatDiffValue(edit.target, edit.after || '');
    return computeLineDiff(before, after);
  }

  confirmApply(): void {
    const indices = Array.from(this.selectedSet()).sort((a, b) => a - b);
    this.apply.emit(indices);
  }
}
