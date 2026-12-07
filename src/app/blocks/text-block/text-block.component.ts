import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Block } from '../../core/models/block.model';
import { Note } from '../../core/models/note.model';
import { NotesService } from '../../core/services/notes.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { applyHtmlText, domTextFields } from '../../core/utils/ai-edit-text';
import { markdownHtml } from '../../shared/markdown/markdown-document';
import { PureDocEditorComponent } from '../../editor/pure-doc-editor/pure-doc-editor.component';

@Component({
  selector: 'app-text-block',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, PureDocEditorComponent],
  templateUrl: './text-block.component.html',
  styleUrls: ['./text-block.component.css'],
})
export class TextBlockComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) block!: Block;
  @Input() active = false;
  @Input() ownerNoteIdInput?: string;
  @Output() readonly blockFocused = new EventEmitter<string>();

  @ViewChild(PureDocEditorComponent) wordEditor?: PureDocEditorComponent;

  readonly notesService = inject(NotesService);
  private readonly aiDocuments = inject(AiDocumentService);

  readonly syntheticNote = signal<Note>(this.createSyntheticNote());
  readonly externalContent = signal<Record<string, any>>({ html: '<p></p>' });

  private ownerNoteId?: string;
  private unregisterAi?: () => void;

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

  onWordContentChange(content: Record<string, any>): void {
    this.notesService.updateBlockContent(this.block.id, content, this.ownerNoteId);
  }

  onEditorFocused(): void {
    this.blockFocused.emit(this.block.id);
  }

  private syncFromBlock(): void {
    this.syntheticNote.set(this.createSyntheticNote());
    const content = this.block?.content || {};
    if (content['docData']) {
      this.externalContent.set(content);
      return;
    }
    const html =
      content['format'] === 'markdown' && typeof content['markdown'] === 'string'
        ? markdownHtml(content['markdown']) || '<p></p>'
        : typeof content['html'] === 'string' && content['html'].trim()
          ? content['html']
          : '<p></p>';
    this.externalContent.set({ ...content, html });
  }

  private createSyntheticNote(): Note {
    const now = new Date().toISOString();
    return {
      _id: this.block?.id || 'word-block',
      userId: '',
      title: '',
      space: 'work',
      blocks: [],
      tags: [],
      isFavorite: false,
      docType: 'doc',
      createdAt: now,
      updatedAt: now,
    };
  }

  private registerAi(): void {
    this.unregisterAi?.();
    this.unregisterAi = this.aiDocuments.register({
      owner: () => this.ownerNoteId,
      fields: () => {
        if (typeof document === 'undefined') return [];
        const html = this.currentHtml();
        const host = document.createElement('div');
        host.innerHTML = html;
        return domTextFields(host, `block:${this.block.id}`);
      },
      apply: (values) => {
        const nextHtml = applyHtmlText(this.currentHtml(), `block:${this.block.id}`, values);
        const currentContent = this.block?.content || {};
        const docData = currentContent['docData']
          ? {
              ...currentContent['docData'],
              pages: [{ id: currentContent['docData']?.pages?.[0]?.id || 'page-1', html: nextHtml }],
            }
          : undefined;
        const nextPayload = docData
          ? { format: 'word-canvas', html: nextHtml, docData }
          : { format: 'word-canvas', html: nextHtml };
        this.externalContent.set(nextPayload);
        this.notesService.updateBlockContent(this.block.id, nextPayload, this.ownerNoteId);
      },
    });
  }

  private currentHtml(): string {
    const pages = this.wordEditor?.pages?.();
    if (pages?.length) {
      return pages.map((p) => p.html || '').join('\n');
    }
    const ext = this.externalContent();
    return typeof ext?.['html'] === 'string' ? ext['html'] : '<p></p>';
  }
}
