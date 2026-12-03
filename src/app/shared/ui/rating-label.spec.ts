import { ratingLabel } from './rating-label';

describe('ratingLabel', () => {
  it('étiquette « Nouveau » une recette qui n’a pas assez de votes, avec un complément lu', () => {
    expect(ratingLabel({ kind: 'new' })).toEqual({
      kind: 'new',
      text: 'Nouveau',
      hint: 'pas encore assez de votes',
    });
  });

  it.each([
    { percent: 80, votes: 5, text: '80% Recommandé' },
    { percent: 0, votes: 5, text: '0% Recommandé' },
    { percent: 100, votes: 12, text: '100% Recommandé' },
    { percent: 13, votes: 8, text: '13% Recommandé' },
  ])(
    'étiquette « $text » une recette notée $percent % sur $votes votes',
    ({ percent, votes, text }) => {
      expect(ratingLabel({ kind: 'rated', percent, votes })).toEqual({
        kind: 'rated',
        text,
        hint: null,
      });
    },
  );

  it('n’affiche pas le nombre de votes d’une recette notée', () => {
    expect([
      ratingLabel({ kind: 'rated', percent: 80, votes: 5 }),
      ratingLabel({ kind: 'rated', percent: 80, votes: 500 }),
    ]).toEqual([
      { kind: 'rated', text: '80% Recommandé', hint: null },
      { kind: 'rated', text: '80% Recommandé', hint: null },
    ]);
  });
});
