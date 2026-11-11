import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import { VotesGateway } from '../domain/votes.gateway';
import {
  type VoteTally,
  VoteTallySchema,
  type VoteValue,
} from '../../../core/models/recipe-vote.model';

@Injectable({ providedIn: 'root' })
export class HttpVotesGateway implements VotesGateway {
  private readonly http = inject(HttpClient);

  tally(recipeId: string): Observable<VoteTally> {
    return this.http.get<unknown>(`${recipeUrl(recipeId)}/votes`).pipe(map(tallyOf));
  }

  cast(recipeId: string, value: VoteValue): Observable<VoteTally> {
    return this.http.put<unknown>(`${recipeUrl(recipeId)}/vote`, { value }).pipe(map(tallyOf));
  }

  retract(recipeId: string): Observable<VoteTally> {
    return this.http.delete<unknown>(`${recipeUrl(recipeId)}/vote`).pipe(map(tallyOf));
  }
}

const recipeUrl = (recipeId: string): string => `/api/recipes/${encodeURIComponent(recipeId)}`;

const tallyOf = (body: unknown): VoteTally => VoteTallySchema.parse(body);
