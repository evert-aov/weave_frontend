import { ChangeDetectionStrategy, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IconComponent, IconName } from '../../shared/components/icon/icon.component';
import { NotesService } from '../../core/services/notes.service';
import { AuthService } from '../../core/services/auth.service';
import { I18nService } from '../../core/services/i18n.service';
import { DialogService } from '../../core/services/dialog.service';
import { WorkspaceLayoutService } from '../../core/services/workspace-layout.service';
import type { NoteSummary } from '../../core/models/note.model';
import { getNoteIcon as resolveNoteIcon } from '../../core/utils/doc-type.utils';

@Component({
  selector: 'app-trash-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, IconComponent],
  template: `
    <div class="trash-page">
      <header class="trash-header">
        <div class="trash-heading">
          <h1 class="trash-title font-display">{{ i18n.t('nav.trash') }}</h1>
          <p class="trash-subtitle">
            {{ i18n.currentLang() === 'es'
              ? 'Los documentos eliminados se conservan aquí hasta que los restaures o los elimines definitivamente.'
              : 'Deleted documents stay here until you restore or permanently delete them.' }}
          </p>
        </div>
        <div class="trash-header-actions">
          <button type="button" class="btn-secondary" (click)="backToDashboard()">
            <app-icon name="arrow-left" [size]="15"></app-icon>
            <span>{{ i18n.t('nav.dashboard') }}</span>
          </button>
          @if (notesService.trashList().length > 0) {
            <button type="button" class="btn-danger" (click)="emptyTrash()">
              <app-icon name="trash" [size]="15"></app-icon>
              <span>{{ i18n.t('nav.trash_empty') }}</span>
            </button>
          }
        </div>
      </header>

      <section class="trash-card" [attr.aria-label]="i18n.t('nav.trash')">
        <div class="trash-table-wrap">
          <table class="trash-table">
            <thead>
              <tr>
                <th scope="col">{{ i18n.t('dashboard.col_name') }}</th>
                <th scope="col">{{ i18n.t('dashboard.col_format') }}</th>
                <th scope="col">{{ i18n.t('dashboard.col_location') }}</th>
                <th scope="col">{{ i18n.t('dashboard.col_modified') }}</th>
                <th scope="col" class="col-actions">{{ i18n.currentLang() === 'es' ? 'Acciones' : 'Actions' }}</th>
              </tr>
            </thead>
            <tbody>
              @for (item of notesService.trashList(); track item._id) {
                <tr class="trash-row">
                  <td>
                    <div class="name-cell">
                      <span class="doc-type-icon" [ngClass]="item.docType || 'block'">
                        <app-icon [name]="getNoteIcon(item.docType)" [size]="15"></app-icon>
                      </span>
                      <span class="note-name">{{ item.title || 'Untitled' }}</span>
                    </div>
                  </td>
                  <td><span class="meta-pill">{{ getFormatLabel(item.docType) }}</span></td>
                  <td class="muted-cell">{{ item.space || i18n.t('dashboard.location_workspace') }}</td>
                  <td class="muted-cell">{{ formatDate(item.updatedAt || item.createdAt) }}</td>
                  <td class="col-actions">
                    <div class="row-actions">
                      <button
                        type="button"
                        class="btn-row"
                        (click)="restore(item._id)"
                        [title]="i18n.t('nav.trash_restore')"
                      >
                        <app-icon name="rotate-ccw" [size]="14"></app-icon>
                        <span>{{ i18n.t('nav.trash_restore') }}</span>
                      </button>
                      <button
                        type="button"
                        class="btn-row danger"
                        (click)="deletePermanently(item)"
                        [title]="i18n.t('nav.trash_delete_permanent')"
                      >
                        <app-icon name="trash" [size]="14"></app-icon>
                        <span>{{ i18n.currentLang() === 'es' ? 'Eliminar' : 'Delete' }}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="5">
                    <div class="empty-state">
                      <span class="empty-icon"><app-icon name="trash" [size]="20"></app-icon></span>
                      <strong>{{ i18n.t('nav.trash_empty_state') }}</strong>
                      <span>
                        {{ i18n.currentLang() === 'es'
                          ? 'No tienes documentos eliminados en este momento.'
                          : 'You have no deleted documents right now.' }}
                      </span>
                    </div>
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      height: 100%;
      overflow-y: auto;
      background: var(--canvas);
      color: var(--text);
    }
    .trash-page {
      max-width: 1040px;
      margin: 0 auto;
      padding: 40px 28px 56px;
      display: flex;
      flex-direction: column;
      gap: 24px;
    }
    .trash-header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      flex-wrap: wrap;
    }
    .trash-title {
      margin: 0;
      font-size: 32px;
      line-height: 1.15;
      letter-spacing: -0.02em;
      color: var(--text);
    }
    .trash-subtitle {
      margin: 6px 0 0;
      font-size: 14px;
      color: var(--muted);
      max-width: 58ch;
    }
    .trash-header-actions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .btn-secondary,
    .btn-danger,
    .btn-row {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }
    .btn-secondary {
      height: 36px;
      padding: 0 14px;
      border: 1px solid var(--border-strong);
      background: var(--bg);
      color: var(--text);
    }
    .btn-secondary:hover { background: var(--soft); }
    .btn-danger {
      height: 36px;
      padding: 0 14px;
      border: 1px solid color-mix(in srgb, #dc2626 35%, var(--border));
      background: color-mix(in srgb, #dc2626 10%, var(--bg));
      color: #dc2626;
    }
    .btn-danger:hover {
      background: color-mix(in srgb, #dc2626 18%, var(--bg));
    }
    .btn-secondary:focus-visible,
    .btn-danger:focus-visible,
    .btn-row:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .trash-card {
      border: 1px solid var(--border);
      border-radius: 12px;
      background: var(--bg);
      overflow: hidden;
    }
    .trash-table-wrap { overflow-x: auto; }
    .trash-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .trash-table thead th {
      text-align: left;
      padding: 11px 16px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      background: var(--panel);
      border-bottom: 1px solid var(--border);
    }
    .trash-table tbody td {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }
    .trash-table tbody tr:last-child td { border-bottom: none; }
    .trash-row:hover { background: var(--soft); }
    .name-cell {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 180px;
    }
    .doc-type-icon {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--soft);
      color: var(--muted);
      flex-shrink: 0;
    }
    .note-name {
      font-weight: 500;
      color: var(--text);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 300px;
    }
    .meta-pill {
      display: inline-flex;
      padding: 2px 8px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 500;
      background: var(--soft);
      color: var(--muted);
    }
    .muted-cell { color: var(--muted); white-space: nowrap; }
    .col-actions { text-align: right; white-space: nowrap; }
    .row-actions {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .btn-row {
      height: 30px;
      padding: 0 10px;
      border: 1px solid var(--border);
      background: var(--panel);
      color: var(--text);
      font-size: 12px;
    }
    .btn-row:hover { background: var(--soft); border-color: var(--border-strong); }
    .btn-row.danger { color: #dc2626; }
    .btn-row.danger:hover {
      background: color-mix(in srgb, #dc2626 12%, var(--panel));
      border-color: color-mix(in srgb, #dc2626 35%, var(--border));
    }
    .empty-state {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      padding: 48px 16px;
      color: var(--muted);
      text-align: center;
    }
    .empty-icon {
      width: 44px;
      height: 44px;
      border-radius: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: var(--soft);
      color: var(--muted);
      margin-bottom: 4px;
    }
    .empty-state strong { color: var(--text); font-size: 15px; }
    .empty-state span { font-size: 13px; }
    @media (max-width: 640px) {
      .trash-page { padding: 24px 16px 40px; }
      .trash-title { font-size: 26px; }
    }
  `],
})
export class TrashViewComponent implements OnInit {
  readonly notesService = inject(NotesService);
  readonly i18n = inject(I18nService);
  private readonly authService = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly layout = inject(WorkspaceLayoutService);

  ngOnInit(): void {
    const auth = this.authService as AuthService & { isAuthenticated?: () => boolean };
    const isAuth = typeof auth.isAuthenticated === 'function' ? auth.isAuthenticated() : Boolean(this.authService.currentUser?.());
    if (isAuth) {
      this.notesService.loadTrash().subscribe({ error: () => {} });
    }
  }

  backToDashboard(): void {
    this.layout.sidebarViewMode.set('dashboard');
    this.notesService.currentNote.set(null);
    this.layout.dashboardTab?.set('all');
  }

  restore(noteId: string): void {
    this.notesService.restoreNote(noteId).subscribe({ error: () => {} });
  }

  deletePermanently(note: NoteSummary): void {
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

  getNoteIcon(docType?: string): IconName {
    return resolveNoteIcon(docType);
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
