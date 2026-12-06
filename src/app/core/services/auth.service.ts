import { computed, Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { AuthResponse } from '../models/user.model';
import { AuthSessionService } from './auth-session.service';
import { NotesService } from './notes.service';
import { SpacesService } from './spaces.service';
import { AiService } from './ai.service';
import { isDocumentId } from '../utils/document-link';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly session = inject(AuthSessionService);
  private readonly router = inject(Router);
  private readonly notesService = inject(NotesService);
  private readonly spacesService = inject(SpacesService);
  private readonly aiService = inject(AiService);

  readonly currentUser = this.session.user;
  readonly token = this.session.token;
  readonly isAuthenticated = computed(() => !!this.token());

  constructor() {
    this.session.sessionEnded.subscribe(() => {
      this.clearWorkspace();
      void this.router.navigate(['/login']);
    });
  }

  register(data: { name: string; email: string; password: string }): Observable<AuthResponse> {
    return this.authenticate('register', data);
  }

  login(data: { email: string; password: string }): Observable<AuthResponse> {
    return this.authenticate('login', data);
  }

  logout(): Observable<void> {
    return this.session.logout();
  }

  private authenticate(action: 'login' | 'register', data: object): Observable<AuthResponse> {
    return this.session.authenticate(action, data).pipe(
      tap(() => {
        this.clearWorkspace();
        const documentId = this.router.parseUrl(this.router.url).queryParams['document'];
        void this.router.navigate(['/'], {
          replaceUrl: true,
          queryParams: isDocumentId(documentId) ? { document: documentId } : undefined,
        });
      }),
    );
  }

  private clearWorkspace(): void {
    this.notesService.clearState();
    this.aiService.resetSession();
    this.spacesService.clearState();
  }
}
