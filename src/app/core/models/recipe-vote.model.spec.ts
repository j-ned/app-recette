import { VoteTallySchema } from './recipe-vote.model';

describe('VoteTallySchema (compteurs de votes servis par l’API)', () => {
  it.each([
    { up: 0, down: 0, mine: null },
    { up: 12, down: 3, mine: 1 },
    { up: 0, down: 1, mine: -1 },
  ])('accepte les compteurs %o', (tally) => {
    expect(VoteTallySchema.parse(tally)).toEqual(tally);
  });

  it.each([
    ['un compteur négatif', { up: -1, down: 0, mine: null }],
    ['un compteur décimal', { up: 1.5, down: 0, mine: null }],
    ['un compteur en chaîne', { up: '2', down: 0, mine: null }],
    ['un vote personnel nul', { up: 0, down: 0, mine: 0 }],
    ['un vote personnel absent', { up: 0, down: 0 }],
  ])('refuse %s', (_case, tally) => {
    expect(VoteTallySchema.safeParse(tally).success).toBe(false);
  });
});
