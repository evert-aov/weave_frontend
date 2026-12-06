import { FullscreenPanelDirective } from '../directives/fullscreen-panel.directive';
import { IconComponent } from '../components/icon/icon.component';
import { Component, EventEmitter, Input, OnChanges, Output, ViewChild, computed, inject, signal } from '@angular/core';
import { WeaveCodeEditorComponent } from '../code-editor/weave-code-editor.component';
import { EditorKeybindingsService } from '../code-editor/editor-keybindings.service';
import { VimStateSnapshot } from '../code-editor/native-vim';

@Component({
  selector: 'app-native-latex-editor',
  standalone: true,
  host: { '[class.fill]': 'fill' },
  imports: [WeaveCodeEditorComponent, FullscreenPanelDirective, IconComponent],
  template: `
    <div class="latex-editor-panel" appFullscreenPanel #fullscreen="fullscreenPanel" [class.fill]="fill">
      @if (showToolbar) {
        <div class="source-toolbar">
          <span>LaTeX</span>
          <div class="toolbar-actions">
            @if (showFullscreen) {
              <button
                type="button"
                (click)="fullscreen.toggle()"
                [attr.aria-pressed]="fullscreen.expanded()"
                [title]="fullscreen.expanded() ? 'Salir de pantalla completa' : 'Editor en pantalla completa'"
                aria-label="Pantalla completa del editor"
              >
                <app-icon [name]="fullscreen.expanded() ? 'minimize' : 'maximize'" [size]="14" />
              </button>
            }
            <button
              type="button"
              (click)="toggleVim()"
              [disabled]="readonly"
              [attr.aria-pressed]="vimActive()"
              title="Activar o desactivar atajos Vim"
            >Vim</button>
          </div>
        </div>
      }

      <div class="editor-host" [class.fill-box]="fill || fullscreen.expanded()">
        <app-weave-code-editor
          #codeEditor
          [value]="value"
          [language]="language()"
          [readOnly]="readonly"
          [lineNumbers]="!compact"
          [wordWrap]="true"
          [fontSize]="13"
          [lineHeight]="21"
          [height]="fill || fullscreen.expanded() ? null : actualHeight()"
          [fill]="fill || fullscreen.expanded()"
          [ariaLabel]="label"
          [maxLength]="300000"
          [latexAutocomplete]="true"
          [latexDocument]="documentMode"
          [vimEnabled]="vimActive()"
          (valueChange)="onEditorValueChange($event)"
          (cursorChange)="onCursorLineChange($event.line)"
          (submitEditor)="submitEditor.emit()"
          (vimStateChange)="onVimStateChange($event)"
        ></app-weave-code-editor>
      </div>

      @if (vimActive()) {
        <div class="vim-status" aria-live="polite">{{ vimStatusText() }}</div>
        <span class="hint">i: insertar · Esc: normal · v: seleccionar · /: buscar · u: deshacer</span>
      }
    </div>
  `,
  styles: [`
    .latex-editor-panel.fill,.latex-editor-panel.panel-fullscreen { display:flex; flex-direction:column; height:100%; min-height:0; }
    .latex-editor-panel.panel-fullscreen { position:fixed; inset:0; z-index:10000; width:100%; background:var(--bg,#fff); color:var(--text); }
    .latex-editor-panel.panel-fullscreen .editor-host { flex:1; min-height:0 !important; display:flex; flex-direction:column; }
    :host.fill { display:flex; flex-direction:column; height:100%; min-height:0; }
    :host.fill .editor-host { flex:1; min-height:0 !important; display:flex; flex-direction:column; }
    :host { display:block; min-width:0; }
    .source-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:6px 8px; font-size:11px; color:var(--muted); background:var(--panel); border:1px solid var(--border); border-radius:6px 6px 0 0; }
    .toolbar-actions { display:flex; align-items:center; gap:6px; }
    button { border:1px solid var(--border); border-radius:4px; padding:3px 10px; color:var(--text); background:var(--bg); cursor:pointer; }
    button[aria-pressed=true] { color:var(--accent); border-color:var(--accent); background:var(--accent-soft); }
    button:disabled { opacity:.5; cursor:default; }
    button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    .editor-host { width:100%; border:1px solid var(--border); overflow:hidden; }
    .editor-host.fill-box app-weave-code-editor { flex:1; display:flex; flex-direction:column; min-height:0; }
    .vim-status,.hint { display:block; padding:4px 8px; font:11px/1.5 monospace; color:var(--muted); background:var(--panel); overflow-wrap:anywhere; border:1px solid var(--border); border-top:0; }
  `],
})
export class NativeLatexEditorComponent implements OnChanges {
  @Input() value = '';
  @Input() readonly = false;
  @Input() documentMode = false;
  @Input() height = 360;
  @Input() fill = false;
  @Input() showFullscreen = true;
  @Input() showToolbar = true;
  @Input() compact = false;
  @Input() label = 'Código LaTeX';

  @Output() valueChange = new EventEmitter<string>();
  @Output() submitEditor = new EventEmitter<void>();
  @Output() cursorLineChange = new EventEmitter<number>();

  @ViewChild('codeEditor') codeEditor?: WeaveCodeEditorComponent;

  readonly preferences = inject(EditorKeybindingsService);
  readonly actualHeight = signal(360);
  readonly vimStatusText = signal('-- NORMAL --');
  private readonly readonlySig = signal(false);
  private readonly documentModeSig = signal(false);
  readonly vimActive = computed(() => !this.readonlySig() && this.preferences.vim());
  readonly language = computed(() => (this.documentModeSig() ? 'latex-document' : 'latex-math'));

  ngOnChanges(): void {
    this.readonlySig.set(this.readonly);
    this.documentModeSig.set(this.documentMode);
    const base = this.compact ? Math.max(100, this.height) : this.height;
    if (this.compact) {
      const lines = Math.max(1, (this.value || '').split('\n').length);
      this.actualHeight.set(Math.min(420, Math.max(base, lines * 21 + 22)));
    } else {
      this.actualHeight.set(base);
    }
  }

  onEditorValueChange(next: string): void {
    this.value = next;
    if (this.compact) {
      const lines = Math.max(1, next.split('\n').length);
      this.actualHeight.set(Math.min(420, Math.max(100, this.height, lines * 21 + 22)));
    }
    this.valueChange.emit(next);
  }

  focus(): void {
    this.codeEditor?.focus();
  }

  jumpToLine(line: number): void {
    this.codeEditor?.jumpToLine(line);
  }

  onCursorLineChange(line: number): void {
    this.cursorLineChange.emit(line);
  }

  insertSource(template: string): void {
    this.codeEditor?.insertAtSelection(template, true);
  }

  toggleVim(): void {
    this.preferences.setVim(!this.preferences.vim());
  }

  onVimStateChange(state: VimStateSnapshot): void {
    this.vimStatusText.set(state.status || '-- NORMAL --');
  }
}
