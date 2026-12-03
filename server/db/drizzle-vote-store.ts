import { and, eq, inArray, sql } from 'drizzle-orm';
import { type VoteCounts, VoteCountsSchema } from '../../src/app/core/models/recipe-vote.model.js';
import type { UserId } from '../auth/auth-service.js';
import { StoredVoteTallySchema, type VoteStore } from '../feedback/vote-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { recipes, recipeVotes } from './schema.js';
import { recipeVisibleTo } from './visibility.js';

// count(*) est un bigint que le pilote rend en chaîne.
const upVotes = sql<number>`count(*) FILTER (WHERE ${recipeVotes.value} = 1)`.mapWith(Number);
const downVotes = sql<number>`count(*) FILTER (WHERE ${recipeVotes.value} = -1)`.mapWith(Number);

export function createDrizzleVoteStore(db: AppDatabase): VoteStore {
  const voteOf = (userId: UserId, recipeId: string) =>
    and(eq(recipeVotes.userId, userId), eq(recipeVotes.recipeId, recipeId));

  return {
    // Partir de `recipes` rend une ligne par recette visible, même sans vote, et aucune sinon.
    async tally(recipeId, voter, scope) {
      const [row] = await db
        .select({
          up: upVotes,
          down: downVotes,
          mine: sql<
            number | null
          >`max(${recipeVotes.value}) FILTER (WHERE ${recipeVotes.userId} = ${voter})`,
        })
        .from(recipes)
        .leftJoin(recipeVotes, eq(recipeVotes.recipeId, recipes.id))
        .where(and(eq(recipes.id, recipeId), recipeVisibleTo(scope)))
        .groupBy(recipes.id);
      return row ? StoredVoteTallySchema.parse(row) : null;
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

    async countAmong(recipeIds) {
      const ids = [...new Set(recipeIds)];
      if (ids.length === 0) return new Map();
      const rows = await db
        .select({ recipeId: recipeVotes.recipeId, up: upVotes, down: downVotes })
        .from(recipeVotes)
        .where(inArray(recipeVotes.recipeId, ids))
        .groupBy(recipeVotes.recipeId);
      return new Map(
        rows.map(({ recipeId, ...counts }): [string, VoteCounts] => [
          recipeId,
          VoteCountsSchema.parse(counts),
        ]),
      );
    },
  };
}
