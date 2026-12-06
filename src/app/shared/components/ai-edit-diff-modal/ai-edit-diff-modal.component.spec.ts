import { ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  AiEditDiffModalComponent,
  computeLineDiff,
  formatDiffValue,
} from './ai-edit-diff-modal.component';
import type { PendingAiEditReview } from '../../../core/services/ai.service';

describe('AiEditDiffModalComponent', () => {
  it('computes clean line diffs and pretty-prints structured control JSON', () => {
    const formatted = formatDiffValue('canvas:control', '{"operations":[{"type":"clearCanvas"}]}');
    expect(formatted).toContain('\n  "operations"');

    const lines = computeLineDiff('Linea 1\nLinea vieja\nLinea 3', 'Linea 1\nLinea nueva\nLinea 3');
    expect(lines).toEqual([
      { type: 'context', text: 'Linea 1' },
      { type: 'removed', text: 'Linea vieja' },
      { type: 'added', text: 'Linea nueva' },
      { type: 'context', text: 'Linea 3' },
    ]);
  });

  it('allows toggling individual edits and emitting selected indices on apply', async () => {
    await TestBed.configureTestingModule({
      imports: [AiEditDiffModalComponent],
    }).compileComponents();

    const fixture: ComponentFixture<AiEditDiffModalComponent> = TestBed.createComponent(AiEditDiffModalComponent);
    const component = fixture.componentInstance;

    const review: PendingAiEditReview = {
      snapshot: { noteId: 'note-1', targets: [], truncated: false, fields: new Map() },
      docTitle: 'Informe Técnico',
      reply: 'Propuesta de 2 cambios',
      edits: [
        { target: 'block:1:text:0', before: 'Texto A', after: 'Texto A1' },
        { target: 'block:2:text:0', before: 'Texto B', after: 'Texto B1' },
      ],
    };

    component.review = review;
    fixture.detectChanges();

    expect(component.selectedCount()).toBe(2);
    component.toggleEdit(0);
    expect(component.selectedCount()).toBe(1);

    const applySpy = vi.fn();
    const discardSpy = vi.fn();
    component.apply.subscribe(applySpy);
    component.discard.subscribe(discardSpy);

    component.confirmApply();
    expect(applySpy).toHaveBeenCalledWith([1]);

    component.discard.emit();
    expect(discardSpy).toHaveBeenCalledTimes(1);
  });
});
