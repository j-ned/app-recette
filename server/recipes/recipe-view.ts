import { type Recipe, RecipeSchema } from '../../src/app/core/models/recipe.model';
import type { Viewer } from '../auth/auth-service';
import type { StoredRecipe } from '../store';
import { isAuthor } from './authorization';

/** Le schéma public élimine tout champ réservé au serveur, dont l'auteur. */
export function toRecipeView(recipe: StoredRecipe, viewer: Viewer): Recipe {
  return RecipeSchema.parse({ ...recipe, canEdit: isAuthor(recipe, viewer) });
}
