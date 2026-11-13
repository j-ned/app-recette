import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  CommentKindSchema,
  type CreateCommentInput,
  type UpdateCommentInput,
} from '../../src/app/core/models/recipe-comment.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import { newestHiddenFirst } from '../moderation/hidden-content.js';
import {
  type Hiding,
  isVisibleTo,
  type ReadScope,
  UNRESTRICTED_SCOPE,
} from '../moderation/read-scope.js';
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
    hiddenAt: z.iso.datetime().nullable(),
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
  /**
   * Du plus récent au plus ancien, départagés par identifiant décroissant ; page vide si la recette
   * n'est pas visible dans `scope`.
   */
  page(recipeId: string, request: CommentPageRequest, scope: ReadScope): Promise<StoredCommentPage>;
  /** `null` si la recette n'existe pas ou n'est pas visible dans `scope` : rien n'est enregistré. */
  create(
    recipeId: string,
    author: CommentAuthor,
    input: CreateCommentInput,
    at: Date,
    scope: ReadScope,
  ): Promise<StoredComment | null>;
  /** `null` pour un commentaire inconnu, ou invisible dans `scope` (lui ou sa recette). */
  getById(id: string, scope: ReadScope): Promise<StoredComment | null>;
  /** `null` pour un commentaire inconnu. */
  setHidden(id: string, hidden: Hiding): Promise<StoredComment | null>;
  /** Commentaires masqués de toutes les recettes, masquées comprises, du plus récent au plus ancien masquage. */
  listHidden(limit: number): Promise<readonly StoredComment[]>;
  countHidden(): Promise<number>;
  /** `updatedAt` reçoit `at` ; `null` pour un commentaire inconnu. */
  update(id: string, patch: UpdateCommentInput, at: Date): Promise<StoredComment | null>;
  /** `false` si le commentaire n'existait pas. */
  remove(id: string): Promise<boolean>;
  /** Efface tous les commentaires écrits par ce compte ; sans effet s'il n'en a aucun. */
  clearAuthoredBy(authorId: UserId): Promise<void>;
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

  const isVisibleToReader = (scope: ReadScope, comment: StoredComment) =>
    isVisibleTo(scope, { hiddenAt: comment.hiddenAt, authorId: comment.authorId });

  // Pas de clé étrangère en mémoire : le commentaire d'une recette supprimée n'existe plus.
  const getById = async (id: string, scope: ReadScope): Promise<StoredComment | null> => {
    const found = comments.find((comment) => comment.id === id);
    return found &&
      isVisibleToReader(scope, found) &&
      (await recipes.getById(found.recipeId, scope))
      ? found
      : null;
  };

  const replace = async (
    id: string,
    change: (current: StoredComment) => StoredComment,
  ): Promise<StoredComment | null> => {
    const current = await getById(id, UNRESTRICTED_SCOPE);
    if (!current) return null;
    const updated = change(current);
    comments = comments.map((comment) => (comment.id === id ? updated : comment));
    return updated;
  };

  const hiddenComments = async (): Promise<StoredComment[]> => {
    const kept = await Promise.all(
      comments
        .filter((comment) => comment.hiddenAt !== null)
        .map((comment) => getById(comment.id, UNRESTRICTED_SCOPE)),
    );
    return kept.filter((comment) => comment !== null);
  };

  return {
    async page(recipeId, { after, limit }, scope) {
      if (!(await recipes.getById(recipeId, scope))) return { items: [], next: null };
      const rows = comments
        .filter((comment) => comment.recipeId === recipeId && isVisibleToReader(scope, comment))
        .filter((comment) => after === null || isBefore(comment, after))
        .sort(newestFirst)
        .slice(0, limit + 1);
      return toPage(rows, limit);
    },

    async create(recipeId, author, input, at, scope) {
      if (!(await recipes.getById(recipeId, scope))) return null;
      const created: StoredComment = {
        id: randomUUID(),
        recipeId,
        authorId: author.id,
        authorName: author.name,
        kind: input.kind,
        body: input.body,
        createdAt: at.toISOString(),
        updatedAt: null,
        hiddenAt: null,
      };
      comments = [...comments, created];
      return created;
    },

    getById,

    update(id, patch, at) {
      return replace(id, (current) => ({
        ...current,
        kind: patch.kind ?? current.kind,
        body: patch.body ?? current.body,
        updatedAt: at.toISOString(),
      }));
    },

    setHidden(id, hidden) {
      return replace(id, (current) => ({
        ...current,
        hiddenAt: hidden === null ? null : (current.hiddenAt ?? hidden.at.toISOString()),
      }));
    },

    async listHidden(limit) {
      return (await hiddenComments()).sort(newestHiddenFirst).slice(0, limit);
    },

    async countHidden() {
      return (await hiddenComments()).length;
    },

    async remove(id) {
      if (!(await getById(id, UNRESTRICTED_SCOPE))) return false;
      comments = comments.filter((comment) => comment.id !== id);
      return true;
    },

    clearAuthoredBy(authorId) {
      comments = comments.filter((comment) => comment.authorId !== authorId);
      return Promise.resolve();
    },
  };
}
