import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DefaultUrlSerializer, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authInterceptor } from '../interceptors/auth.interceptor';
import { AuthSessionService } from './auth-session.service';
import { AuthService } from './auth.service';
import { NotesService } from './notes.service';
import { SpacesService } from './spaces.service';
import { AiService } from './ai.service';
import { environment } from '../../../environments/environment';

describe('authentication with a document destination', () => {
  let auth: AuthService, http: HttpTestingController;
  const router = { url: '/login?document=target', parseUrl: (url: string) => new DefaultUrlSerializer().parse(url), navigate: vi.fn(() => Promise.resolve(true)) };
  beforeEach(() => {
    router.navigate.mockClear(); router.url = '/login?document=target';
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
    TestBed.configureTestingModule({ providers: [
      provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(), { provide: Router, useValue: router },
      { provide: NotesService, useValue: { clearState: vi.fn() } },
      { provide: SpacesService, useValue: { clearState: vi.fn() } },
      { provide: AiService, useValue: { resetSession: vi.fn() } },
    ] });
    auth = TestBed.inject(AuthService); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { http.verify(); vi.unstubAllGlobals(); });
  it('returns to the requested document after successful login', () => {
    auth.login({ email: 'user@example.test', password: 'test' }).subscribe();
    http.expectOne(`/api/auth/login`).flush({ accessToken: 'token', user: { id: 'u', name: 'User' } });
    expect(router.navigate).toHaveBeenCalledWith(['/'], { replaceUrl: true, queryParams: { document: 'target' } });
  });
  it('does not use arbitrary redirect URLs passed as a document ID', () => {
    router.url = '/login?document=%2F%2Fevil.test';
    auth.login({ email: 'user@example.test', password: 'test' }).subscribe();
    http.expectOne(`/api/auth/login`).flush({ accessToken: 'token', user: { id: 'u' } });
    expect(router.navigate).toHaveBeenCalledWith(['/'], { replaceUrl: true, queryParams: undefined });
  });
  const signIn = () => {
    auth.login({ email: 'user@example.test', password: 'test' }).subscribe();
    const req = http.expectOne(`/api/auth/login`);
    expect(req.request.withCredentials).toBe(true);
    req.flush({ accessToken: 'old', user: { id: 'alice' } });
    expect(localStorage.setItem).not.toHaveBeenCalled();
  };

  it('shares one refresh for concurrent 401s and retries each request once', () => {
    signIn();
    const client = TestBed.inject(HttpClient);
    const notes = `${environment.apiUrl}/notes`;
    client.get(notes).subscribe();
    client.get(notes).subscribe();
    for (const req of http.match(notes)) {
      expect(req.request.headers.get('Authorization')).toBe('Bearer old');
      req.flush(null, { status: 401, statusText: 'Unauthorized' });
    }
    const refresh = http.expectOne(`/api/auth/refresh`);
    expect(refresh.request.headers.has('Authorization')).toBe(false);
    expect(refresh.request.withCredentials).toBe(true);
    refresh.flush({ accessToken: 'new', user: { id: 'alice' } });
    const retries = http.match(notes);
    expect(retries).toHaveLength(2);
    for (const req of retries) {
      expect(req.request.headers.get('Authorization')).toBe('Bearer new');
      req.flush([]);
    }
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it('limits bearer credentials to API requests', () => {
    signIn();
    const url = 'https://assets.example.test/api/document';
    TestBed.inject(HttpClient).get(url).subscribe();
    const req = http.expectOne(url);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('never retries a write under a different account', () => {
    signIn();
    const rejected = vi.fn();
    const url = `${environment.apiUrl}/notes`;
    TestBed.inject(HttpClient).post(url, {}).subscribe({ error: rejected });
    http.expectOne(url).flush(null, { status: 401, statusText: 'Expired' });
    http.expectOne(`/api/auth/refresh`).flush({ accessToken: 'other', user: { id: 'bob' } });
    http.expectNone(url);
    expect(rejected).toHaveBeenCalled();
    expect(auth.currentUser()).toBeNull();
  });

  it('restores from a cookie on reload and clears state only after confirmed logout', () => {
    TestBed.inject(AuthSessionService).refresh().subscribe();
    http.expectOne(`/api/auth/refresh`).flush({ accessToken: 'restored', user: { id: 'alice' } });
    auth.logout().subscribe({ error: () => {} });
    http.expectOne(`/api/auth/logout`).flush(null, { status: 503, statusText: 'Offline' });
    expect(auth.token()).toBe('restored');
    auth.logout().subscribe();
    http.expectOne(`/api/auth/logout`).flush(null, { status: 204, statusText: 'No Content' });
    expect(auth.token()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/login']);
  });
});
