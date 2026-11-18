import type { Recipe } from '../../../core/models/recipe.model';
import { fold } from '../../recipes/domain/catalog-filter';

export type PickableRecipe = Readonly<{ id: string; title: string }>;

const DEFAULT_LIMIT = 20;

export function pickableRecipes(
  recipes: readonly Recipe[],
  query: string,
  limit = DEFAULT_LIMIT,
): readonly PickableRecipe[] {
  const wanted = fold(query.trim());
  return recipes
    .filter(({ title }) => fold(title).includes(wanted))
    .map(({ id, title }) => ({ id, title }))
    .sort((a, b) => a.title.localeCompare(b.title, 'fr'))
    .slice(0, limit);
}
