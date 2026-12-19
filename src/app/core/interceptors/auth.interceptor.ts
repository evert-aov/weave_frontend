import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, of, switchMap, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthSessionService } from '../services/auth-session.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (environment.serverBaseUrl && (req.url.startsWith('/api') || req.url.startsWith('/uploads'))) {
    req = req.clone({ url: `${environment.serverBaseUrl}${req.url}` });
  }
  const api = new URL(environment.apiUrl + '/', document.baseURI);
  const url = new URL(req.url, document.baseURI);
  if (url.origin !== api.origin || !url.pathname.startsWith(api.pathname)) return next(req);
  const path = url.pathname.slice(api.pathname.length);
  if (['auth/login', 'auth/register', 'auth/refresh', 'auth/logout'].includes(path))
    return next(req);

  const session = inject(AuthSessionService);
  const token = session.token();
  if (!token) return next(req);

  const generation = session.generation;
  const send = (value: string) =>
    next(req.clone({ setHeaders: { Authorization: `Bearer ${value}` } }));
  return send(token).pipe(
    catchError((error) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        generation !== session.generation
      ) {
        return throwError(() => error);
      }
      const current = session.token();
      const renewed =
        current && current !== token ? of({ accessToken: current }) : session.refresh();
      return renewed.pipe(switchMap(({ accessToken }) => send(accessToken)));
    }),
  );
};
