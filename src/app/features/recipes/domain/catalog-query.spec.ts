import type { RecipeDifficulty } from '../../../core/models/recipe.model';
import { someCriteria } from '../testing/catalog-criteria';
import { NO_CRITERIA } from './catalog-filter';
import {
  DIFFICULTY_SLUGS,
  isCatalogueUrl,
  parseCatalogQuery,
  serializeCatalogQuery,
} from './catalog-query';

describe('parseCatalogQuery', () => {
  it.each([
    { cas: 'null', query: null },
    { cas: 'undefined', query: undefined },
    { cas: 'une chaîne', query: 'temps=30' },
    { cas: 'un nombre', query: 30 },
    { cas: 'un tableau', query: ['temps', '30'] },
    { cas: 'un objet vide', query: {} },
  ])('ne retient aucun critère pour $cas', ({ query }) => {
    expect(parseCatalogQuery(query)).toEqual(NO_CRITERIA);
  });

  it.each([
    { temps: '15', expected: 15 },
    { temps: '30', expected: 30 },
    { temps: '45', expected: 45 },
    { temps: '60', expected: 60 },
  ] as const)('lit le temps total maximal « $temps »', ({ temps, expected }) => {
    expect(parseCatalogQuery({ temps })).toEqual(someCriteria({ maxTotalMinutes: expected }));
  });

  it.each([
    { cas: 'une durée hors liste', temps: '25' },
    { cas: 'zéro', temps: '0' },
    { cas: 'une chaîne vide', temps: '' },
    { cas: 'un texte', temps: 'rapide' },
    { cas: 'une durée entourée d’espaces', temps: ' 30 ' },
    { cas: 'un paramètre répété', temps: ['15', '30'] },
  ])('ignore le temps pour $cas', ({ temps }) => {
    expect(parseCatalogQuery({ temps })).toEqual(NO_CRITERIA);
  });

  it.each([
    { difficulte: 'facile', expected: ['Facile'] },
    { difficulte: 'moyen', expected: ['Moyen'] },
    { difficulte: 'difficile', expected: ['Difficile'] },
    { difficulte: 'facile,moyen', expected: ['Facile', 'Moyen'] },
    { difficulte: 'difficile,facile', expected: ['Facile', 'Difficile'] },
    { difficulte: 'facile,moyen,difficile', expected: ['Facile', 'Moyen', 'Difficile'] },
    { difficulte: 'facile,zz', expected: ['Facile'] },
    { difficulte: 'facile,facile', expected: ['Facile'] },
    { difficulte: 'moyen,,', expected: ['Moyen'] },
  ] satisfies readonly { difficulte: string; expected: readonly RecipeDifficulty[] }[])(
    'lit les difficultés « $difficulte » : $expected',
    ({ difficulte, expected }) => {
      expect(parseCatalogQuery({ difficulte })).toEqual(someCriteria({ difficulties: expected }));
    },
  );

  it.each([
    { cas: 'une difficulté inconnue', difficulte: 'zz' },
    { cas: 'une chaîne vide', difficulte: '' },
    { cas: 'des virgules seules', difficulte: ',,' },
    { cas: 'un libellé en majuscule initiale', difficulte: 'Facile' },
    { cas: 'un libellé en capitales', difficulte: 'FACILE,MOYEN' },
    { cas: 'un paramètre répété', difficulte: ['facile', 'moyen'] },
  ])('ignore les difficultés pour $cas', ({ difficulte }) => {
    expect(parseCatalogQuery({ difficulte })).toEqual(NO_CRITERIA);
  });

  it('lit « végétarien uniquement » sur la valeur 1', () => {
    expect(parseCatalogQuery({ vegetarien: '1' })).toEqual(someCriteria({ vegetarianOnly: true }));
  });

  it.each([
    { vegetarien: '0' },
    { vegetarien: 'true' },
    { vegetarien: 'oui' },
    { vegetarien: '' },
    { vegetarien: ['1', '1'] },
  ])('ignore « végétarien » pour la valeur $vegetarien', ({ vegetarien }) => {
    expect(parseCatalogQuery({ vegetarien })).toEqual(NO_CRITERIA);
  });

  it('lit les trois critères ensemble', () => {
    expect(parseCatalogQuery({ temps: '30', difficulte: 'facile,moyen', vegetarien: '1' })).toEqual(
      someCriteria({
        maxTotalMinutes: 30,
        difficulties: ['Facile', 'Moyen'],
        vegetarianOnly: true,
      }),
    );
  });

  it.each([
    {
      cas: 'un temps invalide',
      query: { temps: '25', difficulte: 'moyen', vegetarien: '1' },
      expected: someCriteria({ difficulties: ['Moyen'], vegetarianOnly: true }),
    },
    {
      cas: 'des difficultés invalides',
      query: { temps: '45', difficulte: 'zz', vegetarien: '1' },
      expected: someCriteria({ maxTotalMinutes: 45, vegetarianOnly: true }),
    },
    {
      cas: 'un « végétarien » invalide',
      query: { temps: '15', difficulte: 'difficile', vegetarien: 'oui' },
      expected: someCriteria({ maxTotalMinutes: 15, difficulties: ['Difficile'] }),
    },
  ])('garde les autres clés malgré $cas', ({ query, expected }) => {
    expect(parseCatalogQuery(query)).toEqual(expected);
  });

  it('ignore les paramètres étrangers aux critères', () => {
    expect(
      parseCatalogQuery({
        token: 'jeton-7f3a9c',
        returnUrl: '/compte',
        tri: 'recent',
        temps: '60',
      }),
    ).toEqual(someCriteria({ maxTotalMinutes: 60 }));
  });
});

describe('DIFFICULTY_SLUGS', () => {
  it('associe chaque difficulté à son jeton d’adresse', () => {
    expect(DIFFICULTY_SLUGS).toEqual({ Facile: 'facile', Moyen: 'moyen', Difficile: 'difficile' });
  });
});

describe('serializeCatalogQuery', () => {
  it('n’écrit aucune clé sans critère', () => {
    expect(serializeCatalogQuery(NO_CRITERIA)).toEqual({});
  });

  it('écrit les trois critères', () => {
    expect(
      serializeCatalogQuery(
        someCriteria({
          maxTotalMinutes: 30,
          difficulties: ['Facile', 'Moyen'],
          vegetarianOnly: true,
        }),
      ),
    ).toEqual({ temps: '30', difficulte: 'facile,moyen', vegetarien: '1' });
  });

  it('écrit les difficultés dans l’ordre Facile, Moyen, Difficile', () => {
    expect(serializeCatalogQuery(someCriteria({ difficulties: ['Difficile', 'Facile'] }))).toEqual({
      difficulte: 'facile,difficile',
    });
  });

  it.each([
    {
      cas: 'le temps seul',
      criteria: someCriteria({ maxTotalMinutes: 15 }),
      expected: { temps: '15' },
    },
    {
      cas: 'une difficulté seule',
      criteria: someCriteria({ difficulties: ['Moyen'] }),
      expected: { difficulte: 'moyen' },
    },
    {
      cas: '« végétarien » seul',
      criteria: someCriteria({ vegetarianOnly: true }),
      expected: { vegetarien: '1' },
    },
  ])('omet les clés absentes pour $cas', ({ criteria, expected }) => {
    expect(serializeCatalogQuery(criteria)).toEqual(expected);
  });

  const TIMES = [null, 15, 30, 45, 60] as const;
  const DIFFICULTY_SETS: readonly (readonly RecipeDifficulty[])[] = [
    [],
    ['Facile'],
    ['Moyen'],
    ['Difficile'],
    ['Facile', 'Moyen'],
    ['Facile', 'Difficile'],
    ['Moyen', 'Difficile'],
    ['Facile', 'Moyen', 'Difficile'],
  ];
  const ROUND_TRIPS = TIMES.flatMap((maxTotalMinutes) =>
    DIFFICULTY_SETS.flatMap((difficulties) =>
      [false, true].map((vegetarianOnly) => ({
        label: `temps ${String(maxTotalMinutes)}, difficultés [${difficulties.join(', ')}], végétarien ${String(vegetarianOnly)}`,
        criteria: someCriteria({ maxTotalMinutes, difficulties, vegetarianOnly }),
      })),
    ),
  );

  it.each(ROUND_TRIPS)('rend les mêmes critères une fois relus : $label', ({ criteria }) => {
    expect(parseCatalogQuery(serializeCatalogQuery(criteria))).toEqual(criteria);
  });

  it('ne produit jamais de valeur vide', () => {
    expect(
      ROUND_TRIPS.flatMap(({ criteria }) => Object.values(serializeCatalogQuery(criteria))).filter(
        (value) => value === '',
      ),
    ).toEqual([]);
  });
});

describe('isCatalogueUrl', () => {
  it.each([
    { url: '/', expected: true },
    { url: '/?temps=30', expected: true },
    { url: '/?temps=30&difficulte=facile#haut', expected: true },
    { url: '/#haut', expected: true },
    { url: '/compte', expected: false },
    { url: '/compte?temps=30', expected: false },
    { url: '/recettes/nouvelle', expected: false },
    { url: '/reinitialiser-mot-de-passe?token=jeton-7f3a9c', expected: false },
    { url: '/connexion#/', expected: false },
  ])('reconnaît « $url » comme catalogue : $expected', ({ url, expected }) => {
    expect(isCatalogueUrl(url)).toBe(expected);
  });
});
