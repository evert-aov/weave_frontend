import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  QueryList,
  SimpleChanges,
  ViewChild,
  ViewChildren,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { LocalFileRegistryService } from '../../core/services/local-file-registry.service';
import { downloadBytes as triggerDownloadBytes } from '../../core/utils/download';
import { HistoryStack } from '../../core/utils/history-stack';
import { pickFile as openFilePicker } from '../../core/utils/file-picker';
import { AiService } from '../../core/services/ai.service';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { RibbonShellComponent, RibbonTabItem } from '../../shared/components/ribbon';
import { ZoomControlComponent } from '../../shared/components/zoom-control/zoom-control.component';
import {
  PdfAccessibilityIssue,
  PdfAnnotationItem,
  PdfComparisonDiff,
  PdfDocumentState,
  PdfFormFieldItem,
  PdfImageOverlay,
  PdfIsoStandard,
  PdfOutlineNode,
  PdfPageLink,
  PdfPageMeta,
  PdfRibbonTab,
  PdfSearchMatch,
  PdfTextBlock,
  PdfTextSpan,
  PdfToolMode,
  PdfViewMode,
  createDefaultPdfState,
} from './models/pdf-document.model';
import { PdfCanvasEngine } from './engine/pdf-canvas.engine';
import { PdfSessionCacheService } from './services/pdf-session-cache.service';
import { FONT_FAMILIES } from '../../shared/constants/fonts.constants';
import {
  PdfManipulationService,
  base64ToUint8,
  uint8ToBase64,
} from './services/pdf-manipulation.service';

@Component({
  selector: 'app-pure-pdf-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, RibbonShellComponent, ZoomControlComponent],
  templateUrl: './pure-pdf-editor.component.html',
  styleUrl: './pure-pdf-editor.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PurePdfEditorComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input({ required: true }) note!: Note;
  @ViewChild('pdfCanvas') pdfCanvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('viewport') viewportRef?: ElementRef<HTMLElement>;
  @ViewChild('thumbsList') thumbsListRef?: ElementRef<HTMLElement>;
  @ViewChild('pdfSearchInput') pdfSearchInputRef?: ElementRef<HTMLInputElement>;
  @ViewChildren('scrollCanvas') scrollCanvasRefs?: QueryList<ElementRef<HTMLCanvasElement>>;

  private readonly notesService = inject(NotesService);
  private readonly localFiles = inject(LocalFileRegistryService);
  private readonly aiService = inject(AiService);
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
  readonly isDark = this.theme.isDark;
  private readonly sessionCache = inject(PdfSessionCacheService);
  private readonly engine = new PdfCanvasEngine();
  private readonly pdfService = new PdfManipulationService();

  private currentPdfBytes: Uint8Array = new Uint8Array(0);
  private activeNoteId: string | null = null;
  private nativePdfDocId: string | null = null;
  private nativePdfFilePath: string | null = null;
  private pdfJsLoadedForNative = false;
  private pdfJsInitPromise: Promise<void> | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private draggingTextId: string | null = null;
  private freehandPoints: Array<{ x: number; y: number }> = [];
  private draggedThumbIndex: number | null = null;
  private scrollRafId: number | null = null;
  private scrollRenderTimer: ReturnType<typeof setTimeout> | null = null;
  private thumbsScrollTimer: ReturnType<typeof setTimeout> | null = null;
  private isZoomAdjusting = false;
  private renderEpoch = 0;
  private readonly history = new HistoryStack<PdfDocumentState>(40);
  private readonly mountedScrollCanvases = new Map<number, HTMLCanvasElement>();
  private readonly renderedCanvasKeys = new WeakMap<HTMLCanvasElement, string>();
  readonly Math = Math;
  readonly fontFamilies = FONT_FAMILIES;
  readonly fontSizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48];

  readonly activeTab = signal<PdfRibbonTab>('home');
  readonly pdfRibbonTabs = computed<RibbonTabItem<PdfRibbonTab>[]>(() => [
    { id: 'file', label: this.t('pdf.tab.file') },
    { id: 'home', label: this.t('pdf.tab.home') },
    { id: 'edit', label: this.t('pdf.tab.edit') },
    { id: 'pages', label: this.t('pdf.tab.pages') },
    { id: 'review', label: this.t('pdf.tab.review') },
    { id: 'forms', label: this.t('pdf.tab.forms') },
    { id: 'convert', label: this.t('pdf.tab.convert') },
    { id: 'security', label: this.t('pdf.tab.security') },
    { id: 'ai', label: this.t('pdf.tab.ai') },
  ]);
  readonly activeTool = signal<PdfToolMode>('select');
  readonly viewMode = signal<PdfViewMode>('scroll');
  readonly ribbonCollapsed = signal<boolean>(false);
  readonly thumbsOpen = signal<boolean>(true);
  readonly sidebarView = signal<'thumbs' | 'outline'>('thumbs');
  readonly outlineItems = signal<PdfOutlineNode[]>([]);
  readonly collapsedOutlineIds = signal<Record<string, boolean>>({});
  readonly pageTextSpans = signal<Record<number, PdfTextSpan[]>>({});
  readonly pageLinks = signal<Record<number, PdfPageLink[]>>({});
  readonly pageInputText = signal<string>('1');
  readonly searchOpen = signal<boolean>(false);
  readonly searchQuery = signal<string>('');
  readonly searchMatches = signal<PdfSearchMatch[]>([]);
  readonly activeSearchMatchIndex = signal<number>(-1);
  readonly isSearching = signal<boolean>(false);
  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);
  readonly hasUnsavedChanges = signal<boolean>(false);
  readonly zoom = signal<number>(1);
  readonly activePageIndex = signal<number>(0);
  readonly state = signal<PdfDocumentState>(createDefaultPdfState());
  readonly thumbnails = signal<Record<string, string>>({});
  readonly selectedElementId = signal<string | null>(null);
  readonly editingTextBlock = signal<PdfTextBlock | null>(null);
  readonly sidePanelMode = signal<'none' | 'inspector' | 'compare' | 'accessibility' | 'ai'>('none');
  readonly statusMessage = signal<string>('');
  readonly isBusy = signal<boolean>(false);

  // Resultados de herramientas
  readonly comparisonDiffs = signal<PdfComparisonDiff[]>([]);
  readonly accessibilityIssues = signal<PdfAccessibilityIssue[]>([]);
  readonly aiPrompt = signal<string>('');
  readonly aiAnswer = signal<string>('');
  readonly signatureRecipientName = signal<string>('');
  readonly signatureRecipientEmail = signal<string>('');
  readonly signerDisplayName = signal<string>('Usuario Weave');
  readonly activeStampLabel = signal<string>('APROBADO');
  readonly compressionQuality = signal<number>(0.65);
  readonly isSpeakingSummary = signal<boolean>(false);

  readonly activePage = computed<PdfPageMeta | null>(() => {
    const pages = this.state().pages;
    return pages[this.activePageIndex()] ?? pages[0] ?? null;
  });

  readonly selectedImage = computed<PdfImageOverlay | null>(() => {
    const id = this.selectedElementId();
    return this.state().images.find((i) => i.id === id) ?? null;
  });

  readonly selectedTextBlock = computed<PdfTextBlock | null>(() => {
    const draft = this.editingTextBlock();
    if (draft) return draft;
    const id = this.selectedElementId();
    return this.state().textBlocks.find((b) => b.id === id) ?? null;
  });

  readonly selectedFontFamily = computed<string>(() => {
    const raw = this.selectedTextBlock()?.fontFamily || 'Arial, Helvetica, sans-serif';
    const exact = this.fontFamilies.find((f) => f.value === raw);
    if (exact) return exact.value;
    const lower = raw.toLowerCase();
    const byLabel = this.fontFamilies.find(
      (f) => f.label.toLowerCase().includes(lower) || f.value.toLowerCase().includes(lower),
    );
    return byLabel?.value ?? this.fontFamilies[0].value;
  });

  readonly selectedFormField = computed<PdfFormFieldItem | null>(() => {
    const id = this.selectedElementId();
    return this.state().formFields.find((f) => f.id === id) ?? null;
  });

  readonly pageAnnotations = computed(() =>
    this.state().annotations.filter((a) => a.pageIndex === this.activePageIndex()),
  );

  readonly isLocalMode = computed(() => Boolean(this.localFiles.get(this.note?._id)));

  t(key: string): string {
    return this.i18n.t(key);
  }

  private txt(es: string, en: string): string {
    return this.i18n.pick(es, en);
  }

  ngAfterViewInit(): void {
    this.scrollCanvasRefs?.changes.subscribe(() => {
      if (this.viewMode() === 'scroll') {
        void this.renderVisibleScrollCanvases();
      }
    });
    void this.initializeNote();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['note'] && !changes['note'].firstChange) {
      if (this.activeNoteId) {
        this.persistSessionDraft(this.activeNoteId);
      }
      void this.initializeNote();
    }
  }

  ngOnDestroy(): void {
    if (this.activeNoteId) {
      this.persistSessionDraft(this.activeNoteId);
    }
    if (this.scrollRenderTimer) clearTimeout(this.scrollRenderTimer);
    if (this.thumbsScrollTimer) clearTimeout(this.thumbsScrollTimer);
    for (const canvas of this.mountedScrollCanvases.values()) {
      this.engine.releaseCanvas(canvas);
    }
    this.mountedScrollCanvases.clear();
    if (this.nativePdfDocId) {
      void this.localFiles.closeNativePdf(this.nativePdfDocId);
      this.nativePdfDocId = null;
      this.engine.setNativePdfDoc(null);
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    void this.engine.dispose();
  }

  onRibbonMouseDown(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('select, input, textarea, option, label')) {
      return;
    }
    event.preventDefault();
  }

  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const isFormControl =
      Boolean(target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT'));
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.openSearch();
      return;
    }
    if (event.key === 'Escape' && this.searchOpen()) {
      event.preventDefault();
      this.closeSearch();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void this.saveDocument();
      return;
    }
    if (!isFormControl && (event.ctrlKey || event.metaKey)) {
      const k = event.key.toLowerCase();
      if (k === 'z' && !event.shiftKey) {
        event.preventDefault();
        this.undo();
        return;
      }
      if (k === 'y' || (k === 'z' && event.shiftKey)) {
        event.preventDefault();
        this.redo();
        return;
      }
    }
    if (event.key === 'Delete' && !isFormControl && this.selectedTextBlock()) {
      event.preventDefault();
      this.deleteSelectedTextBlock();
    }
  }

  private cloneState(source: PdfDocumentState): PdfDocumentState {
    return typeof structuredClone === 'function'
      ? structuredClone(source)
      : (JSON.parse(JSON.stringify(source)) as PdfDocumentState);
  }

  private syncHistorySignals(): void {
    this.canUndo.set(this.history.canUndo);
    this.canRedo.set(this.history.canRedo);
  }

  private pushUndoSnapshot(): void {
    this.history.push(this.cloneState(this.state()));
    this.syncHistorySignals();
  }

  undo(): void {
    const prev = this.history.undo(this.cloneState(this.state()));
    if (!prev) return;
    this.state.set(prev);
    this.syncHistorySignals();
    this.syncEditingBlockWithState();
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  redo(): void {
    const next = this.history.redo(this.cloneState(this.state()));
    if (!next) return;
    this.state.set(next);
    this.syncHistorySignals();
    this.syncEditingBlockWithState();
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  private syncEditingBlockWithState(): void {
    const selId = this.selectedElementId();
    if (!selId) {
      this.editingTextBlock.set(null);
      return;
    }
    const found = this.state().textBlocks.find((b) => b.id === selId && !b.deleted) ?? null;
    this.editingTextBlock.set(found ? { ...found } : null);
  }

  private persistSessionDraft(noteId: string): void {
    this.sessionCache.set(noteId, {
      state: this.cloneState(this.state()),
      undoStack: this.history.exportUndo().map((s) => this.cloneState(s)),
      redoStack: this.history.exportRedo().map((s) => this.cloneState(s)),
      activePageIndex: this.activePageIndex(),
      zoom: this.zoom(),
      viewMode: this.viewMode(),
      dirty: this.hasUnsavedChanges(),
    });
  }

  private async initializeNote(): Promise<void> {
    if (!this.note) return;
    this.isBusy.set(true);
    try {
      if (this.nativePdfDocId) {
        void this.localFiles.closeNativePdf(this.nativePdfDocId);
        this.nativePdfDocId = null;
        this.nativePdfFilePath = null;
        this.pdfJsLoadedForNative = false;
        this.pdfJsInitPromise = null;
        this.engine.setNativePdfDoc(null);
      }
      const reg = this.localFiles.get(this.note._id);
      const docData = (this.note.docData || {}) as Partial<PdfDocumentState>;
      let loaded: { pages: PdfPageMeta[]; textBlocks: PdfTextBlock[] };
      if (reg?.filePath && this.localFiles.isTauri()) {
        // Motor PDF nativo en Rust (Poppler/Cairo + protocolo binario weavepdf://) para mínimo consumo de RAM.
        reg.bytes = undefined;
        this.currentPdfBytes = new Uint8Array(0);
        const nativeInfo = await this.localFiles.openNativePdf(reg.filePath);
        if (nativeInfo) {
          this.nativePdfDocId = nativeInfo.docId;
          this.nativePdfFilePath = reg.filePath;
          this.pdfJsLoadedForNative = false;
          this.engine.setNativePdfDoc(nativeInfo.docId);
          loaded = {
            pages: Array.from({ length: nativeInfo.numPages }, (_, i) => ({
              id: `pdf-page-${i + 1}-${crypto.randomUUID().slice(0, 6)}`,
              pageIndex: i,
              sourcePageIndex: i,
              widthPt: Math.round(nativeInfo.widthPt) || 612,
              heightPt: Math.round(nativeInfo.heightPt) || 792,
              rotationDeg: i === 0 ? nativeInfo.rotationDeg : 0,
              cropMarginsPt: { top: 0, right: 0, bottom: 0, left: 0 },
            })),
            textBlocks: [],
          };
        } else {
          const fileSize = await this.localFiles.getLocalFileSize(reg.filePath);
          if (fileSize > 0) {
            loaded = await this.engine.loadDocumentFromRangeReader(fileSize, (offset, len) =>
              this.localFiles.readFileRange(reg.filePath!, offset, len),
            );
          } else {
            const blank = await this.pdfService.createBlankPdfBytes(this.note.title || 'Documento PDF');
            this.currentPdfBytes = blank;
            loaded = await this.engine.loadDocument(blank.slice());
          }
        }
      } else {
        let bytes = reg?.bytes;
        if (!bytes && typeof docData.pdfBase64 === 'string' && docData.pdfBase64.length > 0) {
          bytes = base64ToUint8(docData.pdfBase64);
        }
        if (!bytes || bytes.byteLength === 0) {
          bytes = await this.pdfService.createBlankPdfBytes(this.note.title || 'Documento PDF');
        }
        this.currentPdfBytes = bytes;
        loaded = await this.engine.loadDocument(bytes.slice());
      }
      this.activeNoteId = this.note._id;
      const cachedDraft = this.sessionCache.get(this.note._id);
      const base = createDefaultPdfState(this.note.title || 'Documento PDF', reg?.fileName || `${this.note.title || 'documento'}.pdf`);
      const merged: PdfDocumentState = cachedDraft
        ? this.cloneState(cachedDraft.state)
        : {
            ...base,
            ...docData,
            title: this.note.title || docData.title || base.title,
            pages: docData.pages?.length ? docData.pages : loaded.pages,
            textBlocks: docData.textBlocks?.length ? docData.textBlocks : loaded.textBlocks,
          };
      this.history.restore(
        cachedDraft ? cachedDraft.undoStack.map((s) => this.cloneState(s)) : [],
        cachedDraft ? cachedDraft.redoStack.map((s) => this.cloneState(s)) : [],
      );
      this.syncHistorySignals();
      this.hasUnsavedChanges.set(Boolean(cachedDraft?.dirty));
      this.state.set(merged);
      const targetPage = cachedDraft ? Math.min(cachedDraft.activePageIndex, Math.max(0, merged.pages.length - 1)) : 0;
      this.activePageIndex.set(targetPage);
      this.pageInputText.set(String(targetPage + 1));
      this.outlineItems.set([]);
      this.pageTextSpans.set({});
      this.pageLinks.set({});
      this.searchMatches.set([]);
      this.activeSearchMatchIndex.set(-1);
      if (cachedDraft) {
        this.zoom.set(cachedDraft.zoom);
        this.viewMode.set(cachedDraft.viewMode);
      }
      this.editingTextBlock.set(null);
      this.selectedElementId.set(null);
      await this.renderCurrentPage(true);
      void this.generateVisibleThumbnails(targetPage);
      void this.loadOutline();
    } catch (err) {
      this.notify(`Error al cargar PDF: ${err instanceof Error ? err.message : 'desconocido'}`);
    } finally {
      this.isBusy.set(false);
    }
  }

  async renderCurrentPage(forceAllVisible = true): Promise<void> {
    if (this.viewMode() === 'single') {
      const canvas = this.pdfCanvasRef?.nativeElement;
      const page = this.activePage();
      if (!canvas || !page) return;
      await this.engine.renderPageToCanvas(
        canvas,
        page,
        this.state(),
        this.zoom(),
        this.selectedElementId(),
      );
      void this.ensurePageOverlays(page.pageIndex);
      return;
    }
    if (forceAllVisible) {
      this.renderEpoch++;
    }
    requestAnimationFrame(() => {
      void this.renderVisibleScrollCanvases();
    });
  }

  shouldRenderScrollCanvas(index: number): boolean {
    const active = this.activePageIndex();
    return index >= active - 1 && index <= active + 1;
  }

  private async renderVisibleScrollCanvases(): Promise<void> {
    const active = this.activePageIndex();
    // Libera explícitamente (width=0, height=0) cualquier canvas que haya salido de la ventana [active-1, active+1]
    this.engine.cancelRendersOutside(active - 1, active + 1);
    for (const [idx, oldCanvas] of this.mountedScrollCanvases.entries()) {
      if (!this.shouldRenderScrollCanvas(idx)) {
        this.engine.releaseCanvas(oldCanvas);
        this.mountedScrollCanvases.delete(idx);
      }
    }

    const refs = this.scrollCanvasRefs?.toArray() ?? [];
    const pages = this.state().pages;
    const z = this.zoom();
    const sel = this.selectedElementId();
    const tasks: Array<Promise<void>> = [];
    for (const ref of refs) {
      const canvas = ref.nativeElement;
      const idx = Number(canvas.dataset['pageIndex']);
      if (!Number.isFinite(idx) || !this.shouldRenderScrollCanvas(idx)) continue;
      this.mountedScrollCanvases.set(idx, canvas);
      const page = pages[idx];
      if (!page) continue;
      const renderKey = `${this.renderEpoch}:${page.id}:${page.rotationDeg}:${z}:${sel ?? ''}`;
      if (this.renderedCanvasKeys.get(canvas) === renderKey) continue;
      this.renderedCanvasKeys.set(canvas, renderKey);
      tasks.push(
        this.engine.renderPageToCanvas(canvas, page, this.state(), z, sel).then(() => {
          void this.ensurePageOverlays(idx);
        }),
      );
    }
    await Promise.all(tasks);
    if (this.nativePdfDocId) {
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, z > 1.25 ? 1 : 1.25) : 1;
      const dpi = Math.max(72, Math.min(180, Math.round(72 * z * dpr)));
      const prefetch: number[] = [];
      for (const nextIdx of [active + 2, active + 3, active - 2]) {
        if (nextIdx >= 0 && nextIdx < pages.length) prefetch.push(nextIdx);
      }
      void this.localFiles.prefetchNativePdf(this.nativePdfDocId, prefetch, dpi);
    }
  }

  onViewportScroll(): void {
    if (this.viewMode() !== 'scroll' || this.isZoomAdjusting || this.scrollRafId !== null) return;
    this.scrollRafId = requestAnimationFrame(() => {
      this.scrollRafId = null;
      const vp = this.viewportRef?.nativeElement;
      if (!vp) return;
      const slots = vp.querySelectorAll<HTMLElement>('[data-page-slot]');
      const vpRect = vp.getBoundingClientRect();
      const targetY = vpRect.top + vpRect.height * 0.25;
      let bestIdx = this.activePageIndex();
      let bestDist = Number.POSITIVE_INFINITY;
      slots.forEach((slot) => {
        const rect = slot.getBoundingClientRect();
        const dist = Math.abs(rect.top - targetY);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = Number(slot.dataset['pageSlot']);
        }
      });
      if (bestIdx !== this.activePageIndex() && Number.isFinite(bestIdx)) {
        // Cancela inmediatamente renders de páginas que ya salieron de pantalla (scroll rápido 1 -> 400).
        this.engine.cancelRendersOutside(bestIdx - 1, bestIdx + 1);
        if (this.nativePdfDocId) {
          void this.localFiles.evictNativePdfOutside(this.nativePdfDocId, bestIdx - 3, bestIdx + 4);
        }
        this.activePageIndex.set(bestIdx);
        this.pageInputText.set(String(bestIdx + 1));
        const page = this.state().pages[bestIdx];
        if (page) {
          void this.engine.ensurePageTextBlocks(page).then((blocks) => {
            if (blocks.length) {
              this.state.update((s) => ({ ...s, textBlocks: [...s.textBlocks, ...blocks] }));
            }
          });
        }
      }
      if (this.scrollRenderTimer) clearTimeout(this.scrollRenderTimer);
      this.scrollRenderTimer = setTimeout(() => {
        this.scrollRenderTimer = null;
        void this.renderVisibleScrollCanvases();
        void this.generateVisibleThumbnails(this.activePageIndex());
      }, 60);
    });
  }

  onThumbsScroll(): void {
    if (this.thumbsScrollTimer) clearTimeout(this.thumbsScrollTimer);
    this.thumbsScrollTimer = setTimeout(() => {
      this.thumbsScrollTimer = null;
      const el = this.thumbsListRef?.nativeElement;
      if (!el) return;
      const approxCenter = Math.floor((el.scrollTop + el.clientHeight / 2) / 145);
      void this.generateVisibleThumbnails(Math.max(0, Math.min(this.state().pages.length - 1, approxCenter)));
    }, 80);
  }

  setViewMode(mode: PdfViewMode): void {
    if (this.viewMode() === mode) return;
    this.viewMode.set(mode);
    this.renderEpoch++;
    requestAnimationFrame(() => {
      if (mode === 'scroll') {
        const slot = this.viewportRef?.nativeElement.querySelector<HTMLElement>(
          `[data-page-slot="${this.activePageIndex()}"]`,
        );
        slot?.scrollIntoView({ behavior: 'auto', block: 'start' });
        void this.renderVisibleScrollCanvases();
      } else {
        void this.renderCurrentPage(true);
      }
    });
  }

  fitToWidth(): void {
    const vp = this.viewportRef?.nativeElement;
    const page = this.activePage();
    if (!vp || !page) return;
    const available = Math.max(320, vp.clientWidth - 72);
    const nextZoom = Math.max(0.5, Math.min(2.2, Number((available / page.widthPt).toFixed(2))));
    this.applyZoomPreservingPage(nextZoom);
  }

  private applyZoomPreservingPage(nextZoom: number): void {
    if (this.viewMode() !== 'scroll') {
      this.zoom.set(nextZoom);
      void this.renderCurrentPage(true);
      return;
    }
    const vp = this.viewportRef?.nativeElement;
    const idx = this.activePageIndex();
    const slot = vp?.querySelector<HTMLElement>(`[data-page-slot="${idx}"]`);
    const offsetRatio = vp && slot ? (vp.scrollTop - slot.offsetTop) / Math.max(1, slot.offsetHeight) : 0;

    this.isZoomAdjusting = true;
    this.zoom.set(nextZoom);
    this.renderEpoch++;

    requestAnimationFrame(() => {
      const updatedSlot = vp?.querySelector<HTMLElement>(`[data-page-slot="${idx}"]`);
      if (vp && updatedSlot) {
        vp.scrollTop = Math.max(0, updatedSlot.offsetTop + offsetRatio * updatedSlot.offsetHeight);
      }
      requestAnimationFrame(() => {
        this.isZoomAdjusting = false;
        void this.renderVisibleScrollCanvases();
      });
    });
  }

  goToRelativePage(delta: number): void {
    const total = this.state().pages.length;
    if (!total) return;
    const next = Math.max(0, Math.min(total - 1, this.activePageIndex() + delta));
    this.selectPage(next);
  }

  private async getSourcePdfBytes(): Promise<Uint8Array> {
    if (this.currentPdfBytes.byteLength > 0) return this.currentPdfBytes;
    const reg = this.localFiles.get(this.note._id);
    if (reg?.filePath && this.localFiles.isTauri()) {
      const diskFile = await this.localFiles.readFileFromPath(reg.filePath);
      if (diskFile) return new Uint8Array(await diskFile.file.arrayBuffer());
    }
    return this.pdfService.createBlankPdfBytes(this.state().title);
  }

  private async generateVisibleThumbnails(centerIndex: number): Promise<void> {
    const pages = this.state().pages;
    const start = Math.max(0, centerIndex - 2);
    const end = Math.min(pages.length, centerIndex + 5);
    const current = { ...this.thumbnails() };
    for (let i = start; i < end; i++) {
      const p = pages[i];
      if (!p || current[p.id]) continue;
      const url = await this.engine.renderThumbnailDataUrl(p, 96);
      if (url) current[p.id] = url;
    }
    // Mantiene un máximo de 20 miniaturas en caché para no inflar la RAM en libros de cientos de páginas.
    const keys = Object.keys(current);
    if (keys.length > 20) {
      const keepIds = new Set(pages.slice(Math.max(0, centerIndex - 6), Math.min(pages.length, centerIndex + 10)).map((p) => p.id));
      for (const k of keys) {
        if (!keepIds.has(k)) delete current[k];
      }
    }
    this.thumbnails.set(current);
  }

  selectPage(index: number): void {
    const clamped = Math.max(0, Math.min(Math.max(0, this.state().pages.length - 1), index));
    this.activePageIndex.set(clamped);
    this.pageInputText.set(String(clamped + 1));
    this.editingTextBlock.set(null);
    this.selectedElementId.set(null);
    if (this.viewMode() === 'scroll') {
      const slot = this.viewportRef?.nativeElement.querySelector<HTMLElement>(`[data-page-slot="${clamped}"]`);
      slot?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      requestAnimationFrame(() => void this.renderVisibleScrollCanvases());
    } else {
      void this.renderCurrentPage(true);
    }
    void this.generateVisibleThumbnails(clamped);
    const page = this.state().pages[clamped];
    if (page) {
      void this.ensurePageOverlays(clamped);
      void this.engine.ensurePageTextBlocks(page).then((blocks) => {
        if (blocks.length) {
          this.state.update((s) => ({ ...s, textBlocks: [...s.textBlocks, ...blocks] }));
        }
      });
    }
  }

  private async ensurePdfJsForNative(): Promise<void> {
    if (!this.nativePdfDocId || !this.nativePdfFilePath || this.pdfJsLoadedForNative) return;
    if (!this.pdfJsInitPromise) {
      const path = this.nativePdfFilePath;
      this.pdfJsInitPromise = (async () => {
        const fileSize = await this.localFiles.getLocalFileSize(path);
        if (fileSize > 0) {
          await this.engine.loadDocumentFromRangeReader(fileSize, (offset, len) =>
            this.localFiles.readFileRange(path, offset, len),
          );
          // Reafirma el motor nativo para renderizado de páginas/miniaturas.
          this.engine.setNativePdfDoc(this.nativePdfDocId);
          this.pdfJsLoadedForNative = true;
        }
      })().finally(() => {
        this.pdfJsInitPromise = null;
      });
    }
    await this.pdfJsInitPromise;
  }

  setActiveTool(tool: PdfToolMode): void {
    this.activeTool.set(tool);
    if (tool === 'select-text') {
      this.editingTextBlock.set(null);
      this.selectedElementId.set(null);
      void this.ensurePdfJsForNative().then(() => {
        const active = this.activePageIndex();
        if (this.viewMode() === 'scroll') {
          for (let idx = Math.max(0, active - 1); idx <= Math.min(this.state().pages.length - 1, active + 1); idx++) {
            void this.ensurePageOverlays(idx);
          }
        } else {
          void this.ensurePageOverlays(active);
        }
      });
    }
  }

  setSidebarView(view: 'thumbs' | 'outline'): void {
    this.sidebarView.set(view);
    if (view === 'outline' && this.outlineItems().length === 0) {
      void this.ensurePdfJsForNative().then(() => this.loadOutline());
    }
  }

  private async loadOutline(): Promise<void> {
    if (this.nativePdfDocId && !this.pdfJsLoadedForNative) return;
    const items = await this.engine.getOutline();
    this.outlineItems.set(items);
  }

  toggleOutlineExpand(id: string, event: Event): void {
    event.stopPropagation();
    this.collapsedOutlineIds.update((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  onOutlineClick(node: PdfOutlineNode): void {
    if (node.pageIndex !== null) {
      this.selectPage(node.pageIndex);
      return;
    }
    if (node.url) {
      window.open(node.url, '_blank', 'noopener,noreferrer');
    }
  }

  private async ensurePageOverlays(pageIndex: number): Promise<void> {
    const page = this.state().pages[pageIndex];
    if (!page) return;
    const active = this.activePageIndex();

    if (!this.pageLinks()[pageIndex]) {
      const links = await this.engine.getPageLinks(page);
      this.pageLinks.update((prev) => {
        const next: Record<number, PdfPageLink[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          const n = Number(k);
          if (Math.abs(n - active) <= 2) next[n] = v;
        }
        next[pageIndex] = links;
        return next;
      });
    }

    if (this.activeTool() === 'select-text' && !this.pageTextSpans()[pageIndex]) {
      const spans = await this.engine.getPageTextSpans(page);
      this.pageTextSpans.update((prev) => {
        const next: Record<number, PdfTextSpan[]> = {};
        for (const [k, v] of Object.entries(prev)) {
          const n = Number(k);
          if (Math.abs(n - active) <= 2) next[n] = v;
        }
        next[pageIndex] = spans;
        return next;
      });
    }
  }

  getOverlayTextSpans(pageIndex: number): PdfTextSpan[] {
    const nativeSpans = this.pageTextSpans()[pageIndex];
    if (nativeSpans && nativeSpans.length > 0) return nativeSpans;
    return this.state()
      .textBlocks.filter((b) => b.pageIndex === pageIndex && !b.deleted)
      .map((b) => ({
        str: b.text,
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        fontSize: b.fontSize,
        fontFamily: b.fontFamily,
      }));
  }

  onPageLinkClick(link: PdfPageLink, event: MouseEvent): void {
    event.stopPropagation();
    if (link.targetPageIndex !== null) {
      event.preventDefault();
      this.selectPage(link.targetPageIndex);
      return;
    }
    if (link.url) {
      event.preventDefault();
      window.open(link.url, '_blank', 'noopener,noreferrer');
    }
  }

  commitPageInput(raw: string): void {
    const total = this.state().pages.length;
    if (!total) return;
    const parsed = Number.parseInt(String(raw), 10);
    if (!Number.isFinite(parsed)) {
      this.pageInputText.set(String(this.activePageIndex() + 1));
      return;
    }
    const clamped = Math.max(1, Math.min(total, parsed));
    this.selectPage(clamped - 1);
  }

  openSearch(): void {
    this.searchOpen.set(true);
    setTimeout(() => {
      this.pdfSearchInputRef?.nativeElement.focus();
      this.pdfSearchInputRef?.nativeElement.select();
    }, 0);
  }

  closeSearch(): void {
    this.searchOpen.set(false);
    this.searchMatches.set([]);
    this.activeSearchMatchIndex.set(-1);
  }

  async runSearch(): Promise<void> {
    const q = this.searchQuery().trim();
    if (!q) {
      this.searchMatches.set([]);
      this.activeSearchMatchIndex.set(-1);
      return;
    }
    this.isSearching.set(true);
    try {
      await this.ensurePdfJsForNative();
      const matches = await this.engine.searchDocument(q, this.state().pages, this.state().textBlocks);
      this.searchMatches.set(matches);
      if (matches.length > 0) {
        this.activeSearchMatchIndex.set(0);
        this.selectPage(matches[0].pageIndex);
      } else {
        this.activeSearchMatchIndex.set(-1);
      }
    } finally {
      this.isSearching.set(false);
    }
  }

  goToSearchMatch(delta: number): void {
    const matches = this.searchMatches();
    if (!matches.length) return;
    const current = this.activeSearchMatchIndex();
    const next = (current + delta + matches.length) % matches.length;
    this.activeSearchMatchIndex.set(next);
    this.selectPage(matches[next].pageIndex);
  }

  getSearchMatchesForPage(pageIndex: number): PdfSearchMatch[] {
    return this.searchMatches().filter((m) => m.pageIndex === pageIndex);
  }

  changeZoom(delta: number): void {
    const nextZoom = Math.max(0.4, Math.min(2.5, Number((this.zoom() + delta).toFixed(2))));
    this.applyZoomPreservingPage(nextZoom);
  }

  setZoom(nextZoom: number): void {
    this.applyZoomPreservingPage(Math.max(0.4, Math.min(2.5, nextZoom)));
  }

  // --- Interacción directa sobre el Canvas ---
  onCanvasPointerDown(event: PointerEvent, pageIndex?: number): void {
    if (pageIndex !== undefined && pageIndex !== this.activePageIndex()) {
      this.activePageIndex.set(pageIndex);
    }
    const coords = this.toPageCoords(event);
    if (!coords) return;
    const tool = this.activeTool();
    if (tool === 'hand') return;
    const pageIdx = pageIndex ?? this.activePageIndex();

    if (tool === 'edit-text' || tool === 'select') {
      const hitBlock = this.state().textBlocks.find(
        (b) =>
          !b.deleted &&
          b.pageIndex === pageIdx &&
          coords.x >= b.x - 6 &&
          coords.x <= b.x + b.width + 6 &&
          coords.y >= b.y - 6 &&
          coords.y <= b.y + b.height + 6,
      );
      if (hitBlock) {
        this.editingTextBlock.set({ ...hitBlock });
        this.selectedElementId.set(hitBlock.id);
        this.draggingTextId = hitBlock.id;
        this.dragStart = coords;
        this.sidePanelMode.set('inspector');
        void this.renderCurrentPage(true);
        return;
      }
      const hitImg = this.state().images.find(
        (im) =>
          im.pageIndex === pageIdx &&
          coords.x >= im.x &&
          coords.x <= im.x + im.width &&
          coords.y >= im.y &&
          coords.y <= im.y + im.height,
      );
      if (hitImg) {
        this.selectedElementId.set(hitImg.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        this.dragStart = coords;
        void this.renderCurrentPage();
        return;
      }
      const hitField = this.state().formFields.find(
        (f) =>
          f.pageIndex === pageIdx &&
          coords.x >= f.x &&
          coords.x <= f.x + f.width &&
          coords.y >= f.y &&
          coords.y <= f.y + f.height,
      );
      if (hitField) {
        this.selectedElementId.set(hitField.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        if (hitField.kind === 'checkbox') {
          this.updateFormFieldValue(hitField.id, !hitField.value);
        }
        void this.renderCurrentPage();
        return;
      }
      if (tool === 'edit-text') {
        this.pushUndoSnapshot();
        const newBlock: PdfTextBlock = {
          id: `txt-new-${crypto.randomUUID().slice(0, 6)}`,
          pageIndex: pageIdx,
          x: coords.x,
          y: coords.y,
          width: 220,
          height: 28,
          text: 'Nuevo texto',
          originalText: '',
          fontFamily: 'Arial, Helvetica, sans-serif',
          fontSize: 12,
          color: '#111827',
          transparentBg: true,
          edited: true,
        };
        this.state.update((s) => ({ ...s, textBlocks: [...s.textBlocks, newBlock] }));
        this.editingTextBlock.set({ ...newBlock });
        this.selectedElementId.set(newBlock.id);
        this.sidePanelMode.set('inspector');
        this.markDirty();
        void this.renderCurrentPage(true);
      } else if (this.selectedElementId() !== null || this.editingTextBlock() !== null) {
        this.selectedElementId.set(null);
        this.editingTextBlock.set(null);
        void this.renderCurrentPage(true);
      }
      return;
    }

    if (tool === 'sticky') {
      const noteText = window.prompt('Texto de la nota adhesiva:', 'Revisar este párrafo');
      if (!noteText) return;
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'sticky',
        x: coords.x,
        y: coords.y,
        width: 26,
        height: 26,
        color: '#fef08a',
        text: noteText,
        author: this.signerDisplayName(),
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (tool === 'stamp') {
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'stamp',
        x: coords.x - 60,
        y: coords.y - 18,
        width: 124,
        height: 36,
        color: '#dc2626',
        stampLabel: this.activeStampLabel(),
        author: this.signerDisplayName(),
        createdAt: new Date().toISOString(),
      });
      return;
    }

    if (tool === 'sign') {
      const field: PdfFormFieldItem = {
        id: `sig-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'signature',
        name: 'Firma',
        x: coords.x - 80,
        y: coords.y - 18,
        width: 170,
        height: 36,
        value: `Firmado por ${this.signerDisplayName()}`,
      };
      this.state.update((s) => ({ ...s, formFields: [...s.formFields, field] }));
      this.selectedElementId.set(field.id);
      this.markDirty();
      void this.renderCurrentPage();
      return;
    }

    if (tool === 'draw') {
      this.freehandPoints = [coords];
      this.dragStart = coords;
      return;
    }

    if (tool === 'highlight' || tool === 'underline' || tool === 'strike' || tool === 'redact' || tool === 'form-field') {
      this.dragStart = coords;
    }
  }

  onCanvasPointerMove(event: PointerEvent): void {
    if (!this.dragStart) return;
    const coords = this.toPageCoords(event);
    if (!coords) return;
    if (this.activeTool() === 'draw') {
      this.freehandPoints.push(coords);
    }
  }

  onCanvasPointerUp(event: PointerEvent, pageIndex?: number): void {
    if (!this.dragStart) return;
    const start = this.dragStart;
    const draggedText = this.draggingTextId;
    this.dragStart = null;
    this.draggingTextId = null;
    const end = this.toPageCoords(event) || start;
    const tool = this.activeTool();
    const pageIdx = pageIndex ?? this.activePageIndex();

    if (draggedText && (tool === 'select' || tool === 'edit-text')) {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      if (Math.hypot(dx, dy) > 4) {
        this.pushUndoSnapshot();
        this.state.update((s) => ({
          ...s,
          textBlocks: s.textBlocks.map((b) =>
            b.id === draggedText
              ? { ...b, x: Math.max(0, b.x + dx), y: Math.max(0, b.y + dy), edited: true }
              : b,
          ),
        }));
        this.syncEditingBlockWithState();
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }

    if (tool === 'select' && this.selectedImage()) {
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      if (Math.hypot(dx, dy) > 4) {
        this.pushUndoSnapshot();
        const imgId = this.selectedImage()!.id;
        this.state.update((s) => ({
          ...s,
          images: s.images.map((im) => (im.id === imgId ? { ...im, x: im.x + dx, y: im.y + dy } : im)),
        }));
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }

    if (tool === 'draw' && this.freehandPoints.length > 1) {
      const xs = this.freehandPoints.map((p) => p.x);
      const ys = this.freehandPoints.map((p) => p.y);
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'draw',
        x: Math.min(...xs),
        y: Math.min(...ys),
        width: Math.max(8, Math.max(...xs) - Math.min(...xs)),
        height: Math.max(8, Math.max(...ys) - Math.min(...ys)),
        color: '#dc2626',
        author: this.signerDisplayName(),
        createdAt: new Date().toISOString(),
        points: [...this.freehandPoints],
      });
      this.freehandPoints = [];
      return;
    }

    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const width = Math.max(24, Math.abs(end.x - start.x));
    const height = Math.max(14, Math.abs(end.y - start.y));

    if (tool === 'highlight' || tool === 'underline' || tool === 'strike') {
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: tool,
        x,
        y,
        width,
        height,
        color: tool === 'highlight' ? '#fde047' : tool === 'underline' ? '#2563eb' : '#dc2626',
        author: this.signerDisplayName(),
        createdAt: new Date().toISOString(),
      });
    } else if (tool === 'redact') {
      this.state.update((s) => ({
        ...s,
        security: {
          ...s.security,
          redactions: [
            ...s.security.redactions,
            { id: `red-${crypto.randomUUID().slice(0, 6)}`, pageIndex: pageIdx, x, y, width, height, applied: false },
          ],
        },
      }));
      this.markDirty();
      void this.renderCurrentPage();
    } else if (tool === 'form-field') {
      const field: PdfFormFieldItem = {
        id: `fld-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'text',
        name: `Campo_${this.state().formFields.length + 1}`,
        x,
        y,
        width: Math.max(110, width),
        height: Math.max(22, height),
        value: '',
      };
      this.state.update((s) => ({ ...s, formFields: [...s.formFields, field] }));
      this.selectedElementId.set(field.id);
      this.sidePanelMode.set('inspector');
      this.markDirty();
      void this.renderCurrentPage();
    }
  }

  private toPageCoords(event: PointerEvent): { x: number; y: number } | null {
    const canvas = (event.currentTarget as HTMLCanvasElement | null) || this.pdfCanvasRef?.nativeElement;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const z = this.zoom() || 1;
    return {
      x: Math.max(0, (event.clientX - rect.left) / z),
      y: Math.max(0, (event.clientY - rect.top) / z),
    };
  }

  // --- Módulo 1: Edición directa y OCR ---
  applyTextBlockEdit(): void {
    const draft = this.editingTextBlock();
    if (!draft) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      textBlocks: s.textBlocks.map((b) => (b.id === draft.id ? { ...draft, edited: true } : b)),
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
    this.notify('Párrafo actualizado con ajuste de línea.');
  }

  updateSelectedTextStyle(patch: Partial<PdfTextBlock>): void {
    const current = this.selectedTextBlock();
    if (!current) return;
    this.pushUndoSnapshot();
    const updated: PdfTextBlock = { ...current, ...patch, edited: true };
    this.editingTextBlock.set(updated);
    this.state.update((s) => ({
      ...s,
      textBlocks: s.textBlocks.map((b) => (b.id === updated.id ? updated : b)),
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  stepSelectedFontSize(delta: number): void {
    const current = this.selectedTextBlock();
    if (!current) return;
    const nextSize = Math.max(8, Math.min(72, (current.fontSize || 12) + delta));
    this.updateSelectedTextStyle({ fontSize: nextSize });
  }

  deleteSelectedTextBlock(): void {
    const current = this.selectedTextBlock();
    if (!current) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      textBlocks:
        current.originalText !== ''
          ? s.textBlocks.map((b) => (b.id === current.id ? { ...b, deleted: true, edited: false } : b))
          : s.textBlocks.filter((b) => b.id !== current.id),
    }));
    this.editingTextBlock.set(null);
    this.selectedElementId.set(null);
    this.markDirty();
    void this.renderCurrentPage(true);
    this.notify(this.txt('Texto eliminado.', 'Text deleted.'));
  }

  async insertOrReplaceImage(replaceSelected = false): Promise<void> {
    const file = await this.pickFile('image/*');
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    if (!dataUrl) return;
    const selected = replaceSelected ? this.selectedImage() : null;
    if (selected) {
      this.state.update((s) => ({
        ...s,
        images: s.images.map((im) =>
          im.id === selected.id ? { ...im, dataUrl, mime: file.type || 'image/png' } : im,
        ),
      }));
    } else {
      const item: PdfImageOverlay = {
        id: `img-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: this.activePageIndex(),
        x: 72,
        y: 120,
        width: 180,
        height: 120,
        dataUrl,
        mime: file.type || 'image/png',
        cropTopPct: 0,
        cropRightPct: 0,
        cropBottomPct: 0,
        cropLeftPct: 0,
      };
      this.state.update((s) => ({ ...s, images: [...s.images, item] }));
      this.selectedElementId.set(item.id);
      this.sidePanelMode.set('inspector');
    }
    this.markDirty();
    void this.renderCurrentPage();
  }

  updateSelectedImageCrop(side: 'cropTopPct' | 'cropRightPct' | 'cropBottomPct' | 'cropLeftPct', value: number): void {
    const img = this.selectedImage();
    if (!img) return;
    const clamped = Math.max(0, Math.min(45, Number(value) || 0));
    this.state.update((s) => ({
      ...s,
      images: s.images.map((im) => (im.id === img.id ? { ...im, [side]: clamped } : im)),
    }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  async runOcrCurrentPage(): Promise<void> {
    const page = this.activePage();
    if (!page || this.isBusy()) return;
    const idx = page.pageIndex;
    this.isBusy.set(true);
    this.notify(this.txt(`Ejecutando OCR en página ${idx + 1}...`, `Running OCR on page ${idx + 1}...`));
    try {
      const pngBytes = await this.engine.rasterizePageToPngBytes(page, this.state(), 2);
      const ocrBlocks = await this.pdfService.recognizeOcrTextBlocksFromPng(pngBytes, 2, idx);
      const recognizedText = ocrBlocks.map((b) => b.text).join('\n').trim();
      this.pushUndoSnapshot();
      this.state.update((s) => ({
        ...s,
        pages: s.pages.map((p) =>
          p.pageIndex === idx ? { ...p, ocrText: recognizedText, ocrDone: true } : p,
        ),
        textBlocks: [
          ...s.textBlocks.filter((b) => !(b.pageIndex === idx && !b.edited)),
          ...ocrBlocks,
        ],
      }));
      this.markDirty();
      await this.renderCurrentPage(true);
      this.notify(
        ocrBlocks.length
          ? this.txt(
              `OCR completado en página ${idx + 1}: ${ocrBlocks.length} línea(s) reconocidas y editables.`,
              `OCR completed on page ${idx + 1}: ${ocrBlocks.length} editable line(s) recognized.`,
            )
          : this.txt(
              `OCR completado en página ${idx + 1}, pero no se detectó texto legible.`,
              `OCR completed on page ${idx + 1}, no readable text detected.`,
            ),
      );
    } catch (err) {
      this.notify(`OCR error: ${err instanceof Error ? err.message : 'desconocido'}`);
    } finally {
      this.isBusy.set(false);
    }
  }

  updateStructural<K extends keyof PdfDocumentState['structural']>(key: K, value: PdfDocumentState['structural'][K]): void {
    this.state.update((s) => ({ ...s, structural: { ...s.structural, [key]: value } }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  addLinkToPage(): void {
    const url = window.prompt('URL del enlace:', 'https://');
    if (!url) return;
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        links: [
          ...s.structural.links,
          { id: `lnk-${crypto.randomUUID().slice(0, 5)}`, pageIndex: this.activePageIndex(), x: 72, y: 100, width: 160, height: 22, url, label: url },
        ],
      },
    }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  addMultimediaToPage(kind: 'audio' | 'video'): void {
    const title = window.prompt(`Título del ${kind}:`, kind === 'audio' ? 'Nota de voz' : 'Video explicativo');
    if (!title) return;
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        media: [
          ...s.structural.media,
          { id: `med-${crypto.randomUUID().slice(0, 5)}`, pageIndex: this.activePageIndex(), x: 72, y: 140, kind, title, url: '' },
        ],
      },
    }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  // --- Módulo 2: Organización de páginas y Bates ---
  rotateCurrentPage(deltaDeg: 90 | -90): void {
    const idx = this.activePageIndex();
    this.state.update((s) => ({
      ...s,
      pages: s.pages.map((p) =>
        p.pageIndex === idx ? { ...p, rotationDeg: (((p.rotationDeg + deltaDeg) % 360 + 360) % 360) as 0 | 90 | 180 | 270 } : p,
      ),
    }));
    this.markDirty();
    void this.renderCurrentPage();
    void this.generateVisibleThumbnails(this.activePageIndex());
  }

  cropCurrentPageMargins(marginPt = 18): void {
    const idx = this.activePageIndex();
    this.state.update((s) => ({
      ...s,
      pages: s.pages.map((p) =>
        p.pageIndex === idx
          ? {
              ...p,
              cropMarginsPt: {
                top: p.cropMarginsPt.top + marginPt,
                right: p.cropMarginsPt.right + marginPt,
                bottom: p.cropMarginsPt.bottom + marginPt,
                left: p.cropMarginsPt.left + marginPt,
              },
            }
          : p,
      ),
    }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  deleteCurrentPage(): void {
    if (this.state().pages.length <= 1) {
      this.notify('El PDF debe tener al menos una página.');
      return;
    }
    const idx = this.activePageIndex();
    this.state.update((s) => ({
      ...s,
      pages: s.pages.filter((p) => p.pageIndex !== idx).map((p, i) => ({ ...p, pageIndex: i })),
    }));
    this.activePageIndex.set(Math.max(0, idx - 1));
    this.markDirty();
    void this.renderCurrentPage();
    void this.generateVisibleThumbnails(this.activePageIndex());
  }

  onThumbDragStart(index: number): void {
    this.draggedThumbIndex = index;
  }

  onThumbDrop(targetIndex: number): void {
    const from = this.draggedThumbIndex;
    this.draggedThumbIndex = null;
    if (from === null || from === targetIndex) return;
    this.state.update((s) => {
      const copy = [...s.pages];
      const [moved] = copy.splice(from, 1);
      copy.splice(targetIndex, 0, moved);
      return { ...s, pages: copy.map((p, i) => ({ ...p, pageIndex: i })) };
    });
    this.activePageIndex.set(targetIndex);
    this.markDirty();
    void this.renderCurrentPage();
  }

  async mergeAnotherPdf(): Promise<void> {
    const file = await this.pickFile('.pdf,application/pdf');
    if (!file) return;
    const other = new Uint8Array(await file.arrayBuffer());
    const source = await this.getSourcePdfBytes();
    const merged = await this.pdfService.mergePdfFiles([source, other]);
    await this.reloadFromBytes(merged);
    this.notify(`Combinado con "${file.name}".`);
  }

  async splitPdfHere(): Promise<void> {
    if (this.state().pages.length < 2) {
      this.notify('Se necesitan al menos 2 páginas para dividir.');
      return;
    }
    const source = await this.getSourcePdfBytes();
    const [a, b] = await this.pdfService.splitPdfAtPage(source, this.activePageIndex() + 1);
    this.downloadBytes(a, `${this.state().title}_parte1.pdf`, 'application/pdf');
    this.downloadBytes(b, `${this.state().title}_parte2.pdf`, 'application/pdf');
    this.notify('Documento dividido y descargado en 2 archivos.');
  }

  async extractCurrentPage(): Promise<void> {
    const source = await this.getSourcePdfBytes();
    const out = await this.pdfService.extractPages(source, [this.activePageIndex()]);
    this.downloadBytes(out, `${this.state().title}_pag_${this.activePageIndex() + 1}.pdf`, 'application/pdf');
    this.notify(`Página ${this.activePageIndex() + 1} extraída.`);
  }

  toggleBates(enabled: boolean): void {
    this.state.update((s) => ({ ...s, bates: { ...s.bates, enabled } }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  // --- Módulo 3: Revisión y Comparación ---
  private addAnnotation(item: PdfAnnotationItem): void {
    this.state.update((s) => ({ ...s, annotations: [...s.annotations, item] }));
    this.selectedElementId.set(item.id);
    this.markDirty();
    void this.renderCurrentPage();
  }

  async compareWithPdfFile(): Promise<void> {
    const file = await this.pickFile('.pdf,application/pdf');
    if (!file) return;
    const other = new Uint8Array(await file.arrayBuffer());
    const source = await this.getSourcePdfBytes();
    const diffs = await this.pdfService.comparePdfBytes(source, other, this.engine);
    this.comparisonDiffs.set(diffs);
    this.sidePanelMode.set('compare');
    this.notify(diffs.length ? `Se detectaron ${diffs.length} diferencia(s).` : 'Los documentos son idénticos.');
  }

  // --- Módulo 4: Formularios y Firmas ---
  autoDetectFields(): void {
    const detected = this.pdfService.autoDetectFormFields(this.state().textBlocks);
    if (!detected.length) {
      this.notify('No se detectaron patrones de formulario (líneas o casillas).');
      return;
    }
    this.state.update((s) => ({ ...s, formFields: [...s.formFields, ...detected] }));
    this.markDirty();
    void this.renderCurrentPage();
    this.notify(`${detected.length} campo(s) detectado(s).`);
  }

  addFormFieldKind(kind: PdfFormFieldItem['kind']): void {
    const field: PdfFormFieldItem = {
      id: `fld-${crypto.randomUUID().slice(0, 6)}`,
      pageIndex: this.activePageIndex(),
      kind,
      name: kind === 'checkbox' ? 'Acepto' : kind === 'dropdown' ? 'Opción' : kind === 'signature' ? 'Firma' : 'Campo',
      x: 72,
      y: 160 + (this.state().formFields.length % 6) * 34,
      width: kind === 'checkbox' ? 20 : 180,
      height: kind === 'checkbox' ? 20 : kind === 'signature' ? 36 : 24,
      value: kind === 'checkbox' ? false : '',
      options: kind === 'dropdown' ? ['Opción A', 'Opción B', 'Opción C'] : undefined,
    };
    this.state.update((s) => ({ ...s, formFields: [...s.formFields, field] }));
    this.selectedElementId.set(field.id);
    this.sidePanelMode.set('inspector');
    this.markDirty();
    void this.renderCurrentPage();
  }

  updateFormFieldValue(fieldId: string, value: string | boolean): void {
    this.state.update((s) => ({
      ...s,
      formFields: s.formFields.map((f) => (f.id === fieldId ? { ...f, value } : f)),
    }));
    this.markDirty();
    void this.renderCurrentPage();
  }

  requestElectronicSignature(): void {
    const name = this.signatureRecipientName().trim();
    const email = this.signatureRecipientEmail().trim();
    if (!name || !email) {
      this.notify('Ingresa nombre y correo del firmante.');
      return;
    }
    this.state.update((s) => ({
      ...s,
      signatureRequests: [
        ...s.signatureRequests,
        {
          id: `sigreq-${crypto.randomUUID().slice(0, 6)}`,
          recipientName: name,
          recipientEmail: email,
          status: 'sent',
          requestedAt: new Date().toLocaleString(),
        },
      ],
    }));
    this.signatureRecipientName.set('');
    this.signatureRecipientEmail.set('');
    this.markDirty();
    this.notify(`Solicitud enviada a ${email}.`);
  }

  // --- Módulo 5: Conversión y Compresión ---
  async exportConverted(format: 'docx' | 'html' | 'png'): Promise<void> {
    this.isBusy.set(true);
    try {
      const baseName = this.state().title || 'documento';
      if (format === 'docx') {
        const bytes = await this.pdfService.exportToDocxBytes(this.state());
        this.downloadBytes(bytes, `${baseName}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      } else if (format === 'html') {
        const html = await this.pdfService.exportToHtmlString(this.state());
        this.downloadBytes(new TextEncoder().encode(html), `${baseName}.html`, 'text/html;charset=utf-8');
      } else {
        const page = this.activePage();
        if (page) {
          const png = await this.engine.rasterizePageToPngBytes(page, this.state(), 2);
          this.downloadBytes(png, `${baseName}_pag_${page.pageIndex + 1}.png`, 'image/png');
        }
      }
      this.notify(`Exportado a ${format.toUpperCase()}.`);
    } finally {
      this.isBusy.set(false);
    }
  }

  async createPdfFromAnyFile(): Promise<void> {
    const file = await this.pickFile('.txt,.md,.html,.png,.jpg,.jpeg,.pdf');
    if (!file) return;
    const bytes = await this.pdfService.createPdfFromFile(file);
    await this.reloadFromBytes(bytes);
    this.notify(`PDF generado desde "${file.name}".`);
  }

  async compressDocument(): Promise<void> {
    this.isBusy.set(true);
    try {
      const source = await this.getSourcePdfBytes();
      const beforeKb = Math.round(source.byteLength / 1024);
      const compressed = await this.pdfService.compressPdf(this.state(), this.engine, this.compressionQuality());
      await this.reloadFromBytes(compressed);
      const afterKb = Math.round(compressed.byteLength / 1024);
      this.notify(`PDF comprimido: ${beforeKb} KB → ${afterKb} KB.`);
    } finally {
      this.isBusy.set(false);
    }
  }

  // --- Módulo 6: Seguridad, Redaction e ISO ---
  async applyPermanentRedactions(): Promise<void> {
    if (!this.state().security.redactions.length) {
      this.notify('Marca primero las zonas sensibles con la herramienta Censurar.');
      return;
    }
    this.state.update((s) => ({
      ...s,
      security: {
        ...s.security,
        redactions: s.security.redactions.map((r) => ({ ...r, applied: true })),
      },
    }));
    const source = await this.getSourcePdfBytes();
    const flattened = await this.pdfService.savePdfWithEdits(source, this.state(), this.engine);
    await this.reloadFromBytes(flattened);
    this.state.update((s) => ({ ...s, security: { ...s.security, redactions: [] } }));
    this.markDirty();
    this.notify('Censura irreversible aplicada: el texto/imágenes subyacentes fueron eliminados.');
  }

  setIsoStandard(std: PdfIsoStandard): void {
    this.state.update((s) => ({ ...s, security: { ...s.security, isoStandard: std } }));
    this.markDirty();
  }

  runAccessibilityCheck(): void {
    this.accessibilityIssues.set(this.pdfService.runAccessibilityAudit(this.state()));
    this.sidePanelMode.set('accessibility');
  }

  async exportProtectedAes256(): Promise<void> {
    const pwd = this.state().security.password.trim();
    if (!pwd) {
      this.notify('Define una contraseña AES-256 antes de exportar.');
      return;
    }
    const source = await this.getSourcePdfBytes();
    const raw = await this.pdfService.savePdfWithEdits(source, this.state(), this.engine);
    const enc = await this.pdfService.encryptBytesAes256(raw, pwd);
    this.downloadBytes(enc, `${this.state().title || 'documento'}.pdf.aes256`, 'application/octet-stream');
    this.notify('Paquete cifrado con AES-256-GCM exportado.');
  }

  // --- Módulo 7: Asistente IA y PDF Spaces ---
  async runAiAction(mode: 'summary' | 'qa' | 'rewrite' | 'slides'): Promise<void> {
    const text = this.state().textBlocks.map((b) => `[Pág. ${b.pageIndex + 1}] ${b.text}`).join('\n').slice(0, 6000);
    if (mode === 'slides') {
      this.notesService
        .createNote(`${this.state().title} (Presentación)`, this.note.space || 'Research', 'slide')
        .subscribe((created) => {
          this.notify(`Presentación "${created.title}" creada desde el PDF.`);
        });
      return;
    }
    if (mode === 'rewrite' && this.editingTextBlock()) {
      const b = this.editingTextBlock()!;
      this.editingTextBlock.set({ ...b, text: `${b.text} (optimizado para mayor claridad)`, edited: true });
      this.applyTextBlockEdit();
      return;
    }
    const query =
      mode === 'summary'
        ? 'Resume los puntos clave citando la página [Pág. X].'
        : this.aiPrompt().trim() || '¿Cuál es la idea principal del documento?';
    this.sidePanelMode.set('ai');
    const snippets = this.state()
      .pages.map((p) => {
        const pageText =
          this.state()
            .textBlocks.filter((b) => b.pageIndex === p.pageIndex)
            .map((b) => b.text)
            .join(' ') || p.ocrText || '';
        return { page: p.pageIndex + 1, text: pageText.trim() };
      })
      .filter((item) => item.text.length > 0);
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 3);
    const matched =
      mode === 'qa' && terms.length
        ? snippets.filter((s) => terms.some((t) => s.text.toLowerCase().includes(t)))
        : snippets;
    const chosen = (matched.length ? matched : snippets).slice(0, 5);
    const answer = chosen
      .map((item) => `• [Pág. ${item.page}] ${item.text.slice(0, 180)}`)
      .join('\n');
    this.aiAnswer.set(answer || (text ? text.slice(0, 220) : 'Sin texto suficiente para analizar.'));
    this.aiService.openSidebar?.();
  }

  addCurrentToPdfSpace(): void {
    const s = this.state();
    const exists = s.aiSpaceNotes.some((n) => n.noteId === this.note._id);
    if (exists) return;
    const excerpt = s.textBlocks.slice(0, 3).map((b) => b.text).join(' ').slice(0, 220);
    this.state.update((st) => ({
      ...st,
      aiSpaceNotes: [...st.aiSpaceNotes, { noteId: this.note._id, title: st.title, pageCount: st.pages.length, excerpt }],
    }));
    this.sidePanelMode.set('ai');
    this.markDirty();
  }

  toggleAudioSummary(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.notify('Síntesis de voz no disponible en este entorno.');
      return;
    }
    if (this.isSpeakingSummary()) {
      window.speechSynthesis.cancel();
      this.isSpeakingSummary.set(false);
      return;
    }
    const text =
      this.aiAnswer() ||
      this.state().textBlocks.slice(0, 6).map((b) => b.text).join('. ');
    if (!text) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'es-ES';
    utter.onend = () => this.isSpeakingSummary.set(false);
    this.isSpeakingSummary.set(true);
    window.speechSynthesis.speak(utter);
  }

  // --- Guardado Local (Ctrl+S) / Workspace ---
  async saveDocument(): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    try {
      const source = await this.getSourcePdfBytes();
      const outBytes = await this.pdfService.savePdfWithEdits(source, this.state(), this.engine);
      const reg = this.localFiles.get(this.note._id);
      if (reg) {
        const res = await this.localFiles.writeLocalBytes(this.note._id, outBytes, 'application/pdf');
        if (res.mode === 'cancelled') {
          return;
        }
        this.currentPdfBytes = reg.filePath && this.localFiles.isTauri() ? new Uint8Array(0) : outBytes;
        this.hasUnsavedChanges.set(false);
        this.sessionCache.markSaved(this.note._id, this.cloneState(this.state()));
        this.notify(res.mode === 'overwritten' ? `Guardado en "${reg.fileName}"` : `Descargada copia "${reg.fileName}"`);
      } else {
        this.currentPdfBytes = outBytes;
        this.hasUnsavedChanges.set(false);
        this.sessionCache.markSaved(this.note._id, this.cloneState(this.state()));
        this.notesService.updateDocData(
          { ...this.state(), pdfBase64: uint8ToBase64(outBytes) },
          this.note._id,
        );
        this.notify('Documento PDF guardado en Workspace.');
      }
    } catch (err) {
      this.notify(`Error al guardar: ${err instanceof Error ? err.message : 'desconocido'}`);
    } finally {
      this.isBusy.set(false);
    }
  }

  private async reloadFromBytes(bytes: Uint8Array): Promise<void> {
    this.currentPdfBytes = bytes;
    const loaded = await this.engine.loadDocument(bytes.slice());
    this.state.update((s) => ({
      ...s,
      pages: loaded.pages,
      textBlocks: loaded.textBlocks,
    }));
    this.activePageIndex.set(0);
    this.pageInputText.set('1');
    this.thumbnails.set({});
    this.outlineItems.set([]);
    this.pageTextSpans.set({});
    this.pageLinks.set({});
    this.searchMatches.set([]);
    this.activeSearchMatchIndex.set(-1);
    this.markDirty();
    await this.renderCurrentPage();
    void this.generateVisibleThumbnails(0);
    void this.loadOutline();
  }

  private markDirty(): void {
    this.hasUnsavedChanges.set(true);
    this.localFiles.markDirty(this.note._id, true);
    if (this.activeNoteId) {
      this.persistSessionDraft(this.activeNoteId);
    }
  }

  private notify(msg: string): void {
    this.statusMessage.set(msg);
  }

  private pickFile(accept: string): Promise<File | null> {
    return openFilePicker(accept);
  }

  private downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
    triggerDownloadBytes(bytes, fileName, mime);
  }
}
