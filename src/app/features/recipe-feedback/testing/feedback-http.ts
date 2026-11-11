import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import type { HttpTestingController } from '@angular/common/http/testing';
import { type VoteTally, VoteTallySchema } from '../../../core/models/recipe-vote.model';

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
  VoteTallySchema.parse({ up: 0, down: 0, mine: null, ...overrides });

export async function answerVotes(
  httpMock: HttpTestingController,
  tally: VoteTally = aTally(),
): Promise<void> {
  TestBed.tick();
  await Promise.resolve();
  for (const req of httpMock.match(isVotesRead)) req.flush(tally);
}
