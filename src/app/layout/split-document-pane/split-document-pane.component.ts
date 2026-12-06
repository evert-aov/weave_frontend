import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import DOMPurify from 'dompurify';
import { SplitViewService } from '../../core/services/split-view.service';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { Note } from '../../core/models/note.model';

@Component({
  selector: 'app-split-document-pane',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './split-document-pane.component.html',
  styleUrl: './split-document-pane.component.css',
})
export class SplitDocumentPaneComponent {
  readonly splitView = inject(SplitViewService);
  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  readonly activeSheetIndex = signal<number>(0);

  readonly selectableNotes = computed(() => {
    const primaryId = this.notesService.currentNote()?._id;
    return this.notesService.notesList().filter((n) => n._id !== primaryId);
  });

  readonly docPagesHtml = computed<string[]>(() => {
    const note = this.splitView.secondaryNote();
    if (!note || note.docType !== 'doc') return [];
    const pages = note.docData?.pages;
    if (Array.isArray(pages)) {
      return pages.map((p: { html?: string }) =>
        DOMPurify.sanitize(String(p?.html || '')),
      );
    }
    return [];
  });

  readonly sheetRows = computed<{ sheets: Array<{ name: string; rows: string[][] }> }>(() => {
    const note = this.splitView.secondaryNote();
    if (!note || note.docType !== 'sheet') return { sheets: [] };
    const rawSheets = note.docData?.sheets;
    const list: Array<{ name: string; data?: Record<string, any>; cellData?: Record<string, any> }> =
      Array.isArray(rawSheets)
        ? rawSheets
        : rawSheets && typeof rawSheets === 'object'
        ? Object.values(rawSheets)
        : [];

    const sheets = list.map((sheet, idx) => {
      const grid = sheet?.data ?? sheet?.cellData ?? {};
      const rows: string[][] = [];
      let maxRow = 0;
      let maxCol = 0;
      const entries: Array<{ r: number; c: number; val: string }> = [];
      for (const [key, cell] of Object.entries(grid)) {
        const match = /^([A-Z]+)(\d+)$/i.exec(key);
        if (!match || !cell || typeof cell !== 'object') continue;
        const c = this.colLettersToIndex(match[1].toUpperCase());
        const r = Number(match[2]) - 1;
        if (r < 0 || r >= 50 || c < 0 || c >= 16) continue;
        const rec = cell as Record<string, unknown>;
        const val = String(rec['raw'] ?? rec['v'] ?? rec['value'] ?? '');
        if (!val) continue;
        maxRow = Math.max(maxRow, r);
        maxCol = Math.max(maxCol, c);
        entries.push({ r, c, val });
      }
      if (entries.length > 0) {
        for (let r = 0; r <= maxRow; r++) {
          rows.push(new Array(maxCol + 1).fill(''));
        }
        for (const item of entries) {
          rows[item.r][item.c] = item.val;
        }
      }
      return { name: sheet?.name || `Hoja ${idx + 1}`, rows };
    });
    return { sheets };
  });

  onSelectDocument(noteId: string): void {
    if (!noteId) return;
    this.activeSheetIndex.set(0);
    void this.splitView.openInSplit(noteId);
  }

  sanitizeHtml(html: unknown): string {
    return DOMPurify.sanitize(String(html || ''));
  }

  updateBlockText(note: Note, blockId: string, event: FocusEvent): void {
    const html = (event.target as HTMLElement).innerHTML;
    this.notesService.applyBackgroundPatch(note._id, (current) => ({
      ...current,
      blocks: current.blocks.map((b) =>
        b.id === blockId ? { ...b, content: { ...b.content, html } } : b,
      ),
    }));
    this.splitView.refreshSecondaryFromCache();
  }

  updateLatexSource(note: Note, source: string): void {
    this.notesService.applyBackgroundPatch(note._id, (current) => ({
      ...current,
      docData: { version: 1, source },
    }));
    this.splitView.refreshSecondaryFromCache();
  }

  private colLettersToIndex(letters: string): number {
    let col = 0;
    for (let i = 0; i < letters.length; i++) {
      col = col * 26 + (letters.charCodeAt(i) - 64);
    }
    return col - 1;
  }
}
