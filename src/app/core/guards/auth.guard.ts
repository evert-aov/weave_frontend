import { inject } from '@angular/core';
import { CanActivateFn, CanMatchFn, Router } from '@angular/router';
import { catchError, from, map, of, switchMap } from 'rxjs';
import { AuthSessionService } from '../services/auth-session.service';
import { LocalFileRegistryService } from '../services/local-file-registry.service';
import { isDocumentId } from '../utils/document-link';

function checkSession() {
  const session = inject(AuthSessionService);
  const localFiles = inject(LocalFileRegistryService);
  const router = inject(Router);
  if (session.token()) return true;
  if (localFiles.isTauri() && localFiles.isLocalModeEnabled()) return true;

  const documentId = router.currentNavigation()?.extractedUrl.queryParams['document'];
  const login = router.createUrlTree(['/login'], {
    queryParams: isDocumentId(documentId) ? { document: documentId } : undefined,
  });
  return session.refresh().pipe(
    map(() => true),
    catchError(() =>
      localFiles.isTauri()
        ? from(localFiles.peekLaunchFilePath()).pipe(
            switchMap((launchPath) => of(launchPath ? true : login)),
          )
        : of(login),
    ),
  );
}

export const authGuard: CanActivateFn = checkSession;
export const authMatchGuard: CanMatchFn = checkSession;
