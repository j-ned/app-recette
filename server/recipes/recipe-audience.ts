import { z } from 'zod';
import type { UserId } from '../auth/auth-service.js';
import { type GroupId, GroupIdSchema } from '../groups/group-store.js';
import { isVisibleTo, type ListScope, type ReadScope } from '../moderation/read-scope.js';

export const StoredAudienceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('public') }).readonly(),
  z
    .object({ kind: z.literal('group'), groupId: GroupIdSchema, groupName: z.string().min(1) })
    .readonly(),
  z.object({ kind: z.literal('private') }).readonly(),
]);

export type StoredAudience = z.infer<typeof StoredAudienceSchema>;

type AudiencedContent = Readonly<{
  hiddenAt: string | null;
  authorId: UserId | null;
  audience: StoredAudience;
}>;

const inAudience = (audience: StoredAudience, isMember: (groupId: GroupId) => boolean) =>
  audience.kind === 'public' || (audience.kind === 'group' && isMember(audience.groupId));

/** Traduction mémoire de `recipeVisibleTo` : l'auteur voit toujours la sienne. */
export function canReadRecipe(
  scope: ReadScope | ListScope,
  recipe: AudiencedContent,
  isMember: (groupId: GroupId) => boolean,
): boolean {
  switch (scope.kind) {
    case 'unrestricted':
      return true;
    case 'public':
      return isVisibleTo(scope, recipe) && recipe.audience.kind === 'public';
    case 'member':
      return (
        recipe.authorId === scope.userId ||
        (isVisibleTo(scope, recipe) && inAudience(recipe.audience, isMember))
      );
    case 'moderator':
      return recipe.authorId === scope.userId || inAudience(recipe.audience, isMember);
  }
}

/** Adhésions et noms des groupes, lus de façon synchrone par le store mémoire des recettes. */
export interface GroupDirectory {
  isMember(groupId: GroupId, userId: UserId): boolean;
  /** `null` : le groupe n'existe pas. */
  nameOf(groupId: GroupId): string | null;
}

export const NO_GROUPS: GroupDirectory = {
  isMember: () => false,
  nameOf: () => null,
};

/** Rend privées les recettes d'un groupe, appelé par le store mémoire des groupes avant tout retrait d'adhésion. */
export interface GroupRecipeRelease {
  privatize(groupId: GroupId, author: UserId | 'every-author'): void;
}
