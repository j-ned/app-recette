import type { Recipe } from '../../../core/models/recipe.model';
import type { RecipeRating } from '../../../core/models/recipe-rating.model';

type RatedRecipe = Recipe & { readonly rating: Extract<RecipeRating, { kind: 'rated' }> };

const isRated = (recipe: Recipe): recipe is RatedRecipe => recipe.rating.kind === 'rated';

const creationInstant = ({ createdAt }: Recipe): number => {
  const instant = Date.parse(createdAt);
  return Number.isNaN(instant) ? -Infinity : instant;
};

const descending = <T extends number | string>(a: T, b: T): number => {
  if (a === b) return 0;
  return a < b ? 1 : -1;
};

const byTopRank = (a: RatedRecipe, b: RatedRecipe): number =>
  descending(a.rating.percent, b.rating.percent) ||
  descending(a.rating.votes, b.rating.votes) ||
  descending(creationInstant(a), creationInstant(b)) ||
  descending(a.id, b.id);

/** Les recettes notées seules : une « Nouveau » n'a pas de score à classer. */
export const topRecipes = (recipes: readonly Recipe[], size: number): readonly Recipe[] =>
  recipes.filter(isRated).sort(byTopRank).slice(0, size);
