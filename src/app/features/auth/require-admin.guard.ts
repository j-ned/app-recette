import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { SessionStore } from './session.store';

// canMatch : le chunk de l'espace n'est pas téléchargé pour qui n'y a pas droit.
export const requireAdmin: CanMatchFn = async () => {
  const session = inject(SessionStore);
  const router = inject(Router);
  await session.whenKnown();
  if (session.isAdmin()) return true;
  if (session.adminNeedsTwoFactor()) return router.createUrlTree(['/compte/securite']);
  return session.isAuthenticated()
    ? router.createUrlTree(['/'])
    : router.createUrlTree(['/connexion'], { queryParams: { returnUrl: '/admin' } });
};
