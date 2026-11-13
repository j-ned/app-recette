import { describe, expect, it } from 'vitest';
import { aStoredComment } from '../testing/comment-builder.js';
import { aStoredRecipe } from '../testing/recipe-builder.js';
import { excerptOf, mergeHiddenPage } from './hidden-content.js';

const hiddenAtMinute = (minute: number) =>
  new Date(Date.UTC(2026, 10, 13, 9, minute, 0)).toISOString();

const hiddenRecipe = (id: string, minute: number) =>
  aStoredRecipe({ id, hiddenAt: hiddenAtMinute(minute) });

const hiddenComment = (id: string, minute: number) =>
  aStoredComment({ id, hiddenAt: hiddenAtMinute(minute) });

describe('excerptOf', () => {
  it.each([
    ['un texte court', 'Trop sucré à mon goût.', 'Trop sucré à mon goût.'],
    ['un texte de 120 caractères exactement', 'a'.repeat(120), 'a'.repeat(120)],
    ['un texte de 121 caractères, coupé à 120', `${'a'.repeat(119)}bc`, `${'a'.repeat(119)}b…`],
    ['des émojis, sans en couper un en deux', '🍰'.repeat(130), `${'🍰'.repeat(120)}…`],
    [
      'des espaces et retours à la ligne consécutifs, réduits à un',
      'Trop   sucré\n\n\tmais bon',
      'Trop sucré mais bon',
    ],
    [
      'un texte qui ne dépasse 120 caractères qu’avant la réduction des espaces',
      `${'mot   '.repeat(29)}fin`,
      `${'mot '.repeat(29)}fin`,
    ],
  ])('rend %s', (_case, body, expected) => {
    expect(excerptOf(body)).toBe(expected);
  });
});

describe('mergeHiddenPage', () => {
  const recipes = [hiddenRecipe('recette-b', 4), hiddenRecipe('recette-a', 1)];
  const comments = [
    hiddenComment('commentaire-c', 5),
    hiddenComment('commentaire-b', 3),
    hiddenComment('commentaire-a', 2),
  ];

  it('classe recettes et commentaires du plus récent au plus ancien masquage', () => {
    expect(mergeHiddenPage(recipes, comments, { offset: 0, limit: 20 })).toEqual([
      { kind: 'comment', comment: comments[0] },
      { kind: 'recipe', recipe: recipes[0] },
      { kind: 'comment', comment: comments[1] },
      { kind: 'comment', comment: comments[2] },
      { kind: 'recipe', recipe: recipes[1] },
    ]);
  });

  it('place les recettes avant les commentaires masqués au même instant, puis par identifiant décroissant', () => {
    const sameInstantRecipes = [hiddenRecipe('recette-b', 7), hiddenRecipe('recette-a', 7)];
    const sameInstantComments = [
      hiddenComment('commentaire-z', 7),
      hiddenComment('commentaire-y', 7),
    ];

    expect(
      mergeHiddenPage(sameInstantRecipes, sameInstantComments, { offset: 0, limit: 20 }),
    ).toEqual([
      { kind: 'recipe', recipe: sameInstantRecipes[0] },
      { kind: 'recipe', recipe: sameInstantRecipes[1] },
      { kind: 'comment', comment: sameInstantComments[0] },
      { kind: 'comment', comment: sameInstantComments[1] },
    ]);
  });

  it('découpe la deuxième page', () => {
    expect(mergeHiddenPage(recipes, comments, { offset: 2, limit: 2 })).toEqual([
      { kind: 'comment', comment: comments[1] },
      { kind: 'comment', comment: comments[2] },
    ]);
  });

  it('rend une dernière page incomplète', () => {
    expect(mergeHiddenPage(recipes, comments, { offset: 4, limit: 2 })).toEqual([
      { kind: 'recipe', recipe: recipes[1] },
    ]);
  });

  it('rend une page vide au-delà du dernier contenu', () => {
    expect(mergeHiddenPage(recipes, comments, { offset: 20, limit: 20 })).toEqual([]);
  });
});
