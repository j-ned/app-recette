import { assert } from 'vitest';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { Recipe } from '../../../core/models/recipe.model';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRecipe,
} from '../../recipes/testing/recipe.builder';
import { deletion } from '../../recipes/testing/write-failures';
import { asDialog, openedAsModal } from '../../../../testing/dialog-polyfill';
import { openAccountApp } from '../testing/account-app.harness';
import { badgeParts, hiddenBadgesIn } from '../../../shared/ui/testing/hidden-badges';
import {
  visibilityBadgeParts,
  visibilityBadgeTitle,
  visibilityBadgesIn,
  visibilityLabelsIn,
} from '../../../shared/ui/testing/visibility-badges';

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
  const confirmations = () => app.view.queryAllByRole('alertdialog');
  const askToDelete = async (recipeTitle: string) => {
    const opener = section().getByRole('button', { name: `Supprimer ${recipeTitle}` });
    await userEvent.click(opener);
    await app.settle();
    const dialog = asDialog(
      app.view.getByRole('alertdialog', { name: `Supprimer « ${recipeTitle} » ?` }),
    );
    return { opener, dialog, inside: within(dialog) };
  };
  return { ...app, section, titles, confirmations, askToDelete };
}

const DISMISSALS = [
  [
    '« Annuler »',
    async ({ dialog }: Dismissable) => {
      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    },
  ],
  [
    'Échap',
    async () => {
      await userEvent.keyboard('{Escape}');
    },
  ],
  [
    'un clic sur le fond',
    async ({ dialog }: Dismissable) => {
      await userEvent.click(dialog);
    },
  ],
] as const;

interface Dismissable {
  readonly dialog: HTMLDialogElement;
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

  it('mène le titre de chaque recette à son adresse', async () => {
    const { section } = await openMyRecipes();

    expect(
      section()
        .getAllByRole('link', { name: /^(Soupe au pistou|Tarte aux pommes)$/ })
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/recettes/soupe', '/recettes/tarte']);
  });

  it('ouvre le détail d’une recette depuis la liste', async () => {
    const { section, view } = await openMyRecipes();

    await userEvent.click(section().getByRole('link', { name: 'Tarte aux pommes' }));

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

  it('supprime une recette après « Supprimer » dans la confirmation puis recharge la liste sans elle', async () => {
    const { respond, titles, confirmations, askToDelete } = await openMyRecipes();
    const { dialog, inside } = await askToDelete('Tarte aux pommes');

    expect(confirmations()).toEqual([dialog]);
    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    await respond(
      { request: deletion('tarte'), reply: answer({ id: 'tarte' }) },
      { request: MY_RECIPES, reply: answer(page([soupe])) },
    );

    expect(confirmations()).toEqual([]);
    expect(titles()).toEqual(['Soupe au pistou']);
  });

  it('annonce la suppression par la notification « Recette supprimée. »', async () => {
    const { view, respond, askToDelete } = await openMyRecipes();
    const { inside } = await askToDelete('Tarte aux pommes');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    await respond(
      { request: deletion('tarte'), reply: answer({ id: 'tarte' }) },
      { request: MY_RECIPES, reply: answer(page([soupe])) },
    );

    expect(
      within(view.getByRole('list', { name: 'Notifications' }))
        .getAllByRole('listitem')
        .map((toast) => toast.textContent.replace(/\s+/g, ' ').trim()),
    ).toEqual(['Succès : Recette supprimée.']);
  });

  it('laisse le focus retomber sur la page quand la carte supprimée disparaît', async () => {
    const { respond, askToDelete } = await openMyRecipes();
    const { inside } = await askToDelete('Tarte aux pommes');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    await respond(
      { request: deletion('tarte'), reply: answer({ id: 'tarte' }) },
      { request: MY_RECIPES, reply: answer(page([soupe])) },
    );

    expect(document.activeElement).toBe(document.body);
  });

  it('garde la recette dans la liste sans la recharger quand la suppression échoue', async () => {
    const { respond, httpMock, titles, askToDelete } = await openMyRecipes();
    const { inside } = await askToDelete('Tarte aux pommes');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    await respond({ request: deletion('tarte'), reply: serverError });

    httpMock.expectNone(MY_RECIPES);
    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
  });

  it.each(DISMISSALS)('ne supprime rien et ferme la confirmation sur %s', async (_way, dismiss) => {
    const { httpMock, settle, titles, confirmations, askToDelete } = await openMyRecipes();
    const opened = await askToDelete('Tarte aux pommes');

    await dismiss(opened);
    await settle();

    httpMock.expectNone(deletion('tarte'));
    expect(confirmations()).toEqual([]);
    expect(titles()).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
  });

  it.each(DISMISSALS)(
    'rend le focus au bouton qui a ouvert la confirmation sur %s',
    async (_way, dismiss) => {
      const { settle, askToDelete } = await openMyRecipes();
      const opened = await askToDelete('Tarte aux pommes');

      await dismiss(opened);
      await settle();

      expect(document.activeElement).toBe(opened.opener);
    },
  );

  it('ne ferme pas la confirmation quand un glisser commencé dans le panneau se relâche sur le fond', async () => {
    const { httpMock, settle, confirmations, askToDelete } = await openMyRecipes();
    const { dialog, inside } = await askToDelete('Tarte aux pommes');

    await userEvent.pointer([
      { keys: '[MouseLeft>]', target: inside.getByText('Cette action est définitive.') },
      { keys: '[/MouseLeft]', target: dialog },
    ]);
    await settle();

    expect(confirmations()).toEqual([dialog]);
    expect(openedAsModal(dialog)).toBe(true);
    httpMock.expectNone(deletion('tarte'));
  });

  it('ouvre une confirmation modale nommée par son titre et décrite par son message', async () => {
    const { view, askToDelete } = await openMyRecipes();
    const { dialog } = await askToDelete('Tarte aux pommes');

    expect(
      view.getByRole('alertdialog', {
        name: 'Supprimer « Tarte aux pommes » ?',
        description: 'Cette action est définitive.',
      }),
    ).toBe(dialog);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(openedAsModal(dialog)).toBe(true);
  });

  it('propose « Annuler » puis « Supprimer », le focus posé sur « Annuler »', async () => {
    const { askToDelete } = await openMyRecipes();
    const { inside } = await askToDelete('Tarte aux pommes');

    expect(inside.getAllByRole('button').map((button) => button.textContent.trim())).toEqual([
      'Annuler',
      'Supprimer',
    ]);
    expect(document.activeElement).toBe(inside.getByRole('button', { name: 'Annuler' }));
  });

  it('fait boucler Tab et Maj+Tab dans la confirmation', async () => {
    const { askToDelete } = await openMyRecipes();
    const { inside } = await askToDelete('Tarte aux pommes');
    const cancel = inside.getByRole('button', { name: 'Annuler' });
    const remove = inside.getByRole('button', { name: 'Supprimer' });
    const visited: (Element | null)[] = [];

    await userEvent.tab();
    visited.push(document.activeElement);
    await userEvent.tab();
    visited.push(document.activeElement);
    await userEvent.tab({ shift: true });
    visited.push(document.activeElement);
    await userEvent.tab({ shift: true });
    visited.push(document.activeElement);

    expect(visited).toEqual([remove, cancel, remove, cancel]);
  });

  it('traite une seconde demande indépendamment de la première, annulée', async () => {
    const { httpMock, respond, settle, titles, askToDelete } = await openMyRecipes();
    const first = await askToDelete('Tarte aux pommes');
    await userEvent.click(first.inside.getByRole('button', { name: 'Annuler' }));
    await settle();
    const second = await askToDelete('Soupe au pistou');

    await userEvent.click(second.inside.getByRole('button', { name: 'Supprimer' }));
    await respond(
      { request: deletion('soupe'), reply: answer({ id: 'soupe' }) },
      { request: MY_RECIPES, reply: answer(page([tarte])) },
    );

    httpMock.expectNone(deletion('tarte'));
    expect(titles()).toEqual(['Tarte aux pommes']);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe, confirmation ouverte', async () => {
    const { askToDelete } = await openMyRecipes();
    const { dialog } = await askToDelete('Tarte aux pommes');

    const results = await axe.run(dialog, AXE_OPTIONS);

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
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
        [...within(card).getAllByRole('link'), ...within(card).getAllByRole('button')].map((b) =>
          b.textContent.replace(/\s+/g, ' ').trim(),
        ),
      ),
    ).toEqual([
      ['Soupe au pistou', 'Supprimer Soupe au pistou'],
      ['Tarte aux pommes', 'Supprimer Tarte aux pommes'],
    ]);
  });
});

describe('MyRecipesPage — recette masquée par la modération', () => {
  const hiddenSoupe = aRecipe({
    id: 'soupe',
    title: 'Soupe au pistou',
    hiddenAt: '2026-11-13T09:30:00.000Z',
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('marque d’un badge la recette masquée, toujours ouvrable et supprimable', async () => {
    const { section } = await openMyRecipes(answer(page([hiddenSoupe, tarte])));

    const cards = section().getAllByRole('listitem');

    expect(cards.map((card) => hiddenBadgesIn(card).length)).toEqual([1, 0]);
    expect(section().getByRole('link', { name: 'Soupe au pistou' })).toBeTruthy();
    expect(section().getByRole('button', { name: 'Supprimer Soupe au pistou' })).toBeTruthy();
  });

  it('affiche « Masqué » et réserve « par la modération » aux lecteurs d’écran', async () => {
    const { section } = await openMyRecipes(answer(page([hiddenSoupe, tarte])));

    const [hiddenCard] = section().getAllByRole('listitem');
    assert(hiddenCard, 'une carte attendue');

    expect(hiddenBadgesIn(hiddenCard).map(badgeParts)).toEqual([
      { text: 'Masqué par la modération', srOnly: ['par la modération'] },
    ]);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec une recette masquée', async () => {
    const { root } = await openMyRecipes(answer(page([hiddenSoupe, tarte])));

    const results = await axe.run(root, AXE_OPTIONS);

    expect(hiddenBadgesIn(root)).toHaveLength(1);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('MyRecipesPage — visibilité de chaque recette', () => {
  const galette = aGroupRecipe(FAMILLE_MARTIN, { id: 'galette', title: 'Galette des rois' });
  const carnet = aPrivateRecipe({ id: 'carnet', title: 'Carnet de mamie' });
  const MIXED = [tarte, galette, carnet];

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('indique sur chaque carte « Publique », le nom du groupe ou « Privée »', async () => {
    const { section } = await openMyRecipes(answer(page(MIXED)));

    expect(section().getAllByRole('listitem').map(visibilityLabelsIn)).toEqual([
      ['Publique'],
      ['Groupe Famille Martin'],
      ['Privée'],
    ]);
  });

  it('donne au badge du groupe son icône masquée et le nom complet en infobulle', async () => {
    const { section } = await openMyRecipes(answer(page([galette])));

    const [card] = section().getAllByRole('listitem');
    assert(card, 'une carte attendue');
    const badges = visibilityBadgesIn(card);

    expect(badges.map(visibilityBadgeParts)).toEqual([
      {
        shown: 'Groupe Famille Martin',
        spoken: 'Groupe Famille Martin',
        icons: ['users-three'],
        iconsHidden: true,
      },
    ]);
    expect(badges.map(visibilityBadgeTitle)).toEqual(['Groupe Famille Martin']);
  });

  it('garde le badge « Publique » lisible, sans icône annoncée', async () => {
    const { section } = await openMyRecipes(answer(page([tarte])));

    const [card] = section().getAllByRole('listitem');
    assert(card, 'une carte attendue');

    expect(
      visibilityBadgesIn(card).map((badge) => {
        const { spoken, iconsHidden } = visibilityBadgeParts(badge);
        return { spoken, iconsHidden };
      }),
    ).toEqual([{ spoken: 'Publique', iconsHidden: true }]);
  });

  it('cumule le badge « Masqué » et celui du groupe, recette toujours ouvrable', async () => {
    const hiddenGalette = aGroupRecipe(FAMILLE_MARTIN, {
      id: 'galette',
      title: 'Galette des rois',
      hiddenAt: '2026-11-13T09:30:00.000Z',
    });
    const { section } = await openMyRecipes(answer(page([hiddenGalette, tarte])));

    const cards = section().getAllByRole('listitem');

    expect(cards.map((card) => [hiddenBadgesIn(card).length, visibilityLabelsIn(card)])).toEqual([
      [1, ['Groupe Famille Martin']],
      [0, ['Publique']],
    ]);
    expect(section().getByRole('link', { name: 'Galette des rois' })).toBeTruthy();
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec les trois visibilités', async () => {
    const { root } = await openMyRecipes(answer(page(MIXED)));

    const results = await axe.run(root, AXE_OPTIONS);

    expect(visibilityLabelsIn(root)).toEqual(['Publique', 'Groupe Famille Martin', 'Privée']);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
