import { assert } from 'vitest';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { asDialog } from '../../../../testing/dialog-polyfill';
import type { Recipe } from '../../../core/models/recipe.model';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES, deletion } from '../../recipes/testing/write-failures';
import { ADMIN, deferBlocksOfFiche, openModeratedFiche } from '../testing/moderated-fiche';
import { adminDeleteRecipe, hideRecipe, restoreRecipe } from '../testing/moderation-http';

const HIDDEN_AT = '2026-11-13T09:30:00.000Z';
const HIDDEN_NOTICE = 'Masqué par la modération';
const CONFIRMATION = 'Supprimer « Gratin de la maison » ?';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const gratin = (overrides: Partial<Recipe> = {}) =>
  aRecipe({ id: 'r-1', title: 'Gratin de la maison', canEdit: false, ...overrides });
const SOUPE = aRecipe({ id: 'r-2', title: 'Soupe au pistou', canEdit: false });
const ANA = aSessionBody();

const deleted: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};
const notFound = refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 });

const moderate = async (recipe: Recipe = gratin()) => {
  const fiche = await openModeratedFiche(recipe, { otherRecipes: [SOUPE] });
  const { view, loaded, namesOf, fixture } = fiche;
  const group = () => loaded(() => view.getByRole('group', { name: 'Modération' }));
  const groupButtons = async () => namesOf(within(await group()).getAllByRole('button'));
  const action = async (name: string) => within(await group()).getByRole('button', { name });
  const notes = () => view.queryAllByRole('note').map(fiche.textOf);
  const shownInCatalogue = (id: string) => fiche.catalogue().find((r) => r.id === id);
  const askToDelete = async () => {
    const opener = await action('Supprimer');
    await userEvent.click(opener);
    await fixture.whenStable();
    const dialog = asDialog(view.getByRole('alertdialog', { name: CONFIRMATION }));
    return { opener, dialog, inside: within(dialog) };
  };
  return { ...fiche, group, groupButtons, action, notes, shownInCatalogue, askToDelete };
};

describe('RecipeModeration — actions proposées', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('propose à l’admin Masquer puis Supprimer, regroupés sous « Modération » et décrits par le titre de la fiche', async () => {
    const { group, groupButtons, describedTexts } = await moderate();

    expect(await groupButtons()).toEqual(['Masquer', 'Supprimer']);
    expect(
      within(await group())
        .getAllByRole('button')
        .map(describedTexts),
    ).toEqual([['Gratin de la maison'], ['Gratin de la maison']]);
  });

  it.each([
    { reader: 'un visiteur', session: null, recipe: gratin() },
    { reader: 'un membre', session: ANA, recipe: gratin() },
    { reader: 'l’autrice', session: ANA, recipe: gratin({ canEdit: true }) },
    {
      reader: 'l’autrice d’une recette masquée',
      session: ANA,
      recipe: gratin({ canEdit: true, hiddenAt: HIDDEN_AT }),
    },
  ])('ne propose aucune action de modération à $reader', async ({ session, recipe }) => {
    const { view, settled } = await openModeratedFiche(recipe, { session });
    await settled();

    expect(view.queryAllByRole('group', { name: 'Modération' })).toEqual([]);
    expect(view.queryAllByRole('button', { name: /^(Masquer|Rétablir)$/ })).toEqual([]);
  });

  it.each([
    { reader: 'un visiteur', session: null, blocks: 1 },
    { reader: 'un membre', session: ANA, blocks: 1 },
    { reader: 'l’admin', session: ADMIN, blocks: 2 },
  ])(
    'ne déclare le bloc différé de modération que pour l’admin : $blocks bloc(s) pour $reader',
    async ({ session, blocks }) => {
      expect(await deferBlocksOfFiche(gratin(), session)).toHaveLength(blocks);
    },
  );

  it('ne double pas le bouton Supprimer quand l’admin est l’auteur de la recette', async () => {
    const { view, groupButtons } = await moderate(gratin({ canEdit: true }));

    expect(await groupButtons()).toEqual(['Masquer']);
    expect(view.getAllByRole('button', { name: /^Supprimer/ }).map((b) => b.title)).toEqual([
      'Supprimer cette recette',
    ]);
  });
});

describe('RecipeModeration — masquer et rétablir', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('masque la recette : bandeau affiché, bouton devenu Rétablir, focus conservé, catalogue à jour, toast', async () => {
    const { action, groupButtons, notes, nextRequest, settled, notices, shownInCatalogue } =
      await moderate();

    await userEvent.click(await action('Masquer'));
    (await nextRequest(hideRecipe('r-1'))).flush(gratin({ hiddenAt: HIDDEN_AT }));
    await settled();

    expect(notes()).toEqual([HIDDEN_NOTICE]);
    expect(await groupButtons()).toEqual(['Rétablir', 'Supprimer']);
    expect(document.activeElement).toBe(await action('Rétablir'));
    expect(shownInCatalogue('r-1')?.hiddenAt).toBe(HIDDEN_AT);
    expect(notices()).toEqual([{ kind: 'success', text: 'Recette masquée.' }]);
  });

  it('rétablit la recette masquée : bandeau retiré, bouton redevenu Masquer, focus conservé, catalogue à jour, toast', async () => {
    const { action, groupButtons, notes, nextRequest, settled, notices, shownInCatalogue } =
      await moderate(gratin({ hiddenAt: HIDDEN_AT }));
    expect(notes()).toEqual([HIDDEN_NOTICE]);

    await userEvent.click(await action('Rétablir'));
    (await nextRequest(restoreRecipe('r-1'))).flush(gratin());
    await settled();

    expect(notes()).toEqual([]);
    expect(await groupButtons()).toEqual(['Masquer', 'Supprimer']);
    expect(document.activeElement).toBe(await action('Masquer'));
    expect(shownInCatalogue('r-1')?.hiddenAt).toBeNull();
    expect(notices()).toEqual([{ kind: 'success', text: 'Recette rétablie.' }]);
  });

  it('n’envoie qu’un masquage pour un double clic', async () => {
    const { action, nextRequest, settled, httpMock } = await moderate();

    await userEvent.dblClick(await action('Masquer'));
    (await nextRequest(hideRecipe('r-1'))).flush(gratin({ hiddenAt: HIDDEN_AT }));
    await settled();

    expect(httpMock.match((req) => req.url.startsWith('/api/admin/'))).toEqual([]);
  });
});

describe('RecipeModeration — supprimer', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('supprime après confirmation : fiche fermée, recette retirée du catalogue, toast', async () => {
    const { askToDelete, nextRequest, settled, ficheTitle, confirmations, catalogue, notices } =
      await moderate();
    const { dialog, inside } = await askToDelete();
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    deleted(await nextRequest(adminDeleteRecipe('r-1')));
    await settled();

    expect(confirmations()).toEqual([]);
    expect(ficheTitle()).toBeNull();
    expect(catalogue().map((recipe) => recipe.id)).toEqual(['r-2']);
    expect(notices()).toEqual([{ kind: 'success', text: 'Recette supprimée.' }]);
  });

  it('passe par la route d’administration, jamais par celle de l’auteur', async () => {
    const { askToDelete, nextRequest, settled, httpMock } = await moderate();
    const { inside } = await askToDelete();

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    deleted(await nextRequest(adminDeleteRecipe('r-1')));
    await settled();

    expect(httpMock.match(deletion('r-1'))).toEqual([]);
  });

  it('n’envoie rien quand la confirmation est annulée et rend le focus à Supprimer', async () => {
    const { askToDelete, settled, httpMock, ficheTitle, confirmations, catalogue, notices } =
      await moderate();
    const { opener, inside } = await askToDelete();

    await userEvent.click(inside.getByRole('button', { name: 'Annuler' }));
    await settled();

    httpMock.expectNone(adminDeleteRecipe('r-1'));
    expect(confirmations()).toEqual([]);
    expect(ficheTitle()).not.toBeNull();
    expect(catalogue().map((recipe) => recipe.id)).toEqual(['r-1', 'r-2']);
    expect(notices()).toEqual([]);
    expect(document.activeElement).toBe(opener);
  });
});

describe('RecipeModeration — échecs', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      action: 'masquage',
      run: async (fiche: Awaited<ReturnType<typeof moderate>>) => {
        await userEvent.click(await fiche.action('Masquer'));
        return fiche.nextRequest(hideRecipe('r-1'));
      },
    },
    {
      action: 'suppression',
      run: async (fiche: Awaited<ReturnType<typeof moderate>>) => {
        const { inside } = await fiche.askToDelete();
        await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
        return fiche.nextRequest(adminDeleteRecipe('r-1'));
      },
    },
  ])(
    'signale un contenu disparu (404) au $action, ferme la fiche et le retire du catalogue',
    async ({ run }) => {
      const fiche = await moderate();

      notFound(await run(fiche));
      await fiche.settled();

      expect(fiche.notices()).toEqual([{ kind: 'warning', text: 'Ce contenu n’existe plus.' }]);
      expect(fiche.ficheTitle()).toBeNull();
      expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-2']);
    },
  );

  it.each(WRITE_FAILURES.filter(({ status }) => status === 403 || status === 429))(
    'notifie un refus $label du masquage et garde la fiche telle quelle',
    async ({ reply, kind, message }) => {
      const { action, nextRequest, settled, notices, notes, groupButtons, shownInCatalogue } =
        await moderate();

      await userEvent.click(await action('Masquer'));
      reply(await nextRequest(hideRecipe('r-1')));
      await settled();

      expect(notices()).toEqual([{ kind, text: message }]);
      expect(notes()).toEqual([]);
      expect(await groupButtons()).toEqual(['Masquer', 'Supprimer']);
      expect(shownInCatalogue('r-1')?.hiddenAt).toBeNull();
    },
  );

  it('accepte une nouvelle action après un échec', async () => {
    const forbidden = WRITE_FAILURES.find(({ status }) => status === 403);
    assert(forbidden, 'refus 403 attendu');
    const { action, nextRequest, settled, notes } = await moderate();
    await userEvent.click(await action('Masquer'));
    forbidden.reply(await nextRequest(hideRecipe('r-1')));
    await settled();

    await userEvent.click(await action('Masquer'));
    (await nextRequest(hideRecipe('r-1'))).flush(gratin({ hiddenAt: HIDDEN_AT }));
    await settled();

    expect(notes()).toEqual([HIDDEN_NOTICE]);
  });
});

describe('RecipeModeration — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec les actions de modération', async () => {
    const { fixture, groupButtons } = await moderate(gratin({ hiddenAt: HIDDEN_AT }));
    expect(await groupButtons()).toEqual(['Rétablir', 'Supprimer']);

    const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
