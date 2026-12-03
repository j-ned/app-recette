import type { Recipe } from '../../../core/models/recipe.model';

const BELOW_ANY_SCORE = { percent: -1, votes: 0 } as const;

const scoreOf = ({ rating }: Recipe): Readonly<{ percent: number; votes: number }> =>
  rating.kind === 'rated' ? rating : BELOW_ANY_SCORE;

const creationInstant = ({ createdAt }: Recipe): number => {
  const instant = Date.parse(createdAt);
  return Number.isNaN(instant) ? -Infinity : instant;
};

const descending = <T extends number | string>(a: T, b: T): number => {
  if (a === b) return 0;
  return a < b ? 1 : -1;
};

const byTopRank = (a: Recipe, b: Recipe): number =>
  descending(scoreOf(a).percent, scoreOf(b).percent) ||
  descending(scoreOf(a).votes, scoreOf(b).votes) ||
  descending(creationInstant(a), creationInstant(b)) ||
  descending(a.id, b.id);

export const topRecipes = (recipes: readonly Recipe[], size: number): readonly Recipe[] =>
  [...recipes].sort(byTopRank).slice(0, size);
