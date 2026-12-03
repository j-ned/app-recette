import { RecipeRatingSchema } from './recipe-rating.model';

describe('RecipeRatingSchema (score « Recommandé » servi par l’API)', () => {
  it.each([
    { kind: 'new' },
    { kind: 'rated', percent: 80, votes: 5 },
    { kind: 'rated', percent: 0, votes: 5 },
    { kind: 'rated', percent: 100, votes: 1000 },
  ])('accepte le score %o', (rating) => {
    expect(RecipeRatingSchema.parse(rating)).toEqual(rating);
  });

  it('ne garde aucun pourcentage ni aucun compte pour une recette nouvelle', () => {
    expect(RecipeRatingSchema.parse({ kind: 'new', percent: 98, votes: 3 })).toEqual({
      kind: 'new',
    });
  });

  it.each([
    ['un pourcentage sous 5 votes', { kind: 'rated', percent: 80, votes: 4 }],
    ['un pourcentage au-delà de 100', { kind: 'rated', percent: 101, votes: 5 }],
    ['un pourcentage négatif', { kind: 'rated', percent: -1, votes: 5 }],
    ['un pourcentage décimal', { kind: 'rated', percent: 80.5, votes: 5 }],
    ['un nombre de votes décimal', { kind: 'rated', percent: 80, votes: 5.5 }],
    ['un pourcentage sans nombre de votes', { kind: 'rated', percent: 80 }],
    ['un nombre de votes sans pourcentage', { kind: 'rated', votes: 5 }],
    ['un pourcentage en chaîne', { kind: 'rated', percent: '80', votes: 5 }],
    ['une sorte de score inconnue', { kind: 'trending', percent: 80, votes: 5 }],
    ['un pourcentage seul, sans sorte de score', { percent: 98 }],
    ['un score absent', undefined],
    ['un score nul', null],
  ])('refuse %s', (_case, rating) => {
    expect(RecipeRatingSchema.safeParse(rating).success).toBe(false);
  });
});
