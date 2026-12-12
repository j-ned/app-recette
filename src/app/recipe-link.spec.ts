import { ApplicationRef } from '@angular/core';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Title } from '@angular/platform-browser';
import { NavigationEnd, Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import { App } from './app';
import { routes } from './app.routes';
import { HOME_TITLE } from './core/routing/page-title';
import type { Recipe } from './core/models/recipe.model';
import { NotificationStore } from './core/notifications/notification-store';
import { shownNotices } from './core/notifications/testing/shown-notices';
import { RecipeGateway } from './features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from './features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from './features/auth/domain/auth.gateway';
import { HttpAuthGateway } from './features/auth/infra/http-auth.gateway';
import { FavoritesGateway } from './features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from './features/favorites/infra/http-favorites.gateway';
import { UnreadMessagesGateway } from './features/messages/domain/unread-messages.gateway';
import { HttpUnreadMessagesGateway } from './features/messages/infra/http-unread-messages.gateway';
import { VotesGateway } from './features/recipe-feedback/domain/votes.gateway';
import { HttpVotesGateway } from './features/recipe-feedback/infra/http-votes.gateway';
import { CommentsGateway } from './features/recipe-feedback/domain/comments.gateway';
import { HttpCommentsGateway } from './features/recipe-feedback/infra/http-comments.gateway';
import { answerSession, refuse } from './features/auth/testing/auth-page.harness';
import { aSessionBody } from './features/auth/testing/session-body.builder';
import { answerAccountFavorites } from './features/favorites/testing/favorites-http';
import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRecipe,
} from './features/recipes/testing/recipe.builder';
import {
  aCommentPage,
  aTally,
  isCommentsRead,
  isVotesRead,
} from './features/recipe-feedback/testing/feedback-http';

const LIST = { method: 'GET', url: '/api/recipes' };
const readOne = (id: string) => ({ method: 'GET', url: `/api/recipes/${id}` });

const RISOTTO = aRecipe({ id: 'r-risotto', title: 'Risotto aux cèpes', category: 'Végétarien' });
const DAL = aRecipe({ id: 'r-dal', title: 'Dal de lentilles corail', category: 'Végétarien' });
const PARTAGEE = aRecipe({ id: 'r-partagee', title: 'Tatin de mamie', category: 'Tendances' });

const NOT_FOUND = refuse(404, { type: 'about:blank', title: 'Introuvable', status: 404 });

const boot = async ({
  catalogue = [RISOTTO, DAL],
  session = null,
}: { catalogue?: readonly Recipe[]; session?: object | null } = {}) => {
  TestBed.configureTestingModule({
    deferBlockBehavior: DeferBlockBehavior.Playthrough,
    providers: [
      provideRouter(routes, withComponentInputBinding()),
      provideLocationMocks(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      { provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway },
      { provide: VotesGateway, useClass: HttpVotesGateway },
      { provide: CommentsGateway, useClass: HttpCommentsGateway },
    ],
  });
  const fixture = TestBed.createComponent(App);
  const httpMock = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  const location = TestBed.inject(Location);
  await answerSession(httpMock, session);
  TestBed.tick();
  httpMock.expectOne(LIST).flush(catalogue);
  await answerAccountFavorites(httpMock, []);
  await fixture.whenStable();

  const root = fixture.nativeElement as HTMLElement;
  const view = within(root);
  // La fiche ouverte lit ses votes et ses commentaires : sans réponse, l'application reste instable.
  const answerFicheReads = async () => {
    TestBed.tick();
    await Promise.resolve();
    for (const req of httpMock.match(isVotesRead)) req.flush(aTally());
    for (const req of httpMock.match(isCommentsRead)) req.flush(aCommentPage());
  };
  // Son @defer peut lancer ces lectures après coup (module pas encore chargé) : on répond jusqu'au calme.
  const appRef = TestBed.inject(ApplicationRef);
  const settle = async () => {
    await vi.waitFor(async () => {
      await answerFicheReads();
      expect(await firstValueFrom(appRef.isStable)).toBe(true);
    });
    await fixture.whenStable();
  };
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    await settle();
  };
  // Comme au démarrage de l'application : le routeur se met à écouter l'historique.
  router.initialNavigation();
  await settle();

  // Le routeur traite un retour d'historique dans une tâche différée : on attend la fin de la navigation.
  const navigated = () =>
    firstValueFrom(router.events.pipe(filter((event) => event instanceof NavigationEnd)));
  const travel = async (move: () => unknown) => {
    const landed = navigated();
    await move();
    await landed;
    await settle();
  };
  const fiche = (title: string) => view.queryByRole('dialog', { name: title });
  const title = () => TestBed.inject(Title).getTitle();
  const notices = () => shownNotices(TestBed.inject(NotificationStore));
  return { fixture, httpMock, router, location, view, settle, go, travel, fiche, title, notices };
};

describe('Une adresse par recette', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ouvre la fiche d’une recette absente du catalogue chargé en la lisant au serveur', async () => {
    const app = await boot({ catalogue: [RISOTTO] });

    const arrival = app.router.navigateByUrl('/recettes/r-partagee');
    const read = await vi.waitFor(() => app.httpMock.expectOne(readOne('r-partagee')));
    read.flush(PARTAGEE);
    await arrival;
    await app.settle();

    expect(app.router.url).toBe('/recettes/r-partagee');
    expect(app.fiche('Tatin de mamie')).not.toBeNull();
    expect(app.title()).toBe('Tatin de mamie | RecetteFlix');
  });

  it('ouvre la fiche d’une recette du catalogue sans la relire au serveur', async () => {
    const app = await boot();

    await app.go('/recettes/r-risotto');

    app.httpMock.expectNone(readOne('r-risotto'));
    expect(app.fiche('Risotto aux cèpes')).not.toBeNull();
    expect(app.title()).toBe('Risotto aux cèpes | RecetteFlix');
  });

  it('présente chaque recette du catalogue comme un lien vers son adresse', async () => {
    const app = await boot();

    const links = app.view.getAllByRole('link', { name: 'Risotto aux cèpes' });

    expect(links.length).toBeGreaterThan(0);
    for (const link of links) expect(link.getAttribute('href')).toBe('/recettes/r-risotto');
  });

  it('présente les résultats de recherche comme des liens vers leur adresse', async () => {
    const app = await boot();

    await app.go('/?vegetarien=1');

    const link = app.view.getByRole('link', { name: /Risotto aux cèpes/ });
    expect(link.getAttribute('href')).toBe('/recettes/r-risotto');
  });

  it('le bouton « Détails » de la bannière mène à l’adresse de sa recette', async () => {
    const app = await boot({ catalogue: [RISOTTO], session: aSessionBody() });

    const details = app.view.getByRole('link', { name: 'Détails' });

    expect(details.getAttribute('href')).toBe('/recettes/r-risotto');
  });

  it('suivre le lien d’une carte ouvre la fiche à son adresse', async () => {
    const app = await boot();

    const [link] = app.view.getAllByRole('link', { name: 'Risotto aux cèpes' });
    if (link === undefined) throw new Error('aucun lien vers le risotto');
    await userEvent.click(link);
    await app.settle();

    expect(app.router.url).toBe('/recettes/r-risotto');
    expect(app.fiche('Risotto aux cèpes')).not.toBeNull();
  });

  it('fermer une fiche ouverte depuis une carte revient à l’accueil par l’historique', async () => {
    const app = await boot();
    const [link] = app.view.getAllByRole('link', { name: 'Risotto aux cèpes' });
    if (link === undefined) throw new Error('aucun lien vers le risotto');
    await userEvent.click(link);
    await app.settle();

    await app.travel(() => userEvent.click(app.view.getByRole('button', { name: 'Fermer' })));

    expect(app.router.url).toBe('/');
    expect(app.fiche('Risotto aux cèpes')).toBeNull();
    expect(app.title()).toBe(HOME_TITLE);
    await app.travel(() => {
      app.location.forward();
    });
    expect(app.router.url).toBe('/recettes/r-risotto');
  });

  it('fermer une fiche ouverte par son adresse ramène à l’accueil', async () => {
    const app = await boot();
    await app.go('/recettes/r-risotto');

    await userEvent.click(app.view.getByRole('button', { name: 'Fermer' }));
    await app.settle();

    expect(app.router.url).toBe('/');
    expect(app.fiche('Risotto aux cèpes')).toBeNull();
    expect(app.title()).toBe(HOME_TITLE);
  });

  it('« Précédent » du navigateur ferme la fiche', async () => {
    const app = await boot();
    await app.go('/recettes/r-risotto');
    const opened = app.fiche('Risotto aux cèpes');

    await app.travel(() => {
      app.location.back();
    });

    expect(opened).not.toBeNull();
    expect(app.router.url).toBe('/');
    expect(app.fiche('Risotto aux cèpes')).toBeNull();
  });

  it('ouvrir une recette similaire remplace l’adresse sans empiler l’historique', async () => {
    const app = await boot();
    await app.go('/recettes/r-risotto');

    const fiche = app.fiche('Risotto aux cèpes');
    if (fiche === null) throw new Error('fiche du risotto absente');
    await userEvent.click(within(fiche).getByRole('link', { name: /Dal de lentilles corail/ }));
    await app.settle();

    expect(app.router.url).toBe('/recettes/r-dal');
    expect(app.fiche('Dal de lentilles corail')).not.toBeNull();
    expect(app.title()).toBe('Dal de lentilles corail | RecetteFlix');
    await app.travel(() => {
      app.location.back();
    });
    expect(app.router.url).toBe('/');
    expect(app.fiche('Dal de lentilles corail')).toBeNull();
  });

  const UNREACHED = '/recette-introuvable?recette=r-inconnue';
  const arriveAt = async (app: Awaited<ReturnType<typeof boot>>, answer: typeof NOT_FOUND) => {
    const arrival = app.router.navigateByUrl('/recettes/r-inconnue');
    answer(await vi.waitFor(() => app.httpMock.expectOne(readOne('r-inconnue'))));
    await arrival;
    await app.settle();
  };
  const content = (app: Awaited<ReturnType<typeof boot>>) => within(app.view.getByRole('main'));

  it('une recette introuvable mène le visiteur à une page qui propose de se connecter', async () => {
    const app = await boot();

    await arriveAt(app, NOT_FOUND);

    expect(app.router.url).toBe(UNREACHED);
    expect(app.title()).toBe('Recette introuvable | RecetteFlix');
    expect(
      content(app).getByRole('heading', { level: 1, name: 'Recette introuvable' }),
    ).toBeTruthy();
    expect(content(app).getByRole('link', { name: 'Se connecter' }).getAttribute('href')).toBe(
      '/connexion?returnUrl=%2Frecettes%2Fr-inconnue',
    );
    expect(
      content(app).getByRole('link', { name: 'Voir toutes les recettes' }).getAttribute('href'),
    ).toBe('/');
    expect(app.view.queryByRole('dialog')).toBeNull();
    expect(app.notices()).toEqual([]);
  });

  it('une recette introuvable ne propose pas de se connecter à une personne connectée', async () => {
    const app = await boot({ session: aSessionBody() });

    await arriveAt(app, NOT_FOUND);

    expect(app.router.url).toBe(UNREACHED);
    expect(
      content(app).getByRole('heading', { level: 1, name: 'Recette introuvable' }),
    ).toBeTruthy();
    expect(content(app).queryAllByRole('link', { name: 'Se connecter' })).toEqual([]);
    expect(content(app).getByRole('link', { name: 'Voir toutes les recettes' })).toBeTruthy();
    expect(app.notices()).toEqual([]);
  });

  it('une panne du serveur ramène toujours à l’accueil avec un message d’erreur', async () => {
    const app = await boot();

    await arriveAt(app, refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 }));

    expect(app.router.url).toBe('/');
    expect(app.notices().map(({ kind }) => kind)).toEqual(['error']);
  });

  it('sans recette dans l’adresse, la page propose la connexion sans retour', async () => {
    const app = await boot();

    await app.go('/recette-introuvable');

    expect(content(app).getByRole('link', { name: 'Se connecter' }).getAttribute('href')).toBe(
      '/connexion',
    );
  });
});

describe('Partager une recette depuis sa fiche', () => {
  const SHARE = 'Partager la recette';
  const TATIN_GROUPE = aGroupRecipe(FAMILLE_MARTIN, { id: 'r-tatin', title: 'Tarte tatin' });
  const SECRETE = aPrivateRecipe({ id: 'r-secrete', title: 'Sauce secrète' });
  const linkOf = (id: string) => new URL(`/recettes/${id}`, document.baseURI).href;

  const openFiche = async (recipe: Recipe) => {
    const app = await boot({ catalogue: [RISOTTO, DAL, TATIN_GROUPE, SECRETE] });
    await app.go(`/recettes/${recipe.id}`);
    const fiche = app.fiche(recipe.title);
    if (fiche === null) throw new Error(`fiche « ${recipe.title} » absente`);
    const share = async () => {
      await userEvent.click(within(fiche).getByRole('button', { name: SHARE }));
      await app.settle();
    };
    const menu = () => within(fiche).getByRole('group', { name: `Partager « ${recipe.title} »` });
    const copy = async () => {
      await userEvent.click(within(menu()).getByRole('button', { name: 'Copier le lien' }));
      await app.settle();
    };
    return { ...app, fiche: within(fiche), share, menu, copy };
  };

  const withNativeShare = (share: (data: ShareData) => Promise<void>) => {
    const spy = vi.fn(share);
    Object.defineProperty(navigator, 'share', { value: spy, configurable: true });
    return spy;
  };

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'share');
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('ne propose pas de partager une recette privée', async () => {
    const app = await openFiche(SECRETE);

    expect(app.fiche.queryByRole('button', { name: SHARE })).toBeNull();
  });

  it('sans partage natif, ouvre un menu avec WhatsApp, Facebook, Pinterest, l’e-mail et la copie', async () => {
    userEvent.setup();
    const app = await openFiche(RISOTTO);

    await app.share();

    const menu = within(app.menu());
    expect(menu.getAllByRole('link').map((link) => link.textContent.trim())).toEqual([
      'WhatsApp',
      'Facebook',
      'Pinterest',
      'E-mail',
    ]);
    expect(menu.getByRole('link', { name: 'WhatsApp' }).getAttribute('href')).toBe(
      `https://wa.me/?text=${encodeURIComponent(`Risotto aux cèpes ${linkOf('r-risotto')}`)}`,
    );
    expect(menu.getByRole('link', { name: 'Facebook' }).getAttribute('target')).toBe('_blank');
    expect(menu.getByRole('link', { name: 'Facebook' }).getAttribute('rel')).toBe(
      'noopener noreferrer',
    );
    expect(menu.getByRole('button', { name: 'Copier le lien' })).toBeTruthy();
    expect(app.fiche.getByRole('button', { name: SHARE }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    await expect(navigator.clipboard.readText()).resolves.toBe('');
    expect(app.notices()).toEqual([]);
  });

  it('ne propose ni Facebook ni Pinterest pour une recette de groupe', async () => {
    userEvent.setup();
    const app = await openFiche(TATIN_GROUPE);

    await app.share();

    expect(
      within(app.menu())
        .getAllByRole('link')
        .map((link) => link.textContent.trim()),
    ).toEqual(['WhatsApp', 'E-mail']);
  });

  it('« Copier le lien » copie l’adresse de la recette, le confirme et ferme le menu', async () => {
    userEvent.setup();
    const app = await openFiche(RISOTTO);

    await app.share();
    await app.copy();

    expect(app.fiche.queryByRole('group', { name: 'Partager « Risotto aux cèpes »' })).toBeNull();
    await expect(navigator.clipboard.readText()).resolves.toBe(linkOf('r-risotto'));
    expect(app.notices()).toEqual([{ kind: 'success', text: 'Lien de la recette copié.' }]);
  });

  it('prévient que seuls les membres du groupe ouvriront le lien d’une recette de groupe', async () => {
    userEvent.setup();
    const app = await openFiche(TATIN_GROUPE);

    await app.share();
    await app.copy();

    await expect(navigator.clipboard.readText()).resolves.toBe(linkOf('r-tatin'));
    expect(app.notices()).toEqual([
      {
        kind: 'success',
        text: 'Lien copié : seuls les membres de « Famille Martin » pourront l’ouvrir.',
      },
    ]);
  });

  it('ouvre le partage natif avec le titre et l’adresse, sans copier ni afficher de message', async () => {
    userEvent.setup();
    const nativeShare = withNativeShare(() => Promise.resolve());
    const app = await openFiche(RISOTTO);

    await app.share();

    expect(nativeShare).toHaveBeenCalledWith({
      title: 'Risotto aux cèpes',
      url: linkOf('r-risotto'),
    });
    await expect(navigator.clipboard.readText()).resolves.toBe('');
    expect(app.notices()).toEqual([]);
  });

  it('n’affiche rien quand la personne annule le partage natif', async () => {
    userEvent.setup();
    withNativeShare(() => Promise.reject(new DOMException('Annulé', 'AbortError')));
    const app = await openFiche(RISOTTO);

    await app.share();

    await expect(navigator.clipboard.readText()).resolves.toBe('');
    expect(app.notices()).toEqual([]);
  });

  it('copie le lien quand le partage natif échoue autrement que par une annulation', async () => {
    userEvent.setup();
    withNativeShare(() => Promise.reject(new DOMException('Refusé', 'NotAllowedError')));
    const app = await openFiche(RISOTTO);

    await app.share();

    await expect(navigator.clipboard.readText()).resolves.toBe(linkOf('r-risotto'));
    expect(app.notices()).toEqual([{ kind: 'success', text: 'Lien de la recette copié.' }]);
  });

  it('donne le lien à copier à la main quand le presse-papiers refuse l’écriture', async () => {
    userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
      new DOMException('Écriture refusée', 'NotAllowedError'),
    );
    const app = await openFiche(RISOTTO);

    await app.share();
    await app.copy();

    expect(app.notices()).toEqual([
      {
        kind: 'warning',
        text: `Copie impossible. Lien de la recette : ${linkOf('r-risotto')}`,
      },
    ]);
  });

  it('Échap ferme le menu de partage et rend le focus au bouton', async () => {
    const user = userEvent.setup();
    const app = await openFiche(RISOTTO);
    await app.share();

    await user.keyboard('{Escape}');
    await app.settle();

    expect(app.fiche.queryByRole('group', { name: 'Partager « Risotto aux cèpes »' })).toBeNull();
    const button = app.fiche.getByRole('button', { name: SHARE });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
  });

  it('un clic à côté ferme le menu de partage', async () => {
    const user = userEvent.setup();
    const app = await openFiche(RISOTTO);
    await app.share();

    await user.click(document.body);
    await app.settle();

    expect(app.fiche.queryByRole('group', { name: 'Partager « Risotto aux cèpes »' })).toBeNull();
  });

  it('avec le partage natif, n’ouvre pas de menu', async () => {
    userEvent.setup();
    withNativeShare(() => Promise.resolve());
    const app = await openFiche(RISOTTO);

    await app.share();

    expect(app.fiche.queryByRole('group', { name: 'Partager « Risotto aux cèpes »' })).toBeNull();
  });
});
