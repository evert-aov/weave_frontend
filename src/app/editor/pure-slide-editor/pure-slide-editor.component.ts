import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { Note, NoteSummary } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { I18nService } from '../../core/services/i18n.service';
import { DocumentExportBridgeService } from '../../export/services/document-export-bridge.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import {
  SLIDE_THEMES,
  SlideElement,
  SlidePage,
  SlideThemeId,
  WeaveSlideDeck,
  createDefaultSlideDeck,
} from './slide-deck.model';
import {
  SLIDE_HEIGHT,
  SLIDE_WIDTH,
  drawSlideCanvas,
  hitTestSlideElement,
} from './slide-canvas-renderer';
import { generateDeckFromNote } from './slide-deck-generator';

@Component({
  selector: 'app-pure-slide-editor',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './pure-slide-editor.component.html',
  styleUrl: './pure-slide-editor.component.css',
})
export class PureSlideEditorComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input({ required: true }) note!: Note;
  @ViewChild('slideCanvas') slideCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('presentCanvas') presentCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('imageInput') imageInput?: ElementRef<HTMLInputElement>;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  private readonly aiDocuments = inject(AiDocumentService);
  private readonly exportBridge = inject(DocumentExportBridgeService, { optional: true });

  readonly deck = signal<WeaveSlideDeck>(createDefaultSlideDeck());
  readonly isLegacyPptx = signal<boolean>(false);
  readonly activeSlideIndex = signal<number>(0);
  readonly selectedElementId = signal<string | null>(null);
  readonly editingElement = signal<SlideElement | null>(null);
  readonly editingText = signal<string>('');
  readonly isPresenting = signal<boolean>(false);
  readonly showGeneratorModal = signal<boolean>(false);
  readonly sourceCandidates = signal<NoteSummary[]>([]);

  readonly themes = Object.values(SLIDE_THEMES);

  readonly activeSlide = computed<SlidePage | null>(
    () => this.deck().slides[this.activeSlideIndex()] ?? this.deck().slides[0] ?? null,
  );

  readonly selectedElement = computed<SlideElement | null>(() => {
    const id = this.selectedElementId();
    return this.activeSlide()?.elements.find((e) => e.id === id) ?? null;
  });

  private readonly imageCache = new Map<string, HTMLImageElement>();
  private dragMode: 'none' | 'move' | 'resize' = 'none';
  private dragOffset = { x: 0, y: 0 };
  private unregisterAi?: () => void;

  constructor() {
    this.unregisterAi = this.aiDocuments.register({
      owner: () => (this.note?.docType === 'slide' ? this.note._id : undefined),
      fields: () => {
        const fields: Array<{ id: string; text: string }> = [];
        for (const slide of this.deck().slides) {
          for (const el of slide.elements) {
            if (el.kind === 'text') {
              fields.push({ id: `slide:${slide.id}:${el.id}`, text: el.text || '' });
            }
          }
          fields.push({ id: `slide:${slide.id}:append`, text: '' });
        }
        return fields;
      },
      apply: (values) => {
        const current = this.deck();
        const nextSlides = current.slides.map((slide) => {
          let nextElements = slide.elements.map((el) => {
            const key = `slide:${slide.id}:${el.id}`;
            if (values.has(key) && el.kind === 'text') {
              return { ...el, text: values.get(key) || '' };
            }
            return el;
          });
          const appendText = values.get(`slide:${slide.id}:append`);
          if (appendText) {
            nextElements = [
              ...nextElements,
              {
                id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                kind: 'text',
                x: 80,
                y: 340,
                width: 800,
                height: 120,
                text: appendText,
                fontSize: 18,
                color: SLIDE_THEMES[current.theme].bodyColor,
                align: 'left',
              },
            ];
          }
          return { ...slide, elements: nextElements };
        });
        this.commitDeck({ ...current, slides: nextSlides });
      },
    });
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.unregisterAi?.());
    const unregisterExport = this.exportBridge?.register({
      owner: () => (this.note?.docType === 'slide' ? this.note._id : undefined),
      strategies: () => [
        {
          format: 'pdf',
          label: this.i18n.currentLang() === 'es' ? 'Presentación PDF / Imprimir' : 'Slides PDF / Print',
          description: this.i18n.currentLang() === 'es'
            ? 'Imprime o guarda como PDF todas las diapositivas de la presentación.'
            : 'Print or save all presentation slides as a PDF document.',
          extension: '.pdf',
          mimeType: 'application/pdf',
          icon: 'printer',
          export: async () => { this.printSlides(); },
        },
      ],
    });
    if (unregisterExport) {
      destroyRef.onDestroy(unregisterExport);
    }
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['note'] && this.note) {
      this.hydrateFromNote(this.note);
    }
  }

  ngAfterViewInit(): void {
    this.redraw();
  }

  ngOnDestroy(): void {
    this.imageCache.clear();
  }

  convertLegacyPptx(): void {
    this.isLegacyPptx.set(false);
    this.commitDeck(createDefaultSlideDeck(this.note?.title));
  }

  selectSlide(index: number): void {
    this.commitInlineEdit();
    this.activeSlideIndex.set(index);
    this.selectedElementId.set(null);
    queueMicrotask(() => this.redraw());
  }

  addSlide(): void {
    const current = this.deck();
    const palette = SLIDE_THEMES[current.theme];
    const id = `slide-${Date.now()}`;
    const nextSlide: SlidePage = {
      id,
      background: palette.background,
      elements: [
        {
          id: `${id}-title`,
          kind: 'text',
          x: 70,
          y: 65,
          width: 820,
          height: 60,
          text: `Diapositiva ${current.slides.length + 1}`,
          fontSize: 30,
          bold: true,
          color: palette.titleColor,
          align: 'left',
        },
        {
          id: `${id}-body`,
          kind: 'text',
          x: 70,
          y: 145,
          width: 820,
          height: 280,
          text: 'Doble clic para editar el contenido',
          fontSize: 20,
          color: palette.bodyColor,
          align: 'left',
        },
      ],
    };
    this.commitDeck({ ...current, slides: [...current.slides, nextSlide] });
    this.activeSlideIndex.set(current.slides.length);
  }

  duplicateActiveSlide(): void {
    const current = this.deck();
    const idx = this.activeSlideIndex();
    const slide = current.slides[idx];
    if (!slide) return;
    const copy: SlidePage = {
      ...slide,
      id: `slide-${Date.now()}`,
      elements: slide.elements.map((el, i) => ({ ...el, id: `el-${Date.now()}-${i}` })),
    };
    const slides = [...current.slides];
    slides.splice(idx + 1, 0, copy);
    this.commitDeck({ ...current, slides });
    this.activeSlideIndex.set(idx + 1);
  }

  deleteActiveSlide(): void {
    const current = this.deck();
    if (current.slides.length <= 1) return;
    const idx = this.activeSlideIndex();
    const slides = current.slides.filter((_, i) => i !== idx);
    this.commitDeck({ ...current, slides });
    this.activeSlideIndex.set(Math.max(0, Math.min(idx, slides.length - 1)));
    this.selectedElementId.set(null);
  }

  setTheme(theme: SlideThemeId): void {
    const current = this.deck();
    const palette = SLIDE_THEMES[theme];
    const slides = current.slides.map((s) => ({
      ...s,
      background: palette.background,
      elements: s.elements.map((el) =>
        el.kind === 'text'
          ? { ...el, color: el.bold ? palette.titleColor : palette.bodyColor }
          : { ...el, fill: palette.shapeFill },
      ),
    }));
    this.commitDeck({ ...current, theme, slides });
  }

  addElement(kind: 'text' | 'rect' | 'ellipse'): void {
    const slide = this.activeSlide();
    if (!slide) return;
    const palette = SLIDE_THEMES[this.deck().theme];
    const newEl: SlideElement =
      kind === 'text'
        ? {
            id: `el-${Date.now()}`,
            kind: 'text',
            x: 160,
            y: 200,
            width: 360,
            height: 80,
            text: 'Nuevo texto',
            fontSize: 22,
            color: palette.bodyColor,
            align: 'left',
          }
        : {
            id: `el-${Date.now()}`,
            kind,
            x: 240,
            y: 180,
            width: 200,
            height: 120,
            fill: palette.shapeFill,
            stroke: palette.accentColor,
          };
    this.updateActiveSlide((s) => ({ ...s, elements: [...s.elements, newEl] }));
    this.selectedElementId.set(newEl.id);
  }

  triggerImageUpload(): void {
    this.imageInput?.nativeElement?.click();
  }

  onImageFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.notesService.uploadImage(file, this.note._id).subscribe({
      next: (res) => {
        const newEl: SlideElement = {
          id: `el-${Date.now()}`,
          kind: 'image',
          x: 220,
          y: 130,
          width: 320,
          height: 220,
          src: res.url,
        };
        this.preloadImage(res.url);
        this.updateActiveSlide((s) => ({ ...s, elements: [...s.elements, newEl] }));
        this.selectedElementId.set(newEl.id);
      },
    });
  }

  deleteSelectedElement(): void {
    const id = this.selectedElementId();
    if (!id) return;
    this.updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.filter((el) => el.id !== id),
    }));
    this.selectedElementId.set(null);
  }

  openGenerator(): void {
    this.showGeneratorModal.set(true);
    this.notesService.getAllNotesSummary().subscribe({
      next: (all) => {
        this.sourceCandidates.set(
          all.filter((n) => n._id !== this.note._id && n.docType !== 'slide' && n.docType !== 'canvas'),
        );
      },
    });
  }

  async generateFromDocument(sourceId: string): Promise<void> {
    this.showGeneratorModal.set(false);
    const source = await firstValueFrom(this.notesService.getNoteById(sourceId));
    const generated = generateDeckFromNote(source, this.deck().theme);
    this.activeSlideIndex.set(0);
    this.selectedElementId.set(null);
    this.commitDeck(generated);
  }

  startPresentation(): void {
    this.commitInlineEdit();
    this.isPresenting.set(true);
    queueMicrotask(() => this.redrawPresentation());
  }

  exitPresentation(): void {
    this.isPresenting.set(false);
  }

  prevSlide(): void {
    const prev = Math.max(0, this.activeSlideIndex() - 1);
    this.activeSlideIndex.set(prev);
    queueMicrotask(() => (this.isPresenting() ? this.redrawPresentation() : this.redraw()));
  }

  nextSlide(): void {
    const next = Math.min(this.deck().slides.length - 1, this.activeSlideIndex() + 1);
    this.activeSlideIndex.set(next);
    queueMicrotask(() => (this.isPresenting() ? this.redrawPresentation() : this.redraw()));
  }

  printSlides(): void {
    if (typeof window !== 'undefined') window.print();
  }

  onCanvasMouseDown(event: MouseEvent): void {
    this.commitInlineEdit();
    const slide = this.activeSlide();
    const pt = this.canvasPoint(event);
    if (!slide || !pt) return;

    const hit = hitTestSlideElement(slide, pt.x, pt.y, this.selectedElementId());
    if (!hit.element) {
      this.selectedElementId.set(null);
      this.redraw();
      return;
    }
    this.selectedElementId.set(hit.element.id);
    this.dragMode = hit.isResizeHandle ? 'resize' : 'move';
    this.dragOffset = { x: pt.x - hit.element.x, y: pt.y - hit.element.y };
    this.redraw();
  }

  onCanvasMouseMove(event: MouseEvent): void {
    if (this.dragMode === 'none') return;
    const id = this.selectedElementId();
    const pt = this.canvasPoint(event);
    if (!id || !pt) return;

    this.updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.map((el) => {
        if (el.id !== id) return el;
        if (this.dragMode === 'resize') {
          return {
            ...el,
            width: Math.max(40, Math.round(pt.x - el.x)),
            height: Math.max(24, Math.round(pt.y - el.y)),
          };
        }
        return {
          ...el,
          x: Math.max(0, Math.min(SLIDE_WIDTH - el.width, Math.round(pt.x - this.dragOffset.x))),
          y: Math.max(0, Math.min(SLIDE_HEIGHT - el.height, Math.round(pt.y - this.dragOffset.y))),
        };
      }),
    }), false);
    this.redraw();
  }

  onCanvasMouseUp(): void {
    if (this.dragMode !== 'none') {
      this.dragMode = 'none';
      this.commitDeck(this.deck());
    }
  }

  onCanvasDoubleClick(event: MouseEvent): void {
    const slide = this.activeSlide();
    const pt = this.canvasPoint(event);
    if (!slide || !pt) return;
    const hit = hitTestSlideElement(slide, pt.x, pt.y, this.selectedElementId());
    if (hit.element && hit.element.kind === 'text') {
      this.editingElement.set(hit.element);
      this.editingText.set(hit.element.text || '');
    }
  }

  commitInlineEdit(): void {
    const editing = this.editingElement();
    if (!editing) return;
    const nextText = this.editingText();
    this.editingElement.set(null);
    this.updateActiveSlide((s) => ({
      ...s,
      elements: s.elements.map((el) => (el.id === editing.id ? { ...el, text: nextText } : el)),
    }));
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeydown(event: KeyboardEvent): void {
    if (!this.isPresenting()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.exitPresentation();
    } else if (event.key === 'ArrowRight' || event.key === ' ') {
      event.preventDefault();
      const next = Math.min(this.deck().slides.length - 1, this.activeSlideIndex() + 1);
      this.activeSlideIndex.set(next);
      this.redrawPresentation();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      const prev = Math.max(0, this.activeSlideIndex() - 1);
      this.activeSlideIndex.set(prev);
      this.redrawPresentation();
    }
  }

  private hydrateFromNote(note: Note): void {
    const data = note.docData;
    if (data?.format === 'pptx') {
      this.isLegacyPptx.set(true);
      return;
    }
    this.isLegacyPptx.set(false);
    const normalized: WeaveSlideDeck =
      data?.format === 'weave-slides' && Array.isArray(data.slides) && data.slides.length > 0
        ? data
        : createDefaultSlideDeck(note.title);
    for (const slide of normalized.slides) {
      for (const el of slide.elements) {
        if (el.kind === 'image' && el.src) this.preloadImage(el.src);
      }
    }
    this.deck.set(normalized);
    this.activeSlideIndex.set(0);
    this.selectedElementId.set(null);
    queueMicrotask(() => this.redraw());
  }

  private preloadImage(src: string): void {
    if (this.imageCache.has(src) || typeof Image === 'undefined') return;
    const img = new Image();
    img.onload = () => this.redraw();
    img.src = src;
    this.imageCache.set(src, img);
  }

  private updateActiveSlide(updater: (slide: SlidePage) => SlidePage, persist = true): void {
    const current = this.deck();
    const idx = this.activeSlideIndex();
    const slides = current.slides.map((s, i) => (i === idx ? updater(s) : s));
    const next = { ...current, slides };
    if (persist) this.commitDeck(next);
    else this.deck.set(next);
  }

  private commitDeck(next: WeaveSlideDeck): void {
    this.deck.set(next);
    this.notesService.updateDocData(next, this.note._id);
    queueMicrotask(() => this.redraw());
  }

  private canvasPoint(event: MouseEvent): { x: number; y: number } | null {
    const canvas = this.slideCanvas?.nativeElement;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * SLIDE_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * SLIDE_HEIGHT,
    };
  }

  private redraw(): void {
    const canvas = this.slideCanvas?.nativeElement;
    const slide = this.activeSlide();
    if (!canvas || !slide) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawSlideCanvas(ctx, slide, this.deck().theme, this.selectedElementId(), this.imageCache, true);
  }

  private redrawPresentation(): void {
    const canvas = this.presentCanvas?.nativeElement;
    const slide = this.activeSlide();
    if (!canvas || !slide) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawSlideCanvas(ctx, slide, this.deck().theme, null, this.imageCache, false);
  }
}
