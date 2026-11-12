import { and, desc, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  type CommentStore,
  type StoredComment,
  StoredCommentSchema,
  toPage,
} from '../feedback/comment-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { recipeComments, recipes, users } from './schema.js';

interface CommentRow {
  readonly id: string;
  readonly recipeId: string;
  readonly authorId: string;
  readonly authorName: string;
  readonly kind: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly updatedAt: Date | null;
}

/** La base est une frontière : chaque ligne est revalidée avant de sortir du store. */
const toStoredComment = (row: CommentRow): StoredComment =>
  StoredCommentSchema.parse({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt?.toISOString() ?? null,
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
};

export function createDrizzleCommentStore(db: AppDatabase): CommentStore {
  const getById = async (id: string): Promise<StoredComment | null> => {
    const [row] = await db
      .select(joinedColumns)
      .from(recipeComments)
      .innerJoin(users, eq(users.id, recipeComments.authorId))
      .where(eq(recipeComments.id, id));
    return row ? toStoredComment(row) : null;
  };

  return {
    async page(recipeId, { after, limit }) {
      const rows = await db
        .select(joinedColumns)
        .from(recipeComments)
        .innerJoin(users, eq(users.id, recipeComments.authorId))
        .where(
          and(
            eq(recipeComments.recipeId, recipeId),
            after === null
              ? undefined
              : sql`(${recipeComments.createdAt}, ${recipeComments.id}) < (${after.createdAt}::timestamptz, ${after.id})`,
          ),
        )
        .orderBy(desc(recipeComments.createdAt), desc(recipeComments.id))
        .limit(limit + 1);
      return toPage(rows.map(toStoredComment), limit);
    },

    // L'existence de la recette est vérifiée par l'insertion elle-même : aucune course lecture/écriture.
    async create(recipeId, author, input, at) {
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
            .where(eq(recipes.id, recipeId)),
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
      return row ? getById(row.id) : null;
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
