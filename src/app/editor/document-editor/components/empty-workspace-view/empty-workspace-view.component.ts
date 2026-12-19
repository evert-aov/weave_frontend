import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { IconComponent, IconName } from '../../../../shared/components/icon/icon.component';
import { NotesService } from '../../../../core/services/notes.service';
import { AuthService } from '../../../../core/services/auth.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { WorkspaceLayoutService } from '../../../../core/services/workspace-layout.service';
import { WorkspaceActionsService } from '../../../../core/services/workspace-actions.service';
import { LocalFileRegistryService } from '../../../../core/services/local-file-registry.service';
import type { DocType, NoteSummary } from '../../../../core/models/note.model';

export type DashboardTab = 'all' | 'local' | 'favorites';

export interface DashboardDocTypeCard {
  type: DocType;
  icon: IconName;
  tone: string;
  titleKey: string;
  descriptionKey: string;
}

/**
 * Dashboard de inicio de Weave.
 * Visible sin iniciar sesión: permite crear documentos locales, abrir archivos del disco
 * y consultar los documentos recientes o favoritos.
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
  readonly i18n = inject(I18nService);
  readonly layout = inject(WorkspaceLayoutService);
  private readonly actions = inject(WorkspaceActionsService);
  private readonly authService = inject(AuthService);
  private readonly localFiles = inject(LocalFileRegistryService);
  private readonly router = inject(Router, { optional: true });

  private readonly fetchedNotes = signal<NoteSummary[] | null>(null);
  readonly loading = signal(false);
  readonly busy = signal(false);

  readonly activeTab: WritableSignal<DashboardTab> = this.layout.dashboardTab ?? signal<DashboardTab>('all');

  readonly isAuthenticated = computed(() => {
    const auth = this.authService as AuthService & { isAuthenticated?: () => boolean; currentUser?: () => unknown };
    if (typeof auth.isAuthenticated === 'function') return auth.isAuthenticated();
    return Boolean(auth.currentUser?.());
  });

  readonly documentTypes: DashboardDocTypeCard[] = [
    {
      type: 'block',
      icon: 'file-text',
      tone: 'block',
      titleKey: 'dashboard.type_block_title',
      descriptionKey: 'dashboard.type_block_desc',
    },
    {
      type: 'doc',
      icon: 'file-text',
      tone: 'word',
      titleKey: 'dashboard.type_word_title',
      descriptionKey: 'dashboard.type_word_desc',
    },
    {
      type: 'latex',
      icon: 'sigma',
      tone: 'latex',
      titleKey: 'dashboard.type_latex_title',
      descriptionKey: 'dashboard.type_latex_desc',
    },
    {
      type: 'sheet',
      icon: 'sheet',
      tone: 'sheet',
      titleKey: 'dashboard.type_sheet_title',
      descriptionKey: 'dashboard.type_sheet_desc',
    },
    {
      type: 'canvas',
      icon: 'canvas',
      tone: 'canvas',
      titleKey: 'dashboard.type_canvas_title',
      descriptionKey: 'dashboard.type_canvas_desc',
    },
    {
      type: 'pdf',
      icon: 'file-text',
      tone: 'pdf',
      titleKey: 'dashboard.type_pdf_title',
      descriptionKey: 'dashboard.type_pdf_desc',
    },
  ];

  readonly tabs: { id: DashboardTab; labelKey: string }[] = [
    { id: 'all', labelKey: 'dashboard.tab_all' },
    { id: 'local', labelKey: 'dashboard.tab_local' },
    { id: 'favorites', labelKey: 'dashboard.tab_favorites' },
  ];

  readonly recentNotes = computed<NoteSummary[]>(() => {
    const merged = new Map<string, NoteSummary>();
    for (const note of this.fetchedNotes() ?? []) {
      if (note?._id) merged.set(note._id, note);
    }
    for (const note of this.notesService.notesList()) {
      if (note?._id && !merged.has(note._id)) merged.set(note._id, note);
    }
    const recentItems = this.localFiles.recentItems?.() ?? [];
    for (const item of recentItems) {
      if (!item?.id) continue;
      const existing = merged.get(item.id);
      if (existing) {
        if (item.isFavorite !== undefined && existing.isFavorite === undefined) {
          merged.set(item.id, { ...existing, isFavorite: item.isFavorite });
        }
        continue;
      }
      merged.set(item.id, {
        _id: item.id,
        userId: 'local',
        title: item.title,
        space: item.space || 'Local',
        tags: [],
        docType: item.docType,
        isFavorite: Boolean(item.isFavorite),
        status: 'draft',
        createdAt: item.updatedAt,
        updatedAt: item.updatedAt,
      });
    }
    return Array.from(merged.values()).sort((a, b) => {
      const aTime = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const bTime = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return bTime - aTime;
    });
  });

  readonly visibleNotes = computed<NoteSummary[]>(() => {
    const tab = this.activeTab();
    const notes = this.recentNotes();
    const filtered =
      tab === 'local'
        ? notes.filter((note) => this.isLocalNote(note._id))
        : tab === 'favorites'
          ? notes.filter((note) => Boolean(note.isFavorite))
          : notes;
    return filtered.slice(0, 8);
  });

  ngOnInit(): void {
    if (!this.isAuthenticated()) return;
    this.loading.set(true);
    this.notesService.getAllNotesSummary().subscribe({
      next: (notes) => {
        this.fetchedNotes.set(notes);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
      },
    });
  }

  createNewDocument(): void {
    if (this.isAuthenticated()) {
      this.actions.createDocument();
    } else {
      this.actions.createLocalDocumentFlow?.();
    }
  }

  createDocumentOfType(type: DocType): void {
    this.actions.createDocumentByType?.(type, !this.isAuthenticated());
  }

  async openLocalFile(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.actions.openLocalOfficeWithoutLogin?.();
    } catch {
      // El selector de archivos puede cancelarse o fallar sin afectar al dashboard.
    } finally {
      this.busy.set(false);
    }
  }

  async importDocument(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.actions.importDocument?.(!this.isAuthenticated());
    } catch {
      // Mantiene el dashboard disponible si la importación no se completa.
    } finally {
      this.busy.set(false);
    }
  }

  setTab(tab: DashboardTab): void {
    this.activeTab.set(tab);
  }

  openNote(note: NoteSummary): void {
    if (this.isLocalNote(note._id)) {
      const cached = this.notesService.getCachedNote?.(note._id);
      if (cached) {
        this.layout.sidebarViewMode?.set('all');
        this.notesService.loadNoteById(note._id).subscribe({ error: () => {} });
        return;
      }
      const recent = this.localFiles.getRecent?.(note._id);
      if (recent?.filePath && this.localFiles.isTauri?.()) {
        this.layout.sidebarViewMode?.set('all');
        void this.actions.openLocalFileFromPath?.(recent.filePath);
        return;
      }
      const snapshot = this.localFiles.loadLocalNoteSnapshot?.(note._id);
      if (snapshot) {
        this.layout.sidebarViewMode?.set('all');
        this.notesService.openLocalNote?.(snapshot);
        return;
      }
      if (recent?.source === 'disk') {
        void this.openLocalFile();
      }
      return;
    }
    this.layout.sidebarViewMode?.set('all');
    this.notesService.loadNoteById(note._id).subscribe({ error: () => {} });
  }

  toggleFavorite(note: NoteSummary, event: MouseEvent): void {
    event.stopPropagation();
    if (this.isLocalNote(note._id) && !this.notesService.notesList().some((n) => n._id === note._id)) {
      this.localFiles.toggleRecentFavorite?.(note._id);
      return;
    }
    this.notesService.toggleFavorite?.(note._id).subscribe({ error: () => {} });
  }

  goToLogin(): void {
    if (this.router) {
      void this.router.navigate(['/login']);
      return;
    }
    if (typeof window !== 'undefined') window.location.assign('/login');
  }

  isLocalNote(id?: string | null): boolean {
    return Boolean(id && id.startsWith('local-'));
  }

  noteLocation(note: NoteSummary): string {
    if (this.isLocalNote(note._id)) {
      const recent = this.localFiles.getRecent?.(note._id);
      if (recent?.filePath) {
        const parts = recent.filePath.split(/[/\\]/);
        if (parts.length > 1) return parts[parts.length - 2] || this.i18n.t('dashboard.location_local');
      }
      return this.i18n.t('dashboard.location_local');
    }
    return note.space || this.i18n.t('dashboard.location_workspace');
  }

  formatDate(value?: string): string {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat(this.i18n.currentLang() === 'es' ? 'es-ES' : 'en-US', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }

  formatSize(note: NoteSummary): string {
    const full = this.notesService.getCachedNote?.(note._id);
    let bytes = 0;
    if (full) {
      try {
        bytes = new Blob([JSON.stringify({ blocks: full.blocks, docData: full.docData })]).size;
      } catch {
        bytes = 0;
      }
    }
    if (bytes <= 0) {
      bytes = this.localFiles.getRecent?.(note._id)?.sizeBytes ?? 0;
    }
    if (bytes <= 0) return '—';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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

  getFormatLabel(docType?: string): string {
    switch (docType) {
      case 'latex':
        return 'LaTeX';
      case 'sheet':
        return this.i18n.t('dashboard.format_sheet');
      case 'doc':
        return this.i18n.t('dashboard.format_word');
      case 'canvas':
        return this.i18n.t('dashboard.format_canvas');
      case 'slide':
        return this.i18n.t('dashboard.format_slide');
      case 'pdf':
        return 'PDF';
      default:
        return this.i18n.t('dashboard.format_block');
    }
  }
}
