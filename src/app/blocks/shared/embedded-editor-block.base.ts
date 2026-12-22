import { Directive, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, SimpleChanges, inject, signal } from '@angular/core';
import { Block } from '../../core/models/block.model';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { AiDocumentService } from '../../core/services/ai-document.service';

/**
 * Base compartida para bloques que incrustan un sub-editor de documento o cálculo
 * con sincronización de contenido, nota sintética y registro de IA.
 */
@Directive()
export abstract class EmbeddedEditorBlockBase implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) block!: Block;
  @Input() active = false;
  @Input() ownerNoteIdInput?: string;
  @Output() readonly blockFocused = new EventEmitter<string>();

  readonly notesService = inject(NotesService);
  protected readonly aiDocuments = inject(AiDocumentService);

  readonly syntheticNote = signal<Note>(this.createSyntheticNote());
  readonly externalContent = signal<Record<string, any>>({});

  protected ownerNoteId?: string;
  protected unregisterAi?: () => void;

  protected constructor(
    private readonly syntheticDocType: 'doc' | 'sheet',
    private readonly syntheticFallbackId: string,
  ) {}

  ngOnInit(): void {
    this.ownerNoteId = this.ownerNoteIdInput || this.notesService.currentNote()?._id;
    this.syncFromBlock();
    this.registerAi();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['ownerNoteIdInput'] && this.ownerNoteIdInput) {
      this.ownerNoteId = this.ownerNoteIdInput;
    }
    if (changes['block']) {
      this.syncFromBlock();
    }
  }

  ngOnDestroy(): void {
    this.unregisterAi?.();
  }

  onEditorFocused(): void {
    this.blockFocused.emit(this.block.id);
  }

  protected createSyntheticNote(): Note {
    const now = new Date().toISOString();
    return {
      _id: this.block?.id || this.syntheticFallbackId,
      userId: '',
      title: '',
      space: 'work',
      blocks: [],
      tags: [],
      isFavorite: false,
      docType: this.syntheticDocType,
      createdAt: now,
      updatedAt: now,
    };
  }

  protected abstract syncFromBlock(): void;
  protected abstract registerAi(): void;
}
