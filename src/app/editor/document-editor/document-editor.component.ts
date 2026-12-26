import type { Note } from '../../core/models/note.model';
import { retainWordSessions } from './utils/word-sessions';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { richTextHtml } from '../../core/utils/ai-edit-text';
import { DestroyRef } from '@angular/core';
import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  Input,
  OnDestroy,
  QueryList,
  ViewChild,
  ViewChildren,
  computed,
  inject,
  signal,
  effect,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { BlockRailComponent } from '../block-rail/block-rail.component';
import { SlashMenuComponent } from '../slash-menu/slash-menu.component';
import { TextBlockComponent } from '../../blocks/text-block/text-block.component';
import { CanvasBlockComponent } from '../../blocks/canvas-block/canvas-block.component';
import { LatexBlockComponent } from '../../blocks/latex-block/latex-block.component';
import { ImageBlockComponent } from '../../blocks/image-block/image-block.component';
import { SheetBlockComponent } from '../../blocks/sheet-block/sheet-block.component';
import { CodeBlockComponent } from '../../blocks/code-block/code-block.component';
import { MermaidBlockComponent } from '../../blocks/mermaid-block/mermaid-block.component';
import { FileBlockComponent } from '../../blocks/file-block/file-block.component';
import { LiveEmbedBlockComponent } from '../../blocks/live-embed-block/live-embed-block.component';
import { Block, BlockType } from '../../core/models/block.model';
import type { NoteSummary } from '../../core/models/note.model';
import { LazyLoadStateComponent } from '../../shared/components/lazy-load-state/lazy-load-state.component';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { ViewportService } from '../../core/services/viewport.service';
import { AiService } from '../../core/services/ai.service';
import { MobileBottomSheetComponent, MobileSheetState, MobileStatusBarComponent } from '../../shared/components/mobile';
import {
  BlockSearchMatch,
  findBlockDocumentMatches,
  replaceInBlockContent,
} from './utils/block-document-search';

import { PureLatexEditorComponent } from '../pure-latex-editor/pure-latex-editor.component';
import { PureSheetEditorComponent } from '../pure-sheet-editor/pure-sheet-editor.component';
import { PureDocEditorComponent } from '../pure-doc-editor/pure-doc-editor.component';
import { WordRibbonHostComponent } from '../pure-doc-editor/components/word-ribbon-host/word-ribbon-host.component';
import { ExcelRibbonHostComponent } from '../pure-sheet-editor/components/excel-ribbon-host/excel-ribbon-host.component';
import { PureCanvasEditorComponent } from '../pure-canvas-editor/pure-canvas-editor.component';
import { PureSlideEditorComponent } from '../pure-slide-editor/pure-slide-editor.component';
import { PurePdfEditorComponent } from '../pure-pdf-editor/pure-pdf-editor.component';
import { EmptyWorkspaceViewComponent } from './components/empty-workspace-view/empty-workspace-view.component';

/**
 * Editor Principal del Documento de Weave.
 * Orquesta los bloques utilizando un layout con canalón independiente para que los controles
 * nunca se sobrepongan a las letras o contenido escrito.
 * Permite reordenar bloques rápidamente arrastrando el tirador (:::) e insertar bloques
 * exactamente debajo del bloque activo.
 */
@Component({
  selector: 'app-document-editor',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IconComponent,
    BlockRailComponent,
    SlashMenuComponent,
    TextBlockComponent,
    CanvasBlockComponent,
    LatexBlockComponent,
    ImageBlockComponent,
    SheetBlockComponent,
    CodeBlockComponent,
    MermaidBlockComponent,
    FileBlockComponent,
    LiveEmbedBlockComponent,
    LazyLoadStateComponent,
    PureLatexEditorComponent,
    PureSheetEditorComponent,
    PureDocEditorComponent,
    WordRibbonHostComponent,
    ExcelRibbonHostComponent,
    PureCanvasEditorComponent,
    PureSlideEditorComponent,
    PurePdfEditorComponent,
    EmptyWorkspaceViewComponent,
    MobileBottomSheetComponent,
    MobileStatusBarComponent,
  ],
  templateUrl: './document-editor.component.html',
  styleUrl: './document-editor.component.css',
})
export class DocumentEditorComponent implements AfterViewInit, OnDestroy {
  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  readonly viewport = inject(ViewportService);
  readonly aiService = inject(AiService);
  private readonly actions = inject(WorkspaceActionsService);
  private readonly hostElement = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly mobileBlockSheetState = signal<MobileSheetState>('collapsed');

  readonly blockMobileStatusItems = computed<string[]>(() => {
    const note = this.activeNote();
    if (!note) return [];
    const isEs = this.i18n.currentLang() === 'es';
    const count = note.blocks?.length ?? 0;
    const blocksStr = isEs ? `${count} bloques` : `${count} blocks`;
    const modeStr = this.notesService.isReadingMode()
      ? (isEs ? 'Lectura' : 'Read')
      : (isEs ? 'Edición' : 'Edit');
    const saveStr = this.notesService.saveStatus() === 'saving'
      ? (isEs ? 'Guardando...' : 'Saving...')
      : (isEs ? 'Guardado' : 'Saved');
    return [blocksStr, modeStr, saveStr];
  });

  private readonly externalNoteSignal = signal<Note | undefined>(undefined);
  @Input() set externalNote(value: Note | undefined) {
    this.externalNoteSignal.set(value);
  }

  readonly activeNote = computed<Note | null>(() => {
    const ext = this.externalNoteSignal();
    if (ext?._id) return this.notesService.getLiveNote(ext._id) ?? ext;
    return this.notesService.currentNote();
  });

  private readonly aiDocuments = inject(AiDocumentService);
  readonly wordSessions = signal<Note[]>([]);
  readonly backlinks = signal<NoteSummary[]>([]);
  constructor() {
    effect(() => {
      if (this.externalNoteSignal()) {
        this.wordSessions.set([]);
        const ext = this.activeNote();
        if (ext?._id && (!ext.docType || ext.docType === 'block')) {
          this.notesService.getBacklinks(ext._id).subscribe({
            next: (rows) => this.backlinks.set(rows),
            error: () => this.backlinks.set([]),
          });
        } else {
          this.backlinks.set([]);
        }
        return;
      }
      const current = this.notesService.currentNote();
      const openIds = new Set(this.notesService.openTabs().map(tab => tab.noteId));
      this.wordSessions.update(previous => retainWordSessions(previous, current, openIds));
      if (current?._id && (!current.docType || current.docType === 'block')) {
        this.notesService.getBacklinks(current._id).subscribe({
          next: (rows) => this.backlinks.set(rows),
          error: () => this.backlinks.set([]),
        });
      } else {
        this.backlinks.set([]);
      }
    });
    inject(DestroyRef).onDestroy(this.aiDocuments.register({
      owner: () => {
        if (this.externalNoteSignal()) return undefined;
        const note = this.notesService.currentNote();
        return note && (!note.docType || note.docType === 'block') ? note._id : undefined;
      },
      fields: () => [{ id: 'document:append', text: '' }],
      apply: values => {
        const text = values.get('document:append');
        if (!text) return;
        this.notesService.addBlock('text');
        const block = this.notesService.currentNote()?.blocks.at(-1);
        if (block) {
          this.notesService.updateBlockContent(block.id, { format: 'richtext', html: richTextHtml(text) });
        }
      },
    }));
  }

  readonly showSlashMenu = signal<boolean>(false);
  readonly insertAfterIndex = signal<number | null>(null);
  readonly isBottomSlash = signal<boolean>(false);
  readonly activeBlockIndex = signal<number | null>(null);
  readonly newTagText = signal<string>('');
  readonly showTagInput = signal<boolean>(false);
  readonly showQuickInsertMenu = signal<boolean>(false);

  // Buscador y reemplazo interno para documentos por bloques
  readonly blockSearchOpen = signal<boolean>(false);
  readonly blockSearchReplaceMode = signal<boolean>(false);
  readonly blockSearchQuery = signal<string>('');
  readonly blockSearchReplacement = signal<string>('');
  readonly blockSearchCase = signal<boolean>(false);
  readonly blockSearchWholeWord = signal<boolean>(false);
  readonly blockSearchMatches = signal<BlockSearchMatch[]>([]);
  readonly blockSearchActiveIdx = signal<number>(0);
  readonly blockSearchStatus = signal<string>('');
  readonly ribbonViewVersion = signal<number>(0);
  private blockSearchTimer: ReturnType<typeof setTimeout> | null = null;
  private viewSubscriptions: { unsubscribe(): void }[] = [];

  @ViewChildren(TextBlockComponent) textBlockViews?: QueryList<TextBlockComponent>;
  @ViewChildren(SheetBlockComponent) sheetBlockViews?: QueryList<SheetBlockComponent>;
  @ViewChildren(CodeBlockComponent) codeBlockViews?: QueryList<CodeBlockComponent>;
  @ViewChild('blockSearchInput') blockSearchInput?: ElementRef<HTMLInputElement>;

  readonly activeBlock = computed<Block | null>(() => {
    const idx = this.activeBlockIndex();
    const blocks = this.activeNote()?.blocks ?? [];
    if (idx === null || idx < 0 || idx >= blocks.length) return null;
    return blocks[idx] ?? null;
  });

  readonly activeBlockLabel = computed<string>(() => {
    const type = this.activeBlock()?.type;
    switch (type) {
      case 'text': return this.i18n.t('block.context.word');
      case 'code': return this.i18n.t('block.context.code');
      case 'latex': return this.i18n.t('block.context.latex');
      case 'mermaid': return this.i18n.t('block.context.mermaid');
      case 'sheet': return this.i18n.t('block.context.sheet');
      case 'canvas': return this.i18n.t('block.context.canvas');
      case 'image': return this.i18n.t('block.context.image');
      case 'live-embed': return this.i18n.t('block.context.live_embed');
      case 'file': return this.i18n.t('block.context.file');
      default: return this.i18n.t('block.context.default');
    }
  });

  readonly activeWordEditor = computed<PureDocEditorComponent | null>(() => {
    this.ribbonViewVersion();
    const block = this.activeBlock();
    if (!block || block.type !== 'text' || !this.textBlockViews) return null;
    const view = this.textBlockViews.find((v) => v.block?.id === block.id);
    return view?.wordEditor ?? null;
  });

  readonly activeSheetEditor = computed<PureSheetEditorComponent | null>(() => {
    this.ribbonViewVersion();
    const block = this.activeBlock();
    if (!block || block.type !== 'sheet' || !this.sheetBlockViews) return null;
    const view = this.sheetBlockViews.find((v) => v.block?.id === block.id);
    return view?.sheetEditor ?? null;
  });

  ngAfterViewInit(): void {
    const bump = () => this.ribbonViewVersion.update((v) => v + 1);
    if (this.textBlockViews) {
      this.viewSubscriptions.push(this.textBlockViews.changes.subscribe(bump));
    }
    if (this.sheetBlockViews) {
      this.viewSubscriptions.push(this.sheetBlockViews.changes.subscribe(bump));
    }
    queueMicrotask(bump);
  }

  ngOnDestroy(): void {
    if (this.blockSearchTimer) clearTimeout(this.blockSearchTimer);
    for (const sub of this.viewSubscriptions) sub.unsubscribe();
    this.viewSubscriptions = [];
  }

  onBlockFocusedById(blockId: string): void {
    const blocks = this.activeNote()?.blocks ?? [];
    const idx = blocks.findIndex((b) => b.id === blockId);
    if (idx >= 0) {
      this.activeBlockIndex.set(idx);
    }
    this.ribbonViewVersion.update((v) => v + 1);
  }

  activeCodeComponent(): CodeBlockComponent | null {
    const block = this.activeBlock();
    if (!block || block.type !== 'code' || !this.codeBlockViews) return null;
    return this.codeBlockViews.find((v) => v.block?.id === block.id) ?? null;
  }

  zoomPercent(): number {
    return Math.round((this.notesService.documentZoom() || 1) * 100);
  }

  adjustZoom(delta: number): void {
    const current = this.notesService.documentZoom() || 1;
    const next = Math.min(1.6, Math.max(0.7, Math.round((current + delta) * 10) / 10));
    this.notesService.documentZoom.set(next);
  }

  resetZoom(): void {
    this.notesService.documentZoom.set(1);
  }

  insertBlockFromToolbar(type: BlockType): void {
    this.showQuickInsertMenu.set(false);
    const active = this.activeBlockIndex();
    const targetId = this.activeNote()?._id;
    this.notesService.addBlock(type, active !== null ? active : undefined, targetId);
    if (active !== null) {
      this.activeBlockIndex.set(active + 1);
    } else {
      const len = (this.activeNote()?.blocks ?? []).length;
      if (len > 0) this.activeBlockIndex.set(len - 1);
    }
    queueMicrotask(() => this.ribbonViewVersion.update((v) => v + 1));
  }

  insertLatexSnippet(snippet: string): void {
    const block = this.activeBlock();
    if (!block || block.type !== 'latex') return;
    const current = String(block.content?.['formula'] ?? '');
    const next = current ? `${current}\n${snippet}` : snippet;
    this.notesService.updateBlockContent(block.id, { formula: next }, this.activeNote()?._id);
  }

  setMermaidPreset(preset: string): void {
    const block = this.activeBlock();
    if (!block || block.type !== 'mermaid') return;
    this.notesService.updateBlockContent(block.id, { chart: preset }, this.activeNote()?._id);
  }

  moveActiveBlock(dir: 'up' | 'down'): void {
    const block = this.activeBlock();
    if (!block) return;
    this.notesService.moveBlock(block.id, dir, this.activeNote()?._id);
  }

  removeActiveBlock(): void {
    const block = this.activeBlock();
    if (!block) return;
    this.notesService.removeBlock(block.id, this.activeNote()?._id);
    this.activeBlockIndex.set(null);
  }

  openBlockSearch(replace = false): void {
    this.blockSearchOpen.set(true);
    this.blockSearchReplaceMode.set(replace && !this.notesService.isReadingMode());
    const selected = window.getSelection()?.toString().trim() || '';
    if (selected && selected.length <= 120) {
      this.blockSearchQuery.set(selected);
    }
    queueMicrotask(() => {
      this.blockSearchInput?.nativeElement?.focus();
      this.blockSearchInput?.nativeElement?.select();
    });
    if (this.blockSearchQuery().trim().length >= 3) {
      this.executeBlockSearch(false);
    }
  }

  closeBlockSearch(): void {
    if (this.blockSearchTimer) {
      clearTimeout(this.blockSearchTimer);
      this.blockSearchTimer = null;
    }
    this.blockSearchOpen.set(false);
    this.blockSearchMatches.set([]);
    this.blockSearchStatus.set('');
  }

  onBlockSearchQueryChange(value: string): void {
    this.blockSearchQuery.set(value);
    if (this.blockSearchTimer) {
      clearTimeout(this.blockSearchTimer);
      this.blockSearchTimer = null;
    }
    const trimmed = value.trim();
    if (!trimmed) {
      this.blockSearchMatches.set([]);
      this.blockSearchActiveIdx.set(0);
      this.blockSearchStatus.set('');
      return;
    }
    if (trimmed.length < 3) {
      this.blockSearchMatches.set([]);
      this.blockSearchActiveIdx.set(0);
      this.blockSearchStatus.set(this.i18n.t('block.search.min_chars'));
      return;
    }
    this.blockSearchTimer = setTimeout(() => {
      this.blockSearchTimer = null;
      this.executeBlockSearch(false);
    }, 180);
  }

  onBlockSearchOptionChange(): void {
    if (this.blockSearchQuery().trim().length >= 3) {
      this.executeBlockSearch(false);
    }
  }

  executeBlockSearch(allowShort = true): void {
    if (this.blockSearchTimer) {
      clearTimeout(this.blockSearchTimer);
      this.blockSearchTimer = null;
    }
    const query = this.blockSearchQuery().trim();
    if (!query) {
      this.blockSearchMatches.set([]);
      this.blockSearchStatus.set('');
      return;
    }
    if (!allowShort && query.length < 3) return;
    const blocks = this.activeNote()?.blocks ?? [];
    const matches = findBlockDocumentMatches(
      blocks,
      query,
      this.blockSearchCase(),
      this.blockSearchWholeWord(),
    );
    this.blockSearchMatches.set(matches);
    this.blockSearchActiveIdx.set(0);
    if (matches.length) {
      this.focusBlockSearchMatch(matches[0], 0, matches.length);
    } else {
      this.blockSearchStatus.set(this.i18n.t('block.search.no_matches'));
    }
  }

  stepBlockSearch(step: 1 | -1): void {
    const query = this.blockSearchQuery().trim();
    if (!query) return;
    let matches = this.blockSearchMatches();
    if (!matches.length) {
      this.executeBlockSearch(true);
      matches = this.blockSearchMatches();
      if (!matches.length) return;
      if (step < 0) {
        const last = matches.length - 1;
        this.focusBlockSearchMatch(matches[last], last, matches.length);
      }
      return;
    }
    const nextIdx = (this.blockSearchActiveIdx() + step + matches.length) % matches.length;
    this.focusBlockSearchMatch(matches[nextIdx], nextIdx, matches.length);
  }

  private focusBlockSearchMatch(match: BlockSearchMatch, idx: number, total: number): void {
    this.blockSearchActiveIdx.set(idx);
    this.activeBlockIndex.set(match.blockIndex);
    this.blockSearchStatus.set(
      this.i18n.t('block.search.matches_count', { current: idx + 1, total }),
    );
    const row = document.querySelector(`[data-block-id="${match.blockId}"]`) as HTMLElement | null;
    row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  }

  replaceCurrentBlockMatch(): void {
    if (this.notesService.isReadingMode()) return;
    const query = this.blockSearchQuery().trim();
    if (!query) return;
    let matches = this.blockSearchMatches();
    if (!matches.length) {
      this.executeBlockSearch(true);
      matches = this.blockSearchMatches();
    }
    const current = matches[this.blockSearchActiveIdx()];
    if (!current) return;
    const noteId = this.activeNote()?._id;
    const blocks = this.activeNote()?.blocks ?? [];
    const block = blocks.find((b) => b.id === current.blockId);
    if (!block) return;

    const res = replaceInBlockContent(
      block,
      query,
      this.blockSearchReplacement(),
      this.blockSearchCase(),
      this.blockSearchWholeWord(),
      false,
    );
    if (!res.patch || res.count === 0) {
      this.blockSearchStatus.set(this.i18n.t('block.search.unsupported_replace'));
      return;
    }
    this.notesService.updateBlockContent(block.id, res.patch, noteId);
    this.executeBlockSearch(true);
    this.blockSearchStatus.set(this.i18n.t('block.search.one_replaced'));
  }

  replaceAllBlockMatches(): void {
    if (this.notesService.isReadingMode()) return;
    const query = this.blockSearchQuery().trim();
    if (!query) return;
    const noteId = this.activeNote()?._id;
    const blocks = this.activeNote()?.blocks ?? [];
    let totalReplaced = 0;
    for (const block of blocks) {
      const res = replaceInBlockContent(
        block,
        query,
        this.blockSearchReplacement(),
        this.blockSearchCase(),
        this.blockSearchWholeWord(),
        true,
      );
      if (res.patch && res.count > 0) {
        totalReplaced += res.count;
        this.notesService.updateBlockContent(block.id, res.patch, noteId);
      }
    }
    this.executeBlockSearch(true);
    this.blockSearchStatus.set(
      totalReplaced
        ? this.i18n.t('block.search.many_replaced', { count: totalReplaced })
        : this.i18n.t('block.search.no_editable_matches'),
    );
  }

  toggleFavorite(): void {
    const id = this.activeNote()?._id;
    if (id) this.notesService.toggleFavorite(id).subscribe();
  }

  onStatusChange(status: string): void {
    const id = this.activeNote()?._id;
    if (id && (status === 'draft' || status === 'review' || status === 'final')) {
      this.notesService.setStatus(id, status).subscribe();
    }
  }

  addTag(): void {
    const tag = this.newTagText().trim().replace(/^#+/, '');
    const note = this.activeNote();
    if (!tag || !note) {
      this.showTagInput.set(false);
      this.newTagText.set('');
      return;
    }
    const existing = note.tags ?? [];
    if (!existing.includes(tag)) {
      this.notesService.updateMeta({ tags: [...existing, tag] }, note._id);
    }
    this.newTagText.set('');
    this.showTagInput.set(false);
  }

  removeTag(tag: string): void {
    const note = this.activeNote();
    if (!note) return;
    this.notesService.updateMeta(
      { tags: (note.tags ?? []).filter((t) => t !== tag) },
      note._id,
    );
  }

  // Estados reactivos de arrastrar y soltar (Drag and Drop)
  readonly draggedBlockIndex = signal<number | null>(null);
  readonly dropTargetIndex = signal<number | null>(null);
  readonly dropPosition = signal<'before' | 'after'>('after');

  onTitleBlur(event: FocusEvent): void {
    const el = event.target as HTMLElement;
    const text = el.innerText.trim();
    const noteId = this.activeNote()?._id;
    if (text && noteId) {
      this.notesService.updateMeta({ title: text }, noteId);
    }
  }

  onBlockClick(index: number): void {
    this.activeBlockIndex.set(index);
  }

  onBlockFocus(index: number): void {
    this.activeBlockIndex.set(index);
  }

  onAddBelow(index: number, event?: { shiftKey?: boolean }): void {
    this.activeBlockIndex.set(index);
    if (event?.shiftKey) {
      // Shift+clic: inserta directamente un bloque de texto debajo
      this.notesService.addBlock('text', index, this.activeNote()?._id);
    } else {
      // Clic normal: despliega el menú slash justo debajo de este bloque
      this.openSlashMenuAt(index);
    }
  }

  openSlashMenuAt(index: number): void {
    this.insertAfterIndex.set(index);
    this.isBottomSlash.set(false);
    this.activeBlockIndex.set(index);
    this.showSlashMenu.set(true);
  }

  openSlashMenuAtBottom(lastIndex: number): void {
    this.insertAfterIndex.set(lastIndex >= 0 ? lastIndex : null);
    this.isBottomSlash.set(true);
    this.showSlashMenu.set(true);
  }

  closeSlashMenu(): void {
    this.showSlashMenu.set(false);
    this.insertAfterIndex.set(null);
    this.isBottomSlash.set(false);
  }

  onSlashSelect(type: BlockType): void {
    const target = this.insertAfterIndex();
    this.notesService.addBlock(type, target !== null ? target : undefined, this.activeNote()?._id);
    this.closeSlashMenu();
  }

  // --- Funcionalidad de Arrastrar y Soltar Bloques (Drag & Drop) con Auto-Scroll ---
  @ViewChild('scrollContainer') scrollContainer?: ElementRef<HTMLElement>;

  private autoScrollRaf: number | null = null;
  private autoScrollSpeed = 0;

  @HostListener('window:dragover', ['$event'])
  onWindowDragOver(event: DragEvent): void {
    if (this.draggedBlockIndex() === null) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.handleAutoScroll(event.clientY);
  }

  @HostListener('window:dragend')
  onWindowDragEnd(): void {
    this.onDragEnd();
  }

  onDragStart(index: number): void {
    this.draggedBlockIndex.set(index);
    this.dropTargetIndex.set(null);
    window.getSelection()?.removeAllRanges();
    document.body.classList.add('is-block-dragging');
  }

  onDragEnd(): void {
    this.stopAutoScroll();
    this.draggedBlockIndex.set(null);
    this.dropTargetIndex.set(null);
    document.body.classList.remove('is-block-dragging');
  }

  onContainerDragOver(event: DragEvent): void {
    if (this.draggedBlockIndex() === null) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.handleAutoScroll(event.clientY);

    // Si el cursor se encuentra por encima del primer bloque o por debajo del último
    const container = this.scrollContainer?.nativeElement;
    if (!container) return;
    const blockRows = container.querySelectorAll('.block-row');
    if (blockRows.length > 0) {
      const firstRect = blockRows[0].getBoundingClientRect();
      const lastRect = blockRows[blockRows.length - 1].getBoundingClientRect();
      if (event.clientY < firstRect.top + 8) {
        this.dropTargetIndex.set(0);
        this.dropPosition.set('before');
      } else if (event.clientY > lastRect.bottom - 8) {
        this.dropTargetIndex.set(blockRows.length - 1);
        this.dropPosition.set('after');
      }
    }
  }

  onContainerDrop(event: DragEvent): void {
    event.preventDefault();
    this.stopAutoScroll();
    const fromIdx = this.draggedBlockIndex();
    const targetIdx = this.dropTargetIndex();
    if (fromIdx !== null && targetIdx !== null) {
      const finalTarget = this.calculateTargetIndex(fromIdx, targetIdx, this.dropPosition());
      if (fromIdx !== finalTarget) {
        this.notesService.moveBlockTo(fromIdx, finalTarget, this.activeNote()?._id);
        this.activeBlockIndex.set(finalTarget);
      }
    }
    this.onDragEnd();
  }

  private handleAutoScroll(clientY: number): void {
    const container = this.scrollContainer?.nativeElement;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const threshold = 140; // 140px de umbral superior e inferior para autoscroll suave

    if (clientY < rect.top + threshold) {
      const dist = Math.max(0, clientY - rect.top);
      const intensity = (threshold - dist) / threshold;
      this.autoScrollSpeed = -Math.round(4 + intensity * 24);
      this.startAutoScroll();
    } else if (clientY > rect.bottom - threshold) {
      const dist = Math.max(0, rect.bottom - clientY);
      const intensity = (threshold - dist) / threshold;
      this.autoScrollSpeed = Math.round(4 + intensity * 24);
      this.startAutoScroll();
    } else {
      this.stopAutoScroll();
    }
  }

  private startAutoScroll(): void {
    if (this.autoScrollRaf !== null) return;
    const scrollStep = () => {
      if (this.draggedBlockIndex() === null || this.autoScrollSpeed === 0) {
        this.stopAutoScroll();
        return;
      }
      const container = this.scrollContainer?.nativeElement;
      if (container) {
        container.scrollTop += this.autoScrollSpeed;
      }
      this.autoScrollRaf = requestAnimationFrame(scrollStep);
    };
    this.autoScrollRaf = requestAnimationFrame(scrollStep);
  }

  private stopAutoScroll(): void {
    if (this.autoScrollRaf !== null) {
      cancelAnimationFrame(this.autoScrollRaf);
      this.autoScrollRaf = null;
    }
    this.autoScrollSpeed = 0;
  }

  onRowDragOver(event: DragEvent, index: number): void {
    if (this.draggedBlockIndex() === null) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.handleAutoScroll(event.clientY);

    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const mid = rect.top + rect.height / 2;
    const position: 'before' | 'after' = event.clientY < mid ? 'before' : 'after';

    this.dropTargetIndex.set(index);
    this.dropPosition.set(position);
  }

  onRowDragLeave(event: DragEvent, index: number): void {
    const related = event.relatedTarget as HTMLElement;
    const current = event.currentTarget as HTMLElement;
    if (!related || !current.contains(related)) {
      if (this.dropTargetIndex() === index) {
        this.dropTargetIndex.set(null);
      }
    }
  }

  onRowDrop(event: DragEvent, index: number): void {
    event.preventDefault();
    event.stopPropagation();
    this.stopAutoScroll();
    const fromIdx = this.draggedBlockIndex();
    if (fromIdx === null) return;

    const pos = this.dropPosition();
    const targetIdx = this.calculateTargetIndex(fromIdx, index, pos);

    if (fromIdx !== targetIdx) {
      this.notesService.moveBlockTo(fromIdx, targetIdx, this.activeNote()?._id);
      this.activeBlockIndex.set(targetIdx);
    }

    this.onDragEnd();
  }

  calculateTargetIndex(fromIndex: number, targetIdx: number, position: 'before' | 'after'): number {
    if (fromIndex === targetIdx) return fromIndex;
    if (fromIndex < targetIdx) {
      return position === 'before' ? targetIdx - 1 : targetIdx;
    } else {
      return position === 'before' ? targetIdx : targetIdx + 1;
    }
  }

  @HostListener('window:keydown', ['$event'])
  handleGlobalKeydown(event: KeyboardEvent): void {
    const note = this.activeNote();
    const docType = note?.docType;
    if (!note || (docType && docType !== 'block')) return;

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    if (this.externalNoteSignal()) {
      if (!activeEl || !this.hostElement.nativeElement.contains(activeEl)) return;
    } else if (activeEl?.closest('app-split-document-pane')) {
      return;
    }

    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.openBlockSearch(false);
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'h' && !this.notesService.isReadingMode()) {
      event.preventDefault();
      this.openBlockSearch(true);
      return;
    }

    if (this.notesService.isReadingMode()) return;
    // Ctrl+Enter / Cmd+Enter: insertar bloque de texto debajo del bloque activo actual
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      const activeIdx = this.activeBlockIndex();
      if (activeIdx !== null && activeIdx !== undefined) {
        event.preventDefault();
        this.notesService.addBlock('text', activeIdx, note._id);
      }
    }
  }

  createNewNote(): void {
    this.actions.createDocument();
  }
}
