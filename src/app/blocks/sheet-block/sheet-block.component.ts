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
import { sheetAiAdapter } from '../../shared/utils/ai-sheet-adapter';
import { PureSheetEditorComponent } from '../../editor/pure-sheet-editor/pure-sheet-editor.component';
import { SheetGrid } from '../../editor/pure-sheet-editor/models/excel.model';
import { BlockVerticalResizeComponent } from '../../shared/components/block-vertical-resize/block-vertical-resize.component';

function createDefaultStarterGrid(): SheetGrid {
  return {
    A1: { raw: 'Ítem', style: { bold: true } },
    B1: { raw: 'Cantidad', style: { bold: true, align: 'right' } },
    C1: { raw: 'Precio', style: { bold: true, align: 'right' } },
    D1: { raw: 'Total', style: { bold: true, align: 'right' } },
    A2: { raw: 'Artículo 1' },
    B2: { raw: '3', style: { align: 'right' } },
    C2: { raw: '15', style: { numberFormat: 'currency', align: 'right' } },
    D2: { raw: '=B2*C2', style: { bold: true, numberFormat: 'currency', align: 'right' } },
    A3: { raw: 'Artículo 2' },
    B3: { raw: '5', style: { align: 'right' } },
    C3: { raw: '20', style: { numberFormat: 'currency', align: 'right' } },
    D3: { raw: '=B3*C3', style: { bold: true, numberFormat: 'currency', align: 'right' } },
    A4: { raw: 'TOTAL', style: { bold: true } },
    D4: { raw: '=SUMA(D2:D3)', style: { bold: true, numberFormat: 'currency', align: 'right' } },
  };
}

@Component({
  selector: 'app-sheet-block',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, PureSheetEditorComponent, BlockVerticalResizeComponent],
  templateUrl: './sheet-block.component.html',
  styleUrls: ['./sheet-block.component.css'],
})
export class SheetBlockComponent implements OnInit, OnChanges, OnDestroy {
  @Input({ required: true }) block!: Block;
  @Input() active = false;
  @Input() ownerNoteIdInput?: string;
  @Output() readonly blockFocused = new EventEmitter<string>();

  @ViewChild(PureSheetEditorComponent) sheetEditor?: PureSheetEditorComponent;

  readonly notesService = inject(NotesService);
  private readonly aiDocuments = inject(AiDocumentService);

  readonly syntheticNote = signal<Note>(this.createSyntheticNote());
  readonly externalContent = signal<Record<string, any>>({});
  readonly heightPx = signal<number>(460);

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

  onSheetContentChange(content: Record<string, any>): void {
    this.notesService.updateBlockContent(
      this.block.id,
      { ...content, heightPx: this.heightPx() },
      this.ownerNoteId,
    );
  }

  onHeightCommit(nextHeight: number): void {
    this.heightPx.set(nextHeight);
    const current = this.block?.content || this.externalContent();
    this.notesService.updateBlockContent(
      this.block.id,
      { ...current, heightPx: nextHeight },
      this.ownerNoteId,
    );
  }

  onEditorFocused(): void {
    this.blockFocused.emit(this.block.id);
  }

  private syncFromBlock(): void {
    this.syntheticNote.set(this.createSyntheticNote());
    const content = this.block?.content || {};
    const savedH = content['heightPx'];
    if (typeof savedH === 'number' && Number.isFinite(savedH)) {
      this.heightPx.set(Math.max(180, Math.min(1200, Math.round(savedH))));
    }
    if (Array.isArray(content['sheets']) && content['sheets'].length > 0) {
      this.externalContent.set(content);
      return;
    }
    if (content['data'] && typeof content['data'] === 'object') {
      this.externalContent.set(content);
      return;
    }
    if (content['workbookData']?.data && typeof content['workbookData'].data === 'object') {
      this.externalContent.set({ ...content, data: content['workbookData'].data });
      return;
    }
    this.externalContent.set({ data: createDefaultStarterGrid() });
  }

  private createSyntheticNote(): Note {
    const now = new Date().toISOString();
    return {
      _id: this.block?.id || 'sheet-block',
      userId: '',
      title: '',
      space: 'work',
      blocks: [],
      tags: [],
      isFavorite: false,
      docType: 'sheet',
      createdAt: now,
      updatedAt: now,
    };
  }

  private registerAi(): void {
    this.unregisterAi?.();
    this.unregisterAi = this.aiDocuments.register(
      sheetAiAdapter(
        () => this.ownerNoteId,
        () => {
          if (this.sheetEditor) {
            return {
              sheets: this.sheetEditor.sheets,
              activeSheetId: this.sheetEditor.activeSheetId,
            };
          }
          const ext = this.externalContent();
          return Array.isArray(ext['sheets'])
            ? { sheets: ext['sheets'], activeSheetId: ext['activeSheetId'] }
            : { data: ext['data'] || {} };
        },
        (snapshot) => {
          if (this.sheetEditor) {
            this.sheetEditor.pushUndoSnapshot();
            if (snapshot.sheets) this.sheetEditor.sheets = snapshot.sheets;
            if (snapshot.activeSheetId) this.sheetEditor.activeSheetId = snapshot.activeSheetId;
            if (snapshot.data && this.sheetEditor.activeSheet) {
              this.sheetEditor.activeSheet.data = snapshot.data;
            }
            this.sheetEditor.scheduleAutoSave();
            return;
          }
          const next = snapshot.sheets
            ? {
                format: 'excel-canvas',
                sheets: snapshot.sheets,
                activeSheetId: snapshot.activeSheetId,
                data: snapshot.sheets[0]?.data || {},
              }
            : { data: snapshot.data || {} };
          this.externalContent.set(next);
          this.notesService.updateBlockContent(this.block.id, next, this.ownerNoteId);
        },
        () => `block:${this.block.id}:`,
      ),
    );
  }
}
