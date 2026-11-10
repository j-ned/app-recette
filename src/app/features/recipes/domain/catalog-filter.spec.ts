import { DEFAULT_PROFILES } from '../../../core/models/profile.model';
import { aRecipe } from '../testing/recipe.builder';
import {
  NO_CRITERIA,
  PROFILE_FILTERS,
  catalogPredicate,
  matchesSearch,
  matchesTab,
  totalMinutes,
} from './catalog-filter';

const idsOf = (recipes: readonly { readonly id: string }[]) => recipes.map((recipe) => recipe.id);

describe('totalMinutes', () => {
  it('additionne la préparation et la cuisson', () => {
    expect(totalMinutes(aRecipe({ prepTimeMinutes: 12, cookTimeMinutes: 9 }))).toBe(21);
  });
});

describe('NO_CRITERIA', () => {
  it('ne pose aucune contrainte de temps, de difficulté ni de régime', () => {
    expect(NO_CRITERIA).toEqual({
      maxTotalMinutes: null,
      difficulties: { Facile: false, Moyen: false, Difficile: false },
      vegetarianOnly: false,
    });
  });
});

describe('PROFILE_FILTERS', () => {
  it('ne filtre pas pour Chef de Famille', () => {
    expect(PROFILE_FILTERS['chef-family']).toBeNull();
  });
});

describe('catalogPredicate — profil seul', () => {
  const catalogue = [
    aRecipe({
      id: 'tatin',
      category: 'Desserts & Douceurs',
      prepTimeMinutes: 15,
      cookTimeMinutes: 30,
      difficulty: 'Moyen',
    }),
    aRecipe({
      id: 'mousse',
      category: 'Desserts & Douceurs',
      prepTimeMinutes: 20,
      cookTimeMinutes: 0,
      difficulty: 'Facile',
    }),
    aRecipe({
      id: 'pates-20',
      category: 'Express (<20m)',
      prepTimeMinutes: 5,
      cookTimeMinutes: 15,
      difficulty: 'Moyen',
    }),
    aRecipe({
      id: 'pates-21',
      category: 'Express (<20m)',
      prepTimeMinutes: 6,
      cookTimeMinutes: 15,
      difficulty: 'Facile',
    }),
    aRecipe({
      id: 'crumble-tendance',
      category: 'Tendances',
      prepTimeMinutes: 30,
      cookTimeMinutes: 30,
      difficulty: 'Difficile',
      tags: ['Desserts & Douceurs'],
    }),
  ];

  it.each([
    {
      profile: DEFAULT_PROFILES[0],
      expected: ['tatin', 'mousse', 'pates-20', 'pates-21', 'crumble-tendance'],
    },
    { profile: DEFAULT_PROFILES[1], expected: ['tatin', 'mousse'] },
    { profile: DEFAULT_PROFILES[2], expected: ['mousse', 'pates-20'] },
    { profile: DEFAULT_PROFILES[3], expected: ['mousse', 'pates-21'] },
  ])('garde pour « $profile.name » : $expected', ({ profile, expected }) => {
    expect(idsOf(catalogue.filter(catalogPredicate(profile.id, NO_CRITERIA)))).toEqual(expected);
  });

  it.each([
    { prep: 20, cook: 0, kept: true },
    { prep: 10, cook: 10, kept: true },
    { prep: 0, cook: 21, kept: false },
    { prep: 11, cook: 10, kept: false },
  ])('Cuisine Express garde une recette de $prep + $cook min : $kept', ({ prep, cook, kept }) => {
    const recipe = aRecipe({
      category: 'Express (<20m)',
      prepTimeMinutes: prep,
      cookTimeMinutes: cook,
    });

    expect(catalogPredicate('express-runner', NO_CRITERIA)(recipe)).toBe(kept);
  });

  it.each([
    { difficulty: 'Facile', kept: true },
    { difficulty: 'Moyen', kept: false },
    { difficulty: 'Difficile', kept: false },
  ] as const)('Les Petits Chefs garde une recette $difficulty : $kept', ({ difficulty, kept }) => {
    expect(catalogPredicate('kids', NO_CRITERIA)(aRecipe({ difficulty }))).toBe(kept);
  });
});

describe('matchesTab', () => {
  const catalogue = [
    aRecipe({ id: 'tatin', category: 'Desserts & Douceurs' }),
    aRecipe({ id: 'curry', category: 'Végétarien' }),
    aRecipe({ id: 'mousse', category: 'Desserts & Douceurs' }),
  ];
  const favorites: ReadonlySet<string> = new Set(['curry', 'mousse']);

  it.each([
    { tab: 'Tous', expected: ['tatin', 'curry', 'mousse'] },
    { tab: 'Ma Liste', expected: ['curry', 'mousse'] },
    { tab: 'Desserts & Douceurs', expected: ['tatin', 'mousse'] },
    { tab: 'Saveurs du Monde', expected: [] },
  ])('garde pour l’onglet « $tab » : $expected', ({ tab, expected }) => {
    expect(idsOf(catalogue.filter(matchesTab(tab, favorites)))).toEqual(expected);
  });
});

describe('matchesSearch', () => {
  const recipe = aRecipe({
    title: 'Smash Burger',
    synopsis: 'Pain brioché et cheddar affiné.',
    category: 'Tendances',
    tags: ['Street food'],
    ingredients: [{ name: 'Oignon rouge', amount: '1' }],
  });

  it.each([
    { field: 'aucun mot', query: '', kept: true },
    { field: 'des espaces seuls', query: '   ', kept: true },
    { field: 'le titre, sans casse ni espaces autour', query: '  BURGER ', kept: true },
    { field: 'le synopsis', query: 'cheddar', kept: true },
    { field: 'la catégorie', query: 'tendance', kept: true },
    { field: 'un tag', query: 'street', kept: true },
    { field: 'un ingrédient', query: 'oignon', kept: true },
    { field: 'aucun champ', query: 'tiramisu', kept: false },
  ])('trouve la recette par $field : $kept', ({ query, kept }) => {
    expect(matchesSearch(query)(recipe)).toBe(kept);
  });
});
