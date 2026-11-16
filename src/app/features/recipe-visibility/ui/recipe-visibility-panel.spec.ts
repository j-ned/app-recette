import { assert } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { openedAsModal } from '../../../../testing/dialog-polyfill';
import type { Recipe } from '../../../core/models/recipe.model';
import { visibilityLabelsIn } from '../../../shared/ui/testing/visibility-badges';
import { openAccountApp } from '../../account/testing/account-app.harness';
import type { Reply } from '../../auth/testing/auth-page.harness';
import { ADMIN, deferBlocksOfFiche } from '../../moderation/testing/moderated-fiche';
import {
  COPYABLE,
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRecipe,
} from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES } from '../../recipes/testing/write-failures';
import {
  ANA,
  COPY,
  COPYABLE_DEMO,
  PANEL,
  PUBLISH,
  RESERVE,
  type VisibilityFiche,
  groupsServed,
  openVisibilityFiche,
  publishedFrom,
  quoted,
  reservedFrom,
  FAMILLE_GROUP,
  RESERVE_SUBMIT,
} from '../testing/visibility-fiche';
import { isVisibilityChange, recipeGone } from '../testing/visibility-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const CARNET = aPrivateRecipe({ id: 'r-1', title: 'Carnet de mamie', canEdit: true });
const GALETTE = aGroupRecipe(FAMILLE_MARTIN, {
  id: 'r-1',
  title: 'Galette des rois',
  canEdit: true,
});
const TARTE = aRecipe({ id: 'r-1', title: 'Tarte publique', canEdit: true, ...COPYABLE });
const HIDDEN_TARTE = aRecipe({
  id: 'r-1',
  title: 'Tarte publique',
  canEdit: true,
  hiddenAt: '2026-11-13T09:30:00.000Z',
});
const OTHERS_TARTE = aRecipe({ id: 'r-1', title: 'Tarte publique', canEdit: false });
const DEMO = aRecipe({ id: 'r-1', title: 'Pizza de démonstration', canEdit: false });
const OTHERS_GALETTE = aGroupRecipe(FAMILLE_MARTIN, {
  id: 'r-1',
  title: 'Galette des rois',
  canEdit: false,
});
const OTHERS_CARNET = aPrivateRecipe({ id: 'r-1', title: 'Carnet de mamie', canEdit: false });

const PRIVATE_STATEMENT = 'Privée : vous seul la voyez';
const GROUP_STATEMENT = `Visible des membres de ${quoted('Famille Martin')}`;
const PUBLIC_STATEMENT = 'Visible de tous';
const PUBLISH_TITLE = `Rendre ${quoted('Carnet de mamie')} publique ?`;
const PUBLISH_MESSAGE =
  'Tout le monde pourra la voir, avec ses commentaires et ses votes. Cette action est définitive.';
const PUBLISHED = { kind: 'success', text: 'Recette publiée : tout le monde peut la voir.' };
const GONE = { kind: 'warning', text: 'Cette recette n’existe plus.' };

const MY_RECIPES = { method: 'GET', url: '/api/me/recipes' };

const violationsOf = async (root: HTMLElement): Promise<string[]> => {
  const results = await axe.run(root, AXE_OPTIONS);
  return results.violations.map(
    (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
};

describe('RecipeVisibilityPanel — actions proposées', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('propose à l’autrice d’une recette privée de la rendre publique ou de la réserver à un groupe', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    expect(await fiche.actions()).toEqual([PUBLISH, RESERVE]);
    expect(await fiche.statement()).toBe(PRIVATE_STATEMENT);
  });

  it('propose seulement de rendre publique une recette de groupe de l’autrice', async () => {
    const fiche = await openVisibilityFiche(GALETTE);

    expect(await fiche.actions()).toEqual([PUBLISH]);
    expect(await fiche.statement()).toBe(GROUP_STATEMENT);
  });

  it('propose à l’autrice d’une recette publique de la copier dans un groupe', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    expect(await fiche.actions()).toEqual([COPY]);
    expect(await fiche.statement()).toBe(PUBLIC_STATEMENT);
  });

  it('décrit « Copier dans un groupe » par le titre de la fiche', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    const buttons = within(await fiche.panel()).getAllByRole('button');

    expect(buttons.map(fiche.describedTexts)).toEqual([['Tarte publique']]);
  });

  it('propose la copie à l’admin quand elle est l’autrice de la recette publique', async () => {
    const fiche = await openVisibilityFiche(TARTE, { session: ADMIN });

    expect(await fiche.actions()).toEqual([COPY]);
  });

  it.each([
    { reader: 'une personne connectée', session: ANA },
    { reader: 'l’admin', session: ADMIN },
  ])(
    'propose à $reader de copier une recette de démonstration, visible de tous',
    async ({ session }) => {
      const fiche = await openVisibilityFiche(COPYABLE_DEMO, { session });

      expect(await fiche.actions()).toEqual([COPY]);
      expect(await fiche.statement()).toBe(PUBLIC_STATEMENT);
    },
  );

  it('décrit « Copier dans un groupe » par le titre de la recette de démonstration', async () => {
    const fiche = await openVisibilityFiche(COPYABLE_DEMO);

    const buttons = within(await fiche.panel()).getAllByRole('button');

    expect(buttons.map(fiche.describedTexts)).toEqual([['Pizza de démonstration']]);
  });

  it('décrit chaque action par le titre de la fiche', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    const buttons = within(await fiche.panel()).getAllByRole('button');

    expect(buttons.map(fiche.describedTexts)).toEqual([['Carnet de mamie'], ['Carnet de mamie']]);
  });

  it('propose les actions à l’admin quand elle est l’autrice de la recette privée', async () => {
    const fiche = await openVisibilityFiche(CARNET, { session: ADMIN });

    expect(await fiche.actions()).toEqual([PUBLISH, RESERVE]);
  });

  it.each([
    { reader: 'l’autrice d’une recette publique masquée', session: ANA, recipe: HIDDEN_TARTE },
    {
      reader: 'l’admin non autrice d’une recette publique',
      session: ADMIN,
      recipe: OTHERS_TARTE,
    },
    {
      reader: 'un membre du groupe qui n’en est pas l’auteur',
      session: ANA,
      recipe: OTHERS_GALETTE,
    },
    { reader: 'un visiteur', session: null, recipe: OTHERS_CARNET },
    {
      reader: 'l’admin non autrice d’une recette de groupe',
      session: ADMIN,
      recipe: OTHERS_GALETTE,
    },
    {
      reader: 'l’admin non autrice d’une recette privée',
      session: ADMIN,
      recipe: OTHERS_CARNET,
    },
    { reader: 'un visiteur sur une recette de démonstration', session: null, recipe: DEMO },
  ])('ne propose aucune action de visibilité à $reader', async ({ session, recipe }) => {
    const fiche = await openVisibilityFiche(recipe, { session });
    await fiche.settle();

    expect(fiche.panels()).toEqual([]);
    expect(fiche.visibilityButtons()).toEqual([]);
  });

  it.each([
    { reader: 'l’autrice d’une recette privée', session: ANA, recipe: CARNET, blocks: 2 },
    { reader: 'l’autrice d’une recette de groupe', session: ANA, recipe: GALETTE, blocks: 2 },
    { reader: 'l’autrice d’une recette publique', session: ANA, recipe: TARTE, blocks: 2 },
    {
      reader: 'l’autrice d’une recette publique masquée',
      session: ANA,
      recipe: HIDDEN_TARTE,
      blocks: 1,
    },
    { reader: 'l’admin autrice d’une recette publique', session: ADMIN, recipe: TARTE, blocks: 3 },
    {
      reader: 'l’admin non autrice d’une recette publique',
      session: ADMIN,
      recipe: OTHERS_TARTE,
      blocks: 2,
    },
    {
      reader: 'un membre non auteur',
      session: ANA,
      recipe: OTHERS_GALETTE,
      blocks: 1,
    },
    { reader: 'un visiteur', session: null, recipe: DEMO, blocks: 1 },
    {
      reader: 'une personne connectée sur une démonstration',
      session: ANA,
      recipe: COPYABLE_DEMO,
      blocks: 2,
    },
    {
      reader: 'l’admin sur une démonstration',
      session: ADMIN,
      recipe: COPYABLE_DEMO,
      blocks: 3,
    },
    {
      reader: 'l’admin non autrice d’une recette privée',
      session: ADMIN,
      recipe: OTHERS_CARNET,
      blocks: 2,
    },
    { reader: 'l’admin autrice d’une recette privée', session: ADMIN, recipe: CARNET, blocks: 3 },
  ])(
    'charge le panneau à la demande : $blocks bloc(s) différé(s) pour $reader',
    async ({ session, recipe, blocks }) => {
      expect(await deferBlocksOfFiche(recipe, session)).toHaveLength(blocks);
    },
  );

  it.each([
    { state: 'privée', recipe: CARNET, offered: [PUBLISH, RESERVE] },
    { state: 'de groupe', recipe: GALETTE, offered: [PUBLISH] },
    { state: 'publique', recipe: TARTE, offered: [COPY] },
    { state: 'de démonstration', recipe: COPYABLE_DEMO, offered: [COPY] },
  ])(
    'affiche le panneau d’une recette $state sans lire les groupes de l’autrice',
    async ({ recipe, offered }) => {
      const fiche = await openVisibilityFiche(recipe);

      expect(await fiche.actions()).toEqual(offered);
      await fiche.settle();
      expect(fiche.groupsReads()).toEqual([]);
    },
  );
});

describe('RecipeVisibilityPanel — rendre publique', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('demande confirmation dans une modale nommée par la recette, focus sur « Annuler »', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    const { dialog, inside } = await fiche.askToPublish();

    expect(openedAsModal(dialog)).toBe(true);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(inside.getByRole('heading', { name: PUBLISH_TITLE })).toBeTruthy();
    expect(fiche.describedTexts(dialog)).toEqual([PUBLISH_MESSAGE]);
    expect(fiche.namesOf(inside.getAllByRole('button'))).toEqual(['Annuler', PUBLISH]);
    expect(document.activeElement).toBe(inside.getByRole('button', { name: 'Annuler' }));
    expect(fiche.changes()).toEqual([]);
  });

  it('publie la recette privée confirmée : corps envoyé, badge retiré, seule la copie reste proposée, catalogue à jour, toast', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    expect(fiche.badges()).toEqual(['Privée']);

    const { request } = await fiche.publish(fiche.served(publishedFrom(CARNET)));

    expect(request.request.body).toEqual({ kind: 'public' });
    expect(fiche.badges()).toEqual([]);
    expect(await fiche.actions()).toEqual([COPY]);
    expect(await fiche.statement()).toBe(PUBLIC_STATEMENT);
    expect(fiche.visibilityButtons()).toHaveLength(1);
    expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual({ kind: 'public' });
    expect(fiche.notices()).toEqual([PUBLISHED]);
    expect(fiche.confirmations()).toEqual([]);
  });

  it('publie une recette de groupe confirmée', async () => {
    const fiche = await openVisibilityFiche(GALETTE);
    expect(fiche.badges()).toEqual(['Groupe Famille Martin']);

    const { request } = await fiche.publish(fiche.served(publishedFrom(GALETTE)));

    expect(request.request.body).toEqual({ kind: 'public' });
    expect(fiche.badges()).toEqual([]);
    expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual({ kind: 'public' });
    expect(fiche.notices()).toEqual([PUBLISHED]);
  });

  it('porte le focus sur le titre de la fiche une fois la recette publiée', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    await fiche.publish(fiche.served(publishedFrom(CARNET)));

    expect(document.activeElement).toBe(fiche.ficheHeading());
  });

  it.each([
    {
      way: '« Annuler »',
      dismiss: async (dialog: HTMLDialogElement) => {
        await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      },
    },
    {
      way: 'Échap',
      dismiss: async () => {
        await userEvent.keyboard('{Escape}');
      },
    },
  ])(
    'n’envoie rien quand la confirmation est annulée par $way et rend le focus à « Rendre publique »',
    async ({ dismiss }) => {
      const fiche = await openVisibilityFiche(CARNET);
      const { opener, dialog } = await fiche.askToPublish();

      await dismiss(dialog);
      await fiche.settle();

      expect(fiche.changes()).toEqual([]);
      expect(fiche.confirmations()).toEqual([]);
      expect(fiche.ficheTitle()).not.toBeNull();
      expect(fiche.badges()).toEqual(['Privée']);
      expect(await fiche.actions()).toEqual([PUBLISH, RESERVE]);
      expect(fiche.notices()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    },
  );

  it('s’ouvre au clavier depuis « Rendre publique »', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const opener = await fiche.action(PUBLISH);

    opener.focus();
    await userEvent.keyboard('{Enter}');

    const dialog = await fiche.loaded(() =>
      fiche.view.getByRole('alertdialog', { name: PUBLISH_TITLE }),
    );
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Annuler' }));
  });
});

describe('RecipeVisibilityPanel — échecs de la publication', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(WRITE_FAILURES)(
    'notifie un échec $label et garde la fiche telle quelle, focus sur « Rendre publique »',
    async ({ reply, kind, message }) => {
      const fiche = await openVisibilityFiche(CARNET);

      await fiche.publish(reply);

      expect(fiche.notices()).toEqual([{ kind, text: message }]);
      expect(fiche.badges()).toEqual(['Privée']);
      expect(await fiche.actions()).toEqual([PUBLISH, RESERVE]);
      expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual({ kind: 'private' });
      expect(document.activeElement).toBe(await fiche.action(PUBLISH));
    },
  );

  it('signale une recette disparue (404), ferme la fiche et la retire du catalogue', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    await fiche.publish(recipeGone);

    expect(fiche.notices()).toEqual([GONE]);
    expect(fiche.ficheTitle()).toBeNull();
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-2']);
  });

  it('accepte une nouvelle publication après un échec', async () => {
    const forbidden = WRITE_FAILURES.find(({ status }) => status === 403);
    assert(forbidden, 'refus 403 attendu');
    const fiche = await openVisibilityFiche(CARNET);
    await fiche.publish(forbidden.reply);

    await fiche.publish(fiche.served(publishedFrom(CARNET)));

    expect(fiche.badges()).toEqual([]);
    expect(fiche.notices().at(-1)).toEqual(PUBLISHED);
  });
});

describe('RecipeVisibilityPanel — « Mes recettes » après un changement de visibilité', () => {
  const carnet = aPrivateRecipe({ id: 'carnet', title: 'Carnet de mamie' });
  const tarte = aRecipe({ id: 'tarte', title: 'Tarte aux pommes' });
  const servedPage =
    (recipes: readonly Recipe[]): Reply =>
    (req) => {
      req.flush({ recipes, hasMore: false });
    };

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  const openCarnetFromMyRecipes = async () => {
    const app = await openAccountApp('/compte/recettes', ANA, [
      { request: MY_RECIPES, reply: servedPage([carnet, tarte]) },
    ]);
    const section = () => within(app.main().getByRole('region', { name: 'Mes recettes' }));
    await userEvent.click(section().getByRole('button', { name: 'Carnet de mamie' }));
    await app.settle();
    const panel = await vi.waitFor(() => {
      TestBed.tick();
      return app.view.getByRole('group', { name: PANEL });
    });
    const cardLabels = () => section().getAllByRole('listitem').map(visibilityLabelsIn);
    const answerListRereads = (after: readonly Recipe[]) => {
      TestBed.tick();
      for (const req of app.httpMock.match(MY_RECIPES)) servedPage(after)(req);
    };
    return { ...app, section, panel, cardLabels, answerListRereads };
  };

  it('montre la recette publiée comme « Publique » dans la liste', async () => {
    const app = await openCarnetFromMyRecipes();
    await userEvent.click(within(app.panel).getByRole('button', { name: PUBLISH }));
    const dialog = await vi.waitFor(() => {
      TestBed.tick();
      return app.view.getByRole('alertdialog', { name: PUBLISH_TITLE });
    });
    await userEvent.click(within(dialog).getByRole('button', { name: PUBLISH }));
    const published = publishedFrom(carnet);

    (await app.pending(isVisibilityChange('carnet'))).flush(published);

    await vi.waitFor(() => {
      app.answerListRereads([published, tarte]);
      expect(app.cardLabels()).toEqual([['Publique'], ['Publique']]);
    });
  });

  it('montre la recette réservée avec le nom de son groupe dans la liste', async () => {
    const app = await openCarnetFromMyRecipes();
    await userEvent.click(within(app.panel).getByRole('button', { name: RESERVE }));
    groupsServed([FAMILLE_GROUP])(
      await app.pending((req) => req.method === 'GET' && req.url === '/api/groups'),
    );
    await app.settle();
    const dialog = await vi.waitFor(() => {
      TestBed.tick();
      return app.view.getByRole('dialog', { name: RESERVE });
    });
    await userEvent.selectOptions(
      within(dialog).getByRole('combobox', { name: 'Groupe' }),
      within(dialog).getByRole('option', { name: 'Famille Martin' }),
    );
    await userEvent.click(within(dialog).getByRole('button', { name: RESERVE_SUBMIT }));
    const reserved = reservedFrom(carnet);

    (await app.pending(isVisibilityChange('carnet'))).flush(reserved);

    await vi.waitFor(() => {
      app.answerListRereads([reserved, tarte]);
      expect(app.cardLabels()).toEqual([['Groupe Famille Martin'], ['Publique']]);
    });
  });
});

const A11Y_STATES: readonly {
  readonly state: string;
  readonly recipe: Recipe;
  readonly reach: (fiche: VisibilityFiche) => Promise<unknown>;
}[] = [
  { state: 'panneau d’une recette privée', recipe: CARNET, reach: (fiche) => fiche.actions() },
  { state: 'panneau d’une recette de groupe', recipe: GALETTE, reach: (fiche) => fiche.actions() },
  { state: 'panneau d’une recette publique', recipe: TARTE, reach: (fiche) => fiche.actions() },
  {
    state: 'panneau d’une recette de démonstration',
    recipe: COPYABLE_DEMO,
    reach: (fiche) => fiche.actions(),
  },
  {
    state: 'confirmation de publication ouverte',
    recipe: CARNET,
    reach: (fiche) => fiche.askToPublish(),
  },
];

describe('RecipeVisibilityPanel — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(A11Y_STATES)(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe : $state',
    async ({ recipe, reach }) => {
      const fiche = await openVisibilityFiche(recipe);
      await reach(fiche);

      expect(fiche.panels()).toHaveLength(1);
      expect(await violationsOf(fiche.root)).toEqual([]);
    },
  );
});
