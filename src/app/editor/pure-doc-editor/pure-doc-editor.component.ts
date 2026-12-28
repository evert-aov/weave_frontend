import { LucideDynamicIcon, provideLucideIcons } from '../../shared/components/ng-lucide-icon.directive';
import { aiTableFields, aiTableInsertionFields, applyAiTableEdits } from './utils/ai-table-edit';
import {
  WORD_CONTROL_TARGET, applyWordControlPayload, wordControlField, type WordControlHost, } from './utils/ai-word-control';
import { WordCanvasEditorComponent } from './components/word-canvas-editor/word-canvas-editor.component';
import type { CanvasHistoryMeta } from './engine/canvas-edit-session';
import type { DocumentSelection } from './engine/document-model';
import { HybridPageDirective } from './engine/hybrid-page.directive';
import { styleTableElement } from './utils/table-styling-dom';
import { DEFAULT_TABLE_STYLE, normalizeTableStyle } from './utils/table-styling';
import { ProofreadingDirective } from '../../shared/directives/proofreading.directive';
import { ProofreadingControlComponent } from '../../shared/components/proofreading-control/proofreading-control.component';
import { WordTocController } from './controllers/word-toc.controller';
import { WordAcademicController } from './controllers/word-academic.controller';
import type { BibliographicSource } from './models/academic.model';
import type { AcademicSection } from './models/academic-sections.model';
import { WordAcademicPanelComponent } from './components/word-academic-panel/word-academic-panel.component';
import { WordCommentsPanelComponent } from './components/word-comments-panel/word-comments-panel.component';
import { WordInteractiveRulerComponent } from './components/word-interactive-ruler/word-interactive-ruler.component';
import { WordImagesController } from './controllers/word-images.controller';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { AuthService } from '../../core/services/auth.service';
import { AuthSessionService } from '../../core/services/auth-session.service';
import { CollabPresenceService } from '../../core/services/collab-presence.service';
import { DocYjsAdapter, RemoteDocCursor } from '../../core/collab/doc-yjs-adapter';
import { DocumentExportBridgeService } from '../../export/services/document-export-bridge.service';
import { domTextFields, applyHtmlText } from '../../core/utils/ai-edit-text';
import { resolveDocumentPageSections } from './utils/page-section-layout';
import type { SectionPageConfig } from './models/word-document.model';
import {
  ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output, OnInit, AfterViewInit, AfterViewChecked, OnChanges, OnDestroy, SimpleChanges, ElementRef, ViewChild, ViewChildren, QueryList, ViewEncapsulation, inject, signal, input, untracked, computed, effect, ChangeDetectorRef, NgZone, } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { lucideFileText, lucideCheckCircle2, lucidePlus, lucideTrash2, lucideColumns, lucideRows, lucideDownload, lucideUpload, lucideFilePlus2, lucideChevronUp, lucideChevronDown, lucidePalette, lucideChevronsLeft, lucideChevronsRight, lucideMinimize2 } from '@ng-icons/lucide';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { LocalFileRegistryService } from '../../core/services/local-file-registry.service';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { ViewportService } from '../../core/services/viewport.service';
import { MobileEditorHeaderService } from '../../core/services/mobile-editor-header.service';
import { DocumentFontLoaderService } from '../../core/services/document-font-loader.service';
import { WordMobileBottomSheetComponent } from './components/word-mobile-bottom-sheet/word-mobile-bottom-sheet.component';
import { MobileStatusBarComponent } from '../../shared/components/mobile';
import { EditorToastComponent } from '../../shared/components/editor-toast/editor-toast.component';
import { WordCompatibilityService } from './services/word-compatibility.service';
import { LatexRendererService } from './services/latex-renderer.service';
import { ImageStoreService } from './services/image-store.service';
import { DocumentFlowService } from './services/document-flow.service';
import {
  DocFloatingArtwork,
  DocumentCommentThread,
  DocumentRevisionItem,
  DocxDocumentProperties,
  DocumentLayoutConfig,
  DocumentPage,
  DocumentStats,
  DocumentViewMode,
  EditorActiveFormats,
  ElementStyleRule,
  HeadingItem,
  PageMovementMode,
  RibbonTab,
  SectionColumnsPreset,
  StyleTargetTag,
  StyleTemplate,
  TableItem,
  TableStyleRule,
} from './models/word-document.model';
import {
  BUILTIN_STYLE_TEMPLATES,
  DEFAULT_LAYOUT_CONFIG,
  INITIAL_DOCUMENT_PAGES,
  PAPER_FORMAT_PRESETS,
} from './constants/word-document.constants';
import { WordPageAnalysisCache } from './utils/page-analysis-cache';
import { DocumentReferenceService } from '../../core/services/document-reference.service';
import { DialogService } from '../../core/services/dialog.service';
import { WordRibbonHostComponent } from './components/word-ribbon-host/word-ribbon-host.component';
import {
  WordSearchPanelComponent,
  WordSearchAction,
  WordSearchConfig,
} from './components/word-search-panel/word-search-panel.component';
import { WordTocSidebarComponent } from './components/word-toc-sidebar/word-toc-sidebar.component';
import {
  WordImagePropertiesSidebarComponent,
  type WordSelectedImageProps,
} from './components/word-image-properties-sidebar/word-image-properties-sidebar.component';
import { WordDocxBannerComponent } from './components/word-docx-banner/word-docx-banner.component';
import {
  WordStyleTemplatesModalComponent,
} from './components/word-style-templates-modal/word-style-templates-modal.component';
import { WordLatexModalComponent } from './components/word-latex-modal/word-latex-modal.component';
import { WordSmartArtModalComponent } from './components/word-smartart-modal/word-smartart-modal.component';
import { WordIconsModalComponent } from './components/word-icons-modal/word-icons-modal.component';
import { WordDrawingModalComponent, type WordDrawingSavePayload } from './components/word-drawing-modal/word-drawing-modal.component';
import { WordSheetModalComponent, type WordSheetInsertPayload, type WordSheetSavedState } from './components/word-sheet-modal/word-sheet-modal.component';
import { WordScreenshotOverlayComponent, type DocumentCaptureBounds } from './components/word-screenshot-overlay/word-screenshot-overlay.component';
import { normalizeCanvasScene, type CanvasSceneData } from '../pure-canvas-editor/engine/canvas-model';
import { createDiagramPreset, type DiagramPresetKind } from '../pure-canvas-editor/engine/canvas-graph';
import { SmartArtItem, WordArtPreset } from './models/word-insert.model';
import type { AnyDocData, HistorySnapshot, SerializedDocSectionModel, TableResizeState } from './models/word-editor-state.model';
import { DEFAULT_FORMATS, DEFAULT_DOC_TITLE } from './constants/word-editor.constants';
import { WordPersistenceController } from './controllers/word-persistence.controller';
import { WordFlowController } from './controllers/word-flow.controller';
import { WordFormattingController, clearFormattingInRange } from './controllers/word-formatting.controller';
import { WordLayoutController } from './controllers/word-layout.controller';
import { WordInputController } from './controllers/word-input.controller';
import { WordInsertController } from './controllers/word-insert.controller';
import { WordMediaController } from './controllers/word-media.controller';
import { WordTablesController } from './controllers/word-tables.controller';
import { WordNavigationController } from './controllers/word-navigation.controller';
import { WordSearchController } from './controllers/word-search.controller';
import { WordFilesController } from './controllers/word-files.controller';
import type { LocalDocxFile } from './controllers/local-docx-session.controller';
import { WordReviewController } from './controllers/word-review.controller';
import type { WordEditorHooks } from './controllers/word-editor-hooks';

/**
 * Editor de documento multipágina (Word) standalone para Weave.
 * Orquesta la barra de herramientas, el lienzo multipágina contentEditable,
 * el panel de índice, los modales (LaTeX, plantillas) y la persistencia
 * en `note.docData` mediante `NotesService`.
 */
@Component({
  selector: 'app-pure-doc-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    WordCanvasEditorComponent, HybridPageDirective, ProofreadingDirective, ProofreadingControlComponent,
    CommonModule,
    FormsModule,
    LucideDynamicIcon,
    WordRibbonHostComponent,
    WordSearchPanelComponent,
    WordTocSidebarComponent,
    WordImagePropertiesSidebarComponent,
    WordDocxBannerComponent,
    EditorToastComponent,
    WordStyleTemplatesModalComponent,
    WordLatexModalComponent,
    WordSmartArtModalComponent,
    WordIconsModalComponent,
    WordDrawingModalComponent,
    WordSheetModalComponent,
    WordScreenshotOverlayComponent,
    WordAcademicPanelComponent,
    WordCommentsPanelComponent,
    WordInteractiveRulerComponent,
    WordMobileBottomSheetComponent,
    MobileStatusBarComponent,
  ],
  providers: [
    provideLucideIcons({ lucideFileText,
      lucideCheckCircle2,
      lucidePlus,
      lucideTrash2,
      lucideColumns,
      lucideRows,
      lucideDownload,
      lucideUpload,
      lucideFilePlus2,
      lucideChevronUp,
      lucideChevronDown,
      lucidePalette,
      lucideChevronsLeft,
      lucideChevronsRight,
      lucideMinimize2 }),
  ],
  templateUrl: './pure-doc-editor.component.html',
  styleUrls: ['./pure-doc-editor.component.css'],
})
export class PureDocEditorComponent implements OnInit, AfterViewInit, AfterViewChecked, OnChanges, OnDestroy {
  readonly active = input(true);
  @Input() note!: Note;
  @Input() embeddedMode = false;
  @Input() hideRibbon = false;
  @Input() externalBlockId?: string;
  @Input() externalContent?: Record<string, any>;
  @Input() shareToken: string | null = null;
  @Input() collabUserName = '';
  @Input() set readOnly(value: boolean) {
    const isRead = Boolean(value);
    this.embeddedReadOnly.set(isRead);
    if (isRead && this.activeTab() !== 'view' && this.activeTab() !== 'file') {
      this.activeTab.set('view');
    }
  }
  @Output() readonly blockContentChange = new EventEmitter<Record<string, any>>();
  @Output() readonly editorFocused = new EventEmitter<void>();

  readonly embeddedReadOnly = signal(false);
  readonly embeddedWidthPx = signal(780);
  private embeddedWidthObserver?: ResizeObserver;
  private lastEmittedBlockHtml: string | null = null;

  @ViewChild('mainScroll') mainScrollRef?: ElementRef<HTMLElement>;
  @ViewChild('fileInput') fileInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('imageFileInput') imageFileInputRef?: ElementRef<HTMLInputElement>;
  @ViewChildren('pageBody') pageBodyRefs?: QueryList<ElementRef<HTMLDivElement>>;
  @ViewChildren('headerEl') headerRefs?: QueryList<ElementRef<HTMLDivElement>>;
  @ViewChildren('footerEl') footerRefs?: QueryList<ElementRef<HTMLDivElement>>;

  private readonly notesService = inject(NotesService);
  private readonly authSession = inject(AuthSessionService, { optional: true });
  private readonly authService = inject(AuthService, { optional: true });
  private readonly collabPresence = inject(CollabPresenceService, { optional: true });
  readonly localFiles = inject(LocalFileRegistryService, { optional: true });
  readonly remoteCursors = signal<RemoteDocCursor[]>([]);
  private docCollab: DocYjsAdapter | null = null;
  private unregisterLocalSave?: () => void;
  private collabNoteId: string | null = null;
  private isApplyingRemoteDoc = false;
  private collabSynced = false;
  private collabReconciled = false;
  private lastPushedSectionRevisions = new Map<number, number>();
  private pendingRemoteSections: Map<number, import('./engine/document-model').DocumentNode[]> | null = null;
  private pendingRemoteTotalSections: number | undefined = undefined;
  private readonly inFlightCollabImageUploads = new Set<string>();
  private readonly collabReadyEffect = effect(() => {
    const ready = this.documentReady();
    if (ready && this.collabSynced && !this.collabReconciled) {
      untracked(() => this.reconcileCollabState());
    }
  });
  private readonly rawI18n = inject(I18nService, { optional: true });
  readonly i18n = {
    t: (key: string, params?: Record<string, string | number>): string => {
      return this.rawI18n?.t ? this.rawI18n.t(key, params) : key;
    },
    currentLang: () => {
      return this.rawI18n?.currentLang ? this.rawI18n.currentLang() : 'es';
    }
  };
  private readonly wordCompat = inject(WordCompatibilityService);
  private readonly latexRenderer = inject(LatexRendererService);
  private readonly imageStore = inject(ImageStoreService);
  private readonly documentFlow = inject(DocumentFlowService);
  private readonly references = inject(DocumentReferenceService);
  private readonly dialogs = inject(DialogService);
  private readonly themeService = inject(ThemeService, { optional: true });
  readonly viewport = inject(ViewportService);
  private readonly fontLoader = inject(DocumentFontLoaderService, { optional: true });
  private readonly mobileHeader = inject(MobileEditorHeaderService, { optional: true });
  private readonly mobileHeaderToken = Symbol('pure-doc-editor');
  private readonly cdr = inject(ChangeDetectorRef, { optional: true });

  // ---------------------------------------------------------------------------
  // Estado reactivo
  // ---------------------------------------------------------------------------
  readonly bibliographicSources = signal<BibliographicSource[]>([]);
  readonly docTitle = signal<string>(DEFAULT_DOC_TITLE);
  readonly pages = signal<DocumentPage[]>([...INITIAL_DOCUMENT_PAGES]);
  readonly layoutConfig = signal<DocumentLayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  readonly styleTemplates = signal<StyleTemplate[]>([...BUILTIN_STYLE_TEMPLATES]);
  readonly activeTemplateId = signal<string>('corporate-modern');
  readonly styleModalOpen = signal<boolean>(false);
  readonly selectedTableDesign = signal<{ rule: TableStyleRule; fixed: boolean } | undefined>(undefined);

  readonly activePageIndex = signal<number>(0);
  readonly docxProperties = signal<DocxDocumentProperties | null>(null);
  readonly localDocxMode = signal<boolean>(false);
  readonly localDocxFile = signal<LocalDocxFile | null>(null);
  readonly hasUnsavedLocalChanges = signal<boolean>(false);
  readonly importedTocEntries = signal<HeadingItem[]>([]);
  readonly activeTab = signal<RibbonTab>('home');
  private previousTabBeforeTable: RibbonTab = 'home';
  private previousTabBeforeImage: RibbonTab = 'home';
  readonly activeTableObjectId = signal<string | null>(null);
  readonly activeTableTitle = signal<string>('');
  readonly activeImageProps = signal<{
    nodeId: string;
    objectId: string;
    title: string;
    width: number;
    height: number;
    wrap: 'inline' | 'square' | 'tight' | 'behind' | 'infront';
    align: 'left' | 'center' | 'right';
    isDrawing: boolean;
  } | null>(null);
  readonly pdfExporting = signal(false);
  readonly pdfExportMessage = signal('');
  readonly pdfExportFailed = signal(false);
  readonly toastMessage = signal('');
  readonly toastTone = signal<'info' | 'success' | 'error'>('info');
  readonly activeFeedbackToast = computed<{
    text: string;
    tone: 'loading' | 'success' | 'error' | 'info';
    dismissible: boolean;
  } | null>(() => {
    const exportMsg = this.pdfExportMessage();
    if (exportMsg) {
      const tone = this.pdfExportFailed() ? 'error' : (this.pdfExporting() ? 'loading' : 'success');
      return { text: exportMsg, tone, dismissible: !this.pdfExporting() };
    }
    const toastMsg = this.toastMessage();
    if (toastMsg) {
      return { text: toastMsg, tone: this.toastTone(), dismissible: true };
    }
    return null;
  });
  readonly showFormattingMarks = signal(false);
  readonly headingNumbering = signal(false);
  readonly searchMode = signal<'find' | 'replace' | null>(null);
  readonly searchQuery = signal('');
  readonly replacementText = signal('');
  readonly searchCase = signal(false);
  readonly searchWholeWord = signal(false);
  readonly searchStatus = signal('');

  private get pendingTypingStyle(): Record<string, string> | null { return this.formattingController.pendingTypingStyle; }
  private set pendingTypingStyle(value: Record<string, string> | null) { this.formattingController.pendingTypingStyle = value; }

  readonly formats = signal<EditorActiveFormats>({ ...DEFAULT_FORMATS }, {
    equal: (previous, next) => (Object.keys(previous) as (keyof EditorActiveFormats)[]).every(key => previous[key] === next[key]),
  });

  readonly viewMode = signal<DocumentViewMode>('print');
  readonly focusMode = signal<boolean>(false);
  readonly darkMode = computed<boolean>(() => this.themeService?.isDark() ?? false);
  readonly darkCanvas = signal<boolean>(false);
  readonly pageMovement = signal<PageMovementMode>('vertical');
  readonly showRuler = signal<boolean>(true);
  readonly showGridlines = signal<boolean>(false);
  readonly showTocSidebar = signal<boolean>(true);
  readonly zoom = signal<number>(100);
  private readonly mobileManualZoom = signal<boolean>(false);
  readonly effectivePageMovement = computed<PageMovementMode>(() =>
    this.viewport.isMobile() ? 'vertical' : this.pageMovement(),
  );

  readonly effectiveCanvasScale = computed<number>(() => {
    if (!this.viewport.isMobile() || this.embeddedMode || this.mobileManualZoom()) {
      return this.zoom() / 100;
    }
    const availableWidth = Math.max(260, this.viewport.width() - 20);
    const sheetW = Math.max(320, this.sheetWidthPx());
    return Math.min(1, Math.max(0.32, availableWidth / sheetW));
  });

  readonly mobileStatusItems = computed<string[]>(() => {
    const isEs = this.i18n.currentLang() === 'es';
    const pageStr = isEs
      ? `Pág. ${this.activePageIndex() + 1} de ${this.pages().length}`
      : `Page ${this.activePageIndex() + 1} of ${this.pages().length}`;
    const saveStr = this.localDocxMode()
      ? (this.hasUnsavedLocalChanges()
          ? (isEs ? 'Cambios locales' : 'Unsaved local')
          : (isEs ? 'Guardado local' : 'Saved locally'))
      : (this.notesService.saveStatus() === 'saving'
          ? (isEs ? 'Guardando...' : 'Saving...')
          : (isEs ? 'Guardado' : 'Saved'));
    const paperStr = this.activePaperPreset().name;
    return [pageStr, saveStr, paperStr];
  });

  resetMobileFitZoom(): void {
    this.mobileManualZoom.set(false);
    this.zoom.set(100);
  }

  private readonly syncDocFontEffect = effect(() => {
    if (!this.active()) return;
    const fontName = this.formats().fontName;
    if (fontName) {
      void this.fontLoader?.ensureFontStackLoaded(fontName);
    }
  });

  private readonly syncMobileHeaderEffect = effect(() => {
    if (this.embeddedMode || !this.active() || !this.viewport.isMobile()) {
      this.mobileHeader?.clear(this.mobileHeaderToken);
      return;
    }
    const words = this.stats().words;
    const isEs = this.i18n.currentLang() === 'es';
    const wordsLabel = words >= 1000
      ? `${(words / 1000).toFixed(1)}k ${isEs ? 'palabras' : 'words'}`
      : `${words} ${isEs ? 'palabras' : 'words'}`;
    const origin = this.localDocxMode() || (this.note && this.notesService.isLocalNoteId(this.note._id))
      ? 'Local'
      : (isEs ? 'Nube' : 'Cloud');
    this.mobileHeader?.register(this.mobileHeaderToken, {
      subtitle: `${origin} • ${wordsLabel}`,
      onUndo: () => this.onRibbonCommand({ command: 'undo' }),
      onRedo: () => this.onRibbonCommand({ command: 'redo' }),
      onSearch: () => this.searchMode.set(this.searchMode() === 'find' ? null : 'find'),
    });
  });
  readonly comments = signal<DocumentCommentThread[]>([]);
  readonly drawings = signal<Record<string, CanvasSceneData>>({});
  readonly floatingArtwork = signal<DocFloatingArtwork[]>([]);
  readonly selectedArtworkId = signal<string | null>(null);
  readonly commentsPanelOpen = signal<boolean>(false);
  readonly activeCommentId = signal<string | null>(null);
  readonly trackChangesEnabled = signal<boolean>(false);
  readonly hideCommentsOnExport = signal<boolean>(false);
  readonly revisions = signal<DocumentRevisionItem[]>([]);

  readonly statusMessage = signal<string>(
    'Word Studio Pro: Columnas por sección, Márgenes personalizados, Fórmulas LaTeX editables/eliminables y Modos de Vista'
  );
  readonly formatPainterActive = signal<boolean>(false);
  readonly copiedInlineStyle = signal<ElementStyleRule | null>(null);
  readonly activeTableCell = signal<HTMLTableCellElement | null>(null);
  readonly activeTableRowTopBorder = signal<boolean>(false);
  readonly activeTableVerticalAlign = signal<'top' | 'middle' | 'bottom'>('top');
  readonly activeTableRepeatHeader = signal<boolean>(true);
  readonly activeTableRule = signal<TableStyleRule | null>(null);
  readonly tableContextMenu = signal<{ x: number; y: number } | null>(null);
  readonly tableShadingSwatches = ['transparent', '#f8fafc', '#f1f5f9', '#dbeafe', '#fef3c7', '#dcfce7', '#fee2e2'];
  readonly latexModalOpen = signal<boolean>(false);
  readonly smartArtModalOpen = signal<boolean>(false);
  readonly iconsModalOpen = signal<boolean>(false);
  readonly screenshotModeOpen = signal<boolean>(false);
  readonly drawingModalOpen = signal<boolean>(false);
  readonly sheetModalOpen = signal<boolean>(false);
  readonly embeddedSheets = signal<Record<string, WordSheetSavedState>>({});
  readonly editingSheetId = signal<string | null>(null);
  readonly sheetModalInitialState = signal<WordSheetSavedState | null>(null);
  readonly editingDrawingTarget = signal<{ drawingId: string; nodeId?: string } | null>(null);
  readonly drawingInitialScene = signal<CanvasSceneData | null>(null);
  readonly drawingModalKey = signal<string>('doc-drawing-0');
  private drawingModalSeq = 0;
  readonly editingLatexElement = signal<HTMLElement | null>(null);
  readonly editingLatexNodeId = signal<string | null>(null);
  readonly editingLatexCode = signal<string | undefined>(undefined);
  readonly pendingScrollHeadingId = signal<string | null>(null);

  private lastScrollTop = 0;
  private lastScrollLeft = 0;

  onMainScroll(): void {
    if (!this.active() || !this.mainScrollRef?.nativeElement) return;
    const el = this.mainScrollRef.nativeElement;
    if (el.scrollTop > 0) this.lastScrollTop = el.scrollTop;
    if (el.scrollLeft > 0) this.lastScrollLeft = el.scrollLeft;
  }

  readonly rulerTicks = Array.from({ length: 22 }, (_, i) => i);
  readonly lineNumberTicks = Array.from({ length: 42 }, (_, i) => i);

  // ---------------------------------------------------------------------------
  // Estado derivado
  // ---------------------------------------------------------------------------
  private readonly pageAnalysis = new WordPageAnalysisCache();
  private static canUseCanvas(): boolean {
    return typeof document !== 'undefined' && !!document.createElement('canvas').getContext?.('2d');
  }
  readonly canvasEnabled = signal(PureDocEditorComponent.canUseCanvas());
  readonly loadedModelSections = signal<SerializedDocSectionModel[] | undefined>(undefined);
  @ViewChild(WordCanvasEditorComponent) canvasEditor?: WordCanvasEditorComponent;
  readonly canvasGeometry = computed(() => ({ width: this.sheetWidthPx(), height: this.sheetHeightPx(),
    top: this.pagePaddingTop(), right: this.pagePaddingRight(), bottom: this.pagePaddingBottom(), left: this.pagePaddingLeft() }));
  readonly canvasStyleTemplate = computed(() => this.styleTemplates().find(template => template.id === this.activeTemplateId()) || this.styleTemplates()[0]);
  readonly canvasDefaults = computed(() => {
    const apa = this.layoutConfig().apa;
    const tpl = this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0];
    const pRule = tpl?.rules.P;
    const fontFamily = apa?.fontFamily || pRule?.fontFamily || 'Times New Roman';
    const fontSizePt = apa?.fontSizePt || pRule?.fontSizePt || 11;
    const fontPx = Math.round((fontSizePt * 96 / 72) * 100) / 100;
    const lineHeightRatio = apa ? 2 : (pRule?.lineHeight || 1.15);
    const lineHeight = Math.round(fontPx * lineHeightRatio * 1.15 * 100) / 100;
    const isApa = Boolean(apa) || tpl?.academicStyle === 'apa7';
    return {
      font: `${fontPx}px "${fontFamily}"`,
      lineHeight,
      apaBorders: isApa,
    };
  });
  acceptCanvasPages(pages: DocumentPage[]): void {
    if(!this.canvasEnabled())return;
    this.loadedModelSections.set(undefined);
    this.flowController.pendingRenderPages=null;
    this.pages.set(pages);
    if (!this.isApplyingRemoteDoc && !this.isReadMode()) {
      if (!this.collabReconciled && this.collabSynced) {
        this.reconcileCollabState();
      } else {
        this.pushLocalDocToCollab();
      }
    }
    if (this.trackChangesEnabled() || this.revisions().length > 0 || this.commentsPanelOpen()) {
      this.reviewController.refreshRevisions();
    }
  }
  canvasCheckpoint():void {
    if(this.canvasEnabled()&&this.canvasEditor?.session)return;
    this.persistenceController.pushUndoSnapshot(this.pages());
  }
  readonly analysis = computed(() => {
    const currentPages = this.pages();
    const allHeadings: HeadingItem[] = [];
    const allTables: TableItem[] = [];
    let totalWords = 0;
    let totalChars = 0;
    let totalParagraphs = 0;

    for (let i = 0; i < currentPages.length; i++) {
      const res = this.pageAnalysis.get(currentPages[i], i);
      allHeadings.push(...res.headings);
      allTables.push(...res.tables);
      totalWords += res.words;
      totalChars += res.chars;
      totalParagraphs += res.paragraphs;
    }

    const imported = this.importedTocEntries();
    const finalHeadings =
      allHeadings.length >= imported.length ? allHeadings : [...allHeadings, ...imported];

    const readingTimeMinutes = Math.max(1, Math.ceil(totalWords / 200));
    const stats: DocumentStats = {
      words: totalWords,
      characters: totalChars,
      paragraphs: totalParagraphs,
      readingTimeMinutes,
      pages: currentPages.length,
    };

    return { headings: finalHeadings, tables: allTables, stats };
  });

  readonly headings = computed(() => this.analysis().headings);
  readonly tables = computed(() => this.analysis().tables);
  readonly stats = computed(() => this.analysis().stats);

  readonly isReadMode = computed(() => this.viewMode() === 'read' || this.embeddedReadOnly());
  readonly resolvedPageSections = computed(() => resolveDocumentPageSections(this.pages(), this.layoutConfig()));
  readonly activeSectionInfo = computed(() => {
    const resolved = this.resolvedPageSections();
    return resolved[this.activePageIndex()] ?? resolved[0] ?? null;
  });

  readonly activePaperPreset = computed(
    () => PAPER_FORMAT_PRESETS[this.layoutConfig().paperFormatId] || PAPER_FORMAT_PRESETS['letter']
  );

  private readonly baseWidthPx = computed(() => {
    const layout = this.layoutConfig();
    return layout.paperFormatId === 'custom' && layout.customWidthPx
      ? layout.customWidthPx
      : this.activePaperPreset().widthPx;
  });

  private readonly baseHeightPx = computed(() => {
    const layout = this.layoutConfig();
    return layout.paperFormatId === 'custom' && layout.customHeightPx
      ? layout.customHeightPx
      : this.activePaperPreset().heightPx;
  });

  readonly sheetWidthPx = computed(() => {
    if (this.embeddedMode) return this.embeddedWidthPx();
    if (this.viewMode() === 'web') return 1080;
    return this.layoutConfig().orientation === 'landscape'
      ? Math.max(this.baseWidthPx(), this.baseHeightPx())
      : Math.min(this.baseWidthPx(), this.baseHeightPx());
  });

  readonly sheetHeightPx = computed(() => {
    if (this.embeddedMode) return 110;
    if (this.viewMode() === 'web' || this.viewMode() === 'draft') return 780;
    return this.layoutConfig().orientation === 'landscape'
      ? Math.min(this.baseWidthPx(), this.baseHeightPx())
      : Math.max(this.baseWidthPx(), this.baseHeightPx());
  });

  readonly maxBodyContentHeightPx = computed(() => {
    const layout = this.layoutConfig();
    return Math.max(
      40,
      this.sheetHeightPx() -
        layout.margins.topPx -
        layout.margins.bottomPx -
        (layout.showHeaderFooter && !layout.apa && this.viewMode() === 'print' ? 76 : 0)
    );
  });

  // ---------------------------------------------------------------------------
  // Estado interno
  // ---------------------------------------------------------------------------
  private get pageBodyMap(): typeof this.flowController.pageBodyMap { return this.flowController.pageBodyMap; }

  private get undoStack(): HistorySnapshot[] { return this.persistenceController.undoStack; }
  private set undoStack(value: HistorySnapshot[]) { this.persistenceController.undoStack = value; }
  private get redoStack(): HistorySnapshot[] { return this.persistenceController.redoStack; }
  private set redoStack(value: HistorySnapshot[]) { this.persistenceController.redoStack = value; }

  readonly documentReady = signal(false);
  private get hydrationVersion(): typeof this.persistenceController.hydrationVersion { return this.persistenceController.hydrationVersion; }
  private set hydrationVersion(value: typeof this.persistenceController.hydrationVersion) { this.persistenceController.hydrationVersion = value; }
  private destroyed = false;
  private get loadedNoteId(): string | null { return this.persistenceController.loadedNoteId; }
  private set loadedNoteId(value: string | null) { this.persistenceController.loadedNoteId = value; }
  private get saveTimeout(): ReturnType<typeof setTimeout> | null { return this.persistenceController.saveTimeout; }
  private set saveTimeout(value: ReturnType<typeof setTimeout> | null) { this.persistenceController.saveTimeout = value; }

  private querySubscriptions: { unsubscribe(): void }[] = [];
  private mapsDirty = false;
  private get flowFrame(): number | null { return this.flowController.flowFrame; }
  private get pendingRenderPages(): DocumentPage[] | null { return this.flowController.pendingRenderPages; }
  private set pendingRenderPages(value: DocumentPage[] | null) { this.flowController.pendingRenderPages = value; }

  private get tableResizeState(): TableResizeState | null { return this.tablesController.tableResizeState; }
  private set tableResizeState(value: TableResizeState | null) { this.tablesController.tableResizeState = value; }
  private get tableResizeAbort(): AbortController | null { return this.tablesController.tableResizeAbort; }
  private set tableResizeAbort(value: AbortController | null) { this.tablesController.tableResizeAbort = value; }
  private get lastFlowPages(): DocumentPage[] | null { return this.flowController.lastFlowPages; }
  private set lastFlowPages(value: DocumentPage[] | null) { this.flowController.lastFlowPages = value; }

  private get composing(): typeof this.inputController.composing { return this.inputController.composing; }
  private get lastInputTime(): typeof this.inputController.lastInputTime { return this.inputController.lastInputTime; }
  private set lastInputTime(value: typeof this.inputController.lastInputTime) { this.inputController.lastInputTime = value; }

  private get bodyResizeObserver(): ResizeObserver | undefined { return this.flowController.bodyResizeObserver; }
  private set bodyResizeObserver(value: ResizeObserver | undefined) { this.flowController.bodyResizeObserver = value; }

  private get onFontsLoaded(): typeof this.flowController.onFontsLoaded { return this.flowController.onFontsLoaded; }
  private get onAssetLoaded(): typeof this.flowController.onAssetLoaded { return this.flowController.onAssetLoaded; }

  private readonly eventZone = inject(NgZone);
  private selectionFrame: number | null = null;
  private viewportFrame: number | null = null;
  private savedCanvasSelection: { section: number; selection: DocumentSelection | null } | null = null;
  private readonly handleSelectionChange = (): void => {
    if (!this.active() || this.selectionFrame !== null) return;
    this.selectionFrame = requestAnimationFrame(() => {
      this.selectionFrame = null;
      if (this.active() && !this.destroyed) this.updateSelectionFormats();
    });
  };

  // Controllers share live state through typed ports and remain scoped to this editor.
  private readonly controllerHooks: WordEditorHooks = (() => {
    const editor = this;
    return {
      applyActiveListRules: (...args) => this.applyActiveListRules(...args),
      applyPendingScroll: (...args) => this.applyPendingScroll(...args),
      canvasMeta: () => this.captureCanvasMeta(),
      canvasMode: () => this.canvasEnabled() && !!this.canvasEditor?.session,
      canvasSession: () => (this.canvasEnabled() ? this.canvasEditor?.session : undefined),
      captureHistory: (...args) => this.captureHistory(...args),
      get cdr() { return editor.cdr; },
      collectDocData: (...args) => this.collectDocData(...args),
      commitCanvasMetaLayout: () => {
        if (!this.canvasEnabled() || !this.canvasEditor?.session) return;
        this.canvasEditor.publishNow(
          this.canvasGeometry(),
          this.canvasDefaults(),
          this.canvasStyleTemplate(),
          this.headingNumbering(),
        );
        this.updateSelectionFormats();
        this.scheduleAutoSave(this.collectDocData());
      },
      commitCanvasModelMutation: (options) => {
        if (!this.canvasEnabled() || !this.canvasEditor?.session) return;
        this.canvasEditor.publishNow(
          this.canvasGeometry(),
          this.canvasDefaults(),
          this.canvasStyleTemplate(),
          this.headingNumbering(),
        );
        if (options?.activePageIndex !== undefined) {
          this.activePageIndex.set(options.activePageIndex);
        }
        this.updateSelectionFormats();
        if (!this.isApplyingRemoteDoc && !this.isReadMode()) {
          this.pushLocalDocToCollab();
        }
        this.scheduleAutoSave(this.collectDocData());
      },
      get composing() { return editor.composing; },
      get destroyed() { return editor.destroyed; },
      set destroyed(value) { editor.destroyed = value; },
      get dialogs() { return editor.dialogs; },
      get documentFlow() { return editor.documentFlow; },
      ensureCanvasObjectIds: () => { this.canvasEditor?.session?.assignMissingObjectIds?.(); },
      exportCanvasModelSections: () =>
        this.canvasEnabled() ? this.canvasEditor?.session?.exportSectionModels?.() : undefined,
      finishDocumentMutation: (...args) => this.finishDocumentMutation(...args),
      focusCanvas: () => { this.canvasEditor?.focus?.(); },
      getActivePageElement: (...args) => this.getActivePageElement(...args),
      getCanvasReadableText: (pageIndex) =>
        this.canvasEnabled()
          ? (this.canvasEditor?.session?.getReadableText?.(pageIndex) ?? null)
          : null,
      getLivePagesSnapshot: (...args) => this.getLivePagesSnapshot(...args),
      get imageStore() { return editor.imageStore; },
      get lastFlowPages() { return editor.lastFlowPages; },
      set lastFlowPages(value) { editor.lastFlowPages = value; },
      get lastInputTime() { return editor.lastInputTime; },
      set lastInputTime(value) { editor.lastInputTime = value; },
      get latexRenderer() { return editor.latexRenderer; },
      hasSelection: () => {
        if (this.canvasEnabled() && this.canvasEditor?.session) {
          return Boolean(this.canvasEditor.session.selection);
        }
        const sel = window.getSelection();
        return Boolean(sel && sel.rangeCount > 0);
      },
      liveBodies: (...args) => this.liveBodies(...args),
      insertCanvasHtml: (html, keepInlineCaret) => {
        const session = this.canvasEditor?.session;
        if (!this.canvasEnabled() || !session) return false;
        const ok = session.insertHtml(html, keepInlineCaret, this.activePageIndex());
        if (ok) {
          this.canvasEditor!.publishNow();
          this.updateSelectionFormats();
        }
        return ok;
      },
      get loadedNoteId() { return editor.loadedNoteId; },
      set loadedNoteId(value) { editor.loadedNoteId = value; },
      get notesService() { return editor.notesService; },
      get pendingRenderPages() { return editor.pendingRenderPages; },
      set pendingRenderPages(value) { editor.pendingRenderPages = value; },
      get pendingTypingStyle() { return editor.pendingTypingStyle; },
      set pendingTypingStyle(value) { editor.pendingTypingStyle = value; },
      prepareRibbonSelection: (...args) => this.prepareRibbonSelection(...args),
      pushCanvasMetaHistory: () => {
        this.canvasEditor?.session?.pushMetaSnapshot(this.captureCanvasMeta());
      },
      get redoStack() { return editor.redoStack; },
      set redoStack(value) { editor.redoStack = value; },
      get references() { return editor.references; },
      refreshApaToc: () => this.tocController.refreshApa(),
      settleApaToc: () => this.tocController.afterFlow(),
      reflowDocument: (...args) => this.reflowDocument(...args),
      renderDocumentPages: (...args) => this.renderDocumentPages(...args),
      restoreSelection: (...args) => {
        if (this.canvasEnabled() && this.canvasEditor?.session) {
          if (this.savedCanvasSelection) {
            this.canvasEditor.session.setSelection(
              this.savedCanvasSelection.section,
              this.savedCanvasSelection.selection,
            );
            this.savedCanvasSelection = null;
          }
          return;
        }
        return this.restoreSelection(...args);
      },
      samePages: (...args) => this.samePages(...args),
      saveSelection: (...args) => {
        if (this.canvasEnabled() && this.canvasEditor?.session) {
          this.savedCanvasSelection = {
            section: this.canvasEditor.session.section,
            selection: this.canvasEditor.session.selection,
          };
          return;
        }
        return this.saveSelection(...args);
      },
      get savedRange() { return editor.savedRange; },
      set savedRange(value) { editor.savedRange = value; },
      scheduleAutoSave: (...args) => this.scheduleAutoSave(...args),
      scheduleDocumentFlow: (...args) => this.scheduleDocumentFlow(...args),
      selectedText: () => {
        if (this.canvasEnabled() && this.canvasEditor?.session) {
          return this.canvasEditor.session.selectedText();
        }
        return window.getSelection()?.toString() || '';
      },
      setLoadedModelSections: (sections) => this.loadedModelSections.set(sections),
      showToast: (...args) => this.showToast(...args),
      syncInnerHtml: (...args) => this.syncInnerHtml(...args),
      get themeService() { return editor.themeService; },
      get undoStack() { return editor.undoStack; },
      set undoStack(value) { editor.undoStack = value; },
      get wordCompat() { return editor.wordCompat; },
    };
  })();

  private readonly persistenceController = new WordPersistenceController(this, this.controllerHooks);
  private readonly flowController = new WordFlowController(this, this.controllerHooks);
  private readonly formattingController = new WordFormattingController(this, this.controllerHooks);
  private readonly layoutController = new WordLayoutController(this, this.controllerHooks);
  private readonly inputController = new WordInputController(this, this.controllerHooks);
  private readonly insertController = new WordInsertController(this, this.controllerHooks);
  private readonly mediaController = new WordMediaController(this, this.controllerHooks);
  private readonly tablesController = new WordTablesController(this, this.controllerHooks);
  private readonly navigationController = new WordNavigationController(this, this.controllerHooks);
  private readonly searchController = new WordSearchController(this, this.controllerHooks);
  private readonly filesController = new WordFilesController(this, this.controllerHooks);
  private readonly tocController = new WordTocController(this, this.controllerHooks);
  readonly academic = new WordAcademicController(this, this.controllerHooks);
  private readonly imagesController = new WordImagesController(this, this.controllerHooks);
  readonly reviewController = new WordReviewController({
    canvasEditor: () => this.canvasEditor,
    canvasEnabled: () => this.canvasEnabled(),
    isReadMode: () => this.isReadMode(),
    activePageIndex: () => this.activePageIndex(),
    pages: () => this.pages(),
    setPages: (pages) => this.pages.set(pages),
    comments: () => this.comments(),
    setComments: (next) => this.comments.set(next),
    commentsPanelOpen: () => this.commentsPanelOpen(),
    setCommentsPanelOpen: (open) => this.commentsPanelOpen.set(open),
    activeCommentId: () => this.activeCommentId(),
    setActiveCommentId: (id) => this.activeCommentId.set(id),
    trackChangesEnabled: () => this.trackChangesEnabled(),
    setTrackChangesEnabled: (enabled) => this.trackChangesEnabled.set(enabled),
    hideCommentsOnExport: () => this.hideCommentsOnExport(),
    setHideCommentsOnExport: (hide) => this.hideCommentsOnExport.set(hide),
    revisions: () => this.revisions(),
    setRevisions: (items) => this.revisions.set(items),
    mainScrollRef: () => this.mainScrollRef,
    liveBodies: () => this.liveBodies(),
    syncDomBodiesFromPages: (pages) => this.renderDocumentPages(pages),
    jumpToPage: (pageIndex) => this.jumpToPage(pageIndex),
    showToast: (msg) => this.showToast(msg),
    setStatusMessage: (msg) => this.statusMessage.set(msg),
    scheduleAutoSave: () => this.scheduleAutoSave(this.collectDocData()),
  });
  private readonly onObjectViewportChange = () => {
    if (!this.active() || this.viewportFrame !== null) return;
    this.viewportFrame = requestAnimationFrame(() => {
      this.viewportFrame = null;
      if (this.active() && !this.destroyed) this.refreshObjectOverlays();
    });
  };

  private buildWordControlHost(): WordControlHost {
    return {
      renameDocument: title => {
        this.docTitle.set(title);
      },
      updateLayout: updater => {
        this.handleUpdateLayout(updater);
      },
      applyTemplateById: (templateId, customTemplate) => {
        const existing = this.styleTemplates().find(t => t.id === templateId || t.name.toLowerCase() === templateId.toLowerCase());
        const base = existing || this.styleTemplates()[0];
        if (!base) return false;
        const resolved: StyleTemplate = customTemplate
          ? {
              ...base,
              ...customTemplate,
              id: customTemplate.id || existing?.id || `ai-tpl-${Date.now().toString(36)}`,
              name: customTemplate.name || existing?.name || 'Plantilla IA',
              isCustom: existing ? existing.isCustom : true,
              rules: { ...base.rules, ...(customTemplate.rules || {}) },
            }
          : existing!;
        if (!resolved) return false;
        this.handleApplyTemplateToDocument(resolved);
        return true;
      },
      setHeadingNumbering: enabled => {
        this.onRibbonCommand({ command: 'headingNumbering', value: enabled ? 'on' : 'off' });
      },
      insertOrUpdateFormula: (latex, nodeId, _afterNodeId, pageIndex) => {
        this.editingLatexNodeId.set(nodeId ?? null);
        if (typeof pageIndex === 'number' && Number.isFinite(pageIndex)) {
          this.activePageIndex.set(Math.max(0, Math.min(this.pages().length - 1, Math.floor(pageIndex))));
        }
        this.handleInsertOrUpdateLatexFormula(latex);
        return true;
      },
      deleteFormula: nodeId => {
        this.editingLatexNodeId.set(nodeId);
        this.handleDeleteExistingLatexFormula();
        return true;
      },
      updateToc: insertIfMissing => {
        this.tocController.update(insertIfMissing);
      },
      addOrUpdateSource: source => {
        this.academic.save({
          id: source.id || `src-${Date.now().toString(36)}`,
          kind: source.kind || 'article',
          authors: source.authors || [],
          organization: '',
          year: '',
          date: '',
          title: '',
          container: '',
          publisher: '',
          volume: '',
          issue: '',
          pages: '',
          edition: '',
          description: '',
          doi: '',
          url: '',
          accessed: '',
          editors: '',
          translators: '',
          originalYear: '',
          version: '',
          platform: '',
          role: '',
          number: '',
          location: '',
          abbreviation: '',
          handle: '',
          ...source,
        });
      },
      removeSource: sourceId => {
        this.academic.remove(sourceId);
      },
      insertCitation: request => {
        this.academic.cite(request);
      },
      insertBibliography: () => {
        this.academic.bibliography();
      },
      updateAcademic: () => {
        this.academic.update();
      },
      applyCaption: request => {
        this.academic.caption(request);
      },
      insertAcademicSection: request => {
        this.academic.insertSection(request);
      },
      addAcademicNote: request => {
        this.academic.saveNote(request);
      },
      addBlankPage: afterIndex => {
        const idx = typeof afterIndex === 'number' && Number.isFinite(afterIndex)
          ? Math.max(0, Math.min(this.pages().length - 1, Math.floor(afterIndex)))
          : Math.max(0, this.pages().length - 1);
        this.handleAddNewPageAt(idx);
        return true;
      },
      insertPageBreak: atIndex => {
        if (typeof atIndex === 'number' && Number.isFinite(atIndex)) {
          this.activePageIndex.set(Math.max(0, Math.min(this.pages().length - 1, Math.floor(atIndex))));
        }
        this.handleInsertPageBreak();
        return true;
      },
      buildFormulaHtml: latex => this.latexRenderer.buildDocumentFormulaBlockHtml(latex),
    };
  }

  private readonly unregisterExport = inject(DocumentExportBridgeService, { optional: true })?.register({
    owner: () => (!this.embeddedMode && this.documentReady()) ? (this.note?._id ?? this.loadedNoteId ?? undefined) : undefined,
    strategies: () => [
      {
        format: 'docx',
        label: this.i18n.currentLang() === 'es' ? 'Word (.docx)' : 'Word (.docx)',
        description: this.i18n.currentLang() === 'es'
          ? 'Documento compatible con Microsoft Word con estilos, tablas, citas e imágenes.'
          : 'Microsoft Word compatible document preserving styles, tables, citations, and images.',
        extension: '.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        icon: 'file-text',
        export: () => this.exportWord(),
      },
      {
        format: 'pdf',
        label: this.i18n.currentLang() === 'es' ? 'PDF Word' : 'Word PDF',
        description: this.i18n.currentLang() === 'es'
          ? 'PDF vectorial fiel al diseño multipágina, encabezados y paginación de Word.'
          : 'Vector PDF matching Word page layout, headers, and pagination.',
        extension: '.pdf',
        mimeType: 'application/pdf',
        icon: 'file',
        export: () => this.exportPdf(),
      },
      {
        format: 'html',
        label: 'HTML',
        description: this.i18n.currentLang() === 'es'
          ? 'Documento web HTML limpio generado desde las páginas del documento.'
          : 'Clean web HTML document generated from Word pages.',
        extension: '.html',
        mimeType: 'text/html',
        icon: 'code',
        export: () => this.exportHtml(),
      },
      {
        format: 'markdown',
        label: 'Markdown',
        description: this.i18n.currentLang() === 'es'
          ? 'Texto enriquecido en sintaxis Markdown portable.'
          : 'Portable rich text in Markdown syntax.',
        extension: '.md',
        mimeType: 'text/markdown',
        icon: 'file-text',
        export: async () => { this.exportMarkdown(); },
      },
      {
        format: 'txt',
        label: this.i18n.currentLang() === 'es' ? 'Texto plano' : 'Plain text',
        description: this.i18n.currentLang() === 'es'
          ? 'Solo contenido textual sin formato en archivo .txt.'
          : 'Unformatted plain text content in a .txt file.',
        extension: '.txt',
        mimeType: 'text/plain',
        icon: 'file-text',
        export: async () => { this.exportTxt(); },
      },
    ],
  });

  private readonly aiDocuments = inject(AiDocumentService);
  private readonly unregisterAi = this.aiDocuments.register({
    owner: () => (!this.embeddedMode && this.documentReady()) ? this.loadedNoteId ?? undefined : undefined,
    fields: () => this.aiTextFields(),
    apply: values => {
      const session = this.canvasEnabled() ? this.canvasEditor?.session : undefined;
      const controlRaw = values.get(WORD_CONTROL_TARGET);
      if (session) {
        const hasModelTargets = [...values.keys()].some(id => id.startsWith('model:') || id.startsWith('model-table:') || id.startsWith('model-insert:'));
        const modelApplied = hasModelTargets && session.applyAiEdits(values, this.canvasStyleTemplate());
        if (controlRaw !== undefined) {
          applyWordControlPayload(
            controlRaw,
            session.getSectionsSnapshot(),
            updated => session.commitAiSectionRoots(updated),
            this.buildWordControlHost(),
          );
          this.canvasEditor!.publishNow(
            this.canvasGeometry(),
            this.canvasDefaults(),
            this.canvasStyleTemplate(),
            this.headingNumbering(),
          );
          this.updateSelectionFormats();
          this.captureLatestSave();
          void this.flushSave();
          return;
        }
        if (modelApplied) {
          this.canvasEditor!.publishNow();
          this.captureLatestSave();
          void this.flushSave();
          return;
        }
        const source = session.pages;
        const targets = [...values.keys()];
        const textPages = source.map(page => targets.some(id => id.startsWith(`page:${page.id}:`))
          ? { ...page, html: applyHtmlText(page.html, `page:${page.id}`, values) } : page);
        const pages = applyAiTableEdits(textPages, values, this.canvasStyleTemplate());
        session.replacePagesWithHistory(pages);
        this.canvasEditor!.publishNow();
      } else {
        const source = this.getLivePagesSnapshot();
        const targets = [...values.keys()];
        const hasNonControl = targets.some(id => id !== WORD_CONTROL_TARGET);
        if (hasNonControl) {
          const textPages = source.map(page => targets.some(id => id.startsWith(`page:${page.id}:`))
            ? { ...page, html: applyHtmlText(page.html, `page:${page.id}`, values) } : page);
          const pages = applyAiTableEdits(textPages, values, this.canvasStyleTemplate());
          this.pushUndoSnapshot();
          this.renderDocumentPages(pages);
        }
        if (controlRaw !== undefined) {
          applyWordControlPayload(controlRaw, [], () => {}, this.buildWordControlHost());
        }
      }
      this.captureLatestSave();
      void this.flushSave();
    },
  });

  private *aiTextFields(): Generator<{ id: string; text: string }> {
    const session = this.canvasEnabled() ? this.canvasEditor?.session : undefined;
    yield wordControlField({
      noteId: this.loadedNoteId ?? undefined,
      title: this.docTitle(),
      layoutConfig: this.layoutConfig(),
      activeTemplateId: this.activeTemplateId(),
      styleTemplates: this.styleTemplates(),
      headingNumbering: this.headingNumbering(),
      activePageIndex: this.activePageIndex(),
      pageCount: this.pages().length,
      sections: session?.getSectionsSnapshot(),
      bibliographicSources: this.bibliographicSources(),
      academicObjects: this.academic.objects(),
      apaIssues: this.academic.issues(),
    });
    if (session) {
      yield* session.getAiTextFields();
      return;
    }
    const pages = this.pages();
    // La estructura de tablas precede al texto para que no quede fuera del extracto.
    yield* aiTableFields(pages);
    yield* aiTableInsertionFields(pages);
    for (const scope of ['headings', 'body'] as const) {
      for (const page of pages) {
        const body = this.getPageBody(page.id) ?? new DOMParser().parseFromString(page.html, 'text/html').body;
        yield* domTextFields(body, `page:${page.id}`, scope);
      }
    }
  }

  constructor() {
    effect(() => {
      const active = this.active();
      untracked(() => {
        if (active) {
          this.scheduleDocumentFlow();
          if (this.lastScrollTop > 0 || this.lastScrollLeft > 0) {
            const targetTop = this.lastScrollTop;
            const targetLeft = this.lastScrollLeft;
            const applyScroll = () => {
              if (!this.active() || !this.mainScrollRef?.nativeElement) return;
              this.mainScrollRef.nativeElement.scrollTop = targetTop;
              this.mainScrollRef.nativeElement.scrollLeft = targetLeft;
              if (this.canvasEditor) {
                this.canvasEditor.refresh();
              }
            };
            requestAnimationFrame(applyScroll);
            setTimeout(applyScroll, 40);
          }
        } else {
          if (this.mainScrollRef?.nativeElement && this.mainScrollRef.nativeElement.scrollTop > 0) {
            this.lastScrollTop = this.mainScrollRef.nativeElement.scrollTop;
            this.lastScrollLeft = this.mainScrollRef.nativeElement.scrollLeft;
          }
          this.captureLatestSave();
          void this.flushSave();
        }
      });
    });
    effect(() => {
      if (!this.active()) return;
      const payload = this.collectDocData();
      if (!this.documentReady()) return;
      this.scheduleAutoSave(payload);
    });
    effect(() => {
      this.layoutConfig();
      this.viewMode();
      this.scheduleDocumentFlow();
    });
    effect(() => {
      const cell = this.activeTableCell();
      untracked(() => {
        if (cell !== null && !this.isReadMode()) {
          if (!this.canvasEnabled()) {
            const table = cell.closest('table');
            const rawRule = table?.getAttribute('data-word-table-rule');
            if (rawRule) {
              try {
                this.activeTableRule.set(normalizeTableStyle(JSON.parse(rawRule)));
              } catch {
                this.activeTableRule.set(null);
              }
            } else {
              this.activeTableRule.set(null);
            }
          }
          if (this.activeTab() !== 'table') {
            this.previousTabBeforeTable = this.activeTab();
            this.activeTab.set('table');
          }
        } else {
          this.activeTableRule.set(null);
          if (this.activeTab() === 'table') {
            this.activeTab.set(this.previousTabBeforeTable || 'home');
          }
        }
      });
    });

    effect(() => {
      const img = this.activeImageProps();
      untracked(() => {
        if (img !== null && !this.isReadMode()) {
          if (this.activeTab() !== 'image') {
            this.previousTabBeforeImage = this.activeTab();
            this.activeTab.set('image');
          }
        } else if (this.activeTab() === 'image') {
          this.activeTab.set(this.previousTabBeforeImage || 'home');
        }
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Ciclo de vida
  // ---------------------------------------------------------------------------
  ngOnInit(): void {
    this.loadedNoteId = this.note?._id || null;
    void this.hydrateFromNote();
    if (!this.embeddedMode) {
      this.setupCollab();
      this.registerLocalSave();
    }
    if (typeof document !== 'undefined') {
      this.eventZone.runOutsideAngular(() => document.addEventListener('selectionchange', this.handleSelectionChange));
    }
  }

  ngAfterViewInit(): void {
    this.rebuildMaps();
    const subscribe = (list?: QueryList<ElementRef<HTMLDivElement>>): void => {
      if (!list) return;
      this.querySubscriptions.push(
        list.changes.subscribe(() => {
          this.mapsDirty = true;
          this.rebuildMaps();
          this.syncInnerHtml();
        })
      );
    };
    subscribe(this.pageBodyRefs);
    subscribe(this.headerRefs);
    subscribe(this.footerRefs);
    this.syncInnerHtml();
    if (typeof ResizeObserver !== 'undefined') {
      this.bodyResizeObserver = new ResizeObserver(() => this.scheduleDocumentFlow());
      this.observeBodySize();
      if (this.embeddedMode && this.mainScrollRef?.nativeElement) {
        const updateWidth = (w: number) => {
          const next = Math.max(460, Math.floor(w) - 8);
          if (Math.abs(next - this.embeddedWidthPx()) >= 4) {
            this.embeddedWidthPx.set(next);
          }
        };
        updateWidth(this.mainScrollRef.nativeElement.clientWidth || 780);
        this.embeddedWidthObserver = new ResizeObserver((entries) => {
          const w = entries[0]?.contentRect?.width;
          if (w && w > 0) updateWidth(w);
        });
        this.embeddedWidthObserver.observe(this.mainScrollRef.nativeElement);
      }
    }
    document.fonts?.addEventListener('loadingdone', this.onFontsLoaded);
    this.mainScrollRef?.nativeElement.addEventListener('load', this.onAssetLoaded, true);
    this.eventZone.runOutsideAngular(() => {
      window.addEventListener('resize', this.onObjectViewportChange);
      this.mainScrollRef?.nativeElement.addEventListener('scroll', this.onObjectViewportChange, { passive: true });
    });
  }

  ngAfterViewChecked(): void {
    if (this.mapsDirty) {
      this.mapsDirty = false;
      this.rebuildMaps();
    }
    this.syncInnerHtml();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (this.embeddedMode && changes['externalContent'] && !changes['externalContent'].firstChange) {
      const incomingHtml = typeof this.externalContent?.['html'] === 'string'
        ? this.externalContent['html']
        : '';
      if (incomingHtml !== this.lastEmittedBlockHtml) {
        this.lastEmittedBlockHtml = incomingHtml;
        void this.hydrateFromNote();
      }
      return;
    }
    if (!this.embeddedMode && changes['note'] && !changes['note'].firstChange) {
      const newId = this.note?._id;
      this.canvasEnabled.set(PureDocEditorComponent.canUseCanvas());
      if (newId && newId !== this.loadedNoteId) {
        this.clearToast();
        this.filesController.clearExportFeedback();
        this.captureLatestSave();
        this.documentReady.set(false);
        void this.flushSave().then(() => {
          if (this.destroyed) return;
          this.loadedNoteId = newId;
          this.setupCollab();
          this.registerLocalSave();
          return this.hydrateFromNote();
        });
      }
    } else if (!this.embeddedMode && changes['shareToken'] && !changes['shareToken'].firstChange) {
      this.setupCollab();
    }
  }

  ngOnDestroy(): void {
    this.teardownCollab();
    this.unregisterLocalSave?.();
    this.mobileHeader?.clear(this.mobileHeaderToken);
    this.unregisterExport?.();
    this.unregisterAi();
    this.captureLatestSave();
    this.destroyed = true;
    this.tableResizeAbort?.abort();
    this.tableResizeAbort = null;
    this.tableResizeState = null;
    document.body.style.cursor = '';
    this.hydrationVersion++;
    this.clearToast();
    this.filesController.clearExportFeedback();
    this.flowController.cancelScheduledFlow();
    this.flowController.snapshotCache.destroy();
    if (this.selectionFrame !== null) cancelAnimationFrame(this.selectionFrame);
    if (this.viewportFrame !== null) cancelAnimationFrame(this.viewportFrame);
    this.mainScrollRef?.nativeElement.removeEventListener('scroll', this.onObjectViewportChange);
    this.navigationController.cancelZoom();
    this.clearObjectSelection();
    window.removeEventListener('resize', this.onObjectViewportChange);
    this.bodyResizeObserver?.disconnect();
    this.embeddedWidthObserver?.disconnect();
    document.fonts?.removeEventListener('loadingdone', this.onFontsLoaded);
    this.mainScrollRef?.nativeElement.removeEventListener('load', this.onAssetLoaded, true);
    if (typeof document !== 'undefined') {
      document.removeEventListener('selectionchange', this.handleSelectionChange);
    }
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    void this.flushSave();
    this.querySubscriptions.forEach((sub) => sub.unsubscribe());
    this.querySubscriptions = [];
  }

  handleCanvasLinkClick(href: string): void {
    const trimmed = href.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('#')) {
      const targetId = trimmed.slice(1);
      if (!targetId) return;
      const heading = this.headings().find(h => h.id === targetId);
      const pageIdx = heading?.pageIndex ?? this.pages().findIndex(p => p.html.includes(`id="${targetId}"`));
      const targetIdx = Math.max(0, Math.min(this.pages().length - 1, pageIdx >= 0 ? pageIdx : this.activePageIndex()));
      this.activePageIndex.set(targetIdx);
      if (this.canvasEnabled()) {
        const canvasPage = this.mainScrollRef?.nativeElement.querySelector<HTMLElement>(`[data-canvas-index="${targetIdx}"]`);
        canvasPage?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      this.navigationController.handleSelectHeadingInSidebar(targetId, targetIdx);
      return;
    }
    try {
      const url = new URL(trimmed, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
      if (['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol)) {
        window.open(url.href, '_blank', 'noopener,noreferrer');
      }
    } catch {
      // Ignore malformed URI targets.
    }
  }

  // ---------------------------------------------------------------------------
  // Hidratación y persistencia
  // ---------------------------------------------------------------------------
  private hydrateFromNote(): Promise<void> { return this.persistenceController.hydrateFromNote(); }

  /**
   * Sube las imágenes embebidas y usa sus rutas permanentes en el JSON persistido.
   */

  private collectDocData(): AnyDocData { return this.persistenceController.collectDocData(); }

  private scheduleAutoSave(payload: AnyDocData): void { return this.persistenceController.scheduleAutoSave(payload); }

  /** Captura la última edición aunque Angular todavía no haya ejecutado el efecto. */
  private captureLatestSave(): void { return this.persistenceController.captureLatestSave(); }

  private flushSave(): Promise<void> { return this.persistenceController.flushSave(); }

  // ---------------------------------------------------------------------------
  // Refs / DOM
  // ---------------------------------------------------------------------------
  private rebuildMaps(): void { return this.flowController.rebuildMaps(); }

  private observeBodySize(): void { return this.flowController.observeBodySize(); }

  getPageBody(id: string): HTMLDivElement | null { return this.flowController.getPageBody(id); }

  getHeaderEl(id: string): HTMLDivElement | null { return this.flowController.getHeaderEl(id); }

  getFooterEl(id: string): HTMLDivElement | null { return this.flowController.getFooterEl(id); }

  private syncInnerHtml(): void { return this.flowController.syncInnerHtml(); }

  // ---------------------------------------------------------------------------
  // Utilidades de página
  // ---------------------------------------------------------------------------
  private getLivePagesSnapshot(): DocumentPage[] {
    if (this.canvasEnabled()) {
      const sessionPages = this.canvasEditor?.session?.pages;
      if (sessionPages && sessionPages.length) return sessionPages;
      const marked = this.canvasEditor?.markedPages?.();
      if (marked && marked.length) return marked;
      if (this.pages()?.length) return this.pages();
    }
    return this.flowController.getLivePagesSnapshot() || this.pages() || [];
  }

  private static readonly TOAST_HIDE_MS = 3500;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  private inferToastTone(message: string): 'info' | 'success' | 'error' {
    const trimmed = message.trim();
    if (/^(?:error|no se pudo|no hay|tu navegador no|el documento debe|falta|no es posible)/i.test(trimmed)) {
      return 'error';
    }
    if (/(?:aplicad[oa]s?|exportad[oa]s?|importad[oa]s?|insertad[oa]s?|eliminad[oa]s?|actualizad[oa]s?|generad[oa]s?|guardad[oa]s?|combinad[oa]s?|restaurad[oa]s?|detenid[oa])/i.test(trimmed)) {
      return 'success';
    }
    return 'info';
  }

  private clearToastTimer(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  clearToast(): void {
    this.clearToastTimer();
    this.toastMessage.set('');
    this.cdr?.markForCheck();
  }

  private showToast(msg: string, tone?: 'info' | 'success' | 'error'): void {
    this.statusMessage.set(msg);
    this.clearToastTimer();
    if (!this.pdfExporting() && this.pdfExportMessage()) {
      this.filesController.clearExportFeedback();
    }
    this.toastTone.set(tone ?? this.inferToastTone(msg));
    this.toastMessage.set(msg);
    this.cdr?.markForCheck();
    this.toastTimer = setTimeout(() => {
      this.toastTimer = null;
      this.toastMessage.set('');
      this.cdr?.markForCheck();
    }, PureDocEditorComponent.TOAST_HIDE_MS);
  }

  private getActivePageElement(): HTMLDivElement | null { return this.flowController.getActivePageElement(); }

  activePageHtml(): string { return this.flowController.activePageHtml(); }

  commitPageDomToState(pageIndex: number): void { return this.flowController.commitPageDomToState(pageIndex); }

  pushUndoSnapshot(overridePages?: DocumentPage[]): void { return this.persistenceController.pushUndoSnapshot(overridePages); }

  private captureCanvasMeta(): CanvasHistoryMeta {
    return {
      activeTemplateId: this.activeTemplateId(),
      headingNumbering: this.headingNumbering(),
      layoutConfig: this.layoutConfig(),
      templates: this.styleTemplates(),
      bibliographicSources: [...this.bibliographicSources()],
      floatingArtwork: this.floatingArtwork().map(item => ({ ...item })),
      drawings: JSON.parse(JSON.stringify(this.drawings())),
      embeddedSheets: JSON.parse(JSON.stringify(this.embeddedSheets())),
    };
  }

  private applyCanvasMeta(meta?: CanvasHistoryMeta): void {
    if (!meta) return;
    if (meta.templates) this.styleTemplates.set([...meta.templates]);
    if (meta.activeTemplateId) this.activeTemplateId.set(meta.activeTemplateId);
    if (meta.headingNumbering !== undefined) this.headingNumbering.set(meta.headingNumbering);
    if (meta.layoutConfig) this.layoutConfig.set(meta.layoutConfig as DocumentLayoutConfig);
    if (meta.bibliographicSources) this.bibliographicSources.set([...meta.bibliographicSources]);
    if (meta.floatingArtwork) {
      this.floatingArtwork.set((meta.floatingArtwork as DocFloatingArtwork[]).map(item => ({ ...item })));
      this.selectedArtworkId.set(null);
    }
    if (meta.drawings) {
      this.drawings.set(JSON.parse(JSON.stringify(meta.drawings)) as Record<string, CanvasSceneData>);
    }
    if (meta?.embeddedSheets && typeof meta.embeddedSheets === 'object') {
      this.embeddedSheets.set(JSON.parse(JSON.stringify(meta.embeddedSheets)) as Record<string, WordSheetSavedState>);
    }
  }

  handleGlobalUndo(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session?.canUndo?.()) {
      const res = this.canvasEditor.session.undoWithMeta(false, this.captureCanvasMeta());
      if (res.ok) {
        this.applyCanvasMeta(res.meta);
        this.canvasEditor.publishNow(this.canvasGeometry(), this.canvasDefaults(), this.canvasStyleTemplate(), this.headingNumbering());
        this.updateSelectionFormats();
        this.showToast(`Deshacer aplicado (${this.pages().length} pág.)`);
        return;
      }
    }
    return this.persistenceController.handleGlobalUndo();
  }

  handleGlobalRedo(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session?.canRedo?.()) {
      const res = this.canvasEditor.session.undoWithMeta(true, this.captureCanvasMeta());
      if (res.ok) {
        this.applyCanvasMeta(res.meta);
        this.canvasEditor.publishNow(this.canvasGeometry(), this.canvasDefaults(), this.canvasStyleTemplate(), this.headingNumbering());
        this.updateSelectionFormats();
        this.showToast(`Rehacer aplicado (${this.pages().length} pág.)`);
        return;
      }
    }
    return this.persistenceController.handleGlobalRedo();
  }

  private captureHistory(): HistorySnapshot { return this.persistenceController.captureHistory(); }

  /** Input, formatting and layout changes share the same bidirectional flow transaction. */
  checkAndPaginateOverflow(_pageIndex: number, _preChangePagesSnapshot?: DocumentPage[]): void { return this.flowController.checkAndPaginateOverflow(_pageIndex, _preChangePagesSnapshot); }

  private scheduleDocumentFlow(deferInput = false): void { if(this.canvasEnabled()&&this.canvasEditor?.session)return;return this.flowController.scheduleDocumentFlow(deferInput); }

  private invalidateDocumentFlow(): void { return this.flowController.invalidateDocumentFlow(); }

  private samePages(left: DocumentPage[], right: DocumentPage[] | null | undefined): boolean { return this.flowController.samePages(left, right); }

  private reflowDocument(sourcePages?: DocumentPage[]): boolean { if(this.canvasEnabled()&&this.canvasEditor?.session&&!sourcePages)return true;return this.flowController.reflowDocument(sourcePages); }

  private liveBodies(): HTMLElement[] {
    const domBodies = this.flowController.liveBodies();
    if (domBodies.length > 0 || !this.canvasEnabled()) return domBodies;
    const pages = this.canvasEditor?.session?.pages || this.pages();
    return pages.map(p => {
      const div = document.createElement('div');
      div.className = 'word-page-body';
      div.dataset['pageBodyId'] = p.id;
      div.innerHTML = p.html || '';
      return div;
    });
  }

  private renderDocumentPages(pages: DocumentPage[], reflowAfterRender = true): void { return this.flowController.renderDocumentPages(pages, reflowAfterRender); }

  private canvasTableCellPlaceholder: HTMLTableCellElement | null = null;

  updateSelectionFormats(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const activeSel = this.canvasEditor.session.selection;
      if (activeSel && this.docCollab) {
        this.docCollab.setLocalCursor({
          nodeId: activeSel.focus.nodeId,
          offset: activeSel.focus.offset,
          pageIndex: this.activePageIndex(),
        });
      }
      if (this.formatPainterActive() && this.copiedInlineStyle()) {
        const copied = this.copiedInlineStyle()!;
        const sel = this.canvasEditor.session.selection;
        if (sel && (sel.anchor.nodeId !== sel.focus.nodeId || sel.anchor.offset !== sel.focus.offset)) {
          const patch: Record<string, string> = {
            'font-family': copied.fontFamily,
            'font-size': `${copied.fontSizePt}pt`,
            'font-weight': copied.bold ? 'bold' : 'normal',
            'font-style': copied.italic ? 'italic' : 'normal',
            'text-decoration': copied.underline ? 'underline' : 'none',
          };
          this.canvasEditor.session.applyInlineStyle(patch);
          this.canvasEditor.publishNow();
          this.formatPainterActive.set(false);
          this.copiedInlineStyle.set(null);
          this.showToast('Formato aplicado');
        }
      }
      const ctx = this.canvasEditor.session.getSelectionContext();
      if (!ctx) return;
      this.formats.set(ctx.formats);
      const selectedImg = this.canvasEditor.selectedImage?.() ?? null;
      if (selectedImg) {
        const props = this.canvasEditor.session.getImageProperties?.(selectedImg.nodeId);
        this.activeImageProps.set(props ? {
          nodeId: selectedImg.nodeId,
          objectId: props.objectId,
          title: props.title,
          width: Math.round(selectedImg.width),
          height: Math.round(selectedImg.height),
          wrap: props.wrap,
          align: props.align,
          isDrawing: selectedImg.assetId.startsWith('weave-drawing://'),
        } : null);
      } else if (this.activeImageProps() !== null) {
        this.activeImageProps.set(null);
      }
      if (ctx.table) {
        if (!this.canvasTableCellPlaceholder && typeof document !== 'undefined') {
          this.canvasTableCellPlaceholder = document.createElement('td');
        }
        if (this.activeTableCell() !== this.canvasTableCellPlaceholder) {
          this.activeTableCell.set(this.canvasTableCellPlaceholder);
        }
        this.activeTableRowTopBorder.set(Boolean(ctx.table.rowHasTopBorder));
        this.activeTableVerticalAlign.set(ctx.table.verticalAlign || 'top');
        this.activeTableRepeatHeader.set(ctx.table.repeatHeader !== false);
        const design = this.canvasEditor.session.getSelectedTableDesign?.();
        this.activeTableRule.set(design?.rule ?? null);
        const tableObjId = ctx.table.objectId || ctx.table.tableId;
        this.activeTableObjectId.set(tableObjId);
        const tableObj = this.canvasEditor.session.getAcademicObjects?.().find(o => o.id === tableObjId);
        this.activeTableTitle.set(tableObj?.title || '');
      } else {
        if (this.activeTableCell() !== null) {
          this.activeTableCell.set(null);
        }
        this.activeTableRowTopBorder.set(false);
        this.activeTableVerticalAlign.set('top');
        this.activeTableRepeatHeader.set(true);
        this.activeTableRule.set(null);
        this.activeTableObjectId.set(null);
        this.activeTableTitle.set('');
      }
      return;
    }
    return this.formattingController.updateSelectionFormats();
  }

  private setupCollab(): void {
    const noteId = this.note?._id;
    if (this.embeddedMode || !noteId || this.notesService.isLocalNoteId(noteId)) {
      this.teardownCollab();
      return;
    }
    const authToken = this.shareToken ? null : (this.authSession?.token() ?? null);
    if (!authToken && !this.shareToken) {
      this.teardownCollab();
      return;
    }
    if (this.collabNoteId === noteId && this.docCollab) return;

    this.teardownCollab();
    this.collabNoteId = noteId;
    this.collabSynced = false;
    this.collabReconciled = false;
    this.lastPushedSectionRevisions.clear();
    this.pendingRemoteSections = null;
    this.pendingRemoteTotalSections = undefined;
    const userName =
      this.collabUserName.trim() ||
      this.authService?.currentUser?.()?.name ||
      'Usuario';

    this.docCollab = new DocYjsAdapter(
      {
        noteId,
        authToken,
        getAuthToken: this.shareToken ? undefined : () => this.authSession?.token() ?? null,
        shareToken: this.shareToken,
        userName,
        readOnly: this.isReadMode(),
      },
      {
        onStatusChange: (status) => this.collabPresence?.updateStatus(noteId, status),
        onPeersChange: (peers) => this.collabPresence?.updatePeers(noteId, peers),
        onSynced: () => {
          if (this.collabNoteId !== noteId) return;
          this.collabSynced = true;
          this.reconcileCollabState();
        },
        onRemoteSections: (sections, totalSections) => this.applyRemoteDocSections(sections, totalSections),
        onRemoteCursors: (cursors) => this.remoteCursors.set(cursors),
      },
    );
  }

  onCanvasSessionReady(): void {
    this.reconcileCollabState();
    if (this.pendingRemoteSections || this.pendingRemoteTotalSections !== undefined) {
      const pending = this.pendingRemoteSections ?? new Map();
      const total = this.pendingRemoteTotalSections;
      this.pendingRemoteSections = null;
      this.pendingRemoteTotalSections = undefined;
      this.applyRemoteDocSections(pending, total);
    }
  }

  private snapshotSectionRevisions(
    session: NonNullable<WordCanvasEditorComponent['session']>,
  ): void {
    this.lastPushedSectionRevisions.clear();
    const sections = session.getSectionsSnapshot();
    for (let i = 0; i < sections.length; i++) {
      this.lastPushedSectionRevisions.set(i, sections[i].model.state.revision);
    }
  }

  private reconcileCollabState(): void {
    if (!this.docCollab || !this.collabSynced || this.collabReconciled) return;
    const session = this.canvasEnabled() ? this.canvasEditor?.session : undefined;
    if (!session || !this.documentReady()) return;

    this.collabReconciled = true;
    this.snapshotSectionRevisions(session);

    if (this.docCollab.isSeeded()) {
      this.pendingRemoteSections = null;
      this.pendingRemoteTotalSections = undefined;
      const remoteAll = this.docCollab.consumeAllSectionsMap();
      const totalSections = this.docCollab.getTotalSections();
      if (remoteAll.size > 0 || totalSections !== undefined) {
        this.applyRemoteDocSections(remoteAll, totalSections);
      }
      return;
    }

    if (!this.isReadMode()) {
      const sections = session.getSectionsSnapshot();
      const ephemeralSrcs = new Set<string>();
      const allRoots = sections.map((sec) => {
        const portable = this.mapImageSrcsInNodes(sec.model.state.roots, (src) =>
          this.imageStore.toPortableUrlSync(src),
        );
        this.collectEphemeralImageSrcs(portable, ephemeralSrcs);
        return portable;
      });
      this.docCollab.seedSectionsIfEmpty(allRoots);
      this.snapshotSectionRevisions(session);
      if (ephemeralSrcs.size > 0) {
        void this.externalizeCollabImages(ephemeralSrcs);
      }
    }
  }

  private pushLocalDocToCollab(): void {
    if (!this.docCollab || !this.collabSynced || !this.collabReconciled || this.isApplyingRemoteDoc || this.isReadMode()) {
      return;
    }
    const session = this.canvasEnabled() ? this.canvasEditor?.session : undefined;
    if (!session) return;
    const sections = session.getSectionsSnapshot();
    const changed = new Map<number, readonly import('./engine/document-model').DocumentNode[]>();
    const ephemeralSrcs = new Set<string>();
    for (let i = 0; i < sections.length; i++) {
      const rev = sections[i].model.state.revision;
      if (this.lastPushedSectionRevisions.get(i) !== rev) {
        const portable = this.mapImageSrcsInNodes(sections[i].model.state.roots, (src) =>
          this.imageStore.toPortableUrlSync(src),
        );
        this.collectEphemeralImageSrcs(portable, ephemeralSrcs);
        changed.set(i, portable);
      }
    }
    if (changed.size === 0 && sections.length === this.lastPushedSectionRevisions.size) {
      return;
    }
    this.docCollab.pushChangedSections(changed, sections.length);
    for (const secIdx of changed.keys()) {
      this.lastPushedSectionRevisions.set(secIdx, sections[secIdx].model.state.revision);
    }
    if (sections.length < this.lastPushedSectionRevisions.size) {
      for (const k of Array.from(this.lastPushedSectionRevisions.keys())) {
        if (k >= sections.length) this.lastPushedSectionRevisions.delete(k);
      }
    }
    if (ephemeralSrcs.size > 0) {
      void this.externalizeCollabImages(ephemeralSrcs);
    }
  }

  private mapImageSrcsInNodes(
    nodes: readonly import('./engine/document-model').DocumentNode[],
    transform: (src: string) => string,
  ): readonly import('./engine/document-model').DocumentNode[] {
    let changed = false;
    const out: import('./engine/document-model').DocumentNode[] = [];
    for (const node of nodes) {
      if (node.kind === 'element') {
        const src = node.tag === 'img' ? node.attributes['src'] : undefined;
        const nextSrc = src ? transform(src) : src;
        const nextChildren = node.children.length
          ? this.mapImageSrcsInNodes(node.children, transform)
          : node.children;
        if (nextSrc !== src || nextChildren !== node.children) {
          changed = true;
          out.push({
            ...node,
            ...(nextSrc !== src && nextSrc !== undefined
              ? { attributes: { ...node.attributes, src: nextSrc } }
              : {}),
            children: nextChildren,
          });
          continue;
        }
      }
      out.push(node);
    }
    return changed ? out : nodes;
  }

  private collectEphemeralImageSrcs(
    nodes: readonly import('./engine/document-model').DocumentNode[],
    out: Set<string>,
  ): void {
    for (const node of nodes) {
      if (node.kind !== 'element') continue;
      if (node.tag === 'img') {
        const src = node.attributes['src'];
        if (src && (src.startsWith('blob:') || src.startsWith('data:image/') || src.startsWith('weave-img://'))) {
          out.add(src);
        }
      }
      if (node.children.length) {
        this.collectEphemeralImageSrcs(node.children, out);
      }
    }
  }

  private async externalizeCollabImages(srcs: ReadonlySet<string>): Promise<void> {
    if (this.shareToken || this.isReadMode() || this.localDocxMode() || !this.docCollab) return;
    const noteId = this.collabNoteId;
    const pending = Array.from(srcs).filter((s) => !this.inFlightCollabImageUploads.has(s));
    if (!pending.length) return;
    for (const s of pending) this.inFlightCollabImageUploads.add(s);

    const replacements = new Map<string, string>();
    const queue = [...pending];
    try {
      await Promise.all(
        Array.from({ length: Math.min(4, queue.length) }, async () => {
          while (queue.length) {
            const raw = queue.shift()!;
            try {
              const portable = raw.startsWith('weave-img://')
                ? this.imageStore.toRelativeUrl(await this.imageStore.resolveImageSrc(raw))
                : await this.imageStore.externalizeImageSrc(raw);
              if (
                portable &&
                portable !== raw &&
                !portable.startsWith('blob:') &&
                !portable.startsWith('data:image/svg+xml')
              ) {
                replacements.set(raw, portable);
              }
            } catch {
              // Mantiene la referencia original si falla la subida temporalmente.
            }
          }
        }),
      );
    } finally {
      for (const s of pending) this.inFlightCollabImageUploads.delete(s);
    }

    if (!replacements.size || this.destroyed || this.collabNoteId !== noteId || !this.docCollab) {
      return;
    }
    const session = this.canvasEnabled() ? this.canvasEditor?.session : undefined;
    if (!session) return;

    const sections = session.getSectionsSnapshot();
    const displayUpdates = new Map<number, readonly import('./engine/document-model').DocumentNode[]>();
    const collabUpdates = new Map<number, readonly import('./engine/document-model').DocumentNode[]>();

    for (let i = 0; i < sections.length; i++) {
      const roots = sections[i].model.state.roots;
      const nextDisplay = this.mapImageSrcsInNodes(roots, (src) => {
        const rel = replacements.get(src);
        return rel ? this.imageStore.toDisplayUrl(rel) : src;
      });
      if (nextDisplay !== roots) {
        displayUpdates.set(i, nextDisplay);
        collabUpdates.set(
          i,
          this.mapImageSrcsInNodes(nextDisplay, (src) => this.imageStore.toPortableUrlSync(src)),
        );
      }
    }

    if (!collabUpdates.size) return;
    this.isApplyingRemoteDoc = true;
    try {
      const applied = session.applyRemoteSectionRoots(displayUpdates);
      if (applied) {
        const syncedPages = this.canvasEditor?.refreshAfterRemote();
        this.pages.set(syncedPages ?? session.pages);
      }
      this.docCollab.pushChangedSections(collabUpdates, session.getSectionsSnapshot().length);
      this.snapshotSectionRevisions(session);
      this.cdr?.markForCheck();
    } finally {
      this.isApplyingRemoteDoc = false;
    }
  }

  private applyRemoteDocSections(
    sections: Map<number, import('./engine/document-model').DocumentNode[]>,
    totalSections?: number,
  ): void {
    if (!sections.size && totalSections === undefined) return;
    const session = this.canvasEnabled() ? this.canvasEditor?.session : undefined;
    if (!session) {
      if (!this.pendingRemoteSections) {
        this.pendingRemoteSections = new Map();
      }
      for (const [idx, nodes] of sections) {
        this.pendingRemoteSections.set(idx, nodes);
      }
      if (totalSections !== undefined) {
        this.pendingRemoteTotalSections = totalSections;
      }
      return;
    }
    const resolvedSections = new Map<number, readonly import('./engine/document-model').DocumentNode[]>();
    for (const [idx, nodes] of sections) {
      resolvedSections.set(
        idx,
        this.mapImageSrcsInNodes(nodes, (src) => this.imageStore.toDisplayUrl(src)),
      );
    }
    this.isApplyingRemoteDoc = true;
    try {
      const applied = session.applyRemoteSectionRoots(resolvedSections, totalSections);
      if (applied) {
        this.loadedModelSections.set(undefined);
        const syncedPages = this.canvasEditor?.refreshAfterRemote();
        this.pages.set(syncedPages ?? session.pages);
        this.snapshotSectionRevisions(session);
        this.cdr?.markForCheck();
      }
    } finally {
      this.isApplyingRemoteDoc = false;
    }
  }

  private registerLocalSave(): void {
    this.unregisterLocalSave?.();
    this.unregisterLocalSave = undefined;
    if (!this.embeddedMode && this.note?._id && this.notesService.isLocalNoteId(this.note._id)) {
      this.unregisterLocalSave = this.notesService.registerLocalSaveHandler(this.note._id, () => {
        if (this.localDocxMode()) return this.saveLocalDocx();
        this.notesService.saveStatus.set('saved');
        return;
      });
    }
  }

  private teardownCollab(): void {
    const id = this.collabNoteId;
    if (this.docCollab) {
      this.docCollab.destroy();
      this.docCollab = null;
    }
    this.collabNoteId = null;
    this.collabSynced = false;
    this.collabReconciled = false;
    this.lastPushedSectionRevisions.clear();
    this.pendingRemoteSections = null;
    this.pendingRemoteTotalSections = undefined;
    this.remoteCursors.set([]);
    if (id) this.collabPresence?.clearSession(id);
  }

  handleInsertTabCharacter(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (!this.canvasEditor.session.selection) {
        this.canvasEditor.session.ensureSelection(this.activePageIndex());
      }
      if (this.canvasEditor.session.insert('\u00A0\u00A0\u00A0\u00A0')) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      return;
    }
    return this.formattingController.handleInsertTabCharacter();
  }

  private applyRemoveFormatCanvas(): void {
    const base = (this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0])?.rules.P;
    const session = this.canvasEditor?.session;
    if (!base || !session) return;
    if (session.removeFormat(base, this.activePageIndex(), this.captureCanvasMeta())) {
      this.canvasEditor!.publishNow(
        this.canvasGeometry(),
        this.canvasDefaults(),
        this.canvasStyleTemplate(),
        this.headingNumbering(),
      );
      this.updateSelectionFormats();
      this.scheduleAutoSave(this.collectDocData());
    }
  }

  executeCommand(command: string, value?: string): void {
    if (command === 'undo' || command === 'redo') return this.formattingController.executeCommand(command, value);
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const session = this.canvasEditor.session;
      const image=this.canvasEditor.selectedImage();
      if(image&&['justifyLeft','justifyCenter','justifyRight','justifyFull'].includes(command)) {
        const align=command==='justifyCenter'?'center':command==='justifyRight'?'right':'left';
        if(session.alignImage(image.nodeId,align)){this.canvasEditor.publishNow();this.formats.update(f=>({...f,justifyLeft:align==='left',justifyCenter:align==='center',justifyRight:align==='right',justifyFull:false}));return;}
      }
      if (command === 'createLink' && value) {
        const session = this.canvasEditor?.session;
        if (session?.createLink(value, this.activePageIndex(), this.captureCanvasMeta())) {
          this.canvasEditor!.publishNow(
            this.canvasGeometry(),
            this.canvasDefaults(),
            this.canvasStyleTemplate(),
            this.headingNumbering(),
          );
          this.updateSelectionFormats();
          this.scheduleAutoSave(this.collectDocData());
        }
        return;
      }
      if (command === 'removeFormat') {
        this.applyRemoveFormatCanvas();
        return;
      }
      if (command === 'formatBlock' && value) {
        const normalizedTag = value.replace(/[<>]/g, '').toUpperCase() as StyleTargetTag;
        const template = this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0];
        const rule = template?.rules[normalizedTag];
        if (rule) {
          this.handleApplyRuleToSelection(rule);
        }
        return;
      }
      let handled = false;
      if (['bold', 'italic', 'underline', 'strikeThrough', 'subscript', 'superscript'].includes(command)) {
        handled = session.toggleInlineCommand(command as any);
      } else if (command === 'insertUnorderedList') {
        handled = session.toggleList('ul', undefined, this.canvasStyleTemplate());
      } else if (command === 'insertOrderedList') {
        handled = session.toggleList('ol', undefined, this.canvasStyleTemplate());
      } else if (command === 'insertHTML' && value) {
        handled = session.insertHtml(value, false, this.activePageIndex());
      } else if (command === 'insertHorizontalRule') {
        handled = session.insertHtml('<hr/><p><br/></p>', false, this.activePageIndex());
      } else if (command === 'foreColor' && value) {
        handled = session.applyInlineStyle({ color: value });
      } else if ((command === 'hiliteColor' || command === 'backColor') && value) {
        handled = session.applyInlineStyle({ 'background-color': value });
      } else if (command === 'fontName' && value) {
        handled = session.applyInlineStyle({ 'font-family': value });
      } else if (command === 'justifyLeft') {
        handled = session.applyBlockStylePatch({ 'text-align': 'left' });
      } else if (command === 'justifyCenter') {
        handled = session.applyBlockStylePatch({ 'text-align': 'center' });
      } else if (command === 'justifyRight') {
        handled = session.applyBlockStylePatch({ 'text-align': 'right' });
      } else if (command === 'justifyFull') {
        handled = session.applyBlockStylePatch({ 'text-align': 'justify' });
      }
      if (handled) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      return;
    }
    return this.formattingController.executeCommand(command, value);
  }

  handleApplySectionColumns(preset: SectionColumnsPreset): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const res = this.canvasEditor.session.applySectionColumns(preset);
      if (res.applied) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      if (res.message) this.showToast(res.message);
      return;
    }
    return this.layoutController.handleApplySectionColumns(preset);
  }

  handleApplyParagraphSpacingAndIndent(patch: {
    indentLeftCm?: number; indentRightCm?: number; firstLineIndentPt?: number; spaceBeforePt?: number; spaceAfterPt?: number;
  }): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const stylePatch: Record<string, string | null> = {};
      if (patch.indentLeftCm !== undefined) stylePatch['margin-left'] = `${Math.round((patch.indentLeftCm / 2.54) * 72 * 100) / 100}pt`;
      if (patch.indentRightCm !== undefined) stylePatch['margin-right'] = `${Math.round((patch.indentRightCm / 2.54) * 72 * 100) / 100}pt`;
      if (patch.firstLineIndentPt !== undefined) stylePatch['text-indent'] = `${patch.firstLineIndentPt}pt`;
      if (patch.spaceBeforePt !== undefined) stylePatch['margin-top'] = `${patch.spaceBeforePt}pt`;
      if (patch.spaceAfterPt !== undefined) stylePatch['margin-bottom'] = `${patch.spaceAfterPt}pt`;
      if (this.canvasEditor.session.applyBlockStylePatch(stylePatch)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      return;
    }
    return this.layoutController.handleApplyParagraphSpacingAndIndent(patch);
  }

  handleReadAloud(): void { return this.navigationController.handleReadAloud(); }

  /** Preserve the document range while ribbon inputs take keyboard focus. */
  rememberRibbonSelection(): void { if (this.canvasEnabled() && this.canvasEditor?.session) return; return this.formattingController.rememberRibbonSelection(); }

  private prepareRibbonSelection(): Range | null {
    if (this.canvasEnabled() && this.canvasEditor?.session) return null;
    return this.formattingController.prepareRibbonSelection();
  }

  private finishDocumentMutation(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) return;
    this.formattingController.finishDocumentMutation();
  }

  handleApplyRuleToSelection(rule: ElementStyleRule): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const template = this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0];
      if (this.canvasEditor.session.applyBlockRule(rule, template)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast(`Estilo aplicado: ${rule.label}`);
      }
      return;
    }
    return this.formattingController.handleApplyRuleToSelection(rule);
  }

  handleUpdateStyleFromSelection(tag: StyleTargetTag): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const session = this.canvasEditor.session;
      const active = this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0];
      const rule = session.selectionStyleRule(active.rules[tag]);
      if (!rule) {
        this.showToast('Selecciona texto del documento para actualizar el estilo');
        return;
      }
      const template: StyleTemplate = {
        ...active,
        id: active.isCustom ? active.id : 'document-styles',
        name: active.isCustom ? active.name : 'Estilos del documento',
        isCustom: true,
        rules: { ...active.rules, [tag]: rule },
      };
      this.styleTemplates.update(templates => [...templates.filter(item => item.id !== template.id), template]);
      this.activeTemplateId.set(template.id);
      const count = session.updateStyleRuleAcrossDocument(tag, rule);
      this.canvasEditor.publishNow();
      this.updateSelectionFormats();
      this.showToast(`${tag === 'P' ? 'Normal' : tag} actualizado en ${count} párrafos; se usará también en los nuevos`);
      return;
    }
    return this.formattingController.handleUpdateStyleFromSelection(tag);
  }

  handleApplyTemplateToDocument(template: StyleTemplate): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (!this.documentReady() || this.isReadMode()) return;
      if (!this.canvasEditor.session.applyTemplateToDocument) return;
      const currentMeta = this.captureCanvasMeta();
      if (template.isCustom) {
        this.styleTemplates.update(templates => [...templates.filter(item => item.id !== template.id), template]);
      }
      this.activeTemplateId.set(template.id);
      if (template.academicStyle === 'apa7') {
        this.headingNumbering.set(false);
        this.layoutConfig.update(layout => ({
          ...layout,
          hyphenation: false,
          paperFormatId: 'letter',
          orientation: 'portrait',
          margins: { topPx: 96, rightPx: 96, bottomPx: 96, leftPx: 96, label: 'APA 7 · 2,54 cm' },
          pageColor: '#ffffff',
          pageBorder: { ...layout.pageBorder, style: 'none' },
          showHeaderFooter: true,
          apa: {
            mode: layout.apa?.mode || 'student',
            runningHead: (layout.apa?.runningHead || '').toLocaleUpperCase().slice(0, 50),
            fontFamily: template.rules.P.fontFamily,
            fontSizePt: template.rules.P.fontSizePt,
          },
        }));
      } else if (this.layoutConfig().apa) {
        this.layoutConfig.update(layout => ({ ...layout, apa: undefined }));
      }
      const nextGeometry = this.canvasGeometry();
      const nextDefaults = this.canvasDefaults();
      if (this.canvasEditor.session.applyTemplateToDocument(template, nextGeometry, nextDefaults, currentMeta)) {
        this.canvasEditor.publishNow(nextGeometry, nextDefaults, template, this.headingNumbering());
        this.updateSelectionFormats();
        this.cdr?.detectChanges();
        this.showToast(`Plantilla "${template.name}" aplicada a todo el documento`);
      }
      return;
    }
    return this.formattingController.handleApplyTemplateToDocument(template);
  }

  openStyleDesigner(): void {
    this.selectedTableDesign.set(this.canvasEnabled() ? this.canvasEditor?.session?.getSelectedTableDesign() : undefined);
    this.styleModalOpen.set(true);
  }

  handleApplyTableStyleToSelection(change: { rule: TableStyleRule; fixed: boolean; preserveExplicitCellFormatting?: boolean }): void {
    if (!this.documentReady() || this.isReadMode()) return;
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.applyTableStyle(change.rule, change.fixed, { preserveExplicitCellFormatting: change.preserveExplicitCellFormatting })) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast('Diseño aplicado a la tabla seleccionada');
      }
      return;
    }
    const table = this.activeTableCell()?.closest('table');
    if (!table) return;
    this.pushUndoSnapshot();
    styleTableElement(table, change.rule, change.fixed ? 'fixed' : 'template');
    this.activeTableRule.set(normalizeTableStyle(change.rule));
    this.commitPageDomToState(this.activePageIndex());
    this.checkAndPaginateOverflow(this.activePageIndex());
  }

  handleSaveCustomTemplate(newTpl: StyleTemplate): void { return this.formattingController.handleSaveCustomTemplate(newTpl); }

  applyActiveTableTitle(title: string): void {
    const objectId = this.activeTableObjectId();
    const trimmed = title.trim();
    if (!objectId || !trimmed) return;
    const existing = this.academic.objects().find(o => o.id === objectId);
    this.academic.caption({
      id: objectId,
      title: trimmed,
      note: existing?.note || '',
      sourceId: existing?.sourceId || '',
      attribution: existing?.attribution || '',
    });
    this.activeTableTitle.set(trimmed);
  }

  applyActiveImageTitle(title: string): void {
    const props = this.activeImageProps();
    const trimmed = title.trim();
    if (!props || !trimmed) return;
    const existing = this.academic.objects().find(o => o.id === props.objectId);
    this.academic.caption({
      id: props.objectId,
      title: trimmed,
      note: existing?.note || '',
      sourceId: existing?.sourceId || '',
      attribution: existing?.attribution || '',
    });
    this.activeImageProps.update(cur => (cur ? { ...cur, title: trimmed } : null));
  }

  resizeActiveImage(size: { width: number; height: number }): void {
    this.canvasEditor?.resizeSelectedImage(size.width, size.height);
  }

  alignActiveImage(align: 'left' | 'center' | 'right'): void {
    this.canvasEditor?.alignSelectedImage(align);
  }

  setActiveImageWrap(wrap: 'inline' | 'square' | 'tight' | 'behind' | 'infront'): void {
    this.canvasEditor?.setSelectedImageWrap(wrap);
  }

  moveActiveImage(pos: { x: number; y: number; pageIndex?: number }): void {
    this.canvasEditor?.moveSelectedImage(pos.x, pos.y, pos.pageIndex);
  }

  closeImagePropertiesSidebar(): void {
    this.canvasEditor?.clearSelectedImage();
  }

  get activeImageProperties(): WordSelectedImageProps | null {
    const img = this.canvasEditor?.selectedImage();
    const meta = this.canvasEditor?.selectedImageMeta();
    if (!img || !meta) return null;
    const geom = this.canvasGeometry();
    return {
      nodeId: img.nodeId,
      width: img.width,
      height: img.height,
      x: img.x,
      y: img.y,
      pageIndex: img.pageIndex,
      pageCount: Math.max(1, this.canvasEditor?.session?.displayLists.length ?? this.pages().length),
      wrap: meta.wrap,
      align: meta.align,
      sheetId: meta.sheetId,
      isDrawing: meta.isDrawing,
      maxWidth: Math.max(120, geom.width - geom.left - geom.right),
      pageWidth: geom.width,
      pageHeight: geom.height,
    };
  }

  addActiveImageCaption(): void {
    this.canvasEditor?.addCaptionToSelectedImage();
  }

  editActiveImageDrawing(): void {
    this.canvasEditor?.editSelectedDrawing();
  }

  deleteActiveImage(): void {
    this.canvasEditor?.deleteSelectedImage();
  }

  handleDeleteCustomTemplate(id: string): void { return this.formattingController.handleDeleteCustomTemplate(id); }

  handleApplyFontSizePt(pt: string, _fallbackCmd: string): void {
    const size = parseFloat(pt);
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (Number.isFinite(size) && size >= 1 && size <= 400 && this.canvasEditor.session.applyInlineStyle({ 'font-size': `${size}pt` })) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      return;
    }
    return this.formattingController.handleApplyFontSizePt(pt, _fallbackCmd);
  }

  handleApplyHeading(tag: string): void {
    if(tag==='CHAPTER'){
      if(this.canvasEnabled()&&this.canvasEditor?.session){if(this.canvasEditor.session.applyChapter()){this.canvasEditor.publishNow();this.updateSelectionFormats();}return;}
      this.formattingController.handleApplyHeading('H1');const range=window.getSelection()?.rangeCount?window.getSelection()!.getRangeAt(0):null;const element=range?.startContainer instanceof Element?range.startContainer:range?.startContainer.parentElement;const heading=element?.closest('h1');if(heading){heading.setAttribute('data-word-chapter','true');heading.querySelectorAll('[data-word-heading-number]').forEach(n=>n.remove());this.finishDocumentMutation();}
      return;
    }
    const activeTpl = this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0];
    const rule = activeTpl?.rules[tag as StyleTargetTag];
    if (rule) {
      this.handleApplyRuleToSelection(rule);
      return;
    }
    if (this.canvasEnabled() && this.canvasEditor?.session) return;
    return this.formattingController.handleApplyHeading(tag);
  }

  handleAddNewPageAt(insertAfterIndex: number): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const meta = this.captureCanvasMeta();
      if (this.canvasEditor.session.addNewPageAt(insertAfterIndex, meta)) {
        const next = this.canvasEditor.session.pages;
        this.pages.set(next);
        this.canvasEditor.publishNow();
        const nextActive = Math.min(insertAfterIndex + 1, next.length - 1);
        this.activePageIndex.set(nextActive);
        this.canvasEditor.jump(nextActive, 0);
        this.updateSelectionFormats();
        this.showToast(`Página insertada en la posición ${nextActive + 1}`);
      }
      return;
    }
    return this.layoutController.handleAddNewPageAt(insertAfterIndex);
  }

  handleInsertPageBreak(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const meta = this.captureCanvasMeta();
      const currentIdx = this.activePageIndex();
      if (this.canvasEditor.session.insertPageBreak(currentIdx, meta)) {
        const next = this.canvasEditor.session.pages;
        this.pages.set(next);
        this.canvasEditor.publishNow();
        const nextActive = Math.min(currentIdx + 1, next.length - 1);
        this.activePageIndex.set(nextActive);
        this.canvasEditor.jump(nextActive, 0);
        this.updateSelectionFormats();
        this.showToast(`Salto de página insertado (Página ${nextActive + 1})`);
      }
      return;
    }
    return this.layoutController.handleInsertPageBreak();
  }

  handleInsertSectionBreak(sectionConfig: SectionPageConfig = {}): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const meta = this.captureCanvasMeta();
      const currentIdx = this.activePageIndex();
      const cleanConfig = Object.keys(sectionConfig).length ? sectionConfig : undefined;
      if (this.canvasEditor.session.insertSectionBreak(currentIdx, cleanConfig, meta)) {
        const next = this.canvasEditor.session.pages;
        this.pages.set(next);
        this.canvasEditor.publishNow();
        const nextActive = Math.min(currentIdx + 1, next.length - 1);
        this.activePageIndex.set(nextActive);
        this.canvasEditor.jump(nextActive, 0);
        this.updateSelectionFormats();
        this.showToast(`Salto de sección insertado en Página ${nextActive + 1}`);
      }
      return;
    }
    return this.layoutController.handleInsertSectionBreak(sectionConfig);
  }

  handleUpdateSectionConfig(patch: Partial<SectionPageConfig>, targetPageIndex?: number): void {
    const pageIdx = targetPageIndex ?? this.activePageIndex();
    const resolved = this.resolvedPageSections();
    const sectionIdx = resolved[pageIdx]?.sectionIndex ?? 0;
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const meta = this.captureCanvasMeta();
      if (this.canvasEditor.session.updateSectionConfig(pageIdx, patch, meta)) {
        this.pages.set(this.canvasEditor.session.pages);
        this.canvasEditor.publishNow();
        if (sectionIdx === 0 && patch.differentFirstPage !== undefined) {
          this.handleUpdateLayout(prev => ({ ...prev, differentFirstPage: patch.differentFirstPage }));
        }
        this.updateSelectionFormats();
        this.showToast(`Configuración de la sección ${sectionIdx + 1} actualizada`);
      }
      return;
    }
    return this.layoutController.handleUpdateSectionConfig(patch, pageIdx);
  }

  handleDeletePage(indexToDelete: number): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const currentPages = this.canvasEditor.markedPages();
      if (currentPages.length <= 1) {
        this.showToast('El documento debe tener al menos 1 página');
        return;
      }
      if (indexToDelete < 0 || indexToDelete >= currentPages.length) return;
      const meta = this.captureCanvasMeta();
      const ok = this.canvasEditor.session.deletePage(indexToDelete, meta);
      if (ok) {
        const next = this.canvasEditor.session.pages;
        this.pages.set(next);
        this.canvasEditor.publishNow();
        const active = this.activePageIndex();
        const nextActive = Math.min(active > indexToDelete ? active - 1 : active, next.length - 1);
        this.activePageIndex.set(nextActive);
        this.canvasEditor.jump(nextActive, 0);
        this.updateSelectionFormats();
        this.showToast(`Página ${indexToDelete + 1} eliminada (Ctrl+Z para restaurar)`);
      }
      return;
    }
    return this.layoutController.handleDeletePage(indexToDelete);
  }

  handleInsertTable(rows: number, cols: number): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const template = this.styleTemplates().find(t => t.id === this.activeTemplateId());
      const isApa7 = template?.academicStyle === 'apa7' || Boolean(this.layoutConfig().apa);
      if (this.canvasEditor.session.insertTable(rows, cols, isApa7, this.activePageIndex(), template?.tableStyle)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast(`Tabla de ${cols} × ${rows} insertada en Página ${this.activePageIndex() + 1}`);
      }
      return;
    }
    return this.tablesController.handleInsertTable(rows, cols);
  }

  handleUpdateToc(): void {
    this.tocController.update();
  }

  handleInsertToc(): void {
    this.tocController.update(true);
  }

  handleInsertObjectIndex(kind: 'table' | 'figure'): void {
    this.tocController.updateObjectIndex(kind, true);
  }

  handleRemoveToc(): void {
    this.tocController.removeToc();
  }

  handleRemoveObjectIndex(kind: 'table' | 'figure'): void {
    this.tocController.removeObjectIndex(kind);
  }

  handleOpenAcademic(section?: AcademicSection): void {
    this.academic.show(section);
  }

  handleUpdateAcademic(): void {
    this.academic.update();
  }

  handleInsertBibliography(): void {
    this.academic.show();
    this.academic.bibliography();
  }

  handleCanvasTocNavigate(hit: { targetId?: string; pageIndex?: number; title?: string }): void {
    const liveHeading = hit.targetId ? this.headings().find(h => h.id === hit.targetId) : undefined;
    const title = hit.title || liveHeading?.text;
    const fallbackPage = liveHeading?.pageIndex ?? hit.pageIndex ?? 0;
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const loc = this.canvasEditor.session.findHeadingLocation(hit.targetId, title, fallbackPage);
      this.activePageIndex.set(loc.pageIndex);
      this.canvasEditor.jump(loc.pageIndex, loc.y);
      this.updateSelectionFormats();
      this.showToast(`Navegando a "${title || 'sección'}" en la Página ${loc.pageIndex + 1}`);
      return;
    }
    this.handleSelectHeadingInSidebar(hit.targetId || '', fallbackPage);
  }

  handleSelectHeadingInSidebar(id: string, pageIndex: number): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const liveHeading = this.headings().find(h => h.id === id);
      const loc = this.canvasEditor.session.findHeadingLocation(id, liveHeading?.text, pageIndex);
      this.activePageIndex.set(loc.pageIndex);
      this.canvasEditor.jump(loc.pageIndex, loc.y);
      this.updateSelectionFormats();
      return;
    }
    return this.navigationController.handleSelectHeadingInSidebar(id, pageIndex);
  }

  handleSelectTableInSidebar(tbl: TableItem): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const loc = this.canvasEditor.session.findTableLocation(tbl.pageIndex, tbl.tableIndexInPage, tbl.title);
      this.activePageIndex.set(loc.pageIndex);
      this.canvasEditor.jump(loc.pageIndex, loc.y);
      this.updateSelectionFormats();
      this.showToast(`Mostrando "${tbl.title}" en la Página ${loc.pageIndex + 1}`);
      return;
    }
    return this.tablesController.handleSelectTableInSidebar(tbl);
  }

  private applyPendingScroll(headingId: string): void { return this.navigationController.applyPendingScroll(headingId); }

  handleInsertChecklist(): void { return this.insertController.handleInsertChecklist(); }

  handleInsertImage(): void { return this.mediaController.handleInsertImage(); }

  handleImageFileSelected(e: Event): Promise<void> { return this.mediaController.handleImageFileSelected(e); }

  uploadAndInsertImageFile(file: File, pageIndex?: number): Promise<void> { return this.mediaController.uploadAndInsertImageFile(file, pageIndex); }

  onPagePaste(e: ClipboardEvent, pageIndex: number): Promise<void> { return this.mediaController.onPagePaste(e, pageIndex); }

  onPageDragOver(e: DragEvent): void { return this.mediaController.onPageDragOver(e); }

  onPageDrop(e: DragEvent, pageIndex: number): Promise<void> { return this.mediaController.onPageDrop(e, pageIndex); }

  private get savedRange(): Range | null { return this.formattingController.savedRange; }
  private set savedRange(value: Range | null) { this.formattingController.savedRange = value; }

  private saveSelection(): void { return this.formattingController.saveSelection(); }

  private restoreSelection(): void { return this.formattingController.restoreSelection(); }

  handleInsertLink(): void { return this.insertController.handleInsertLink(); }

  handleInsertDocumentReference(): void { return this.insertController.handleInsertDocumentReference(); }

  handleInsertBlockquote(): void { return this.insertController.handleInsertBlockquote(); }

  handleInsertCodeBlock(lang: string): void { return this.insertController.handleInsertCodeBlock(lang); }

  handleInsertCalloutBox(): void { return this.insertController.handleInsertCalloutBox(); }

  handleInsertChartTable(): void {
    if (this.isReadMode()) return;
    this.editingSheetId.set(null);
    this.sheetModalInitialState.set(null);
    this.sheetModalOpen.set(true);
  }

  openSheetEditorById(id: string): void {
    if (this.isReadMode()) return;
    const saved = this.embeddedSheets()[id];
    if (!saved) return;
    this.editingSheetId.set(id);
    this.sheetModalInitialState.set(saved);
    this.sheetModalOpen.set(true);
  }

  onDocumentDoubleClick(event: MouseEvent): void {
    if (this.isReadMode()) return;
    const target = event.target as HTMLElement | null;
    const el = target?.closest?.('[data-weave-sheet-id]') as HTMLElement | null;
    const sheetId = el?.getAttribute('data-weave-sheet-id');
    if (sheetId && this.embeddedSheets()[sheetId]) {
      event.preventDefault();
      this.openSheetEditorById(sheetId);
      return;
    }
    // Canvas mode: only open when double-click actually hits an embedded sheet image/chart
    if (target?.tagName === 'CANVAS' && this.canvasEditor?.session) {
      const pageIdx = Number(target.getAttribute('data-canvas-index'));
      const displayList = Number.isInteger(pageIdx) ? this.canvasEditor.session.displayLists[pageIdx] : undefined;
      if (!displayList) return;
      const rect = target.getBoundingClientRect();
      const scale = Math.max(0.1, this.zoom() / 100);
      const x = (event.clientX - rect.left) / scale;
      const y = (event.clientY - rect.top) / scale;
      const imageHit = this.canvasEditor.session.hitImage(displayList.id, x, y);
      if (imageHit) {
        const sheetId = this.findSheetIdForCanvasNode(imageHit.nodeId);
        if (sheetId && this.embeddedSheets()[sheetId]) {
          event.preventDefault();
          this.openSheetEditorById(sheetId);
        }
      }
    }
  }

  private findSheetIdForCanvasNode(nodeId: string): string | null {
    const sections = this.canvasEditor?.session?.engine.getSections() ?? [];
    for (const sec of sections) {
      const stack: unknown[] = [...sec.model.state.roots];
      while (stack.length) {
        const node = stack.pop() as {
          id?: string;
          attributes?: Record<string, string>;
          children?: unknown[];
        } | null;
        if (!node || typeof node !== 'object') continue;
        if (node.id === nodeId) {
          return node.attributes?.['data-weave-sheet-id'] ?? null;
        }
        if (Array.isArray(node.children)) {
          for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
        }
      }
    }
    return null;
  }

  handleSaveSheetModal(payload: WordSheetInsertPayload): void {
    this.embeddedSheets.update((prev) => ({
      ...prev,
      [payload.id]: payload.state,
    }));
    if (payload.editing && payload.saveInPlace) {
      const updated = this.updateEmbeddedSheetInPlace(
        this.pages(),
        payload.id,
        payload.tableHtml,
        payload.chartDataUrl,
        payload.chartTitle,
      );
      if (updated.updated) {
        this.pages.set(updated.pages);
        this.loadedModelSections.set(undefined);
      }
      this.scheduleAutoSave(this.collectDocData());
      this.closeSheetModal();
      return;
    }
    if (payload.editing) {
      const updated = this.replaceEmbeddedSheetHtml(this.pages(), payload.id, payload.html);
      if (updated.replaced) {
        this.pages.set(updated.pages);
        this.loadedModelSections.set(undefined);
        this.scheduleAutoSave(this.collectDocData());
        this.closeSheetModal();
        return;
      }
    }
    this.insertHtmlAtCursorOrActivePage(payload.html);
    this.scheduleAutoSave(this.collectDocData());
    this.closeSheetModal();
  }

  private updateEmbeddedSheetInPlace(
    pages: DocumentPage[],
    sheetId: string,
    tableHtml?: string,
    chartDataUrl?: string,
    chartTitle?: string,
  ): { pages: DocumentPage[]; updated: boolean } {
    if (typeof DOMParser === 'undefined') return { pages, updated: false };
    let updated = false;
    const nextPages = pages.map((page) => {
      if (!page.html.includes(sheetId)) return page;
      const doc = new DOMParser().parseFromString(`<div>${page.html}</div>`, 'text/html');
      const root = doc.body.firstElementChild as HTMLElement | null;
      if (!root) return page;
      let pageChanged = false;
      const nodes = Array.from(root.querySelectorAll(`[data-weave-sheet-id="${sheetId}"]`));
      for (const node of nodes) {
        if (node.tagName === 'TABLE' && tableHtml) {
          const tpl = doc.createElement('div');
          tpl.innerHTML = tableHtml;
          const nextTable = tpl.firstElementChild;
          if (nextTable) {
            for (const attr of Array.from(node.attributes)) {
              if (attr.name.startsWith('data-word-')) {
                nextTable.setAttribute(attr.name, attr.value);
              }
            }
            node.replaceWith(nextTable);
            pageChanged = true;
          }
        } else if (node.tagName === 'IMG' && chartDataUrl) {
          node.setAttribute('src', chartDataUrl);
          if (chartTitle) node.setAttribute('alt', chartTitle);
          pageChanged = true;
        }
      }
      if (!pageChanged) return page;
      updated = true;
      return { ...page, html: root.innerHTML };
    });
    return { pages: nextPages, updated };
  }

  private replaceEmbeddedSheetHtml(
    pages: DocumentPage[],
    sheetId: string,
    replacementHtml: string
  ): { pages: DocumentPage[]; replaced: boolean } {
    if (typeof DOMParser === 'undefined') return { pages, replaced: false };
    let replaced = false;
    const nextPages = pages.map((page) => {
      if (!page.html.includes(sheetId)) return page;
      const doc = new DOMParser().parseFromString(`<div>${page.html}</div>`, 'text/html');
      const root = doc.body.firstElementChild as HTMLElement | null;
      if (!root) return page;
      const nodes = Array.from(root.querySelectorAll(`[data-weave-sheet-id="${sheetId}"]`));
      if (!nodes.length) return page;
      const first = nodes[0];
      const anchor = first.tagName === 'IMG' && first.parentElement?.tagName === 'P' ? first.parentElement : first;
      const tpl = doc.createElement('div');
      tpl.innerHTML = replacementHtml;
      anchor.before(...Array.from(tpl.childNodes));
      for (const node of nodes) {
        const toRemove = node.tagName === 'IMG' && node.parentElement?.tagName === 'P' && node.parentElement.children.length === 1
          ? node.parentElement
          : node;
        toRemove.remove();
      }
      replaced = true;
      return { ...page, html: root.innerHTML };
    });
    return { pages: nextPages, replaced };
  }

  closeSheetModal(): void {
    this.sheetModalOpen.set(false);
    this.editingSheetId.set(null);
    this.sheetModalInitialState.set(null);
  }

  handleInsertAudioPlaceholder(): void { return this.insertController.handleInsertAudioPlaceholder(); }

  handleInsertVideoPlaceholder(): void { return this.insertController.handleInsertVideoPlaceholder(); }

  insertHtmlAtCursorOrActivePage(html: string, keepInlineCaret = false): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.insertHtml(html, keepInlineCaret, this.activePageIndex())) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      return;
    }
    return this.insertController.insertHtmlAtCursorOrActivePage(html, keepInlineCaret);
  }

  handleInsertShape(shapeId: string): void { return this.mediaController.handleInsertShape(shapeId); }
  beginArtworkChange(): void { return this.mediaController.beginArtworkChange(); }
  updateArtwork(id: string, geometry: Pick<DocFloatingArtwork, 'x' | 'y' | 'width' | 'height'>): void { return this.mediaController.updateArtwork(id, geometry); }
  finishArtworkChange(): void { return this.mediaController.finishArtworkChange(); }
  removeArtwork(id: string): void { return this.mediaController.removeArtwork(id); }

  handleInsertSmartArt(item: SmartArtItem): void { return this.mediaController.handleInsertSmartArt(item); }

  openSmartArtInDrawingCanvas(item: SmartArtItem): void {
    this.smartArtModalOpen.set(false);
    if (this.isReadMode()) return;
    const categoryToPreset: Record<string, DiagramPresetKind> = {
      list: 'smartart-list',
      process: 'smartart-process',
      cycle: 'smartart-cycle',
      hierarchy: 'smartart-hierarchy',
      relationship: 'smartart-relationship',
      matrix: 'smartart-matrix',
      pyramid: 'smartart-pyramid',
      picture: 'smartart-list',
    };
    const presetKind = categoryToPreset[item.category] ?? 'smartart-list';
    const elements = createDiagramPreset(presetKind, 420, 260, '#1e293b');
    this.editingDrawingTarget.set(null);
    this.drawingInitialScene.set(normalizeCanvasScene({ elements }));
    this.drawingModalSeq += 1;
    this.drawingModalKey.set(`doc-smartart-${item.id}-${this.drawingModalSeq}`);
    this.drawingModalOpen.set(true);
  }

  handleInsertIcon(iconName: string): void { return this.mediaController.handleInsertIcon(iconName); }

  handleInsert3dModel(): void { return this.mediaController.handleInsert3dModel(); }

  handleInsertScreenshot(): void { return this.mediaController.handleInsertScreenshot(); }

  handlePanoramicScreenshotCapture(bounds: DocumentCaptureBounds): Promise<void> {
    return this.mediaController.capturePanoramicScreenshot(bounds, this.mainScrollRef?.nativeElement ?? null);
  }

  handleInsertComment(): void { return this.insertController.handleInsertComment(); }

  openNewCommentPanel(): void { this.reviewController.openNewComment(); }
  toggleCommentsPanel(): void { this.reviewController.toggleCommentsPanel(); }
  createComment(text: string, author?: string) { return this.reviewController.createComment(text, author); }
  replyToComment(commentId: string, text: string, author?: string): boolean { return this.reviewController.replyToComment(commentId, text, author); }
  resolveComment(commentId: string, resolved = true): boolean { return this.reviewController.resolveComment(commentId, resolved); }
  deleteComment(commentId: string): boolean { return this.reviewController.deleteComment(commentId); }
  selectComment(commentId: string): void { this.reviewController.selectComment(commentId); }
  toggleTrackChanges(enabled?: boolean): void { this.reviewController.toggleTrackChanges(enabled); }
  toggleHideCommentsOnExport(hide?: boolean): void { this.reviewController.toggleHideCommentsOnExport(hide); }
  acceptRevision(revId: string): boolean { return this.reviewController.acceptRevision(revId); }
  rejectRevision(revId: string): boolean { return this.reviewController.rejectRevision(revId); }
  acceptAllRevisions(): boolean { return this.reviewController.acceptAllRevisions(); }
  rejectAllRevisions(): boolean { return this.reviewController.rejectAllRevisions(); }
  jumpToRevision(revId: string): void { this.reviewController.jumpToRevision(revId); }

  handleFocusFooterArea(): void {
    if (this.canvasEnabled() && this.canvasEditor) {
      this.handleUpdateLayout(prev => ({ ...prev, showHeaderFooter: true }));
      this.canvasEditor.openHeaderFooterEditor('footer', this.activePageIndex());
      return;
    }
    return this.navigationController.handleFocusFooterArea();
  }

  handleInsertPageNumber(): void { return this.insertController.handleInsertPageNumber(); }

  handleInsertTextBox(): void { return this.insertController.handleInsertTextBox(); }

  handleInsertNote(): void { return this.insertController.handleInsertNote(); }

  handleInsertWordArt(preset: WordArtPreset): void { return this.insertController.handleInsertWordArt(preset); }

  handleInsertDropCap(): void { return this.insertController.handleInsertDropCap(); }

  handleInsertSignatureLine(): void { return this.insertController.handleInsertSignatureLine(); }

  handleInsertDateTime(): void { return this.insertController.handleInsertDateTime(); }

  handleInsertSymbol(symbol: string): void { return this.insertController.handleInsertSymbol(symbol); }

  handleInsertDrawingCanvas(): void {
    if (this.isReadMode()) return;
    this.editingDrawingTarget.set(null);
    this.drawingInitialScene.set(null);
    this.drawingModalSeq += 1;
    this.drawingModalKey.set(`doc-drawing-${this.drawingModalSeq}`);
    this.drawingModalOpen.set(true);
  }

  handleEditDrawing(target: { drawingId: string; nodeId?: string }): void {
    if (this.isReadMode() || !target.drawingId) return;
    const scene = this.drawings()[target.drawingId];
    this.editingDrawingTarget.set(target);
    this.drawingInitialScene.set(scene ? JSON.parse(JSON.stringify(scene)) : null);
    this.drawingModalSeq += 1;
    this.drawingModalKey.set(`doc-drawing-${target.drawingId}-${this.drawingModalSeq}`);
    this.drawingModalOpen.set(true);
  }

  handleEditDrawingArtwork(art: DocFloatingArtwork): void {
    if (this.isReadMode() || art.kind !== 'drawing') return;
    this.handleEditDrawing({ drawingId: art.id });
  }

  handleSaveDrawing(payload: WordDrawingSavePayload): void {
    const target = this.editingDrawingTarget();
    this.mediaController.handleSaveDrawing(payload, target, (nodeId, width, height) => {
      if (this.canvasEnabled() && this.canvasEditor?.session) {
        if (this.canvasEditor.session.resizeImage(nodeId, width, height)) {
          this.canvasEditor.publishNow();
        }
      }
    });
    this.drawingModalOpen.set(false);
    this.editingDrawingTarget.set(null);
    this.drawingInitialScene.set(null);
  }

  closeDrawingModal(): void {
    this.drawingModalOpen.set(false);
    this.editingDrawingTarget.set(null);
    this.drawingInitialScene.set(null);
  }

  handleApplyLineHeight(lineHeight: string): void { this.onRibbonCommand({ command: 'lineHeight', value: lineHeight }); }

  handleCopyFormat(): void {
    if (this.formatPainterActive()) {
      this.formatPainterActive.set(false);
      this.copiedInlineStyle.set(null);
      return;
    }
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const ctx = this.canvasEditor.session.getSelectionContext();
      if (!ctx) return;
      const template = this.styleTemplates().find(t => t.id === this.activeTemplateId()) || this.styleTemplates()[0];
      const headingRule = template.rules[ctx.formats.heading as StyleTargetTag] || template.rules.P;
      const rule: ElementStyleRule = {
        ...headingRule,
        fontFamily: ctx.formats.fontName || headingRule.fontFamily,
        fontSizePt: parseFloat(ctx.formats.fontSize) || headingRule.fontSizePt,
        bold: ctx.formats.bold,
        italic: ctx.formats.italic,
        underline: ctx.formats.underline,
        color: '#000000',
        align: ctx.formats.justifyCenter ? 'center' : ctx.formats.justifyRight ? 'right' : ctx.formats.justifyFull ? 'justify' : 'left',
        lineHeight: parseFloat(ctx.formats.lineHeight) || headingRule.lineHeight,
      };
      this.copiedInlineStyle.set(rule);
      this.formatPainterActive.set(true);
      this.showToast('Formato copiado: selecciona texto para aplicarlo');
      return;
    }
    return this.formattingController.handleCopyFormat();
  }

  handleEditorMouseUp(e: MouseEvent): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) return;
    this.mediaController.handleEditorMouseUp(e);
    this.tablesController.refreshSelection();
  }

  handleCanvasLatexEdit(hit: { nodeId: string; latex: string }): void {
    this.editingLatexElement.set(null);
    this.editingLatexNodeId.set(hit.nodeId);
    this.editingLatexCode.set(hit.latex);
    this.latexModalOpen.set(true);
    this.showToast(`Editando fórmula LaTeX existente: ${hit.latex}`);
  }

  handleInsertOrUpdateLatexFormula(latexCode: string): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const formulaHtml = this.latexRenderer.buildDocumentFormulaBlockHtml(latexCode);
      const editingId = this.editingLatexNodeId();
      if (this.canvasEditor.session.insertOrUpdateLatexFormula(formulaHtml, editingId, this.activePageIndex())) {
        this.editingLatexNodeId.set(null);
        this.editingLatexElement.set(null);
        this.editingLatexCode.set(undefined);
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast(
          editingId
            ? 'Fórmula LaTeX actualizada en la página'
            : `Fórmula LaTeX insertada en la Página ${this.activePageIndex() + 1} (haz clic sobre ella para editarla o eliminarla)`
        );
        return;
      }
    }
    return this.mediaController.handleInsertOrUpdateLatexFormula(latexCode);
  }

  handleDeleteExistingLatexFormula(): void {
    const editingId = this.editingLatexNodeId();
    if (this.canvasEnabled() && this.canvasEditor?.session && editingId) {
      if (this.canvasEditor.session.deleteLatexFormula(editingId)) {
        this.editingLatexNodeId.set(null);
        this.editingLatexElement.set(null);
        this.editingLatexCode.set(undefined);
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast('Fórmula LaTeX eliminada del documento (Ctrl+Z para restaurar)');
        return;
      }
    }
    return this.mediaController.handleDeleteExistingLatexFormula();
  }

  updateTableResizeCursor(event: PointerEvent): void { return this.tablesController.updateTableResizeCursor(event); }

  startTableResize(event: PointerEvent, pageIndex: number): void { return this.tablesController.startTableResize(event, pageIndex); }

  modifyActiveTable(
    action: 'addRow' | 'addRowAbove' | 'addRowBelow' | 'addCol' | 'addColLeft' | 'addColRight' | 'delRow' | 'delCol' | 'delTable' | 'splitCell',
  ): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.modifyTable(action)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      return;
    }
    return this.tablesController.modifyActiveTable(action);
  }

  @HostListener('document:keydown.escape')
  onEscapeCloseTableContextMenu(): void {
    if (this.tableContextMenu()) {
      this.tableContextMenu.set(null);
    }
  }

  @HostListener('document:keydown', ['$event'])
  onLocalSaveShortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && this.active() && this.localDocxMode()) {
      event.preventDefault();
      void this.saveLocalDocx();
    }
  }

  openTableContextMenu(clientX: number, clientY: number): void {
    if (this.isReadMode()) return;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
    const x = Math.max(8, Math.min(clientX, vw - 240));
    const y = Math.max(8, Math.min(clientY, vh - 360));
    this.tableContextMenu.set({ x, y });
  }

  closeTableContextMenu(): void {
    this.tableContextMenu.set(null);
  }

  onPageDomContextMenu(event: MouseEvent, pageIndex: number): void {
    if (this.isReadMode()) return;
    const target = event.target as HTMLElement | null;
    const cell = target?.closest('td, th') as HTMLTableCellElement | null;
    if (!cell) return;
    event.preventDefault();
    this.activePageIndex.set(pageIndex);
    this.activeTableCell.set(cell);
    const vAlign = cell.style.verticalAlign;
    this.activeTableVerticalAlign.set(vAlign === 'middle' || vAlign === 'bottom' ? vAlign : 'top');
    const tbl = cell.closest('table') as HTMLTableElement | null;
    this.activeTableRepeatHeader.set(tbl?.dataset['repeatHeader'] !== 'false');
    this.openTableContextMenu(event.clientX, event.clientY);
  }

  runContextTableAction(
    action: 'addRowAbove' | 'addRowBelow' | 'addColLeft' | 'addColRight' | 'delRow' | 'delCol' | 'delTable' | 'splitCell',
  ): void {
    this.modifyActiveTable(action);
    this.closeTableContextMenu();
  }

  setTableCellBackground(color: string | null): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.setTableCellBackground(color)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      this.closeTableContextMenu();
      return;
    }
    this.tablesController.setCellBackground(color);
    this.closeTableContextMenu();
  }

  setTableCellVerticalAlign(align: 'top' | 'middle' | 'bottom'): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.setTableCellVerticalAlign(align)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
      }
      this.closeTableContextMenu();
      return;
    }
    this.tablesController.setCellVerticalAlign(align);
    this.activeTableVerticalAlign.set(align);
    this.closeTableContextMenu();
  }

  toggleTableHeaderRepeat(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.toggleTableHeaderRepeat()) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast(
          this.activeTableRepeatHeader()
            ? 'Encabezado repetido automáticamente en cada página'
            : 'Repetición de encabezado desactivada en esta tabla',
        );
      }
      this.closeTableContextMenu();
      return;
    }
    const enabled = this.tablesController.toggleHeaderRepeat();
    this.activeTableRepeatHeader.set(enabled);
    this.showToast(
      enabled
        ? 'Encabezado repetido automáticamente en cada página'
        : 'Repetición de encabezado desactivada en esta tabla',
    );
    this.closeTableContextMenu();
  }

  toggleTableRowTopBorder(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.toggleTableRowTopBorder()) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast(
          this.activeTableRowTopBorder()
            ? 'Borde superior agregado a la fila de la tabla'
            : 'Borde superior quitado de la fila de la tabla',
        );
      }
      return;
    }
    const enabled = this.tablesController.toggleRowTopBorder();
    this.activeTableRowTopBorder.set(enabled);
  }

  handleSetTableCellPadding(paddingPt: number): void {
    if (!this.documentReady() || this.isReadMode()) return;
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.setTableCellPadding(paddingPt)) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast('Margen de celda actualizado');
      }
      return;
    }
    const table = this.activeTableCell()?.closest('table');
    if (!table) return;
    this.pushUndoSnapshot();
    Array.from(table.querySelectorAll<HTMLTableCellElement>('td, th')).forEach((cell) => {
      cell.style.padding = `${paddingPt}pt`;
    });
    this.commitPageDomToState(this.activePageIndex());
    this.checkAndPaginateOverflow(this.activePageIndex());
    this.showToast('Margen de celda actualizado');
  }

  handleDistributeColumns(): void {
    if (!this.documentReady() || this.isReadMode()) return;
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const tableId = this.canvasEditor.session.getSelectionContext()?.table?.tableId;
      if (!tableId) return;
      const tblDisplay = this.canvasEditor.session.displayLists
        .flatMap((p) => p.tables || [])
        .find((t) => t.tableId === tableId);
      const colCount = tblDisplay?.columns.length || 0;
      if (colCount > 0) {
        const equalPct = Array.from({ length: colCount }, () => Math.round((100 / colCount) * 100) / 100);
        if (this.canvasEditor.session.resizeTableColumn(tableId, 0, equalPct)) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          this.showToast('Columnas distribuidas uniformemente');
        }
      }
      return;
    }
    const table = this.activeTableCell()?.closest('table');
    if (!table) return;
    this.pushUndoSnapshot();
    const rows = Array.from(table.rows);
    const maxCols = Math.max(...rows.map((r) => r.cells.length), 0);
    if (maxCols > 0) {
      const pct = `${(100 / maxCols).toFixed(2)}%`;
      for (const row of rows) {
        for (const cell of Array.from(row.cells)) {
          cell.style.width = pct;
        }
      }
    }
    this.commitPageDomToState(this.activePageIndex());
    this.checkAndPaginateOverflow(this.activePageIndex());
    this.showToast('Columnas distribuidas uniformemente');
  }

  handleFileImport(e: Event): Promise<void> { return this.filesController.handleFileImport(e); }

  jumpToPage(pageIdx: number): void { if(this.canvasEnabled()&&this.canvasEditor?.session){this.activePageIndex.set(pageIdx);this.canvasEditor.jump(pageIdx);return;}return this.navigationController.jumpToPage(pageIdx); }

  handleFocusHeaderArea(): void {
    if (this.canvasEnabled() && this.canvasEditor) {
      this.handleUpdateLayout(prev => ({ ...prev, showHeaderFooter: true }));
      this.canvasEditor.openHeaderFooterEditor('header', this.activePageIndex());
      return;
    }
    return this.navigationController.handleFocusHeaderArea();
  }

  handleCanvasHeaderFooterChange(patch: {
    headerHtml?: string;
    footerHtml?: string;
    differentFirstPage?: boolean;
    pageIndex?: number;
  }): void {
    const { differentFirstPage, pageIndex, headerHtml, footerHtml } = patch;
    if (differentFirstPage !== undefined) {
      this.handleUpdateSectionConfig({ differentFirstPage }, pageIndex);
    }
    if (headerHtml !== undefined || footerHtml !== undefined) {
      const idx = pageIndex ?? this.activePageIndex();
      const info = this.resolvedPageSections()[idx];
      const pages = this.pages();
      const hasSectionOverride =
        info &&
        info.sectionIndex > 0 &&
        ((headerHtml !== undefined && pages.find((_p, i) => i === idx || this.resolvedPageSections()[i]?.sectionIndex === info.sectionIndex)?.sectionConfig?.headerHtml !== undefined) ||
          (footerHtml !== undefined && pages.find((_p, i) => i === idx || this.resolvedPageSections()[i]?.sectionIndex === info.sectionIndex)?.sectionConfig?.footerHtml !== undefined));
      if (hasSectionOverride) {
        this.handleUpdateSectionConfig({
          ...(headerHtml !== undefined ? { headerHtml } : {}),
          ...(footerHtml !== undefined ? { footerHtml } : {}),
        }, idx);
      } else {
        this.handleUpdateLayout(prev => ({
          ...prev,
          ...(headerHtml !== undefined ? { headerHtml } : {}),
          ...(footerHtml !== undefined ? { footerHtml } : {}),
        }));
      }
    }
  }

  handleUpdateLayout(updater: (prev: DocumentLayoutConfig) => DocumentLayoutConfig): void { return this.layoutController.handleUpdateLayout(updater); }

  handleSetDarkMode(dark: boolean): void { return this.layoutController.handleSetDarkMode(dark); }

  openLatexModal(): void { this.editingLatexNodeId.set(null); return this.mediaController.openLatexModal(); }

  onCloseLatexModal(): void { this.editingLatexNodeId.set(null); return this.mediaController.onCloseLatexModal(); }

  onRibbonCommand(event: { command: string; value?: string }): void {
    if(event.command==='chapter'){this.handleApplyHeading('CHAPTER');return;}
    const { command, value } = event;
    if (['undo', 'redo', 'toggleMarks', 'find', 'replace'].includes(command)) {
      return this.formattingController.onRibbonCommand(event);
    }
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      const session = this.canvasEditor.session;
      if (command === 'headingNumbering') {
        if (!this.documentReady() || this.isReadMode()) return;
        session.pushMetaSnapshot(this.captureCanvasMeta());
        this.headingNumbering.set(value === 'on');
        this.canvasEditor.publishNow(
          this.canvasGeometry(),
          this.canvasDefaults(),
          this.canvasStyleTemplate(),
          this.headingNumbering(),
        );
        this.updateSelectionFormats();
        this.scheduleAutoSave(this.collectDocData());
        this.showToast(
          value === 'on'
            ? 'Títulos H1–H6 vinculados a la numeración 1, 1.1, 1.1.1'
            : 'Numeración automática de títulos desactivada',
        );
        return;
      }
      if (command === 'removeFormat') {
        if (!this.documentReady() || this.isReadMode()) return;
        this.applyRemoveFormatCanvas();
        return;
      }
      if (['bold', 'italic', 'underline', 'strikeThrough', 'subscript', 'superscript', 'insertUnorderedList', 'insertOrderedList', 'foreColor', 'hiliteColor', 'backColor', 'fontName', 'justifyLeft', 'justifyCenter', 'justifyRight', 'justifyFull', 'insertHTML', 'createLink', 'formatBlock', 'insertHorizontalRule'].includes(command)) {
        this.executeCommand(command, value);
        return;
      }
      if (command === 'listStyle' && value) {
        if (session.applyListStyle(value, this.canvasStyleTemplate())) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          return;
        }
      }
      if (command === 'fontSizePt' || command === 'growFont' || command === 'shrinkFont') {
        const presets = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
        const current = parseFloat(this.formats().fontSize) || 11;
        const size = command === 'fontSizePt' ? Number(value) : command === 'growFont'
          ? presets.find(s => s > current) ?? Math.min(400, current + 2)
          : [...presets].reverse().find(s => s < current) ?? Math.max(1, current - 1);
        this.handleApplyFontSizePt(String(size), '7');
        return;
      }
      if (command === 'lineHeight' && value) {
        if (session.applyBlockStylePatch({ 'line-height': value }, { 'data-word-line-spacing': value })) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          return;
        }
      }
      if (command === 'spaceBefore' && value !== undefined) {
        if (session.applyBlockStylePatch({ 'margin-top': `${parseFloat(value) || 0}pt` })) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          return;
        }
      }
      if (command === 'spaceAfter' && value !== undefined) {
        if (session.applyBlockStylePatch({ 'margin-bottom': `${parseFloat(value) || 0}pt` })) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          return;
        }
      }
      if (command === 'indent' || command === 'outdent') {
        if (session.adjustBlockIndent(command === 'indent' ? 24 : -24)) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          return;
        }
      }
      if (command === 'selectAllDocument') {
        session.selectAll();
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        return;
      }
      if (command === 'selectCurrentParagraph') {
        if (session.selectCurrentParagraph()) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'selectPage') {
        if (session.selectPage(this.activePageIndex())) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'changeCase' && value) {
        if (session.changeCase(value)) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'textEffect') {
        if (session.applyTextEffect(value || 'none')) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'paragraphShading') {
        if (session.applyBlockStylePatch({ 'background-color': value || 'transparent' })) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'paragraphBorder') {
        const borderPatch: Record<string, string | null> = {
          border: null,
          'border-top': null,
          'border-bottom': null,
        };
        if (value === 'all') borderPatch['border'] = '1px solid currentColor';
        else if (value === 'top') borderPatch['border-top'] = '1px solid currentColor';
        else if (value === 'bottom') borderPatch['border-bottom'] = '1px solid currentColor';
        if (session.applyBlockStylePatch(borderPatch)) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'sortParagraphs') {
        if (session.sortSelectedParagraphs(value === 'desc' ? 'desc' : 'asc')) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'multilevelList') {
        if (session.applyMultilevelList()) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
        }
        return;
      }
      if (command === 'restartListNumbering') {
        if (session.restartListNumbering(1)) {
          this.canvasEditor.publishNow();
          this.updateSelectionFormats();
          this.showToast('Numeración de lista reiniciada en 1');
        }
        return;
      }
      return;
    }
    return this.formattingController.onRibbonCommand(event);
  }

  openDocumentSearch(mode: 'find' | 'replace'): void { return this.searchController.openDocumentSearch(mode); }

  updateSearchConfig(patch: Partial<WordSearchConfig>): void { return this.searchController.updateSearchConfig(patch); }

  handleSearchAction(action: WordSearchAction): void { return this.searchController.handleSearchAction(action); }

  resetDocumentSearch(): void { return this.searchController.resetDocumentSearch(); }

  findNextMatch(backwards = false): void { return this.searchController.findNextMatch(backwards); }

  replaceDocumentMatches(all = false): void { return this.searchController.replaceDocumentMatches(all); }

  exportWord(): Promise<void> { return this.filesController.exportWord(); }

  openLocalDocx(): Promise<void> { return this.filesController.openLocalDocxFile(); }

  saveLocalDocx(): Promise<void> { return this.filesController.saveLocalDocxFile(); }

  exportLegacyDoc(): Promise<void> { return this.filesController.exportLegacyDoc(); }

  exportPdf(): Promise<void> { return this.filesController.exportPdf(); }

  exportHtml(): Promise<void> { return this.filesController.exportHtml(); }

  exportMarkdown(): void { return this.filesController.exportMarkdown(); }

  exportTxt(): void { return this.filesController.exportTxt(); }

  exportWordFromHeader(): Promise<void> { return this.filesController.exportWordFromHeader(); }

  dismissExportFeedback(): void {
    this.filesController.clearExportFeedback();
    this.clearToast();
  }

  openFilePicker(): void { return this.navigationController.openFilePicker(); }

  exitFocusOrRead(): void { return this.navigationController.exitFocusOrRead(); }

  handleOutlineClick(h: HeadingItem): void {
    this.viewMode.set('print');
    setTimeout(() => this.handleSelectHeadingInSidebar(h.id, h.pageIndex), 0);
  }

  onDeletePageClick(e: Event, pageIndex: number): void { return this.navigationController.onDeletePageClick(e, pageIndex); }

  onDocTitleInput(e: Event): void { return this.navigationController.onDocTitleInput(e); }

  onPageNumberChange(e: Event): void {
    const val = parseInt((e.target as HTMLInputElement).value, 10);
    if (!isNaN(val)) this.jumpToPage(val - 1);
  }

  onZoomInput(e: Event): void { return this.navigationController.onZoomInput(e); }
  setDocumentZoom(percent: number): void {
    if (this.viewport.isMobile()) this.mobileManualZoom.set(true);
    this.navigationController.setDocumentZoom(percent);
  }
  onPageWheel(event: WheelEvent): void { this.navigationController.onPageWheel(event); }

  onHeaderInput(e: Event): void { return this.layoutController.onHeaderInput(e); }

  onFooterInput(e: Event): void { return this.layoutController.onFooterInput(e); }

  private applyActiveListRules(): void { return this.formattingController.applyActiveListRules(); }

  onPageInput(e: Event, pageIndex: number): void { return this.inputController.onPageInput(e, pageIndex); }

  onPageBeforeInput(event: Event, pageIndex: number): void { return this.inputController.onPageBeforeInput(event, pageIndex); }

  onPageCompositionStart(): void { return this.inputController.onPageCompositionStart(); }

  onPageCompositionEnd(pageIndex: number): void { return this.inputController.onPageCompositionEnd(pageIndex); }

  onPageKeyDown(e: KeyboardEvent, pageIndex: number): void { if (e.key === 'Escape') this.clearObjectSelection(); return this.inputController.onPageKeyDown(e, pageIndex); }

  /** Keep contentEditable's empty state as a real paragraph after Ctrl+A + Delete. */

  activeTableToolsVisible(): boolean { return this.tablesController.activeTableToolsVisible(); }

  pagePaddingTop(): number { return this.layoutController.pagePaddingTop(); }

  pagePaddingRight(): number { return this.layoutController.pagePaddingRight(); }

  pagePaddingBottom(): number { return this.layoutController.pagePaddingBottom(); }

  pagePaddingLeft(): number { return this.layoutController.pagePaddingLeft(); }

  maxOf(a: number, b: number): number {
    return Math.max(a, b);
  }
  get imageResizeBox() { return this.imagesController.box; }
  get tableMergeBox() { return this.tablesController.mergeBox; }
  get isImageResizing(): boolean { return this.imagesController.resizing; }
  clearObjectSelection(): void { this.imagesController.clear(); this.tablesController.clearSelection(); }
  refreshObjectOverlays(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) return;
    this.imagesController.refresh();
    this.tablesController.refreshSelection();
  }
  startImageResize(event: PointerEvent): void { this.imagesController.start(event); }
  canMergeTableCells(): boolean {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      return this.canvasEditor.session.canMergeTableCells();
    }
    return this.tablesController.canMergeCells();
  }
  combineTableCells(): void {
    if (this.canvasEnabled() && this.canvasEditor?.session) {
      if (this.canvasEditor.session.mergeSelectedTableCells()) {
        this.canvasEditor.publishNow();
        this.updateSelectionFormats();
        this.showToast('Celdas combinadas');
        return;
      }
    }
    this.tablesController.combineCells();
  }
  noteEmbeddedFocus(): void {
    if (this.embeddedMode) {
      this.editorFocused.emit();
    }
  }

  recordEmittedBlockHtml(html: string): void {
    this.lastEmittedBlockHtml = html;
  }

  onPagePointerDown(event: PointerEvent, pageIndex: number): void {
    if (this.imagesController.select(event, pageIndex)) { this.tablesController.clearSelection(); return; }
    this.imagesController.clear();
    if (!this.tablesController.selectCell(event, pageIndex)) this.tablesController.startTableResize(event, pageIndex);
  }

}
