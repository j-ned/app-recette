import { aHiddenComment, aHiddenRecipe } from '../testing/moderation-http';
import { toHiddenContentRow } from './hidden-content-row';

describe('toHiddenContentRow', () => {
  it('présente une recette masquée par son titre et son auteur', () => {
    const row = toHiddenContentRow(
      aHiddenRecipe({
        id: 'recette-ana',
        title: 'Soupe d’Ana',
        authorName: 'Ana Lefèvre',
        hiddenAt: '2026-11-10T08:00:00.000Z',
      }),
    );

    expect(row).toEqual({
      id: 'recette-ana',
      kind: 'recipe',
      kindLabel: 'Recette',
      label: 'Soupe d’Ana',
      authorLabel: 'Ana Lefèvre',
      hiddenOn: '10 novembre 2026',
      recipeId: 'recette-ana',
    });
  });

  it('présente une recette de démonstration, sans auteur, comme telle', () => {
    const row = toHiddenContentRow(
      aHiddenRecipe({ id: 'recette-demo', title: 'Gratin dauphinois', authorName: null }),
    );

    expect(row).toMatchObject({ authorLabel: 'Recette de démonstration' });
  });

  it('présente un commentaire masqué par son extrait, son auteur et la recette qui le porte', () => {
    const row = toHiddenContentRow(
      aHiddenComment({
        id: 'commentaire-bob',
        recipeId: 'recette-cleo',
        excerpt: 'Trop sucré à mon goût.',
        authorName: 'Bob Martin',
        hiddenAt: '2026-11-13T09:45:00.000Z',
      }),
    );

    expect(row).toEqual({
      id: 'commentaire-bob',
      kind: 'comment',
      kindLabel: 'Commentaire',
      label: 'Trop sucré à mon goût.',
      authorLabel: 'Bob Martin',
      hiddenOn: '13 novembre 2026',
      recipeId: 'recette-cleo',
    });
  });

  it.each([
    { hiddenAt: '2026-11-12T23:30:00.000Z', hiddenOn: '13 novembre 2026' },
    { hiddenAt: '2026-07-31T22:15:00.000Z', hiddenOn: '1 août 2026' },
  ])('date le masquage de $hiddenAt à l’heure de Paris : $hiddenOn', ({ hiddenAt, hiddenOn }) => {
    expect(toHiddenContentRow(aHiddenComment({ hiddenAt }))).toMatchObject({ hiddenOn });
  });
});
