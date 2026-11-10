import type { ProfileId } from '../../../core/models/profile.model';
import type { Recipe, RecipeDifficulty } from '../../../core/models/recipe.model';

type TimeLimit = 15 | 30 | 45 | 60;

type FilterableRecipe = Pick<
  Recipe,
  'category' | 'difficulty' | 'prepTimeMinutes' | 'cookTimeMinutes' | 'tags'
>;
type RecipePredicate = (recipe: FilterableRecipe) => boolean;

interface CatalogCriteria {
  readonly maxTotalMinutes: TimeLimit | null;
  readonly difficulties: Readonly<Record<RecipeDifficulty, boolean>>;
  readonly vegetarianOnly: boolean;
}

export const NO_CRITERIA: CatalogCriteria = {
  maxTotalMinutes: null,
  difficulties: { Facile: false, Moyen: false, Difficile: false },
  vegetarianOnly: false,
};

export const totalMinutes = ({
  prepTimeMinutes,
  cookTimeMinutes,
}: Pick<Recipe, 'prepTimeMinutes' | 'cookTimeMinutes'>): number =>
  prepTimeMinutes + cookTimeMinutes;

export const PROFILE_FILTERS = {
  'chef-family': null,
  patissier: (recipe) => recipe.category === 'Desserts & Douceurs',
  'express-runner': (recipe) => totalMinutes(recipe) <= 20,
  kids: (recipe) => recipe.difficulty === 'Facile',
} as const satisfies Record<ProfileId, RecipePredicate | null>;

const keepAll = (): boolean => true;

export const catalogPredicate: (
  profileId: ProfileId,
  criteria: CatalogCriteria,
) => RecipePredicate = (profileId) => PROFILE_FILTERS[profileId] ?? keepAll;

export const matchesTab =
  (tab: string, favoriteIds: ReadonlySet<string>) =>
  (recipe: Pick<Recipe, 'id' | 'category'>): boolean => {
    if (tab === 'Tous') return true;
    if (tab === 'Ma Liste') return favoriteIds.has(recipe.id);
    return recipe.category === tab;
  };

export const matchesSearch = (
  query: string,
): ((
  recipe: Pick<Recipe, 'title' | 'synopsis' | 'category' | 'tags' | 'ingredients'>,
) => boolean) => {
  const needle = query.trim().toLowerCase();
  if (needle === '') return keepAll;
  const found = (text: string): boolean => text.toLowerCase().includes(needle);
  return (recipe) =>
    found(recipe.title) ||
    found(recipe.synopsis) ||
    found(recipe.category) ||
    recipe.tags.some(found) ||
    recipe.ingredients.some((ingredient) => found(ingredient.name));
};
