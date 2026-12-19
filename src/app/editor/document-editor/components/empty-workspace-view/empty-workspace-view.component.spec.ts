import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { EmptyWorkspaceViewComponent } from './empty-workspace-view.component';
import { NotesService } from '../../../../core/services/notes.service';
import { AuthService } from '../../../../core/services/auth.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { WorkspaceLayoutService } from '../../../../core/services/workspace-layout.service';
import { WorkspaceActionsService } from '../../../../core/services/workspace-actions.service';

describe('EmptyWorkspaceViewComponent (dashboard)', () => {
  function setup(options: { authenticated?: boolean; notes?: any[] } = {}) {
    const notesList = signal<any[]>(options.notes ?? []);
    const dashboardTab = signal<'all' | 'local' | 'favorites'>('all');
    const loadNoteById = vi.fn(() => of({} as any));
    const createDocument = vi.fn();
    const createLocalDocumentFlow = vi.fn();
    const createDocumentByType = vi.fn();
    const openLocalOfficeWithoutLogin = vi.fn(async () => true);
    const importDocument = vi.fn(async () => undefined);
    const getAllNotesSummary = vi.fn(() => of([]));

    TestBed.configureTestingModule({
      imports: [EmptyWorkspaceViewComponent],
      providers: [
        {
          provide: NotesService,
          useValue: {
            notesList,
            getAllNotesSummary,
            loadNoteById,
            getCachedNote: vi.fn((id: string) =>
              id.startsWith('local-') ? notesList().find((n) => n._id === id) : undefined,
            ),
            toggleFavorite: vi.fn(() => of(null)),
          },
        },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: signal(Boolean(options.authenticated)),
          },
        },
        {
          provide: WorkspaceLayoutService,
          useValue: { dashboardTab },
        },
        {
          provide: WorkspaceActionsService,
          useValue: {
            createDocument,
            createLocalDocumentFlow,
            createDocumentByType,
            openLocalOfficeWithoutLogin,
            importDocument,
          },
        },
        {
          provide: I18nService,
          useValue: {
            currentLang: signal<'es' | 'en'>('es'),
            t: (k: string) => k,
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(EmptyWorkspaceViewComponent);
    fixture.detectChanges();
    return {
      fixture,
      notesList,
      dashboardTab,
      loadNoteById,
      createDocument,
      createLocalDocumentFlow,
      createDocumentByType,
      openLocalOfficeWithoutLogin,
      importDocument,
      getAllNotesSummary,
    };
  }

  it('renders the unauthenticated welcome dashboard with actions and document type cards', () => {
    const { fixture, getAllNotesSummary } = setup();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.textContent).toContain('dashboard.welcome');
    expect(el.textContent).toContain('dashboard.subtitle');
    expect(el.querySelectorAll('.action-card')).toHaveLength(3);
    expect(el.querySelectorAll('.template-card')).toHaveLength(6);
    expect(el.querySelector('.btn-primary')?.textContent).toContain('dashboard.sign_in_sync');
    expect(getAllNotesSummary).not.toHaveBeenCalled();
  });

  it('creates guest documents in local mode from the quick action and type cards', () => {
    const { fixture, createLocalDocumentFlow, createDocumentByType } = setup();
    const el: HTMLElement = fixture.nativeElement;

    (el.querySelector('.action-primary') as HTMLButtonElement).click();
    expect(createLocalDocumentFlow).toHaveBeenCalledTimes(1);

    (el.querySelectorAll('.template-card')[3] as HTMLButtonElement).click();
    expect(createDocumentByType).toHaveBeenCalledWith('sheet', true);
  });

  it('opens and imports local files through the dashboard actions', async () => {
    const { fixture, openLocalOfficeWithoutLogin, importDocument } = setup();
    const el: HTMLElement = fixture.nativeElement;
    const actionButtons = Array.from(el.querySelectorAll('.action-card')) as HTMLButtonElement[];

    actionButtons[1].click();
    await fixture.whenStable();
    expect(openLocalOfficeWithoutLogin).toHaveBeenCalledTimes(1);

    actionButtons[2].click();
    await fixture.whenStable();
    expect(importDocument).toHaveBeenCalledWith(true);
  });

  it('lists recent documents, opens one on click and filters by favorites', () => {
    const notes = [
      {
        _id: 'n1',
        userId: 'u1',
        title: 'Arquitectura',
        space: 'Research',
        docType: 'doc',
        isFavorite: false,
        updatedAt: '2026-01-02T10:00:00.000Z',
      },
      {
        _id: 'local-sheet-1',
        userId: 'local',
        title: 'Presupuesto',
        space: 'Local',
        docType: 'sheet',
        isFavorite: true,
        updatedAt: '2026-01-03T10:00:00.000Z',
      },
    ];
    const { fixture, loadNoteById, dashboardTab } = setup({ notes });
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelectorAll('.recent-row')).toHaveLength(2);
    expect(el.textContent).toContain('Arquitectura');
    expect(el.textContent).toContain('Presupuesto');

    (el.querySelectorAll('.recent-row')[0] as HTMLElement).click();
    expect(loadNoteById).toHaveBeenCalledWith('local-sheet-1');

    const tabs = Array.from(el.querySelectorAll('.recent-tabs button')) as HTMLButtonElement[];
    tabs[2].click();
    fixture.detectChanges();
    expect(dashboardTab()).toBe('favorites');
    expect(el.querySelectorAll('.recent-row')).toHaveLength(1);
    expect(el.textContent).toContain('Presupuesto');
  });

  it('filters local disk documents when the local tab is active', () => {
    const notes = [
      { _id: 'n1', userId: 'u1', title: 'Remoto', space: 'Research', docType: 'doc' },
      { _id: 'local-doc-1', userId: 'local', title: 'Local', space: 'Local', docType: 'doc' },
    ];
    const { fixture, dashboardTab } = setup({ notes });
    dashboardTab.set('local');
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelectorAll('.recent-row')).toHaveLength(1);
    expect(el.textContent).toContain('Local');
    expect(el.textContent).not.toContain('Remoto');
  });
});
