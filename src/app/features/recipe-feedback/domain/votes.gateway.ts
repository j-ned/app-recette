import type { Observable } from 'rxjs';
import type { VoteTally, VoteValue } from '../../../core/models/recipe-vote.model';

export abstract class VotesGateway {
  abstract tally(recipeId: string): Observable<VoteTally>;
  abstract cast(recipeId: string, value: VoteValue): Observable<VoteTally>;
  abstract retract(recipeId: string): Observable<VoteTally>;
}
