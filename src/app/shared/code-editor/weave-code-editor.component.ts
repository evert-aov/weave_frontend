import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ThemeService } from '../../core/services/theme.service';
import { LatexAutocompleteDirective } from '../latex/latex-autocomplete.directive';
import { highlightCodeToHtml } from './code-highlighter';
import { NativeVimController, VimStateSnapshot } from './native-vim';

export interface CursorPosition {
  line: number;
  col: number;
}

const AUTO_PAIRS: Record<string, string> = {
  '{': '}',
  '[': ']',
  '(': ')',
  '"': '"',
  "'": "'",
};

/**
 * Editor de código y LaTeX 100% nativo de Weave (sin Monaco).
 * Incluye resaltado de sintaxis multi-lenguaje, numeración de líneas,
 * indentación automática, cierre de pares, historial undo/redo y modo Vim opcional.
 */
@Component({
  selector: 'app-weave-code-editor',
  standalone: true,
  imports: [CommonModule, LatexAutocompleteDirective],
  templateUrl: './weave-code-editor.component.html',
  styleUrls: ['./weave-code-editor.component.css'],
})
export class WeaveCodeEditorComponent implements OnChanges, OnDestroy {
  @Input() value = '';
  @Input() language = 'plaintext';
  @Input() readOnly = false;
  @Input() lineNumbers = true;
  @Input() wordWrap = true;
  @Input() fontSize = 13;
  @Input() lineHeight = 21;
  @Input() height: number | null = null;
  @Input() fill = false;
  @Input() theme: 'auto' | 'dark' | 'light' = 'auto';
  @Input() ariaLabel = 'Editor de código';
  @Input() maxLength = 300000;
  @Input() latexAutocomplete = false;
  @Input() latexDocument = false;
  @Input() vimEnabled = false;

  @Output() valueChange = new EventEmitter<string>();
  @Output() cursorChange = new EventEmitter<CursorPosition>();
  @Output() submitEditor = new EventEmitter<void>();
  @Output() vimStateChange = new EventEmitter<VimStateSnapshot>();

  @ViewChild('textareaEl') textareaRef?: ElementRef<HTMLTextAreaElement>;
  @ViewChild('highlightPre') highlightPreRef?: ElementRef<HTMLPreElement>;
  @ViewChild('gutterEl') gutterRef?: ElementRef<HTMLDivElement>;

  private readonly themeService = inject(ThemeService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly codeText = signal<string>('');
  readonly activeLine = signal<number>(1);
  readonly vimState = signal<VimStateSnapshot>({ mode: 'normal', status: '' });

  readonly lineList = computed(() => {
    const count = Math.max(1, this.codeText().split('\n').length);
    return Array.from({ length: count }, (_, i) => i + 1);
  });

  readonly highlightedHtml = computed<SafeHtml>(() =>
    this.sanitizer.bypassSecurityTrustHtml(highlightCodeToHtml(this.codeText(), this.language)),
  );

  readonly isDarkSurface = computed(() => {
    if (this.theme === 'dark') return true;
    if (this.theme === 'light') return false;
    return this.themeService.isDark();
  });

  private undoStack: Array<{ value: string; caret: number }> = [];
  private redoStack: Array<{ value: string; caret: number }> = [];
  private vimController?: NativeVimController;

  constructor() {
    effect(() => {
      this.codeText();
      queueMicrotask(() => this.syncScroll());
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['value'] && this.value !== this.codeText()) {
      this.codeText.set(this.value ?? '');
      const ta = this.textareaRef?.nativeElement;
      if (ta && ta.value !== this.codeText()) {
        ta.value = this.codeText();
      }
      this.updateCursorFromElement();
    }

    if (changes['vimEnabled'] || changes['readOnly']) {
      this.reconcileVim();
    }
  }

  ngOnDestroy(): void {
    this.vimController = undefined;
  }

  focus(): void {
    this.textareaRef?.nativeElement.focus();
  }

  setCaretOffset(offset: number): void {
    const ta = this.textareaRef?.nativeElement;
    if (!ta) return;
    const clamped = Math.max(0, Math.min(ta.value.length, offset));
    ta.focus();
    ta.setSelectionRange(clamped, clamped);
    this.updateCursorFromElement();
  }

  jumpToLine(lineNumber: number): void {
    const ta = this.textareaRef?.nativeElement;
    if (!ta) return;
    const target = Math.max(1, Math.floor(lineNumber));
    const lines = ta.value.split('\n');
    let offset = 0;
    for (let i = 0; i < Math.min(target - 1, lines.length); i++) {
      offset += lines[i].length + 1;
    }
    this.setCaretOffset(offset);
  }

  insertAtSelection(template: string, wrapSelected = true): void {
    const ta = this.textareaRef?.nativeElement;
    const current = ta ? ta.value : this.codeText();
    if (this.readOnly) return;

    const start = ta ? ta.selectionStart : current.length;
    const end = ta ? ta.selectionEnd : start;
    const selected = current.slice(start, end);
    const text =
      wrapSelected && selected
        ? template.replace(/\{(?:a|x|f\(x\))\}/, () => `{${selected}}`)
        : template;

    if (current.length - (end - start) + text.length > this.maxLength) return;
    const placeholder = text.search(/\{[a-z0-9_]*\}/i);
    const cursor = start + (placeholder < 0 ? text.length : placeholder + 1);
    const next = current.slice(0, start) + text + current.slice(end);
    this.commitProgrammaticEdit(next, cursor);
    ta?.focus();
  }

  onNativeInput(event: Event): void {
    const ta = event.target as HTMLTextAreaElement;
    if (this.readOnly) {
      ta.value = this.codeText();
      return;
    }
    let next = ta.value;
    if (next.length > this.maxLength) {
      next = next.slice(0, this.maxLength);
      ta.value = next;
    }
    this.pushUndo(this.codeText(), ta.selectionStart);
    this.codeText.set(next);
    this.value = next;
    this.updateCursorFromElement();
    this.syncScroll();
    this.valueChange.emit(next);
  }

  onKeyDown(event: KeyboardEvent): void {
    if (event.defaultPrevented) return;

    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.submitEditor.emit();
      return;
    }

    const ta = this.textareaRef?.nativeElement;
    if (!ta || this.readOnly) return;

    if (this.vimController && this.vimController.handleKeyDown(event)) {
      this.updateCursorFromElement();
      return;
    }

    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && event.key.toLowerCase() === 'z' && !event.shiftKey && this.undoStack.length) {
      // Fall back cleanly if browser undo doesn't cover programmatic edits
      return;
    }

    if (event.key === 'Tab') {
      event.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = ta.value;
      if (event.shiftKey) {
        const lineStart = val.lastIndexOf('\n', start - 1) + 1;
        const lineText = val.slice(lineStart, end);
        const dedented = lineText.replace(/^ {1,2}/gm, '');
        const removed = lineText.length - dedented.length;
        if (removed > 0) {
          this.commitProgrammaticEdit(
            val.slice(0, lineStart) + dedented + val.slice(end),
            Math.max(lineStart, start - (val.slice(lineStart, lineStart + 2).startsWith('  ') ? 2 : 1)),
            Math.max(lineStart, end - removed),
          );
        }
      } else {
        const next = val.slice(0, start) + '  ' + val.slice(end);
        if (next.length <= this.maxLength) {
          this.commitProgrammaticEdit(next, start + 2);
        }
      }
      return;
    }

    if (event.key === 'Enter' && !ctrl && !event.altKey) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = ta.value;
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const currentLine = val.slice(lineStart, start);
      const indentMatch = /^[ \t]*/.exec(currentLine);
      const indent = indentMatch ? indentMatch[0] : '';
      if (indent) {
        event.preventDefault();
        const next = val.slice(0, start) + '\n' + indent + val.slice(end);
        if (next.length <= this.maxLength) {
          this.commitProgrammaticEdit(next, start + 1 + indent.length);
        }
      }
      return;
    }

    const closing = AUTO_PAIRS[event.key];
    if (closing && !ctrl && !event.altKey && !event.isComposing) {
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const val = ta.value;
      if (start !== end) {
        event.preventDefault();
        const selected = val.slice(start, end);
        const next = val.slice(0, start) + event.key + selected + closing + val.slice(end);
        if (next.length <= this.maxLength) {
          this.commitProgrammaticEdit(next, start + 1, end + 1);
        }
      } else if (this.language !== 'plaintext') {
        const nextChar = val[start];
        if (event.key === closing && nextChar === closing) {
          event.preventDefault();
          ta.setSelectionRange(start + 1, start + 1);
          this.updateCursorFromElement();
          return;
        }
        event.preventDefault();
        const next = val.slice(0, start) + event.key + closing + val.slice(end);
        if (next.length <= this.maxLength) {
          this.commitProgrammaticEdit(next, start + 1);
        }
      }
    }
  }

  onKeyUpOrClick(): void {
    this.updateCursorFromElement();
  }

  syncScroll(): void {
    const ta = this.textareaRef?.nativeElement;
    const pre = this.highlightPreRef?.nativeElement;
    const gutter = this.gutterRef?.nativeElement;
    if (!ta) return;
    if (pre) {
      pre.scrollTop = ta.scrollTop;
      pre.scrollLeft = ta.scrollLeft;
    }
    if (gutter) {
      gutter.scrollTop = ta.scrollTop;
    }
  }

  private reconcileVim(): void {
    if (this.vimEnabled && !this.readOnly) {
      if (!this.vimController) {
        this.vimController = new NativeVimController(
          () => this.textareaRef?.nativeElement,
          (nextVal, caretStart, caretEnd) => this.commitProgrammaticEdit(nextVal, caretStart, caretEnd),
          () => this.undoProgrammatic(),
          state => {
            this.vimState.set(state);
            this.vimStateChange.emit(state);
          },
        );
      }
    } else if (this.vimController) {
      this.vimController = undefined;
      const empty = { mode: 'normal' as const, status: '' };
      this.vimState.set(empty);
      this.vimStateChange.emit(empty);
    }
  }

  private pushUndo(prevValue: string, caret: number): void {
    const last = this.undoStack[this.undoStack.length - 1];
    if (last && last.value === prevValue) return;
    this.undoStack.push({ value: prevValue, caret });
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack = [];
  }

  private undoProgrammatic(): void {
    const prev = this.undoStack.pop();
    if (!prev) return;
    const ta = this.textareaRef?.nativeElement;
    this.redoStack.push({ value: this.codeText(), caret: ta?.selectionStart ?? 0 });
    this.applyValueDirect(prev.value, prev.caret);
  }

  private commitProgrammaticEdit(nextValue: string, caretStart: number, caretEnd = caretStart): void {
    if (nextValue.length > this.maxLength) return;
    const ta = this.textareaRef?.nativeElement;
    this.pushUndo(this.codeText(), ta?.selectionStart ?? 0);
    this.applyValueDirect(nextValue, caretStart, caretEnd);
  }

  private applyValueDirect(nextValue: string, caretStart: number, caretEnd = caretStart): void {
    this.codeText.set(nextValue);
    this.value = nextValue;
    const ta = this.textareaRef?.nativeElement;
    if (ta) {
      ta.value = nextValue;
      const s = Math.max(0, Math.min(nextValue.length, caretStart));
      const e = Math.max(s, Math.min(nextValue.length, caretEnd));
      ta.setSelectionRange(s, e);
    }
    this.updateCursorFromElement();
    this.syncScroll();
    this.valueChange.emit(nextValue);
  }

  private updateCursorFromElement(): void {
    const ta = this.textareaRef?.nativeElement;
    const text = ta ? ta.value : this.codeText();
    const pos = ta ? ta.selectionStart : 0;
    const before = text.slice(0, pos);
    const lines = before.split('\n');
    const line = lines.length;
    const col = (lines[lines.length - 1]?.length ?? 0) + 1;
    this.activeLine.set(line);
    this.cursorChange.emit({ line, col });
  }
}
