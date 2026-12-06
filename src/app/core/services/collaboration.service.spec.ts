import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CollaborationService } from './collaboration.service';
import { environment } from '../../../environments/environment';

describe('CollaborationService', () => {
  let service: CollaborationService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CollaborationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('manages document share links, owner comments and public shared viewer endpoints', () => {
    service.createShare('note-9', 'comment', 7).subscribe((share) => {
      expect(share.token).toBe('tok-123');
    });
    const shareReq = http.expectOne(`${environment.apiUrl}/notes/note-9/shares`);
    expect(shareReq.request.body).toEqual({ permission: 'comment', expiresInDays: 7 });
    shareReq.flush({ _id: 's1', noteId: 'note-9', token: 'tok-123', permission: 'comment' });

    service.createComment('note-9', 'Buen resumen', { anchorQuote: 'Resumen' }).subscribe();
    const commentReq = http.expectOne(`${environment.apiUrl}/notes/note-9/comments`);
    expect(commentReq.request.body).toEqual({ content: 'Buen resumen', anchorQuote: 'Resumen' });
    commentReq.flush({ _id: 'c1', noteId: 'note-9', content: 'Buen resumen', resolved: false });

    service.getSharedDocument('tok-123').subscribe((doc) => {
      expect(doc.permission).toBe('comment');
    });
    http.expectOne(`${environment.apiUrl}/shared/tok-123`).flush({
      permission: 'comment',
      note: { _id: 'note-9', title: 'Doc', lead: '', tags: [], blocks: [], updatedAt: '' },
      comments: [],
    });

    service.addSharedComment('tok-123', 'Ana', 'De acuerdo').subscribe();
    const guestReq = http.expectOne(`${environment.apiUrl}/shared/tok-123/comments`);
    expect(guestReq.request.body).toEqual({ authorName: 'Ana', content: 'De acuerdo' });
    guestReq.flush({ _id: 'c2', authorName: 'Ana', content: 'De acuerdo', resolved: false });
  });
});
