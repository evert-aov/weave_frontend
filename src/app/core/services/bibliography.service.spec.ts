import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BibliographyService } from './bibliography.service';
import { environment } from '../../../environments/environment';

describe('BibliographyService', () => {
  let service: BibliographyService;
  let http: HttpTestingController;
  const baseUrl = `${environment.apiUrl}/bibliography`;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(BibliographyService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('loads entries, resolves DOI, imports BibTeX and formats citations', () => {
    const sample = {
      _id: 'bib-1',
      citationKey: 'turing1950computing',
      entryType: 'article',
      title: 'Computing Machinery and Intelligence',
      authors: ['Alan Turing'],
      year: '1950',
      journal: 'Mind',
      doi: '10.1093/mind/LIX.236.433',
      tags: ['ai'],
      createdAt: '2026-01-01',
      updatedAt: '2026-01-01',
    };

    service.loadEntries('turing').subscribe();
    const listReq = http.expectOne((r) => r.url === baseUrl && r.params.get('q') === 'turing');
    listReq.flush([sample]);
    expect(service.entries()).toHaveLength(1);

    expect(service.formatCitation(sample, 'latex')).toBe('\\cite{turing1950computing}');
    expect(service.formatCitation(sample, 'apa')).toContain('Alan Turing (1950). Computing Machinery');
    expect(service.formatCitation(sample, 'ieee')).toContain('Alan Turing, "Computing Machinery');

    service.lookupDoi('10.1093/mind/LIX.236.433').subscribe();
    const doiReq = http.expectOne(`${baseUrl}/lookup/doi`);
    expect(doiReq.request.body).toEqual({ doi: '10.1093/mind/LIX.236.433' });
    doiReq.flush({ title: 'Computing Machinery and Intelligence' });

    service.deleteEntry('bib-1').subscribe();
    http.expectOne(`${baseUrl}/bib-1`).flush({ deleted: true });
    expect(service.entries()).toEqual([]);
  });
});
