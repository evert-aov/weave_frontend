import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SplitDocumentPaneComponent } from './split-document-pane.component';
import { of } from 'rxjs';
import { SplitViewService } from '../../core/services/split-view.service';
import { NotesService } from '../../core/services/notes.service';
import { SpacesService } from '../../core/services/spaces.service';
import { I18nService } from '../../core/services/i18n.service';
import { ThemeService } from '../../core/services/theme.service';
import { AiDocumentService } from '../../core/services/ai-document.service';
import { AiService } from '../../core/services/ai.service';
import { DocumentReferenceService } from '../../core/services/document-reference.service';
import { DialogService } from '../../core/services/dialog.service';
import { WorkspaceActionsService } from '../../core/services/workspace-actions.service';
import { Note } from '../../core/models/note.model';

describe('SplitDocumentPaneComponent (Real Full Editors)', () => {
  function setup(initialNote: Note) {
    const secondarySig = signal<Note | null>(initialNote);
    const currentNoteSig = signal<Note | null>({
      _id: 'primary-1',
      userId: 'u1',
      title: 'Primary',
      space: 'Research',
      docType: 'doc',
      tags: [],
      blocks: [],
    });
    const openInSplit = vi.fn();

    TestBed.configureTestingModule({
      imports: [SplitDocumentPaneComponent],
      providers: [
        {
          provide: SplitViewService,
          useValue: {
            isLoading: signal(false),
            loadError: signal(''),
            secondaryNoteId: signal(initialNote._id),
            secondaryNote: secondarySig,
            liveSecondaryNote: secondarySig,
            openInSplit,
            swapPanes: vi.fn(),
            closeSplit: vi.fn(),
          },
        },
        {
          provide: NotesService,
          useValue: {
            currentNote: currentNoteSig,
            notesList: signal([]),
            getAllNotesSummary: () =>
              of([
                { _id: 'n-res-1', userId: 'u1', title: 'Apuntes IA', space: 'Research', docType: 'doc', tags: [] },
                { _id: 'n-work-1', userId: 'u1', title: 'Presupuesto', space: 'Finanzas', docType: 'sheet', tags: [] },
              ]),
            openTabs: signal([]),
            isReadingMode: signal(false),
            isLoadingNote: signal(false),
            isLoadingList: signal(false),
            noteLoadFailed: signal(false),
            documentWidthMode: signal<'notebook' | 'full'>('notebook'),
            documentZoom: signal(1),
            getLiveNote: () => secondarySig(),
            getBacklinks: () => ({ subscribe: () => ({ unsubscribe() {} }) }),
            updateDocData: vi.fn(),
          },
        },
        {
          provide: SpacesService,
          useValue: {
            spacesList: signal([
              { _id: 's1', userId: 'u1', name: 'Research', color: 'indigo', icon: 'folder', path: 'Research' },
              { _id: 's2', userId: 'u1', name: 'Finanzas', color: 'emerald', icon: 'folder', path: 'Finanzas' },
            ]),
            loadSpaces: () => of([]),
          },
        },
        { provide: I18nService, useValue: { currentLang: signal<'es' | 'en'>('es'), t: (k: string) => k } },
        { provide: ThemeService, useValue: { isDark: signal(false), setDark: vi.fn() } },
        { provide: AiDocumentService, useValue: { register: vi.fn(() => () => {}) } },
        { provide: AiService, useValue: { busy: signal(false) } },
        { provide: DocumentReferenceService, useValue: { pickDocument: vi.fn() } },
        { provide: DialogService, useValue: { confirm: vi.fn(), prompt: vi.fn(), alert: vi.fn(), notice: vi.fn() } },
        { provide: WorkspaceActionsService, useValue: { createDocument: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(SplitDocumentPaneComponent);
    fixture.detectChanges();
    return { fixture, secondarySig, openInSplit };
  }

  it('mounts real PureDocEditorComponent for secondary Word documents instead of static HTML pages', async () => {
    const { fixture } = setup({
      _id: 'word-sec',
      userId: 'u1',
      title: 'Word Secondary',
      space: 'Research',
      docType: 'doc',
      tags: [],
      blocks: [],
      docData: { v: 3, pages: [{ id: 'p1', html: '<p>Hola</p>' }] },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('app-pure-doc-editor')).toBeTruthy();
    expect(el.querySelector('.split-word-page')).toBeNull();
  });

  it('mounts real PureSheetEditorComponent for secondary Excel documents instead of HTML tables', async () => {
    const { fixture } = setup({
      _id: 'sheet-sec',
      userId: 'u1',
      title: 'Excel Secondary',
      space: 'Work',
      docType: 'sheet',
      tags: [],
      blocks: [],
      docData: { sheets: [{ id: 's1', name: 'Sheet1', type: 'grid', data: { A1: { raw: '123' } } }] },
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('app-pure-sheet-editor')).toBeTruthy();
    expect(el.querySelector('table.split-sheet-table')).toBeNull();
  });

  it('mounts real PureCanvasEditorComponent and DocumentEditorComponent for canvas and block documents', async () => {
    const { fixture, secondarySig } = setup({
      _id: 'canvas-sec',
      userId: 'u1',
      title: 'Canvas Secondary',
      space: 'Work',
      docType: 'canvas',
      tags: [],
      blocks: [],
      docData: { elements: [] },
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-pure-canvas-editor')).toBeTruthy();

    secondarySig.set({
      _id: 'block-sec',
      userId: 'u1',
      title: 'Block Secondary',
      space: 'Work',
      docType: 'block',
      tags: [],
      blocks: [],
    });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('app-document-editor')).toBeTruthy();
  });

  it('lists directories across all spaces first and reveals files of a directory on hover before opening', () => {
    const { fixture, openInSplit } = setup({
      _id: 'word-sec',
      userId: 'u1',
      title: 'Word Secondary',
      space: 'Research',
      docType: 'doc',
      tags: [],
      blocks: [],
      docData: { v: 3, pages: [{ id: 'p1', html: '<p>Hola</p>' }] },
    });

    const trigger = fixture.nativeElement.querySelector('.split-doc-trigger') as HTMLButtonElement;
    trigger.click();
    fixture.detectChanges();

    const dirButtons = Array.from(fixture.nativeElement.querySelectorAll('.split-dir-row')) as HTMLButtonElement[];
    expect(dirButtons.map((b) => b.textContent)).toHaveLength(2);
    expect(fixture.nativeElement.querySelectorAll('.split-file-row')).toHaveLength(0);

    // Hover onto "Finanzas"
    dirButtons[1].dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();

    const fileRows = Array.from(fixture.nativeElement.querySelectorAll('.split-file-row')) as HTMLButtonElement[];
    expect(fileRows).toHaveLength(1);
    expect(fileRows[0].textContent).toContain('Presupuesto');

    fileRows[0].click();
    fixture.detectChanges();
    expect(openInSplit).toHaveBeenCalledWith('n-work-1');
  });
});
