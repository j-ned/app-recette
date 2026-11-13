import type { VoteTally, VoteValue } from '../../src/app/core/models/recipe-vote.model.js';
import type { UserId } from '../auth/auth-service.js';
import type { ReadScope } from '../moderation/read-scope.js';
import type { RecipeStore } from '../store.js';

export interface VoteStore {
  /**
   * `mine` : le vote de `voter`, `null` pour un visiteur ou un compte qui n'a pas voté.
   * `null` si la recette n'existe pas ou n'est pas visible dans `scope`.
   */
  tally(recipeId: string, voter: UserId | null, scope: ReadScope): Promise<VoteTally | null>;
  /** `false` si la recette n'existe pas ou n'est pas visible dans `scope` : rien n'est enregistré. */
  cast(userId: UserId, recipeId: string, value: VoteValue, scope: ReadScope): Promise<boolean>;
  retract(userId: UserId, recipeId: string): Promise<void>;
  clear(userId: UserId): Promise<void>;
}

interface Vote {
  readonly userId: UserId;
  readonly recipeId: string;
  readonly value: VoteValue;
}

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryVoteStore(recipes: RecipeStore): VoteStore {
  let votes: readonly Vote[] = [];

  const isNot = (userId: UserId, recipeId: string) => (vote: Vote) =>
    vote.userId !== userId || vote.recipeId !== recipeId;

  return {
    async tally(recipeId, voter, scope) {
      if (!(await recipes.getById(recipeId, scope))) return null;
      const onRecipe = votes.filter((vote) => vote.recipeId === recipeId);
      return {
        up: onRecipe.filter((vote) => vote.value === 1).length,
        down: onRecipe.filter((vote) => vote.value === -1).length,
        mine: onRecipe.find((vote) => vote.userId === voter)?.value ?? null,
      };
    },

    async cast(userId, recipeId, value, scope) {
      if (!(await recipes.getById(recipeId, scope))) return false;
      votes = [...votes.filter(isNot(userId, recipeId)), { userId, recipeId, value }];
      return true;
    },

    retract(userId, recipeId) {
      votes = votes.filter(isNot(userId, recipeId));
      return Promise.resolve();
    },

    clear(userId) {
      votes = votes.filter((vote) => vote.userId !== userId);
      return Promise.resolve();
    },
  };
}
