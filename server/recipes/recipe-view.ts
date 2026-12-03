import type { RecipeRating } from '../../src/app/core/models/recipe-rating.model.js';
import { type Recipe, RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import type { VoteCounts } from '../../src/app/core/models/recipe-vote.model.js';
import type { Viewer } from '../auth/auth-service.js';
import { NO_VOTES, ratingOf } from '../feedback/recipe-rating.js';
import type { VoteStore } from '../feedback/vote-store.js';
import type { StoredRecipe } from '../store.js';
import { isAuthor } from './authorization.js';
import { copyRefusal } from './recipe-copy.js';

export type VoteCounter = Pick<VoteStore, 'countAmong'>;

/** Le schéma public élimine tout champ réservé au serveur, dont l'auteur. */
function toRecipeView(recipe: StoredRecipe, viewer: Viewer, rating: RecipeRating): Recipe {
  return RecipeSchema.parse({
    ...recipe,
    visibility: recipe.audience,
    canEdit: isAuthor(recipe, viewer),
    canCopy: copyRefusal(recipe, viewer) === null,
    rating,
  });
}

const ratingIn = (counts: ReadonlyMap<string, VoteCounts>, recipeId: string): RecipeRating =>
  ratingOf(counts.get(recipeId) ?? NO_VOTES);

/** Une seule lecture des votes pour toute la liste, quelle que soit sa taille. */
export async function recipeViews(
  recipes: readonly StoredRecipe[],
  viewer: Viewer,
  votes: VoteCounter,
): Promise<Recipe[]> {
  if (recipes.length === 0) return [];
  const counts = await votes.countAmong(recipes.map((recipe) => recipe.id));
  return recipes.map((recipe) => toRecipeView(recipe, viewer, ratingIn(counts, recipe.id)));
}

export async function recipeView(
  recipe: StoredRecipe,
  viewer: Viewer,
  votes: VoteCounter,
): Promise<Recipe> {
  return toRecipeView(recipe, viewer, ratingIn(await votes.countAmong([recipe.id]), recipe.id));
}
