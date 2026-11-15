import { and, count, desc, eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  type CommentStore,
  type StoredComment,
  StoredCommentSchema,
} from '../feedback/comment-store.js';
import { type ReadScope, UNRESTRICTED_SCOPE } from '../moderation/read-scope.js';
import { toKeysetPage } from '../pagination/keyset-cursor.js';
import type { AppDatabase } from './drizzle-store.js';
import { recipeComments, recipes, users } from './schema.js';
import { commentVisibleTo, hiddenAtAfter, recipeVisibleTo } from './visibility.js';

interface CommentRow {
  readonly id: string;
  readonly recipeId: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly kind: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly updatedAt: Date | null;
  readonly hiddenAt: Date | null;
}

/** La base est une frontière : chaque ligne est revalidée avant de sortir du store. */
const toStoredComment = (row: CommentRow): StoredComment =>
  StoredCommentSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt?.toISOString() ?? null,
    hiddenAt: row.hiddenAt?.toISOString() ?? null,
  });

const joinedColumns = {
  id: recipeComments.id,
  recipeId: recipeComments.recipeId,
  authorId: recipeComments.authorId,
  authorName: users.name,
  kind: recipeComments.kind,
  body: recipeComments.body,
  createdAt: recipeComments.createdAt,
  updatedAt: recipeComments.updatedAt,
  hiddenAt: recipeComments.hiddenAt,
};

export function createDrizzleCommentStore(db: AppDatabase): CommentStore {
  const selectVisible = (scope: ReadScope, condition: SQL | undefined) =>
    db
      .select(joinedColumns)
      .from(recipeComments)
      .innerJoin(users, eq(users.id, recipeComments.authorId))
      .innerJoin(recipes, eq(recipes.id, recipeComments.recipeId))
      .where(and(condition, recipeVisibleTo(scope), commentVisibleTo(scope)));

  const getById = async (id: string, scope: ReadScope): Promise<StoredComment | null> => {
    const [row] = await selectVisible(scope, eq(recipeComments.id, id));
    return row ? toStoredComment(row) : null;
  };

  return {
    async page(recipeId, { after, limit }, scope) {
      const rows = await selectVisible(
        scope,
        and(
          eq(recipeComments.recipeId, recipeId),
          after === null
            ? undefined
            : sql`(${recipeComments.createdAt}, ${recipeComments.id}) < (${after.createdAt}::timestamptz, ${after.id})`,
        ),
      )
        .orderBy(desc(recipeComments.createdAt), desc(recipeComments.id))
        .limit(limit + 1);
      return toKeysetPage(rows.map(toStoredComment), limit);
    },

    // L'existence de la recette est vérifiée par l'insertion elle-même : aucune course lecture/écriture.
    async create(recipeId, author, input, at, scope) {
      const [row] = await db
        .insert(recipeComments)
        .select(
          db
            .select({
              id: sql<string>`${randomUUID()}`.as('id'),
              recipeId: recipes.id,
              authorId: sql<string>`${author.id}`.as('author_id'),
              kind: sql<string>`${input.kind}`.as('kind'),
              body: sql<string>`${input.body}`.as('body'),
              createdAt: sql<Date>`${at.toISOString()}::timestamptz`.as('created_at'),
              updatedAt: sql<Date | null>`NULL::timestamptz`.as('updated_at'),
              hiddenAt: sql<Date | null>`NULL::timestamptz`.as('hidden_at'),
            })
            .from(recipes)
            .where(and(eq(recipes.id, recipeId), recipeVisibleTo(scope))),
        )
        .returning();
      return row ? toStoredComment({ ...row, authorName: author.name }) : null;
    },

    getById,

    async update(id, { kind, body }, at) {
      const [row] = await db
        .update(recipeComments)
        .set({ kind, body, updatedAt: at })
        .where(eq(recipeComments.id, id))
        .returning({ id: recipeComments.id });
      return row ? getById(row.id, UNRESTRICTED_SCOPE) : null;
    },

    async setHidden(id, hidden) {
      const [row] = await db
        .update(recipeComments)
        .set({ hiddenAt: hiddenAtAfter(recipeComments.hiddenAt, hidden) })
        .where(eq(recipeComments.id, id))
        .returning({ id: recipeComments.id });
      return row ? getById(row.id, UNRESTRICTED_SCOPE) : null;
    },

    async listHidden(limit) {
      const rows = await selectVisible(UNRESTRICTED_SCOPE, isNotNull(recipeComments.hiddenAt))
        .orderBy(desc(recipeComments.hiddenAt), desc(recipeComments.id))
        .limit(limit);
      return rows.map(toStoredComment);
    },

    async countHidden() {
      const [row] = await db
        .select({ hidden: count() })
        .from(recipeComments)
        .where(isNotNull(recipeComments.hiddenAt));
      return row?.hidden ?? 0;
    },

    async remove(id) {
      const removed = await db
        .delete(recipeComments)
        .where(eq(recipeComments.id, id))
        .returning({ id: recipeComments.id });
      return removed.length > 0;
    },

    async clearAuthoredBy(authorId) {
      await db.delete(recipeComments).where(eq(recipeComments.authorId, authorId));
    },
  };
}
