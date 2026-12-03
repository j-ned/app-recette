import { describe, expect, it } from 'vitest';
import { ratingOf } from './recipe-rating.js';

describe('ratingOf (score « Recommandé » tiré des votes)', () => {
  it.each([
    { up: 0, down: 0 },
    { up: 4, down: 0 },
    { up: 2, down: 2 },
    { up: 0, down: 4 },
    { up: 3, down: 1 },
  ])('rend « nouvelle » sous 5 votes ($up pour, $down contre)', (counts) => {
    expect(ratingOf(counts)).toEqual({ kind: 'new' });
  });

  it.each([
    { up: 4, down: 1, percent: 80, votes: 5 },
    { up: 5, down: 0, percent: 100, votes: 5 },
    { up: 0, down: 5, percent: 0, votes: 5 },
    { up: 3, down: 2, percent: 60, votes: 5 },
    { up: 1, down: 7, percent: 13, votes: 8 },
    { up: 3, down: 5, percent: 38, votes: 8 },
    { up: 1, down: 5, percent: 17, votes: 6 },
    { up: 2, down: 4, percent: 33, votes: 6 },
    { up: 7, down: 9, percent: 44, votes: 16 },
    { up: 99, down: 1, percent: 99, votes: 100 },
  ])(
    'rend $percent % sur $votes votes ($up pour, $down contre), arrondi à l’entier le plus proche',
    ({ up, down, percent, votes }) => {
      expect(ratingOf({ up, down })).toEqual({ kind: 'rated', percent, votes });
    },
  );

  it('bascule au cinquième vote : 4 votes sans score, 5 votes avec score', () => {
    expect([ratingOf({ up: 4, down: 0 }), ratingOf({ up: 4, down: 1 })]).toEqual([
      { kind: 'new' },
      { kind: 'rated', percent: 80, votes: 5 },
    ]);
  });
});
