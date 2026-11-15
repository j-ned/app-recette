import { type Recipe, RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import type { Viewer } from '../auth/auth-service.js';
import type { StoredRecipe } from '../store.js';
import { isAuthor } from './authorization.js';

/** Le schéma public élimine tout champ réservé au serveur, dont l'auteur. */
export function toRecipeView(recipe: StoredRecipe, viewer: Viewer): Recipe {
  return RecipeSchema.parse({
    ...recipe,
    visibility: recipe.audience,
    canEdit: isAuthor(recipe, viewer),
  });
}
