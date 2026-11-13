import {
  type CreateCommentInput,
  CreateCommentSchema,
} from '../../src/app/core/models/recipe-comment.model.js';
import { type StoredComment, StoredCommentSchema } from '../feedback/comment-store.js';

export const aCommentInput = (overrides: Partial<CreateCommentInput> = {}): CreateCommentInput =>
  CreateCommentSchema.parse({
    kind: 'avis',
    body: 'Délicieux, toute la famille en a repris.',
    ...overrides,
  });

export const aStoredComment = (overrides: Partial<StoredComment> = {}): StoredComment =>
  StoredCommentSchema.parse({
    id: 'commentaire-stocke',
    recipeId: 'recette-stockee',
    authorId: 'user-ana',
    authorName: 'Ana',
    kind: 'avis',
    body: 'Délicieux, toute la famille en a repris.',
    createdAt: '2026-11-11T10:00:00.000Z',
    updatedAt: null,
    hiddenAt: null,
    ...overrides,
  });
