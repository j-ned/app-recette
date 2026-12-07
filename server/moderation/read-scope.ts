import { actsAsAdmin, type UserId, type Viewer } from '../auth/auth-service.js';

/** Ce que voit un lecteur ordinaire : le public, ou en plus le sien et celui de ses groupes. */
export type AudienceScope =
  { readonly kind: 'public' } | { readonly kind: 'member'; readonly userId: UserId };

/** Lecture par identifiant : l'administration y lit tout. */
export type ReadScope = AudienceScope | { readonly kind: 'unrestricted' };

/** Lecture de liste : l'administration y voit l'audience d'un membre, masquage ignoré. */
export type ListScope = AudienceScope | { readonly kind: 'moderator'; readonly userId: UserId };

/** Masquer un contenu déjà masqué garde sa première date ; `null` le rétablit. */
export type Hiding = { readonly at: Date } | null;

/** Réservée aux routes de modération et aux vérifications d'existence internes des stores. */
export const UNRESTRICTED_SCOPE: ReadScope = { kind: 'unrestricted' };

export function readScopeOf(viewer: Viewer): ReadScope {
  if (viewer.kind === 'anonymous') return { kind: 'public' };
  if (actsAsAdmin(viewer)) return UNRESTRICTED_SCOPE;
  return { kind: 'member', userId: viewer.id };
}

export function listScopeOf(viewer: Viewer): ListScope {
  if (viewer.kind === 'anonymous') return { kind: 'public' };
  if (actsAsAdmin(viewer)) return { kind: 'moderator', userId: viewer.id };
  return { kind: 'member', userId: viewer.id };
}

export function isVisibleTo(
  scope: ReadScope,
  content: { readonly hiddenAt: string | null; readonly authorId: UserId | null },
): boolean {
  switch (scope.kind) {
    case 'unrestricted':
      return true;
    case 'public':
      return content.hiddenAt === null;
    case 'member':
      return content.hiddenAt === null || content.authorId === scope.userId;
  }
}
