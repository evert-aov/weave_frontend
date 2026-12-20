import {
  Component,
  OnInit,
  HostListener,
  inject,
  signal,
  computed,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NotesService } from '../../core/services/notes.service';
import { AuthService } from '../../core/services/auth.service';
import { SpacesService } from '../../core/services/spaces.service';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { IconComponent, IconName } from '../../shared/components/icon/icon.component';
import { DocType, NoteStatus, NoteSummary } from '../../core/models/note.model';
import { Space } from '../../core/models/space.model';
import { WorkspaceLayoutService } from '../../core/services/workspace-layout.service';
import { SplitViewService } from '../../core/services/split-view.service';
import { ResizePanelDirective } from '../../shared/directives/resize-panel.directive';
import { SidebarItemActionsComponent, SidebarItemAction } from './components/item-actions/item-actions.component';
import { buildSpaceTree } from './space-tree';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { DialogService } from '../../core/services/dialog.service';

export interface DraggedItem {
  type: 'note' | 'space';
  id: string;
  name: string;
}

export interface MovingTarget {
  type: 'note' | 'space';
  id: string;
  name: string;
  currentSpace?: string;
}

/**
 * Barra lateral navegable y jerárquica de Weave.
 * Soporta árbol de directorios anidados (ej: uagrm -> sw -> notas),
 * arrastrar y soltar notas entre directorios, mover directorios dentro de otros,
 * búsqueda y acciones contextuales con iconografía SVG limpia sin emojis.
 */
@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, ResizePanelDirective, SidebarItemActionsComponent],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
})
export class SidebarComponent implements OnInit {
  readonly notesService = inject(NotesService);
  readonly authService = inject(AuthService);
  readonly spacesService = inject(SpacesService);
  readonly i18n = inject(I18nService);
  readonly layout = inject(WorkspaceLayoutService);
  readonly splitView = inject(SplitViewService);
  readonly theme = inject(ThemeService);
  private readonly actions = inject(WorkspaceActionsService);
  private readonly dialogs = inject(DialogService);
  private readonly router = inject(Router, { optional: true });

  searchQuery = '';
  readonly statusFilter = signal<NoteStatus | 'all'>('all');
  readonly tagFilter = signal<string>('');
  readonly showUserMenu = signal<boolean>(false);
  readonly showSettingsMenu = signal<boolean>(false);
  readonly expandedSpaces = signal<Set<string>>(new Set<string>());

  isAuthenticated(): boolean {
    const auth = this.authService as AuthService & { isAuthenticated?: () => boolean };
    if (typeof auth.isAuthenticated === 'function') return auth.isAuthenticated();
    return Boolean(auth.currentUser?.());
  }

  isAdmin(): boolean {
    const auth = this.authService as AuthService & { isAdmin?: () => boolean };
    if (typeof auth.isAdmin === 'function') return auth.isAdmin();
    return (this.authService.currentUser?.()?.role || 'user') === 'admin';
  }

  readonly favoritesCount = computed<number>(
    () => this.notesService.notesList().filter((n) => Boolean(n.isFavorite)).length,
  );

  readonly availableTags = computed<string[]>(() => {
    const set = new Set<string>();
    for (const note of this.notesService.notesList()) {
      for (const tag of note.tags || []) {
        if (tag.trim()) set.add(tag.trim());
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  });

  // Estados de arrastrar y soltar (Drag and Drop)
  readonly draggedItem = signal<DraggedItem | null>(null);
  readonly dragOverSpaceId = signal<string | null>(null);
  readonly isDragOverRoot = signal<boolean>(false);

  // Estados del modal interactivo "Mover a..."
  readonly showMoveModal = signal<boolean>(false);
  readonly movingTarget = signal<MovingTarget | null>(null);
  readonly selectedDestinationId = signal<string | null>(null);

  /**
   * Árbol de espacios/directorios ordenado jerárquicamente a partir de la lista plana de MongoDB.
   */
  readonly rootSpaces = computed(() => buildSpaceTree(this.spacesService.spacesList()));

  readonly spaceActions = computed<SidebarItemAction[]>(() => [
    { id: 'create-note', icon: 'file', label: this.i18n.t('nav.new_document') },
    { id: 'create-folder', icon: 'folder', label: this.i18n.t('nav.create_subspace') },
    { id: 'rename', icon: 'pen', label: this.i18n.t('nav.rename') },
    { id: 'move', icon: 'folder-input', label: this.i18n.t('nav.move') },
    { id: 'delete', icon: 'trash', label: this.i18n.t('nav.delete_space'), destructive: true },
  ]);

  readonly noteActions = computed<SidebarItemAction[]>(() => [
    { id: 'favorite', icon: 'star', label: this.i18n.t('nav.add_favorite') },
    { id: 'split', icon: 'columns', label: this.i18n.t('nav.open_split') },
    { id: 'move', icon: 'folder-input', label: this.i18n.t('nav.move') },
    { id: 'delete', icon: 'trash', label: this.i18n.currentLang() === 'es' ? 'Enviar a papelera' : 'Move to trash', destructive: true },
  ]);

  onNoteAction(note: NoteSummary, action: string): void {
    if (action === 'delete') this.actions.deleteDocument(note);
    else if (action === 'move') this.openMoveNoteModal(note);
    else if (action === 'favorite') this.notesService.toggleFavorite(note._id).subscribe();
    else if (action === 'split') void this.splitView.openInSplit(note._id);
  }

  onSpaceAction(space: Space, action: string): void {
    switch (action) {
      case 'create-note': this.createNoteInSpace(space); break;
      case 'create-folder': this.createSubdirectory(space); break;
      case 'rename': this.renameSpace(space); break;
      case 'move': this.openMoveSpaceModal(space); break;
      case 'delete': this.deleteSpace(space); break;
    }
  }

  /**
   * Lista de destinos válidos para el modal de mover, filtrando el nodo actual y sus descendientes si es carpeta.
   */
  readonly availableDestinations = computed<Space[]>(() => {
    const target = this.movingTarget();
    const all = this.spacesService.spacesList();
    if (!target) return all;
    if (target.type === 'note') return all;
    return all.filter((s) => !this.isDescendant(target.id, s._id));
  });

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.showUserMenu()) {
      this.showUserMenu.set(false);
    }
    if (this.showSettingsMenu()) {
      this.showSettingsMenu.set(false);
    }
  }

  ngOnInit(): void {
    if (!this.isAuthenticated()) {
      if (typeof window !== 'undefined' && window.innerWidth > 760) {
        this.notesService.isSidebarCollapsed.set(false);
      }
      return;
    }
    this.spacesService.loadSpaces().subscribe({
      next: (spaces) => {
        // Expandir por defecto todos los directorios al iniciar
        const allIds = new Set(spaces.map((s) => s._id));
        this.expandedSpaces.set(allIds);
      },
      error: () => {
        // Sin conexión o sesión caducada: el árbol queda vacío.
      },
    });
    this.notesService.loadNotes().subscribe({ error: () => {} });
  }

  toggleUserMenu(event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.showSettingsMenu.set(false);
    this.showUserMenu.update((prev) => !prev);
  }

  toggleSettingsMenu(event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.showUserMenu.set(false);
    this.showSettingsMenu.update((prev) => !prev);
  }

  toggleTheme(): void {
    this.theme.toggleTheme();
  }

  toggleLanguage(): void {
    this.i18n.toggleLanguage();
  }

  goToLogin(): void {
    this.showSettingsMenu.set(false);
    if (this.router) {
      void this.router.navigate(['/login'], {
        queryParams: { document: this.notesService.currentNote()?._id || undefined },
      });
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign('/login');
    }
  }

  readonly loggingOut = signal(false);
  readonly logoutFailed = signal(false);

  logout(): void {
    this.loggingOut.set(true);
    this.logoutFailed.set(false);
    this.authService.logout().subscribe({
      next: () => this.loggingOut.set(false),
      error: () => {
        this.loggingOut.set(false);
        this.logoutFailed.set(true);
      },
    });
  }

  isSpaceExpanded(spaceId: string): boolean {
    return this.expandedSpaces().has(spaceId);
  }

  toggleSpace(spaceId: string, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.expandedSpaces.update((prev) => {
      const next = new Set(prev);
      if (next.has(spaceId)) {
        next.delete(spaceId);
      } else {
        next.add(spaceId);
      }
      return next;
    });
  }

  /**
   * Obtiene las notas que pertenecen directamente a este espacio/directorio.
   */
  getNotesForSpace(space: Space): NoteSummary[] {
    const allNotes = this.notesService.notesList();
    const query = this.searchQuery.trim().toLowerCase();
    const onlyFav = this.layout.sidebarViewMode() === 'favorites';
    const status = this.statusFilter();
    const tag = this.tagFilter();
    const spacePath = (space.path || '').toLowerCase();
    const spaceName = space.name.toLowerCase();

    return allNotes.filter((note) => {
      const noteSpace = (note.space || '').toLowerCase();
      const matchSpace =
        noteSpace === spacePath ||
        noteSpace === spaceName ||
        (noteSpace.endsWith('/' + spaceName) && (spacePath ? noteSpace === spacePath : true));

      if (!matchSpace) return false;
      if (onlyFav && !note.isFavorite) return false;
      if (status !== 'all' && (note.status || 'draft') !== status) return false;
      if (tag && !(note.tags || []).includes(tag)) return false;
      if (!query) return true;
      return note.title.toLowerCase().includes(query);
    });
  }

  totalNotesCount(): number {
    return this.notesService.notesList().length;
  }

  selectSpace(space: Space, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.layout.sidebarViewMode.set('all');
    const targetSpace = space.path || space.name;
    this.notesService.activeSpace.set(targetSpace);

    // Asegurar que el espacio esté expandido
    this.expandedSpaces.update((prev) => {
      const next = new Set(prev);
      next.add(space._id);
      return next;
    });

    // Cargar o filtrar las notas del espacio
    if (this.isAuthenticated()) {
      this.notesService.loadNotes(targetSpace).subscribe({ error: () => {} });
    }
  }

  showAllNotes(expand = false): void {
    this.layout.sidebarViewMode.set('all');
    this.notesService.activeSpace.set('all');
    if (this.isAuthenticated()) {
      this.notesService.loadNotes().subscribe({ error: () => {} });
    }
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  showDashboard(expand = false): void {
    this.layout.sidebarViewMode.set('dashboard');
    this.notesService.activeSpace.set('all');
    this.notesService.currentNote.set(null);
    this.layout.dashboardTab?.set('all');
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  showRecentDocuments(expand = false): void {
    this.layout.sidebarViewMode.set('recent');
    this.notesService.activeSpace.set('all');
    this.notesService.currentNote.set(null);
    this.layout.dashboardTab?.set('all');
    if (this.isAuthenticated()) {
      this.notesService.loadNotes().subscribe({ error: () => {} });
    }
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  showLocalFiles(expand = false): void {
    this.layout.sidebarViewMode.set('local');
    this.notesService.currentNote.set(null);
    this.layout.dashboardTab?.set('local');
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  showFavorites(expand = false): void {
    this.layout.sidebarViewMode.set('favorites');
    this.notesService.activeSpace.set('all');
    if (this.isAuthenticated()) {
      this.notesService.loadNotes('all').subscribe({ error: () => {} });
    } else {
      this.notesService.currentNote.set(null);
      this.layout.dashboardTab?.set('favorites');
    }
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  showTrash(expand = false): void {
    this.layout.sidebarViewMode.set('trash');
    if (this.isAuthenticated()) {
      this.notesService.loadTrash().subscribe({ error: () => {} });
    }
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  showAdminDashboard(expand = false): void {
    if (!this.isAdmin()) return;
    this.layout.sidebarViewMode.set('admin');
    this.notesService.currentNote.set(null);
    if (expand) this.notesService.isSidebarCollapsed.set(false);
  }

  openDirectories(): void {
    this.layout.sidebarViewMode.set('all');
    this.notesService.isSidebarCollapsed.set(false);
  }

  restoreFromTrash(noteId: string): void {
    if (!this.isAuthenticated()) return;
    this.notesService.restoreNote(noteId).subscribe({ error: () => {} });
  }

  permanentlyDeleteFromTrash(note: NoteSummary): void {
    this.dialogs.open({
      kind: 'confirm',
      title: this.i18n.t('nav.trash_delete_permanent'),
      icon: 'trash',
      destructive: true,
      message:
        this.i18n.currentLang() === 'es'
          ? `¿Eliminar definitivamente “${note.title}”? Esta acción no se puede deshacer.`
          : `Permanently delete “${note.title}”? This cannot be undone.`,
      submitLabel: this.i18n.t('nav.trash_delete_permanent'),
      onSubmit: async () => {
        await new Promise<void>((resolve, reject) => {
          this.notesService.permanentlyDeleteNote(note._id).subscribe({
            next: () => resolve(),
            error: (err) => reject(err),
          });
        });
      },
    });
  }

  emptyTrash(): void {
    this.dialogs.open({
      kind: 'confirm',
      title: this.i18n.t('nav.trash_empty'),
      icon: 'trash',
      destructive: true,
      message:
        this.i18n.currentLang() === 'es'
          ? '¿Vaciar toda la papelera definitivamente?'
          : 'Permanently delete all items in trash?',
      submitLabel: this.i18n.t('nav.trash_empty'),
      onSubmit: async () => {
        await new Promise<void>((resolve, reject) => {
          this.notesService.emptyTrash().subscribe({
            next: () => resolve(),
            error: (err) => reject(err),
          });
        });
      },
    });
  }

  openNote(note: NoteSummary): void {
    this.layout.sidebarViewMode.set('all');
    this.notesService.loadNoteById(note._id).subscribe({ error: () => {} });
    if (typeof window !== 'undefined' && window.innerWidth <= 760) {
      this.notesService.isSidebarCollapsed.set(true);
    }
  }

  openCreateDocModal(space?: Space, event?: MouseEvent): void {
    event?.stopPropagation();
    if (!this.isAuthenticated()) {
      this.actions.createLocalDocumentFlow?.(space, () => {
        if (space) this.expandedSpaces.update((previous) => new Set(previous).add(space._id));
      });
      return;
    }
    this.actions.createDocument(space, () => {
      if (space) this.expandedSpaces.update((previous) => new Set(previous).add(space._id));
    });
  }

  createTypedDocument(type: DocType, event?: MouseEvent): void {
    event?.stopPropagation();
    this.actions.createDocumentByType?.(type, !this.isAuthenticated());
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
      case 'pdf':
        return 'file-text';
      default:
        return 'file-text';
    }
  }

  createNoteInActiveSpace(): void {
    this.openCreateDocModal();
  }

  createNoteInSpace(space: Space, event?: MouseEvent): void {
    this.openCreateDocModal(space, event);
  }

  createInActiveSpace(): void {
    this.createNoteInActiveSpace();
  }

  createDirectory(): void {
    this.actions.createDirectory(null, (created) => {
      this.expandedSpaces.update((previous) => new Set(previous).add(created._id));
      this.selectSpace(created);
    });
  }

  createSubdirectory(parentSpace: Space, event?: MouseEvent): void {
    event?.stopPropagation();
    this.actions.createDirectory(parentSpace, (created) => {
      this.expandedSpaces.update((previous) => new Set(previous).add(parentSpace._id).add(created._id));
      this.selectSpace(created);
    });
  }

  renameSpace(space: Space, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.actions.renameDirectory(space, (updated) => {
      if (this.notesService.activeSpace() === (space.path || space.name)) this.notesService.activeSpace.set(updated.path || updated.name);
      this.notesService.loadNotes().subscribe({ error: () => {} });
    });
  }

  deleteSpace(space: Space, event?: MouseEvent): void {
    if (event) {
      event.stopPropagation();
    }
    this.actions.deleteDirectory(space, () => this.showAllNotes());
  }

  // ==========================================
  // ARRASTRAR Y SOLTAR (DRAG & DROP)
  // ==========================================

  onDragStartNote(note: NoteSummary, event: DragEvent): void {
    event.stopPropagation();
    this.draggedItem.set({
      type: 'note',
      id: note._id,
      name: note.title || 'Untitled',
    });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', `note:${note._id}`);
    }
  }

  onDragStartSpace(space: Space, event: DragEvent): void {
    event.stopPropagation();
    this.draggedItem.set({
      type: 'space',
      id: space._id,
      name: space.name,
    });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', `space:${space._id}`);
    }
  }

  onDragEnd(): void {
    this.draggedItem.set(null);
    this.dragOverSpaceId.set(null);
    this.isDragOverRoot.set(false);
  }

  onDragOverSpace(space: Space, event: DragEvent): void {
    const dragged = this.draggedItem();
    if (!dragged) return;

    // Si se arrastra una carpeta sobre sí misma o sus descendientes, ignorar
    if (dragged.type === 'space') {
      if (dragged.id === space._id || this.isDescendant(dragged.id, space._id)) {
        return;
      }
    }

    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dragOverSpaceId.set(space._id);
  }

  onDragLeaveSpace(space: Space, event: DragEvent): void {
    event.stopPropagation();
    if (this.dragOverSpaceId() === space._id) {
      this.dragOverSpaceId.set(null);
    }
  }

  onDropOnSpace(targetSpace: Space, event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const dragged = this.draggedItem();
    this.dragOverSpaceId.set(null);
    this.draggedItem.set(null);

    if (!dragged) return;

    if (dragged.type === 'note') {
      const targetPath = targetSpace.path || targetSpace.name;
      this.notesService.moveNoteToSpace(dragged.id, targetPath).subscribe({
        next: () => {
          this.expandedSpaces.update((prev) => new Set(prev).add(targetSpace._id));
        },
      });
    } else if (dragged.type === 'space') {
      if (dragged.id === targetSpace._id) return;
      if (this.isDescendant(dragged.id, targetSpace._id)) {
        this.dialogs.notice(this.i18n.t('nav.move'),
          this.i18n.currentLang() === 'es'
            ? 'No puedes mover una carpeta dentro de sí misma o de sus subcarpetas.'
            : 'Cannot move a folder into itself or its subfolders.',
        );
        return;
      }
      this.spacesService.moveSpace(dragged.id, targetSpace._id).subscribe({
        next: () => {
          this.expandedSpaces.update((prev) => new Set(prev).add(targetSpace._id));
        },
      });
    }
  }

  onDragOverRoot(event: DragEvent): void {
    const dragged = this.draggedItem();
    if (!dragged || dragged.type !== 'space') return;

    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.isDragOverRoot.set(true);
  }

  onDragLeaveRoot(event: DragEvent): void {
    event.stopPropagation();
    this.isDragOverRoot.set(false);
  }

  onDropOnRoot(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
    const dragged = this.draggedItem();
    this.isDragOverRoot.set(false);
    this.draggedItem.set(null);

    if (!dragged || dragged.type !== 'space') return;

    this.spacesService.moveSpace(dragged.id, null).subscribe();
  }

  // ==========================================
  // MODAL / DIÁLOGO "MOVER A..."
  // ==========================================

  openMoveNoteModal(note: NoteSummary, event?: MouseEvent): void {
    if (event) event.stopPropagation();
    this.movingTarget.set({
      type: 'note',
      id: note._id,
      name: note.title || 'Untitled',
      currentSpace: note.space,
    });
    this.selectedDestinationId.set(null);
    this.showMoveModal.set(true);
  }

  openMoveSpaceModal(space: Space, event?: MouseEvent): void {
    if (event) event.stopPropagation();
    this.movingTarget.set({
      type: 'space',
      id: space._id,
      name: space.name,
      currentSpace: space.path || space.name,
    });
    this.selectedDestinationId.set(space.parentId ? space.parentId.toString() : null);
    this.showMoveModal.set(true);
  }

  closeMoveModal(): void {
    this.showMoveModal.set(false);
    this.movingTarget.set(null);
    this.selectedDestinationId.set(null);
  }

  confirmModalMove(): void {
    const target = this.movingTarget();
    if (!target) return;

    const destId = this.selectedDestinationId();

    if (target.type === 'note') {
      let targetPath = 'Research';
      if (destId) {
        const destSpace = this.spacesService.spacesList().find((s) => s._id === destId);
        if (destSpace) {
          targetPath = destSpace.path || destSpace.name;
        }
      }
      this.notesService.moveNoteToSpace(target.id, targetPath).subscribe({
        next: () => {
          if (destId) {
            this.expandedSpaces.update((prev) => new Set(prev).add(destId));
          }
          this.closeMoveModal();
        },
      });
    } else if (target.type === 'space') {
      if (destId === target.id) {
        this.dialogs.notice(this.i18n.t('nav.move'),
          this.i18n.currentLang() === 'es'
            ? 'Una carpeta no puede ser su propio padre.'
            : 'A directory cannot be its own parent.',
        );
        return;
      }
      if (destId && this.isDescendant(target.id, destId)) {
        this.dialogs.notice(this.i18n.t('nav.move'),
          this.i18n.currentLang() === 'es'
            ? 'No puedes mover una carpeta dentro de sí misma o de sus subcarpetas.'
            : 'Cannot move a folder into itself or its subfolders.',
        );
        return;
      }
      this.spacesService.moveSpace(target.id, destId).subscribe({
        next: () => {
          if (destId) {
            this.expandedSpaces.update((prev) => new Set(prev).add(destId));
          }
          this.closeMoveModal();
        },
      });
    }
  }

  /**
   * Determina si candidateId es igual a ancestorId o es uno de sus descendientes.
   */
  isDescendant(ancestorId: string, candidateId: string): boolean {
    if (ancestorId === candidateId) return true;
    const all = this.spacesService.spacesList();
    let curr = all.find((s) => s._id === candidateId);
    while (curr && curr.parentId) {
      const pid = curr.parentId.toString();
      if (pid === ancestorId) return true;
      curr = all.find((s) => s._id === pid);
    }
    return false;
  }

  userInitials(): string {
    const name = this.authService.currentUser()?.name || 'User';
    return name
      .split(' ')
      .map((n) => n[0])
      .slice(0, 2)
      .join('')
      .toUpperCase();
  }
}
