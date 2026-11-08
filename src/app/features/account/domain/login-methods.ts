import type { LinkedAccount } from '../../../core/models/account.model';

export interface LoginMethod {
  readonly kind: 'password' | 'google' | 'magic-link';
  readonly label: string;
  /** Ligne de compte à délier, `null` quand la retirer ferait perdre l'accès (règle du serveur). */
  readonly unlinkId: string | null;
}

const LINKABLE: readonly (Omit<LoginMethod, 'unlinkId'> & { readonly providerId: string })[] = [
  { providerId: 'credential', kind: 'password', label: 'Mot de passe' },
  { providerId: 'google', kind: 'google', label: 'Google' },
];

export const hasPassword = (accounts: readonly LinkedAccount[]): boolean =>
  accounts.some((account) => account.providerId === 'credential');

export const isLinkedToGoogle = (accounts: readonly LinkedAccount[]): boolean =>
  accounts.some((account) => account.providerId === 'google');

/** Le lien magique n'a pas de ligne de compte : toujours disponible, il ne compte pas pour délier. */
export function loginMethods(accounts: readonly LinkedAccount[]): readonly LoginMethod[] {
  const unlinkable = accounts.length > 1;
  const linked = LINKABLE.flatMap(({ providerId, kind, label }) =>
    accounts
      .filter((account) => account.providerId === providerId)
      .map((account): LoginMethod => ({ kind, label, unlinkId: unlinkable ? account.id : null })),
  );
  return [...linked, { kind: 'magic-link', label: 'Lien magique', unlinkId: null }];
}
