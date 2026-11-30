import { AiDocumentService } from '../../core/services/ai-document.service';
import { unwrapCodeFence } from '../../core/utils/ai-edit-text';
import {
  Component,
  Input,
  OnDestroy,
  OnInit,
  inject,
  signal,
  effect,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Block } from '../../core/models/block.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { renderNativeDiagramSvg } from '../../shared/diagram/native-diagram-renderer';

const DEFAULT_DIAGRAM =
  'graph TD\n    A[Input tokens] --> B[Transformer Encoder]\n    B --> C[Attention Context]\n    C --> D[Output Projection]';

/**
 * Bloque de diagramas declarativos (motor SVG nativo de Weave, sin Mermaid).
 * Renderiza árboles jerárquicos, flujos, mapas mentales y secuencias básicas
 * con layout propio adaptado al tema claro/oscuro.
 */
@Component({
  selector: 'app-mermaid-block',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './mermaid-block.component.html',
  styleUrl: './mermaid-block.component.css',
})
export class MermaidBlockComponent implements OnInit, OnDestroy {
  @Input({ required: true }) block!: Block;

  readonly notesService = inject(NotesService);
  private readonly themeService = inject(ThemeService);
  private readonly sanitizer = inject(DomSanitizer);
  readonly i18n = inject(I18nService);

  readonly isEditing = signal<boolean>(false);
  readonly svgOutput = signal<SafeHtml>('');
  chartText = '';

  private aiOwner?: string;
  private readonly aiDocuments = inject(AiDocumentService);
  private readonly unregisterAi = this.aiDocuments.register({
    owner: () => this.aiOwner,
    fields: () => [{ id: `mermaid:${this.block.id}`, text: this.chartText }],
    apply: (values) => {
      const raw = values.get(`mermaid:${this.block.id}`);
      if (raw !== undefined) {
        const value = unwrapCodeFence(raw);
        this.chartText = value;
        this.notesService.updateBlockContent(this.block.id, { chart: value }, this.aiOwner);
        this.renderChart(false);
      }
    },
  });

  constructor() {
    effect(() => {
      this.themeService.isDark();
      if (this.chartText) {
        this.renderChart(false);
      }
    });
  }

  onPreviewDblClick(): void {
    if (this.notesService.isReadingMode()) return;
    this.isEditing.set(true);
  }

  ngOnDestroy(): void {
    this.unregisterAi();
  }

  ngOnInit(): void {
    this.aiOwner = this.notesService.currentNote()?._id;
    this.chartText = this.block.content?.['chart'] || DEFAULT_DIAGRAM;
    this.renderChart(true);
  }

  toggleMode(): void {
    if (this.isEditing()) {
      this.isEditing.set(false);
      this.renderChart(true);
    } else {
      this.isEditing.set(true);
    }
  }

  renderChart(persist = true): void {
    try {
      const codeToRender = (this.chartText || 'graph TD;\n    A-->B;').trim();
      const svg = renderNativeDiagramSvg(codeToRender, {
        dark: this.themeService.isDark(),
      });

      this.svgOutput.set(this.sanitizer.bypassSecurityTrustHtml(svg));

      if (persist && !this.notesService.isReadingMode() && this.block?.content?.['chart'] !== this.chartText) {
        this.notesService.updateBlockContent(this.block.id, {
          chart: this.chartText,
        });
      }
    } catch (err) {
      const errorMsg = (err instanceof Error ? err.message : String(err))
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
      const title =
        this.i18n.currentLang() === 'es'
          ? 'Error de sintaxis en diagrama'
          : 'Syntax error in diagram';
      this.svgOutput.set(
        this.sanitizer.bypassSecurityTrustHtml(
          `<div class="mermaid-error-box">
             <div class="error-title">${title}</div>
             <pre>${errorMsg}</pre>
           </div>`,
        ),
      );
    }
  }
}
