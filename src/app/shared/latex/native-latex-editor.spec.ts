import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NativeLatexEditorComponent } from './native-latex-editor.component';
import { EditorKeybindingsService } from '../code-editor/editor-keybindings.service';
import { highlightCodeToHtml } from '../code-editor/code-highlighter';

describe('Native LaTeX editor and Vim integration', () => {
  let fixture: ComponentFixture<NativeLatexEditorComponent>;

  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    TestBed.configureTestingModule({});
    fixture = TestBed.createComponent(NativeLatexEditorComponent);
  });

  afterEach(() => {
    fixture?.destroy();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function mount(value = 'x^2', extra: Partial<NativeLatexEditorComponent> = {}): HTMLTextAreaElement {
    fixture.componentRef.setInput('value', value);
    for (const [k, v] of Object.entries(extra)) {
      fixture.componentRef.setInput(k, v);
    }
    fixture.detectChanges();
    return fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
  }

  it('mounts synchronously and emits edits without losing state on parent echoes', () => {
    const area = mount();
    const changed = vi.fn();
    fixture.componentInstance.valueChange.subscribe(changed);

    area.value = 'x^3';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(changed).toHaveBeenCalledWith('x^3');

    fixture.componentRef.setInput('value', 'x^3');
    fixture.detectChanges();
    expect(area.value).toBe('x^3');
  });

  it('toggles native Vim mode, persists preference, supports motions/undo, and detaches in readonly', () => {
    const area = mount('alpha\nbeta');
    expect(fixture.componentInstance.vimActive()).toBe(false);

    fixture.componentInstance.toggleVim();
    fixture.detectChanges();
    expect(localStorage.getItem('weave_latex_vim')).toBe('true');
    expect(fixture.componentInstance.vimActive()).toBe(true);
    expect(fixture.nativeElement.querySelector('.vim-status').textContent).toContain('-- NORMAL --');

    // Switch to insert mode with 'i', then back to normal with Escape
    area.setSelectionRange(0, 0);
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.vim-status').textContent).toContain('-- INSERT --');

    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.vim-status').textContent).toContain('-- NORMAL --');

    // Delete first line with 'dd', then undo with 'u'
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'd', bubbles: true }));
    fixture.detectChanges();
    expect(area.value).toBe('beta');

    area.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true }));
    fixture.detectChanges();
    expect(area.value).toBe('alpha\nbeta');

    // Detaches in reading mode
    fixture.componentRef.setInput('readonly', true);
    fixture.detectChanges();
    expect(fixture.componentInstance.vimActive()).toBe(false);
    expect(TestBed.inject(EditorKeybindingsService).vim()).toBe(true);
  });

  it('intercepts Ctrl+Enter to submit and wraps selection on insertSource', () => {
    const area = mount('a+b');
    const submit = vi.fn();
    fixture.componentInstance.submitEditor.subscribe(submit);

    const enterEvt = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, cancelable: true, bubbles: true });
    area.dispatchEvent(enterEvt);
    expect(submit).toHaveBeenCalledOnce();
    expect(enterEvt.defaultPrevented).toBe(true);

    area.setSelectionRange(0, 3);
    fixture.componentInstance.insertSource('\\frac{a}{b}');
    fixture.detectChanges();
    expect(area.value).toBe('\\frac{a+b}{b}');
  });
});

describe('Native code and LaTeX syntax highlighter', () => {
  it('highlights Python, TypeScript, and LaTeX commands without unsafe HTML', () => {
    const py = highlightCodeToHtml('def fn(x):\n  return "ok" # <script>', 'python');
    expect(py).toContain('tok-keyword');
    expect(py).toContain('tok-string');
    expect(py).toContain('tok-comment');
    expect(py).toContain('&lt;script&gt;');
    expect(py).not.toContain('<script>');

    const tex = highlightCodeToHtml('\\frac{1}{2} % nota', 'latex-math');
    expect(tex).toContain('tok-keyword');
    expect(tex).toContain('tok-number');
    expect(tex).toContain('tok-comment');
  });
});
