import { eq, isNull, or, type SQL } from 'drizzle-orm';
import type { ReadScope } from '../moderation/read-scope.js';
import { recipes } from './schema.js';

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
