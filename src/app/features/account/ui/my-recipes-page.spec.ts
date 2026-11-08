import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { Recipe } from '../../../core/models/recipe.model';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { deletion } from '../../recipes/testing/write-failures';
import { openAccountApp } from '../testing/account-app.harness';

const MY_RECIPES = { method: 'GET', url: '/api/me/recipes' };
const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const tarte = aRecipe({ id: 'tarte', title: 'Tarte aux pommes' });
const soupe = aRecipe({ id: 'soupe', title: 'Soupe au pistou' });

const page = (recipes: readonly Recipe[], hasMore = false) => ({ recipes, hasMore });

const answer =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

const serverError = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

async function openMyRecipes(reply: Reply = answer(page([soupe, tarte]))) {
  const app = await openAccountApp('/compte/recettes', aSessionBody(), [
    { request: MY_RECIPES, reply },
  ]);
  expect(app.router.url).toBe('/compte/recettes');
  const section = () => within(app.main().getByRole('region', { name: 'Mes recettes' }));
  const titles = () =>
    section()
      .queryAllByRole('listitem')
      .map((item) => within(item).getByRole('heading', { level: 3 }).textContent.trim());
  return { ...app, section, titles };
}

describe('MyRecipesPage — /compte/recettes', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('mène à la rubrique depuis la navigation du compte, marquée active et titre focalisé', async () => {
    const { main, router, respond } = await openAccountApp('/compte/informations');
    const nav = () => within(main().getByRole('navigation', { name: 'Rubriques du compte' }));

    await userEvent.click(nav().getByRole('link', { name: 'Mes recettes' }));
    await respond({ request: MY_RECIPES, reply: answer(page([tarte])) });

    expect(router.url).toBe('/compte/recettes');
    const current = nav()
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current.map((link) => link.textContent.trim())).toEqual(['Mes recettes']);
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/compte/recettes']);
    expect(document.activeElement).toBe(
      main().getByRole('heading', { level: 2, name: 'Mes recettes' }),
    );
  });

  it('liste les recettes publiées dans l’ordre servi par l’API', async () => {
    const { titles } = await openMyRecipes();

    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
  });

  it('ouvre le détail d’une recette depuis la liste', async () => {
    const { section, view } = await openMyRecipes();

    await userEvent.click(section().getByRole('button', { name: 'Tarte aux pommes' }));

    expect(view.getByRole('button', { name: 'Fermer' })).toBeTruthy();
    expect(
      view
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent.trim())
        .filter((text) => text === 'Tarte aux pommes'),
    ).toEqual(['Tarte aux pommes']);
  });

  it('ne propose « Supprimer » que sur les recettes que le compte peut modifier', async () => {
    const lockedSoupe = aRecipe({ id: 'soupe', title: 'Soupe au pistou', canEdit: false });
    const { section } = await openMyRecipes(answer(page([lockedSoupe, tarte])));

    const deleteButtons = section().getAllByRole('button', { name: /^Supprimer/ });
    expect(deleteButtons).toEqual([
      section().getByRole('button', { name: 'Supprimer Tarte aux pommes' }),
    ]);
  });

  it('supprime une recette après confirmation puis recharge la liste sans elle', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { section, respond, titles } = await openMyRecipes();

    await userEvent.click(section().getByRole('button', { name: 'Supprimer Tarte aux pommes' }));
    await respond(
      { request: deletion('tarte'), reply: answer({ id: 'tarte' }) },
      { request: MY_RECIPES, reply: answer(page([soupe])) },
    );

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(titles()).toEqual(['Soupe au pistou']);
  });

  it('garde la recette dans la liste sans la recharger quand la suppression échoue', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { section, respond, httpMock, titles } = await openMyRecipes();

    await userEvent.click(section().getByRole('button', { name: 'Supprimer Tarte aux pommes' }));
    await respond({ request: deletion('tarte'), reply: serverError });

    httpMock.expectNone(MY_RECIPES);
    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
  });

  it('ne supprime rien quand la confirmation est refusée', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { section, httpMock, settle, titles } = await openMyRecipes();

    await userEvent.click(section().getByRole('button', { name: 'Supprimer Tarte aux pommes' }));
    await settle();

    httpMock.expectNone(deletion('tarte'));
    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
  });

  it('invite à créer une première recette quand le compte n’en a publié aucune', async () => {
    const { section, router, settle } = await openMyRecipes(answer(page([])));

    expect(section().getByText('Vous n’avez encore publié aucune recette.')).toBeTruthy();
    const create = section().getByRole('link', { name: 'Créer ma première recette' });
    expect(create.getAttribute('href')).toBe('/recettes/nouvelle');
    await userEvent.click(create);
    await settle();

    expect(router.url).toBe('/recettes/nouvelle');
  });

  it('signale que seules les 100 recettes les plus récentes sont affichées', async () => {
    const { section } = await openMyRecipes(answer(page([soupe, tarte], true)));

    expect(
      section().getByText('Seules vos 100 recettes les plus récentes sont affichées.'),
    ).toBeTruthy();
  });

  it('annonce l’échec du chargement et réessaie à la demande', async () => {
    const { section, respond, titles } = await openMyRecipes(serverError);

    expect(section().getByRole('alert').textContent.trim()).toBe(
      'Impossible de charger vos recettes.',
    );
    await userEvent.click(section().getByRole('button', { name: 'Réessayer' }));
    await respond({ request: MY_RECIPES, reply: answer(page([tarte])) });

    expect(titles()).toEqual(['Tarte aux pommes']);
    expect(section().queryAllByRole('alert')).toEqual([]);
  });

  it('ne redemande pas mes recettes au serveur après une déconnexion depuis la rubrique', async () => {
    const { view, httpMock, router, respond } = await openMyRecipes();

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    await respond({ request: SIGN_OUT, reply: answer({ success: true }) });

    expect(router.url).toBe('/connexion?returnUrl=%2Fcompte');
    httpMock.expectNone(MY_RECIPES);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe sur /compte/recettes', async () => {
    const { root, router } = await openMyRecipes();

    const results = await axe.run(root, AXE_OPTIONS);

    expect(router.url).toBe('/compte/recettes');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });

  it('présente chaque recette en carte avec sa photo décorative, titre et actions conservés', async () => {
    const withPhoto = [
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
    ];
    const { section, titles } = await openMyRecipes(answer(page(withPhoto)));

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
          .map((b) => b.textContent.replace(/\s+/g, ' ').trim()),
      ),
    ).toEqual([
      ['Soupe au pistou', 'Supprimer Soupe au pistou'],
      ['Tarte aux pommes', 'Supprimer Tarte aux pommes'],
    ]);
  });
});
