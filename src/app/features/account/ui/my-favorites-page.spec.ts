import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { TestBed } from '@angular/core/testing';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import {
  ACCOUNT_FAVORITES,
  favoriteButtonName,
  removeFavorite,
} from '../../favorites/testing/favorites-http';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { LIST } from '../../recipes/testing/write-failures';
import { openAccountApp, startAccountApp } from '../testing/account-app.harness';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const soupe = aRecipe({ id: 'soupe', title: 'Soupe au pistou' });
const gratin = aRecipe({ id: 'gratin', title: 'Gratin dauphinois' });
const tarte = aRecipe({ id: 'tarte', title: 'Tarte aux pommes' });
const CATALOGUE = [soupe, gratin, tarte];

const answer =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

const removed: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};

const serverError = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

const EMPTY_MESSAGE = 'Vous n’avez encore aucun favori.';

function readFavorites(app: Awaited<ReturnType<typeof startAccountApp>>) {
  const section = () => within(app.main().getByRole('region', { name: 'Mes favoris' }));
  const titles = () =>
    section()
      .queryAllByRole('listitem')
      .map((item) => within(item).getByRole('heading', { level: 3 }).textContent.trim());
  const alerts = () =>
    app.view
      .queryAllByRole('alert')
      .map((alert) => alert.textContent.trim())
      .filter((text) => text !== '');
  return { ...app, section, titles, alerts };
}

async function openMyFavorites(
  recipeIds: readonly string[] = ['tarte', 'soupe'],
  catalogue: Reply = answer(CATALOGUE),
) {
  const app = await openAccountApp('/compte/favoris', aSessionBody(), [
    { request: LIST, reply: catalogue },
    { request: ACCOUNT_FAVORITES, reply: answer({ recipeIds }) },
  ]);
  expect(app.router.url).toBe('/compte/favoris');
  return readFavorites(app);
}

describe('MyFavoritesPage — /compte/favoris', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('mène à la rubrique depuis la navigation du compte, marquée active et titre focalisé', async () => {
    const { main, router, settle } = await openAccountApp('/compte/informations');
    const nav = () => within(main().getByRole('navigation', { name: 'Rubriques du compte' }));

    await userEvent.click(nav().getByRole('link', { name: 'Mes favoris' }));
    await settle();

    expect(router.url).toBe('/compte/favoris');
    const current = nav()
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent.trim())).toEqual(['Mes favoris']);
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/compte/favoris']);
    expect(document.activeElement).toBe(
      main().getByRole('heading', { level: 2, name: 'Mes favoris' }),
    );
  });

  it('liste les seuls favoris du compte, dans l’ordre du catalogue', async () => {
    const { titles } = await openMyFavorites(['tarte', 'recette-disparue', 'soupe']);

    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
  });

  it('présente sur chaque favori un bouton de retrait enfoncé, nommé d’après la recette', async () => {
    const { section } = await openMyFavorites();

    const toggles = section().getAllByRole('button', { name: /^Ma liste : / });
    expect(toggles.map((button) => button.getAttribute('aria-label'))).toEqual([
      favoriteButtonName('Soupe au pistou'),
      favoriteButtonName('Tarte aux pommes'),
    ]);
    expect(toggles.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'true']);
  });

  it('retire un favori de la liste sans recharger la page et le retire du compte', async () => {
    const { section, main, router, respond, titles } = await openMyFavorites();
    const heading = main().getByRole('heading', { level: 2, name: 'Mes favoris' });

    await userEvent.click(
      section().getByRole('button', { name: favoriteButtonName('Tarte aux pommes') }),
    );
    TestBed.tick();
    const whilePending = titles();
    await respond({ request: removeFavorite('tarte'), reply: removed });

    expect(whilePending).toEqual(['Soupe au pistou']);
    expect(titles()).toEqual(['Soupe au pistou']);
    expect(router.url).toBe('/compte/favoris');
    expect(main().getByRole('heading', { level: 2, name: 'Mes favoris' })).toBe(heading);
  });

  it('rétablit le favori et annonce l’échec quand le serveur refuse le retrait', async () => {
    const { section, respond, titles, alerts } = await openMyFavorites();

    await userEvent.click(
      section().getByRole('button', { name: favoriteButtonName('Tarte aux pommes') }),
    );
    await respond({ request: removeFavorite('tarte'), reply: serverError });

    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
    expect(alerts()).toEqual(['Erreur : Le service est indisponible. Réessayez plus tard.']);
  });

  it('invite à parcourir le catalogue quand le compte n’a aucun favori', async () => {
    const { section, router, settle, titles } = await openMyFavorites([]);

    expect(titles()).toEqual([]);
    expect(section().getByText(EMPTY_MESSAGE)).toBeTruthy();
    const browse = section().getByRole('link', { name: 'Parcourir le catalogue' });
    expect(browse.getAttribute('href')).toBe('/');
    await userEvent.click(browse);
    await settle();

    expect(router.url).toBe('/');
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe sur /compte/favoris', async () => {
    const { root, router } = await openMyFavorites();

    const results = await axe.run(root, AXE_OPTIONS);

    expect(router.url).toBe('/compte/favoris');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });

  it('n’annonce pas l’absence de favoris tant que le catalogue charge', async () => {
    const app = readFavorites(await startAccountApp('/compte/favoris'));
    await app.answer({ request: ACCOUNT_FAVORITES, reply: answer({ recipeIds: ['soupe'] }) });
    TestBed.tick();
    const whileLoading = [
      app.section().queryByText(EMPTY_MESSAGE),
      app.section().queryByRole('link', { name: 'Parcourir le catalogue' }),
    ];

    await app.respond({ request: LIST, reply: answer(CATALOGUE) });

    expect(whileLoading).toEqual([null, null]);
    expect(app.titles()).toEqual(['Soupe au pistou']);
  });

  it('annonce l’échec du chargement au lieu d’un faux « aucun favori », puis réessaie', async () => {
    const { section, alerts, respond, titles } = await openMyFavorites(['soupe'], serverError);

    expect(alerts()).toEqual(['Impossible de charger vos favoris.']);
    expect(section().queryByText(EMPTY_MESSAGE)).toBeNull();
    await userEvent.click(section().getByRole('button', { name: 'Réessayer' }));
    await respond({ request: LIST, reply: answer(CATALOGUE) });

    expect(titles()).toEqual(['Soupe au pistou']);
    expect(alerts()).toEqual([]);
  });

  it.each([
    { removed: 'gratin', title: 'Gratin dauphinois', next: 'Tarte aux pommes', side: 'suivant' },
    { removed: 'tarte', title: 'Tarte aux pommes', next: 'Gratin dauphinois', side: 'précédent' },
  ])(
    'ne perd pas le focus au retrait de « $title » : il passe au favori $side',
    async ({ removed: id, title, next }) => {
      const { section, respond } = await openMyFavorites(['soupe', 'gratin', 'tarte']);

      await userEvent.click(section().getByRole('button', { name: favoriteButtonName(title) }));
      await respond({ request: removeFavorite(id), reply: removed });

      expect(document.activeElement).toBe(
        section().getByRole('button', { name: favoriteButtonName(next) }),
      );
    },
  );

  it('ne perd pas le focus quand le retrait vide la liste : il revient au titre « Mes favoris »', async () => {
    const { section, main, respond } = await openMyFavorites(['soupe']);

    await userEvent.click(
      section().getByRole('button', { name: favoriteButtonName('Soupe au pistou') }),
    );
    await respond({ request: removeFavorite('soupe'), reply: removed });

    expect(document.activeElement).toBe(
      main().getByRole('heading', { level: 2, name: 'Mes favoris' }),
    );
  });

  it('présente chaque favori en carte avec sa photo décorative, titre et retrait conservés', async () => {
    const { section, titles } = await openMyFavorites(
      ['tarte', 'soupe'],
      answer([
        aRecipe({
          id: 'soupe',
          title: 'Soupe au pistou',
          imageUrl: 'https://images.example/soupe.jpg',
        }),
        aRecipe({
          id: 'tarte',
          title: 'Tarte aux pommes',
          imageUrl: 'https://images.example/tarte.jpg',
        }),
      ]),
    );

    const cards = section().getAllByRole('listitem');

    expect(
      cards.map((card) =>
        Array.from(card.querySelectorAll('img')).map((img) => [
          img.getAttribute('src'),
          img.getAttribute('alt'),
        ]),
      ),
    ).toEqual([
      [['https://images.example/soupe.jpg', '']],
      [['https://images.example/tarte.jpg', '']],
    ]);
    expect(cards.flatMap((card) => within(card).queryAllByRole('img'))).toEqual([]);
    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
    expect(
      cards.map((card) =>
        within(card)
          .getAllByRole('button')
          .map((b) => b.getAttribute('aria-label')),
      ),
    ).toEqual([[favoriteButtonName('Soupe au pistou')], [favoriteButtonName('Tarte aux pommes')]]);
  });
});
