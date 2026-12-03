import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController } from '@angular/common/http/testing';
import { type VoteTally, VoteTallySchema } from '../../../core/models/recipe-vote.model';
import {
  type CommentPage,
  CommentPageSchema,
  type RecipeComment,
  RecipeCommentSchema,
} from '../../../core/models/recipe-comment.model';

export const readVotes = (recipeId: string) => ({
  method: 'GET',
  url: `/api/recipes/${recipeId}/votes`,
});
export const castVote = (recipeId: string) => ({
  method: 'PUT',
  url: `/api/recipes/${recipeId}/vote`,
});
export const retractVote = (recipeId: string) => ({
  method: 'DELETE',
  url: `/api/recipes/${recipeId}/vote`,
});

const VOTES_READ = /^\/api\/recipes\/[^/]+\/votes$/;

export const isVotesRead = (req: HttpRequest<unknown>): boolean =>
  req.method === 'GET' && VOTES_READ.test(req.url);

export const aTally = (overrides: Partial<VoteTally> = {}): VoteTally =>
  VoteTallySchema.parse({ up: 0, down: 0, mine: null, rating: { kind: 'new' }, ...overrides });

export async function answerVotes(
  httpMock: HttpTestingController,
  tally: VoteTally = aTally(),
): Promise<void> {
  TestBed.tick();
  await Promise.resolve();
  for (const req of httpMock.match(isVotesRead)) req.flush(tally);
}

export interface CommentsRead {
  readonly recipeId: string;
  readonly cursor: string | null;
  readonly limit: string | null;
}

const COMMENTS_PATH = /^\/api\/recipes\/([^/]+)\/comments$/;

/** Lecture d'une page de commentaires, l'identifiant de recette tel qu'il figure dans l'adresse. */
export function commentsReadOf(req: HttpRequest<unknown>): CommentsRead | null {
  if (req.method !== 'GET') return null;
  const url = new URL(req.urlWithParams, 'http://localhost');
  const recipeId = COMMENTS_PATH.exec(url.pathname)?.[1];
  if (recipeId === undefined) return null;
  return {
    recipeId,
    cursor: url.searchParams.get('cursor'),
    limit: url.searchParams.get('limit'),
  };
}

export const isCommentsRead = (req: HttpRequest<unknown>): boolean => commentsReadOf(req) !== null;

export const readComments =
  (recipeId: string, cursor: string | null = null) =>
  (req: HttpRequest<unknown>): boolean => {
    const read = commentsReadOf(req);
    return read?.recipeId === recipeId && read.cursor === cursor;
  };

export const aComment = (overrides: Partial<RecipeComment> = {}): RecipeComment =>
  RecipeCommentSchema.parse({
    id: 'c-1',
    kind: 'avis',
    body: 'Délicieux, toute la famille en a repris.',
    authorName: 'Ana',
    createdAt: '2026-11-11T10:00:00.000Z',
    editedAt: null,
    canEdit: false,
    canDelete: false,
    hiddenAt: null,
    ...overrides,
  });

export const aCommentPage = (
  items: readonly RecipeComment[] = [],
  nextCursor: string | null = null,
): CommentPage => CommentPageSchema.parse({ items, nextCursor });

export async function answerComments(
  httpMock: HttpTestingController,
  page: CommentPage = aCommentPage(),
): Promise<void> {
  TestBed.tick();
  await Promise.resolve();
  for (const req of httpMock.match(isCommentsRead)) req.flush(page);
}

export const publishComment = (recipeId: string) => ({
  method: 'POST',
  url: `/api/recipes/${recipeId}/comments`,
});
export const editComment = (commentId: string) => ({
  method: 'PATCH',
  url: `/api/comments/${commentId}`,
});
export const deleteComment = (commentId: string) => ({
  method: 'DELETE',
  url: `/api/comments/${commentId}`,
});
