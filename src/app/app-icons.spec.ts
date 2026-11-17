import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import type { Reply } from './features/auth/testing/auth-page.harness';
import { aSessionBody } from './features/auth/testing/session-body.builder';
import { openAccountApp } from './features/account/testing/account-app.harness';
import { aDeviceSession } from './features/account/testing/device-session.builder';
import { aPasswordAccount } from './features/account/testing/linked-account.builder';
import { deviceSessions, linkedAccounts } from './features/account/testing/security-http';
import {
  ACCOUNT_FAVORITES,
  favoriteButtonName,
  removeFavorite,
} from './features/favorites/testing/favorites-http';
import { aRecipe } from './features/recipes/testing/recipe.builder';
import { LIST } from './features/recipes/testing/write-failures';
import { handDrawnSvgsIn, spriteIconsIn } from './shared/ui/icon/testing/sprite-icons';

const soupe = aRecipe({
  id: 'soupe',
  title: 'Soupe au pistou',
  bannerUrl: 'https://images.example/soupe-banniere.jpg',
});
const gratin = aRecipe({ id: 'gratin', title: 'Gratin dauphinois' });
const CATALOGUE = [soupe, gratin];

const answer =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

const partOf = (root: HTMLElement, tag: string): HTMLElement => {
  const part = root.querySelector<HTMLElement>(tag);
  if (part === null) throw new Error(`<${tag}> absent de la page`);
  return part;
};

const openCatalogue = async (accountFavorites: readonly string[] | null) => {
  const app =
    accountFavorites === null
      ? await openAccountApp('/', null, [{ request: LIST, reply: answer(CATALOGUE) }])
      : await openAccountApp('/', aSessionBody(), [
          { request: LIST, reply: answer(CATALOGUE) },
          { request: ACCOUNT_FAVORITES, reply: answer({ recipeIds: accountFavorites }) },
        ]);
  expect(app.router.url).toBe('/');
  const hero = () => partOf(app.root, 'app-hero-banner');
  const modal = () => partOf(app.root, 'app-recipe-detail-modal');
  const rowButtons = (name: string) =>
    Array.from(app.root.querySelectorAll<HTMLElement>('app-row-slider')).flatMap((row) =>
      within(row).queryAllByRole('button', { name }),
    );
  const openHeroDetail = async () => {
    await userEvent.click(within(hero()).getByRole('button', { name: 'Détails' }));
    await app.settle();
    within(modal()).getByRole('heading', { level: 2, name: 'Soupe au pistou' });
  };
  return { ...app, hero, modal, rowButtons, openHeroDetail };
};

const iconsOfEach = (buttons: readonly HTMLElement[]) => buttons.map(spriteIconsIn);

describe('Icônes de l’application — toutes servies par le sprite', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it.each([
    {
      screen: 'le catalogue d’un visiteur',
      open: async () => (await openCatalogue(null)).root,
    },
    {
      screen: 'le catalogue d’un membre, fiche d’une recette qu’il a publiée ouverte',
      open: async () => {
        const app = await openCatalogue(['soupe']);
        await app.openHeroDetail();
        return app.root;
      },
    },
    {
      screen: 'la rubrique Informations du compte',
      open: async () => (await openAccountApp('/compte/informations')).root,
    },
    {
      screen: 'la rubrique Sécurité du compte',
      open: async () =>
        (
          await openAccountApp('/compte/securite', aSessionBody(), [
            linkedAccounts([aPasswordAccount()]),
            deviceSessions([aDeviceSession()]),
          ])
        ).root,
    },
    {
      screen: 'la rubrique Mes favoris du compte',
      open: async () =>
        (
          await openAccountApp('/compte/favoris', aSessionBody(), [
            { request: LIST, reply: answer(CATALOGUE) },
            { request: ACCOUNT_FAVORITES, reply: answer({ recipeIds: ['soupe', 'gratin'] }) },
          ])
        ).root,
    },
  ])('ne dessine aucune icône à la main sur $screen', async ({ open }) => {
    const root = await open();

    expect(handDrawnSvgsIn(root)).toEqual([]);
    expect(spriteIconsIn(root).length).toBeGreaterThan(0);
  });
});

describe('Icônes de l’application — la variante pleine marque l’état actif', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  const accountNavIcons = (main: Awaited<ReturnType<typeof openAccountApp>>['main']) =>
    iconsOfEach(
      within(main().getByRole('navigation', { name: 'Rubriques du compte' })).getAllByRole('link'),
    );

  it('remplit l’icône de la rubrique courante du compte, et d’elle seule', async () => {
    const { main } = await openAccountApp('/compte/informations');

    expect(accountNavIcons(main)).toEqual([
      ['user-fill'],
      ['shield-check'],
      ['book-open'],
      ['heart'],
      ['users-three'],
      ['chat-circle'],
    ]);
  });

  it('déplace l’icône pleine vers la rubrique choisie dans la navigation du compte', async () => {
    const { main, settle } = await openAccountApp('/compte/informations');
    const nav = within(main().getByRole('navigation', { name: 'Rubriques du compte' }));

    await userEvent.click(nav.getByRole('link', { name: 'Mes favoris' }));
    await settle();

    expect(accountNavIcons(main)).toEqual([
      ['user'],
      ['shield-check'],
      ['book-open'],
      ['heart-fill'],
      ['users-three'],
      ['chat-circle'],
    ]);
  });

  it.each([
    {
      favorites: ['soupe'],
      hero: ['check-fill'],
      soupeInRows: 'heart-fill',
      gratinInRows: 'heart',
    },
    {
      favorites: ['gratin'],
      hero: ['plus'],
      soupeInRows: 'heart',
      gratinInRows: 'heart-fill',
    },
  ])(
    'remplit les boutons « Ma liste » des seules recettes de la liste ($favorites)',
    async ({ favorites, hero: heroIcons, soupeInRows, gratinInRows }) => {
      const { hero, rowButtons } = await openCatalogue(favorites);
      const soupeButtons = rowButtons(favoriteButtonName('Soupe au pistou'));
      const gratinButtons = rowButtons(favoriteButtonName('Gratin dauphinois'));

      within(hero()).getByRole('heading', { level: 1, name: 'Soupe au pistou' });
      expect(
        iconsOfEach([
          within(hero()).getByRole('button', { name: favoriteButtonName('Soupe au pistou') }),
        ]),
      ).toEqual([heroIcons]);
      expect(soupeButtons.length).toBeGreaterThan(0);
      expect(iconsOfEach(soupeButtons)).toEqual(soupeButtons.map(() => [soupeInRows]));
      expect(gratinButtons.length).toBeGreaterThan(0);
      expect(iconsOfEach(gratinButtons)).toEqual(gratinButtons.map(() => [gratinInRows]));
    },
  );

  it('vide l’icône « Ma liste » de la fiche quand le membre retire la recette de sa liste', async () => {
    const app = await openCatalogue(['soupe']);
    await app.openHeroDetail();
    const favoriteButton = () =>
      within(app.modal()).getByRole('button', { name: favoriteButtonName('Soupe au pistou') });
    const before = spriteIconsIn(favoriteButton());

    await userEvent.click(favoriteButton());
    (await app.pending(removeFavorite('soupe'))).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await app.settle();

    expect(before).toEqual(['check-fill']);
    expect(spriteIconsIn(favoriteButton())).toEqual(['plus']);
  });

  it('remplit l’icône de lecture des boutons qui lancent le mode cuisine', async () => {
    const { hero, modal, rowButtons, openHeroDetail } = await openCatalogue(null);
    await openHeroDetail();
    const rowPlayButtons = rowButtons('Cuisiner');

    expect(spriteIconsIn(within(hero()).getByRole('button', { name: 'Cuisiner' }))).toEqual([
      'play-fill',
    ]);
    expect(
      spriteIconsIn(within(modal()).getByRole('button', { name: 'Cuisiner en direct' })),
    ).toEqual(['play-fill']);
    expect(rowPlayButtons.length).toBeGreaterThan(0);
    expect(iconsOfEach(rowPlayButtons)).toEqual(rowPlayButtons.map(() => ['play-fill']));
  });

  it('remplit l’icône « Ma liste » de chaque recette de la rubrique Mes favoris', async () => {
    const { main } = await openAccountApp('/compte/favoris', aSessionBody(), [
      { request: LIST, reply: answer(CATALOGUE) },
      { request: ACCOUNT_FAVORITES, reply: answer({ recipeIds: ['soupe', 'gratin'] }) },
    ]);

    expect(
      iconsOfEach([
        main().getByRole('button', { name: favoriteButtonName('Soupe au pistou') }),
        main().getByRole('button', { name: favoriteButtonName('Gratin dauphinois') }),
      ]),
    ).toEqual([['check-fill'], ['check-fill']]);
  });
});
