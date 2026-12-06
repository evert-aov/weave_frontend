import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  VersionHistoryModalComponent,
  computeLineDiff,
} from './version-history-modal.component';
import { Note } from '../../../core/models/note.model';
import { environment } from '../../../../environments/environment';

describe('VersionHistoryModalComponent', () => {
  let http: HttpTestingController;
  const api = `${environment.apiUrl}/notes`;

  const note: Note = {
    _id: 'n1',
    userId: 'u1',
    title: 'Informe',
    space: 'Research',
    docType: 'block',
    tags: [],
    blocks: [{ id: 'b1', type: 'text', order: 0, content: { html: '<p>Línea nueva</p>' } }],
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [VersionHistoryModalComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('computes line diffs between prior and current text', () => {
    const diff = computeLineDiff('Línea A\nLínea vieja', 'Línea A\nLínea nueva');
    expect(diff.some((d) => d.kind === 'same' && d.text === 'Línea A')).toBe(true);
    expect(diff.some((d) => d.kind === 'removed' && d.text === 'Línea vieja')).toBe(true);
    expect(diff.some((d) => d.kind === 'added' && d.text === 'Línea nueva')).toBe(true);
  });

  it('loads versions, inspects detail and restores a selected version', () => {
    const fixture = TestBed.createComponent(VersionHistoryModalComponent);
    const component = fixture.componentInstance;
    component.note = note;
    const restoredSpy = vi.spyOn(component.restored, 'emit');

    fixture.detectChanges();
    http.expectOne(`${api}/n1/versions`).flush([
      {
        _id: 'v1',
        noteId: 'n1',
        userId: 'u1',
        label: 'Borrador 1',
        source: 'manual',
        title: 'Informe',
        docType: 'block',
        sizeBytes: 512,
        excerpt: 'Línea vieja',
        createdAt: new Date().toISOString(),
      },
    ]);
    http.expectOne(`${api}/n1/versions/v1`).flush({
      _id: 'v1',
      noteId: 'n1',
      userId: 'u1',
      label: 'Borrador 1',
      source: 'manual',
      title: 'Informe',
      docType: 'block',
      sizeBytes: 512,
      excerpt: 'Línea vieja',
      plainText: 'Línea vieja',
      blocksCount: 1,
      createdAt: new Date().toISOString(),
    });

    fixture.detectChanges();
    expect(component.versions()).toHaveLength(1);
    expect(component.diffLines().length).toBeGreaterThan(0);

    component.restoreSelected();
    const restoreReq = http.expectOne({ method: 'POST', url: `${api}/n1/versions/v1/restore` });
    restoreReq.flush(note);
    expect(restoredSpy).toHaveBeenCalled();
  });
});
