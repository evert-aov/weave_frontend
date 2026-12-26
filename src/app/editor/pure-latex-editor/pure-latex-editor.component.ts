import { AiDocumentService } from '../../core/services/ai-document.service';
import { cleanLatexSource } from '../../core/utils/ai-edit-text';
import { Component, Input, OnChanges, OnDestroy, ViewChild, computed, inject, signal } from '@angular/core';
import { FullscreenPanelDirective } from '../../shared/directives/fullscreen-panel.directive';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { BibliographyService } from '../../core/services/bibliography.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { NativeLatexEditorComponent } from '../../shared/latex/native-latex-editor.component';
import { LatexPreviewComponent } from '../../shared/latex/latex-preview.component';
import { LatexProjectFile, downloadLatexFile } from '../../shared/latex/latex-compiler.service';
import { EditorKeybindingsService } from '../../shared/code-editor/editor-keybindings.service';
import { ViewportService } from '../../core/services/viewport.service';

const TEMPLATE = String.raw`\documentclass[10pt,a4paper]{article}
\usepackage[utf8]{inputenc}
\usepackage[spanish]{babel}
\usepackage{amsmath,amssymb,geometry,multicol,booktabs,array}
\usepackage[siunitx]{circuitikz}
\usetikzlibrary{babel}
\geometry{margin=1.5cm}
\setlength{\parindent}{0pt}

\begin{document}

\end{document}
`;

@Component({
  selector: 'app-pure-latex-editor', standalone: true,
  imports: [FullscreenPanelDirective, IconComponent, NativeLatexEditorComponent, LatexPreviewComponent],
  templateUrl: './pure-latex-editor.component.html', styleUrl: './pure-latex-editor.component.css',
})
export class PureLatexEditorComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) note!: Note;
  @ViewChild(LatexPreviewComponent) preview?: LatexPreviewComponent;
  @ViewChild('latexEditor') latexEditor?: NativeLatexEditorComponent;
  readonly notes = inject(NotesService);
  readonly viewport = inject(ViewportService);
  readonly mobilePane = signal<'code' | 'preview'>('code');
  private readonly bibService = inject(BibliographyService, { optional: true });
  private readonly keybindings = inject(EditorKeybindingsService);
  readonly fileError = signal('');
  readonly splitPercent = signal<number>(50);
  readonly isResizing = signal(false);
  readonly editorLine = signal<number>(1);
  readonly projectFiles = signal<LatexProjectFile[]>([]);
  readonly activeFilePath = signal<string>('main.tex');
  readonly activeProjectFile = computed(() =>
    this.projectFiles().find((f) => f.path === this.activeFilePath()) ?? null,
  );
  readonly vimActive = computed(() => this.keybindings.vim());
  readonly fileName = computed(() => {
    const raw = (this.note?.title || 'documento').trim();
    return raw.toLowerCase().endsWith('.tex') ? raw : `${raw}.tex`;
  });
  source = '';
  private readonly aiDocuments = inject(AiDocumentService);
  private readonly unregisterAi = this.aiDocuments.register({
    owner: () => this.ownerId,
    fields: () => [{ id: 'latex:source', text: this.source }],
    apply: values => { const value = values.get('latex:source'); if (value !== undefined) this.change(cleanLatexSource(value, true)); },
  });
  private ownerId?: string;
  private destroyed = false;
  ngOnChanges(): void {
    if (this.ownerId === this.note._id) return;
    this.ownerId = this.note._id;
    this.source = typeof this.note.docData?.source === 'string' ? this.note.docData.source : '';
    const rawFiles = Array.isArray(this.note.docData?.files) ? this.note.docData.files : [];
    this.projectFiles.set(
      rawFiles.filter(
        (f: any): f is LatexProjectFile =>
          f && typeof f.path === 'string' && (f.encoding === 'utf8' || f.encoding === 'base64') && typeof f.content === 'string',
      ),
    );
    this.activeFilePath.set('main.tex');
    this.fileError.set('');
  }
  private persistDocData(): void {
    const files = this.projectFiles();
    const payload = files.length
      ? { version: 1, source: this.source, files }
      : { version: 1, source: this.source };
    this.notes.updateDocData(payload, this.ownerId);
  }
  change(value: string): void {
    if (this.destroyed || this.notes.isReadingMode()) return;
    if (value.length > 300000) { this.fileError.set('El documento supera 300 000 caracteres.'); return; }
    this.source = value; this.fileError.set('');
    this.persistDocData();
  }
  activeEditorContent(): string {
    const file = this.activeProjectFile();
    if (!file) return this.source;
    return file.encoding === 'utf8' ? file.content : '';
  }
  onActiveContentChange(value: string): void {
    const activePath = this.activeFilePath();
    if (activePath === 'main.tex') {
      this.change(value);
      return;
    }
    if (this.destroyed || this.notes.isReadingMode()) return;
    this.projectFiles.update((files) =>
      files.map((f) => (f.path === activePath && f.encoding === 'utf8' ? { ...f, content: value } : f)),
    );
    this.persistDocData();
  }
  addAuxiliaryTextFile(): void {
    if (this.notes.isReadingMode()) return;
    const existing = new Set(this.projectFiles().map((f) => f.path));
    let candidate = existing.has('references.bib') ? 'sections/sec1.tex' : 'references.bib';
    let idx = 2;
    while (existing.has(candidate)) candidate = `sections/sec${idx++}.tex`;
    this.projectFiles.update((prev) => [
      ...prev,
      {
        path: candidate,
        encoding: 'utf8',
        content: candidate.endsWith('.bib')
          ? '% Referencias BibTeX\n'
          : `% ${candidate}\n\\section{Nueva sección}\n`,
      },
    ]);
    this.activeFilePath.set(candidate);
    this.persistDocData();
  }
  syncBibliographyFromLibrary(): void {
    if (this.notes.isReadingMode() || !this.bibService) return;
    this.bibService.exportBibtex().subscribe({
      next: ({ bibtex }) => {
        const content = bibtex || '% Sin entradas guardadas en Biblioteca';
        this.projectFiles.update((prev) => {
          const without = prev.filter((f) => f.path !== 'references.bib');
          return [...without, { path: 'references.bib', encoding: 'utf8', content }];
        });
        this.activeFilePath.set('references.bib');
        this.persistDocData();
      },
      error: () => this.fileError.set('No se pudo sincronizar la biblioteca BibTeX.'),
    });
  }
  async importProjectAsset(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.notes.isReadingMode()) return;
    const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, '_');
    if (!safeName || safeName === 'main.tex' || file.size > 4_000_000) {
      this.fileError.set('Activo no válido o supera 4 MB.');
      return;
    }
    const isText = /\.(tex|bib|sty|cls|txt)$/i.test(safeName);
    try {
      let content = '';
      let encoding: 'utf8' | 'base64' = 'base64';
      if (isText) {
        content = await file.text();
        encoding = 'utf8';
      } else {
        const buf = new Uint8Array(await file.arrayBuffer());
        let bin = '';
        for (const byte of buf) bin += String.fromCharCode(byte);
        content = btoa(bin);
      }
      this.projectFiles.update((prev) => [
        ...prev.filter((f) => f.path !== safeName),
        { path: safeName, encoding, content },
      ]);
      this.activeFilePath.set(safeName);
      this.persistDocData();
    } catch {
      this.fileError.set('No se pudo leer el archivo adjunto.');
    }
  }
  removeProjectFile(path: string, event: Event): void {
    event.stopPropagation();
    if (this.notes.isReadingMode()) return;
    this.projectFiles.update((prev) => prev.filter((f) => f.path !== path));
    if (this.activeFilePath() === path) this.activeFilePath.set('main.tex');
    this.persistDocData();
  }
  onSyncTexJump(line: number): void {
    this.activeFilePath.set('main.tex');
    queueMicrotask(() => this.latexEditor?.jumpToLine(line));
  }
  insertTemplate(): void { if (!this.source.trim()) this.change(TEMPLATE); }
  downloadSource(): void { downloadLatexFile(new Blob([this.source], { type: 'application/x-tex;charset=utf-8' }), this.note.title, 'tex'); }
  toggleVim(): void { this.keybindings.setVim(!this.keybindings.vim()); }
  startSplitResize(event: PointerEvent): void {
    if (event.button !== 0) return;
    const target = event.currentTarget as HTMLElement;
    const container = target.closest('.latex-workspace') as HTMLElement;
    if (!container) return;
    event.preventDefault();
    target.setPointerCapture(event.pointerId);
    this.isResizing.set(true);

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0) return;
      const percent = Math.min(80, Math.max(20, ((e.clientX - rect.left) / rect.width) * 100));
      this.splitPercent.set(Math.round(percent * 10) / 10);
    };
    const onPointerUp = (e: PointerEvent) => {
      try { target.releasePointerCapture(e.pointerId); } catch {}
      this.isResizing.set(false);
      target.removeEventListener('pointermove', onPointerMove);
      target.removeEventListener('pointerup', onPointerUp);
    };
    target.addEventListener('pointermove', onPointerMove);
    target.addEventListener('pointerup', onPointerUp);
  }
  resetSplit(): void { this.splitPercent.set(50); }
  async importSource(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement; const file = input.files?.[0]; input.value = '';
    if (!file || this.notes.isReadingMode()) return;
    if (!/\.tex$/i.test(file.name) || file.size > 1200000) { this.fileError.set('Selecciona un archivo .tex de hasta 1,2 MB.'); return; }
    const owner = this.ownerId; const before = this.source;
    try {
      const source = await file.text();
      if (owner !== this.ownerId || this.notes.isReadingMode()) return;
      if (this.source !== before) { this.fileError.set('El contenido cambió durante la importación. Vuelve a seleccionar el archivo.'); return; }
      this.change(source);
    } catch { this.fileError.set('No se pudo leer el archivo.'); }
  }
  keydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault(); event.stopPropagation(); this.preview?.compile();
    }
  }
  ngOnDestroy(): void { this.unregisterAi(); this.destroyed = true; }
}
