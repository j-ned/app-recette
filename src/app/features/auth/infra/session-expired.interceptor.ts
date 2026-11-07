import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { tap } from 'rxjs';
import { SessionStore } from '../session.store';

// Les routes d'auth traitent leurs 401 elles-mêmes, et SessionStore les appelle depuis son constructeur.
const guardsSession = (url: string): boolean =>
  url.startsWith('/api/') && !url.startsWith('/api/auth/');

export const sessionExpiredInterceptor: HttpInterceptorFn = (req, next) => {
  if (!guardsSession(req.url)) return next(req);
  const session = inject(SessionStore);
  return next(req).pipe(
    tap({
      error: (error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 401) session.markSignedOut();
      },
    }),
  );
};
