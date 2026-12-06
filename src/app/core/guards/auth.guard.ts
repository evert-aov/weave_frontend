import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthSessionService } from '../services/auth-session.service';
import { isDocumentId } from '../utils/document-link';

function checkSession() {
  const session = inject(AuthSessionService);
  const router = inject(Router);
  if (session.token()) return true;

  const documentId = router.currentNavigation()?.extractedUrl.queryParams['document'];
  const login = router.createUrlTree(['/login'], {
    queryParams: isDocumentId(documentId) ? { document: documentId } : undefined,
  });
  return session.refresh().pipe(
    map(() => true),
    catchError(() => of(login)),
  );
}

export const authGuard: CanActivateFn = checkSession;
export const authMatchGuard: CanMatchFn = checkSession;
