import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { SessionStore } from './session.store';

export const requireSession: CanActivateFn = async (_route, state) => {
  const session = inject(SessionStore);
  const router = inject(Router);
  await session.whenKnown();
  return session.isAuthenticated()
    ? true
    : router.createUrlTree(['/connexion'], { queryParams: { returnUrl: state.url } });
};
