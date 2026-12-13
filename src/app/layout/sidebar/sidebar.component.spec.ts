import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import { SidebarComponent } from './sidebar.component';
import { NotesService } from '../../core/services/notes.service';
import { AuthService } from '../../core/services/auth.service';
import { SpacesService } from '../../core/services/spaces.service';
import { I18nService } from '../../core/services/i18n.service';
import { WorkspaceLayoutService } from '../../core/services/workspace-layout.service';
import { SplitViewService } from '../../core/services/split-view.service';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { DialogService } from '../../core/services/dialog.service';

describe('SidebarComponent (collapsed mode)', () => {
  function setup(collapsed = true) {
    const isSidebarCollapsed = signal(collapsed);
    const activeSpace = signal('Research');
    const sidebarViewMode = signal<'all' | 'favorites' | 'trash'>('trash');

    TestBed.configureTestingModule({
      imports: [SidebarComponent],
      providers: [
        {
          provide: NotesService,
          useValue: {
            isSidebarCollapsed,
            activeSpace,
            notesList: signal([]),
            trashList: signal([]),
            currentNote: signal(null),
            loadNotes: vi.fn(() => of([])),
            loadTrash: vi.fn(() => of([])),
            toggleFavorite: vi.fn(() => of(null)),
          },
        },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ name: 'Evert', email: 'evert@example.com' }),
            logout: vi.fn(() => of(null)),
          },
        },
        {
          provide: SpacesService,
          useValue: {
            spacesList: signal([
              { _id: 's1', userId: 'u1', name: 'Research', color: 'indigo', path: 'Research' },
            ]),
            loadSpaces: vi.fn(() => of([])),
          },
        },
        {
          provide: WorkspaceLayoutService,
          useValue: {
            navigationWidth: signal(288),
            navigationMinWidth: 240,
            navigationMaxWidth: 440,
            globalSearchEnabled: false,
            commandPaletteOpen: signal(false),
            knowledgeGraphOpen: signal(false),
            bibliographyOpen: signal(false),
            sidebarViewMode,
            setNavigationWidth: vi.fn(),
          },
        },
        {
          provide: SplitViewService,
          useValue: { openInSplit: vi.fn() },
        },
        {
          provide: WorkspaceActionsService,
          useValue: {
            createDocument: vi.fn(),
            createDirectory: vi.fn(),
            renameDirectory: vi.fn(),
            deleteDirectory: vi.fn(),
            deleteDocument: vi.fn(),
          },
        },
        {
          provide: DialogService,
          useValue: { open: vi.fn(), notice: vi.fn() },
        },
        {
          provide: I18nService,
          useValue: { currentLang: signal<'es' | 'en'>('es'), t: (k: string) => k },
        },
      ],
    });

    const fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();
    return { fixture, isSidebarCollapsed, sidebarViewMode };
  }

  it('renders a directory button in collapsed mode and expands to directories on click', () => {
    const { fixture, isSidebarCollapsed, sidebarViewMode } = setup(true);
    const el: HTMLElement = fixture.nativeElement;

    const dirBtn = el.querySelector('.collapsed-dir-btn') as HTMLButtonElement | null;
    expect(dirBtn).toBeTruthy();

    dirBtn!.click();
    fixture.detectChanges();

    expect(isSidebarCollapsed()).toBe(false);
    expect(sidebarViewMode()).toBe('all');
    expect(el.querySelector('.collapsed-dir-btn')).toBeNull();
    expect(el.querySelector('.spaces-list')).toBeTruthy();
  });
});
