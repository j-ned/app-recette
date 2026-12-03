import {
  RATING_MIN_VOTES,
  type RecipeRating,
} from '../../src/app/core/models/recipe-rating.model.js';
import type { VoteCounts } from '../../src/app/core/models/recipe-vote.model.js';

export const NO_VOTES: VoteCounts = { up: 0, down: 0 };

/** Pourcentage arrondi au demi supérieur, calculé en entiers : aucun écart flottant possible. */
export function ratingOf({ up, down }: VoteCounts): RecipeRating {
  const votes = up + down;
  if (votes < RATING_MIN_VOTES) return { kind: 'new' };
  return { kind: 'rated', percent: Math.floor((200 * up + votes) / (2 * votes)), votes };
}
