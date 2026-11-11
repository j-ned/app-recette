import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CommentKindSchema,
  type CreateCommentInput,
} from '../../src/app/core/models/recipe-comment.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import type { RecipeStore } from '../store.js';
import type { CommentCursor } from './comment-cursor.js';

export const StoredCommentSchema = z
  .object({
    id: z.string().min(1),
    recipeId: z.string().min(1),
    authorId: UserIdSchema,
    authorName: z.string(),
    kind: CommentKindSchema,
    body: z.string(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .readonly();

export type StoredComment = z.infer<typeof StoredCommentSchema>;

export type CommentAuthor = Readonly<{ id: UserId; name: string }>;

type CommentPageRequest = Readonly<{ after: CommentCursor | null; limit: number }>;

type StoredCommentPage = Readonly<{
  items: readonly StoredComment[];
  /** Position du dernier commentaire rendu ; `null` quand il n'y a pas de suite. */
  next: CommentCursor | null;
}>;

export interface CommentStore {
  /** Du plus récent au plus ancien, départagés par identifiant décroissant. */
  page(recipeId: string, request: CommentPageRequest): Promise<StoredCommentPage>;
  /** `null` si la recette n'existe pas : rien n'est enregistré. */
  create(
    recipeId: string,
    author: CommentAuthor,
    input: CreateCommentInput,
    at: Date,
  ): Promise<StoredComment | null>;
}

/** Coupe une lecture de `limit + 1` lignes en page et position de suite. */
export function toPage(rows: readonly StoredComment[], limit: number): StoredCommentPage {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    next: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}

const newestFirst = (a: StoredComment, b: StoredComment): number => {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
};

const isBefore = (comment: StoredComment, after: CommentCursor): boolean =>
  comment.createdAt < after.createdAt ||
  (comment.createdAt === after.createdAt && comment.id < after.id);

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryCommentStore(recipes: RecipeStore): CommentStore {
  let comments: readonly StoredComment[] = [];

  return {
    async page(recipeId, { after, limit }) {
      // Pas de clé étrangère en mémoire : une recette supprimée n'a plus aucun commentaire.
      if (!(await recipes.getById(recipeId))) return { items: [], next: null };
      const rows = comments
        .filter((comment) => comment.recipeId === recipeId)
        .filter((comment) => after === null || isBefore(comment, after))
        .sort(newestFirst)
        .slice(0, limit + 1);
      return toPage(rows, limit);
    },

    async create(recipeId, author, input, at) {
      if (!(await recipes.getById(recipeId))) return null;
      const created: StoredComment = {
        id: randomUUID(),
        recipeId,
        authorId: author.id,
        authorName: author.name,
        kind: input.kind,
        body: input.body,
        createdAt: at.toISOString(),
        updatedAt: null,
      };
      comments = [...comments, created];
      return created;
    },
  };
}
