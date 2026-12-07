import { AiDocumentService } from '../../core/services/ai-document.service';
import { unwrapCodeFence } from '../../core/utils/ai-edit-text';
import {
  Component,
  Input,
  OnInit,
  OnDestroy,
  inject,
  signal,
  computed,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WeaveCodeEditorComponent, CursorPosition } from '../../shared/code-editor/weave-code-editor.component';
import { BlockVerticalResizeComponent } from '../../shared/components/block-vertical-resize/block-vertical-resize.component';
import { Block } from '../../core/models/block.model';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import {
  CodeExecutionResult,
  CodeRunnerService,
  isExecutableLanguage,
} from './code-runner.service';

/**
 * Bloque de Código nativo de Weave (sin Monaco).
 * Altura automática según líneas, resaltado multi-lenguaje, numeración de líneas y modo lectura.
 */
@Component({
  selector: 'app-code-block',
  standalone: true,
  imports: [CommonModule, FormsModule, WeaveCodeEditorComponent, IconComponent, BlockVerticalResizeComponent],
  templateUrl: './code-block.component.html',
  styleUrls: ['./code-block.component.css'],
})
export class CodeBlockComponent implements OnInit, OnDestroy {
  @Input({ required: true }) block!: Block;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  readonly isCopied = signal<boolean>(false);
  readonly currentLine = signal<number>(1);
  readonly currentCol = signal<number>(1);
  readonly codeValue = signal<string>('');
  readonly currentLanguage = signal<string>('python');
  readonly isRunning = signal<boolean>(false);
  readonly executionResult = signal<CodeExecutionResult | null>(null);
  readonly canRun = computed(() => isExecutableLanguage(this.currentLanguage()));

  readonly customHeightPx = signal<number | null>(null);
  private readonly codeRunner = inject(CodeRunnerService, { optional: true });

  readonly autoHeightPx = computed(() => {
    const lineCount = Math.max(1, this.codeValue().split('\n').length);
    return Math.max(80, Math.min(600, lineCount * 19 + 22));
  });

  readonly editorHeight = computed(() => this.customHeightPx() ?? this.autoHeightPx());

  private syncTimeout?: ReturnType<typeof setTimeout>;
  private aiOwner?: string;
  private readonly aiDocuments = inject(AiDocumentService);
  private readonly unregisterAi = this.aiDocuments.register({
    owner: () => this.aiOwner,
    fields: () => [{ id: `code:${this.block.id}`, text: this.codeValue() }],
    apply: values => {
      const raw = values.get(`code:${this.block.id}`);
      if (raw !== undefined) {
        const value = unwrapCodeFence(raw);
        clearTimeout(this.syncTimeout);
        this.codeValue.set(value);
        this.notesService.updateBlockContent(this.block.id, { code: value }, this.aiOwner);
      }
    },
  });

  ngOnInit(): void {
    this.aiOwner = this.notesService.currentNote()?._id;
    this.currentLanguage.set(this.block.content?.['language'] || 'python');
    const savedH = this.block.content?.['heightPx'];
    if (typeof savedH === 'number' && Number.isFinite(savedH)) {
      this.customHeightPx.set(Math.max(80, Math.min(1000, Math.round(savedH))));
    }
    const initialCode =
      this.block.content?.['code'] ||
      'def attention(query, key, value):\n    scores = query @ key.transpose(-2, -1)\n    weights = scores.softmax(dim=-1)\n    return weights @ value';
    this.codeValue.set(initialCode);
  }

  ngOnDestroy(): void {
    this.unregisterAi();
    clearTimeout(this.syncTimeout);
  }

  onCodeChange(code: string): void {
    this.codeValue.set(code);
    clearTimeout(this.syncTimeout);
    this.syncTimeout = setTimeout(() => {
      const h = this.customHeightPx();
      this.notesService.updateBlockContent(this.block.id, {
        code,
        language: this.currentLanguage(),
        ...(h !== null ? { heightPx: h } : {}),
      });
    }, 500);
  }

  onHeightCommit(nextHeight: number): void {
    this.customHeightPx.set(nextHeight);
    this.notesService.updateBlockContent(this.block.id, {
      code: this.codeValue(),
      language: this.currentLanguage(),
      heightPx: nextHeight,
    });
  }

  onHeightReset(): void {
    this.customHeightPx.set(null);
    this.notesService.updateBlockContent(this.block.id, {
      code: this.codeValue(),
      language: this.currentLanguage(),
      heightPx: undefined,
    });
  }

  onCursorChange(pos: CursorPosition): void {
    this.currentLine.set(pos.line);
    this.currentCol.set(pos.col);
  }

  onLanguageChange(lang: string): void {
    this.currentLanguage.set(lang);
    const h = this.customHeightPx();
    this.notesService.updateBlockContent(this.block.id, {
      code: this.codeValue(),
      language: lang,
      ...(h !== null ? { heightPx: h } : {}),
    });
  }

  copyCode(): void {
    navigator.clipboard.writeText(this.codeValue()).then(() => {
      this.isCopied.set(true);
      setTimeout(() => this.isCopied.set(false), 2000);
    });
  }

  async runCode(): Promise<void> {
    if (!this.canRun() || this.isRunning() || !this.codeRunner) return;
    this.isRunning.set(true);
    try {
      const result = await this.codeRunner.run(this.currentLanguage(), this.codeValue());
      this.executionResult.set(result);
    } finally {
      this.isRunning.set(false);
    }
  }

  clearOutput(): void {
    this.executionResult.set(null);
  }
}
