import { DEFAULT_PROFILES } from '../../../core/models/profile.model';
import { aRecipe } from '../testing/recipe.builder';
import { someCriteria } from '../testing/catalog-criteria';
import {
  NO_CRITERIA,
  PROFILE_FILTERS,
  activeCriteriaCount,
  catalogPredicate,
  isVegetarian,
  matchesCriteria,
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

  const accented = aRecipe({
    title: 'Crêpes à la Crème',
    synopsis: 'Des flocons d’avoine pour le goûter.',
    category: 'Desserts & Douceurs',
    tags: ['Végétarien'],
    ingredients: [{ name: 'Œufs frais', amount: '3' }],
  });

  it.each([
    { field: 'le titre, requête sans accents', query: 'creme' },
    { field: 'le titre, requête en capitales accentuées', query: 'CRÊPES' },
    { field: 'le synopsis, apostrophe droite contre typographique', query: "d'avoine" },
    { field: 'la catégorie, sans accents', query: 'douceurs' },
    { field: 'un tag, sans accents', query: 'vegetarien' },
    { field: 'un ingrédient, ligature tapée en deux lettres', query: 'oeufs' },
  ])('trouve la recette accentuée par $field', ({ query }) => {
    expect(matchesSearch(query)(accented)).toBe(true);
  });

  it('ne trouve pas une recette accentuée par un mot absent', () => {
    expect(matchesSearch('chocolat')(accented)).toBe(false);
  });
});

describe('isVegetarian', () => {
  it('reconnaît une recette de catégorie Végétarien, sans tag', () => {
    expect(isVegetarian(aRecipe({ category: 'Végétarien', tags: [] }))).toBe(true);
  });

  it.each([
    { tag: 'Végétarien' },
    { tag: 'végétarien' },
    { tag: 'VÉGÉTARIEN' },
    { tag: 'vegetarien' },
    { tag: 've\u0301ge\u0301tarien' },
    { tag: 'vegan' },
    { tag: 'Vegan' },
    { tag: 'VEGAN' },
    { tag: 'végétalien' },
    { tag: 'Végétalien' },
    { tag: 'VEGETALIEN' },
  ])('reconnaît le tag « $tag » hors catégorie Végétarien', ({ tag }) => {
    expect(isVegetarian(aRecipe({ category: 'Tendances', tags: ['Rapide', tag] }))).toBe(true);
  });

  it.each([
    { cas: 'sans tag', tags: [] },
    { cas: 'avec des tags sans rapport', tags: ['Rapide', 'Fait maison'] },
    { cas: 'avec un tag qui ne fait que contenir le mot', tags: ['non végétarien'] },
    { cas: 'avec un tag abrégé', tags: ['Végé'] },
  ])('écarte une recette d’une autre catégorie $cas', ({ tags }) => {
    expect(isVegetarian(aRecipe({ category: 'Classiques & Terroir', tags }))).toBe(false);
  });
});

describe('matchesCriteria', () => {
  const catalogue = [
    aRecipe({
      id: 'salade',
      category: 'Végétarien',
      prepTimeMinutes: 10,
      cookTimeMinutes: 0,
      difficulty: 'Facile',
      tags: [],
    }),
    aRecipe({
      id: 'gratin',
      category: 'Classiques & Terroir',
      prepTimeMinutes: 20,
      cookTimeMinutes: 25,
      difficulty: 'Moyen',
      tags: ['Vegan'],
    }),
    aRecipe({
      id: 'boeuf',
      category: 'Classiques & Terroir',
      prepTimeMinutes: 30,
      cookTimeMinutes: 180,
      difficulty: 'Difficile',
      tags: ['Mijoté'],
    }),
    aRecipe({
      id: 'burger',
      category: 'Tendances',
      prepTimeMinutes: 15,
      cookTimeMinutes: 10,
      difficulty: 'Facile',
      tags: [],
    }),
  ];

  it.each([
    {
      cas: 'aucun critère',
      criteria: NO_CRITERIA,
      expected: ['salade', 'gratin', 'boeuf', 'burger'],
    },
    {
      cas: 'un temps de 30 min',
      criteria: someCriteria({ maxTotalMinutes: 30 }),
      expected: ['salade', 'burger'],
    },
    {
      cas: 'la difficulté Facile',
      criteria: someCriteria({ difficulties: ['Facile'] }),
      expected: ['salade', 'burger'],
    },
    {
      cas: 'les difficultés Moyen et Difficile',
      criteria: someCriteria({ difficulties: ['Moyen', 'Difficile'] }),
      expected: ['gratin', 'boeuf'],
    },
    {
      cas: 'les trois difficultés',
      criteria: someCriteria({ difficulties: ['Facile', 'Moyen', 'Difficile'] }),
      expected: ['salade', 'gratin', 'boeuf', 'burger'],
    },
    {
      cas: 'végétarien uniquement',
      criteria: someCriteria({ vegetarianOnly: true }),
      expected: ['salade', 'gratin'],
    },
    {
      cas: 'un temps de 45 min et la difficulté Moyen',
      criteria: someCriteria({ maxTotalMinutes: 45, difficulties: ['Moyen'] }),
      expected: ['gratin'],
    },
    {
      cas: 'un temps de 15 min, Facile et végétarien',
      criteria: someCriteria({
        maxTotalMinutes: 15,
        difficulties: ['Facile'],
        vegetarianOnly: true,
      }),
      expected: ['salade'],
    },
  ])('garde pour $cas : $expected', ({ criteria, expected }) => {
    expect(idsOf(catalogue.filter(matchesCriteria(criteria)))).toEqual(expected);
  });

  it.each([
    { limit: 15, total: 15, kept: true },
    { limit: 15, total: 16, kept: false },
    { limit: 30, total: 30, kept: true },
    { limit: 30, total: 31, kept: false },
    { limit: 45, total: 45, kept: true },
    { limit: 45, total: 46, kept: false },
    { limit: 60, total: 60, kept: true },
    { limit: 60, total: 61, kept: false },
  ] as const)(
    'garde une recette de $total min sous la limite de $limit min : $kept',
    ({ limit, total, kept }) => {
      const recipe = aRecipe({ prepTimeMinutes: total - 1, cookTimeMinutes: 1 });

      expect(matchesCriteria(someCriteria({ maxTotalMinutes: limit }))(recipe)).toBe(kept);
    },
  );
});

describe('catalogPredicate — profil et critères', () => {
  it('combine le profil et les critères en ET', () => {
    const catalogue = [
      aRecipe({ id: 'cacio', difficulty: 'Facile', prepTimeMinutes: 5, cookTimeMinutes: 10 }),
      aRecipe({ id: 'curry', difficulty: 'Facile', prepTimeMinutes: 15, cookTimeMinutes: 25 }),
      aRecipe({ id: 'pates', difficulty: 'Moyen', prepTimeMinutes: 5, cookTimeMinutes: 10 }),
    ];

    expect(
      idsOf(catalogue.filter(catalogPredicate('kids', someCriteria({ maxTotalMinutes: 15 })))),
    ).toEqual(['cacio']);
  });

  it('applique les critères pour Chef de Famille', () => {
    const catalogue = [
      aRecipe({ id: 'salade', category: 'Végétarien' }),
      aRecipe({ id: 'burger', category: 'Tendances', tags: [] }),
    ];

    expect(
      idsOf(
        catalogue.filter(catalogPredicate('chef-family', someCriteria({ vegetarianOnly: true }))),
      ),
    ).toEqual(['salade']);
  });
});

describe('activeCriteriaCount', () => {
  it.each([
    { cas: 'aucun critère', criteria: NO_CRITERIA, count: 0 },
    { cas: 'le temps seul', criteria: someCriteria({ maxTotalMinutes: 60 }), count: 1 },
    { cas: 'une difficulté', criteria: someCriteria({ difficulties: ['Moyen'] }), count: 1 },
    {
      cas: 'deux difficultés',
      criteria: someCriteria({ difficulties: ['Facile', 'Moyen'] }),
      count: 1,
    },
    { cas: '« végétarien » seul', criteria: someCriteria({ vegetarianOnly: true }), count: 1 },
    {
      cas: 'le temps et deux difficultés',
      criteria: someCriteria({ maxTotalMinutes: 30, difficulties: ['Facile', 'Moyen'] }),
      count: 2,
    },
    {
      cas: 'une difficulté et « végétarien »',
      criteria: someCriteria({ difficulties: ['Difficile'], vegetarianOnly: true }),
      count: 2,
    },
    {
      cas: 'les trois critères',
      criteria: someCriteria({
        maxTotalMinutes: 15,
        difficulties: ['Facile', 'Moyen', 'Difficile'],
        vegetarianOnly: true,
      }),
      count: 3,
    },
  ])('compte $count critère(s) pour $cas', ({ criteria, count }) => {
    expect(activeCriteriaCount(criteria)).toBe(count);
  });
});
