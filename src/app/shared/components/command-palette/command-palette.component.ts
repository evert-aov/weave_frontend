import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  OnDestroy,
  OnInit,
  Output,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { NotesService } from '../../../core/services/notes.service';
import { I18nService } from '../../../core/services/i18n.service';
import { IconComponent, IconName } from '../icon/icon.component';
import { NoteSearchResult, NoteStatus } from '../../../core/models/note.model';

export interface PaletteAction {
  id: string;
  label: string;
  description: string;
  icon: IconName;
  shortcut?: string;
}

@Component({
  selector: 'app-command-palette',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './command-palette.component.html',
  styleUrl: './command-palette.component.css',
})
export class CommandPaletteComponent implements OnInit, OnDestroy {
  @Output() close = new EventEmitter<void>();
  @Output() openNote = new EventEmitter<string>();
  @Output() runAction = new EventEmitter<string>();

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);

  readonly mode = signal<'search' | 'commands'>('search');
  readonly query = signal<string>('');
  readonly favoriteOnly = signal<boolean>(false);
  readonly statusFilter = signal<NoteStatus | ''>('');
  readonly docTypeFilter = signal<string>('');
  readonly results = signal<NoteSearchResult[]>([]);
  readonly isSearching = signal<boolean>(false);
  readonly selectedIndex = signal<number>(0);

  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  private searchSub: Subscription | null = null;

  readonly actions = computed<PaletteAction[]>(() => {
    const es = this.i18n.currentLang() === 'es';
    const all: PaletteAction[] = [
      { id: 'new-doc', label: es ? 'Nuevo documento' : 'New document', description: es ? 'Crear nota, Word, Excel, LaTeX o pizarra' : 'Create note, Word, Excel, LaTeX or canvas', icon: 'plus' },
      { id: 'toggle-split', label: es ? 'Alternar vista dividida' : 'Toggle split view', description: es ? 'Abrir o cerrar panel secundario lado a lado' : 'Open or close side-by-side pane', icon: 'columns' },
      { id: 'open-graph', label: es ? 'Grafo de conocimiento' : 'Knowledge graph', description: es ? 'Visualizar red interactiva de documentos enlazados' : 'Visualize interactive network of linked documents', icon: 'network' },
      { id: 'open-bibliography', label: es ? 'Biblioteca bibliográfica' : 'Bibliography library', description: es ? 'Gestionar citas, DOI, ISBN y exportar .bib' : 'Manage citations, DOI, ISBN and export .bib', icon: 'book' },
      { id: 'open-share', label: es ? 'Compartir documento' : 'Share document', description: es ? 'Crear o revocar enlaces de solo lectura o comentarios' : 'Create or revoke read-only or comment share links', icon: 'share' },
      { id: 'open-comments', label: es ? 'Comentarios del documento' : 'Document comments', description: es ? 'Abrir o cerrar hilos de comentarios al margen' : 'Toggle margin comment threads drawer', icon: 'comment' },
      { id: 'open-versions', label: es ? 'Historial de versiones' : 'Version history', description: es ? 'Ver snapshots y restaurar versiones anteriores' : 'Inspect snapshots and restore prior versions', icon: 'history' },
      { id: 'toggle-favorite', label: es ? 'Alternar favorito' : 'Toggle favorite', description: es ? 'Marcar o desmarcar documento actual como favorito' : 'Star or unstar active document', icon: 'star' },
      { id: 'toggle-ai', label: es ? 'Alternar asistente IA' : 'Toggle AI assistant', description: es ? 'Mostrar u ocultar el panel lateral de IA' : 'Show or hide AI assistant panel', icon: 'sparkles' },
      { id: 'toggle-theme', label: es ? 'Cambiar tema claro/oscuro' : 'Toggle light/dark theme', description: es ? 'Alternar apariencia del espacio de trabajo' : 'Switch workspace theme', icon: 'sun' },
      { id: 'open-trash', label: es ? 'Abrir papelera' : 'Open trash', description: es ? 'Ver y restaurar documentos eliminados' : 'View and restore trashed documents', icon: 'trash' },
      { id: 'export-backup', label: es ? 'Exportar respaldo del espacio' : 'Export workspace backup', description: es ? 'Descargar JSON completo de carpetas y notas' : 'Download full JSON of spaces and notes', icon: 'archive' },
    ];
    const raw = this.query().trim();
    const q = (raw.startsWith('>') ? raw.slice(1) : raw).trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (a) => a.label.toLowerCase().includes(q) || a.description.toLowerCase().includes(q),
    );
  });

  ngOnInit(): void {
    queueMicrotask(() => this.searchInput?.nativeElement?.focus());
    this.executeSearch();
  }

  ngOnDestroy(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchSub?.unsubscribe();
  }

  onQueryChange(value: string): void {
    this.query.set(value);
    this.selectedIndex.set(0);
    if (value.startsWith('>')) {
      this.mode.set('commands');
      return;
    }
    if (this.mode() === 'search') {
      this.scheduleSearch();
    }
  }

  setMode(next: 'search' | 'commands'): void {
    this.mode.set(next);
    this.selectedIndex.set(0);
    if (next === 'search') this.executeSearch();
  }

  toggleFavoriteFilter(): void {
    this.favoriteOnly.update((v) => !v);
    this.executeSearch();
  }

  onStatusChange(status: NoteStatus | ''): void {
    this.statusFilter.set(status);
    this.executeSearch();
  }

  onDocTypeChange(docType: string): void {
    this.docTypeFilter.set(docType);
    this.executeSearch();
  }

  selectResult(note: NoteSearchResult): void {
    this.openNote.emit(note._id);
    this.close.emit();
  }

  selectAction(action: PaletteAction): void {
    this.runAction.emit(action.id);
    this.close.emit();
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close.emit();
      return;
    }
    const items = this.mode() === 'search' ? this.results() : this.actions();
    if (!items.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.selectedIndex.update((i) => (i + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.selectedIndex.update((i) => (i - 1 + items.length) % items.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const idx = this.selectedIndex();
      if (this.mode() === 'search') {
        const target = this.results()[idx];
        if (target) this.selectResult(target);
      } else {
        const action = this.actions()[idx];
        if (action) this.selectAction(action);
      }
    }
  }

  docTypeIcon(docType?: string): IconName {
    switch (docType) {
      case 'latex': return 'sigma';
      case 'sheet': return 'sheet';
      case 'canvas': return 'canvas';
      case 'slide': return 'presentation';
      default: return 'file-text';
    }
  }

  private scheduleSearch(): void {
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.executeSearch(), 220);
  }

  private executeSearch(): void {
    this.searchSub?.unsubscribe();
    this.isSearching.set(true);
    const rawQuery = this.query().startsWith('>') ? this.query().slice(1).trim() : this.query().trim();
    this.searchSub = this.notesService
      .searchNotes({
        q: rawQuery || undefined,
        favorite: this.favoriteOnly() || undefined,
        status: this.statusFilter() || undefined,
        docType: this.docTypeFilter() || undefined,
        limit: 25,
      })
      .subscribe({
        next: (rows) => {
          this.results.set(rows);
          this.selectedIndex.set(0);
          this.isSearching.set(false);
        },
        error: () => {
          this.isSearching.set(false);
        },
      });
  }
}
