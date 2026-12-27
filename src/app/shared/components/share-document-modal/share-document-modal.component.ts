import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CollaborationService, NoteShare, SharePermission } from '../../../core/services/collaboration.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-share-document-modal',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './share-document-modal.component.html',
  styleUrls: ['./share-document-modal.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShareDocumentModalComponent implements OnChanges {
  private readonly collab = inject(CollaborationService);

  @Input({ required: true }) noteId!: string;
  @Input() noteTitle = '';
  @Output() close = new EventEmitter<void>();

  readonly shares = signal<NoteShare[]>([]);
  readonly permission = signal<SharePermission>('read');
  readonly expiresInDays = signal<number | null>(null);
  readonly busy = signal(false);
  readonly statusMessage = signal('');

  ngOnChanges(): void {
    if (this.noteId) this.loadShares();
  }

  loadShares(): void {
    this.collab.listShares(this.noteId).subscribe((items) => {
      this.shares.set(items);
    });
  }

  createLink(): void {
    if (!this.noteId || this.busy()) return;
    this.busy.set(true);
    this.collab
      .createShare(
        this.noteId,
        this.permission(),
        this.expiresInDays() || undefined,
      )
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          this.shares.update((prev) => [created, ...prev]);
          this.statusMessage.set('Enlace de acceso creado.');
        },
        error: () => {
          this.busy.set(false);
          this.statusMessage.set('No se pudo crear el enlace.');
        },
      });
  }

  shareUrl(token: string): string {
    return `${window.location.origin}/shared/${token}`;
  }

  copyLink(token: string): void {
    navigator.clipboard?.writeText(this.shareUrl(token)).then(() => {
      this.statusMessage.set('Enlace copiado al portapapeles.');
    });
  }

  revoke(shareId: string): void {
    this.collab.revokeShare(this.noteId, shareId).subscribe(() => {
      this.shares.update((prev) => prev.filter((item) => item._id !== shareId));
      this.statusMessage.set('Enlace revocado.');
    });
  }
}
