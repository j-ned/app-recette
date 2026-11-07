import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import CatalogPage from './catalog-page';
import { RecipeService } from '../../../core/services/recipe.service';
import { INITIAL_RECIPES } from '../../../core/data/initial-recipes';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../infra/http-recipe.gateway';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { type Reply, answerSession, networkFailure } from '../../auth/testing/auth-page.harness';
import { aRecipe } from '../testing/recipe.builder';
import { LEGACY_CUSTOM_RECIPES_KEY } from '../testing/browser-storage';
import { LIST, WRITE_FAILURES, type WriteFailure } from '../testing/write-failures';
import axe from 'axe-core';
import { sessionExpiredInterceptor } from '../../auth/infra/session-expired.interceptor';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { FavoritesGateway } from '../../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../favorites/infra/http-favorites.gateway';
import {
  LOCAL_FAVORITES_KEY,
  addFavorite,
  answerAccountFavorites,
  favoriteButtonName,
  storedFavoriteIds,
} from '../../favorites/testing/favorites-http';

const SERVED = [aRecipe({ id: 'r-1', title: 'Risotto aux cèpes du serveur' })];

const flushList =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

const openCatalog = async (
  firstAnswer: Reply,
  sessionBody: object | null = null,
  accountFavorites: readonly string[] = [],
) => {
  const { fixture } = await render(CatalogPage, {
    providers: [
      provideRouter([]),
      provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const answerList = async (reply: Reply) => {
    TestBed.tick();
    reply(httpMock.expectOne(LIST));
    await answerAccountFavorites(httpMock, accountFavorites);
    await fixture.whenStable();
  };
  await answerSession(httpMock, sessionBody);
  await answerList(firstAnswer);
  const root = fixture.nativeElement as HTMLElement;
  const shownTitles = (titles: readonly string[]) =>
    titles.filter((title) => within(root).queryAllByText(title).length > 0);
  return { view: within(root), answerList, shownTitles, fixture, httpMock };
};

const DEMO_TITLES = INITIAL_RECIPES.map((recipe) => recipe.title);

describe('CatalogPage — catalogue indisponible', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      LEGACY_CUSTOM_RECIPES_KEY,
      JSON.stringify([aRecipe({ id: 'recette-locale', title: 'Recette restée en local' })]),
    );
  });

  afterEach(() => {
    localStorage.clear();
  });

  it.each(WRITE_FAILURES.filter(({ status }) => status === 0 || status >= 500))(
    'affiche l’état d’erreur sans catalogue de démonstration après $label',
    async ({ reply }: WriteFailure) => {
      const { view, shownTitles } = await openCatalog(reply);

      expect(view.getByRole('heading', { level: 1, name: 'Catalogue indisponible' })).toBeTruthy();
      expect(
        view.getByText(
          'Les recettes n’ont pas pu être chargées. Réessayez dans quelques instants.',
        ),
      ).toBeTruthy();
      expect(shownTitles(DEMO_TITLES)).toEqual([]);
      expect(view.queryAllByText('Recette restée en local')).toEqual([]);
    },
  );

  it('affiche l’état d’erreur, sans données partielles, pour une réponse non conforme', async () => {
    const { view } = await openCatalog(
      flushList([...SERVED, { id: 'r-2', title: 'Recette tronquée' }]),
    );

    expect(view.getByRole('heading', { level: 1, name: 'Catalogue indisponible' })).toBeTruthy();
    expect(view.queryAllByText('Risotto aux cèpes du serveur')).toEqual([]);
    expect(view.queryAllByText('Recette tronquée')).toEqual([]);
  });

  it('recharge le catalogue quand le visiteur clique « Réessayer »', async () => {
    const { view, answerList } = await openCatalog(networkFailure);

    await userEvent.click(view.getByRole('button', { name: 'Réessayer' }));
    await answerList(flushList(SERVED));

    expect(
      view.getByRole('heading', { level: 1, name: 'Risotto aux cèpes du serveur' }),
    ).toBeTruthy();
    expect(view.queryByRole('heading', { name: 'Catalogue indisponible' })).toBeNull();
  });

  it('garde le focus sur « Réessayer », occupé et sans double requête, pendant le rechargement', async () => {
    const { view, answerList } = await openCatalog(networkFailure);
    const retry = view.getByRole('button', { name: 'Réessayer' });

    await userEvent.click(retry);
    await userEvent.click(retry);
    TestBed.tick();

    expect(view.queryByRole('button', { name: 'Réessayer' })).toBe(retry);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(retry);
    await answerList(flushList(SERVED));
  });

  it('affiche le catalogue quand le rechargement réussit après « Réessayer »', async () => {
    const { view, answerList } = await openCatalog(networkFailure);
    const retry = view.getByRole('button', { name: 'Réessayer' });

    await userEvent.click(retry);
    TestBed.tick();
    const busyRetry = view.queryByRole('button', { name: 'Réessayer' });
    await answerList(flushList(SERVED));

    expect(busyRetry).toBe(retry);
    expect(
      view.getByRole('heading', { level: 1, name: 'Risotto aux cèpes du serveur' }),
    ).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Réessayer' })).toBeNull();
  });

  it('reste sur l’état d’erreur avec le focus sur « Réessayer » quand le rechargement échoue', async () => {
    const { view, answerList } = await openCatalog(networkFailure);
    const retry = view.getByRole('button', { name: 'Réessayer' });

    await userEvent.click(retry);
    await answerList(networkFailure);

    const after = view.getByRole('button', { name: 'Réessayer' });
    expect(view.getByRole('heading', { level: 1, name: 'Catalogue indisponible' })).toBeTruthy();
    expect(document.activeElement).toBe(after);
    expect(after.getAttribute('aria-busy')).not.toBe('true');
    expect(after.hasAttribute('disabled')).toBe(false);
  });
});

describe('CatalogPage — recherche sans résultat', () => {
  it('propose d’enregistrer une recette par un lien vers la fenêtre d’ajout', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));

    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();

    const link = view.getByRole('link', { name: '+ Enregistrer cette recette' });
    expect(link.getAttribute('href')).toBe('/recettes/nouvelle');
  });
});

describe('CatalogPage — boutons « Ma liste »', () => {
  const BANNER = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1600';
  const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
  const TATIN = aRecipe({
    id: 'tatin',
    title: 'Tarte Tatin',
    category: 'Desserts & Douceurs',
    bannerUrl: BANNER,
  });
  const CURRY = aRecipe({ id: 'curry', title: 'Curry de légumes', category: 'Saveurs du Monde' });
  const MY_LIST = /^Ma Liste \(Vos Recettes Favorites\)/;

  type View = Awaited<ReturnType<typeof openCatalog>>['view'];
  const pressedStates = (view: View, title: string) =>
    view
      .getAllByRole('button', { name: favoriteButtonName(title) })
      .map((button) => button.getAttribute('aria-pressed'));
  const heroButtonOf = (view: View, title: string): HTMLElement => {
    const button = view.getAllByRole('button', { name: favoriteButtonName(title) }).at(0);
    if (button === undefined) throw new Error(`Aucun bouton « Ma liste » pour ${title}`);
    return button;
  };

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('ajoute la recette du héros à « Ma Liste » et toutes ses cartes l’indiquent', async () => {
    const { view, fixture, httpMock } = await openCatalog(flushList([TATIN, CURRY]));
    const before = pressedStates(view, 'Tarte Tatin');

    await userEvent.click(heroButtonOf(view, 'Tarte Tatin'));
    await fixture.whenStable();

    expect(before).toEqual(['false', 'false', 'false']);
    expect(pressedStates(view, 'Tarte Tatin')).toEqual(['true', 'true', 'true', 'true']);
    expect(pressedStates(view, 'Curry de légumes')).toEqual(['false', 'false']);
    expect(view.getByRole('heading', { level: 2, name: MY_LIST })).toBeTruthy();
    expect(storedFavoriteIds()).toEqual(['tatin']);
    httpMock.verify();
  });

  it('retire la recette de « Ma Liste » depuis une carte et toutes ses cartes l’indiquent', async () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(['tatin', 'curry']));
    const { view, fixture, httpMock } = await openCatalog(flushList([TATIN, CURRY]));
    const lastCurryButton = view
      .getAllByRole('button', { name: favoriteButtonName('Curry de légumes') })
      .at(-1);
    if (lastCurryButton === undefined) throw new Error('Aucune carte « Curry de légumes »');

    await userEvent.click(lastCurryButton);
    await fixture.whenStable();

    expect(pressedStates(view, 'Curry de légumes')).toEqual(['false', 'false']);
    expect(pressedStates(view, 'Tarte Tatin')).toEqual(['true', 'true', 'true', 'true']);
    expect(storedFavoriteIds()).toEqual(['tatin']);
    httpMock.verify();
  });

  it('montre les favoris du compte et annule l’ajout que le serveur refuse', async () => {
    const { view, httpMock } = await openCatalog(flushList([TATIN, CURRY]), aSessionBody(), [
      'curry',
    ]);
    const curryShown = pressedStates(view, 'Curry de légumes');

    await userEvent.click(heroButtonOf(view, 'Tarte Tatin'));
    TestBed.tick();
    const tatinWhilePending = pressedStates(view, 'Tarte Tatin');
    (await vi.waitFor(() => httpMock.expectOne(addFavorite('tatin')))).flush(
      { type: 'about:blank', title: 'Erreur interne', status: 500 },
      { status: 500, statusText: 'Erreur' },
    );

    expect(curryShown).toEqual(['true', 'true', 'true']);
    expect(tatinWhilePending).toEqual(['true', 'true', 'true', 'true']);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(pressedStates(view, 'Tarte Tatin')).toEqual(['false', 'false', 'false']);
    });
    expect(TestBed.inject(NotificationStore).current()).toEqual({
      kind: 'error',
      text: 'Le service est indisponible. Réessayez plus tard.',
    });
    expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
  });

  it('ne présente aucune violation axe avec des favoris affichés', async () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(['tatin']));
    const { fixture } = await openCatalog(flushList([TATIN, CURRY]));

    const results = await axe.run(fixture.nativeElement as HTMLElement, {
      runOnly: { type: 'tag', values: WCAG_22_AA },
      // jsdom ne calcule pas le contraste : vérifié au navigateur (cf. `## Verify`).
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
