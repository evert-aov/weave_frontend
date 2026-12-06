import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  OnInit,
  Output,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  BibliographyEntry,
  BibliographyService,
  CreateBibliographyPayload,
} from '../../../core/services/bibliography.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-bibliography-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './bibliography-modal.component.html',
  styleUrls: ['./bibliography-modal.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BibliographyModalComponent implements OnInit {
  readonly bib = inject(BibliographyService);

  @Output() close = new EventEmitter<void>();

  readonly searchQuery = signal('');
  readonly doiInput = signal('');
  readonly isbnInput = signal('');
  readonly statusMessage = signal('');
  readonly errorMessage = signal('');
  readonly busy = signal(false);

  readonly showImport = signal(false);
  readonly importFormat = signal<'bibtex' | 'ris'>('bibtex');
  readonly importText = signal('');

  readonly showManualForm = signal(false);
  readonly manualTitle = signal('');
  readonly manualAuthors = signal('');
  readonly manualYear = signal('');
  readonly manualJournal = signal('');
  readonly manualDoi = signal('');
  readonly manualKey = signal('');

  ngOnInit(): void {
    this.reload();
  }

  reload(): void {
    this.bib.loadEntries(this.searchQuery()).subscribe();
  }

  onSearchChange(q: string): void {
    this.searchQuery.set(q);
    this.bib.loadEntries(q).subscribe();
  }

  resolveDoi(): void {
    const doi = this.doiInput().trim();
    if (!doi || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    this.statusMessage.set('');
    this.bib.lookupDoi(doi).subscribe({
      next: (payload) => {
        this.saveLookedUpEntry(payload, `DOI ${doi} importado.`);
        this.doiInput.set('');
      },
      error: (err) => {
        this.busy.set(false);
        this.errorMessage.set(err?.error?.message || 'No se pudo resolver el DOI.');
      },
    });
  }

  resolveIsbn(): void {
    const isbn = this.isbnInput().trim();
    if (!isbn || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    this.statusMessage.set('');
    this.bib.lookupIsbn(isbn).subscribe({
      next: (payload) => {
        this.saveLookedUpEntry(payload, `ISBN ${isbn} importado.`);
        this.isbnInput.set('');
      },
      error: (err) => {
        this.busy.set(false);
        this.errorMessage.set(err?.error?.message || 'No se pudo resolver el ISBN.');
      },
    });
  }

  private saveLookedUpEntry(payload: CreateBibliographyPayload, successMsg: string): void {
    this.bib.createEntry(payload).subscribe({
      next: () => {
        this.busy.set(false);
        this.statusMessage.set(successMsg);
      },
      error: (err) => {
        this.busy.set(false);
        this.errorMessage.set(err?.error?.message || 'No se pudo guardar la referencia.');
      },
    });
  }

  saveManual(): void {
    const title = this.manualTitle().trim();
    if (!title || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    const authors = this.manualAuthors()
      .split(';')
      .map((a) => a.trim())
      .filter(Boolean);
    this.bib
      .createEntry({
        title,
        authors,
        year: this.manualYear().trim() || undefined,
        journal: this.manualJournal().trim() || undefined,
        doi: this.manualDoi().trim() || undefined,
        citationKey: this.manualKey().trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.showManualForm.set(false);
          this.manualTitle.set('');
          this.manualAuthors.set('');
          this.manualYear.set('');
          this.manualJournal.set('');
          this.manualDoi.set('');
          this.manualKey.set('');
          this.statusMessage.set('Referencia agregada.');
        },
        error: () => {
          this.busy.set(false);
          this.errorMessage.set('Error al crear la referencia.');
        },
      });
  }

  runImport(): void {
    const content = this.importText().trim();
    if (!content || this.busy()) return;
    this.busy.set(true);
    this.errorMessage.set('');
    this.bib.importEntries(content, this.importFormat()).subscribe({
      next: (res) => {
        this.busy.set(false);
        this.showImport.set(false);
        this.importText.set('');
        this.statusMessage.set(`Importadas ${res.importedCount} referencia(s).`);
      },
      error: (err) => {
        this.busy.set(false);
        this.errorMessage.set(err?.error?.message || 'Error al importar referencias.');
      },
    });
  }

  downloadBibtex(): void {
    this.bib.exportBibtex().subscribe(({ bibtex }) => {
      const blob = new Blob([bibtex], { type: 'application/x-bibtex;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'weave-library.bib';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  copyFormat(entry: BibliographyEntry, style: 'apa' | 'ieee' | 'latex'): void {
    const text = this.bib.formatCitation(entry, style);
    navigator.clipboard?.writeText(text).then(() => {
      this.statusMessage.set(`Copiado formato ${style.toUpperCase()}: ${entry.citationKey}`);
    });
  }

  removeEntry(id: string): void {
    this.bib.deleteEntry(id).subscribe();
  }
}
