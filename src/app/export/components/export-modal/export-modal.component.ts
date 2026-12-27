import { Component, EventEmitter, Input, OnChanges, OnInit, Output, SimpleChanges, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Note } from '../../../core/models/note.model';
import { IconComponent, IconName } from '../../../shared/components/icon/icon.component';
import { ExportService } from '../../services/export.service';
import { ExportFormat, ExportOptions } from '../../models/export.model';
import { I18nService } from '../../../core/services/i18n.service';
import { DialogService } from '../../../core/services/dialog.service';

@Component({
  selector: 'app-export-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './export-modal.component.html',
  styleUrl: './export-modal.component.css',
})
export class ExportModalComponent implements OnInit, OnChanges {
  @Input({ required: true }) note!: Note;
  @Output() close = new EventEmitter<void>();

  private readonly exportService = inject(ExportService);
  private readonly dialogs = inject(DialogService);
  readonly i18n = inject(I18nService);

  get strategies() {
    return this.exportService.getAvailableStrategies(this.note?.docType, this.note?._id);
  }

  readonly selectedFormat = signal<ExportFormat>('pdf');
  readonly pdfMethod = signal<'download' | 'print'>('download');
  readonly isExporting = signal<boolean>(false);

  pageSize: 'A4' | 'letter' = 'A4';
  orientation: 'portrait' | 'landscape' = 'portrait';
  includeMetadata = true;
  includeTags = true;

  get showPdfLayoutOptions(): boolean {
    if (this.selectedFormat() !== 'pdf') return false;
    const t = this.note?.docType;
    return !t || t === 'block' || t === 'sheet' || t === 'canvas';
  }

  get showBlockToggles(): boolean {
    const t = this.note?.docType;
    return !t || t === 'block';
  }

  ngOnInit(): void {
    this.selectDefaultStrategy();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['note']) {
      this.selectDefaultStrategy();
    }
  }

  async doExport(): Promise<void> {
    this.isExporting.set(true);
    try {
      const options: ExportOptions = {
        pageSize: this.pageSize,
        orientation: this.orientation,
        includeMetadata: this.includeMetadata,
        includeTags: this.includeTags,
        method: this.pdfMethod(),
      };
      await this.exportService.exportNote(this.note, this.selectedFormat(), options);
      this.close.emit();
    } catch (err) {
      console.error('[ExportModalComponent] Error during export:', err);
      this.dialogs.notice(
        this.i18n.currentLang() === 'es' ? 'Error al exportar' : 'Export error',
        err instanceof Error
          ? err.message
          : (this.i18n.currentLang() === 'es'
              ? 'Ocurrió un error al exportar el documento. Inténtalo de nuevo.'
              : 'An error occurred while exporting the document. Please try again.'),
      );
    } finally {
      this.isExporting.set(false);
    }
  }

  getFormatIcon(icon: string, format: ExportFormat): IconName {
    switch (format) {
      case 'pdf':
        return 'pdf';
      case 'docx':
        return 'file-text';
      case 'xlsx':
      case 'csv':
        return 'sheet';
      case 'png':
        return 'image';
      case 'html':
      case 'tex':
      case 'json':
        return 'code';
      case 'markdown':
      case 'txt':
        return 'file-text';
      default:
        return (icon as IconName) || 'file';
    }
  }

  private selectDefaultStrategy(): void {
    const first = this.strategies[0]?.format;
    if (first) {
      this.selectedFormat.set(first);
    }
  }
}
