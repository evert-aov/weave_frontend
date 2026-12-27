import { Component, ElementRef, HostListener, ViewChild, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { IconComponent, IconName } from '../../shared/components/icon/icon.component';
import { DocumentTab } from '../../core/models/tab.model';
import { DocType, NoteStatus, WorkspaceBackupPayload } from '../../core/models/note.model';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { AiService } from '../../core/services/ai.service';
import { ThemeService } from '../../core/services/theme.service';
import { SplitViewService } from '../../core/services/split-view.service';
import { OfflineSyncService } from '../../core/services/offline-sync.service';
import { WorkspaceLayoutService } from '../../core/services/workspace-layout.service';
import { CollabPresenceService } from '../../core/services/collab-presence.service';
import { ViewportService } from '../../core/services/viewport.service';
import { MobileEditorHeaderService } from '../../core/services/mobile-editor-header.service';
import { DialogService } from '../../core/services/dialog.service';
import { ExportModalComponent } from '../../export/components/export-modal/export-modal.component';
import { VersionHistoryModalComponent } from '../../shared/components/version-history-modal/version-history-modal.component';
import { LazyLoadStateComponent } from '../../shared/components/lazy-load-state/lazy-load-state.component';
import { documentHref } from '../../core/utils/document-link';
import { getNoteIcon as resolveNoteIcon } from '../../core/utils/doc-type.utils';
import { downloadJson } from '../../core/utils/download';
import {
  buildLiveEmbedTableHtml,
  extractLiveRangeFromSheet,
} from '../../shared/utils/live-sheet-embed';
import { firstValueFrom } from 'rxjs';

/**
 * Barra de Pestañas y Cabecera Principal de Weave.
 * Integra las pestañas simultáneas y las acciones globales en recuadros:
 * [ Save ] [ IA ] [ Export ] [ Settings ] [ Delete ].
 */
@Component({
  selector: 'app-document-tabs',
  standalone: true,
  imports: [CommonModule, IconComponent, ExportModalComponent, VersionHistoryModalComponent, LazyLoadStateComponent],
  templateUrl: './document-tabs.component.html',
  styleUrl: './document-tabs.component.css',
})
export class DocumentTabsComponent {
  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  readonly aiService = inject(AiService);
  readonly themeService = inject(ThemeService);
  readonly splitView = inject(SplitViewService);
  readonly offlineSync = inject(OfflineSyncService);
  readonly layout = inject(WorkspaceLayoutService);
  readonly collabPresence = inject(CollabPresenceService);
  readonly viewport = inject(ViewportService);
  readonly mobileHeader = inject(MobileEditorHeaderService);
  private readonly actions = inject(WorkspaceActionsService);
  private readonly dialogs = inject(DialogService);

  @ViewChild('backupFileInput') backupFileInput?: ElementRef<HTMLInputElement>;

  readonly showExportModal = signal<boolean>(false);
  readonly showSettingsMenu = signal<boolean>(false);
  readonly showMobileTabsMenu = signal<boolean>(false);
  readonly showMobileMoreMenu = signal<boolean>(false);
  readonly isCopiedLink = signal<boolean>(false);
  readonly isFullscreen = signal<boolean>(false);
  readonly activeCollabPeers = computed(() => {
    const noteId = this.notesService.currentNote()?._id;
    if (!noteId || this.collabPresence.activeNoteId() !== noteId) return [];
    return this.collabPresence.peers();
  });

  peerInitials(name: string): string {
    const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
  }

  readonly mobileSubtitle = computed<string>(() => {
    const custom = this.mobileHeader.actions()?.subtitle;
    if (custom) return custom;
    const note = this.notesService.currentNote();
    if (!note) return '';
    const isEs = this.i18n.currentLang() === 'es';
    const origin = this.notesService.isLocalNoteId(note._id) ? 'Local' : (isEs ? 'Nube' : 'Cloud');
    const saved = this.notesService.saveStatus() === 'saving'
      ? (isEs ? 'Guardando...' : 'Saving...')
      : (isEs ? 'Guardado' : 'Saved');
    return `${origin} • ${saved}`;
  });

  /** Muestra la opción de lectura/edición para documentos de bloques y el lienzo */
  readonly showReadingToggle = computed<boolean>(
    () => !this.notesService.isSpecializedDoc() || this.notesService.currentNote()?.docType === 'canvas',
  );

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('fullscreenchange', () => {
        this.isFullscreen.set(!!document.fullscreenElement);
      });
    }
  }

  @HostListener('document:mousedown', ['$event'])
  onDocumentMouseDown(event: MouseEvent): void {
    const target = event.target as HTMLElement;
    if (!target.closest('.header-settings-container')) {
      this.showSettingsMenu.set(false);
    }
    if (!target.closest('.mobile-title-switcher')) {
      this.showMobileTabsMenu.set(false);
    }
    if (!target.closest('.mobile-more-container')) {
      this.showMobileMoreMenu.set(false);
    }
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      this.saveCurrentNote();
    }
  }

  onTabClick(tab: DocumentTab, event?: MouseEvent): void {
    if (event?.altKey) {
      void this.splitView.openInSplit(tab.noteId);
      return;
    }
    this.notesService.switchTab(tab.noteId);
  }

  onTabClose(tab: DocumentTab, event: MouseEvent): void {
    event.stopPropagation();
    this.notesService.closeTab(tab.noteId, event);
  }

  onAuxClick(tab: DocumentTab, event: MouseEvent): void {
    // Clic con la rueda central del ratón cierra la pestaña
    if (event.button === 1) {
      event.preventDefault();
      this.notesService.closeTab(tab.noteId, event);
    }
  }

  createNewDocument(event: MouseEvent): void {
    event.stopPropagation();
    this.actions.createDocument();
  }

  saveCurrentNote(): void {
    this.notesService.saveCurrentNote();
  }

  toggleAi(): void {
    this.aiService.toggleSidebar();
  }

  openExport(): void {
    if (this.notesService.currentNote()) {
      this.showExportModal.set(true);
    }
  }

  toggleSettings(): void {
    this.showSettingsMenu.update((v) => !v);
  }

  deleteCurrentNote(): void {
    const note = this.notesService.currentNote();
    if (note) {
      this.actions.deleteDocument(note);
    }
  }

  copyDocumentLink(): void {
    const id = this.notesService.currentNote()?._id;
    if (!id || typeof window === 'undefined') return;
    const url = new URL(documentHref(id), window.location.origin).href;
    navigator.clipboard.writeText(url).then(() => {
      this.isCopiedLink.set(true);
      setTimeout(() => this.isCopiedLink.set(false), 2000);
    });
  }

  toggleFullscreen(): void {
    if (typeof document === 'undefined') return;
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }
  }

  openVersionHistory(): void {
    if (!this.layout.versionHistoryEnabled || !this.notesService.currentNote()) return;
    this.showSettingsMenu.set(false);
    this.layout.versionHistoryOpen.set(true);
  }

  openBacklinksNotice(): void {
    const note = this.notesService.currentNote();
    if (!note) return;
    this.showSettingsMenu.set(false);
    this.notesService.getBacklinks(note._id).subscribe({
      next: (links) => {
        const message = links.length
          ? links.map((l) => `• ${l.title} (${l.space})`).join('\n')
          : this.i18n.t('backlinks.empty');
        this.dialogs.notice(this.i18n.t('backlinks.title'), message);
      },
      error: () => {
        this.dialogs.notice(this.i18n.t('backlinks.title'), this.i18n.t('backlinks.empty'));
      },
    });
  }

  async syncLiveTablesInWord(): Promise<void> {
    const note = this.notesService.currentNote();
    if (!note || note.docType !== 'doc' || !Array.isArray(note.docData?.pages)) return;
    this.showSettingsMenu.set(false);
    const liveRe = /<table\b[^>]*data-weave-live-source="sheet:([^":]+):([^":]*):([^":]+)"[^>]*>[\s\S]*?<\/table>/gi;
    let updatedCount = 0;
    const nextPages = [];
    for (const page of note.docData.pages) {
      let html = String(page?.html || '');
      const matches = Array.from(html.matchAll(liveRe));
      for (const m of matches) {
        try {
          const sheetNote = await firstValueFrom(this.notesService.fetchFreshNoteById(m[1]));
          const extracted = extractLiveRangeFromSheet(sheetNote.docData, m[2], m[3]);
          const replacement = buildLiveEmbedTableHtml(m[1], m[2], m[3], extracted.headers, extracted.rows);
          html = html.split(m[0]).join(replacement);
          updatedCount++;
        } catch {
          // Conservar tabla existente si el origen ya no es accesible.
        }
      }
      nextPages.push({ ...page, html });
    }
    if (updatedCount > 0) {
      this.notesService.updateDocData({ ...note.docData, pages: nextPages }, note._id);
    }
    this.dialogs.notice(
      this.i18n.t('live_embed.sync'),
      updatedCount > 0
        ? (this.i18n.currentLang() === 'es' ? `Se actualizaron ${updatedCount} tablas desde Excel.` : `Updated ${updatedCount} tables from Excel.`)
        : (this.i18n.currentLang() === 'es' ? 'No se encontraron tablas Excel vinculadas en este documento.' : 'No linked Excel tables found in this document.'),
    );
  }

  toggleFavoriteCurrent(): void {
    const id = this.notesService.currentNote()?._id;
    if (!id) return;
    this.notesService.toggleFavorite(id).subscribe();
  }

  setCurrentStatus(status: NoteStatus): void {
    const id = this.notesService.currentNote()?._id;
    if (!id) return;
    this.notesService.setStatus(id, status).subscribe();
  }

  exportWorkspaceBackup(): void {
    this.showSettingsMenu.set(false);
    this.notesService.exportBackup(this.notesService.activeSpace()).subscribe({
      next: (payload) => {
        downloadJson(payload, `weave-backup-${new Date().toISOString().slice(0, 10)}.weave.json`);
      },
      error: () => {
        this.dialogs.notice(
          this.i18n.t('backup.export'),
          this.i18n.currentLang() === 'es' ? 'No se pudo exportar el respaldo.' : 'Could not export backup.',
        );
      },
    });
  }

  triggerImportBackup(): void {
    this.showSettingsMenu.set(false);
    this.backupFileInput?.nativeElement?.click();
  }

  onBackupFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}')) as WorkspaceBackupPayload;
        this.notesService.importBackup(parsed).subscribe({
          next: (res) => {
            this.dialogs.notice(
              this.i18n.t('backup.import'),
              this.i18n.currentLang() === 'es'
                ? `Se importaron ${res.importedNotes} documentos y ${res.importedSpaces} espacios.`
                : `Imported ${res.importedNotes} documents and ${res.importedSpaces} spaces.`,
            );
          },
          error: () => {
            this.dialogs.notice(
              this.i18n.t('backup.import'),
              this.i18n.currentLang() === 'es' ? 'No se pudo importar el archivo de respaldo.' : 'Could not import backup file.',
            );
          },
        });
      } catch {
        this.dialogs.notice(
          this.i18n.t('backup.import'),
          this.i18n.currentLang() === 'es' ? 'El archivo seleccionado no es un JSON válido.' : 'Selected file is not valid JSON.',
        );
      }
    };
    reader.readAsText(file);
  }

  getTabIcon(docType?: DocType): IconName {
    return resolveNoteIcon(docType);
  }
}
