import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { EmptyWorkspaceViewComponent } from './empty-workspace-view.component';
import { NotesService } from '../../../../core/services/notes.service';
import { SpacesService } from '../../../../core/services/spaces.service';
import { I18nService } from '../../../../core/services/i18n.service';
import { WorkspaceLayoutService } from '../../../../core/services/workspace-layout.service';
import { WorkspaceActionsService } from '../../../../core/services/workspace-actions.service';

describe('EmptyWorkspaceViewComponent', () => {
  function setup() {
    const isSidebarCollapsed = signal(true);
    const activeSpace = signal('Research');
    const sidebarViewMode = signal<'all' | 'favorites' | 'trash'>('all');
    const loadNoteById = vi.fn(() => of({} as any));
    const loadNotes = vi.fn(() => of([]));
    const createDocument = vi.fn();
    const createDirectory = vi.fn();

    TestBed.configureTestingModule({
      imports: [EmptyWorkspaceViewComponent],
      providers: [
        {
          provide: NotesService,
          useValue: {
            isSidebarCollapsed,
            activeSpace,
            notesList: signal([]),
            getAllNotesSummary: () =>
              of([
                { _id: 'n1', userId: 'u1', title: 'Arquitectura', space: 'Research', docType: 'doc', tags: [] },
                { _id: 'n2', userId: 'u1', title: 'Presupuesto', space: 'Finanzas', docType: 'sheet', tags: [] },
              ]),
            loadNoteById,
            loadNotes,
          },
        },
        {
          provide: SpacesService,
          useValue: {
            spacesList: signal([
              { _id: 's1', userId: 'u1', name: 'Research', color: 'indigo', path: 'Research' },
              { _id: 's2', userId: 'u1', name: 'Finanzas', color: 'teal', path: 'Finanzas' },
              { _id: 's3', userId: 'u1', name: 'Vacío', color: 'amber', path: 'Vacío' },
            ]),
          },
        },
        {
          provide: WorkspaceLayoutService,
          useValue: { sidebarViewMode },
        },
        {
          provide: WorkspaceActionsService,
          useValue: { createDocument, createDirectory },
        },
        {
          provide: I18nService,
          useValue: { currentLang: signal<'es' | 'en'>('es'), t: (k: string) => k },
        },
      ],
    });

    const fixture = TestBed.createComponent(EmptyWorkspaceViewComponent);
    fixture.detectChanges();
    return {
      fixture,
      isSidebarCollapsed,
      activeSpace,
      loadNoteById,
      loadNotes,
      createDocument,
    };
  }

  it('renders directories and their documents when all documents are closed', () => {
    const { fixture } = setup();
    const el: HTMLElement = fixture.nativeElement;

    const cards = el.querySelectorAll('.dir-card');
    expect(cards).toHaveLength(3);
    expect(el.textContent).toContain('Research');
    expect(el.textContent).toContain('Arquitectura');
    expect(el.textContent).toContain('Finanzas');
    expect(el.textContent).toContain('Presupuesto');
    expect(el.textContent).toContain('Vacío');
  });

  it('opens a document when clicking a file inside a directory card', () => {
    const { fixture, loadNoteById } = setup();
    const fileButtons = Array.from(
      fixture.nativeElement.querySelectorAll('.dir-file-row'),
    ) as HTMLButtonElement[];

    expect(fileButtons).toHaveLength(2);
    fileButtons[1].click();
    expect(loadNoteById).toHaveBeenCalledWith('n2');
  });

  it('selects directory and expands sidebar when clicking a directory header', () => {
    const { fixture, isSidebarCollapsed, activeSpace, loadNotes } = setup();
    const dirButtons = Array.from(
      fixture.nativeElement.querySelectorAll('.dir-open-btn'),
    ) as HTMLButtonElement[];

    dirButtons[1].click();
    expect(isSidebarCollapsed()).toBe(false);
    expect(activeSpace()).toBe('Finanzas');
    expect(loadNotes).toHaveBeenCalledWith('Finanzas');
  });

  it('opens document creation scoped to the directory when clicking + on a card', () => {
    const { fixture, createDocument } = setup();
    const addButtons = Array.from(
      fixture.nativeElement.querySelectorAll('.dir-add-btn'),
    ) as HTMLButtonElement[];

    addButtons[1].click();
    expect(createDocument).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 's2', name: 'Finanzas' }),
    );
  });
});
