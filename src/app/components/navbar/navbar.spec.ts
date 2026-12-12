import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { NavbarComponent } from './navbar';
import { RecipeService } from '../../core/services/recipe.service';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { answerSession as answerSessionRequest } from '../../features/auth/testing/auth-page.harness';
import { FavoritesGateway } from '../../features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../features/favorites/infra/http-favorites.gateway';
import { answerAccountFavorites } from '../../features/favorites/testing/favorites-http';
import { anUnreadCount, isUnreadMessagesRead } from '../../features/messages/testing/messages-http';
import { UnreadMessagesGateway } from '../../features/messages/domain/unread-messages.gateway';
import { HttpUnreadMessagesGateway } from '../../features/messages/infra/http-unread-messages.gateway';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';

const GET_SESSION = { method: 'GET', url: '/api/auth/get-session' };
const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const LIST = { method: 'GET', url: '/api/recipes' };

type Reply = (req: ReturnType<HttpTestingController['expectOne']>) => void;

const renderNavbar = async () => {
  localStorage.clear();
  const result = await render(NavbarComponent, {
    providers: [
      provideRouter([
        { path: '', pathMatch: 'full', children: [] },
        { path: 'connexion', children: [] },
        { path: 'compte', children: [] },
      ]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      { provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const view = within(result.fixture.nativeElement as HTMLElement);
  const answerCatalogue = async (): Promise<void> => {
    TestBed.tick();
    for (const req of httpMock.match(LIST)) req.flush([]);
    for (const req of httpMock.match(isUnreadMessagesRead)) req.flush(anUnreadCount());
    await answerAccountFavorites(httpMock);
  };
  const answerSession = async (body: object | null): Promise<void> => {
    await answerSessionRequest(httpMock, body);
    await answerCatalogue();
    await result.fixture.whenStable();
  };
  return { ...result, httpMock, view, answerSession, answerCatalogue };
};

describe('NavbarComponent — session', () => {
  it('n’affiche ni connexion ni déconnexion tant que la session est inconnue', async () => {
    const { view, httpMock } = await renderNavbar();

    httpMock.expectOne(GET_SESSION);

    expect(view.queryByRole('link', { name: 'Se connecter' })).toBeNull();
    expect(view.queryByRole('button', { name: 'Se déconnecter' })).toBeNull();
  });

  it('propose « Se connecter » vers /connexion à un visiteur anonyme', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    const link = view.getByRole('link', { name: 'Se connecter' });
    expect(link.getAttribute('href')).toBe('/connexion');
    expect(view.queryByRole('button', { name: 'Se déconnecter' })).toBeNull();
  });

  it('mène à la page de connexion quand le visiteur clique « Se connecter »', async () => {
    const { view, answerSession, fixture } = await renderNavbar();
    await answerSession(null);

    await userEvent.click(view.getByRole('link', { name: 'Se connecter' }));
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/connexion');
  });

  it('montre le nom de l’utilisateur connecté et « Se déconnecter »', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    expect(view.getByText('Ana Lefèvre')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
    expect(view.queryByRole('link', { name: 'Se connecter' })).toBeNull();
  });

  it('mène l’utilisateur connecté à son espace par le lien « Mon compte »', async () => {
    const { view, answerSession, fixture } = await renderNavbar();
    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));
    const link = view.getByRole('link', { name: 'Mon compte, Ana Lefèvre' });

    await userEvent.click(link);
    await fixture.whenStable();

    expect(link.getAttribute('href')).toBe('/compte');
    expect(TestBed.inject(Router).url).toBe('/compte');
  });

  it('ne propose pas « Mon compte » à un visiteur anonyme', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    expect(view.queryByRole('link', { name: /^Mon compte/ })).toBeNull();
  });

  it('déconnecte côté serveur, repasse en visiteur anonyme et annonce la déconnexion', async () => {
    const { view, answerSession, httpMock } = await renderNavbar();
    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    httpMock.expectOne(SIGN_OUT).flush({ success: true });

    const link = await view.findByRole('link', { name: 'Se connecter' });
    expect(link.getAttribute('href')).toBe('/connexion');
    expect(view.queryByText('Ana Lefèvre')).toBeNull();
    expect(view.queryByRole('button', { name: 'Se déconnecter' })).toBeNull();
    expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([
      { kind: 'info', text: 'Déconnexion effectuée.' },
    ]);
  });

  it('rend le focus au lien « Se connecter » après une déconnexion réussie', async () => {
    const { view, answerSession, answerCatalogue, httpMock, fixture } = await renderNavbar();
    await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    httpMock.expectOne(SIGN_OUT).flush({ success: true });
    const link = await view.findByRole('link', { name: 'Se connecter' });
    await answerCatalogue();
    await fixture.whenStable();

    expect(document.activeElement).toBe(link);
  });

  it.each<[string, Reply, string]>([
    [
      'une erreur serveur',
      (req) => {
        req.flush(null, { status: 500, statusText: 'Internal Server Error' });
      },
      'Le service est indisponible. Réessayez plus tard.',
    ],
    [
      'une panne réseau',
      (req) => {
        req.error(new ProgressEvent('error'));
      },
      'Connexion au serveur impossible. Vérifiez votre réseau.',
    ],
  ])(
    'reste connecté et notifie l’échec de la déconnexion, sans alerte en double, après %s',
    async (_case, reply, text) => {
      const { view, answerSession, httpMock, fixture } = await renderNavbar();
      await answerSession(aSessionBody({ name: 'Ana Lefèvre' }));

      await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
      reply(httpMock.expectOne(SIGN_OUT));

      await vi.waitFor(() => {
        expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([{ kind: 'error', text }]);
      });
      await fixture.whenStable();
      expect(view.queryAllByRole('alert')).toEqual([]);
      expect(view.getByText('Ana Lefèvre')).toBeTruthy();
      expect(view.getByRole('button', { name: 'Se déconnecter' })).toBeTruthy();
    },
  );
});

describe('NavbarComponent — photo de profil', () => {
  const PHOTO = 'https://recetteflix.test/photos/avatars/0b9c6c1e-3f0a-4c5e-9a1b-000000000001.webp';

  it('montre la photo de profil, décorative, dans le lien « Mon compte » à la place de l’icône', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(aSessionBody({ name: 'Ana Lefèvre', image: PHOTO }));

    const link = view.getByRole('link', { name: 'Mon compte, Ana Lefèvre' });
    const photos = Array.from(link.querySelectorAll('img'));
    expect(photos.map((img) => [img.getAttribute('src'), img.getAttribute('alt')])).toEqual([
      [PHOTO, ''],
    ]);
    expect(link.querySelectorAll('svg')).toHaveLength(0);
  });

  it('garde l’icône du lien « Mon compte » sans photo de profil', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(aSessionBody({ name: 'Ana Lefèvre', image: null }));

    const link = view.getByRole('link', { name: 'Mon compte, Ana Lefèvre' });
    expect(link.querySelectorAll('img')).toHaveLength(0);
    expect(link.querySelectorAll('svg')).toHaveLength(1);
  });
});

describe('NavbarComponent — ajout de recette', () => {
  it.each([
    ['à un visiteur anonyme', null],
    ['à un utilisateur connecté', aSessionBody()],
  ])(
    'propose « Créer Recette » comme lien vers la fenêtre d’ajout %s',
    async (_case: string, body: object | null) => {
      const { view, answerSession } = await renderNavbar();

      await answerSession(body);

      const link = view.getByRole('link', { name: 'Créer Recette' });
      expect(link.getAttribute('href')).toBe('/recettes/nouvelle');
    },
  );
});

describe('NavbarComponent — logo', () => {
  it('montre la cocotte comme image du logo', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    const logo = view.getByRole('link', { name: /RECETTEFLIX/i });
    const images = Array.from(logo.querySelectorAll('img'), (img) => ({
      src: img.getAttribute('src'),
      alt: img.getAttribute('alt'),
    }));
    expect(images).toEqual([{ src: 'logo-cocotte.svg', alt: '' }]);
  });

  it('nomme le logo « RECETTEFLIX » sans lettre parasite pour les lecteurs d’écran', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    expect(view.getByRole('link', { name: 'RECETTEFLIX' })).toBeInstanceOf(HTMLAnchorElement);
  });

  it('mène à l’accueil par une vraie adresse, que Ctrl+clic ouvre dans un onglet', async () => {
    const { view, answerSession } = await renderNavbar();
    await answerSession(null);
    const logo = view.getByRole('link', { name: 'RECETTEFLIX' });
    const defaultPrevented: boolean[] = [];
    const record = (event: Event) => {
      defaultPrevented.push(event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener('click', record);

    const user = userEvent.setup();

    try {
      await user.keyboard('{Control>}');
      await user.click(logo);
      await user.keyboard('{/Control}');
    } finally {
      document.removeEventListener('click', record);
    }

    expect(logo.getAttribute('href')).toBe('/');
    expect(defaultPrevented).toEqual([false]);
  });
});

describe('NavbarComponent — ajout de recette sous la largeur sm', () => {
  let baseUtilities: HTMLStyleElement;

  beforeEach(() => {
    baseUtilities = document.createElement('style');
    baseUtilities.textContent = [
      '.hidden { display: none; }',
      '.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border-width: 0; }',
    ].join('\n');
    document.head.append(baseUtilities);
  });

  afterEach(() => {
    baseUtilities.remove();
  });

  it('garde le nom accessible « Créer Recette » quand les utilitaires sans préfixe s’appliquent', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    const link = view.getByRole('link', { name: 'Créer Recette' });
    expect(link.getAttribute('href')).toBe('/recettes/nouvelle');
  });

  it('garde la navigation « Principale » et tous ses onglets sur petit écran', async () => {
    const { view, answerSession } = await renderNavbar();

    await answerSession(null);

    const navigation = view.getByRole('navigation', { name: 'Principale' });
    expect(
      within(navigation)
        .getAllByRole('button')
        .map((tab) => tab.textContent.trim()),
    ).toEqual([
      'Accueil',
      'Tendances',
      'Express (<20m)',
      'Terroir',
      'Monde',
      'Desserts',
      'Ma Liste',
    ]);
  });

  it('ouvre « Ma Liste » depuis son onglet sur petit écran', async () => {
    const { view, fixture, answerSession } = await renderNavbar();
    await answerSession(null);

    await userEvent.click(view.getByRole('button', { name: 'Ma Liste' }));
    await fixture.whenStable();

    expect(TestBed.inject(RecipeService).activeCategory()).toBe('Ma Liste');
  });
});

describe('NavbarComponent — navigation depuis une autre page que le catalogue', () => {
  const fromAccount = async () => {
    const harness = await renderNavbar();
    await harness.answerSession(aSessionBody());
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/compte');
    await harness.fixture.whenStable();
    expect(router.url).toBe('/compte');
    return { ...harness, router };
  };

  it.each(['Accueil', 'Tendances', 'Ma Liste'])(
    'ramène au catalogue quand l’onglet « %s » est cliqué depuis /compte',
    async (tab) => {
      const { view, router, fixture } = await fromAccount();

      await userEvent.click(view.getByRole('button', { name: tab }));
      await fixture.whenStable();

      expect(router.url).toBe('/');
    },
  );

  it('montre les résultats dans le catalogue quand une recherche est saisie depuis /compte', async () => {
    const { view, router, fixture } = await fromAccount();
    await userEvent.click(view.getByRole('button', { name: 'Rechercher' }));

    await userEvent.type(view.getByPlaceholderText('Titres, ingrédients, saveurs...'), 'tarte');
    await fixture.whenStable();

    expect(router.url).toBe('/');
  });

  it('ramène au catalogue quand le logo est cliqué depuis /compte', async () => {
    const { view, router, fixture } = await fromAccount();

    await userEvent.click(view.getByRole('link', { name: /RECETTEFLIX/i }));
    await fixture.whenStable();

    expect(router.url).toBe('/');
  });
});

describe('NavbarComponent — panneau « Filtres »', () => {
  const arriveOn = async (url: string) => {
    const harness = await renderNavbar();
    await harness.answerSession(aSessionBody());
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    await harness.fixture.whenStable();
    return { ...harness, router };
  };

  it('place le bouton « Filtres » après la recherche et avant « Créer Recette »', async () => {
    const { view } = await arriveOn('/');

    const search = view.getByRole('button', { name: 'Rechercher' });
    const filters = view.getByRole('button', { name: 'Filtres' });
    const create = view.getByRole('link', { name: 'Créer Recette' });

    expect([
      search.compareDocumentPosition(filters) & Node.DOCUMENT_POSITION_FOLLOWING,
      filters.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING,
    ]).toEqual([Node.DOCUMENT_POSITION_FOLLOWING, Node.DOCUMENT_POSITION_FOLLOWING]);
  });

  it('ramène au catalogue filtré quand un critère est choisi depuis /compte', async () => {
    const { view, router, fixture } = await arriveOn('/compte');

    await userEvent.click(view.getByRole('button', { name: 'Filtres' }));
    await userEvent.click(view.getByRole('radio', { name: '30 min' }));
    await fixture.whenStable();

    expect(router.url).toBe('/?temps=30');
  });

  it.each([
    ['l’onglet « Tendances »', 'button', 'Tendances'],
    ['le logo', 'link', /RECETTEFLIX/i],
  ] as const)('garde les critères de l’adresse quand %s est cliqué', async (_case, role, name) => {
    const { view, router, fixture } = await arriveOn('/?temps=30&vegetarien=1');

    await userEvent.click(view.getByRole(role, { name }));
    await fixture.whenStable();

    expect(router.url).toBe('/?temps=30&vegetarien=1');
  });

  it('garde les critères de l’adresse pendant une recherche sur le catalogue', async () => {
    const { view, router, fixture } = await arriveOn('/?difficulte=facile');
    await userEvent.click(view.getByRole('button', { name: 'Rechercher' }));

    await userEvent.type(view.getByPlaceholderText('Titres, ingrédients, saveurs...'), 'tarte');
    await fixture.whenStable();

    expect(router.url).toBe('/?difficulte=facile');
  });
});

describe('NavbarComponent — noms et états annoncés', () => {
  const opened = async () => {
    const harness = await renderNavbar();
    await harness.answerSession(null);
    return harness;
  };

  it('nomme la navigation « Principale » pour la distinguer des autres', async () => {
    const { view } = await opened();

    expect(view.getByRole('navigation', { name: 'Principale' })).toBeTruthy();
  });

  it('nomme le champ de recherche sans dépendre de son texte d’exemple', async () => {
    const { view, fixture } = await opened();

    await userEvent.click(view.getByRole('button', { name: 'Rechercher' }));
    await fixture.whenStable();

    expect(view.getByRole('textbox', { name: 'Rechercher une recette' })).toBeTruthy();
  });

  it('nomme le bouton qui efface la recherche et vide le champ', async () => {
    const { view, fixture } = await opened();
    await userEvent.click(view.getByRole('button', { name: 'Rechercher' }));
    await fixture.whenStable();
    await userEvent.type(view.getByRole('textbox', { name: 'Rechercher une recette' }), 'tarte');
    await fixture.whenStable();

    await userEvent.click(view.getByRole('button', { name: 'Effacer la recherche' }));
    await fixture.whenStable();

    expect(view.queryByRole('textbox', { name: 'Rechercher une recette' })).toBeNull();
  });

  it('nomme le menu des profils par le profil actif et annonce s’il est ouvert', async () => {
    const { view, fixture } = await opened();
    const menu = view.getByRole('button', { name: 'Profil de cuisine : Chef de Famille' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');

    await userEvent.click(menu);
    await fixture.whenStable();

    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(view.getByText('Qui cuisine ce soir ?')).toBeTruthy();
  });

  const openProfileMenu = async () => {
    const harness = await opened();
    const menu = harness.view.getByRole('button', { name: 'Profil de cuisine : Chef de Famille' });
    await userEvent.click(menu);
    await harness.fixture.whenStable();
    return { ...harness, menu };
  };

  it('ferme le menu des profils avec Échap et rend le focus à son bouton', async () => {
    const { view, fixture, menu } = await openProfileMenu();

    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();

    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(view.queryByText('Qui cuisine ce soir ?')).toBeNull();
    expect(document.activeElement).toBe(menu);
  });

  it('ferme le menu des profils par un clic ailleurs dans la page', async () => {
    const { view, fixture, menu } = await openProfileMenu();

    await userEvent.click(document.body);
    await fixture.whenStable();

    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(view.queryByText('Qui cuisine ce soir ?')).toBeNull();
  });

  it('garde le menu des profils ouvert pour un clic dans le menu', async () => {
    const { view, fixture, menu } = await openProfileMenu();

    await userEvent.click(view.getByText('Qui cuisine ce soir ?'));
    await fixture.whenStable();

    expect(menu.getAttribute('aria-expanded')).toBe('true');
  });

  it('annonce le profil actif comme enfoncé, et lui seul', async () => {
    const { view, menu } = await openProfileMenu();

    const menuGroup = within(view.getByRole('group', { name: 'Qui cuisine ce soir ?' }));
    const nameOf = (button: HTMLElement) => button.textContent.replace(/\s+/g, ' ').trim();

    expect(menuGroup.getAllByRole('button', { pressed: true }).map(nameOf)).toEqual([
      expect.stringContaining('Chef de Famille'),
    ]);
    expect(menuGroup.getAllByRole('button', { pressed: false })).toHaveLength(3);
    expect(menu.getAttribute('aria-controls')).toBe(
      view.getByRole('group', { name: 'Qui cuisine ce soir ?' }).id,
    );
  });
});
