import type { VoteValue } from '../../../core/models/recipe-vote.model';
import { aTally } from '../testing/feedback-http';
import { nextVote, withVote } from './vote-tally';

describe('nextVote', () => {
  it.each<{ mine: VoteValue | null; clicked: VoteValue; next: VoteValue | null }>([
    { mine: null, clicked: 1, next: 1 },
    { mine: null, clicked: -1, next: -1 },
    { mine: 1, clicked: 1, next: null },
    { mine: 1, clicked: -1, next: -1 },
    { mine: -1, clicked: -1, next: null },
    { mine: -1, clicked: 1, next: 1 },
  ])(
    'rend $next quand le vote est $mine et que le pouce $clicked est cliqué',
    ({ mine, clicked, next }) => {
      expect(nextVote(mine, clicked)).toBe(next);
    },
  );
});

describe('withVote', () => {
  it.each<{
    mine: VoteValue | null;
    next: VoteValue | null;
    up: number;
    down: number;
  }>([
    { mine: null, next: null, up: 4, down: 2 },
    { mine: null, next: 1, up: 5, down: 2 },
    { mine: null, next: -1, up: 4, down: 3 },
    { mine: 1, next: null, up: 3, down: 2 },
    { mine: 1, next: 1, up: 4, down: 2 },
    { mine: 1, next: -1, up: 3, down: 3 },
    { mine: -1, next: null, up: 4, down: 1 },
    { mine: -1, next: 1, up: 5, down: 1 },
    { mine: -1, next: -1, up: 4, down: 2 },
  ])(
    'recompte 4 pouces levés et 2 baissés quand le vote passe de $mine à $next',
    ({ mine, next, up, down }) => {
      expect(withVote(aTally({ up: 4, down: 2, mine }), next)).toEqual(
        aTally({ up, down, mine: next }),
      );
    },
  );

  it.each<{ mine: VoteValue; next: VoteValue | null; up: number; down: number }>([
    { mine: 1, next: null, up: 0, down: 0 },
    { mine: -1, next: 1, up: 1, down: 0 },
  ])(
    'ne descend jamais sous zéro quand le vote $mine n’est pas compté ($next)',
    ({ mine, next, up, down }) => {
      expect(withVote(aTally({ up: 0, down: 0, mine }), next)).toEqual(
        aTally({ up, down, mine: next }),
      );
    },
  );

  it('garde tel quel le score servi, sans le recalculer depuis les compteurs', () => {
    const rating = { kind: 'rated', percent: 80, votes: 5 } as const;

    expect(withVote(aTally({ up: 4, down: 1, mine: null, rating }), 1)).toEqual({
      up: 5,
      down: 1,
      mine: 1,
      rating,
    });
  });

  it('laisse « nouvelle » une recette dont le vote optimiste atteint 5 votes', () => {
    expect(withVote(aTally({ up: 3, down: 1, mine: null }), 1)).toEqual(
      aTally({ up: 4, down: 1, mine: 1, rating: { kind: 'new' } }),
    );
  });
});
