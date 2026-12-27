import DOMPurify from 'dompurify';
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
import { CollabPresenceService } from '../../core/services/collab-presence.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { PureDocEditorComponent } from '../../editor/pure-doc-editor/pure-doc-editor.component';
import { PureSheetEditorComponent } from '../../editor/pure-sheet-editor/pure-sheet-editor.component';
import { PureCanvasEditorComponent } from '../../editor/pure-canvas-editor/pure-canvas-editor.component';
import type { Note } from '../../core/models/note.model';

function sanitizeDocumentHtml(raw: string): string {
  return DOMPurify.sanitize(raw || '', {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'svg', 'math', 'style'],
    FORBID_ATTR: ['style', 'srcdoc'],
  });
}

const GUEST_NAME_KEY = 'weave_guest_name';

function readGuestName(): string {
  try {
    return sessionStorage.getItem(GUEST_NAME_KEY)?.trim() || 'Invitado';
  } catch {
    return 'Invitado';
  }
}

@Component({
  selector: 'app-shared-document',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    IconComponent,
    PureDocEditorComponent,
    PureSheetEditorComponent,
    PureCanvasEditorComponent,
  ],
  templateUrl: './shared-document.component.html',
  styleUrls: ['./shared-document.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SharedDocumentComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly collab = inject(CollaborationService);
  readonly collabPresence = inject(CollabPresenceService);
  private readonly sanitizer = inject(DomSanitizer);

  readonly loading = signal(true);
  readonly error = signal('');
  readonly payload = signal<SharedDocumentPayload | null>(null);
  readonly comments = signal<NoteComment[]>([]);

  readonly guestName = signal(readGuestName());
  readonly authorName = signal(readGuestName());
  readonly newComment = signal('');
  readonly busy = signal(false);
  readonly commentsOpen = signal(true);

  token = '';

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

  readonly isCollabEditorType = computed(() => {
    const t = this.payload()?.note?.docType;
    return t === 'doc' || t === 'sheet' || t === 'canvas';
  });

  readonly canEditRealtime = computed(() => this.payload()?.permission === 'edit');
  readonly canComment = computed(() => {
    const p = this.payload()?.permission;
    return p === 'comment' || p === 'edit';
  });

  readonly activePeers = computed(() => {
    const noteId = this.payload()?.note?._id;
    if (!noteId || this.collabPresence.activeNoteId() !== noteId) return [];
    return this.collabPresence.peers();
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

  onGuestNameChange(value: string): void {
    const clean = value.slice(0, 60);
    this.guestName.set(clean);
    this.authorName.set(clean);
    try {
      sessionStorage.setItem(GUEST_NAME_KEY, clean.trim() || 'Invitado');
    } catch {
      // Ignora restricciones de almacenamiento.
    }
  }

  peerInitials(name: string): string {
    const parts = (name || '?').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return (parts[0] || '?').slice(0, 2).toUpperCase();
  }

  permissionLabel(permission: SharedDocumentPayload['permission']): string {
    if (permission === 'edit') return 'Edición en tiempo real';
    if (permission === 'comment') return 'Lectura y comentarios';
    return 'Solo lectura';
  }

  repliesFor(parentId: string): NoteComment[] {
    return this.comments().filter((c) => c.parentId === parentId);
  }

  safeHtml(raw: unknown): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(
      sanitizeDocumentHtml(typeof raw === 'string' ? raw : ''),
    );
  }

  sheetNames(): string[] {
    const sheets = this.payload()?.note.docData?.sheets;
    return sheets && typeof sheets === 'object' ? Object.keys(sheets) : [];
  }

  submitGuestComment(): void {
    const author = (this.authorName() || this.guestName()).trim();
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
