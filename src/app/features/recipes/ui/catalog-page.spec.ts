import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NavigationStart, Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import CatalogPage from './catalog-page';
import { recipeRoute } from './recipe-link';
import { RecipeService } from '../../../core/services/recipe.service';
import { INITIAL_RECIPES } from '../../../core/data/initial-recipes';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../infra/http-recipe.gateway';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { type Reply, answerSession, networkFailure } from '../../auth/testing/auth-page.harness';
import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRatedRecipe,
  aRecipe,
} from '../testing/recipe.builder';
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
import {
  visibilityBadgeParts,
  visibilityBadgeTitle,
  visibilityBadgesIn,
  visibilityLabelsIn,
} from '../../../shared/ui/testing/visibility-badges';
import {
  ratingBadgeParts,
  ratingBadgesIn,
  scoreIn,
} from '../../../shared/ui/testing/rating-badges';
import { RecipeDetailModalComponent } from '../../../components/recipe-detail-modal/recipe-detail-modal';
import { VotesGateway } from '../../recipe-feedback/domain/votes.gateway';
import { HttpVotesGateway } from '../../recipe-feedback/infra/http-votes.gateway';
import { CommentsGateway } from '../../recipe-feedback/domain/comments.gateway';
import { HttpCommentsGateway } from '../../recipe-feedback/infra/http-comments.gateway';
import { aTally, answerComments, isVotesRead } from '../../recipe-feedback/testing/feedback-http';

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

  it('recharge le catalogue quand l’utilisateur clique « Réessayer »', async () => {
    const { view, answerList } = await openCatalog(networkFailure, aSessionBody());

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
    const { view, answerList } = await openCatalog(networkFailure, aSessionBody());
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
  it('ne propose pas d’enregistrer une recette à un visiteur', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));

    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();

    expect(
      view.getByRole('heading', {
        level: 2,
        name: 'Aucune recette ne correspond à votre recherche',
      }),
    ).toBeTruthy();
    expect(view.queryAllByRole('link', { name: '+ Enregistrer cette recette' })).toEqual([]);
  });

  it('propose d’enregistrer une recette par un lien vers la fenêtre d’ajout', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED), aSessionBody());

    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();

    const link = view.getByRole('link', { name: '+ Enregistrer cette recette' });
    expect(link.getAttribute('href')).toBe('/recettes/nouvelle');
  });
});

describe('CatalogPage — « Ma Liste » vide', () => {
  const EMPTY_LIST = 'Votre liste est vide';
  const NO_MATCH = 'Aucune recette ne correspond à votre recherche';
  const showMyList = async (fixture: Awaited<ReturnType<typeof openCatalog>>['fixture']) => {
    TestBed.inject(RecipeService).setActiveCategory('Ma Liste');
    await fixture.whenStable();
  };

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('explique comment remplir la liste quand aucune recette n’y a été ajoutée', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));

    await showMyList(fixture);

    const emptyState = view.getByRole('heading', { level: 2, name: EMPTY_LIST }).parentElement;
    assert(emptyState, 'état vide sans conteneur');
    expect(emptyState.textContent.replace(/\s+/g, ' ')).toContain(
      'Ajoutez une recette avec le bouton « Ma liste » d’une carte ou de sa fiche',
    );
    expect(view.queryAllByRole('heading', { name: NO_MATCH })).toEqual([]);
    expect(view.queryAllByRole('link', { name: '+ Enregistrer cette recette' })).toEqual([]);
  });

  it('ramène à toutes les recettes depuis « Parcourir les recettes »', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));
    await showMyList(fixture);

    await userEvent.click(view.getByRole('button', { name: 'Parcourir les recettes' }));
    await fixture.whenStable();

    expect(TestBed.inject(RecipeService).activeCategory()).toBe('Tous');
    expect(view.queryAllByRole('heading', { name: EMPTY_LIST })).toEqual([]);
  });

  it('garde « Aucune recette ne correspond » quand une recherche masque les favoris', async () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(['r-1']));
    const { view, fixture } = await openCatalog(flushList(SERVED));
    TestBed.inject(RecipeService).setSearchQuery('introuvable');

    await showMyList(fixture);

    expect(view.getByRole('heading', { level: 2, name: NO_MATCH })).toBeTruthy();
    expect(view.queryAllByRole('heading', { name: EMPTY_LIST })).toEqual([]);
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
  const rowCardButtons = (view: View, title: string) =>
    view
      .getAllByRole('button', { name: favoriteButtonName(title) })
      .filter((button) => button.closest('app-row-slider') !== null);
  const rowCardStates = (view: View, title: string) =>
    rowCardButtons(view, title).map((button) => button.getAttribute('aria-pressed'));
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

  it('ajoute une recette à « Ma Liste » depuis une carte de rangée et toutes ses cartes l’indiquent', async () => {
    const { view, fixture, httpMock } = await openCatalog(flushList([TATIN, CURRY]));
    const before = rowCardStates(view, 'Tarte Tatin');
    const [firstCard] = rowCardButtons(view, 'Tarte Tatin');
    if (firstCard === undefined) throw new Error('Aucune carte « Tarte Tatin »');

    await userEvent.click(firstCard);
    await fixture.whenStable();

    expect(before).toEqual(['false']);
    expect(rowCardStates(view, 'Tarte Tatin')).toEqual(['true', 'true']);
    expect(rowCardStates(view, 'Curry de légumes')).toEqual(['false']);
    expect(view.getByRole('heading', { level: 2, name: MY_LIST })).toBeTruthy();
    expect(storedFavoriteIds()).toEqual(['tatin']);
    httpMock.verify();
  });

  it('retire la recette de « Ma Liste » depuis une carte et toutes ses cartes l’indiquent', async () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(['tatin', 'curry']));
    const { view, fixture, httpMock } = await openCatalog(flushList([TATIN, CURRY]));
    const lastCurryButton = rowCardButtons(view, 'Curry de légumes').at(-1);
    if (lastCurryButton === undefined) throw new Error('Aucune carte « Curry de légumes »');

    await userEvent.click(lastCurryButton);
    await fixture.whenStable();

    expect(rowCardStates(view, 'Curry de légumes')).toEqual(['false']);
    expect(rowCardStates(view, 'Tarte Tatin')).toEqual(['true', 'true']);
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

    expect(curryShown).toEqual(['true', 'true']);
    expect(tatinWhilePending).toEqual(['true', 'true', 'true']);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(pressedStates(view, 'Tarte Tatin')).toEqual(['false', 'false']);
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
    const { view } = await openCatalog(reply, aSessionBody());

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
    await answerSession(httpMock, aSessionBody());
    await answerAccountFavorites(httpMock);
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
    'Top 4 des recettes',
    'Top 1 des recettes',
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
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('montre le catalogue complet, comme sans profil, pour « Chef de Famille »', async () => {
    storeActiveProfile('chef-family');

    const { view } = await openCatalog(
      flushList(PROFILE_CATALOGUE),
      aSessionBody(),
      PROFILE_CATALOGUE_FAVORITES,
    );

    expect(shownCatalogue(view)).toEqual({
      hero: ['Bœuf bourguignon'],
      rows: [
        ['Tendances actuelles sur RecetteFlix', ['Smash burger']],
        [
          'Top 4 des recettes',
          ['Curry vert', 'Mousse au chocolat', 'Cacio e pepe', 'Bœuf bourguignon'],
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

  it('ne montre que des desserts dans la bannière, le Top et les carrousels pour « Atelier Sucré »', async () => {
    storeActiveProfile('patissier');

    const { view } = await openCatalog(
      flushList(PROFILE_CATALOGUE),
      aSessionBody(),
      PROFILE_CATALOGUE_FAVORITES,
    );

    expect(shownCatalogue(view)).toEqual({
      hero: ['Tarte Tatin'],
      rows: [
        ['Top 1 des recettes', ['Mousse au chocolat']],
        ['Prêt en 20 minutes (Express)', ['Mousse au chocolat']],
        ['Ma Liste (Vos Recettes Favorites)', ['Mousse au chocolat']],
        ['Desserts, Pâtisseries & Douceurs', ['Tarte Tatin', 'Mousse au chocolat']],
      ],
    });
  });

  it.each([
    {
      profile: 'chef-family',
      expected: ['Mousse au chocolat', 'Bœuf bourguignon', 'Curry vert'],
    },
    { profile: 'patissier', expected: ['Mousse au chocolat'] },
  ])(
    'filtre selon le profil « $profile » la « Ma Liste » du visiteur, lue sur l’appareil',
    async ({ profile, expected }) => {
      localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(PROFILE_CATALOGUE_FAVORITES));
      storeActiveProfile(profile);

      const { view } = await openCatalog(flushList(PROFILE_CATALOGUE));

      const myList = view.getByRole('heading', { level: 2, name: /^Ma Liste/ }).closest('section');
      if (myList === null) throw new Error('Rangée « Ma Liste » sans section');
      expect(
        within(myList)
          .getAllByRole('heading', { level: 3 })
          .map((card) => card.textContent.trim()),
      ).toEqual(expected);
    },
  );
});

describe('CatalogPage — pastille du profil, état vide et annonce', () => {
  const REMOVE_PATISSIER = 'Retirer le filtre du profil Atelier Sucré';
  const ANY_REMOVE = /^Retirer le filtre du profil/;
  const WITHOUT_DESSERTS = [BURGER, CACIO, BOEUF];
  const NO_MATCH_FILTERS = 'Aucune recette ne correspond à ces filtres';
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

    const { view } = await openCatalog(flushList(PROFILE_CATALOGUE), aSessionBody());

    const chip = view.getByText('Profil : Atelier Sucré');
    expect(view.getAllByRole('button', { name: REMOVE_PATISSIER })).toHaveLength(1);
    expect(precedes(chip, view.getByRole('heading', { level: 1, name: 'Tarte Tatin' }))).toBe(true);
  });

  it('remet « Chef de Famille », le mémorise et rend tout le catalogue depuis la pastille', async () => {
    storeActiveProfile('patissier');
    const { view, fixture } = await openCatalog(flushList(PROFILE_CATALOGUE), aSessionBody());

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
    expect(view.getByRole('heading', { level: 2, name: NO_MATCH_FILTERS })).toBeTruthy();
    expect(view.getAllByRole('button', { name: REMOVE_PATISSIER })).toHaveLength(2);
    expect(view.queryAllByRole('link', { name: '+ Enregistrer cette recette' })).toEqual([]);
  });

  it('remet « Chef de Famille » et rend l’accueil depuis le bouton de l’état vide', async () => {
    storeActiveProfile('patissier');
    const { view, fixture } = await openCatalog(flushList(WITHOUT_DESSERTS), aSessionBody());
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
  const ANY_NO_MATCH = /^Aucune recette ne correspond/;
  const RESET = 'Réinitialiser les filtres';

  const openCatalogAt = async (
    url: string,
    served: readonly object[] = CRITERIA_CATALOGUE,
    sessionBody: object | null = null,
  ) => {
    const mounted = await mountCatalog();
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await answerSession(mounted.httpMock, sessionBody);
    await mounted.answerList(flushList(served));
    return { ...mounted, router };
  };
  const cardTitles = (view: CatalogView) =>
    view.queryAllByRole('heading', { level: 3 }).map((card) => card.textContent.trim());
  const announced = (view: CatalogView) =>
    view.queryAllByRole('status').map((region) => region.textContent.trim());
  const emptyStateButtons = (view: CatalogView) => {
    const container = view.getByRole('heading', { level: 2, name: ANY_NO_MATCH }).parentElement;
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
    const { view } = await openCatalogAt(
      '/?temps=25&difficulte=zz',
      CRITERIA_CATALOGUE,
      aSessionBody(),
    );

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

  it('dit que ce sont les filtres qui ne trouvent rien quand aucune recherche n’est tapée', async () => {
    const { view } = await openCatalogAt('/?temps=15&difficulte=difficile');

    expect(
      view.getByRole('heading', { level: 2, name: 'Aucune recette ne correspond à ces filtres' }),
    ).toBeTruthy();
    expect(view.queryAllByRole('heading', { name: NO_MATCH })).toEqual([]);
    expect(view.getByText('Retirez un filtre pour élargir la sélection.')).toBeTruthy();
  });

  it('parle de la recherche quand une recherche et un filtre ne trouvent rien', async () => {
    const { view, fixture } = await openCatalogAt('/?difficulte=difficile');

    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();

    expect(view.getByRole('heading', { level: 2, name: NO_MATCH })).toBeTruthy();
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
    const { view, fixture, router } = await openCatalogAt(
      '/?temps=15&difficulte=difficile',
      CRITERIA_CATALOGUE,
      aSessionBody(),
    );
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
    const { view, fixture, router } = await openCatalogAt(
      '/?vegetarien=1',
      CRITERIA_CATALOGUE,
      aSessionBody(),
    );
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

const cardOf = (heading: HTMLElement): HTMLElement => {
  let card = heading.parentElement;
  while (card !== null && card.querySelector('img') === null) card = card.parentElement;
  if (card === null) throw new Error(`Aucune carte autour de « ${heading.textContent} »`);
  return card;
};

const cardsOf = (view: CatalogView, title: string): HTMLElement[] =>
  view.getAllByRole('heading', { level: 3, name: new RegExp(`^${title}`) }).map(cardOf);

describe('CatalogPage — recette masquée vue par son autrice', () => {
  const CLAFOUTIS = aRecipe({
    id: 'clafoutis',
    title: 'Clafoutis aux cerises',
    category: 'Desserts & Douceurs',
    canEdit: true,
    hiddenAt: '2026-11-13T09:30:00.000Z',
  });
  const CURRY = aRecipe({ id: 'curry', title: 'Curry de légumes', category: 'Saveurs du Monde' });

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

describe('CatalogPage — visibilité des recettes d’un membre', () => {
  const GALETTE = aGroupRecipe(FAMILLE_MARTIN, {
    id: 'galette',
    title: 'Galette des rois',
    category: 'Desserts & Douceurs',
  });
  const CARNET = aPrivateRecipe({ id: 'carnet', title: 'Carnet de mamie' });
  const CURRY = aRecipe({ id: 'curry', title: 'Curry de légumes', category: 'Saveurs du Monde' });
  const SERVED_MIX = [GALETTE, CARNET, CURRY];

  const labelsPerCard = (view: CatalogView, title: string) =>
    cardsOf(view, title).map(visibilityLabelsIn);

  afterEach(() => {
    localStorage.clear();
  });

  it('marque chaque carte d’accueil de la recette de groupe du badge « Groupe Famille Martin »', async () => {
    const { view } = await openCatalog(flushList(SERVED_MIX), aSessionBody());

    const galette = labelsPerCard(view, 'Galette des rois');

    expect(galette.length).toBeGreaterThan(0);
    expect(galette).toEqual(galette.map(() => ['Groupe Famille Martin']));
  });

  it('marque chaque carte d’accueil de la recette privée du badge « Privée »', async () => {
    const { view } = await openCatalog(flushList(SERVED_MIX), aSessionBody());

    const carnet = labelsPerCard(view, 'Carnet de mamie');

    expect(carnet.length).toBeGreaterThan(0);
    expect(carnet).toEqual(carnet.map(() => ['Privée']));
  });

  it('ne marque d’aucun badge de visibilité les cartes d’une recette publique', async () => {
    const { view } = await openCatalog(flushList(SERVED_MIX), aSessionBody());

    const curry = labelsPerCard(view, 'Curry de légumes');

    expect(curry.length).toBeGreaterThan(0);
    expect(curry).toEqual(curry.map(() => []));
  });

  it('marque de leur badge les recettes de groupe et privées dans la grille de résultats', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED_MIX), aSessionBody());

    TestBed.inject(RecipeService).setSearchQuery('e');
    await fixture.whenStable();

    expect(
      ['Galette des rois', 'Carnet de mamie', 'Curry de légumes'].map((title) =>
        labelsPerCard(view, title),
      ),
    ).toEqual([[['Groupe Famille Martin']], [['Privée']], [[]]]);
  });

  it('montre l’icône du groupe masquée aux lecteurs d’écran et le nom complet en infobulle', async () => {
    const { view } = await openCatalog(flushList(SERVED_MIX), aSessionBody());

    const badges = cardsOf(view, 'Galette des rois').flatMap(visibilityBadgesIn);

    expect(badges.length).toBeGreaterThan(0);
    expect(badges.map(visibilityBadgeParts)).toEqual(
      badges.map(() => ({
        shown: 'Groupe Famille Martin',
        spoken: 'Groupe Famille Martin',
        icons: ['users-three'],
        iconsHidden: true,
      })),
    );
    expect(badges.map(visibilityBadgeTitle)).toEqual(badges.map(() => 'Groupe Famille Martin'));
  });

  it('montre l’icône du cadenas masquée aux lecteurs d’écran sur une recette privée', async () => {
    const { view } = await openCatalog(flushList(SERVED_MIX), aSessionBody());

    const badges = cardsOf(view, 'Carnet de mamie').flatMap(visibilityBadgesIn);

    expect(badges.length).toBeGreaterThan(0);
    expect(badges.map(visibilityBadgeParts)).toEqual(
      badges.map(() => ({ shown: 'Privée', spoken: 'Privée', icons: ['lock'], iconsHidden: true })),
    );
  });

  it('garde le nom complet d’un long nom de groupe pour les lecteurs d’écran et l’infobulle', async () => {
    const longName = 'Les cousins de la branche Martin-Lefebvre du Haut-Languedoc!';
    const tourte = aGroupRecipe(
      { ...FAMILLE_MARTIN, name: longName },
      { id: 'tourte', title: 'Tourte au confit' },
    );
    const { view } = await openCatalog(flushList([tourte, CURRY]), aSessionBody());

    const badges = cardsOf(view, 'Tourte au confit').flatMap(visibilityBadgesIn);

    expect(badges.length).toBeGreaterThan(0);
    expect(
      badges.map((badge) => [visibilityBadgeParts(badge).spoken, visibilityBadgeTitle(badge)]),
    ).toEqual(badges.map(() => [`Groupe ${longName}`, `Groupe ${longName}`]));
  });

  it('affiche comme du texte un nom de groupe qui ressemble à du HTML', async () => {
    const hostileName = '<img src=x onerror=alert(1)>';
    const piege = aGroupRecipe(
      { ...FAMILLE_MARTIN, name: hostileName },
      { id: 'piege', title: 'Tarte piégée' },
    );
    const { view } = await openCatalog(flushList([piege, CURRY]), aSessionBody());

    const badges = cardsOf(view, 'Tarte piégée').flatMap(visibilityBadgesIn);

    expect(badges.length).toBeGreaterThan(0);
    expect(badges.map((badge) => visibilityBadgeParts(badge).spoken)).toEqual(
      badges.map(() => `Groupe ${hostileName}`),
    );
    expect(badges.flatMap((badge) => Array.from(badge.querySelectorAll('img')))).toEqual([]);
  });

  it('cumule sur la carte le badge « Masqué » et celui du groupe d’une recette de groupe masquée', async () => {
    const masquee = aGroupRecipe(FAMILLE_MARTIN, {
      id: 'masquee',
      title: 'Crumble masqué',
      hiddenAt: '2026-11-13T09:30:00.000Z',
    });
    const { view } = await openCatalog(flushList([masquee, CURRY]), aSessionBody());

    const cards = cardsOf(view, 'Crumble masqué');

    expect(cards.length).toBeGreaterThan(0);
    expect(cards.map((card) => [hiddenBadgesIn(card).length, visibilityLabelsIn(card)])).toEqual(
      cards.map(() => [1, ['Groupe Famille Martin']]),
    );
  });

  it('ne présente aucune violation axe avec des badges de groupe, privée et masqué', async () => {
    const masquee = aGroupRecipe(FAMILLE_MARTIN, {
      id: 'masquee',
      title: 'Crumble masqué',
      hiddenAt: '2026-11-13T09:30:00.000Z',
    });
    const { fixture } = await openCatalog(flushList([...SERVED_MIX, masquee]), aSessionBody());
    const root = fixture.nativeElement as HTMLElement;

    const results = await axe.run(root, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(new Set(visibilityLabelsIn(root))).toEqual(new Set(['Groupe Famille Martin', 'Privée']));
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('CatalogPage — score « Recommandé » dans les résultats', () => {
  const TATIN = aRatedRecipe(80, 5, { id: 'tatin', title: 'Tarte tatin' });
  const TAJINE = aRecipe({ id: 'tajine', title: 'Tajine aux abricots' });
  const TIRAMISU = aRatedRecipe(0, 6, { id: 'tiramisu', title: 'Tiramisu raté' });

  const openResults = async () => {
    const mounted = await openCatalog(flushList([TATIN, TAJINE, TIRAMISU]));
    TestBed.inject(RecipeService).setActiveCategory('Tendances');
    await mounted.fixture.whenStable();
    return mounted;
  };

  const badgesOf = (view: CatalogView, title: string) =>
    cardsOf(view, title).flatMap(ratingBadgesIn).map(ratingBadgeParts);

  afterEach(() => {
    localStorage.clear();
  });

  it('montre le score servi sur la carte d’une recette qui a assez de votes', async () => {
    const { view } = await openResults();

    expect(badgesOf(view, 'Tarte tatin')).toEqual([
      { shown: '80% Recommandé', spoken: '80% Recommandé', readable: true },
    ]);
  });

  it('montre « Nouveau » sans pourcentage sur la carte d’une recette qui n’a pas assez de votes', async () => {
    const { view } = await openResults();

    expect(badgesOf(view, 'Tajine aux abricots')).toEqual([
      { shown: 'Nouveau', spoken: 'Nouveau, pas encore assez de votes', readable: true },
    ]);
  });

  it('montre « 0% Recommandé » plutôt que « Nouveau » pour une recette notée 0 %', async () => {
    const { view } = await openResults();

    expect(badgesOf(view, 'Tiramisu raté').map(({ shown }) => shown)).toEqual(['0% Recommandé']);
  });

  it('fait entendre le score dans le nom de la carte, après son titre', async () => {
    const { view } = await openResults();

    expect(view.queryAllByRole('link', { name: /Tarte tatin 80% Recommandé/ })).toEqual(
      cardsOf(view, 'Tarte tatin'),
    );
    expect(
      view.queryAllByRole('link', {
        name: /Tajine aux abricots Nouveau, pas encore assez de votes/,
      }),
    ).toEqual(cardsOf(view, 'Tajine aux abricots'));
  });

  it('ne présente aucune violation axe avec des cartes notées et nouvelles', async () => {
    const { root, view } = await openResults();

    const results = await axe.run(root, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(badgesOf(view, 'Tarte tatin').map(({ spoken }) => spoken)).toEqual(['80% Recommandé']);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('CatalogPage — score « Recommandé » dans la bannière et les carrousels', () => {
  const TATIN = aRatedRecipe(80, 5, { id: 'tatin', title: 'Tarte tatin' });
  const TAJINE = aRecipe({ id: 'tajine', title: 'Tajine aux abricots' });

  const heroOf = (root: HTMLElement): HTMLElement => {
    const hero = root.querySelector<HTMLElement>('app-hero-banner');
    if (hero === null) throw new Error('Aucune bannière');
    return hero;
  };

  afterEach(() => {
    localStorage.clear();
  });

  it('montre dans la bannière le score servi de la recette à l’affiche, et lui seul', async () => {
    const { root, view } = await openCatalog(flushList([TATIN, TAJINE]), aSessionBody());

    expect(level1Titles(view)).toEqual(['Tarte tatin']);
    expect(scoreIn(heroOf(root))).toEqual({
      badges: [{ shown: '80% Recommandé', spoken: '80% Recommandé', readable: true }],
      percentages: ['80%'],
    });
  });

  it('montre « Nouveau » sans aucun pourcentage dans la bannière d’une recette sans assez de votes', async () => {
    const { root, view } = await openCatalog(flushList([TAJINE, TATIN]), aSessionBody());

    expect(level1Titles(view)).toEqual(['Tajine aux abricots']);
    expect(scoreIn(heroOf(root))).toEqual({
      badges: [{ shown: 'Nouveau', spoken: 'Nouveau, pas encore assez de votes', readable: true }],
      percentages: [],
    });
  });

  it('montre « 80% Recommandé » sur chaque carte de carrousel d’une recette notée', async () => {
    const { view } = await openCatalog(flushList([TATIN, TAJINE]));

    const rated = {
      badges: [{ shown: '80% Recommandé', spoken: '80% Recommandé', readable: true }],
      percentages: ['80%'],
    };
    expect(cardsOf(view, 'Tarte tatin').map(scoreIn)).toEqual([rated, rated]);
  });

  it('montre « Nouveau » sans aucun pourcentage sur chaque carte de carrousel d’une recette sans assez de votes', async () => {
    const { view } = await openCatalog(flushList([TATIN, TAJINE]));

    const fresh = {
      badges: [{ shown: 'Nouveau', spoken: 'Nouveau, pas encore assez de votes', readable: true }],
      percentages: [],
    };
    expect(cardsOf(view, 'Tajine aux abricots').map(scoreIn)).toEqual([fresh]);
  });

  it('ne présente aucune violation axe avec une bannière et des cartes notées et nouvelles', async () => {
    const { root } = await openCatalog(flushList([TATIN, TAJINE]), aSessionBody());

    const results = await axe.run(root, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(ratingBadgesIn(root).map((badge) => ratingBadgeParts(badge).spoken)).toEqual([
      '80% Recommandé',
      '80% Recommandé',
      'Nouveau, pas encore assez de votes',
      '80% Recommandé',
    ]);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('CatalogPage — même score dans le carrousel et dans la fiche', () => {
  const TATIN = aRatedRecipe(80, 5, { id: 'tatin', title: 'Tarte tatin' });

  const openCatalogWithFiche = async () => {
    const { fixture } = await render('<app-catalog-page /><app-recipe-detail-modal />', {
      deferBlockBehavior: DeferBlockBehavior.Playthrough,
      imports: [CatalogPage, RecipeDetailModalComponent],
      providers: [
        // La carte mène à l'adresse de la fiche : la sortie du catalogue l'affiche.
        provideRouter([recipeRoute], withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
        { provide: VotesGateway, useClass: HttpVotesGateway },
        { provide: CommentsGateway, useClass: HttpCommentsGateway },
      ],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    await answerSession(httpMock, aSessionBody());
    TestBed.tick();
    httpMock.expectOne(LIST).flush([TATIN]);
    await answerAccountFavorites(httpMock, []);
    await fixture.whenStable();
    return { root: fixture.nativeElement as HTMLElement, fixture, httpMock };
  };

  const spokenIn = (element: Element) =>
    ratingBadgesIn(element).map((badge) => ratingBadgeParts(badge).spoken);

  afterEach(() => {
    localStorage.clear();
  });

  it('fait entendre le même score sur la carte du carrousel et dans la fiche qu’elle ouvre', async () => {
    const { root, fixture, httpMock } = await openCatalogWithFiche();
    const catalog = root.querySelector<HTMLElement>('app-catalog-page');
    const fiche = root.querySelector<HTMLElement>('app-recipe-detail-modal');
    if (catalog === null || fiche === null) throw new Error('Catalogue et fiche attendus');
    const [cardTitle] = within(catalog).getAllByRole('link', {
      name: 'Tarte tatin',
    });
    if (cardTitle === undefined) throw new Error('Aucune carte « Tarte tatin »');

    await userEvent.click(cardTitle);
    const votesRead = await vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(isVotesRead);
    });
    votesRead.flush(aTally({ up: 4, down: 1, rating: { kind: 'rated', percent: 80, votes: 5 } }));
    await answerComments(httpMock);
    await fixture.whenStable();

    expect({ carrousel: spokenIn(catalog), fiche: spokenIn(fiche) }).toEqual({
      carrousel: ['80% Recommandé', '80% Recommandé', '80% Recommandé'],
      fiche: ['80% Recommandé'],
    });
  });
});

describe('CatalogPage — accueil du visiteur', () => {
  const HERO_TITLE = 'Les recettes de votre famille méritent mieux qu’un carnet qui jaunit.';
  const HERO_SUBTITLE =
    'Importez une recette depuis un lien, partagez-la avec vos proches dans un groupe privé, et ne demandez plus jamais « tu mettais combien de beurre déjà ? ».';
  const SIGN_UP_ACTION = 'Créer mon carnet de famille';
  const EXPLORE_ACTION = 'Explorer les recettes';
  const ARGUMENTS = [
    'Importez en un clic une recette trouvée sur un site.',
    'Invitez votre famille par un simple lien, dans un groupe privé.',
    'Vos recettes restent les vôtres : compte supprimable à tout moment.',
  ];
  const CATALOGUE_TARGET = 'Recettes du catalogue';
  const TOP_ROW = /^Top \d+ des recettes/;
  const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

  const spacedText = (element: Element) => element.textContent.replace(/\s+/g, ' ').trim();
  const precedes = (first: Element, second: Element): boolean =>
    (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const heroRegions = (view: CatalogView) => view.queryAllByRole('region', { name: HERO_TITLE });

  afterEach(() => {
    localStorage.clear();
  });

  it('présente au visiteur une région nommée par son titre, seul titre de niveau 1 de la page', async () => {
    const { view } = await openCatalog(flushList(SERVED));

    const [hero] = heroRegions(view);
    if (hero === undefined) throw new Error('Aucune région d’accueil du visiteur');
    expect(hero.tagName).toBe('SECTION');
    expect(within(hero).getByRole('heading', { level: 1, name: HERO_TITLE })).toBeTruthy();
    expect(level1Titles(view)).toEqual([HERO_TITLE]);
  });

  it('dit au visiteur la promesse, les deux actions et les trois arguments, dans cet ordre', async () => {
    const { view } = await openCatalog(flushList(SERVED));

    const hero = within(view.getByRole('region', { name: HERO_TITLE }));
    const title = hero.getByRole('heading', { level: 1, name: HERO_TITLE });
    const subtitle = hero.getByText(/^Importez une recette depuis un lien/);
    const actions = [
      hero.getByRole('link', { name: SIGN_UP_ACTION }),
      hero.getByRole('link', { name: EXPLORE_ACTION }),
    ];
    const reasons = ARGUMENTS.map((reason) => hero.getByText(reason));

    expect(spacedText(subtitle)).toBe(HERO_SUBTITLE);
    expect(actions.map(spacedText)).toEqual([SIGN_UP_ACTION, EXPLORE_ACTION]);
    expect(reasons.map(spacedText)).toEqual(ARGUMENTS);
    const ordered = [title, subtitle, ...actions, ...reasons];
    const inDocumentOrder = [...ordered].sort((first, second) =>
      precedes(first, second) ? -1 : 1,
    );
    expect(inDocumentOrder.map((element) => ordered.indexOf(element))).toEqual([
      0, 1, 2, 3, 4, 5, 6,
    ]);
  });

  it('montre au visiteur les rangées du catalogue sous l’accueil', async () => {
    const { view } = await openCatalog(
      flushList([aRatedRecipe(90, 8, { id: 'r-1', title: SERVED_TITLE })]),
    );

    const hero = view.getByRole('region', { name: HERO_TITLE });
    const topRow = view.getByRole('heading', { level: 2, name: TOP_ROW });

    expect(precedes(hero, topRow)).toBe(true);
    expect(
      view.getAllByRole('heading', { level: 3, name: new RegExp(`^${SERVED_TITLE}`) }).length,
    ).toBeGreaterThan(0);
  });

  it('n’affiche aucun Top tant qu’aucune recette du catalogue n’est notée', async () => {
    const { view } = await openCatalog(flushList(SERVED));

    expect(view.queryAllByRole('heading', { level: 2, name: TOP_ROW })).toEqual([]);
  });

  it('montre à l’utilisateur connecté la bannière de recette, sans l’accueil du visiteur', async () => {
    const { view } = await openCatalog(flushList(SERVED), aSessionBody());

    expect(level1Titles(view)).toEqual([SERVED_TITLE]);
    expect(heroRegions(view)).toEqual([]);
    expect(view.queryAllByRole('heading', { name: CATALOGUE_TARGET })).toEqual([]);
  });

  it('reste sur le chargement tant que la session est inconnue, puis montre l’accueil du visiteur', async () => {
    const { view, httpMock, answerList } = await mountCatalog();
    TestBed.tick();
    const whileUnknown = {
      loading: view.queryAllByText(LOADING_STATUS).length,
      titles: level1Titles(view),
      heroes: heroRegions(view).length,
    };

    await answerSession(httpMock, null);
    await answerList(flushList(SERVED));

    expect(whileUnknown).toEqual({ loading: 1, titles: [], heroes: 0 });
    expect(level1Titles(view)).toEqual([HERO_TITLE]);
  });

  it('ne montre à aucun moment l’accueil du visiteur à l’utilisateur connecté qui arrive', async () => {
    const { view, root, httpMock, answerList } = await mountCatalog();
    const added: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) added.push(node.textContent ?? '');
      }
    });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    TestBed.tick();

    await answerSession(httpMock, aSessionBody());
    await answerList(flushList(SERVED));
    for (const record of observer.takeRecords()) {
      for (const node of record.addedNodes) added.push(node.textContent ?? '');
    }
    observer.disconnect();

    expect(added.filter((text) => text.includes(HERO_TITLE))).toEqual([]);
    expect(level1Titles(view)).toEqual([SERVED_TITLE]);
  });

  it('montre au visiteur les résultats d’une recherche, sans l’accueil', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));

    TestBed.inject(RecipeService).setSearchQuery('risotto');
    await fixture.whenStable();

    expect(view.getAllByRole('heading', { level: 1 }).map(spacedText)).toEqual([
      'Résultats pour « risotto »',
    ]);
    expect(heroRegions(view)).toEqual([]);
  });

  it('ne présente aucune violation axe sur l’accueil du visiteur', async () => {
    const { root, view } = await openCatalog(flushList(SERVED));

    const results = await axe.run(root, {
      runOnly: { type: 'tag', values: WCAG_22_AA },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(heroRegions(view)).toHaveLength(1);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });

  it('envoie le visiteur s’inscrire avec un retour vers ses groupes', async () => {
    const { view } = await openCatalog(flushList(SERVED));

    const hero = within(view.getByRole('region', { name: HERO_TITLE }));

    expect(hero.getByRole('link', { name: SIGN_UP_ACTION }).getAttribute('href')).toBe(
      '/inscription?returnUrl=%2Fgroupes',
    );
  });

  describe('« Explorer les recettes »', () => {
    const FIRST_ROW = /^Tendances actuelles sur RecetteFlix/;
    let startHref = '';

    const describeElement = (element: Element | null) =>
      element === null ? 'aucun' : `${element.tagName} ${spacedText(element)}`;

    beforeEach(() => {
      startHref = location.href;
    });

    afterEach(() => {
      history.replaceState(null, '', startHref);
    });

    it.each([
      {
        geste: 'au clic',
        activate: async (link: HTMLElement) => {
          await userEvent.click(link);
        },
      },
      {
        geste: 'à la touche Entrée',
        activate: async (link: HTMLElement) => {
          link.focus();
          await userEvent.keyboard('{Enter}');
        },
      },
    ])(
      'amène le focus sur « Recettes du catalogue » $geste, sans quitter la page',
      async ({ activate }) => {
        const { view } = await openCatalog(flushList(SERVED));
        const router = TestBed.inject(Router);
        const started: string[] = [];
        const subscription = router.events.subscribe((event) => {
          if (event instanceof NavigationStart) started.push(event.url);
        });
        const link = within(view.getByRole('region', { name: HERO_TITLE })).getByRole('link', {
          name: EXPLORE_ACTION,
        });

        await activate(link);
        subscription.unsubscribe();

        expect({
          focused: describeElement(document.activeElement),
          url: router.url,
          started,
          href: location.href,
          linkText: spacedText(link),
        }).toEqual({
          focused: `H2 ${CATALOGUE_TARGET}`,
          url: '/',
          started: [],
          href: startHref,
          linkText: EXPLORE_ACTION,
        });
        expect(document.activeElement).toBe(
          view.getByRole('heading', { level: 2, name: CATALOGUE_TARGET }),
        );
        expect(view.getByRole('link', { name: EXPLORE_ACTION })).toBe(link);
      },
    );

    it.each(['ctrlKey', 'metaKey', 'shiftKey', 'altKey'] as const)(
      'laisse au navigateur le clic avec %s, pour ouvrir le lien ailleurs',
      async (modifier) => {
        const { view } = await openCatalog(flushList(SERVED));
        const link = within(view.getByRole('region', { name: HERO_TITLE })).getByRole('link', {
          name: EXPLORE_ACTION,
        });
        const click = new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          [modifier]: true,
        });

        const target = view.getByRole('heading', { level: 2, name: CATALOGUE_TARGET });

        link.dispatchEvent(click);

        expect({
          prevented: click.defaultPrevented,
          targetFocused: document.activeElement === target,
        }).toEqual({ prevented: false, targetFocused: false });
      },
    );

    it('place « Recettes du catalogue » entre l’accueil et la première rangée', async () => {
      const { view } = await openCatalog(flushList(SERVED));

      const hero = view.getByRole('region', { name: HERO_TITLE });
      const target = view.getByRole('heading', { level: 2, name: CATALOGUE_TARGET });
      const firstRow = view.getByRole('heading', { level: 2, name: FIRST_ROW });

      expect([precedes(hero, target), precedes(target, firstRow)]).toEqual([true, true]);
    });
  });
});

describe('CatalogPage — photos des cartes à leur taille', () => {
  const UNSPLASH = 'https://images.unsplash.com/photo-1641848421637-713a3eb9c6cc';
  const SENT = 'https://recetteflix.nedellec-julien.fr/photos/recipes/a.webp';
  const SERVED = [
    aRecipe({ id: 'u', title: 'Tarte Tatin', imageUrl: `${UNSPLASH}?w=1600&q=80` }),
    aRecipe({ id: 's', title: 'Flan maison', imageUrl: SENT }),
  ];
  const photosOf = (view: CatalogView, title: string) =>
    view.getAllByRole('img', { name: title }).map((img) => ({
      src: img.getAttribute('src'),
      srcset: img.getAttribute('srcset'),
      sizes: img.getAttribute('sizes'),
    }));
  const carousel = (view: CatalogView) => {
    const row = view
      .getByRole('heading', { level: 2, name: /^Tendances actuelles/ })
      .closest('section');
    if (row === null) throw new Error('Rangée « Tendances » sans section');
    return within(row);
  };
  const resizedCard = (sizes: string) => ({
    src: `${UNSPLASH}?w=640&q=75&auto=format`,
    srcset: [320, 480, 640, 960]
      .map((width) => `${UNSPLASH}?w=${String(width)}&q=75&auto=format ${String(width)}w`)
      .join(', '),
    sizes,
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('demande à Unsplash la photo à la taille de chaque carte de carrousel', async () => {
    const { view } = await openCatalog(flushList(SERVED));

    expect(photosOf(carousel(view), 'Tarte Tatin')).toEqual([
      resizedCard('(min-width: 768px) 256px, (min-width: 640px) 224px, 192px'),
    ]);
  });

  it('garde telle quelle la photo envoyée sur le site d’une carte de carrousel', async () => {
    const { view } = await openCatalog(flushList(SERVED));

    // Sans srcset, le navigateur ignore sizes : seule la photo compte.
    expect(
      photosOf(carousel(view), 'Flan maison').map(({ src, srcset }) => ({ src, srcset })),
    ).toEqual([{ src: SENT, srcset: null }]);
  });

  it('demande à Unsplash la photo à la taille d’une carte de la grille de résultats', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));

    TestBed.inject(RecipeService).setSearchQuery('tarte');
    await fixture.whenStable();

    expect(photosOf(view, 'Tarte Tatin')).toEqual([
      resizedCard(
        '(min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 640px) 33vw, 50vw',
      ),
    ]);
  });
});
