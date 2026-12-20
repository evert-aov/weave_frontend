import { computed, Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { AdminDashboardData, AdminUserItem, AuthResponse } from '../models/user.model';
import { environment } from '../../../environments/environment';
import { AuthSessionService } from './auth-session.service';
import { NotesService } from './notes.service';
import { SpacesService } from './spaces.service';
import { AiService } from './ai.service';
import { isDocumentId } from '../utils/document-link';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly session = inject(AuthSessionService);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly notesService = inject(NotesService);
  private readonly spacesService = inject(SpacesService);
  private readonly aiService = inject(AiService);
  private readonly apiUrl = `${environment.apiUrl}/auth`;

  readonly currentUser = this.session.user;
  readonly token = this.session.token;
  readonly isAuthenticated = computed(() => !!this.token());
  readonly isAdmin = computed(() => (this.currentUser()?.role || 'user') === 'admin');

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

  getAdminDashboard(): Observable<AdminDashboardData> {
    return this.http.get<AdminDashboardData>(`${this.apiUrl}/admin/dashboard`);
  }

  updateUserRole(userId: string, role: 'user' | 'admin'): Observable<AdminUserItem> {
    return this.http.patch<AdminUserItem>(`${this.apiUrl}/admin/users/${userId}/role`, { role });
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
