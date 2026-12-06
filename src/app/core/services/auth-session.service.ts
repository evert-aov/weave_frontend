import { computed, inject, Injectable, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  catchError,
  defer,
  finalize,
  firstValueFrom,
  from,
  Observable,
  shareReplay,
  Subject,
  tap,
  throwError,
} from 'rxjs';
import { AuthResponse, User } from '../models/user.model';

/** Lightweight session state shared by the router and HTTP interceptor before the workspace loads. */
@Injectable({ providedIn: 'root' })
export class AuthSessionService {
  private readonly http = inject(HttpClient);
  private readonly state = signal<AuthResponse | null>(null);
  private pendingRefresh?: Observable<AuthResponse>;
  private readonly ended = new Subject<void>();
  readonly sessionEnded = this.ended.asObservable();
  readonly user = computed<User | null>(() => this.state()?.user ?? null);
  readonly token = computed(() => this.state()?.accessToken ?? null);
  private sessionGeneration = 0;
  get generation(): number {
    return this.sessionGeneration;
  }

  constructor() {
    // Remove the credential left by versions predating refresh sessions.
    try {
      localStorage.removeItem('weave_token');
    } catch {
      /* Storage can be disabled. */
    }
  }

  authenticate(action: 'login' | 'register', data: object): Observable<AuthResponse> {
    return this.post<AuthResponse>(action, data).pipe(
      tap((response) => {
        this.sessionGeneration++;
        this.state.set(response);
      }),
    );
  }

  refresh(): Observable<AuthResponse> {
    if (!this.pendingRefresh) {
      const generation = this.generation;
      const previousUser = this.user()?.id;
      this.pendingRefresh = this.post<AuthResponse>('refresh', {}).pipe(
        tap((response) => {
          if (
            generation !== this.generation ||
            (previousUser && response.user.id !== previousUser)
          ) {
            throw new HttpErrorResponse({ status: 401, statusText: 'Session changed' });
          }
          this.state.set(response);
        }),
        catchError((error) => {
          if (error.status === 401 && this.token() && generation === this.generation) this.clear();
          return throwError(() => error);
        }),
        finalize(() => {
          this.pendingRefresh = undefined;
        }),
        shareReplay({ bufferSize: 1, refCount: false }),
      );
    }
    return this.pendingRefresh;
  }

  logout(): Observable<void> {
    return this.post<void>('logout', {}).pipe(tap(() => this.clear()));
  }

  private clear(): void {
    this.sessionGeneration++;
    this.state.set(null);
    this.ended.next();
  }

  private post<T>(action: string, body: object): Observable<T> {
    const request = () => this.http.post<T>(`/api/auth/${action}`, body, { withCredentials: true });
    // Tabs share the cookie. Serialize mutations until the browser has processed Set-Cookie.
    return defer(() =>
      navigator.locks
        ? from(navigator.locks.request('weave-auth-cookie', () => firstValueFrom(request())))
        : request(),
    );
  }
}
