import { and, eq, sql } from 'drizzle-orm';
import { VoteTallySchema } from '../../src/app/core/models/recipe-vote.model.js';
import type { UserId } from '../auth/auth-service.js';
import type { VoteStore } from '../feedback/vote-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { recipes, recipeVotes } from './schema.js';
import { recipeVisibleTo } from './visibility.js';

export function createDrizzleVoteStore(db: AppDatabase): VoteStore {
  const voteOf = (userId: UserId, recipeId: string) =>
    and(eq(recipeVotes.userId, userId), eq(recipeVotes.recipeId, recipeId));

  return {
    // Partir de `recipes` rend une ligne par recette visible, même sans vote, et aucune sinon.
    async tally(recipeId, voter, scope) {
      // count(*) est un bigint que le pilote rend en chaîne.
      const [row] = await db
        .select({
          up: sql<number>`count(*) FILTER (WHERE ${recipeVotes.value} = 1)`.mapWith(Number),
          down: sql<number>`count(*) FILTER (WHERE ${recipeVotes.value} = -1)`.mapWith(Number),
          mine: sql<
            number | null
          >`max(${recipeVotes.value}) FILTER (WHERE ${recipeVotes.userId} = ${voter})`,
        })
        .from(recipes)
        .leftJoin(recipeVotes, eq(recipeVotes.recipeId, recipes.id))
        .where(and(eq(recipes.id, recipeId), recipeVisibleTo(scope)))
        .groupBy(recipes.id);
      return row ? VoteTallySchema.parse(row) : null;
    },

    // L'existence de la recette est vérifiée par l'insertion elle-même : aucune course lecture/écriture.
    async cast(userId, recipeId, value, scope) {
      const inserted = await db
        .insert(recipeVotes)
        .select(
          db
            .select({
              userId: sql<string>`${userId}`.as('user_id'),
              recipeId: recipes.id,
              value: sql<number>`${value}::smallint`.as('value'),
            })
            .from(recipes)
            .where(and(eq(recipes.id, recipeId), recipeVisibleTo(scope))),
        )
        .onConflictDoUpdate({
          target: [recipeVotes.userId, recipeVotes.recipeId],
          set: { value: sql`excluded.value` },
        })
        .returning({ recipeId: recipeVotes.recipeId });
      return inserted.length > 0;
    },

    async retract(userId, recipeId) {
      await db.delete(recipeVotes).where(voteOf(userId, recipeId));
    },

    async clear(userId) {
      await db.delete(recipeVotes).where(eq(recipeVotes.userId, userId));
    },
  };
}
