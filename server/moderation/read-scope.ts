import type { UserId, Viewer } from '../auth/auth-service.js';

/** Ce qu'un lecteur peut voir d'un contenu masqué : rien, le sien, ou tout. */
export type ReadScope =
  | { readonly kind: 'public' }
  | { readonly kind: 'member'; readonly userId: UserId }
  | { readonly kind: 'unrestricted' };

/** Masquer un contenu déjà masqué garde sa première date ; `null` le rétablit. */
export type Hiding = { readonly at: Date } | null;

/** Réservée aux routes de modération et aux vérifications d'existence internes des stores. */
export const UNRESTRICTED_SCOPE: ReadScope = { kind: 'unrestricted' };

export function readScopeOf(viewer: Viewer): ReadScope {
  if (viewer.kind === 'anonymous') return { kind: 'public' };
  if (viewer.role === 'admin') return UNRESTRICTED_SCOPE;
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
