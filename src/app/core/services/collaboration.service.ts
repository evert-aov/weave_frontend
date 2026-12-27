import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import type { Block } from '../models/block.model';

export type SharePermission = 'read' | 'comment' | 'edit';

export interface NoteShare {
  _id: string;
  noteId: string;
  token: string;
  permission: SharePermission;
  isActive: boolean;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoteComment {
  _id: string;
  noteId: string;
  parentId?: string | null;
  anchorId?: string | null;
  anchorQuote?: string | null;
  authorUserId?: string | null;
  authorName: string;
  isGuest?: boolean;
  content: string;
  resolved: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SharedDocumentPayload {
  permission: SharePermission;
  expiresAt?: string | null;
  note: {
    _id: string;
    title: string;
    lead: string;
    docType?: string;
    tags: string[];
    blocks: Block[];
    docData?: any;
    updatedAt: string;
  };
  comments: NoteComment[];
}

@Injectable({ providedIn: 'root' })
export class CollaborationService {
  private readonly http = inject(HttpClient);
  private readonly notesUrl = `${environment.apiUrl}/notes`;
  private readonly sharedUrl = `${environment.apiUrl}/shared`;

  listShares(noteId: string): Observable<NoteShare[]> {
    return this.http.get<NoteShare[]>(`${this.notesUrl}/${noteId}/shares`);
  }

  createShare(
    noteId: string,
    permission: SharePermission,
    expiresInDays?: number,
  ): Observable<NoteShare> {
    return this.http.post<NoteShare>(`${this.notesUrl}/${noteId}/shares`, {
      permission,
      ...(expiresInDays ? { expiresInDays } : {}),
    });
  }

  revokeShare(noteId: string, shareId: string): Observable<{ revoked: boolean }> {
    return this.http.delete<{ revoked: boolean }>(
      `${this.notesUrl}/${noteId}/shares/${shareId}`,
    );
  }

  listComments(noteId: string): Observable<NoteComment[]> {
    return this.http.get<NoteComment[]>(`${this.notesUrl}/${noteId}/comments`);
  }

  createComment(
    noteId: string,
    content: string,
    opts?: { parentId?: string; anchorId?: string; anchorQuote?: string },
  ): Observable<NoteComment> {
    return this.http.post<NoteComment>(`${this.notesUrl}/${noteId}/comments`, {
      content,
      ...(opts?.parentId ? { parentId: opts.parentId } : {}),
      ...(opts?.anchorId ? { anchorId: opts.anchorId } : {}),
      ...(opts?.anchorQuote ? { anchorQuote: opts.anchorQuote } : {}),
    });
  }

  updateComment(
    noteId: string,
    commentId: string,
    patch: { resolved?: boolean; content?: string },
  ): Observable<NoteComment> {
    return this.http.patch<NoteComment>(
      `${this.notesUrl}/${noteId}/comments/${commentId}`,
      patch,
    );
  }

  deleteComment(
    noteId: string,
    commentId: string,
  ): Observable<{ deleted: boolean }> {
    return this.http.delete<{ deleted: boolean }>(
      `${this.notesUrl}/${noteId}/comments/${commentId}`,
    );
  }

  getSharedDocument(token: string): Observable<SharedDocumentPayload> {
    return this.http.get<SharedDocumentPayload>(`${this.sharedUrl}/${token}`);
  }

  addSharedComment(
    token: string,
    authorName: string,
    content: string,
    opts?: { parentId?: string; anchorId?: string; anchorQuote?: string },
  ): Observable<NoteComment> {
    return this.http.post<NoteComment>(`${this.sharedUrl}/${token}/comments`, {
      authorName,
      content,
      ...(opts?.parentId ? { parentId: opts.parentId } : {}),
      ...(opts?.anchorId ? { anchorId: opts.anchorId } : {}),
      ...(opts?.anchorQuote ? { anchorQuote: opts.anchorQuote } : {}),
    });
  }
}
