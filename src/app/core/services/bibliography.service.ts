import { Injectable, inject, signal } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface BibliographyEntry {
  _id: string;
  citationKey: string;
  entryType: string;
  title: string;
  authors: string[];
  year?: string | null;
  journal?: string | null;
  publisher?: string | null;
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  doi?: string | null;
  isbn?: string | null;
  url?: string | null;
  abstract?: string | null;
  tags: string[];
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CreateBibliographyPayload = Partial<
  Omit<BibliographyEntry, '_id' | 'createdAt' | 'updatedAt'>
> & { title: string };

@Injectable({ providedIn: 'root' })
export class BibliographyService {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/bibliography`;

  readonly entries = signal<BibliographyEntry[]>([]);
  readonly isLoading = signal<boolean>(false);

  loadEntries(q?: string): Observable<BibliographyEntry[]> {
    this.isLoading.set(true);
    let params = new HttpParams();
    if (q?.trim()) params = params.set('q', q.trim());
    return this.http.get<BibliographyEntry[]>(this.apiUrl, { params }).pipe(
      tap({
        next: (list) => {
          this.entries.set(list);
          this.isLoading.set(false);
        },
        error: () => this.isLoading.set(false),
      }),
    );
  }

  createEntry(payload: CreateBibliographyPayload): Observable<BibliographyEntry> {
    return this.http.post<BibliographyEntry>(this.apiUrl, payload).pipe(
      tap((created) => this.entries.update((prev) => [created, ...prev])),
    );
  }

  updateEntry(
    id: string,
    payload: Partial<CreateBibliographyPayload>,
  ): Observable<BibliographyEntry> {
    return this.http.patch<BibliographyEntry>(`${this.apiUrl}/${id}`, payload).pipe(
      tap((updated) =>
        this.entries.update((prev) =>
          prev.map((item) => (item._id === id ? updated : item)),
        ),
      ),
    );
  }

  deleteEntry(id: string): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(`${this.apiUrl}/${id}`).pipe(
      tap(() =>
        this.entries.update((prev) => prev.filter((item) => item._id !== id)),
      ),
    );
  }

  lookupDoi(doi: string): Observable<CreateBibliographyPayload> {
    return this.http.post<CreateBibliographyPayload>(`${this.apiUrl}/lookup/doi`, {
      doi,
    });
  }

  lookupIsbn(isbn: string): Observable<CreateBibliographyPayload> {
    return this.http.post<CreateBibliographyPayload>(`${this.apiUrl}/lookup/isbn`, {
      isbn,
    });
  }

  importEntries(
    content: string,
    format: 'bibtex' | 'ris',
  ): Observable<{ importedCount: number; entries: BibliographyEntry[] }> {
    return this.http
      .post<{ importedCount: number; entries: BibliographyEntry[] }>(
        `${this.apiUrl}/import`,
        { content, format },
      )
      .pipe(
        tap((res) => {
          if (res.entries?.length) {
            this.entries.update((prev) => [...res.entries, ...prev]);
          }
        }),
      );
  }

  exportBibtex(ids?: string[]): Observable<{ bibtex: string; count: number }> {
    let params = new HttpParams();
    if (ids?.length) params = params.set('ids', ids.join(','));
    return this.http.get<{ bibtex: string; count: number }>(
      `${this.apiUrl}/export/bibtex`,
      { params },
    );
  }

  formatCitation(
    entry: Partial<BibliographyEntry>,
    style: 'apa' | 'ieee' | 'chicago' | 'latex',
  ): string {
    if (style === 'latex') {
      return `\\cite{${entry.citationKey || 'ref'}}`;
    }
    const authors = entry.authors?.length
      ? entry.authors.join(', ')
      : 'Anónimo';
    const year = entry.year || 's. f.';
    const title = entry.title || 'Sin título';
    const venue = entry.journal || entry.publisher || '';

    if (style === 'ieee') {
      return `${authors}, "${title},"${venue ? ` ${venue},` : ''} ${year}.${entry.doi ? ` doi: ${entry.doi}.` : ''}`;
    }
    if (style === 'chicago') {
      return `${authors}. "${title}."${venue ? ` ${venue}` : ''} (${year}).${entry.doi ? ` https://doi.org/${entry.doi}` : ''}`;
    }
    return `${authors} (${year}). ${title}.${venue ? ` ${venue}.` : ''}${entry.doi ? ` https://doi.org/${entry.doi}` : ''}`;
  }
}
