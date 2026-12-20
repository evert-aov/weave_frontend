import { Component, HostListener, OnDestroy, computed, effect, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { SidebarComponent } from '../../layout/sidebar/sidebar.component';
import { DocumentEditorComponent } from '../../editor/document-editor/document-editor.component';
import { DocumentTabsComponent } from '../../layout/document-tabs/document-tabs.component';
import { AiAssistantSidebarComponent } from '../../layout/ai-assistant-sidebar/ai-assistant-sidebar.component';
import { SplitDocumentPaneComponent } from '../../layout/split-document-pane/split-document-pane.component';
import { CommandPaletteComponent } from '../../shared/components/command-palette/command-palette.component';
import { KnowledgeGraphModalComponent } from '../../shared/components/knowledge-graph-modal/knowledge-graph-modal.component';
import { NotesService } from '../../core/services/notes.service';
import { I18nService } from '../../core/services/i18n.service';
import { LazyLoadStateComponent } from '../../shared/components/lazy-load-state/lazy-load-state.component';
import { DocumentReferencesDirective } from '../../shared/directives/document-references.directive';
import { DocumentReferencePickerComponent } from '../../shared/components/document-reference-picker/document-reference-picker.component';
import { DocumentReferenceService } from '../../core/services/document-reference.service';
import { DocumentNavigationService } from '../../core/services/document-navigation.service';
import { isDocumentId } from '../../core/utils/document-link';
import { DialogService } from '../../core/services/dialog.service';
import { AppDialogComponent } from '../../shared/components/app-dialog/app-dialog.component';
import { NewDocumentModalComponent } from '../../shared/components/new-document-modal/new-document-modal.component';
import { AdminDashboardComponent } from '../admin-dashboard/admin-dashboard.component';
import { AuthService } from '../../core/services/auth.service';
import { AiDbNoteModalComponent } from '../../layout/ai-db-note-modal/ai-db-note-modal.component';
import { AiEditDiffModalComponent } from '../../shared/components/ai-edit-diff-modal/ai-edit-diff-modal.component';
import { BibliographyModalComponent } from '../../shared/components/bibliography-modal/bibliography-modal.component';
import { ShareDocumentModalComponent } from '../../shared/components/share-document-modal/share-document-modal.component';
import { CommentsDrawerComponent } from '../../shared/components/comments-drawer/comments-drawer.component';
import { AiService } from '../../core/services/ai.service';
import { SplitViewService } from '../../core/services/split-view.service';
import { WorkspaceLayoutService } from '../../core/services/workspace-layout.service';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { ThemeService } from '../../core/services/theme.service';
import { AuthSessionService } from '../../core/services/auth-session.service';
import { IconComponent } from '../../shared/components/icon/icon.component';

/**
 * Vista principal del Espacio de Trabajo de Weave.
 * Integra la barra lateral colapsable, la barra de navegación superior,
 * la barra de pestañas simultáneas y el editor dinámico con el Asistente de IA.
 */
@Component({
  selector: 'app-workspace',
  standalone: true,
  imports: [
    CommonModule,
    SidebarComponent,
    DocumentTabsComponent,
    DocumentEditorComponent,
    AiAssistantSidebarComponent,
    SplitDocumentPaneComponent,
    CommandPaletteComponent,
    KnowledgeGraphModalComponent,
    LazyLoadStateComponent,
    DocumentReferencesDirective,
    DocumentReferencePickerComponent,
    AppDialogComponent,
    NewDocumentModalComponent,
    AdminDashboardComponent,
    AiDbNoteModalComponent,
    AiEditDiffModalComponent,
    BibliographyModalComponent,
    ShareDocumentModalComponent,
    CommentsDrawerComponent,
    IconComponent,
  ],
  templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.css',
})
export class WorkspaceComponent implements OnDestroy {
  readonly notesService = inject(NotesService);
  readonly aiService = inject(AiService);
  readonly i18n = inject(I18nService);
  readonly references = inject(DocumentReferenceService);
  readonly navigation = inject(DocumentNavigationService);
  readonly dialogs = inject(DialogService);
  readonly splitView = inject(SplitViewService);
  readonly layout = inject(WorkspaceLayoutService);
  readonly actions = inject(WorkspaceActionsService);
  readonly authService = inject(AuthService);
  private readonly themeService = inject(ThemeService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authSession = inject(AuthSessionService);
  private isDraggingSplit = false;

  /** La barra de pestañas solo aparece cuando hay un documento o pestañas abiertas. */
  readonly showTabBar = computed(
    () => Boolean(this.notesService.currentNote()) || this.notesService.openTabs().length > 0,
  );

  constructor() {
    void this.actions.openTauriLaunchFileIfPresent();
    let displayedDocument = false;
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('document');
      if (!isDocumentId(id) || this.notesService.currentNote()?._id === id) return;
      if (!this.authSession.token()) {
        // Un enlace profundo a un documento requiere sesión; los invitados vuelven al dashboard.
        void this.router.navigate(['/login'], {
          queryParams: { document: id },
          replaceUrl: true,
        });
        return;
      }
      this.navigation.open(id);
    });
    effect(() => {
      const id = this.notesService.currentNote()?._id ?? null;
      if (id) displayedDocument = true;
      if (this.notesService.isLoadingNote()) return;
      const requested = this.route.snapshot.queryParamMap.get('document');
      if (requested === id || (!id && requested && !displayedDocument)) return;
      if (!id && requested && !this.authSession.token()) return;
      void this.router.navigate([], { relativeTo: this.route, queryParams: { document: id }, queryParamsHandling: 'merge', replaceUrl: true });
    });
  }

  @HostListener('window:keydown', ['$event'])
  onWorkspaceKeydown(event: KeyboardEvent): void {
    if (this.layout.globalSearchEnabled && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.layout.commandPaletteOpen.update((v) => !v);
    }
  }

  onPaletteOpenNote(noteId: string): void {
    if (!this.notesService.isLocalNoteId(noteId) && !this.authSession.token()) return;
    this.notesService.loadNoteById(noteId).subscribe({ error: () => {} });
  }

  onPaletteAction(actionId: string): void {
    switch (actionId) {
      case 'new-doc':
        if (this.authSession.token()) this.actions.createDocument();
        else this.actions.createLocalDocumentFlow();
        break;
      case 'toggle-split':
        this.splitView.toggleSplit();
        break;
      case 'open-graph':
        this.layout.knowledgeGraphOpen.set(true);
        break;
      case 'open-versions':
        if (this.notesService.currentNote()) this.layout.versionHistoryOpen.set(true);
        break;
      case 'open-bibliography':
        this.layout.bibliographyOpen.set(true);
        break;
      case 'open-share':
        if (this.notesService.currentNote()) this.layout.shareModalOpen.set(true);
        break;
      case 'open-comments':
        if (this.notesService.currentNote()) this.layout.commentsDrawerOpen.update((v) => !v);
        break;
      case 'toggle-favorite':
        this.notesService.toggleFavorite().subscribe();
        break;
      case 'toggle-ai':
        this.aiService.toggleSidebar();
        break;
      case 'toggle-theme':
        this.themeService.toggleTheme();
        break;
      case 'open-trash':
        if (!this.authSession.token()) break;
        this.notesService.isSidebarCollapsed.set(false);
        this.layout.sidebarViewMode.set('trash');
        this.notesService.loadTrash().subscribe({ error: () => {} });
        break;
      case 'export-backup':
        this.notesService.exportBackup(this.notesService.activeSpace()).subscribe((payload) => {
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = `weave-backup-${new Date().toISOString().slice(0, 10)}.weave.json`;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          URL.revokeObjectURL(url);
        });
        break;
    }
  }

  startSplitResize(event: MouseEvent): void {
    event.preventDefault();
    this.isDraggingSplit = true;
  }

  @HostListener('window:mousemove', ['$event'])
  onWindowMouseMove(event: MouseEvent): void {
    if (!this.isDraggingSplit) return;
    const container = document.querySelector('.workspace-content') as HTMLElement | null;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((event.clientX - rect.left) / rect.width) * 100;
    this.splitView.setSplitPercent(pct);
  }

  @HostListener('window:mouseup')
  onWindowMouseUp(): void {
    this.isDraggingSplit = false;
  }

  ngOnDestroy(): void { this.references.close(); this.dialogs.close(true); }
}
