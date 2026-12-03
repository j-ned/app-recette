import { VoteTallySchema } from './recipe-vote.model';

const NEW = { kind: 'new' } as const;

describe('VoteTallySchema (compteurs de votes servis par l’API)', () => {
  it.each([
    { up: 0, down: 0, mine: null, rating: NEW },
    { up: 12, down: 3, mine: 1, rating: { kind: 'rated', percent: 80, votes: 15 } },
    { up: 0, down: 1, mine: -1, rating: NEW },
  ])('accepte les compteurs %o', (tally) => {
    expect(VoteTallySchema.parse(tally)).toEqual(tally);
  });

  it.each([
    ['un compteur négatif', { up: -1, down: 0, mine: null, rating: NEW }],
    ['un compteur décimal', { up: 1.5, down: 0, mine: null, rating: NEW }],
    ['un compteur en chaîne', { up: '2', down: 0, mine: null, rating: NEW }],
    ['un vote personnel nul', { up: 0, down: 0, mine: 0, rating: NEW }],
    ['un vote personnel absent', { up: 0, down: 0, rating: NEW }],
    ['un score absent', { up: 0, down: 0, mine: null }],
    ['un score illisible', { up: 5, down: 0, mine: null, rating: { kind: 'rated', percent: 100 } }],
  ])('refuse %s', (_case, tally) => {
    expect(VoteTallySchema.safeParse(tally).success).toBe(false);
  });
});
