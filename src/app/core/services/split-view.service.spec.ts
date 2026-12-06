import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SplitViewService } from './split-view.service';
import { NotesService } from './notes.service';
import { environment } from '../../../environments/environment';
import { Note } from '../models/note.model';

describe('SplitViewService', () => {
  let splitView: SplitViewService;
  let notesService: NotesService;
  let http: HttpTestingController;
  const api = `${environment.apiUrl}/notes`;

  const noteA: Note = {
    _id: 'n1',
    userId: 'u1',
    title: 'Primary',
    space: 'Research',
    docType: 'block',
    tags: [],
    blocks: [],
  };
  const noteB: Note = {
    _id: 'n2',
    userId: 'u1',
    title: 'Secondary',
    space: 'Research',
    docType: 'latex',
    tags: [],
    blocks: [],
    docData: { version: 1, source: '\\alpha' },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    splitView = TestBed.inject(SplitViewService);
    notesService = TestBed.inject(NotesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('opens a secondary note without changing currentNote and swaps panes cleanly', async () => {
    notesService.loadNoteById('n1').subscribe();
    http.expectOne(`${api}/n1`).flush(noteA);

    const openPromise = splitView.openInSplit('n2');
    http.expectOne(`${api}/n2`).flush(noteB);
    await openPromise;

    expect(splitView.isOpen()).toBe(true);
    expect(splitView.secondaryNote()?._id).toBe('n2');
    expect(notesService.currentNote()?._id).toBe('n1');

    const swapPromise = splitView.swapPanes();
    http.expectOne(`${api}/n2`).flush(noteB);
    await swapPromise;
    expect(notesService.currentNote()?._id).toBe('n2');
    expect(splitView.secondaryNote()?._id).toBe('n1');

    splitView.setSplitPercent(90);
    expect(splitView.splitPercent()).toBe(75);
    splitView.closeSplit();
    expect(splitView.isOpen()).toBe(false);
    expect(splitView.secondaryNote()).toBeNull();
  });
});
