import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NotesService } from '../../../core/services/notes.service';
import { I18nService } from '../../../core/services/i18n.service';
import { IconComponent } from '../icon/icon.component';
import { Note, NoteVersionDetail, NoteVersionSummary } from '../../../core/models/note.model';

export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText ? beforeText.split(/\r?\n/) : [];
  const b = afterText ? afterText.split(/\r?\n/) : [];
  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  const maxLines = 400;
  while ((i < a.length || j < b.length) && lines.length < maxLines) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (j < b.length && (i >= a.length || a[i + 1] !== b[j])) {
      lines.push({ kind: 'added', text: b[j] });
      j++;
    } else if (i < a.length) {
      lines.push({ kind: 'removed', text: a[i] });
      i++;
    }
  }
  return lines;
}

@Component({
  selector: 'app-version-history-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './version-history-modal.component.html',
  styleUrl: './version-history-modal.component.css',
})
export class VersionHistoryModalComponent implements OnInit {
  @Input({ required: true }) note!: Note;
  @Output() close = new EventEmitter<void>();
  @Output() restored = new EventEmitter<Note>();

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  readonly versions = signal<NoteVersionSummary[]>([]);
  readonly selectedVersion = signal<NoteVersionDetail | null>(null);
  readonly isLoading = signal<boolean>(true);
  readonly isBusy = signal<boolean>(false);
  readonly snapshotLabel = signal<string>('');
  readonly errorMsg = signal<string>('');

  readonly currentPlainText = computed(() => {
    const blocks = this.note?.blocks ?? [];
    if (blocks.length > 0) {
      return blocks
        .map((b) => {
          if (b.type === 'text') return String(b.content?.['html'] || '').replace(/<[^>]+>/g, ' ').trim();
          if (b.type === 'code') return String(b.content?.['code'] || '');
          if (b.type === 'latex') return String(b.content?.['formula'] || '');
          return JSON.stringify(b.content || {});
        })
        .filter(Boolean)
        .join('\n');
    }
    if (typeof this.note?.docData?.source === 'string') return this.note.docData.source;
    if (Array.isArray(this.note?.docData?.pages)) {
      return this.note.docData.pages
        .map((p: { html?: string }) => String(p?.html || '').replace(/<[^>]+>/g, ' ').trim())
        .join('\n');
    }
    return '';
  });

  readonly diffLines = computed<DiffLine[]>(() => {
    const selected = this.selectedVersion();
    if (!selected) return [];
    return computeLineDiff(selected.plainText || '', this.currentPlainText());
  });

  ngOnInit(): void {
    this.loadList();
  }

  loadList(): void {
    this.isLoading.set(true);
    this.errorMsg.set('');
    this.notesService.listVersions(this.note._id).subscribe({
      next: (list) => {
        this.versions.set(list);
        this.isLoading.set(false);
        if (list.length > 0) {
          this.selectVersion(list[0]);
        }
      },
      error: () => {
        this.errorMsg.set(this.i18n.currentLang() === 'es' ? 'No se pudo cargar el historial.' : 'Could not load version history.');
        this.isLoading.set(false);
      },
    });
  }

  createSnapshot(): void {
    this.isBusy.set(true);
    this.notesService.createVersion(this.note._id, this.snapshotLabel().trim() || undefined).subscribe({
      next: (created) => {
        this.snapshotLabel.set('');
        if ((created as NoteVersionSummary & { unchanged?: boolean }).unchanged) {
          this.errorMsg.set(
            this.i18n.currentLang() === 'es'
              ? 'No hay cambios respecto a la última versión guardada.'
              : 'No changes compared to the latest saved version.',
          );
          this.selectVersion(created);
          this.isBusy.set(false);
          return;
        }
        this.errorMsg.set('');
        this.versions.update((prev) => [created, ...prev.filter((v) => v._id !== created._id)]);
        this.selectVersion(created);
        this.isBusy.set(false);
      },
      error: () => {
        this.errorMsg.set(this.i18n.currentLang() === 'es' ? 'No se pudo guardar el snapshot.' : 'Could not save snapshot.');
        this.isBusy.set(false);
      },
    });
  }

  selectVersion(version: NoteVersionSummary): void {
    this.notesService.getVersionDetail(this.note._id, version._id).subscribe({
      next: (detail) => this.selectedVersion.set(detail),
      error: () => this.errorMsg.set(this.i18n.currentLang() === 'es' ? 'Error al leer la versión.' : 'Failed to load version details.'),
    });
  }

  restoreSelected(): void {
    const selected = this.selectedVersion();
    if (!selected || this.isBusy()) return;
    this.isBusy.set(true);
    this.notesService.restoreVersion(this.note._id, selected._id).subscribe({
      next: (restoredNote) => {
        this.isBusy.set(false);
        this.restored.emit(restoredNote);
        this.close.emit();
      },
      error: () => {
        this.errorMsg.set(this.i18n.currentLang() === 'es' ? 'No se pudo restaurar la versión.' : 'Could not restore version.');
        this.isBusy.set(false);
      },
    });
  }
}
