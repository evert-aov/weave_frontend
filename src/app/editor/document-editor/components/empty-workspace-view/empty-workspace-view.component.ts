import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent, IconName } from '../../../../shared/components/icon/icon.component';
import { NotesService } from '../../../../core/services/notes.service';
import { SpacesService } from '../../../../core/services/spaces.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { WorkspaceLayoutService } from '../../../../core/services/workspace-layout.service';
import { WorkspaceActionsService } from '../../../../core/services/workspace-actions.service';
import { buildSpaceTree } from '../../../../layout/sidebar/space-tree';
import type { NoteSummary } from '../../../../core/models/note.model';
import type { Space } from '../../../../core/models/space.model';

export interface EmptyDirectoryCard {
  key: string;
  name: string;
  parentPath: string;
  path: string;
  color: string;
  space: Space | null;
  notes: NoteSummary[];
}

/**
 * Vista de bienvenida y resumen de directorios cuando todos los documentos están cerrados.
 */
@Component({
  selector: 'app-empty-workspace-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  templateUrl: './empty-workspace-view.component.html',
  styleUrl: './empty-workspace-view.component.css',
})
export class EmptyWorkspaceViewComponent implements OnInit {
  readonly notesService = inject(NotesService);
  readonly spacesService = inject(SpacesService);
  readonly i18n = inject(I18nService);
  readonly layout = inject(WorkspaceLayoutService);
  private readonly actions = inject(WorkspaceActionsService);

  private readonly fetchedNotes = signal<NoteSummary[] | null>(null);
  readonly maxPreviewNotes = 4;

  readonly directories = computed<EmptyDirectoryCard[]>(() => {
    const allNotes =
      this.notesService.activeSpace() === 'all'
        ? this.notesService.notesList()
        : (this.fetchedNotes() ?? this.notesService.notesList());

    const flatSpaces: Space[] = [];
    const walk = (branch: Space[]): void => {
      for (const space of branch) {
        flatSpaces.push(space);
        if (space.children?.length) walk(space.children);
      }
    };
    walk(buildSpaceTree(this.spacesService.spacesList()));

    const matchedNoteIds = new Set<string>();
    const cards: EmptyDirectoryCard[] = [];

    for (const space of flatSpaces) {
      const notes = allNotes.filter((note) => {
        const matched = this.matchesSpace(note, space);
        if (matched) matchedNoteIds.add(note._id);
        return matched;
      });
      const fullPath = (space.path || space.name || '').trim();
      const slashIdx = fullPath.lastIndexOf('/');
      const parentPath = slashIdx > 0 ? fullPath.slice(0, slashIdx) : '';

      cards.push({
        key: space._id,
        name: space.name,
        parentPath,
        path: fullPath,
        color: space.color || 'indigo',
        space,
        notes,
      });
    }

    const unmatchedBySpace = new Map<string, NoteSummary[]>();
    for (const note of allNotes) {
      if (matchedNoteIds.has(note._id)) continue;
      const key = (note.space || '').trim() || 'General';
      const bucket = unmatchedBySpace.get(key);
      if (bucket) bucket.push(note);
      else unmatchedBySpace.set(key, [note]);
    }

    for (const [spaceKey, notes] of unmatchedBySpace.entries()) {
      cards.push({
        key: `virtual:${spaceKey}`,
        name: spaceKey,
        parentPath: '',
        path: spaceKey,
        color: 'indigo',
        space: null,
        notes,
      });
    }

    return cards;
  });

  ngOnInit(): void {
    this.notesService.getAllNotesSummary().subscribe({
      next: (notes) => this.fetchedNotes.set(notes),
      error: () => {
        // Mantiene el respaldo de notesService.notesList() si la petición falla.
      },
    });
  }

  createNewDocument(): void {
    this.actions.createDocument();
  }

  createDirectory(): void {
    this.actions.createDirectory(null, (created) => {
      this.layout.sidebarViewMode.set('all');
      this.notesService.activeSpace.set(created.path || created.name);
    });
  }

  expandNavigation(): void {
    this.notesService.isSidebarCollapsed.set(false);
  }

  openNote(note: NoteSummary): void {
    this.notesService.loadNoteById(note._id).subscribe();
  }

  openDirectoryInSidebar(card: EmptyDirectoryCard): void {
    const targetSpace = card.path || card.name;
    this.layout.sidebarViewMode.set('all');
    this.notesService.activeSpace.set(targetSpace);
    this.notesService.isSidebarCollapsed.set(false);
    this.notesService.loadNotes(targetSpace).subscribe();
  }

  createDocumentInDirectory(card: EmptyDirectoryCard, event: MouseEvent): void {
    event.stopPropagation();
    if (card.space) {
      this.actions.createDocument(card.space);
      return;
    }
    this.notesService.activeSpace.set(card.path || card.name);
    this.actions.createDocument();
  }

  getNoteIcon(docType?: string): IconName {
    switch (docType) {
      case 'latex':
        return 'sigma';
      case 'sheet':
        return 'sheet';
      case 'doc':
        return 'file-text';
      case 'canvas':
        return 'canvas';
      case 'slide':
        return 'presentation';
      default:
        return 'file-text';
    }
  }

  private matchesSpace(note: NoteSummary, space: Space): boolean {
    const spacePath = (space.path || '').toLowerCase();
    const spaceName = space.name.toLowerCase();
    const noteSpace = (note.space || '').toLowerCase();
    return (
      noteSpace === spacePath ||
      noteSpace === spaceName ||
      (noteSpace.endsWith('/' + spaceName) && (spacePath ? noteSpace === spacePath : true))
    );
  }
}
