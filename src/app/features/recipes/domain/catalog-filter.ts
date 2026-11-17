import type { ProfileId } from '../../../core/models/profile.model';
import type { Recipe, RecipeDifficulty } from '../../../core/models/recipe.model';

export const TIME_LIMITS = [15, 30, 45, 60] as const;
export type TimeLimit = (typeof TIME_LIMITS)[number];

type FilterableRecipe = Pick<
  Recipe,
  'category' | 'difficulty' | 'prepTimeMinutes' | 'cookTimeMinutes' | 'tags'
>;
type RecipePredicate = (recipe: FilterableRecipe) => boolean;

export interface CatalogCriteria {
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

const VEGETARIAN_TAGS: ReadonlySet<string> = new Set(['vegetarien', 'vegan', 'vegetalien']);

export const fold = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const isVegetarian = ({ category, tags }: Pick<Recipe, 'category' | 'tags'>): boolean =>
  category === 'Végétarien' || tags.some((tag) => VEGETARIAN_TAGS.has(fold(tag)));

const constrainsDifficulty = ({ difficulties }: CatalogCriteria): boolean =>
  Object.values(difficulties).some(Boolean);

export const matchesCriteria = (criteria: CatalogCriteria): RecipePredicate => {
  const { maxTotalMinutes, difficulties, vegetarianOnly } = criteria;
  const anyDifficulty = constrainsDifficulty(criteria);
  return (recipe) =>
    (maxTotalMinutes === null || totalMinutes(recipe) <= maxTotalMinutes) &&
    (!anyDifficulty || difficulties[recipe.difficulty]) &&
    (!vegetarianOnly || isVegetarian(recipe));
};

export const activeCriteriaCount = (criteria: CatalogCriteria): number =>
  [
    criteria.maxTotalMinutes !== null,
    constrainsDifficulty(criteria),
    criteria.vegetarianOnly,
  ].filter(Boolean).length;

export const catalogPredicate = (
  profileId: ProfileId,
  criteria: CatalogCriteria,
): RecipePredicate => {
  const matchesProfile = PROFILE_FILTERS[profileId] ?? keepAll;
  const meetsCriteria = matchesCriteria(criteria);
  return (recipe) => matchesProfile(recipe) && meetsCriteria(recipe);
};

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
