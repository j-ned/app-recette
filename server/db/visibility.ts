import { and, type Column, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { QueryBuilder } from 'drizzle-orm/pg-core';
import type { UserId } from '../auth/auth-service.js';
import type { GroupId } from '../groups/group-store.js';
import type { Hiding, ListScope, ReadScope } from '../moderation/read-scope.js';
import type { AppDatabase } from './drizzle-store.js';
import { groupMembers, recipeComments, recipes } from './schema.js';

const isPublic = () => eq(recipes.visibility, 'public');

// Sous-requête non corrélée : évaluée une fois par instruction, quel que soit le nombre de recettes.
const inAudienceOf = (userId: UserId) =>
  or(
    isPublic(),
    and(
      eq(recipes.visibility, 'group'),
      inArray(
        recipes.groupId,
        new QueryBuilder()
          .select({ groupId: groupMembers.groupId })
          .from(groupMembers)
          .where(eq(groupMembers.userId, userId)),
      ),
    ),
  );

/** Traduction SQL de `canReadRecipe` ; `undefined` : aucune condition. */
export function recipeVisibleTo(scope: ReadScope | ListScope): SQL | undefined {
  switch (scope.kind) {
    case 'unrestricted':
      return undefined;
    case 'public':
      return and(isNull(recipes.hiddenAt), isPublic());
    case 'member':
      return or(
        eq(recipes.ownerId, scope.userId),
        and(isNull(recipes.hiddenAt), inAudienceOf(scope.userId)),
      );
    case 'moderator':
      return or(eq(recipes.ownerId, scope.userId), inAudienceOf(scope.userId));
  }
}

/** À exécuter sous le verrou du groupe, avant le retrait d'adhésion que la clé composite refuserait sinon. */
export async function privatizeGroupRecipes(
  tx: AppDatabase,
  groupId: GroupId,
  author: UserId | 'every-author',
): Promise<void> {
  await tx
    .update(recipes)
    .set({ visibility: 'private', groupId: null })
    .where(
      and(
        eq(recipes.groupId, groupId),
        author === 'every-author' ? undefined : eq(recipes.ownerId, author),
      ),
    );
}

/** Traduction SQL de `isVisibleTo` pour un commentaire ; à conjoindre à `recipeVisibleTo`. */
export function commentVisibleTo(scope: ReadScope): SQL | undefined {
  switch (scope.kind) {
    case 'unrestricted':
      return undefined;
    case 'public':
      return isNull(recipeComments.hiddenAt);
    case 'member':
      return or(isNull(recipeComments.hiddenAt), eq(recipeComments.authorId, scope.userId));
  }
}

/** Valeur de `hidden_at` après masquage ou rétablissement : un contenu déjà masqué garde sa date. */
export function hiddenAtAfter(column: Column, hidden: Hiding): SQL | null {
  return hidden === null ? null : sql`COALESCE(${column}, ${hidden.at.toISOString()}::timestamptz)`;
}
