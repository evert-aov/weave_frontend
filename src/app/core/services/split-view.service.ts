import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { Note } from '../models/note.model';
import { NotesService } from './notes.service';

@Injectable({
  providedIn: 'root',
})
export class SplitViewService {
  private readonly notesService = inject(NotesService);

  readonly isOpen = signal<boolean>(false);
  readonly secondaryNoteId = signal<string | null>(null);
  readonly secondaryNote = signal<Note | null>(null);
  readonly isLoading = signal<boolean>(false);
  readonly loadError = signal<string>('');
  readonly splitPercent = signal<number>(50);
  readonly liveSecondaryNote = computed<Note | null>(() => {
    const loaded = this.secondaryNote();
    if (!loaded?._id) return loaded;
    return this.notesService.getLiveNote(loaded._id) ?? loaded;
  });

  async openInSplit(noteId: string): Promise<void> {
    this.isOpen.set(true);
    this.secondaryNoteId.set(noteId);
    this.isLoading.set(true);
    this.loadError.set('');
    try {
      const note = await firstValueFrom(this.notesService.getNoteById(noteId));
      if (this.secondaryNoteId() === noteId) {
        this.secondaryNote.set(note);
      }
    } catch {
      if (this.secondaryNoteId() === noteId) {
        this.loadError.set('No se pudo cargar el documento en la vista dividida.');
      }
    } finally {
      if (this.secondaryNoteId() === noteId) {
        this.isLoading.set(false);
      }
    }
  }

  toggleSplit(): void {
    if (this.isOpen()) {
      this.closeSplit();
      return;
    }
    const activeId = this.notesService.currentNote()?._id;
    const otherTab = this.notesService.openTabs().find((t) => t.noteId !== activeId);
    const fallbackNote = this.notesService.notesList().find((n) => n._id !== activeId);
    const targetId = this.secondaryNoteId() || otherTab?.noteId || fallbackNote?._id || activeId || null;
    if (targetId) {
      void this.openInSplit(targetId);
    } else {
      this.isOpen.set(true);
    }
  }

  closeSplit(): void {
    this.isOpen.set(false);
    this.secondaryNoteId.set(null);
    this.secondaryNote.set(null);
    this.loadError.set('');
    this.isLoading.set(false);
  }

  async swapPanes(): Promise<void> {
    const primaryId = this.notesService.currentNote()?._id;
    const secondaryId = this.secondaryNoteId();
    if (!primaryId || !secondaryId || primaryId === secondaryId) return;
    await firstValueFrom(this.notesService.loadNoteById(secondaryId));
    await this.openInSplit(primaryId);
  }

  setSplitPercent(percent: number): void {
    if (!Number.isFinite(percent)) return;
    this.splitPercent.set(Math.max(25, Math.min(75, Math.round(percent))));
  }

  refreshSecondaryFromCache(): void {
    const id = this.secondaryNoteId();
    if (!id) return;
    const cached = this.notesService.getCachedNote(id);
    if (cached) this.secondaryNote.set(cached);
  }
}
