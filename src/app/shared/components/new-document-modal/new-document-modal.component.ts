import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { IconComponent, IconName } from '../icon/icon.component';
import { I18nService } from '../../../core/services/i18n.service';
import type { DocType, Note } from '../../../core/models/note.model';
import type { StyleTemplate } from '../../../editor/pure-doc-editor/models/word-document.model';
import { BUILTIN_STYLE_TEMPLATES } from '../../../editor/pure-doc-editor/constants/word-document.constants';

export interface CreateDocumentModalRequest {
  spacePath: string;
  local: boolean;
  initialType?: DocType;
  onCreated?: (note: Note) => void;
}

export type ModalEntryId = DocType | 'open_local' | 'import_file';

export interface ModalCategory {
  id: 'documents' | 'data_visual' | 'files';
  labelEs: string;
  labelEn: string;
  icon: IconName;
  items: ModalEntry[];
}

export interface ModalEntry {
  id: ModalEntryId;
  categoryId: 'documents' | 'data_visual' | 'files';
  icon: IconName;
  labelEs: string;
  labelEn: string;
  descEs: string;
  descEn: string;
  chipsEs: string[];
  chipsEn: string[];
  previewCaptionEs: string;
  previewCaptionEn: string;
}

export interface CreateDocumentSelection {
  id: ModalEntryId;
  name: string;
  templateId?: string;
}

@Component({
  selector: 'app-new-document-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './new-document-modal.component.html',
  styleUrl: './new-document-modal.component.css',
})
export class NewDocumentModalComponent implements OnInit {
  readonly i18n = inject(I18nService);
  @ViewChild('nameInput') nameInputRef?: ElementRef<HTMLInputElement>;

  @Input({ required: true }) request!: CreateDocumentModalRequest;
  @Output() close = new EventEmitter<void>();
  @Output() confirm = new EventEmitter<CreateDocumentSelection>();

  readonly searchQuery = signal('');
  readonly selectedId = signal<ModalEntryId>('doc');
  readonly selectedTemplateId = signal<string>(BUILTIN_STYLE_TEMPLATES[0]?.id ?? 'corporate-modern');
  readonly docName = signal('');
  readonly collapsedCategories = signal<Record<string, boolean>>({});
  readonly wordTemplates: readonly StyleTemplate[] = BUILTIN_STYLE_TEMPLATES;
  readonly submitting = signal(false);

  readonly categories: ModalCategory[] = [
    {
      id: 'documents',
      labelEs: 'Documentos',
      labelEn: 'Documents',
      icon: 'file-text',
      items: [
        {
          id: 'doc',
          categoryId: 'documents',
          icon: 'file-text',
          labelEs: 'Documento Word (.docx)',
          labelEn: 'Word Document (.docx)',
          descEs: 'Editor de páginas con diseño estilo Word, reglas, tablas, imágenes, encabezados, citas APA y exportación nativa a .docx.',
          descEn: 'Page-based Word-style editor with rulers, tables, images, headers, APA citations, and native .docx export.',
          chipsEs: ['Páginas', 'Estilos', 'Tablas', 'Imágenes', 'Índice', 'APA 7'],
          chipsEn: ['Pages', 'Styles', 'Tables', 'Images', 'TOC', 'APA 7'],
          previewCaptionEs: 'El estilo seleccionado se aplicará automáticamente al crear el documento.',
          previewCaptionEn: 'The selected design style will be applied automatically on creation.',
        },
        {
          id: 'block',
          categoryId: 'documents',
          icon: 'file-text',
          labelEs: 'Documento de bloques',
          labelEn: 'Block Document',
          descEs: 'Notas modulares conectadas con bloques enriquecidos, menú slash, código, ecuaciones KaTeX y diagramas SVG.',
          descEn: 'Modular connected notes with rich blocks, slash menu, code, KaTeX equations, and SVG diagrams.',
          chipsEs: ['Bloques', 'Slash /', 'Código', 'KaTeX', 'Diagramas', 'Tareas'],
          chipsEn: ['Blocks', 'Slash /', 'Code', 'KaTeX', 'Diagrams', 'Tasks'],
          previewCaptionEs: 'Ideal para documentación viva, apuntes y bases de conocimiento.',
          previewCaptionEn: 'Ideal for living documentation, notes, and knowledge bases.',
        },
        {
          id: 'latex',
          categoryId: 'documents',
          icon: 'sigma',
          labelEs: 'Documento LaTeX (.tex)',
          labelEn: 'LaTeX Document (.tex)',
          descEs: 'Edición de artículos científicos y fórmulas matemáticas complejas con vista previa tipográfica y guardado .tex.',
          descEn: 'Write scientific papers and complex mathematical formulas with typeset preview and .tex export.',
          chipsEs: ['Ecuaciones', 'Secciones', 'BibTeX', 'Vista previa', '.tex'],
          chipsEn: ['Equations', 'Sections', 'BibTeX', 'Preview', '.tex'],
          previewCaptionEs: 'Perfecto para informes académicos, tesis y publicaciones técnicas.',
          previewCaptionEn: 'Great for academic papers, theses, and technical publications.',
        },
        {
          id: 'pdf',
          categoryId: 'documents',
          icon: 'file-text',
          labelEs: 'Editor PDF (.pdf)',
          labelEn: 'PDF Editor (.pdf)',
          descEs: 'Lectura rápida nativa, selección de texto, índice navegable, búsqueda, anotaciones, formularios, firmas y OCR.',
          descEn: 'Fast native reading, text selection, navigable outline, search, annotations, forms, signatures, and OCR.',
          chipsEs: ['Anotaciones', 'OCR', 'Índice', 'Búsqueda', 'Firmas', 'Censura'],
          chipsEn: ['Annotations', 'OCR', 'Outline', 'Search', 'Signatures', 'Redaction'],
          previewCaptionEs: 'Optimizado para bajo consumo de RAM con motor nativo en escritorio.',
          previewCaptionEn: 'Optimized for low RAM usage with native desktop rendering.',
        },
      ],
    },
    {
      id: 'data_visual',
      labelEs: 'Datos y Visual',
      labelEn: 'Data & Visual',
      icon: 'grid',
      items: [
        {
          id: 'sheet',
          categoryId: 'data_visual',
          icon: 'sheet',
          labelEs: 'Hoja de cálculo (.xlsx)',
          labelEn: 'Spreadsheet (.xlsx)',
          descEs: 'Cuadrícula en vivo con motor de fórmulas en Web Worker, celdas combinadas, formato condicional y compatibilidad Excel.',
          descEn: 'Live grid with Web Worker formula engine, merged cells, conditional formatting, and Excel compatibility.',
          chipsEs: ['Fórmulas', 'Gráficos', 'Tablas', 'Formas', '.xlsx'],
          chipsEn: ['Formulas', 'Charts', 'Tables', 'Shapes', '.xlsx'],
          previewCaptionEs: 'Compatible con libros .xlsx y guardado local directo.',
          previewCaptionEn: 'Compatible with .xlsx workbooks and direct local saving.',
        },
        {
          id: 'canvas',
          categoryId: 'data_visual',
          icon: 'canvas',
          labelEs: 'Pizarra vectorial',
          labelEn: 'Drawing Canvas',
          descEs: 'Lienzo interactivo 2D para mapas mentales, diagramas de flujo, formas, conectores, SmartArt y dibujo a mano alzada.',
          descEn: 'Interactive 2D canvas for mind maps, flowcharts, shapes, connectors, SmartArt, and freehand drawing.',
          chipsEs: ['Formas', 'Conectores', 'SmartArt', 'Texto', 'Imágenes'],
          chipsEn: ['Shapes', 'Connectors', 'SmartArt', 'Text', 'Images'],
          previewCaptionEs: 'Espacio visual infinito con color de lienzo configurable.',
          previewCaptionEn: 'Flexible visual workspace with configurable canvas color.',
        },
        {
          id: 'slide',
          categoryId: 'data_visual',
          icon: 'presentation',
          labelEs: 'Presentación',
          labelEn: 'Presentation',
          descEs: 'Crea diapositivas visuales para exposiciones y resúmenes ejecutivos dentro de tu espacio de trabajo.',
          descEn: 'Create visual slide decks for talks and executive summaries inside your workspace.',
          chipsEs: ['Diapositivas', 'Diseño', 'Texto', 'Imágenes'],
          chipsEn: ['Slides', 'Layout', 'Text', 'Images'],
          previewCaptionEs: 'Organiza ideas clave en secuencia visual.',
          previewCaptionEn: 'Organize key ideas in a visual sequence.',
        },
      ],
    },
    {
      id: 'files',
      labelEs: 'Desde archivo',
      labelEn: 'From file',
      icon: 'folder',
      items: [
        {
          id: 'open_local',
          categoryId: 'files',
          icon: 'folder-input',
          labelEs: 'Abrir archivo local',
          labelEn: 'Open local file',
          descEs: 'Abre y edita un archivo .docx, .xlsx, .pdf, .tex o .weave.json directamente desde tu disco sin guardarlo en la base de datos.',
          descEn: 'Open and edit a .docx, .xlsx, .pdf, .tex, or .weave.json directly from disk without saving to the database.',
          chipsEs: ['.docx', '.xlsx', '.pdf', '.tex', '.weave.json'],
          chipsEn: ['.docx', '.xlsx', '.pdf', '.tex', '.weave.json'],
          previewCaptionEs: 'Tus cambios se guardan directo sobre el archivo original.',
          previewCaptionEn: 'Your changes save directly back to the original file.',
        },
        {
          id: 'import_file',
          categoryId: 'files',
          icon: 'upload',
          labelEs: 'Importar documento',
          labelEn: 'Import document',
          descEs: 'Convierte e importa un archivo Word, Excel o PDF dentro de tu espacio de trabajo para editarlo y sincronizarlo.',
          descEn: 'Convert and import a Word, Excel, or PDF file into your workspace to edit and sync it.',
          chipsEs: ['Word', 'Excel', 'PDF', 'Sincronizable'],
          chipsEn: ['Word', 'Excel', 'PDF', 'Syncable'],
          previewCaptionEs: 'Conserva formato, tablas e índices al importar.',
          previewCaptionEn: 'Preserves formatting, tables, and headings on import.',
        },
      ],
    },
  ];

  readonly isEs = computed(() => this.i18n.currentLang() === 'es');

  readonly filteredCategories = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    return this.categories
      .map((cat) => ({
        ...cat,
        items: q
          ? cat.items.filter((item) => {
              const hay = `${item.labelEs} ${item.labelEn} ${item.descEs} ${item.descEn}`.toLowerCase();
              return hay.includes(q);
            })
          : cat.items,
      }))
      .filter((cat) => cat.items.length > 0);
  });

  readonly selectedEntry = computed<ModalEntry>(() => {
    const id = this.selectedId();
    for (const cat of this.categories) {
      const found = cat.items.find((i) => i.id === id);
      if (found) return found;
    }
    return this.categories[0].items[0];
  });

  readonly selectedCategory = computed<ModalCategory>(() => {
    const entry = this.selectedEntry();
    return this.categories.find((c) => c.id === entry.categoryId) ?? this.categories[0];
  });

  readonly selectedWordTemplate = computed<StyleTemplate | null>(() => {
    if (this.selectedId() !== 'doc') return null;
    return this.wordTemplates.find((t) => t.id === this.selectedTemplateId()) ?? this.wordTemplates[0] ?? null;
  });

  readonly isFileAction = computed(() => this.selectedId() === 'open_local' || this.selectedId() === 'import_file');

  readonly canSubmit = computed(() => {
    if (this.submitting()) return false;
    if (this.isFileAction()) return true;
    return this.docName().trim().length > 0;
  });

  ngOnInit(): void {
    if (this.request?.initialType) {
      this.selectedId.set(this.request.initialType);
    }
    setTimeout(() => {
      if (!this.isFileAction()) {
        this.nameInputRef?.nativeElement.focus();
      }
    }, 30);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.close.emit();
  }

  toggleCategory(id: string): void {
    this.collapsedCategories.update((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  selectEntry(id: ModalEntryId): void {
    this.selectedId.set(id);
    if (id !== 'open_local' && id !== 'import_file') {
      setTimeout(() => this.nameInputRef?.nativeElement.focus(), 0);
    }
  }

  resolveTemplateColor(color?: string, fallback = '#2563eb'): string {
    if (!color || color === 'inherit' || color === '#000000' || color === '#111827') return fallback;
    return color;
  }

  submit(): void {
    if (!this.canSubmit()) return;
    this.submitting.set(true);
    this.confirm.emit({
      id: this.selectedId(),
      name: this.docName().trim(),
      templateId: this.selectedId() === 'doc' ? this.selectedTemplateId() : undefined,
    });
  }
}
