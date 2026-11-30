export type VimMode = 'normal' | 'insert' | 'visual' | 'search';

export interface VimStateSnapshot {
  mode: VimMode;
  status: string;
}

/**
 * Adaptador Vim nativo ligero sobre `<textarea>` sin dependencias externas ni AMD/CDN.
 * Soporta modos Normal, Insert, Visual (`v`), búsqueda (`/`, `n`, `N`),
 * movimientos básicos (`hjklwb0^$ggG`) y edición (`iaAoOIx`, `dd`, `yy`, `pP`, `u`).
 */
export class NativeVimController {
  private mode: VimMode = 'normal';
  private pendingOp = '';
  private yankRegister = '';
  private searchQuery = '';
  private lastSearchBuffer = '';
  private visualAnchor = 0;

  constructor(
    private readonly getArea: () => HTMLTextAreaElement | undefined,
    private readonly applyTextEdit: (nextValue: string, caretStart: number, caretEnd?: number) => void,
    private readonly undoEdit: () => void,
    private readonly onStateChange: (state: VimStateSnapshot) => void,
  ) {
    this.emitState('-- NORMAL --');
  }

  getMode(): VimMode {
    return this.mode;
  }

  resetToNormal(): void {
    this.mode = 'normal';
    this.pendingOp = '';
    this.lastSearchBuffer = '';
    const area = this.getArea();
    if (area && area.selectionStart !== area.selectionEnd) {
      const pos = area.selectionStart;
      area.setSelectionRange(pos, pos);
    }
    this.emitState('-- NORMAL --');
  }

  handleKeyDown(event: KeyboardEvent): boolean {
    const area = this.getArea();
    if (!area || area.readOnly) return false;
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return false;

    const key = event.key;

    if (this.mode === 'insert') {
      if (key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        const pos = Math.max(0, area.selectionStart - 1);
        const lineStart = area.value.lastIndexOf('\n', area.selectionStart - 1) + 1;
        const clamped = Math.max(lineStart, pos);
        area.setSelectionRange(clamped, clamped);
        this.resetToNormal();
        return true;
      }
      return false;
    }

    if (this.mode === 'search') {
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Escape') {
        this.resetToNormal();
      } else if (key === 'Enter') {
        this.searchQuery = this.lastSearchBuffer;
        this.mode = 'normal';
        this.findNext(area, 1);
        this.emitState(this.searchQuery ? `/${this.searchQuery}` : '-- NORMAL --');
      } else if (key === 'Backspace') {
        this.lastSearchBuffer = this.lastSearchBuffer.slice(0, -1);
        this.emitState(`/${this.lastSearchBuffer}`);
      } else if (key.length === 1) {
        this.lastSearchBuffer += key;
        this.emitState(`/${this.lastSearchBuffer}`);
      }
      return true;
    }

    if (key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.resetToNormal();
      return true;
    }

    // Ignore non-character modifiers/arrows so browser navigation keys work normally
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) {
      return false;
    }

    event.preventDefault();
    event.stopPropagation();

    const value = area.value;
    const caret = area.selectionStart;

    // Two-key sequences: dd, yy, gg
    if (this.pendingOp) {
      const seq = this.pendingOp + key;
      this.pendingOp = '';
      if (seq === 'gg') {
        this.moveCaret(area, 0);
        return true;
      }
      if (seq === 'dd') {
        const { start, end } = this.lineRangeWithNewline(value, caret);
        this.yankRegister = value.slice(start, end);
        const next = value.slice(0, start) + value.slice(end);
        const nextCaret = Math.min(start, next.length);
        this.applyTextEdit(next, nextCaret);
        this.emitState('-- NORMAL --');
        return true;
      }
      if (seq === 'yy') {
        const { start, end } = this.lineRangeWithNewline(value, caret);
        this.yankRegister = value.slice(start, end);
        this.emitState('1 línea copiada');
        return true;
      }
      return true;
    }

    if (key === 'd' || key === 'y' || key === 'g') {
      if (this.mode === 'visual') {
        const s = Math.min(area.selectionStart, area.selectionEnd);
        const e = Math.max(area.selectionStart, area.selectionEnd);
        if (key === 'y') {
          this.yankRegister = value.slice(s, e);
          this.mode = 'normal';
          area.setSelectionRange(s, s);
          this.emitState('Selección copiada');
          return true;
        }
        if (key === 'd') {
          this.yankRegister = value.slice(s, e);
          this.mode = 'normal';
          this.applyTextEdit(value.slice(0, s) + value.slice(e), s);
          this.emitState('-- NORMAL --');
          return true;
        }
      }
      this.pendingOp = key;
      this.emitState(key);
      return true;
    }

    // Mode switches
    if (key === 'i') {
      this.mode = 'insert';
      this.emitState('-- INSERT --');
      return true;
    }
    if (key === 'I') {
      const { start, firstNonWs } = this.lineInfo(value, caret);
      area.setSelectionRange(firstNonWs, firstNonWs);
      if (firstNonWs < start) area.setSelectionRange(start, start);
      this.mode = 'insert';
      this.emitState('-- INSERT --');
      return true;
    }
    if (key === 'a') {
      const lineEnd = this.lineEnd(value, caret);
      const nextPos = Math.min(lineEnd, caret + 1);
      area.setSelectionRange(nextPos, nextPos);
      this.mode = 'insert';
      this.emitState('-- INSERT --');
      return true;
    }
    if (key === 'A') {
      const lineEnd = this.lineEnd(value, caret);
      area.setSelectionRange(lineEnd, lineEnd);
      this.mode = 'insert';
      this.emitState('-- INSERT --');
      return true;
    }
    if (key === 'o') {
      const lineEnd = this.lineEnd(value, caret);
      const next = value.slice(0, lineEnd) + '\n' + value.slice(lineEnd);
      this.mode = 'insert';
      this.applyTextEdit(next, lineEnd + 1);
      this.emitState('-- INSERT --');
      return true;
    }
    if (key === 'O') {
      const { start } = this.lineInfo(value, caret);
      const next = value.slice(0, start) + '\n' + value.slice(start);
      this.mode = 'insert';
      this.applyTextEdit(next, start);
      this.emitState('-- INSERT --');
      return true;
    }
    if (key === 'v') {
      if (this.mode === 'visual') {
        this.resetToNormal();
      } else {
        this.mode = 'visual';
        this.visualAnchor = caret;
        area.setSelectionRange(caret, Math.min(value.length, caret + 1));
        this.emitState('-- VISUAL --');
      }
      return true;
    }
    if (key === '/') {
      this.mode = 'search';
      this.lastSearchBuffer = '';
      this.emitState('/');
      return true;
    }
    if (key === 'n' || key === 'N') {
      this.findNext(area, key === 'n' ? 1 : -1);
      return true;
    }
    if (key === 'u') {
      this.undoEdit();
      this.emitState('-- NORMAL --');
      return true;
    }
    if (key === 'x') {
      if (this.mode === 'visual') {
        const s = Math.min(area.selectionStart, area.selectionEnd);
        const e = Math.max(area.selectionStart, area.selectionEnd);
        this.yankRegister = value.slice(s, e);
        this.mode = 'normal';
        this.applyTextEdit(value.slice(0, s) + value.slice(e), s);
      } else if (caret < value.length && value[caret] !== '\n') {
        this.yankRegister = value[caret];
        this.applyTextEdit(value.slice(0, caret) + value.slice(caret + 1), caret);
      }
      this.emitState('-- NORMAL --');
      return true;
    }
    if (key === 'p' || key === 'P') {
      if (!this.yankRegister) return true;
      if (this.yankRegister.endsWith('\n')) {
        const insertAt = key === 'p' ? Math.min(value.length, this.lineEnd(value, caret) + 1) : this.lineInfo(value, caret).start;
        const prefix = key === 'p' && insertAt === value.length && !value.endsWith('\n') ? '\n' : '';
        const textToInsert = prefix + (insertAt === value.length ? this.yankRegister.replace(/\n$/, '') : this.yankRegister);
        this.applyTextEdit(value.slice(0, insertAt) + textToInsert + value.slice(insertAt), insertAt);
      } else {
        const pos = key === 'p' ? Math.min(this.lineEnd(value, caret), caret + 1) : caret;
        this.applyTextEdit(value.slice(0, pos) + this.yankRegister + value.slice(pos), pos + this.yankRegister.length - 1);
      }
      return true;
    }

    // Motions
    let nextPos = caret;
    const activeCaret = this.mode === 'visual' ? (area.selectionDirection === 'backward' ? area.selectionStart : area.selectionEnd) : caret;
    if (key === 'h') nextPos = Math.max(this.lineInfo(value, activeCaret).start, activeCaret - 1);
    else if (key === 'l') nextPos = Math.min(this.lineEnd(value, activeCaret), activeCaret + 1);
    else if (key === 'j') nextPos = this.moveVertical(value, activeCaret, 1);
    else if (key === 'k') nextPos = this.moveVertical(value, activeCaret, -1);
    else if (key === '0') nextPos = this.lineInfo(value, activeCaret).start;
    else if (key === '^') nextPos = this.lineInfo(value, activeCaret).firstNonWs;
    else if (key === '$') nextPos = this.lineEnd(value, activeCaret);
    else if (key === 'w') nextPos = this.nextWordStart(value, activeCaret);
    else if (key === 'b') nextPos = this.prevWordStart(value, activeCaret);
    else if (key === 'G') nextPos = value.length;

    if (nextPos !== activeCaret || ['0', '^', '$', 'G', 'h', 'j', 'k', 'l', 'w', 'b'].includes(key)) {
      this.moveCaret(area, nextPos);
    }
    return true;
  }

  private moveCaret(area: HTMLTextAreaElement, nextPos: number): void {
    const clamped = Math.max(0, Math.min(area.value.length, nextPos));
    if (this.mode === 'visual') {
      const start = Math.min(this.visualAnchor, clamped);
      const end = Math.max(this.visualAnchor, clamped);
      area.setSelectionRange(start, Math.max(start + 1, end), clamped < this.visualAnchor ? 'backward' : 'forward');
    } else {
      area.setSelectionRange(clamped, clamped);
    }
  }

  private lineInfo(value: string, pos: number): { start: number; firstNonWs: number } {
    const start = value.lastIndexOf('\n', pos - 1) + 1;
    let firstNonWs = start;
    while (firstNonWs < value.length && (value[firstNonWs] === ' ' || value[firstNonWs] === '\t')) {
      firstNonWs++;
    }
    return { start, firstNonWs };
  }

  private lineEnd(value: string, pos: number): number {
    const idx = value.indexOf('\n', pos);
    return idx === -1 ? value.length : idx;
  }

  private lineRangeWithNewline(value: string, pos: number): { start: number; end: number } {
    const start = value.lastIndexOf('\n', pos - 1) + 1;
    const nl = value.indexOf('\n', pos);
    const end = nl === -1 ? value.length : nl + 1;
    return { start, end };
  }

  private moveVertical(value: string, pos: number, delta: -1 | 1): number {
    const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
    const col = pos - lineStart;
    if (delta < 0) {
      if (lineStart === 0) return pos;
      const prevEnd = lineStart - 1;
      const prevStart = value.lastIndexOf('\n', prevEnd - 1) + 1;
      return Math.min(prevEnd, prevStart + col);
    }
    const curEnd = value.indexOf('\n', pos);
    if (curEnd === -1) return pos;
    const nextStart = curEnd + 1;
    const nextEnd = value.indexOf('\n', nextStart);
    const targetEnd = nextEnd === -1 ? value.length : nextEnd;
    return Math.min(targetEnd, nextStart + col);
  }

  private nextWordStart(value: string, pos: number): number {
    const len = value.length;
    let i = pos;
    const isWord = (c: string) => /[\w\\]/.test(c);
    if (i < len && isWord(value[i])) {
      while (i < len && isWord(value[i])) i++;
    } else if (i < len && !/\s/.test(value[i])) {
      while (i < len && !/\s/.test(value[i]) && !isWord(value[i])) i++;
    }
    while (i < len && /\s/.test(value[i])) i++;
    return i;
  }

  private prevWordStart(value: string, pos: number): number {
    let i = Math.max(0, pos - 1);
    const isWord = (c: string) => /[\w\\]/.test(c);
    while (i > 0 && /\s/.test(value[i])) i--;
    if (isWord(value[i])) {
      while (i > 0 && isWord(value[i - 1])) i--;
    } else {
      while (i > 0 && !/\s/.test(value[i - 1]) && !isWord(value[i - 1])) i--;
    }
    return i;
  }

  private findNext(area: HTMLTextAreaElement, dir: 1 | -1): void {
    if (!this.searchQuery) return;
    const value = area.value;
    const from = area.selectionStart;
    if (dir > 0) {
      let idx = value.indexOf(this.searchQuery, from + 1);
      if (idx === -1) idx = value.indexOf(this.searchQuery, 0);
      if (idx >= 0) this.moveCaret(area, idx);
    } else {
      let idx = value.lastIndexOf(this.searchQuery, Math.max(0, from - 1));
      if (idx === -1) idx = value.lastIndexOf(this.searchQuery);
      if (idx >= 0) this.moveCaret(area, idx);
    }
  }

  private emitState(status: string): void {
    this.onStateChange({ mode: this.mode, status });
  }
}
