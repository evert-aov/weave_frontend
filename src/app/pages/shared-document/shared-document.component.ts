import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute } from '@angular/router';
import {
  CollaborationService,
  NoteComment,
  SharedDocumentPayload,
} from '../../core/services/collaboration.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { PureDocEditorComponent } from '../../editor/pure-doc-editor/pure-doc-editor.component';
import type { Note } from '../../core/models/note.model';

function stripUnsafeHtml(raw: string): string {
  return (raw || '')
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?>[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

@Component({
  selector: 'app-shared-document',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent, PureDocEditorComponent],
  templateUrl: './shared-document.component.html',
  styleUrls: ['./shared-document.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SharedDocumentComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly collab = inject(CollaborationService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly payload = signal<SharedDocumentPayload | null>(null);
  readonly comments = signal<NoteComment[]>([]);

  readonly authorName = signal('');
  readonly newComment = signal('');
  readonly busy = signal(false);
  readonly commentsOpen = signal(true);

  private token = '';

  readonly rootThreads = computed(() =>
    this.comments().filter((c) => !c.parentId),
  );

  readonly sharedNote = computed<Note | null>(() => {
    const raw = this.payload()?.note;
    if (!raw) return null;
    return {
      ...raw,
      userId: '',
      space: 'Shared',
      docType: (raw.docType as Note['docType']) || 'block',
    };
  });

  ngOnInit(): void {
    this.token = this.route.snapshot.paramMap.get('token') || '';
    if (!this.token) {
      this.error.set('Enlace inválido.');
      this.loading.set(false);
      return;
    }
    this.collab.getSharedDocument(this.token).subscribe({
      next: (res) => {
        this.payload.set(res);
        this.comments.set(res.comments || []);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(err?.error?.message || 'El documento compartido no está disponible.');
        this.loading.set(false);
      },
    });
  }

  repliesFor(parentId: string): NoteComment[] {
    return this.comments().filter((c) => c.parentId === parentId);
  }

  safeHtml(raw: unknown): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(
      stripUnsafeHtml(typeof raw === 'string' ? raw : ''),
    );
  }

  sheetNames(): string[] {
    const sheets = this.payload()?.note.docData?.sheets;
    return sheets && typeof sheets === 'object' ? Object.keys(sheets) : [];
  }

  submitGuestComment(): void {
    const author = this.authorName().trim();
    const content = this.newComment().trim();
    if (!author || !content || !this.token || this.busy()) return;
    this.busy.set(true);
    this.collab.addSharedComment(this.token, author, content).subscribe({
      next: (created) => {
        this.busy.set(false);
        this.comments.update((prev) => [...prev, created]);
        this.newComment.set('');
      },
      error: (err) => {
        this.busy.set(false);
        this.error.set(err?.error?.message || 'No se pudo enviar el comentario.');
      },
    });
  }
}
