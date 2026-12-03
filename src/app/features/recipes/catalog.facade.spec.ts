import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { SpyLocation, provideLocationMocks } from '@angular/common/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { CatalogFacade } from './catalog.facade';
import { RecipeService } from '../../core/services/recipe.service';
import { ProfileService } from '../../core/services/profile.service';
import { DEFAULT_PROFILES } from '../../core/models/profile.model';
import { INITIAL_RECIPES } from '../../core/data/initial-recipes';
import { RecipeGateway } from './domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from './infra/http-recipe.gateway';
import { AuthGateway } from '../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../auth/infra/http-auth.gateway';
import { answerSession } from '../auth/testing/auth-page.harness';
import { FavoritesGateway } from '../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../favorites/infra/http-favorites.gateway';
import { FavoritesStore } from '../favorites/favorites.store';
import { LOCAL_FAVORITES_KEY } from '../favorites/testing/favorites-http';
import type { Recipe } from '../../core/models/recipe.model';
import { aRatedRecipe, aRecipe } from './testing/recipe.builder';
import { LIST } from './testing/write-failures';
import {
  PROFILE_CATALOGUE,
  PROFILE_CATALOGUE_FAVORITES,
  storeActiveProfile,
  storedProfileId,
} from './testing/profile-catalogue';
import { NO_CRITERIA } from './domain/catalog-filter';
import {
  ALL_THREE_CRITERIA_URL,
  CRITERIA_CATALOGUE,
  someCriteria,
} from './testing/catalog-criteria';
import { goBack } from './testing/history';

const DEMO_CATALOGUE = INITIAL_RECIPES.map((recipe) => aRecipe({ ...recipe, canEdit: false }));
const BANNER = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1600';
const HIDDEN_AT = '2026-11-13T09:30:00.000Z';

const idsOf = (recipes: readonly { readonly id: string }[]) => recipes.map((recipe) => recipe.id);

const startFacade = async (
  catalogue: readonly object[],
  localFavorites: readonly string[] = [],
) => {
  localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(localFavorites));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const facade = TestBed.inject(CatalogFacade);
  const recipes = TestBed.inject(RecipeService);
  const favorites = TestBed.inject(FavoritesStore);
  await answerSession(httpMock, null);
  TestBed.tick();
  httpMock.expectOne(LIST).flush(catalogue);
  await TestBed.inject(ApplicationRef).whenStable();
  return { httpMock, facade, recipes, favorites };
};

describe('CatalogFacade', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('devrait calculer le hero recipe', async () => {
    const { facade } = await startFacade(DEMO_CATALOGUE);

    expect(facade.heroRecipe()).not.toBeNull();
  });

  it('devrait filtrer les recettes par recherche textuelle', async () => {
    const { facade, recipes } = await startFacade(DEMO_CATALOGUE);

    recipes.setSearchQuery('Burger');
    const filtered = facade.results();
    expect(filtered.length).toBeGreaterThan(0);
    expect(
      filtered.every(
        (r) =>
          r.title.toLowerCase().includes('burger') || r.synopsis.toLowerCase().includes('burger'),
      ),
    ).toBe(true);
  });

  it('classe le Top 10 par score puis par date et le borne à dix recettes', async () => {
    const rated = Array.from({ length: 6 }, (_, index) =>
      aRatedRecipe(50 + index * 10, 5, { id: `notee-${String(50 + index * 10)}` }),
    );
    const fresh = Array.from({ length: 6 }, (_, index) =>
      aRecipe({
        id: `nouvelle-${String(index + 1)}`,
        createdAt: `2026-11-0${String(index + 1)}T10:00:00.000Z`,
      }),
    );

    const { facade } = await startFacade([...fresh, ...rated]);

    expect(idsOf(facade.top10())).toEqual([
      'notee-100',
      'notee-90',
      'notee-80',
      'notee-70',
      'notee-60',
      'notee-50',
      'nouvelle-6',
      'nouvelle-5',
      'nouvelle-4',
      'nouvelle-3',
    ]);
  });
});

describe('CatalogFacade — « Ma Liste » et recette mise en avant', () => {
  const velouteSansBanniere = aRecipe({ id: 'veloute', title: 'Velouté de potimarron' });
  const curryAvecBanniere = aRecipe({ id: 'curry', title: 'Curry de légumes', bannerUrl: BANNER });
  const tatinAvecBanniere = aRecipe({ id: 'tatin', title: 'Tarte Tatin', bannerUrl: BANNER });
  const risottoSansBanniere = aRecipe({ id: 'risotto', title: 'Risotto aux cèpes' });

  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      cas: 'le favori qui a une bannière, même s’il vient après d’autres',
      catalogue: [velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      favoris: ['tatin'],
      hero: 'tatin',
    },
    {
      cas: 'la première recette qui a une bannière quand aucun favori n’en a',
      catalogue: [velouteSansBanniere, risottoSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      favoris: ['risotto'],
      hero: 'curry',
    },
    {
      cas: 'la première recette qui a une bannière quand il n’y a aucun favori',
      catalogue: [velouteSansBanniere, curryAvecBanniere],
      favoris: [],
      hero: 'curry',
    },
    {
      cas: 'la première recette quand aucune n’a de bannière',
      catalogue: [velouteSansBanniere, risottoSansBanniere],
      favoris: ['risotto'],
      hero: 'veloute',
    },
  ])('met en avant $cas', async ({ catalogue, favoris, hero }) => {
    const { facade } = await startFacade(catalogue, favoris);

    expect(facade.heroRecipe()?.id).toBe(hero);
  });

  it('ne met rien en avant quand le catalogue est vide', async () => {
    const { facade } = await startFacade([], ['tatin']);

    expect(facade.heroRecipe()).toBeNull();
  });

  it.each([
    {
      cas: 'pas même le favori qui a une bannière',
      catalogue: [aRecipe({ ...tatinAvecBanniere, hiddenAt: HIDDEN_AT }), curryAvecBanniere],
      favoris: ['tatin'],
      hero: 'curry',
    },
    {
      cas: 'pas même la première recette qui a une bannière',
      catalogue: [
        velouteSansBanniere,
        aRecipe({ ...curryAvecBanniere, hiddenAt: HIDDEN_AT }),
        tatinAvecBanniere,
      ],
      favoris: [],
      hero: 'tatin',
    },
    {
      cas: 'pas même la première recette quand aucune n’a de bannière',
      catalogue: [aRecipe({ ...velouteSansBanniere, hiddenAt: HIDDEN_AT }), risottoSansBanniere],
      favoris: [],
      hero: 'risotto',
    },
  ])('ne met jamais une recette masquée en vitrine, $cas', async ({ catalogue, favoris, hero }) => {
    const { facade } = await startFacade(catalogue, favoris);

    expect(facade.heroRecipe()?.id).toBe(hero);
  });

  it('ne met rien en avant quand toutes les recettes sont masquées', async () => {
    const { facade } = await startFacade(
      [
        aRecipe({ ...tatinAvecBanniere, hiddenAt: HIDDEN_AT }),
        aRecipe({ ...velouteSansBanniere, hiddenAt: HIDDEN_AT }),
      ],
      ['tatin'],
    );

    expect(facade.heroRecipe()).toBeNull();
  });

  it('montre dans « Ma Liste » la recette que le visiteur vient d’ajouter', async () => {
    const { facade, recipes, favorites } = await startFacade(
      [velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      ['tatin'],
    );

    await favorites.toggle('curry');
    recipes.setActiveCategory('Ma Liste');

    expect(idsOf(facade.results())).toEqual(['curry', 'tatin']);
  });

  it('retire de « Ma Liste » la recette que le visiteur enlève', async () => {
    const { facade, recipes, favorites } = await startFacade(
      [velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      ['tatin', 'curry'],
    );

    await favorites.toggle('tatin');
    recipes.setActiveCategory('Ma Liste');

    expect(idsOf(facade.results())).toEqual(['curry']);
  });
});

describe('CatalogFacade — le profil filtre tout le catalogue', () => {
  const startAs = async (profileId: string) => {
    storeActiveProfile(profileId);
    return startFacade(PROFILE_CATALOGUE, PROFILE_CATALOGUE_FAVORITES);
  };

  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      profile: DEFAULT_PROFILES[0],
      expected: ['burger', 'cacio', 'tatin', 'mousse', 'boeuf', 'curry'],
    },
    { profile: DEFAULT_PROFILES[1], expected: ['tatin', 'mousse'] },
    { profile: DEFAULT_PROFILES[2], expected: ['cacio', 'mousse'] },
    { profile: DEFAULT_PROFILES[3], expected: ['cacio', 'curry'] },
  ])('« $profile.name » voit : $expected', async ({ profile, expected }) => {
    const { facade } = await startAs(profile.id);

    expect(idsOf(facade.visibleRecipes())).toEqual(expected);
  });

  it.each([
    { profile: DEFAULT_PROFILES[0], hero: 'boeuf' },
    { profile: DEFAULT_PROFILES[1], hero: 'tatin' },
    { profile: DEFAULT_PROFILES[2], hero: 'cacio' },
    { profile: DEFAULT_PROFILES[3], hero: 'cacio' },
  ])('met en avant « $hero » pour « $profile.name »', async ({ profile, hero }) => {
    const { facade } = await startAs(profile.id);

    expect(facade.heroRecipe()?.id).toBe(hero);
  });

  it.each([
    {
      profile: DEFAULT_PROFILES[0],
      top10: ['curry', 'mousse', 'cacio', 'boeuf', 'burger', 'tatin'],
    },
    { profile: DEFAULT_PROFILES[1], top10: ['mousse', 'tatin'] },
    { profile: DEFAULT_PROFILES[2], top10: ['mousse', 'cacio'] },
    { profile: DEFAULT_PROFILES[3], top10: ['curry', 'cacio'] },
  ])('classe le Top 10 de « $profile.name » : $top10', async ({ profile, top10 }) => {
    const { facade } = await startAs(profile.id);

    expect(idsOf(facade.top10())).toEqual(top10);
  });

  it.each([
    { profile: DEFAULT_PROFILES[0], myList: ['mousse', 'boeuf', 'curry'] },
    { profile: DEFAULT_PROFILES[1], myList: ['mousse'] },
    { profile: DEFAULT_PROFILES[2], myList: ['mousse'] },
    { profile: DEFAULT_PROFILES[3], myList: ['curry'] },
  ])('montre « Ma Liste » de « $profile.name » : $myList', async ({ profile, myList }) => {
    const { facade, recipes } = await startAs(profile.id);

    recipes.setActiveCategory('Ma Liste');

    expect(idsOf(facade.favorites())).toEqual(myList);
    expect(idsOf(facade.results())).toEqual(myList);
  });

  it.each([
    { profile: DEFAULT_PROFILES[0], found: ['burger', 'tatin', 'curry'] },
    { profile: DEFAULT_PROFILES[1], found: ['tatin'] },
    { profile: DEFAULT_PROFILES[2], found: [] },
    { profile: DEFAULT_PROFILES[3], found: ['curry'] },
  ])('trouve « maison » pour « $profile.name » : $found', async ({ profile, found }) => {
    const { facade, recipes } = await startAs(profile.id);

    recipes.setSearchQuery('maison');

    expect(idsOf(facade.results())).toEqual(found);
  });

  it.each([
    { profile: DEFAULT_PROFILES[0], tab: ['tatin', 'mousse'] },
    { profile: DEFAULT_PROFILES[1], tab: ['tatin', 'mousse'] },
    { profile: DEFAULT_PROFILES[2], tab: ['mousse'] },
    { profile: DEFAULT_PROFILES[3], tab: [] },
  ])('restreint l’onglet Desserts de « $profile.name » : $tab', async ({ profile, tab }) => {
    const { facade, recipes } = await startAs(profile.id);

    recipes.setActiveCategory('Desserts & Douceurs');

    expect(idsOf(facade.results())).toEqual(tab);
  });

  it('refiltre le catalogue dès que le profil change', async () => {
    const { facade } = await startAs(DEFAULT_PROFILES[0].id);
    const before = idsOf(facade.visibleRecipes());

    TestBed.inject(ProfileService).selectProfile(DEFAULT_PROFILES[1]);

    expect(before).toEqual(['burger', 'cacio', 'tatin', 'mousse', 'boeuf', 'curry']);
    expect(idsOf(facade.visibleRecipes())).toEqual(['tatin', 'mousse']);
    expect(facade.heroRecipe()?.id).toBe('tatin');
  });
});

const arriveAt = async (url: string): Promise<Router> => {
  const router = TestBed.inject(Router);
  await router.navigateByUrl(url);
  return router;
};

describe('CatalogFacade — critères lus depuis l’adresse', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne retient aucun critère avant la première navigation', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);

    expect(facade.criteria()).toEqual(NO_CRITERIA);
    expect(facade.activeCriteriaCount()).toBe(0);
    expect(idsOf(facade.visibleRecipes())).toEqual(idsOf(CRITERIA_CATALOGUE));
  });

  it('lit les trois critères de l’adresse et ne garde que les recettes qui les satisfont', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);

    await arriveAt(ALL_THREE_CRITERIA_URL);

    expect(facade.criteria()).toEqual(
      someCriteria({
        maxTotalMinutes: 30,
        difficulties: ['Facile', 'Moyen'],
        vegetarianOnly: true,
      }),
    );
    expect(facade.activeCriteriaCount()).toBe(3);
    expect(idsOf(facade.visibleRecipes())).toEqual(['salade', 'pepe']);
    expect(idsOf(facade.results())).toEqual(['salade', 'pepe']);
  });

  it('ignore une adresse aux critères invalides et garde tout le catalogue', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);

    await arriveAt('/?temps=25&difficulte=zz');

    expect(facade.criteria()).toEqual(NO_CRITERIA);
    expect(facade.refined()).toBe(false);
    expect(idsOf(facade.visibleRecipes())).toEqual(idsOf(CRITERIA_CATALOGUE));
  });

  it('suit chaque navigation, jusqu’au retour à une adresse sans critère', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);

    await arriveAt('/?vegetarien=1');
    const vegetarian = [idsOf(facade.visibleRecipes()), facade.activeCriteriaCount()];
    await arriveAt('/?temps=15');
    const quick = [idsOf(facade.visibleRecipes()), facade.activeCriteriaCount()];
    await arriveAt('/');

    expect(vegetarian).toEqual([['salade', 'pepe', 'gratin', 'souffle'], 1]);
    expect(quick).toEqual([['salade', 'pepe'], 1]);
    expect(facade.criteria()).toEqual(NO_CRITERIA);
    expect(idsOf(facade.visibleRecipes())).toEqual(idsOf(CRITERIA_CATALOGUE));
  });

  it('affine la vue dès qu’un critère est actif, sans onglet ni recherche', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);

    await arriveAt('/?difficulte=difficile');

    expect(facade.refined()).toBe(true);
    expect(idsOf(facade.results())).toEqual(['souffle']);
  });

  it('combine profil, critères, onglet et recherche en ET', async () => {
    const dessert: Partial<Recipe> = {
      category: 'Desserts & Douceurs',
      prepTimeMinutes: 10,
      cookTimeMinutes: 10,
      difficulty: 'Facile',
      tags: ['Végétarien'],
    };
    const catalogue = [
      aRecipe({ ...dessert, id: 'fondant', title: 'Fondant au chocolat' }),
      aRecipe({ ...dessert, id: 'hors-profil', title: 'Chocolat chaud', category: 'Tendances' }),
      aRecipe({ ...dessert, id: 'trop-long', title: 'Tarte au chocolat', cookTimeMinutes: 25 }),
      aRecipe({ ...dessert, id: 'trop-dur', title: 'Entremets au chocolat', difficulty: 'Moyen' }),
      aRecipe({ ...dessert, id: 'non-vege', title: 'Bavarois au chocolat', tags: ['Gélatine'] }),
      aRecipe({ ...dessert, id: 'hors-liste', title: 'Brownie au chocolat' }),
      aRecipe({ ...dessert, id: 'sans-mot', title: 'Panna cotta vanille' }),
    ];
    storeActiveProfile('patissier');
    const { facade, recipes } = await startFacade(catalogue, [
      'fondant',
      'hors-profil',
      'trop-long',
      'trop-dur',
      'non-vege',
      'sans-mot',
    ]);
    await arriveAt('/?temps=30&difficulte=facile&vegetarien=1');

    recipes.setActiveCategory('Ma Liste');
    recipes.setSearchQuery('chocolat');

    expect(idsOf(facade.visibleRecipes())).toEqual(['fondant', 'hors-liste', 'sans-mot']);
    expect(idsOf(facade.results())).toEqual(['fondant']);
  });

  it('efface critères, onglet et recherche sans toucher au profil', async () => {
    storeActiveProfile('kids');
    const { facade, recipes } = await startFacade(CRITERIA_CATALOGUE);
    const router = await arriveAt('/?temps=15&difficulte=difficile');
    recipes.setActiveCategory('Végétarien');
    recipes.setSearchQuery('lentilles');

    facade.resetFilters();
    await TestBed.inject(ApplicationRef).whenStable();

    expect(router.url).toBe('/');
    expect(facade.criteria()).toEqual(NO_CRITERIA);
    expect(recipes.activeCategory()).toBe('Tous');
    expect(recipes.searchQuery()).toBe('');
    expect(TestBed.inject(ProfileService).activeProfile().id).toBe('kids');
    expect(storedProfileId()).toBe('kids');
    expect(idsOf(facade.visibleRecipes())).toEqual(['salade', 'smash']);
  });

  it('ne recopie aucun paramètre étranger aux critères en réinitialisant', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    const router = await arriveAt('/?vegetarien=1&token=jeton-7f3a9c&returnUrl=%2Fcompte');
    const before = facade.criteria();

    facade.resetFilters();
    await TestBed.inject(ApplicationRef).whenStable();

    expect(before).toEqual(someCriteria({ vegetarianOnly: true }));
    expect(router.url).toBe('/');
  });
});

describe('CatalogFacade — critères écrits dans l’adresse', () => {
  const settle = (): Promise<void> => TestBed.inject(ApplicationRef).whenStable();
  const spyLocation = (): SpyLocation => {
    const location = TestBed.inject(Location);
    if (!(location instanceof SpyLocation)) throw new Error('Location doublée attendue');
    return location;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideLocationMocks()] });
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('écrit un critère en gardant les autres, sans recopier de paramètre étranger', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    const router = await arriveAt('/?vegetarien=1&token=jeton-7f3a9c&returnUrl=%2Fcompte');

    facade.updateCriteria({ maxTotalMinutes: 30 });
    await settle();

    expect(router.url).toBe('/?temps=30&vegetarien=1');
    expect(facade.criteria()).toEqual(someCriteria({ maxTotalMinutes: 30, vegetarianOnly: true }));
  });

  it('ne perd aucun de plusieurs changements enchaînés sans attendre la navigation', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    const router = await arriveAt('/');

    facade.updateCriteria({ difficulties: { Facile: true } });
    facade.updateCriteria({ difficulties: { Moyen: true } });
    facade.updateCriteria({ vegetarianOnly: true });
    await settle();

    expect(router.url).toBe('/?difficulte=facile,moyen&vegetarien=1');
  });

  it('retire de l’adresse une difficulté décochée puis un temps remis sans limite', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    const router = await arriveAt('/?temps=30&difficulte=facile,moyen');

    facade.updateCriteria({ difficulties: { Facile: false } });
    await settle();
    const withoutEasy = router.url;
    facade.updateCriteria({ maxTotalMinutes: null });
    await settle();

    expect([withoutEasy, router.url]).toEqual([
      '/?temps=30&difficulte=moyen',
      '/?difficulte=moyen',
    ]);
  });

  it('remplace l’entrée d’historique du catalogue à chaque commande', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    await arriveAt('/');
    const location = spyLocation();
    const start = location.urlChanges.length;

    facade.updateCriteria({ maxTotalMinutes: 30 });
    await settle();
    facade.updateCriteria({ vegetarianOnly: true });
    await settle();
    facade.resetCriteria();
    await settle();
    facade.updateCriteria({ difficulties: { Difficile: true } });
    await settle();
    facade.resetFilters();
    await settle();

    expect(location.urlChanges.slice(start)).toEqual([
      'replace: /?temps=30',
      'replace: /?temps=30&vegetarien=1',
      'replace: /',
      'replace: /?difficulte=difficile',
      'replace: /',
    ]);
  });

  it('ajoute une seule entrée depuis une autre page, que Retour referme', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: '', pathMatch: 'full', children: [] },
      { path: 'compte', children: [] },
    ]);
    router.setUpLocationChangeListener();
    await arriveAt('/compte');
    const location = spyLocation();
    const start = location.urlChanges.length;

    facade.updateCriteria({ maxTotalMinutes: 30 });
    await settle();
    facade.updateCriteria({ vegetarianOnly: true });
    await settle();
    const changes = location.urlChanges.slice(start);
    await goBack(router, location);
    await settle();

    expect(changes).toEqual(['/?temps=30', 'replace: /?temps=30&vegetarien=1']);
    expect(router.url).toBe('/compte');
  });

  it('Retour ramène encore à la page d’origine après deux changements enchaînés sans attendre', async () => {
    const { facade } = await startFacade(CRITERIA_CATALOGUE);
    const router = TestBed.inject(Router);
    router.resetConfig([
      { path: '', pathMatch: 'full', children: [] },
      { path: 'compte', children: [] },
    ]);
    router.setUpLocationChangeListener();
    const location = spyLocation();
    const start = location.urlChanges.length;
    await arriveAt('/compte');

    facade.updateCriteria({ maxTotalMinutes: 30 });
    facade.updateCriteria({ vegetarianOnly: true });
    await settle();
    const changes = location.urlChanges.slice(start);
    const shown = router.url;

    expect(changes).toEqual(['/compte', '/?temps=30&vegetarien=1']);
    expect(shown).toBe('/?temps=30&vegetarien=1');
    await goBack(router, location);
    await settle();
    expect(router.url).toBe('/compte');
  });

  it('réinitialise les critères seuls : onglet, recherche et profil restent', async () => {
    storeActiveProfile('kids');
    const { facade, recipes } = await startFacade(CRITERIA_CATALOGUE);
    const router = await arriveAt('/?temps=15&difficulte=difficile&vegetarien=1');
    recipes.setActiveCategory('Végétarien');
    recipes.setSearchQuery('lentilles');

    facade.resetCriteria();
    await settle();

    expect(router.url).toBe('/');
    expect(facade.criteria()).toEqual(NO_CRITERIA);
    expect(recipes.activeCategory()).toBe('Végétarien');
    expect(recipes.searchQuery()).toBe('lentilles');
    expect(TestBed.inject(ProfileService).activeProfile().id).toBe('kids');
    expect(storedProfileId()).toBe('kids');
  });
});
