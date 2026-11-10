import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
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
import { aRecipe } from './testing/recipe.builder';
import { LIST } from './testing/write-failures';
import {
  PROFILE_CATALOGUE,
  PROFILE_CATALOGUE_FAVORITES,
  storeActiveProfile,
} from './testing/profile-catalogue';

const DEMO_CATALOGUE = INITIAL_RECIPES.map((recipe) => ({ ...recipe, canEdit: false }));
const BANNER = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1600';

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

  it('classe le Top 10 par affinité décroissante et le borne à dix recettes', async () => {
    const catalogue = Array.from({ length: 12 }, (_, index) =>
      aRecipe({ id: `r-${String(index)}`, matchPercentage: 60 + ((index * 7) % 12) }),
    );

    const { facade } = await startFacade(catalogue);

    expect(facade.top10().map((recipe) => recipe.matchPercentage)).toEqual([
      71, 70, 69, 68, 67, 66, 65, 64, 63, 62,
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
      top10: ['burger', 'boeuf', 'cacio', 'tatin', 'curry', 'mousse'],
    },
    { profile: DEFAULT_PROFILES[1], top10: ['tatin', 'mousse'] },
    { profile: DEFAULT_PROFILES[2], top10: ['cacio', 'mousse'] },
    { profile: DEFAULT_PROFILES[3], top10: ['cacio', 'curry'] },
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
