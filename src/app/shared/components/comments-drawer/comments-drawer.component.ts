import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CollaborationService, NoteComment } from '../../../core/services/collaboration.service';
import { IconComponent } from '../icon/icon.component';

@Component({
  selector: 'app-comments-drawer',
  standalone: true,
  imports: [CommonModule, FormsModule, IconComponent],
  templateUrl: './comments-drawer.component.html',
  styleUrls: ['./comments-drawer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommentsDrawerComponent implements OnChanges {
  private readonly collab = inject(CollaborationService);

  @Input({ required: true }) noteId!: string;
  @Output() close = new EventEmitter<void>();

  readonly comments = signal<NoteComment[]>([]);
  readonly newComment = signal('');
  readonly anchorQuote = signal('');
  readonly replyDrafts = signal<Record<string, string>>({});
  readonly replyingTo = signal<string | null>(null);
  readonly busy = signal(false);

  readonly rootThreads = computed(() =>
    this.comments().filter((c) => !c.parentId),
  );

  repliesFor(parentId: string): NoteComment[] {
    return this.comments().filter((c) => c.parentId === parentId);
  }

  ngOnChanges(): void {
    if (this.noteId) this.reload();
  }

  reload(): void {
    this.collab.listComments(this.noteId).subscribe((items) => {
      this.comments.set(items);
    });
  }

  submitComment(): void {
    const content = this.newComment().trim();
    if (!content || !this.noteId || this.busy()) return;
    this.busy.set(true);
    this.collab
      .createComment(this.noteId, content, {
        anchorQuote: this.anchorQuote().trim() || undefined,
      })
      .subscribe({
        next: (created) => {
          this.busy.set(false);
          this.comments.update((prev) => [...prev, created]);
          this.newComment.set('');
          this.anchorQuote.set('');
        },
        error: () => this.busy.set(false),
      });
  }

  submitReply(parentId: string): void {
    const content = (this.replyDrafts()[parentId] || '').trim();
    if (!content || !this.noteId || this.busy()) return;
    this.busy.set(true);
    this.collab.createComment(this.noteId, content, { parentId }).subscribe({
      next: (created) => {
        this.busy.set(false);
        this.comments.update((prev) => [...prev, created]);
        this.setReplyDraft(parentId, '');
        this.replyingTo.set(null);
      },
      error: () => this.busy.set(false),
    });
  }

  setReplyDraft(parentId: string, value: string): void {
    this.replyDrafts.update((prev) => ({ ...prev, [parentId]: value }));
  }

  toggleResolved(comment: NoteComment): void {
    this.collab
      .updateComment(this.noteId, comment._id, { resolved: !comment.resolved })
      .subscribe((updated) => {
        this.comments.update((prev) =>
          prev.map((c) => (c._id === updated._id ? updated : c)),
        );
      });
  }

  removeComment(commentId: string): void {
    this.collab.deleteComment(this.noteId, commentId).subscribe(() => {
      this.comments.update((prev) =>
        prev.filter((c) => c._id !== commentId && c.parentId !== commentId),
      );
    });
  }
}
