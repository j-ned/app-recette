import { type Column, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { Hiding, ReadScope } from '../moderation/read-scope.js';
import { recipeComments, recipes } from './schema.js';

/** Traduction SQL de `isVisibleTo` pour une recette ; `undefined` : aucune condition. */
export function recipeVisibleTo(scope: ReadScope): SQL | undefined {
  switch (scope.kind) {
    case 'unrestricted':
      return undefined;
    case 'public':
      return isNull(recipes.hiddenAt);
    case 'member':
      return or(isNull(recipes.hiddenAt), eq(recipes.ownerId, scope.userId));
  }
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
