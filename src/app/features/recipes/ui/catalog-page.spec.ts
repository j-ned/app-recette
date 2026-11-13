import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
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
import { LIST, WRITE_FAILURES, type WriteFailure, deletion } from '../testing/write-failures';
import { SessionStore } from '../../auth/session.store';
import axe from 'axe-core';
import { sessionExpiredInterceptor } from '../../auth/infra/session-expired.interceptor';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import { FavoritesGateway } from '../../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../favorites/infra/http-favorites.gateway';
import {
  LOCAL_FAVORITES_KEY,
  addFavorite,
  answerAccountFavorites,
  favoriteButtonName,
  storedFavoriteIds,
} from '../../favorites/testing/favorites-http';
import {
  BOEUF,
  BURGER,
  CACIO,
  PROFILE_CATALOGUE,
  PROFILE_CATALOGUE_FAVORITES,
  storeActiveProfile,
  storedProfileId,
} from '../testing/profile-catalogue';
import { ProfileService } from '../../../core/services/profile.service';
import { DEFAULT_PROFILES } from '../../../core/models/profile.model';
import { ALL_THREE_CRITERIA_URL, CRITERIA_CATALOGUE } from '../testing/catalog-criteria';
import { hiddenBadgesIn } from '../../../shared/ui/testing/hidden-badges';

const SERVED = [aRecipe({ id: 'r-1', title: 'Risotto aux cèpes du serveur' })];

const flushList =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

const mountCatalog = async (accountFavorites: readonly string[] = []) => {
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
  const root = fixture.nativeElement as HTMLElement;
  const shownTitles = (titles: readonly string[]) =>
    titles.filter((title) => within(root).queryAllByText(title).length > 0);
  return { view: within(root), root, answerList, shownTitles, fixture, httpMock };
};

const openCatalog = async (
  firstAnswer: Reply,
  sessionBody: object | null = null,
  accountFavorites: readonly string[] = [],
) => {
  const mounted = await mountCatalog(accountFavorites);
  await answerSession(mounted.httpMock, sessionBody);
  await mounted.answerList(firstAnswer);
  return mounted;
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
    expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([
      {
        kind: 'error',
        text: 'Le service est indisponible. Réessayez plus tard.',
      },
    ]);
    expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
  });

  it('ne présente aucune violation axe avec des favoris affichés', async () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(['tatin']));
    const { fixture } = await openCatalog(flushList([TATIN, CURRY]));

    const results = await axe.run(fixture.nativeElement as HTMLElement, {
      runOnly: { type: 'tag', values: WCAG_22_AA },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

const EMPTY_TITLE = 'Le catalogue attend sa première recette';
const EMPTY_INVITATION =
  'Personne n’a encore publié de recette. Partagez la vôtre pour ouvrir le catalogue.';
const LOADING_STATUS = 'Chargement des recettes…';
const CREATE_FIRST = 'Créer ma première recette';
const IMPORT_FROM_SITE = 'Importer depuis un site';
const SIGN_IN_TO_PUBLISH = 'Se connecter pour publier';
const SIGN_UP = 'Créer un compte';
const CONNECTED_HREFS = ['/recettes/nouvelle', '/recettes/nouvelle?import=1'];
const VISITOR_HREFS = [
  '/connexion?returnUrl=%2Frecettes%2Fnouvelle',
  '/inscription?returnUrl=%2Frecettes%2Fnouvelle',
];
const OWN_RECIPE = aRecipe({ id: 'recette-ana', title: 'Gratin de la maison', canEdit: true });

type CatalogView = Awaited<ReturnType<typeof mountCatalog>>['view'];

const visibleStates = (view: CatalogView, servedTitle: string): string[] => {
  const checks: readonly (readonly [string, boolean])[] = [
    ['chargement', view.queryAllByText(LOADING_STATUS).length > 0],
    [
      'indisponible',
      view.queryAllByRole('heading', { level: 1, name: 'Catalogue indisponible' }).length > 0,
    ],
    ['vide', view.queryAllByRole('heading', { level: 1, name: EMPTY_TITLE }).length > 0],
    ['rempli', view.queryAllByRole('heading', { level: 1, name: servedTitle }).length > 0],
  ];
  return checks.filter(([, shown]) => shown).map(([state]) => state);
};

const level1Titles = (view: CatalogView) =>
  view.queryAllByRole('heading', { level: 1 }).map((heading) => heading.textContent.trim());

const linkTargets = (view: CatalogView) =>
  view.queryAllByRole('link').map((link) => link.getAttribute('href'));

const SERVED_TITLE = 'Risotto aux cèpes du serveur';

describe('CatalogPage — un seul état du catalogue à la fois', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('montre seulement le chargement tant que le catalogue n’a pas répondu', async () => {
    const { view, httpMock, answerList } = await mountCatalog();
    await answerSession(httpMock, null);
    TestBed.tick();

    expect(visibleStates(view, SERVED_TITLE)).toEqual(['chargement']);
    expect(view.getByText(LOADING_STATUS).closest('[role="status"]')).not.toBeNull();
    expect(level1Titles(view)).toEqual([]);
    await answerList(flushList([]));
  });

  it.each([
    { cas: 'aucune recette servie', reply: flushList([]), state: 'vide' },
    { cas: 'des recettes servies', reply: flushList(SERVED), state: 'rempli' },
    { cas: 'une panne réseau', reply: networkFailure, state: 'indisponible' },
  ])('montre seulement l’état « $state » après $cas', async ({ reply, state }) => {
    const { view } = await openCatalog(reply);

    expect(visibleStates(view, SERVED_TITLE)).toEqual([state]);
    expect(level1Titles(view)).toHaveLength(1);
  });
});

describe('CatalogPage — catalogue vide', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('invite un utilisateur connecté à créer ou importer la première recette', async () => {
    const { view } = await openCatalog(flushList([]), aSessionBody());

    expect(level1Titles(view)).toEqual([EMPTY_TITLE]);
    expect(view.getByText(EMPTY_INVITATION).tagName).toBe('P');
    expect(view.getByRole('link', { name: CREATE_FIRST }).getAttribute('href')).toBe(
      '/recettes/nouvelle',
    );
    expect(view.getByRole('link', { name: IMPORT_FROM_SITE }).getAttribute('href')).toBe(
      '/recettes/nouvelle?import=1',
    );
    expect(linkTargets(view)).toEqual(CONNECTED_HREFS);
  });

  it('invite un visiteur à se connecter ou créer un compte, sans action de création', async () => {
    const { view } = await openCatalog(flushList([]));

    expect(level1Titles(view)).toEqual([EMPTY_TITLE]);
    expect(view.getByText(EMPTY_INVITATION).tagName).toBe('P');
    expect(view.getByRole('link', { name: SIGN_IN_TO_PUBLISH }).getAttribute('href')).toBe(
      VISITOR_HREFS[0],
    );
    expect(view.getByRole('link', { name: SIGN_UP }).getAttribute('href')).toBe(VISITOR_HREFS[1]);
    expect(linkTargets(view)).toEqual(VISITOR_HREFS);
  });

  it('n’affiche aucune action tant que la session est inconnue', async () => {
    const { view, httpMock, answerList } = await mountCatalog();
    TestBed.tick();

    expect(visibleStates(view, SERVED_TITLE)).toEqual(['chargement']);
    expect(linkTargets(view)).toEqual([]);
    await answerSession(httpMock, null);
    await answerList(flushList([]));
  });

  it('montre l’écran vide quand la dernière recette est supprimée', async () => {
    const { view, fixture, httpMock } = await openCatalog(flushList([OWN_RECIPE]), aSessionBody());
    const before = level1Titles(view);

    const deleted = TestBed.inject(RecipeService).deleteRecipe(OWN_RECIPE.id);
    await Promise.resolve();
    httpMock.expectOne(deletion(OWN_RECIPE.id)).flush({ id: OWN_RECIPE.id });
    await fixture.whenStable();

    await expect(deleted).resolves.toBe(true);
    expect(before).toEqual([OWN_RECIPE.title]);
    expect(level1Titles(view)).toEqual([EMPTY_TITLE]);
    expect(linkTargets(view)).toEqual(CONNECTED_HREFS);
  });

  it('remplace les actions du visiteur par celles du compte après la connexion, sans clignotement', async () => {
    const { view, httpMock, answerList } = await openCatalog(flushList([]));
    const session = TestBed.inject(SessionStore);

    const refreshed = session.refresh();
    await answerSession(httpMock, aSessionBody());
    await refreshed;
    TestBed.tick();
    const whileReloading = [visibleStates(view, SERVED_TITLE), linkTargets(view)];
    await answerList(flushList([]));

    expect(whileReloading).toEqual([['chargement'], []]);
    expect(level1Titles(view)).toEqual([EMPTY_TITLE]);
    expect(linkTargets(view)).toEqual(CONNECTED_HREFS);
  });
});

describe('CatalogPage — sortie du chargement', () => {
  const addedTexts = (root: HTMLElement) => {
    const texts: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) texts.push(node.textContent ?? '');
      }
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    return {
      stop: () => {
        for (const record of observer.takeRecords()) {
          for (const node of record.addedNodes) texts.push(node.textContent ?? '');
        }
        observer.disconnect();
        return texts;
      },
    };
  };

  afterEach(() => {
    localStorage.clear();
  });

  it('passe du chargement au catalogue rempli sans afficher l’écran vide entre les deux', async () => {
    const { view, root, httpMock, fixture } = await mountCatalog();
    await answerSession(httpMock, null);
    TestBed.tick();
    const before = visibleStates(view, SERVED_TITLE);
    const recorder = addedTexts(root);

    const req = httpMock.expectOne(LIST);
    req.flush(SERVED);
    TestBed.tick();
    const untilResolved = visibleStates(view, SERVED_TITLE);
    await Promise.resolve();
    TestBed.tick();
    const right = visibleStates(view, SERVED_TITLE);
    await fixture.whenStable();
    const added = recorder.stop();

    expect(before).toEqual(['chargement']);
    expect(untilResolved).toEqual(['chargement']);
    expect(right).toEqual(['rempli']);
    expect(added.filter((text) => text.includes(EMPTY_TITLE))).toEqual([]);
    expect(level1Titles(view)).toEqual([SERVED_TITLE]);
  });

  it('passe du chargement à l’écran vide sans double titre de niveau 1', async () => {
    const { view, httpMock, fixture } = await mountCatalog();
    await answerSession(httpMock, null);
    TestBed.tick();
    const before = visibleStates(view, SERVED_TITLE);

    httpMock.expectOne(LIST).flush([]);
    TestBed.tick();
    const untilResolved = [visibleStates(view, SERVED_TITLE), level1Titles(view)];
    await Promise.resolve();
    TestBed.tick();
    const right = [visibleStates(view, SERVED_TITLE), level1Titles(view)];
    await fixture.whenStable();

    expect(before).toEqual(['chargement']);
    expect(untilResolved).toEqual([['chargement'], []]);
    expect(right).toEqual([['vide'], [EMPTY_TITLE]]);
    expect(level1Titles(view)).toEqual([EMPTY_TITLE]);
  });
});

describe('CatalogPage — profil actif', () => {
  const ROW_TITLES = [
    'Tendances actuelles sur RecetteFlix',
    "Top 10 des recettes aujourd'hui",
    'Prêt en 20 minutes (Express)',
    'Ma Liste (Vos Recettes Favorites)',
    'Les Classiques & Terroir Réconfortant',
    'Saveurs du Monde & Escale Gourmande',
    'Desserts, Pâtisseries & Douceurs',
    'Inspirations Végétariennes & Fraîcheur',
  ];

  const shownCatalogue = (view: CatalogView) => ({
    hero: level1Titles(view),
    rows: view.queryAllByRole('heading', { level: 2 }).map((heading) => {
      const text = heading.textContent.trim();
      const row = heading.closest('section');
      if (row === null) throw new Error(`Rangée sans section : ${text}`);
      return [
        ROW_TITLES.find((title) => text.startsWith(title)) ?? text,
        within(row)
          .getAllByRole('heading', { level: 3 })
          .map((card) => card.textContent.trim()),
      ];
    }),
  });

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(PROFILE_CATALOGUE_FAVORITES));
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('montre le catalogue complet, comme sans profil, pour « Chef de Famille »', async () => {
    storeActiveProfile('chef-family');

    const { view } = await openCatalog(flushList(PROFILE_CATALOGUE));

    expect(shownCatalogue(view)).toEqual({
      hero: ['Bœuf bourguignon'],
      rows: [
        ['Tendances actuelles sur RecetteFlix', ['Smash burger']],
        [
          "Top 10 des recettes aujourd'hui",
          [
            'Smash burger',
            'Bœuf bourguignon',
            'Cacio e pepe',
            'Tarte Tatin',
            'Curry vert',
            'Mousse au chocolat',
          ],
        ],
        ['Prêt en 20 minutes (Express)', ['Cacio e pepe', 'Mousse au chocolat']],
        [
          'Ma Liste (Vos Recettes Favorites)',
          ['Mousse au chocolat', 'Bœuf bourguignon', 'Curry vert'],
        ],
        ['Les Classiques & Terroir Réconfortant', ['Bœuf bourguignon']],
        ['Desserts, Pâtisseries & Douceurs', ['Tarte Tatin', 'Mousse au chocolat']],
        ['Inspirations Végétariennes & Fraîcheur', ['Curry vert']],
      ],
    });
  });

  it('ne montre que des desserts dans la bannière, le Top 10 et les carrousels pour « Atelier Sucré »', async () => {
    storeActiveProfile('patissier');

    const { view } = await openCatalog(flushList(PROFILE_CATALOGUE));

    expect(shownCatalogue(view)).toEqual({
      hero: ['Tarte Tatin'],
      rows: [
        ["Top 10 des recettes aujourd'hui", ['Tarte Tatin', 'Mousse au chocolat']],
        ['Prêt en 20 minutes (Express)', ['Mousse au chocolat']],
        ['Ma Liste (Vos Recettes Favorites)', ['Mousse au chocolat']],
        ['Desserts, Pâtisseries & Douceurs', ['Tarte Tatin', 'Mousse au chocolat']],
      ],
    });
  });
});

describe('CatalogPage — pastille du profil, état vide et annonce', () => {
  const REMOVE_PATISSIER = 'Retirer le filtre du profil Atelier Sucré';
  const ANY_REMOVE = /^Retirer le filtre du profil/;
  const WITHOUT_DESSERTS = [BURGER, CACIO, BOEUF];
  const NO_MATCH = 'Aucune recette ne correspond à votre recherche';
  const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

  const precedes = (first: Element, second: Element): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const announced = (view: CatalogView) =>
    view.queryAllByRole('status').map((region) => region.textContent.trim());
  const flattened = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('signale le profil filtrant par une pastille au-dessus de la bannière', async () => {
    storeActiveProfile('patissier');

    const { view } = await openCatalog(flushList(PROFILE_CATALOGUE));

    const chip = view.getByText('Profil : Atelier Sucré');
    expect(view.getAllByRole('button', { name: REMOVE_PATISSIER })).toHaveLength(1);
    expect(precedes(chip, view.getByRole('heading', { level: 1, name: 'Tarte Tatin' }))).toBe(true);
  });

  it('remet « Chef de Famille », le mémorise et rend tout le catalogue depuis la pastille', async () => {
    storeActiveProfile('patissier');
    const { view, fixture } = await openCatalog(flushList(PROFILE_CATALOGUE));

    await userEvent.click(view.getByRole('button', { name: REMOVE_PATISSIER }));
    await fixture.whenStable();

    expect(TestBed.inject(ProfileService).activeProfile().id).toBe('chef-family');
    expect(storedProfileId()).toBe('chef-family');
    expect(view.queryAllByRole('button', { name: ANY_REMOVE })).toEqual([]);
    expect(level1Titles(view)).toEqual(['Smash burger']);
    expect(
      new Set(view.getAllByRole('heading', { level: 3 }).map((card) => card.textContent.trim())),
    ).toEqual(new Set(PROFILE_CATALOGUE.map((recipe) => recipe.title)));
  });

  it('place la pastille en tête de la vue résultats, avant le titre', async () => {
    storeActiveProfile('patissier');
    const { view, fixture } = await openCatalog(flushList(PROFILE_CATALOGUE));

    TestBed.inject(RecipeService).setSearchQuery('maison');
    await fixture.whenStable();

    const title = view.getByRole('heading', { level: 1 });
    expect(flattened(title)).toBe('Résultats pour « maison »');
    expect(precedes(view.getByRole('button', { name: REMOVE_PATISSIER }), title)).toBe(true);
  });

  it('passe en vue résultats avec un titre, un compte nul et le bouton du profil quand le profil exclut tout', async () => {
    storeActiveProfile('patissier');

    const { view } = await openCatalog(flushList(WITHOUT_DESSERTS));

    expect(level1Titles(view)).toEqual(['Toutes les recettes']);
    expect(
      view
        .getAllByText('0 recette trouvée')
        .filter((element) => element.getAttribute('role') !== 'status')
        .map((element) => element.tagName),
    ).toEqual(['P']);
    expect(announced(view)).toEqual(['0 recette trouvée']);
    expect(view.getByRole('heading', { level: 2, name: NO_MATCH })).toBeTruthy();
    expect(view.getAllByRole('button', { name: REMOVE_PATISSIER })).toHaveLength(2);
    expect(
      view.getByRole('link', { name: '+ Enregistrer cette recette' }).getAttribute('href'),
    ).toBe('/recettes/nouvelle');
  });

  it('remet « Chef de Famille » et rend l’accueil depuis le bouton de l’état vide', async () => {
    storeActiveProfile('patissier');
    const { view, fixture } = await openCatalog(flushList(WITHOUT_DESSERTS));
    const fromEmptyState = view.getAllByRole('button', { name: REMOVE_PATISSIER }).at(-1);
    if (fromEmptyState === undefined) throw new Error('Aucun bouton du profil dans l’état vide');

    await userEvent.click(fromEmptyState);
    await fixture.whenStable();

    expect(storedProfileId()).toBe('chef-family');
    expect(level1Titles(view)).toEqual(['Smash burger']);
    expect(view.queryAllByRole('button', { name: ANY_REMOVE })).toEqual([]);
  });

  it('garde une seule région de statut, vide, sur l’accueil sans filtre', async () => {
    const { view } = await openCatalog(flushList(PROFILE_CATALOGUE));

    expect(announced(view)).toEqual(['']);
  });

  it('annonce le compte dans la même région au changement de profil puis de recherche', async () => {
    const { view, fixture } = await openCatalog(flushList(PROFILE_CATALOGUE));
    const regions = () => view.queryAllByRole('status');
    const initial = regions();
    const initialTexts = initial.map(flattened);

    TestBed.inject(ProfileService).selectProfile(DEFAULT_PROFILES[1]);
    await fixture.whenStable();
    const afterProfile = regions();
    const afterProfileTexts = afterProfile.map(flattened);
    TestBed.inject(RecipeService).setSearchQuery('maison');
    await fixture.whenStable();
    const afterSearch = regions();

    expect([initialTexts, afterProfileTexts, afterSearch.map(flattened)]).toEqual([
      [''],
      ['2 recettes trouvées'],
      ['1 recette trouvée'],
    ]);
    expect(new Set([...initial, ...afterProfile, ...afterSearch]).size).toBe(1);
  });

  it('annonce le compte d’une recherche seule et se vide quand la recherche est effacée', async () => {
    const { view, fixture } = await openCatalog(flushList(PROFILE_CATALOGUE));
    const recipes = TestBed.inject(RecipeService);

    recipes.setSearchQuery('maison');
    await fixture.whenStable();
    const whileSearching = announced(view);
    recipes.setSearchQuery('');
    await fixture.whenStable();

    expect(whileSearching).toEqual(['3 recettes trouvées']);
    expect(announced(view)).toEqual(['']);
  });

  it.each([
    { cas: 'la pastille sur l’accueil', served: PROFILE_CATALOGUE },
    { cas: 'l’état vide du profil', served: WITHOUT_DESSERTS },
  ])('ne présente aucune violation axe avec $cas', async ({ served }) => {
    storeActiveProfile('patissier');
    const { root } = await openCatalog(flushList(served));

    const results = await axe.run(root, {
      runOnly: { type: 'tag', values: WCAG_22_AA },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('CatalogPage — critères de l’adresse', () => {
  const NO_MATCH = 'Aucune recette ne correspond à votre recherche';
  const RESET = 'Réinitialiser les filtres';

  const openCatalogAt = async (url: string, served: readonly object[] = CRITERIA_CATALOGUE) => {
    const mounted = await mountCatalog();
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await answerSession(mounted.httpMock, null);
    await mounted.answerList(flushList(served));
    return { ...mounted, router };
  };
  const cardTitles = (view: CatalogView) =>
    view.queryAllByRole('heading', { level: 3 }).map((card) => card.textContent.trim());
  const announced = (view: CatalogView) =>
    view.queryAllByRole('status').map((region) => region.textContent.trim());
  const emptyStateButtons = (view: CatalogView) => {
    const container = view.getByRole('heading', { level: 2, name: NO_MATCH }).parentElement;
    if (container === null) throw new Error('État vide sans conteneur');
    return within(container)
      .queryAllByRole('button')
      .map((button) => button.textContent.trim());
  };

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('passe l’accueil en grille de résultats, sans carrousel, dès qu’un critère est actif', async () => {
    const { view } = await openCatalogAt(ALL_THREE_CRITERIA_URL);

    expect(level1Titles(view)).toEqual(['Toutes les recettes']);
    expect(view.queryAllByRole('heading', { level: 2 })).toEqual([]);
    expect(cardTitles(view)).toEqual(['Salade de lentilles', 'Spaghetti cacio e pepe']);
    expect(announced(view)).toEqual(['2 recettes trouvées']);
  });

  it('garde la pastille et passe en grille quand un profil et un critère se combinent', async () => {
    storeActiveProfile('kids');

    const { view } = await openCatalogAt('/?vegetarien=1');

    expect(view.getByText('Profil : Les Petits Chefs')).toBeTruthy();
    expect(level1Titles(view)).toEqual(['Toutes les recettes']);
    expect(cardTitles(view)).toEqual(['Salade de lentilles']);
  });

  it('garde l’accueil et tout le catalogue pour une adresse aux critères invalides', async () => {
    const { view } = await openCatalogAt('/?temps=25&difficulte=zz');

    expect(level1Titles(view)).toEqual(['Salade de lentilles']);
    expect(new Set(cardTitles(view))).toEqual(
      new Set(CRITERIA_CATALOGUE.map((recipe) => recipe.title)),
    );
    expect(announced(view)).toEqual(['']);
  });

  it('propose « Réinitialiser les filtres » dans l’état vide quand un critère est actif', async () => {
    const { view } = await openCatalogAt('/?temps=15&difficulte=difficile');

    expect(level1Titles(view)).toEqual(['Toutes les recettes']);
    expect(emptyStateButtons(view)).toEqual([RESET]);
  });

  it('ne propose pas « Réinitialiser les filtres » dans l’état vide d’une recherche seule', async () => {
    const { view, fixture } = await openCatalogAt('/');

    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();

    expect(emptyStateButtons(view)).toEqual([]);
  });

  it('ne propose que le bouton du profil dans l’état vide d’un profil qui exclut tout', async () => {
    storeActiveProfile('patissier');

    const { view } = await openCatalogAt('/');

    expect(emptyStateButtons(view)).toEqual(['Retirer le filtre du profil Atelier Sucré']);
  });

  it('efface critères, onglet et recherche depuis l’état vide, garde le profil et vide l’adresse', async () => {
    storeActiveProfile('kids');
    const { view, fixture, router } = await openCatalogAt('/?temps=15&difficulte=difficile');
    const recipes = TestBed.inject(RecipeService);
    recipes.setActiveCategory('Végétarien');
    recipes.setSearchQuery('lentilles');
    await fixture.whenStable();
    const button = view.getByRole('button', { name: RESET });

    await userEvent.click(button);
    await fixture.whenStable();

    expect(router.url).toBe('/');
    expect([recipes.activeCategory(), recipes.searchQuery()]).toEqual(['Tous', '']);
    expect(storedProfileId()).toBe('kids');
    expect(view.getByText('Profil : Les Petits Chefs')).toBeTruthy();
    expect(level1Titles(view)).toEqual(['Salade de lentilles']);
  });

  it('efface aussi les critères depuis « ✕ Réinitialiser les filtres » de l’en-tête', async () => {
    const { view, fixture, router } = await openCatalogAt('/?vegetarien=1');
    TestBed.inject(RecipeService).setSearchQuery('gratin');
    await fixture.whenStable();
    const header = view.getByRole('button', { name: `✕ ${RESET}` });

    await userEvent.click(header);
    await fixture.whenStable();

    expect(router.url).toBe('/');
    expect(level1Titles(view)).toEqual(['Salade de lentilles']);
  });

  it('ne montre pas « ✕ Réinitialiser les filtres » dans l’en-tête quand seul le profil filtre', async () => {
    storeActiveProfile('patissier');

    const { view } = await openCatalogAt('/');

    expect(level1Titles(view)).toEqual(['Toutes les recettes']);
    expect(view.queryAllByRole('button', { name: `✕ ${RESET}` })).toEqual([]);
  });

  it.each([
    ['un critère', '/?vegetarien=1', ''],
    ['une recherche', '/', 'gratin'],
  ])('montre « ✕ Réinitialiser les filtres » dans l’en-tête avec %s', async (_, url, query) => {
    const { view, fixture } = await openCatalogAt(url);
    TestBed.inject(RecipeService).setSearchQuery(query);
    await fixture.whenStable();

    expect(view.getAllByRole('button', { name: `✕ ${RESET}` })).toHaveLength(1);
  });

  it('montre « ✕ Réinitialiser les filtres » dans l’en-tête avec un onglet choisi', async () => {
    const { view, fixture } = await openCatalogAt('/');
    TestBed.inject(RecipeService).setActiveCategory('Végétarien');
    await fixture.whenStable();

    expect(view.getAllByRole('button', { name: `✕ ${RESET}` })).toHaveLength(1);
  });
});

describe('CatalogPage — recette masquée vue par son autrice', () => {
  const CLAFOUTIS = aRecipe({
    id: 'clafoutis',
    title: 'Clafoutis aux cerises',
    category: 'Desserts & Douceurs',
    canEdit: true,
    hiddenAt: '2026-11-13T09:30:00.000Z',
  });
  const CURRY = aRecipe({ id: 'curry', title: 'Curry de légumes', category: 'Saveurs du Monde' });

  const cardOf = (heading: HTMLElement): HTMLElement => {
    let card = heading.parentElement;
    while (card !== null && card.querySelector('img') === null) card = card.parentElement;
    if (card === null) throw new Error(`Aucune carte autour de « ${heading.textContent} »`);
    return card;
  };
  const badgesPerCard = (view: CatalogView, title: string) =>
    view
      .getAllByRole('heading', { level: 3, name: new RegExp(`^${title}`) })
      .map((heading) => hiddenBadgesIn(cardOf(heading)).length);

  afterEach(() => {
    localStorage.clear();
  });

  it('marque d’un badge chaque carte de la recette masquée, et seulement elle', async () => {
    const { view } = await openCatalog(flushList([CLAFOUTIS, CURRY]), aSessionBody());

    const clafoutis = badgesPerCard(view, 'Clafoutis aux cerises');
    const curry = badgesPerCard(view, 'Curry de légumes');

    expect(clafoutis.length).toBeGreaterThan(0);
    expect(clafoutis).toEqual(clafoutis.map(() => 1));
    expect(curry).toEqual(curry.map(() => 0));
  });

  it('marque d’un badge la recette masquée dans les résultats d’une recherche', async () => {
    const { view, fixture } = await openCatalog(flushList([CLAFOUTIS, CURRY]), aSessionBody());

    TestBed.inject(RecipeService).setSearchQuery('Clafoutis');
    await fixture.whenStable();

    expect(badgesPerCard(view, 'Clafoutis aux cerises')).toEqual([1]);
  });

  it('ne présente aucune violation axe avec une carte marquée masquée', async () => {
    const { fixture } = await openCatalog(flushList([CLAFOUTIS, CURRY]), aSessionBody());

    const results = await axe.run(fixture.nativeElement as HTMLElement, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(hiddenBadgesIn(fixture.nativeElement as HTMLElement).length).toBeGreaterThan(0);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
