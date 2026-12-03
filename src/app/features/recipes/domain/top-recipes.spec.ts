import type { Recipe } from '../../../core/models/recipe.model';
import { aRatedRecipe, aRecipe } from '../testing/recipe.builder';
import { topRecipes } from './top-recipes';

const OLDEST = '2026-11-01T10:00:00.000Z';
const MIDDLE = '2026-11-02T10:00:00.000Z';
const NEWEST = '2026-11-03T10:00:00.000Z';
const UNREADABLE = 'hier soir';

const idsOf = (recipes: readonly Recipe[]) => recipes.map((recipe) => recipe.id);

describe('topRecipes', () => {
  it.each([
    {
      rule: 'le pourcentage le plus haut d’abord, comparé en nombre',
      recipes: [
        aRatedRecipe(9, 10, { id: 'neuf' }),
        aRatedRecipe(100, 10, { id: 'cent' }),
        aRatedRecipe(80, 10, { id: 'quatre-vingts' }),
      ],
      expected: ['cent', 'quatre-vingts', 'neuf'],
    },
    {
      rule: 'le pourcentage avant le nombre de votes',
      recipes: [
        aRatedRecipe(98, 50, { id: 'populaire' }),
        aRatedRecipe(100, 5, { id: 'parfaite' }),
      ],
      expected: ['parfaite', 'populaire'],
    },
    {
      rule: 'à pourcentage égal, le plus de votes d’abord, même sur une recette plus ancienne',
      recipes: [
        aRatedRecipe(80, 5, { id: 'cinq', createdAt: NEWEST }),
        aRatedRecipe(80, 100, { id: 'cent', createdAt: OLDEST }),
        aRatedRecipe(80, 20, { id: 'vingt', createdAt: MIDDLE }),
      ],
      expected: ['cent', 'vingt', 'cinq'],
    },
    {
      rule: 'à pourcentage et votes égaux, la plus récente d’abord',
      recipes: [
        aRatedRecipe(80, 5, { id: 'c', createdAt: OLDEST }),
        aRatedRecipe(80, 5, { id: 'a', createdAt: NEWEST }),
        aRatedRecipe(80, 5, { id: 'b', createdAt: MIDDLE }),
      ],
      expected: ['a', 'b', 'c'],
    },
    {
      rule: 'à pourcentage, votes et date égaux, l’identifiant décroissant',
      recipes: [
        aRatedRecipe(80, 5, { id: 'b' }),
        aRatedRecipe(80, 5, { id: 'a' }),
        aRatedRecipe(80, 5, { id: 'c' }),
      ],
      expected: ['c', 'b', 'a'],
    },
    {
      rule: 'une recette notée, même à 0 %, avant une « Nouveau » plus récente',
      recipes: [
        aRecipe({ id: 'nouvelle', createdAt: NEWEST }),
        aRatedRecipe(0, 5, { id: 'mal-notee', createdAt: OLDEST }),
      ],
      expected: ['mal-notee', 'nouvelle'],
    },
    {
      rule: 'les « Nouveau » de la plus récente à la plus ancienne',
      recipes: [
        aRecipe({ id: 'b', createdAt: MIDDLE }),
        aRecipe({ id: 'c', createdAt: OLDEST }),
        aRecipe({ id: 'a', createdAt: NEWEST }),
      ],
      expected: ['a', 'b', 'c'],
    },
    {
      rule: 'les « Nouveau » de même date par identifiant décroissant',
      recipes: [aRecipe({ id: 'b' }), aRecipe({ id: 'a' }), aRecipe({ id: 'c' })],
      expected: ['c', 'b', 'a'],
    },
    {
      rule: 'l’instant réel de création, quel que soit le fuseau écrit',
      recipes: [
        aRecipe({ id: 'huit-heures-utc', createdAt: '2026-11-07T10:00:00+02:00' }),
        aRecipe({ id: 'neuf-heures-utc', createdAt: '2026-11-07T09:00:00.000Z' }),
      ],
      expected: ['neuf-heures-utc', 'huit-heures-utc'],
    },
    {
      rule: 'les « Nouveau » à date illisible en dernier, entre elles par identifiant décroissant',
      recipes: [
        aRecipe({ id: 'y', createdAt: UNREADABLE }),
        aRecipe({ id: 'b', createdAt: OLDEST }),
        aRecipe({ id: 'z', createdAt: UNREADABLE }),
        aRecipe({ id: 'a', createdAt: NEWEST }),
      ],
      expected: ['a', 'b', 'z', 'y'],
    },
    {
      rule: 'une recette notée à date illisible après ses égales datées, avant les « Nouveau »',
      recipes: [
        aRecipe({ id: 'nouvelle', createdAt: NEWEST }),
        aRatedRecipe(80, 5, { id: 'z', createdAt: UNREADABLE }),
        aRatedRecipe(80, 5, { id: 'a', createdAt: OLDEST }),
      ],
      expected: ['a', 'z', 'nouvelle'],
    },
  ])('classe $rule', ({ recipes, expected }) => {
    expect(idsOf(topRecipes(recipes, 10))).toEqual(expected);
  });

  describe('quel que soit l’ordre d’entrée', () => {
    const first = aRatedRecipe(100, 5, { id: 'premiere' });
    const second = aRatedRecipe(80, 20, { id: 'deuxieme' });
    const third = aRatedRecipe(80, 5, { id: 'troisieme-b' });
    const fourth = aRatedRecipe(80, 5, { id: 'quatrieme-a' });
    const fifth = aRecipe({ id: 'cinquieme', createdAt: NEWEST });
    const sixth = aRecipe({ id: 'sixieme', createdAt: OLDEST });
    const seventh = aRecipe({ id: 'septieme', createdAt: UNREADABLE });

    it.each([
      { order: 'déjà classé', recipes: [first, second, third, fourth, fifth, sixth, seventh] },
      { order: 'inversé', recipes: [seventh, sixth, fifth, fourth, third, second, first] },
      { order: 'entrelacé', recipes: [fourth, seventh, first, fifth, third, sixth, second] },
      {
        order: 'illisible au milieu',
        recipes: [sixth, third, fifth, seventh, second, first, fourth],
      },
    ])('rend le même classement depuis un catalogue $order', ({ recipes }) => {
      expect(idsOf(topRecipes(recipes, 10))).toEqual([
        'premiere',
        'deuxieme',
        'troisieme-b',
        'quatrieme-a',
        'cinquieme',
        'sixieme',
        'septieme',
      ]);
    });
  });

  it('ne garde que les premières du classement, pas les premières du catalogue', () => {
    const recipes = [
      aRecipe({ id: 'nouvelle' }),
      aRatedRecipe(60, 5, { id: 'soixante' }),
      aRatedRecipe(90, 5, { id: 'quatre-vingt-dix' }),
    ];

    expect(idsOf(topRecipes(recipes, 2))).toEqual(['quatre-vingt-dix', 'soixante']);
  });

  it('laisse le catalogue reçu dans son ordre', () => {
    const recipes = [aRecipe({ id: 'nouvelle' }), aRatedRecipe(80, 5, { id: 'notee' })];

    const top = topRecipes(recipes, 10);

    expect({ top: idsOf(top), catalogue: idsOf(recipes) }).toEqual({
      top: ['notee', 'nouvelle'],
      catalogue: ['nouvelle', 'notee'],
    });
  });

  it('rend un classement vide pour un catalogue vide', () => {
    expect(topRecipes([], 10)).toEqual([]);
  });
});
