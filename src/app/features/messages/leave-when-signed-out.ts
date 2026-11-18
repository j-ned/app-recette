import { type EffectRef, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { SessionStore } from '../auth/session.store';

// Retour vers la racine de l'espace, jamais la conversation : un autre compte peut se reconnecter.
export function leaveMessagesWhenSignedOut(): EffectRef {
  const session = inject(SessionStore);
  const router = inject(Router);
  return effect(() => {
    if (session.state().status === 'anonymous') {
      void router.navigate(['/connexion'], { queryParams: { returnUrl: '/messages' } });
    }
  });
}
