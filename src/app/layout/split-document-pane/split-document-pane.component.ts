import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SplitViewService } from '../../core/services/split-view.service';
import { NotesService } from '../../core/services/notes.service';
import { SpacesService } from '../../core/services/spaces.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent, IconName } from '../../shared/components/icon/icon.component';
import { LazyLoadStateComponent } from '../../shared/components/lazy-load-state/lazy-load-state.component';
import { PureDocEditorComponent } from '../../editor/pure-doc-editor/pure-doc-editor.component';
import { PureSheetEditorComponent } from '../../editor/pure-sheet-editor/pure-sheet-editor.component';
import { PureCanvasEditorComponent } from '../../editor/pure-canvas-editor/pure-canvas-editor.component';
import { PureSlideEditorComponent } from '../../editor/pure-slide-editor/pure-slide-editor.component';
import { PureLatexEditorComponent } from '../../editor/pure-latex-editor/pure-latex-editor.component';
import { DocumentEditorComponent } from '../../editor/document-editor/document-editor.component';
import { buildSpaceTree } from '../sidebar/space-tree';
import type { NoteSummary } from '../../core/models/note.model';
import type { Space } from '../../core/models/space.model';

export interface SplitDirectoryEntry {
  key: string;
  name: string;
  level: number;
  notes: NoteSummary[];
}

/**
 * Panel secundario de Vista Dividida (Split View).
 * Muestra el editor completo real correspondiente al docType del documento secundario
 * y permite navegar todos los directorios mostrando la lista de archivos al posar
 * el cursor o enfocar cada directorio.
 */
@Component({
  selector: 'app-split-document-pane',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    IconComponent,
    LazyLoadStateComponent,
    PureDocEditorComponent,
    PureSheetEditorComponent,
    PureCanvasEditorComponent,
    PureSlideEditorComponent,
    PureLatexEditorComponent,
    DocumentEditorComponent,
  ],
  templateUrl: './split-document-pane.component.html',
  styleUrl: './split-document-pane.component.css',
})
export class SplitDocumentPaneComponent implements OnInit {
  readonly splitView = inject(SplitViewService);
  readonly notesService = inject(NotesService);
  private readonly spacesService = inject(SpacesService, { optional: true });
  readonly i18n = inject(I18nService);
  private readonly hostElement = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly pickerOpen = signal<boolean>(false);
  readonly hoveredDirectoryKey = signal<string | null>(null);
  private readonly fetchedAllNotes = signal<NoteSummary[] | null>(null);

  readonly allAvailableNotes = computed<NoteSummary[]>(() => {
    const primaryId = this.notesService.currentNote()?._id;
    const base = this.fetchedAllNotes() ?? this.notesService.notesList();
    return base.filter((n) => n._id !== primaryId);
  });

  readonly directoryEntries = computed<SplitDirectoryEntry[]>(() => {
    const notes = this.allAvailableNotes();
    const bySpace = new Map<string, NoteSummary[]>();
    for (const note of notes) {
      const spaceKey = (note.space || '').trim() || 'General';
      const list = bySpace.get(spaceKey);
      if (list) list.push(note);
      else bySpace.set(spaceKey, [note]);
    }

    const entries: SplitDirectoryEntry[] = [];
    const seenKeys = new Set<string>();
    const flatTree: Space[] = [];
    const walk = (branch: Space[]) => {
      for (const s of branch) {
        flatTree.push(s);
        if (s.children?.length) walk(s.children);
      }
    };
    const rawSpaces = this.spacesService?.spacesList?.() ?? [];
    walk(buildSpaceTree(rawSpaces));

    for (const space of flatTree) {
      const key = (space.path || space.name || '').trim();
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);
      entries.push({
        key,
        name: space.name || key,
        level: space.level ?? 0,
        notes: bySpace.get(key) ?? [],
      });
    }

    for (const [spaceKey, list] of bySpace.entries()) {
      if (!seenKeys.has(spaceKey)) {
        seenKeys.add(spaceKey);
        entries.push({
          key: spaceKey,
          name: spaceKey,
          level: 0,
          notes: list,
        });
      }
    }

    return entries;
  });

  readonly activeDirectoryNotes = computed<NoteSummary[]>(() => {
    const key = this.hoveredDirectoryKey();
    if (!key) return [];
    return this.directoryEntries().find((d) => d.key === key)?.notes ?? [];
  });

  readonly pickerTriggerLabel = computed<string>(() => {
    const sec = this.splitView.liveSecondaryNote();
    if (!sec) return this.i18n.t('split.choose_document');
    return `${sec.title || 'Untitled'} · ${sec.space}`;
  });

  ngOnInit(): void {
    this.loadCatalog();
  }

  togglePicker(): void {
    const next = !this.pickerOpen();
    this.pickerOpen.set(next);
    if (next) {
      this.loadCatalog();
      this.hoveredDirectoryKey.set(null);
    }
  }

  onDirectoryHover(dirKey: string): void {
    this.hoveredDirectoryKey.set(dirKey);
  }

  onSelectDocument(noteId: string): void {
    if (!noteId) return;
    this.pickerOpen.set(false);
    this.hoveredDirectoryKey.set(null);
    void this.splitView.openInSplit(noteId);
  }

  getDocTypeIcon(docType?: string): IconName {
    switch (docType) {
      case 'latex':
        return 'sigma';
      case 'sheet':
        return 'sheet';
      case 'canvas':
        return 'canvas';
      case 'slide':
        return 'presentation';
      default:
        return 'file-text';
    }
  }

  getDocTypeLabel(docType?: string): string {
    switch (docType) {
      case 'doc':
        return 'Word';
      case 'sheet':
        return 'Excel';
      case 'canvas':
        return 'Canvas';
      case 'slide':
        return 'Slides';
      case 'latex':
        return 'LaTeX';
      default:
        return 'Blocks';
    }
  }

  @HostListener('document:pointerdown', ['$event'])
  onDocumentPointerDown(event: PointerEvent): void {
    if (!this.pickerOpen()) return;
    const target = event.target as Node | null;
    if (target && !this.hostElement.nativeElement.contains(target)) {
      this.pickerOpen.set(false);
    }
  }

  @HostListener('keydown.escape')
  onEscape(): void {
    if (this.pickerOpen()) {
      this.pickerOpen.set(false);
    }
  }

  private loadCatalog(): void {
    const spacesSvc = this.spacesService;
    if (spacesSvc && spacesSvc.spacesList().length === 0 && typeof spacesSvc.loadSpaces === 'function') {
      spacesSvc.loadSpaces().subscribe({ error: () => {} });
    }
    if (typeof this.notesService.getAllNotesSummary === 'function') {
      this.notesService.getAllNotesSummary().subscribe({
        next: (rows) => this.fetchedAllNotes.set(rows),
        error: () => {},
      });
    }
  }
}
