import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { BlockVerticalResizeComponent } from './block-vertical-resize.component';
import { I18nService } from '../../../core/services/i18n.service';

describe('BlockVerticalResizeComponent', () => {
  it('emits clamped live height changes, commits final value, and resets on double-click', () => {
    TestBed.configureTestingModule({
      imports: [BlockVerticalResizeComponent],
      providers: [I18nService],
    });
    const fixture = TestBed.createComponent(BlockVerticalResizeComponent);
    fixture.componentRef.setInput('height', 400);
    fixture.componentRef.setInput('minHeight', 180);
    fixture.componentRef.setInput('maxHeight', 900);
    fixture.componentRef.setInput('defaultHeight', 460);
    fixture.detectChanges();

    const changes: number[] = [];
    const commits: number[] = [];
    let resets = 0;
    fixture.componentInstance.heightChange.subscribe((v) => changes.push(v));
    fixture.componentInstance.heightCommit.subscribe((v) => commits.push(v));
    fixture.componentInstance.resetRequested.subscribe(() => resets++);

    const handle = fixture.nativeElement.querySelector('.block-vresize-handle') as HTMLElement;
    expect(handle).toBeTruthy();

    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(changes.at(-1)).toBe(424);
    expect(commits.at(-1)).toBe(424);

    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true }));
    expect(changes.at(-1)).toBe(336);

    fixture.componentRef.setInput('height', 185);
    fixture.detectChanges();
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', shiftKey: true, bubbles: true }));
    expect(changes.at(-1)).toBe(180);

    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(changes.at(-1)).toBe(460);
    expect(commits.at(-1)).toBe(460);
    expect(resets).toBe(1);
  });

  it('hides resize handle in reading mode', () => {
    TestBed.configureTestingModule({
      imports: [BlockVerticalResizeComponent],
      providers: [I18nService],
    });
    const fixture = TestBed.createComponent(BlockVerticalResizeComponent);
    fixture.componentRef.setInput('height', 400);
    fixture.componentRef.setInput('readOnly', true);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.block-vresize-handle')).toBeNull();
  });
});
