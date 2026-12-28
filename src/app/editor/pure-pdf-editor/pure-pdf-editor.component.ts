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
  effect,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl, SafeUrl } from '@angular/platform-browser';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { LocalFileRegistryService } from '../../core/services/local-file-registry.service';
import { downloadBytes as triggerDownloadBytes } from '../../core/utils/download';
import { HistoryStack } from '../../core/utils/history-stack';
import { pickFile as openFilePicker } from '../../core/utils/file-picker';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { ViewportService } from '../../core/services/viewport.service';
import { MobileEditorHeaderService } from '../../core/services/mobile-editor-header.service';
import { DocumentFontLoaderService } from '../../core/services/document-font-loader.service';
import { DocumentExportBridgeService } from '../../export/services/document-export-bridge.service';
import { MobileStatusBarComponent } from '../../shared/components/mobile';
import { EditorToastComponent, EditorToastTone } from '../../shared/components/editor-toast/editor-toast.component';
import { PdfMobileBottomSheetComponent } from './components/pdf-mobile-bottom-sheet/pdf-mobile-bottom-sheet.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { RibbonShellComponent, RibbonTabItem } from '../../shared/components/ribbon';
import { ZoomControlComponent } from '../../shared/components/zoom-control/zoom-control.component';
import {
  PdfAnnotationItem,
  PdfComparisonDiff,
  PdfDocumentState,
  PdfImageOverlay,
  PdfLinkItem,
  PdfMediaItem,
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
import { PdfCanvasEngine, PdfLiveAnnotationPreview } from './engine/pdf-canvas.engine';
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
  imports: [CommonModule, FormsModule, IconComponent, RibbonShellComponent, ZoomControlComponent, MobileStatusBarComponent, EditorToastComponent, PdfMobileBottomSheetComponent],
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
  private readonly exportBridge = inject(DocumentExportBridgeService, { optional: true });
  private readonly unregisterExport = this.exportBridge?.register({
    owner: () => this.note?._id || undefined,
    strategies: () => {
      const isEs = this.i18n.currentLang() === 'es';
      return [
        {
          format: 'pdf',
          label: 'PDF',
          description: isEs
            ? 'Descarga el documento PDF con todos tus cambios y metadatos integrados.'
            : 'Downloads the PDF document with all your edits and embedded metadata.',
          extension: '.pdf',
          mimeType: 'application/pdf',
          icon: 'pdf',
          export: () => this.downloadPdf(),
        },
        {
          format: 'docx',
          label: isEs ? 'Word (.docx)' : 'Word (.docx)',
          description: isEs
            ? 'Convierte el contenido del PDF a un documento editable de Microsoft Word.'
            : 'Converts the PDF content into an editable Microsoft Word document.',
          extension: '.docx',
          mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          icon: 'file-text',
          export: () => this.exportConverted('docx'),
        },
        {
          format: 'html',
          label: 'HTML',
          description: isEs
            ? 'Exporta el PDF como una página web HTML fiel con texto seleccionable.'
            : 'Exports the PDF as a faithful HTML web page with selectable text.',
          extension: '.html',
          mimeType: 'text/html',
          icon: 'code',
          export: () => this.exportConverted('html'),
        },
        {
          format: 'png',
          label: isEs ? 'Imagen PNG (página actual)' : 'PNG Image (current page)',
          description: isEs
            ? `Exporta únicamente la página ${this.activePageIndex() + 1} como imagen PNG.`
            : `Exports only page ${this.activePageIndex() + 1} as a PNG image.`,
          extension: '.png',
          mimeType: 'image/png',
          icon: 'image',
          export: () => this.exportConverted('png'),
        },
      ];
    },
  });
  readonly i18n = inject(I18nService);
  readonly theme = inject(ThemeService);
  readonly screen = inject(ViewportService);
  private readonly fontLoader = inject(DocumentFontLoaderService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly mediaObjectUrls = new Map<string, string>();
  private readonly mobileHeader = inject(MobileEditorHeaderService, { optional: true });
  private readonly mobileHeaderToken = Symbol('pure-pdf-editor');
  readonly isDark = this.theme.isDark;
  private readonly sessionCache = inject(PdfSessionCacheService);
  private readonly engine = new PdfCanvasEngine();
  private readonly pdfService = new PdfManipulationService();

  private currentPdfBytes: Uint8Array = new Uint8Array(0);
  private unregisterLocalSave?: () => void;
  private activeNoteId: string | null = null;
  private nativePdfDocId: string | null = null;
  private nativePdfFilePath: string | null = null;
  private pdfJsLoadedForNative = false;
  private pdfJsInitPromise: Promise<void> | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private draggingTextId: string | null = null;
  private resizingText: { id: string; mode: 'right' | 'corner'; startWidth: number; startHeight: number; changed: boolean } | null = null;
  private draggingImage: { id: string; startX: number; startY: number; moved: boolean } | null = null;
  private resizingImage: {
    id: string;
    handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
    changed: boolean;
  } | null = null;
  private draggingOverlay: { kind: 'link' | 'media'; id: string; startX: number; startY: number; moved: boolean } | null = null;
  private resizingOverlay: { kind: 'link' | 'media'; id: string; mode: 'right' | 'corner'; startWidth: number; startHeight: number; changed: boolean } | null = null;
  private draggingAnnotation: { id: string; startX: number; startY: number; startPoints?: Array<{ x: number; y: number }>; moved: boolean } | null = null;
  private liveAnnotationPreview: PdfLiveAnnotationPreview | null = null;
  private freehandPoints: Array<{ x: number; y: number }> = [];
  private draggedThumbIndex: number | null = null;
  private scrollRafId: number | null = null;
  private dragRenderRafId: number | null = null;
  private scrollRenderTimer: ReturnType<typeof setTimeout> | null = null;
  private thumbsScrollTimer: ReturnType<typeof setTimeout> | null = null;
  private statusHideTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSaveInFlight = false;
  private autoSavePending = false;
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
    { id: 'design', label: this.t('pdf.tab.design') },
    { id: 'pages', label: this.t('pdf.tab.pages') },
    { id: 'review', label: this.t('pdf.tab.review') },
    { id: 'view', label: this.t('pdf.tab.view') },
  ]);
  readonly activeTool = signal<PdfToolMode>('hand');
  readonly viewMode = signal<PdfViewMode>('scroll');
  readonly ribbonCollapsed = signal<boolean>(false);
  readonly thumbsOpen = signal<boolean>(!this.screen.isMobile());
  readonly zenMode = signal<boolean>(false);

  toggleZenMode(): void {
    const next = !this.zenMode();
    this.zenMode.set(next);
    if (next) {
      this.activeRibbonMenu.set('none');
      this.activeTool.set('hand');
    }
  }
  readonly mobileStatusItems = computed<string[]>(() => {
    const isEs = this.i18n.currentLang() === 'es';
    const total = this.state().pages.length || 1;
    const pageStr = isEs ? `Pág. ${this.activePageIndex() + 1} de ${total}` : `Page ${this.activePageIndex() + 1} of ${total}`;
    const zoomStr = `${Math.round(this.zoom() * 100)}%`;
    const isLocal = Boolean(this.note && this.localFiles.get(this.note._id));
    let saveStr: string;
    if (isLocal) {
      saveStr = this.hasUnsavedChanges()
        ? (isEs ? 'Sin guardar' : 'Unsaved')
        : (isEs ? 'Guardado' : 'Saved');
    } else {
      const status = this.notesService.saveStatus();
      saveStr = status === 'saved'
        ? (isEs ? 'Guardado' : 'Saved')
        : status === 'saving'
          ? (isEs ? 'Guardando…' : 'Saving…')
          : (isEs ? 'Sin guardar' : 'Unsaved');
    }
    return [pageStr, zoomStr, saveStr];
  });

  private readonly syncSelectedFontEffect = effect(() => {
    const family = this.selectedTextBlock()?.fontFamily;
    if (!family) return;
    void this.fontLoader.ensureFontStackLoaded(family).then((loadedNew) => {
      if (loadedNew) {
        void this.renderCurrentPage(true);
      }
    });
  });

  private readonly syncMobileHeaderEffect = effect(() => {
    if (!this.screen.isMobile()) {
      this.mobileHeader?.clear(this.mobileHeaderToken);
      return;
    }
    const isEs = this.i18n.currentLang() === 'es';
    const total = this.state().pages.length || 1;
    const pagesLabel = total === 1 ? (isEs ? '1 pág.' : '1 page') : (isEs ? `${total} págs.` : `${total} pages`);
    const origin = this.note && this.notesService.isLocalNoteId(this.note._id)
      ? 'Local'
      : (isEs ? 'Nube' : 'Cloud');
    this.mobileHeader?.register(this.mobileHeaderToken, {
      subtitle: `${origin} • ${pagesLabel}`,
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onSearch: () => this.openSearch(),
    });
  });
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
  readonly sidePanelMode = signal<'none' | 'inspector' | 'compare'>('none');
  readonly statusMessage = signal<string>('');
  readonly isBusy = signal<boolean>(false);
  readonly toastTone = computed<EditorToastTone>(() => {
    if (this.isBusy()) return 'loading';
    const msg = this.statusMessage().toLowerCase();
    if (msg.startsWith('error') || msg.includes('no se pudo')) return 'error';
    if (msg.startsWith('descargando') || msg.startsWith('guardado') || msg.includes('completado') || msg.includes('comprimido')) return 'success';
    return 'info';
  });

  // Resultados y estado de herramientas de revisión
  readonly comparisonDiffs = signal<PdfComparisonDiff[]>([]);
  readonly drawColor = signal<string>('#dc2626');
  readonly drawStrokeWidth = signal<number>(2.5);
  readonly highlightColor = signal<string>('#fde047');
  readonly activeStampLabel = signal<string>('APROBADO');
  readonly compressionQuality = signal<number>(0.65);
  readonly activeRibbonMenu = signal<
    | 'none'
    | 'header'
    | 'footer'
    | 'page-number'
    | 'watermark'
    | 'page-color'
    | 'page-borders'
    | 'link'
    | 'audio'
    | 'video'
    | 'split'
    | 'extract'
    | 'crop'
    | 'bates'
  >('none');
  readonly ribbonMenuPos = signal<{ top: number; left: number }>({ top: 0, left: 0 });
  readonly linkDraftLabel = signal<string>('');
  readonly linkDraftUrl = signal<string>('https://');
  readonly linkDraftStyle = signal<'text' | 'area'>('text');
  readonly mediaDraftTitle = signal<string>('');
  readonly mediaDraftUrl = signal<string>('');
  readonly splitRangeInput = signal<string>('');
  readonly extractRangeInput = signal<string>('');
  readonly playingMedia = signal<PdfMediaItem | null>(null);
  readonly playingMediaEmbedUrl = computed<SafeResourceUrl | null>(() => {
    const pm = this.playingMedia();
    if (!pm?.url) return null;
    const embed = this.toEmbedUrl(pm.url);
    return embed ? this.sanitizer.bypassSecurityTrustResourceUrl(embed) : null;
  });
  readonly playingMediaSafeUrl = computed<SafeUrl | null>(() => {
    const pm = this.playingMedia();
    if (!pm?.url) return null;
    if (this.toEmbedUrl(pm.url)) return null;
    const resolved = this.resolvePlayableBlobOrUrl(pm);
    return resolved ? this.sanitizer.bypassSecurityTrustUrl(resolved) : null;
  });
  readonly pageColorSwatches = [
    '#ffffff', '#f8fafc', '#f1f5f9', '#e2e8f0', '#fef9c3', '#fef3c7', '#ffedd5',
    '#fee2e2', '#fce7f3', '#f3e8ff', '#dbeafe', '#cffafe', '#dcfce7', '#ecfccb',
  ];
  readonly borderColorSwatches = ['#0f172a', '#334155', '#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#64748b'];

  toggleRibbonMenu(
    menu:
      | 'header'
      | 'footer'
      | 'page-number'
      | 'watermark'
      | 'page-color'
      | 'page-borders'
      | 'link'
      | 'audio'
      | 'video'
      | 'split'
      | 'extract'
      | 'crop'
      | 'bates',
    event: MouseEvent,
  ): void {
    event.stopPropagation();
    if (this.activeRibbonMenu() === menu) {
      this.activeRibbonMenu.set('none');
      return;
    }
    if (menu === 'link') {
      this.linkDraftLabel.set('');
      this.linkDraftUrl.set('https://');
      this.linkDraftStyle.set('text');
    } else if (menu === 'audio') {
      this.mediaDraftTitle.set('Nota de voz');
      this.mediaDraftUrl.set('');
    } else if (menu === 'video') {
      this.mediaDraftTitle.set('Video explicativo');
      this.mediaDraftUrl.set('');
    } else if (menu === 'split') {
      const cur = this.activePageIndex() + 1;
      const total = this.state().pages.length || 1;
      this.splitRangeInput.set(total > 1 ? `1-${cur}` : '1');
    } else if (menu === 'extract') {
      this.extractRangeInput.set(String(this.activePageIndex() + 1));
    }
    const target = event.currentTarget as HTMLElement | null;
    if (target) {
      const rect = target.getBoundingClientRect();
      const maxLeft = typeof window !== 'undefined' ? Math.max(12, window.innerWidth - 276) : rect.left;
      this.ribbonMenuPos.set({
        top: Math.round(rect.bottom + 6),
        left: Math.round(Math.min(rect.left, maxLeft)),
      });
    }
    this.activeRibbonMenu.set(menu);
  }

  closeRibbonMenu(): void {
    this.activeRibbonMenu.set('none');
  }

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

  readonly selectedAnnotation = computed<PdfAnnotationItem | null>(() => {
    const id = this.selectedElementId();
    return this.state().annotations.find((a) => a.id === id && !a.deleted) ?? null;
  });

  readonly selectedLink = computed<PdfLinkItem | null>(() => {
    const id = this.selectedElementId();
    return this.state().structural.links.find((l) => l.id === id) ?? null;
  });

  readonly selectedMedia = computed<PdfMediaItem | null>(() => {
    const id = this.selectedElementId();
    return this.state().structural.media.find((m) => m.id === id) ?? null;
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
        this.flushCloudAutoSave(this.activeNoteId);
      }
      void this.initializeNote();
    }
  }

  ngOnDestroy(): void {
    this.unregisterExport?.();
    this.unregisterLocalSave?.();
    this.mobileHeader?.clear(this.mobileHeaderToken);
    if (this.activeNoteId) {
      this.persistSessionDraft(this.activeNoteId);
      this.flushCloudAutoSave(this.activeNoteId);
    }
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
    if (this.scrollRenderTimer) clearTimeout(this.scrollRenderTimer);
    if (this.thumbsScrollTimer) clearTimeout(this.thumbsScrollTimer);
    if (this.statusHideTimer) clearTimeout(this.statusHideTimer);
    if (this.dragRenderRafId !== null) cancelAnimationFrame(this.dragRenderRafId);
    for (const canvas of this.mountedScrollCanvases.values()) {
      this.engine.releaseCanvas(canvas);
    }
    this.mountedScrollCanvases.clear();
    for (const blobUrl of this.mediaObjectUrls.values()) {
      URL.revokeObjectURL(blobUrl);
    }
    this.mediaObjectUrls.clear();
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
    if (event.key === 'Escape' && this.zenMode()) {
      event.preventDefault();
      this.zenMode.set(false);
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
      this.unregisterLocalSave?.();
      this.unregisterLocalSave = this.notesService.isLocalNoteId(this.note._id)
        ? this.notesService.registerLocalSaveHandler(this.note._id, () => this.saveDocument())
        : undefined;
      const cachedDraft = this.sessionCache.get(this.note._id);
      const base = createDefaultPdfState(this.note.title || 'Documento PDF', reg?.fileName || `${this.note.title || 'documento'}.pdf`);
      const embeddedState = !cachedDraft ? await this.engine.extractWeaveEmbeddedState() : null;
      const merged: PdfDocumentState = cachedDraft
        ? this.cloneState(cachedDraft.state)
        : {
            ...base,
            ...(embeddedState ?? {}),
            ...docData,
            structural: {
              ...base.structural,
              ...(embeddedState?.structural ?? {}),
              ...(docData.structural ?? {}),
            },
            bates: {
              ...base.bates,
              ...(embeddedState?.bates ?? {}),
              ...(docData.bates ?? {}),
            },
            images: docData.images?.length ? docData.images : (embeddedState?.images ?? base.images),
            annotations: docData.annotations?.length ? docData.annotations : (embeddedState?.annotations ?? base.annotations),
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
    const nextZoom = Math.max(0.4, Math.min(4, Number((this.zoom() + delta).toFixed(2))));
    this.applyZoomPreservingPage(nextZoom);
  }

  setZoom(nextZoom: number): void {
    this.applyZoomPreservingPage(Math.max(0.4, Math.min(4, nextZoom)));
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
      const selBlock = this.selectedTextBlock();
      if (selBlock && !selBlock.deleted && selBlock.pageIndex === pageIdx) {
        const rightX = selBlock.x + selBlock.width + 3;
        const midY = selBlock.y + selBlock.height / 2;
        const bottomY = selBlock.y + selBlock.height + 3;
        const hitCorner = Math.hypot(coords.x - rightX, coords.y - bottomY) <= 10;
        const hitRight = Math.hypot(coords.x - rightX, coords.y - midY) <= 10;
        if (hitCorner || hitRight) {
          this.pushUndoSnapshot();
          this.resizingText = {
            id: selBlock.id,
            mode: hitCorner ? 'corner' : 'right',
            startWidth: selBlock.width,
            startHeight: selBlock.height,
            changed: false,
          };
          this.dragStart = coords;
          return;
        }
      }

      const selImg = this.selectedImage();
      if (selImg && selImg.pageIndex === pageIdx) {
        const imgHandles: Array<{ handle: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'; hx: number; hy: number }> = [
          { handle: 'nw', hx: selImg.x, hy: selImg.y },
          { handle: 'n', hx: selImg.x + selImg.width / 2, hy: selImg.y },
          { handle: 'ne', hx: selImg.x + selImg.width, hy: selImg.y },
          { handle: 'e', hx: selImg.x + selImg.width, hy: selImg.y + selImg.height / 2 },
          { handle: 'se', hx: selImg.x + selImg.width, hy: selImg.y + selImg.height },
          { handle: 's', hx: selImg.x + selImg.width / 2, hy: selImg.y + selImg.height },
          { handle: 'sw', hx: selImg.x, hy: selImg.y + selImg.height },
          { handle: 'w', hx: selImg.x, hy: selImg.y + selImg.height / 2 },
        ];
        const hitHandle = imgHandles.find((h) => Math.hypot(coords.x - h.hx, coords.y - h.hy) <= 10);
        if (hitHandle) {
          this.pushUndoSnapshot();
          this.resizingImage = {
            id: selImg.id,
            handle: hitHandle.handle,
            startX: selImg.x,
            startY: selImg.y,
            startWidth: selImg.width,
            startHeight: selImg.height,
            changed: false,
          };
          this.dragStart = coords;
          return;
        }
      }

      const selLink = this.selectedLink();
      if (selLink && selLink.pageIndex === pageIdx) {
        const rightX = selLink.x + selLink.width + 1;
        const midY = selLink.y + selLink.height / 2;
        const bottomY = selLink.y + selLink.height + 1;
        const hitCorner = Math.hypot(coords.x - rightX, coords.y - bottomY) <= 10;
        const hitRight = Math.hypot(coords.x - rightX, coords.y - midY) <= 10;
        if (hitCorner || hitRight) {
          this.pushUndoSnapshot();
          this.resizingOverlay = {
            kind: 'link',
            id: selLink.id,
            mode: hitCorner ? 'corner' : 'right',
            startWidth: selLink.width,
            startHeight: selLink.height,
            changed: false,
          };
          this.dragStart = coords;
          return;
        }
      }

      const selMedia = this.selectedMedia();
      if (selMedia && selMedia.pageIndex === pageIdx) {
        const mw = Math.max(120, selMedia.width || 190);
        const mh = Math.max(30, selMedia.height || 34);
        const rightX = selMedia.x + mw;
        const midY = selMedia.y + mh / 2;
        const bottomY = selMedia.y + mh;
        const hitCorner = Math.hypot(coords.x - rightX, coords.y - bottomY) <= 10;
        const hitRight = Math.hypot(coords.x - rightX, coords.y - midY) <= 10;
        if (hitCorner || hitRight) {
          this.pushUndoSnapshot();
          this.resizingOverlay = {
            kind: 'media',
            id: selMedia.id,
            mode: hitCorner ? 'corner' : 'right',
            startWidth: mw,
            startHeight: mh,
            changed: false,
          };
          this.dragStart = coords;
          return;
        }
      }

      const hitMedia = [...this.state().structural.media]
        .reverse()
        .find((m) => {
          if (m.deleted) return false;
          const mw = Math.max(120, m.width || (m.kind === 'video' ? 320 : 240));
          const mh = Math.max(m.kind === 'video' ? 80 : 34, m.height || (m.kind === 'video' ? 180 : 44));
          return m.pageIndex === pageIdx && coords.x >= m.x && coords.x <= m.x + mw && coords.y >= m.y && coords.y <= m.y + mh;
        });
      if (hitMedia) {
        const mw = Math.max(120, hitMedia.width || (hitMedia.kind === 'video' ? 320 : 240));
        const mh = Math.max(hitMedia.kind === 'video' ? 80 : 34, hitMedia.height || (hitMedia.kind === 'video' ? 180 : 44));
        const clickedPlayBtn =
          hitMedia.kind === 'video'
            ? Math.hypot(coords.x - (hitMedia.x + mw / 2), coords.y - (hitMedia.y + mh / 2 - 4)) <= 28
            : coords.x <= hitMedia.x + 32;
        this.selectedElementId.set(hitMedia.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        if (clickedPlayBtn && hitMedia.url) {
          this.playMediaItem(hitMedia);
          void this.renderCurrentPage(true);
          return;
        }
        this.draggingOverlay = { kind: 'media', id: hitMedia.id, startX: hitMedia.x, startY: hitMedia.y, moved: false };
        this.dragStart = coords;
        void this.renderCurrentPage(true);
        return;
      }

      const hitLink = [...this.state().structural.links]
        .reverse()
        .find(
          (l) =>
            !l.deleted &&
            l.pageIndex === pageIdx &&
            coords.x >= l.x &&
            coords.x <= l.x + l.width &&
            coords.y >= l.y &&
            coords.y <= l.y + l.height,
        );
      if (hitLink) {
        this.selectedElementId.set(hitLink.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        this.draggingOverlay = { kind: 'link', id: hitLink.id, startX: hitLink.x, startY: hitLink.y, moved: false };
        this.dragStart = coords;
        void this.renderCurrentPage(true);
        return;
      }

      const hitFrontImg = [...this.state().images]
        .reverse()
        .find(
          (im) =>
            !im.deleted &&
            im.pageIndex === pageIdx &&
            im.layer !== 'behind' &&
            coords.x >= im.x &&
            coords.x <= im.x + im.width &&
            coords.y >= im.y &&
            coords.y <= im.y + im.height,
        );
      if (hitFrontImg) {
        this.selectedElementId.set(hitFrontImg.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        this.draggingImage = { id: hitFrontImg.id, startX: hitFrontImg.x, startY: hitFrontImg.y, moved: false };
        this.dragStart = coords;
        void this.renderCurrentPage(true);
        return;
      }

      const hitAnn = [...this.state().annotations]
        .reverse()
        .find(
          (a) =>
            !a.deleted &&
            a.pageIndex === pageIdx &&
            coords.x >= a.x - 4 &&
            coords.x <= a.x + a.width + 4 &&
            coords.y >= a.y - 4 &&
            coords.y <= a.y + a.height + 4,
        );
      if (hitAnn) {
        this.selectedElementId.set(hitAnn.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        this.draggingAnnotation = {
          id: hitAnn.id,
          startX: hitAnn.x,
          startY: hitAnn.y,
          startPoints: hitAnn.points ? hitAnn.points.map((p) => ({ ...p })) : undefined,
          moved: false,
        };
        this.dragStart = coords;
        void this.renderCurrentPage(true);
        return;
      }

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
      const hitBehindImg = [...this.state().images]
        .reverse()
        .find(
          (im) =>
            !im.deleted &&
            im.pageIndex === pageIdx &&
            im.layer === 'behind' &&
            coords.x >= im.x &&
            coords.x <= im.x + im.width &&
            coords.y >= im.y &&
            coords.y <= im.y + im.height,
        );
      if (hitBehindImg) {
        this.selectedElementId.set(hitBehindImg.id);
        this.editingTextBlock.set(null);
        this.sidePanelMode.set('inspector');
        this.draggingImage = { id: hitBehindImg.id, startX: hitBehindImg.x, startY: hitBehindImg.y, moved: false };
        this.dragStart = coords;
        void this.renderCurrentPage(true);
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
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'sticky',
        x: Math.max(0, coords.x - 14),
        y: Math.max(0, coords.y - 14),
        width: 28,
        height: 28,
        color: '#fef08a',
        text: 'Nueva nota',
        author: 'Usuario Weave',
        createdAt: new Date().toISOString(),
      });
      this.sidePanelMode.set('inspector');
      this.activeTool.set('select');
      return;
    }

    if (tool === 'stamp') {
      const label = this.activeStampLabel();
      const stampColor =
        label === 'APROBADO'
          ? '#16a34a'
          : label === 'BORRADOR'
            ? '#d97706'
            : label === 'REVISADO'
              ? '#2563eb'
              : '#dc2626';
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'stamp',
        x: Math.max(0, coords.x - 62),
        y: Math.max(0, coords.y - 18),
        width: 124,
        height: 36,
        color: stampColor,
        stampLabel: label,
        author: 'Usuario Weave',
        createdAt: new Date().toISOString(),
      });
      this.sidePanelMode.set('inspector');
      return;
    }

    if (tool === 'draw') {
      this.freehandPoints = [coords];
      this.dragStart = coords;
      this.liveAnnotationPreview = {
        pageIndex: pageIdx,
        kind: 'draw',
        color: this.drawColor(),
        strokeWidth: this.drawStrokeWidth(),
        points: [coords],
      };
      return;
    }

    if (tool === 'highlight') {
      this.dragStart = coords;
      this.liveAnnotationPreview = {
        pageIndex: pageIdx,
        kind: 'highlight',
        color: this.highlightColor(),
        x: coords.x,
        y: coords.y,
        width: 0,
        height: 0,
      };
    }
  }

  private scheduleDragRender(): void {
    if (this.dragRenderRafId !== null) return;
    this.dragRenderRafId = requestAnimationFrame(() => {
      this.dragRenderRafId = null;
      const page = this.activePage();
      if (!page) return;
      if (this.viewMode() === 'single') {
        const canvas = this.pdfCanvasRef?.nativeElement;
        if (canvas) {
          void this.engine.renderPageToCanvas(canvas, page, this.state(), this.zoom(), this.selectedElementId(), this.liveAnnotationPreview);
        }
        return;
      }
      const idx = this.activePageIndex();
      const canvas =
        this.mountedScrollCanvases.get(idx) ??
        this.scrollCanvasRefs?.toArray().find((ref) => Number(ref.nativeElement.dataset['pageIndex']) === idx)?.nativeElement;
      if (canvas) {
        void this.engine.renderPageToCanvas(canvas, page, this.state(), this.zoom(), this.selectedElementId(), this.liveAnnotationPreview);
      }
    });
  }

  onCanvasPointerMove(event: PointerEvent): void {
    if (!this.dragStart) return;
    const coords = this.toPageCoords(event);
    if (!coords) return;
    if (this.resizingText) {
      const dx = coords.x - this.dragStart.x;
      const dy = coords.y - this.dragStart.y;
      const nextW = Math.max(40, Math.round(this.resizingText.startWidth + dx));
      const nextH =
        this.resizingText.mode === 'corner'
          ? Math.max(20, Math.round(this.resizingText.startHeight + dy))
          : this.resizingText.startHeight;
      this.resizingText.changed = true;
      const targetId = this.resizingText.id;
      this.state.update((s) => ({
        ...s,
        textBlocks: s.textBlocks.map((b) =>
          b.id === targetId ? { ...b, width: nextW, height: nextH, edited: true } : b,
        ),
      }));
      this.syncEditingBlockWithState();
      this.scheduleDragRender();
      return;
    }
    if (this.resizingImage) {
      const dx = coords.x - this.dragStart.x;
      const dy = coords.y - this.dragStart.y;
      const h = this.resizingImage.handle;
      const minSize = 24;
      let nextX = this.resizingImage.startX;
      let nextY = this.resizingImage.startY;
      let nextW = this.resizingImage.startWidth;
      let nextH = this.resizingImage.startHeight;

      if (h === 'e' || h === 'ne' || h === 'se') {
        nextW = Math.max(minSize, Math.round(this.resizingImage.startWidth + dx));
      }
      if (h === 's' || h === 'se' || h === 'sw') {
        nextH = Math.max(minSize, Math.round(this.resizingImage.startHeight + dy));
      }
      if (h === 'w' || h === 'nw' || h === 'sw') {
        const rightEdge = this.resizingImage.startX + this.resizingImage.startWidth;
        nextW = Math.max(minSize, Math.round(this.resizingImage.startWidth - dx));
        nextX = Math.max(0, rightEdge - nextW);
      }
      if (h === 'n' || h === 'nw' || h === 'ne') {
        const bottomEdge = this.resizingImage.startY + this.resizingImage.startHeight;
        nextH = Math.max(minSize, Math.round(this.resizingImage.startHeight - dy));
        nextY = Math.max(0, bottomEdge - nextH);
      }

      this.resizingImage.changed = true;
      const targetId = this.resizingImage.id;
      this.state.update((s) => ({
        ...s,
        images: s.images.map((im) =>
          im.id === targetId ? { ...im, x: nextX, y: nextY, width: nextW, height: nextH } : im,
        ),
      }));
      this.scheduleDragRender();
      return;
    }
    if (this.draggingImage) {
      const dx = coords.x - this.dragStart.x;
      const dy = coords.y - this.dragStart.y;
      if (!this.draggingImage.moved && Math.hypot(dx, dy) > 2) {
        this.pushUndoSnapshot();
        this.draggingImage.moved = true;
      }
      if (this.draggingImage.moved) {
        const targetId = this.draggingImage.id;
        const nextX = Math.max(0, Math.round(this.draggingImage.startX + dx));
        const nextY = Math.max(0, Math.round(this.draggingImage.startY + dy));
        this.state.update((s) => ({
          ...s,
          images: s.images.map((im) =>
            im.id === targetId ? { ...im, x: nextX, y: nextY } : im,
          ),
        }));
        this.scheduleDragRender();
      }
      return;
    }
    if (this.resizingOverlay) {
      const dx = coords.x - this.dragStart.x;
      const dy = coords.y - this.dragStart.y;
      const minW = this.resizingOverlay.kind === 'media' ? 120 : 40;
      const minH = this.resizingOverlay.kind === 'media' ? 30 : 18;
      const nextW = Math.max(minW, Math.round(this.resizingOverlay.startWidth + dx));
      const nextH =
        this.resizingOverlay.mode === 'corner'
          ? Math.max(minH, Math.round(this.resizingOverlay.startHeight + dy))
          : this.resizingOverlay.startHeight;
      this.resizingOverlay.changed = true;
      const { kind, id } = this.resizingOverlay;
      this.state.update((s) => ({
        ...s,
        structural: {
          ...s.structural,
          links: kind === 'link' ? s.structural.links.map((l) => (l.id === id ? { ...l, width: nextW, height: nextH } : l)) : s.structural.links,
          media: kind === 'media' ? s.structural.media.map((m) => (m.id === id ? { ...m, width: nextW, height: nextH } : m)) : s.structural.media,
        },
      }));
      this.scheduleDragRender();
      return;
    }
    if (this.draggingOverlay) {
      const dx = coords.x - this.dragStart.x;
      const dy = coords.y - this.dragStart.y;
      if (!this.draggingOverlay.moved && Math.hypot(dx, dy) > 2) {
        this.pushUndoSnapshot();
        this.draggingOverlay.moved = true;
      }
      if (this.draggingOverlay.moved) {
        const { kind, id, startX, startY } = this.draggingOverlay;
        const nextX = Math.max(0, Math.round(startX + dx));
        const nextY = Math.max(0, Math.round(startY + dy));
        this.state.update((s) => ({
          ...s,
          structural: {
            ...s.structural,
            links: kind === 'link' ? s.structural.links.map((l) => (l.id === id ? { ...l, x: nextX, y: nextY } : l)) : s.structural.links,
            media: kind === 'media' ? s.structural.media.map((m) => (m.id === id ? { ...m, x: nextX, y: nextY } : m)) : s.structural.media,
          },
        }));
        this.scheduleDragRender();
      }
      return;
    }
    if (this.draggingAnnotation) {
      const dx = coords.x - this.dragStart.x;
      const dy = coords.y - this.dragStart.y;
      if (!this.draggingAnnotation.moved && Math.hypot(dx, dy) > 2) {
        this.pushUndoSnapshot();
        this.draggingAnnotation.moved = true;
      }
      if (this.draggingAnnotation.moved) {
        const { id, startX, startY, startPoints } = this.draggingAnnotation;
        const nextX = Math.max(0, Math.round(startX + dx));
        const nextY = Math.max(0, Math.round(startY + dy));
        const shiftX = nextX - startX;
        const shiftY = nextY - startY;
        this.state.update((s) => ({
          ...s,
          annotations: s.annotations.map((a) =>
            a.id === id
              ? {
                  ...a,
                  x: nextX,
                  y: nextY,
                  points: startPoints ? startPoints.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY })) : a.points,
                }
              : a,
          ),
        }));
        this.scheduleDragRender();
      }
      return;
    }
    if (this.activeTool() === 'draw') {
      this.freehandPoints.push(coords);
      if (this.liveAnnotationPreview) {
        this.liveAnnotationPreview = { ...this.liveAnnotationPreview, points: [...this.freehandPoints] };
      }
      this.scheduleDragRender();
      return;
    }
    if (this.activeTool() === 'highlight' && this.liveAnnotationPreview) {
      this.liveAnnotationPreview = {
        ...this.liveAnnotationPreview,
        x: Math.min(this.dragStart.x, coords.x),
        y: Math.min(this.dragStart.y, coords.y),
        width: Math.abs(coords.x - this.dragStart.x),
        height: Math.abs(coords.y - this.dragStart.y),
      };
      this.scheduleDragRender();
    }
  }

  onCanvasPointerUp(event: PointerEvent, pageIndex?: number): void {
    if (!this.dragStart) return;
    const start = this.dragStart;
    const draggedText = this.draggingTextId;
    const resizedText = this.resizingText;
    const draggedImg = this.draggingImage;
    const resizedImg = this.resizingImage;
    const draggedOverlay = this.draggingOverlay;
    const resizedOverlay = this.resizingOverlay;
    const draggedAnn = this.draggingAnnotation;
    this.dragStart = null;
    this.draggingTextId = null;
    this.resizingText = null;
    this.draggingImage = null;
    this.resizingImage = null;
    this.draggingOverlay = null;
    this.resizingOverlay = null;
    this.draggingAnnotation = null;
    this.liveAnnotationPreview = null;
    if (resizedText) {
      if (resizedText.changed) {
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }
    if (resizedImg) {
      if (resizedImg.changed) {
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }
    if (draggedImg) {
      if (draggedImg.moved) {
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }
    if (resizedOverlay) {
      if (resizedOverlay.changed) {
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }
    if (draggedOverlay) {
      if (draggedOverlay.moved) {
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }
    if (draggedAnn) {
      if (draggedAnn.moved) {
        this.markDirty();
        void this.renderCurrentPage(true);
      }
      return;
    }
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
        color: this.drawColor(),
        strokeWidth: this.drawStrokeWidth(),
        author: 'Usuario Weave',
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

    if (tool === 'highlight') {
      this.addAnnotation({
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: pageIdx,
        kind: 'highlight',
        x,
        y,
        width,
        height,
        color: this.highlightColor(),
        author: 'Usuario Weave',
        createdAt: new Date().toISOString(),
      });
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
      this.pushUndoSnapshot();
      this.state.update((s) => ({
        ...s,
        images: s.images.map((im) =>
          im.id === selected.id ? { ...im, dataUrl, mime: file.type || 'image/png' } : im,
        ),
      }));
    } else {
      const dims = await new Promise<{ width: number; height: number }>((resolve) => {
        const probe = new Image();
        probe.onload = () => {
          const maxW = 240;
          const nw = probe.naturalWidth || 180;
          const nh = probe.naturalHeight || 120;
          const scale = nw > maxW ? maxW / nw : 1;
          resolve({ width: Math.max(48, Math.round(nw * scale)), height: Math.max(48, Math.round(nh * scale)) });
        };
        probe.onerror = () => resolve({ width: 180, height: 120 });
        probe.src = dataUrl;
      });
      this.pushUndoSnapshot();
      const item: PdfImageOverlay = {
        id: `img-${crypto.randomUUID().slice(0, 6)}`,
        pageIndex: this.activePageIndex(),
        x: 72,
        y: 120,
        width: dims.width,
        height: dims.height,
        dataUrl,
        mime: file.type || 'image/png',
        cropTopPct: 0,
        cropRightPct: 0,
        cropBottomPct: 0,
        cropLeftPct: 0,
        layer: 'front',
        opacity: 1,
        rotationDeg: 0,
      };
      this.state.update((s) => ({ ...s, images: [...s.images, item] }));
      this.selectedElementId.set(item.id);
      this.editingTextBlock.set(null);
      this.activeTool.set('select');
      this.sidePanelMode.set('inspector');
    }
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  updateSelectedImage(patch: Partial<PdfImageOverlay>): void {
    const img = this.selectedImage();
    if (!img) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      images: s.images.map((im) => (im.id === img.id ? { ...im, ...patch } : im)),
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  alignSelectedImage(align: 'left' | 'center' | 'right'): void {
    const img = this.selectedImage();
    const page = this.activePage();
    if (!img || !page) return;
    const margin = 36;
    const nextX =
      align === 'left'
        ? margin
        : align === 'right'
          ? Math.max(margin, Math.round(page.widthPt - img.width - margin))
          : Math.max(0, Math.round((page.widthPt - img.width) / 2));
    this.updateSelectedImage({ x: nextX });
  }

  deleteSelectedImage(): void {
    const img = this.selectedImage();
    if (!img) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      images:
        img.originX !== undefined
          ? s.images.map((im) => (im.id === img.id ? { ...im, deleted: true } : im))
          : s.images.filter((im) => im.id !== img.id),
    }));
    this.selectedElementId.set(null);
    this.markDirty();
    void this.renderCurrentPage(true);
    this.notify(this.txt('Imagen eliminada.', 'Image deleted.'));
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
    void this.renderCurrentPage(true);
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
    if (!url || !url.trim()) return;
    this.insertLinkItem(url.trim(), url.trim(), 'text');
  }

  confirmAddLink(): void {
    const rawUrl = this.linkDraftUrl().trim();
    if (!rawUrl || rawUrl === 'https://') {
      this.notify('Ingresa una URL válida.');
      return;
    }
    const url = /^https?:\/\/|^mailto:/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const label = this.linkDraftLabel().trim() || url;
    this.insertLinkItem(url, label, this.linkDraftStyle());
    this.closeRibbonMenu();
  }

  private insertLinkItem(url: string, label: string, style: 'text' | 'area'): void {
    this.pushUndoSnapshot();
    const approxWidth = Math.max(100, Math.min(340, Math.round(label.length * 7.2) + 16));
    const item: PdfLinkItem = {
      id: `lnk-${crypto.randomUUID().slice(0, 6)}`,
      pageIndex: this.activePageIndex(),
      x: 72,
      y: 100,
      width: approxWidth,
      height: 24,
      url,
      label,
      style,
      fontSize: 12,
    };
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        links: [...s.structural.links, item],
      },
    }));
    this.selectedElementId.set(item.id);
    this.editingTextBlock.set(null);
    this.activeTool.set('select');
    this.sidePanelMode.set('inspector');
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  updateSelectedLink(patch: Partial<PdfLinkItem>): void {
    const lnk = this.selectedLink();
    if (!lnk) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        links: s.structural.links.map((l) => (l.id === lnk.id ? { ...l, ...patch } : l)),
      },
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  deleteSelectedLink(): void {
    const lnk = this.selectedLink();
    if (!lnk) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        links:
          lnk.originX !== undefined
            ? s.structural.links.map((l) => (l.id === lnk.id ? { ...l, deleted: true } : l))
            : s.structural.links.filter((l) => l.id !== lnk.id),
      },
    }));
    this.selectedElementId.set(null);
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  openLinkUrl(url: string): void {
    const clean = (url || '').trim();
    if (!clean) return;
    const normalized = /^https?:\/\/|^mailto:/i.test(clean) ? clean : `https://${clean}`;
    window.open(normalized, '_blank', 'noopener,noreferrer');
  }

  getUserLinksForPage(pageIndex: number): PdfLinkItem[] {
    return this.state().structural.links.filter((l) => l.pageIndex === pageIndex && !l.deleted);
  }

  getUserMediaForPage(pageIndex: number): PdfMediaItem[] {
    return this.state().structural.media.filter((m) => m.pageIndex === pageIndex && !m.deleted);
  }

  addMultimediaToPage(kind: 'audio' | 'video'): void {
    void this.uploadMediaFile(kind, false);
  }

  confirmAddMediaFromUrl(kind: 'audio' | 'video'): void {
    const rawUrl = this.mediaDraftUrl().trim();
    if (!rawUrl) {
      this.notify('Ingresa una URL o selecciona un archivo.');
      return;
    }
    const url = /^https?:\/\/|^data:/i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    const title = this.mediaDraftTitle().trim() || (kind === 'audio' ? 'Nota de voz' : 'Video');
    const ytMatch = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{6,})/);
    const posterDataUrl = kind === 'video' && ytMatch?.[1] ? `https://i.ytimg.com/vi/${ytMatch[1]}/hqdefault.jpg` : undefined;
    const id = this.insertMediaItem({ kind, title, url, sourceType: 'url', posterDataUrl });
    if (kind === 'video' && !posterDataUrl && this.isDirectPlayableUrl(url)) {
      void this.captureVideoPosterFrame(url).then((frame) => {
        if (frame) this.patchMediaPoster(id, frame);
      });
    }
    this.closeRibbonMenu();
  }

  async uploadMediaFile(kind: 'audio' | 'video', replaceSelected = false): Promise<void> {
    const accept = kind === 'audio' ? 'audio/*' : 'video/*';
    const file = await this.pickFile(accept);
    if (!file) return;
    const blobUrl = URL.createObjectURL(file);
    const posterDataUrl = kind === 'video' ? await this.captureVideoPosterFrame(blobUrl) : undefined;
    const selected = replaceSelected ? this.selectedMedia() : null;
    let targetId: string;
    if (selected) {
      targetId = selected.id;
      const prevBlob = this.mediaObjectUrls.get(selected.id);
      if (prevBlob) URL.revokeObjectURL(prevBlob);
      this.mediaObjectUrls.set(selected.id, blobUrl);
      this.updateSelectedMedia({
        url: blobUrl,
        mime: file.type,
        sourceType: 'file',
        title: selected.title || file.name,
        posterDataUrl,
      });
      if (this.playingMedia()?.id === selected.id) {
        this.playingMedia.set({ ...selected, url: blobUrl, mime: file.type, sourceType: 'file', posterDataUrl });
      }
    } else {
      const title = this.mediaDraftTitle().trim() || file.name.replace(/\.[^.]+$/, '');
      targetId = this.insertMediaItem({ kind, title, url: blobUrl, mime: file.type, sourceType: 'file', posterDataUrl });
      this.mediaObjectUrls.set(targetId, blobUrl);
      this.closeRibbonMenu();
    }

    // Sube el archivo a la nube de Weave en segundo plano para no incrustar el binario en el PDF
    void this.syncMediaFileToCloud(targetId, file);
  }

  private async syncMediaFileToCloud(mediaId: string, file: File): Promise<void> {
    try {
      const noteId = this.note && !this.notesService.isLocalNoteId(this.note._id) ? this.note._id : undefined;
      const res = await firstValueFrom(this.notesService.uploadAsset(file, noteId));
      if (!res?.url) return;
      const fullCloudUrl = /^https?:\/\//i.test(res.url)
        ? res.url
        : environment.serverBaseUrl
          ? `${environment.serverBaseUrl}${res.url}`
          : res.url;
      this.state.update((s) => ({
        ...s,
        structural: {
          ...s.structural,
          media: s.structural.media.map((m) =>
            m.id === mediaId ? { ...m, url: fullCloudUrl, sourceType: 'url', mime: res.mimeType || m.mime } : m,
          ),
        },
      }));
      this.markDirty();
      this.notify(this.txt('Multimedia guardado en la nube.', 'Media saved to cloud.'));
    } catch {
      // Si está sin conexión o sin sesión, sigue funcionando localmente con el blobUrl actual
    }
  }

  private patchMediaPoster(id: string, posterDataUrl: string): void {
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        media: s.structural.media.map((m) => (m.id === id ? { ...m, posterDataUrl } : m)),
      },
    }));
    void this.renderCurrentPage(true);
  }

  private captureVideoPosterFrame(videoUrl: string): Promise<string | undefined> {
    if (typeof document === 'undefined') return Promise.resolve(undefined);
    return new Promise((resolve) => {
      const video = document.createElement('video');
      let settled = false;
      const done = (result?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        video.pause();
        video.removeAttribute('src');
        video.load();
        resolve(result);
      };
      const timer = setTimeout(() => done(undefined), 3500);
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      if (/^https?:\/\//i.test(videoUrl)) {
        video.crossOrigin = 'anonymous';
      }
      const capture = () => {
        try {
          const vw = video.videoWidth || 320;
          const vh = video.videoHeight || 180;
          const scale = Math.min(1, 640 / Math.max(1, vw));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(160, Math.round(vw * scale));
          canvas.height = Math.max(90, Math.round(vh * scale));
          const ctx = canvas.getContext('2d');
          if (!ctx) return done(undefined);
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          done(canvas.toDataURL('image/jpeg', 0.8));
        } catch {
          done(undefined);
        }
      };
      video.addEventListener('loadeddata', () => {
        if (Number.isFinite(video.duration) && video.duration > 0.6) {
          video.currentTime = Math.min(0.5, video.duration * 0.15);
        } else {
          capture();
        }
      }, { once: true });
      video.addEventListener('seeked', capture, { once: true });
      video.addEventListener('error', () => done(undefined), { once: true });
      video.src = videoUrl;
      video.load();
    });
  }

  private insertMediaItem(opts: {
    kind: 'audio' | 'video';
    title: string;
    url: string;
    mime?: string;
    sourceType: 'file' | 'url';
    posterDataUrl?: string;
  }): string {
    this.pushUndoSnapshot();
    const item: PdfMediaItem = {
      id: `med-${crypto.randomUUID().slice(0, 6)}`,
      pageIndex: this.activePageIndex(),
      x: 72,
      y: 140,
      width: opts.kind === 'video' ? 320 : 240,
      height: opts.kind === 'video' ? 180 : 44,
      kind: opts.kind,
      title: opts.title,
      url: opts.url,
      mime: opts.mime,
      sourceType: opts.sourceType,
      posterDataUrl: opts.posterDataUrl,
    };
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        media: [...s.structural.media, item],
      },
    }));
    this.selectedElementId.set(item.id);
    this.editingTextBlock.set(null);
    this.activeTool.set('select');
    this.sidePanelMode.set('inspector');
    this.markDirty();
    void this.renderCurrentPage(true);
    return item.id;
  }

  updateSelectedMedia(patch: Partial<PdfMediaItem>): void {
    const media = this.selectedMedia();
    if (!media) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        media: s.structural.media.map((m) => (m.id === media.id ? { ...m, ...patch } : m)),
      },
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  deleteSelectedMedia(): void {
    const media = this.selectedMedia();
    if (!media) return;
    this.pushUndoSnapshot();
    if (this.playingMedia()?.id === media.id) {
      this.playingMedia.set(null);
    }
    this.state.update((s) => ({
      ...s,
      structural: {
        ...s.structural,
        media:
          media.originX !== undefined
            ? s.structural.media.map((m) => (m.id === media.id ? { ...m, deleted: true } : m))
            : s.structural.media.filter((m) => m.id !== media.id),
      },
    }));
    this.selectedElementId.set(null);
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  playMediaItem(item: PdfMediaItem): void {
    if (!item.url) {
      this.notify('Este elemento multimedia no tiene archivo ni URL asignada.');
      return;
    }
    // Asegura un alto mínimo visible si el usuario tenía una caja muy delgada de video
    if (item.kind === 'video' && (item.height || 0) < 90) {
      this.state.update((s) => ({
        ...s,
        structural: {
          ...s.structural,
          media: s.structural.media.map((m) => (m.id === item.id ? { ...m, height: 180, width: Math.max(240, m.width || 320) } : m)),
        },
      }));
      const updated = this.state().structural.media.find((m) => m.id === item.id);
      this.playingMedia.set(updated ?? item);
      void this.renderCurrentPage(true);
      return;
    }
    this.playingMedia.set(item);
  }

  isDirectPlayableUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('data:') || url.startsWith('blob:')) return true;
    return /\.(mp3|wav|ogg|m4a|aac|flac|mp4|webm|mov|ogv)(\?.*)?$/i.test(url);
  }

  private resolvePlayableBlobOrUrl(item: PdfMediaItem): string | null {
    const cached = this.mediaObjectUrls.get(item.id);
    if (cached) return cached;
    if (!item.url) return null;
    if (item.url.startsWith('blob:')) return item.url;
    if (item.url.startsWith('data:')) {
      try {
        const [header, b64] = item.url.split(',');
        const mimeMatch = header.match(/data:([^;]+)/);
        const mime = item.mime || mimeMatch?.[1] || (item.kind === 'audio' ? 'audio/mpeg' : 'video/mp4');
        const bin = atob(b64 || '');
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
        this.mediaObjectUrls.set(item.id, blobUrl);
        return blobUrl;
      } catch {
        return item.url;
      }
    }
    if (
      this.isDirectPlayableUrl(item.url) ||
      item.mime?.startsWith('video/') ||
      item.mime?.startsWith('audio/') ||
      item.url.includes('/uploads/') ||
      item.url.includes('/assets/')
    ) {
      return item.url;
    }
    return null;
  }

  private toEmbedUrl(rawUrl: string): string | null {
    const url = (rawUrl || '').trim();
    if (!url) return null;
    const ytMatch =
      url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/|youtube\.com\/embed\/)([A-Za-z0-9_-]{6,})/) ||
      null;
    if (ytMatch?.[1]) {
      return `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1`;
    }
    const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (vimeoMatch?.[1]) {
      return `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`;
    }
    const driveMatch = url.match(/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/);
    if (driveMatch?.[1]) {
      return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
    }
    return null;
  }

  // --- Módulo 2: Organización de páginas y Bates ---
  getPageDisplayWidth(p: PdfPageMeta | null | undefined): number {
    if (!p) return 595;
    const c = p.cropMarginsPt;
    return Math.max(120, p.widthPt - (c?.left || 0) - (c?.right || 0));
  }

  getPageDisplayHeight(p: PdfPageMeta | null | undefined): number {
    if (!p) return 842;
    const c = p.cropMarginsPt;
    return Math.max(120, p.heightPt - (c?.top || 0) - (c?.bottom || 0));
  }

  private async getWorkingPdfBytes(): Promise<Uint8Array> {
    const source = await this.getSourcePdfBytes();
    if (!this.hasUnsavedChanges()) return source;
    return this.pdfService.savePdfWithEdits(source, this.state(), this.engine);
  }

  private remapPageOverlays(s: PdfDocumentState, indexMap: Map<number, number>): PdfDocumentState {
    const remap = <T extends { pageIndex: number }>(items: T[]): T[] =>
      items
        .filter((item) => indexMap.has(item.pageIndex))
        .map((item) => ({ ...item, pageIndex: indexMap.get(item.pageIndex)! }));
    return {
      ...s,
      textBlocks: remap(s.textBlocks),
      images: remap(s.images),
      annotations: remap(s.annotations),
      structural: {
        ...s.structural,
        links: remap(s.structural.links),
        media: remap(s.structural.media),
      },
    };
  }

  private parsePageRanges(raw: string, totalPages: number): number[] {
    const result: number[] = [];
    const seen = new Set<number>();
    for (const part of (raw || '').split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const rangeMatch = trimmed.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        const a = Math.max(1, Math.min(totalPages, Number(rangeMatch[1])));
        const b = Math.max(1, Math.min(totalPages, Number(rangeMatch[2])));
        const step = a <= b ? 1 : -1;
        for (let n = a; step > 0 ? n <= b : n >= b; n += step) {
          if (!seen.has(n - 1)) {
            seen.add(n - 1);
            result.push(n - 1);
          }
        }
      } else {
        const single = Number.parseInt(trimmed, 10);
        if (Number.isFinite(single) && single >= 1 && single <= totalPages && !seen.has(single - 1)) {
          seen.add(single - 1);
          result.push(single - 1);
        }
      }
    }
    return result;
  }

  rotateCurrentPage(deltaDeg: 90 | -90): void {
    const idx = this.activePageIndex();
    const targetPage = this.state().pages[idx];
    if (!targetPage) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      pages: s.pages.map((p) =>
        p.pageIndex === idx
          ? {
              ...p,
              widthPt: p.heightPt,
              heightPt: p.widthPt,
              rotationDeg: (((p.rotationDeg + deltaDeg) % 360 + 360) % 360) as 0 | 90 | 180 | 270,
            }
          : p,
      ),
    }));
    this.thumbnails.update((prev) => {
      const next = { ...prev };
      delete next[targetPage.id];
      return next;
    });
    this.pageTextSpans.update((prev) => {
      const next = { ...prev };
      delete next[idx];
      return next;
    });
    this.markDirty();
    void this.renderCurrentPage(true);
    void this.generateVisibleThumbnails(idx);
  }

  cropCurrentPageMargins(marginPt = 18): void {
    const idx = this.activePageIndex();
    this.pushUndoSnapshot();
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
    void this.renderCurrentPage(true);
  }

  updatePageCropMargin(side: 'top' | 'right' | 'bottom' | 'left', value: number): void {
    const idx = this.activePageIndex();
    const clamped = Math.max(0, Math.min(250, Math.round(Number(value) || 0)));
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      pages: s.pages.map((p) =>
        p.pageIndex === idx
          ? { ...p, cropMarginsPt: { ...p.cropMarginsPt, [side]: clamped } }
          : p,
      ),
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  resetCurrentPageCrop(): void {
    const idx = this.activePageIndex();
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      pages: s.pages.map((p) =>
        p.pageIndex === idx ? { ...p, cropMarginsPt: { top: 0, right: 0, bottom: 0, left: 0 } } : p,
      ),
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  async addBlankPage(): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    try {
      const curIdx = this.activePageIndex();
      const curPage = this.activePage();
      const working = await this.getWorkingPdfBytes();
      const updated = await this.pdfService.addBlankPageAfter(
        working,
        curIdx,
        curPage?.widthPt || 612,
        curPage?.heightPt || 792,
      );
      await this.reloadFromBytes(updated, curIdx + 1);
      this.notify(this.txt('Página en blanco agregada.', 'Blank page added.'));
    } finally {
      this.isBusy.set(false);
    }
  }

  async duplicateCurrentPage(): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    try {
      const curIdx = this.activePageIndex();
      const working = await this.getWorkingPdfBytes();
      const updated = await this.pdfService.duplicatePageAt(working, curIdx);
      await this.reloadFromBytes(updated, curIdx + 1);
      this.notify(this.txt(`Página ${curIdx + 1} duplicada.`, `Page ${curIdx + 1} duplicated.`));
    } finally {
      this.isBusy.set(false);
    }
  }

  deleteCurrentPage(): void {
    if (this.state().pages.length <= 1) {
      this.notify('El PDF debe tener al menos una página.');
      return;
    }
    const idx = this.activePageIndex();
    this.pushUndoSnapshot();
    const indexMap = new Map<number, number>();
    let nextIdx = 0;
    for (const p of this.state().pages) {
      if (p.pageIndex !== idx) {
        indexMap.set(p.pageIndex, nextIdx++);
      }
    }
    this.state.update((s) => {
      const remapped = this.remapPageOverlays(s, indexMap);
      return {
        ...remapped,
        pages: s.pages.filter((p) => p.pageIndex !== idx).map((p, i) => ({ ...p, pageIndex: i })),
      };
    });
    const clamped = Math.max(0, idx - 1);
    this.activePageIndex.set(clamped);
    this.pageInputText.set(String(clamped + 1));
    this.markDirty();
    void this.renderCurrentPage(true);
    void this.generateVisibleThumbnails(clamped);
  }

  onThumbDragStart(index: number): void {
    this.draggedThumbIndex = index;
  }

  onThumbDrop(targetIndex: number): void {
    const from = this.draggedThumbIndex;
    this.draggedThumbIndex = null;
    if (from === null || from === targetIndex) return;
    this.pushUndoSnapshot();
    this.state.update((s) => {
      const copy = [...s.pages];
      const [moved] = copy.splice(from, 1);
      copy.splice(targetIndex, 0, moved);
      const indexMap = new Map<number, number>();
      copy.forEach((p, newIdx) => indexMap.set(p.pageIndex, newIdx));
      const remapped = this.remapPageOverlays(s, indexMap);
      return { ...remapped, pages: copy.map((p, i) => ({ ...p, pageIndex: i })) };
    });
    this.activePageIndex.set(targetIndex);
    this.pageInputText.set(String(targetIndex + 1));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  async mergeAnotherPdf(): Promise<void> {
    const file = await this.pickFile('.pdf,application/pdf');
    if (!file) return;
    this.isBusy.set(true);
    try {
      const other = new Uint8Array(await file.arrayBuffer());
      const working = await this.getWorkingPdfBytes();
      const merged = await this.pdfService.mergePdfFiles([working, other]);
      await this.reloadFromBytes(merged, this.activePageIndex());
      this.notify(`Combinado con "${file.name}".`);
    } finally {
      this.isBusy.set(false);
    }
  }

  async splitPdfHere(): Promise<void> {
    if (this.state().pages.length < 2) {
      this.notify('Se necesitan al menos 2 páginas para dividir.');
      return;
    }
    const working = await this.getWorkingPdfBytes();
    const [a, b] = await this.pdfService.splitPdfAtPage(working, this.activePageIndex() + 1);
    this.downloadBytes(a, `${this.state().title}_parte1.pdf`, 'application/pdf');
    this.downloadBytes(b, `${this.state().title}_parte2.pdf`, 'application/pdf');
    this.closeRibbonMenu();
    this.notify('Documento dividido y descargado en 2 archivos.');
  }

  async splitPdfByRange(): Promise<void> {
    const total = this.state().pages.length;
    if (total < 2) {
      this.notify('Se necesitan al menos 2 páginas para dividir.');
      return;
    }
    const raw = this.splitRangeInput().trim();
    const segments = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!segments.length) {
      this.notify('Ingresa un rango válido, por ejemplo: 1-3 o 1-2, 3-5.');
      return;
    }
    const working = await this.getWorkingPdfBytes();
    if (segments.length === 1) {
      const picked = this.parsePageRanges(segments[0], total);
      if (!picked.length || picked.length >= total) {
        this.notify('El rango debe seleccionar entre 1 y el total menos 1 páginas.');
        return;
      }
      const pickedSet = new Set(picked);
      const rest = Array.from({ length: total }, (_, i) => i).filter((i) => !pickedSet.has(i));
      const [partA, partB] = await Promise.all([
        this.pdfService.extractPages(working, picked),
        this.pdfService.extractPages(working, rest),
      ]);
      this.downloadBytes(partA, `${this.state().title}_parte1.pdf`, 'application/pdf');
      this.downloadBytes(partB, `${this.state().title}_parte2.pdf`, 'application/pdf');
      this.closeRibbonMenu();
      this.notify(`Dividido en 2 archivos (${picked.length} y ${rest.length} págs.).`);
      return;
    }

    let exported = 0;
    for (let i = 0; i < segments.length; i++) {
      const indices = this.parsePageRanges(segments[i], total);
      if (!indices.length) continue;
      const part = await this.pdfService.extractPages(working, indices);
      this.downloadBytes(part, `${this.state().title}_parte${i + 1}.pdf`, 'application/pdf');
      exported++;
    }
    this.closeRibbonMenu();
    this.notify(exported ? `Documento dividido en ${exported} archivo(s).` : 'No se encontraron páginas válidas en el rango.');
  }

  async extractCurrentPage(): Promise<void> {
    const working = await this.getWorkingPdfBytes();
    const out = await this.pdfService.extractPages(working, [this.activePageIndex()]);
    this.downloadBytes(out, `${this.state().title}_pag_${this.activePageIndex() + 1}.pdf`, 'application/pdf');
    this.closeRibbonMenu();
    this.notify(`Página ${this.activePageIndex() + 1} extraída.`);
  }

  async extractPagesByRange(): Promise<void> {
    const total = this.state().pages.length;
    const indices = this.parsePageRanges(this.extractRangeInput(), total);
    if (!indices.length) {
      this.notify(`Ingresa páginas válidas entre 1 y ${total} (ej. 1-3, 5).`);
      return;
    }
    const working = await this.getWorkingPdfBytes();
    const out = await this.pdfService.extractPages(working, indices);
    const suffix = indices.length === 1 ? `pag_${indices[0] + 1}` : `pags_${indices.length}`;
    this.downloadBytes(out, `${this.state().title}_${suffix}.pdf`, 'application/pdf');
    this.closeRibbonMenu();
    this.notify(`Se extrajeron ${indices.length} página(s).`);
  }

  toggleBates(enabled: boolean): void {
    this.state.update((s) => ({ ...s, bates: { ...s.bates, enabled } }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  updateBates(patch: Partial<PdfDocumentState['bates']>): void {
    this.state.update((s) => ({ ...s, bates: { ...s.bates, ...patch } }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  // --- Módulo 3: Revisión y Comparación ---
  private addAnnotation(item: PdfAnnotationItem): void {
    this.pushUndoSnapshot();
    this.state.update((s) => ({ ...s, annotations: [...s.annotations, item] }));
    this.selectedElementId.set(item.id);
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  updateSelectedAnnotation(patch: Partial<PdfAnnotationItem>): void {
    const ann = this.selectedAnnotation();
    if (!ann) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      annotations: s.annotations.map((a) => (a.id === ann.id ? { ...a, ...patch } : a)),
    }));
    this.markDirty();
    void this.renderCurrentPage(true);
  }

  deleteSelectedAnnotation(): void {
    const ann = this.selectedAnnotation();
    if (!ann) return;
    this.pushUndoSnapshot();
    this.state.update((s) => ({
      ...s,
      annotations:
        ann.originX !== undefined
          ? s.annotations.map((a) => (a.id === ann.id ? { ...a, deleted: true } : a))
          : s.annotations.filter((a) => a.id !== ann.id),
    }));
    this.selectedElementId.set(null);
    this.markDirty();
    void this.renderCurrentPage(true);
    this.notify(this.txt('Anotación eliminada.', 'Annotation deleted.'));
  }

  async compareWithPdfFile(): Promise<void> {
    const file = await this.pickFile('.pdf,application/pdf');
    if (!file) return;
    const other = new Uint8Array(await file.arrayBuffer());
    const working = await this.getWorkingPdfBytes();
    const diffs = await this.pdfService.comparePdfBytes(working, other, this.engine);
    this.comparisonDiffs.set(diffs);
    this.sidePanelMode.set('compare');
    this.notify(diffs.length ? `Se detectaron ${diffs.length} diferencia(s).` : 'Los documentos son idénticos.');
  }

  // --- Módulo 4: Conversión y Compresión ---
  async exportConverted(format: 'docx' | 'html' | 'png'): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    this.notify(`Generando y descargando ${format.toUpperCase()}…`, false);
    try {
      const baseName = this.state().title || 'documento';
      if (format === 'docx') {
        const bytes = await this.pdfService.exportToDocxBytes(this.state(), this.engine);
        this.downloadBytes(bytes, `${baseName}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      } else if (format === 'html') {
        const html = await this.pdfService.exportToHtmlString(this.state(), this.engine, (page, total) => {
          this.notify(`Exportando página ${page} de ${total} a HTML…`, false);
        });
        this.downloadBytes(new TextEncoder().encode(html), `${baseName}.html`, 'text/html;charset=utf-8');
      } else {
        const page = this.activePage();
        if (page) {
          const png = await this.engine.rasterizePageToPngBytes(page, this.state(), 2);
          this.downloadBytes(png, `${baseName}_pag_${page.pageIndex + 1}.png`, 'image/png');
        }
      }
      this.notify(`Descargando "${baseName}.${format}"…`);
    } finally {
      this.isBusy.set(false);
    }
  }

  async createPdfFromAnyFile(): Promise<void> {
    if (this.isBusy()) return;
    const file = await this.pickFile('.txt,.md,.html,.png,.jpg,.jpeg,.pdf');
    if (!file) return;
    this.isBusy.set(true);
    try {
      const bytes = await this.pdfService.createPdfFromFile(file);
      await this.reloadFromBytes(bytes);
      this.notify(`PDF generado desde "${file.name}".`);
    } finally {
      this.isBusy.set(false);
    }
  }

  async compressDocument(): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    this.notify('Comprimiendo PDF…', false);
    try {
      const working = await this.getWorkingPdfBytes();
      const beforeKb = Math.round(working.byteLength / 1024);
      const compressed = await this.pdfService.compressPdf(this.state(), this.engine, this.compressionQuality());
      const afterKb = Math.round(compressed.byteLength / 1024);
      if (compressed.byteLength >= working.byteLength) {
        this.notify(`El PDF ya está optimizado (${beforeKb} KB). Prueba con una calidad menor para reducir más.`);
        return;
      }
      await this.reloadFromBytes(compressed, this.activePageIndex());
      this.notify(`PDF comprimido: ${beforeKb} KB → ${afterKb} KB.`);
    } finally {
      this.isBusy.set(false);
    }
  }

  // --- Guardado Local (Ctrl+S) / Workspace ---
  async downloadPdf(): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    this.notify('Generando y descargando PDF…', false);
    try {
      const source = await this.getSourcePdfBytes();
      const outBytes = await this.pdfService.savePdfWithEdits(source, this.state(), this.engine);
      const rawName = (this.state().title || 'documento').trim();
      const fileName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;
      this.downloadBytes(outBytes, fileName, 'application/pdf');
      this.notify(`Descargando "${fileName}"…`);
    } catch (err) {
      this.notify(`Error al descargar PDF: ${err instanceof Error ? err.message : 'desconocido'}`);
    } finally {
      this.isBusy.set(false);
    }
  }

  async saveDocument(): Promise<void> {
    if (this.isBusy()) return;
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }
    this.autoSavePending = false;
    this.isBusy.set(true);
    try {
      const source = await this.getSourcePdfBytes();
      const outBytes = await this.pdfService.savePdfWithEdits(source, this.state(), this.engine);
      const reg = this.localFiles.get(this.note._id);
      if (reg) {
        this.notesService.saveStatus.set('saving');
        const res = await this.localFiles.writeLocalBytes(this.note._id, outBytes, 'application/pdf');
        if (res.mode === 'cancelled') {
          this.notesService.saveStatus.set('unsaved');
          return;
        }
        this.currentPdfBytes = reg.filePath && this.localFiles.isTauri() ? new Uint8Array(0) : outBytes;
        this.hasUnsavedChanges.set(false);
        this.localFiles.markDirty(this.note._id, false);
        this.notesService.saveStatus.set('saved');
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
        this.notesService.saveCurrentNote();
        this.notify('Documento PDF guardado en Workspace.');
      }
    } catch (err) {
      this.notify(`Error al guardar: ${err instanceof Error ? err.message : 'desconocido'}`);
    } finally {
      this.isBusy.set(false);
    }
  }

  private async reloadFromBytes(bytes: Uint8Array, targetPageIndex = 0): Promise<void> {
    this.currentPdfBytes = bytes;
    const loaded = await this.engine.loadDocument(bytes.slice());
    const embedded = await this.engine.extractWeaveEmbeddedState();
    this.state.update((s) => ({
      ...s,
      ...(embedded ?? {}),
      structural: {
        ...s.structural,
        ...(embedded?.structural ?? {}),
      },
      bates: {
        ...s.bates,
        ...(embedded?.bates ?? {}),
      },
      images: embedded?.images ?? [],
      annotations: embedded?.annotations ?? [],
      pages: loaded.pages,
      textBlocks: loaded.textBlocks,
    }));
    const clamped = Math.max(0, Math.min(Math.max(0, loaded.pages.length - 1), targetPageIndex));
    this.activePageIndex.set(clamped);
    this.pageInputText.set(String(clamped + 1));
    this.thumbnails.set({});
    this.outlineItems.set([]);
    this.pageTextSpans.set({});
    this.pageLinks.set({});
    this.searchMatches.set([]);
    this.activeSearchMatchIndex.set(-1);
    this.markDirty();
    await this.renderCurrentPage(true);
    void this.generateVisibleThumbnails(clamped);
    void this.loadOutline();
  }

  private markDirty(): void {
    this.hasUnsavedChanges.set(true);
    this.localFiles.markDirty(this.note._id, true);
    if (this.activeNoteId) {
      this.persistSessionDraft(this.activeNoteId);
    }
    if (this.note?._id) {
      this.notesService.saveStatus.set('unsaved');
      if (!this.localFiles.get(this.note._id)) {
        this.scheduleCloudAutoSave();
      }
    }
  }

  private scheduleCloudAutoSave(): void {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
    }
    const targetNoteId = this.note?._id;
    if (!targetNoteId || this.localFiles.get(targetNoteId)) return;
    this.autoSaveTimer = setTimeout(() => {
      this.autoSaveTimer = null;
      void this.performCloudAutoSave(targetNoteId);
    }, 1500);
  }

  private flushCloudAutoSave(targetNoteId: string): void {
    if (!this.autoSaveTimer) return;
    clearTimeout(this.autoSaveTimer);
    this.autoSaveTimer = null;
    if (this.localFiles.get(targetNoteId)) return;
    if (this.currentPdfBytes.byteLength > 0) {
      this.notesService.updateDocData(
        { ...this.state(), pdfBase64: uint8ToBase64(this.currentPdfBytes) },
        targetNoteId,
      );
      this.hasUnsavedChanges.set(false);
      this.sessionCache.markSaved(targetNoteId, this.cloneState(this.state()));
    }
  }

  private async performCloudAutoSave(targetNoteId: string): Promise<void> {
    if (this.localFiles.get(targetNoteId)) return;
    if (this.autoSaveInFlight) {
      this.autoSavePending = true;
      return;
    }
    this.autoSaveInFlight = true;
    try {
      const snapshotState = this.cloneState(this.state());
      const source = await this.getSourcePdfBytes();
      const outBytes = await this.pdfService.savePdfWithEdits(source, snapshotState, this.engine);
      if (this.activeNoteId !== targetNoteId) return;
      this.currentPdfBytes = outBytes;
      this.notesService.updateDocData(
        { ...snapshotState, pdfBase64: uint8ToBase64(outBytes) },
        targetNoteId,
      );
      if (!this.autoSavePending && !this.autoSaveTimer) {
        this.hasUnsavedChanges.set(false);
        this.sessionCache.markSaved(targetNoteId, snapshotState);
      }
    } catch {
      if (this.activeNoteId === targetNoteId) {
        this.notesService.saveStatus.set('unsaved');
      }
    } finally {
      this.autoSaveInFlight = false;
      if (this.autoSavePending && this.activeNoteId === targetNoteId) {
        this.autoSavePending = false;
        this.scheduleCloudAutoSave();
      }
    }
  }

  private notify(msg: string, autoHide = true): void {
    this.statusMessage.set(msg);
    if (this.statusHideTimer) {
      clearTimeout(this.statusHideTimer);
      this.statusHideTimer = null;
    }
    if (autoHide && msg) {
      this.statusHideTimer = setTimeout(() => {
        if (!this.isBusy()) {
          this.statusMessage.set('');
        }
        this.statusHideTimer = null;
      }, 3600);
    }
  }

  private pickFile(accept: string): Promise<File | null> {
    return openFilePicker(accept);
  }

  private downloadBytes(bytes: Uint8Array, fileName: string, mime: string): void {
    triggerDownloadBytes(bytes, fileName, mime);
  }
}
