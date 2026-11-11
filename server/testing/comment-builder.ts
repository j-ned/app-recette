import {
  type CreateCommentInput,
  CreateCommentSchema,
} from '../../src/app/core/models/recipe-comment.model.js';

export const aCommentInput = (overrides: Partial<CreateCommentInput> = {}): CreateCommentInput =>
  CreateCommentSchema.parse({
    kind: 'avis',
    body: 'Délicieux, toute la famille en a repris.',
    ...overrides,
  });
