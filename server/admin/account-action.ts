import type { AdminViewer } from '../auth/auth-service.js';
import type { AdministeredAccount, ManageableAccount } from './account-administration.js';

type AccountActionDecision =
  | { readonly kind: 'not-found' }
  | { readonly kind: 'self' }
  | { readonly kind: 'admin-target' }
  | { readonly kind: 'allowed'; readonly target: ManageableAccount };

/** Règle unique de toutes les actions : ni son propre compte, ni celui d'un autre admin. */
export function decideAccountAction(
  actor: AdminViewer,
  target: AdministeredAccount | null,
): AccountActionDecision {
  if (target === null) return { kind: 'not-found' };
  const targetId: string = target.id;
  if (targetId === actor.id) return { kind: 'self' };
  if (target.role === 'admin') return { kind: 'admin-target' };
  return { kind: 'allowed', target: target as ManageableAccount };
}
