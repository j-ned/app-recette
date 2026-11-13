import { assert } from 'vitest';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { asDialog } from '../../../../testing/dialog-polyfill';
import type { RecipeComment } from '../../../core/models/recipe-comment.model';
import type { Recipe } from '../../../core/models/recipe.model';
import { hiddenBadgesIn } from '../../../shared/ui/testing/hidden-badges';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aComment, deleteComment } from '../../recipe-feedback/testing/feedback-http';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES } from '../../recipes/testing/write-failures';
import { ADMIN, openModeratedFiche } from '../testing/moderated-fiche';
import { adminDeleteComment, hideComment, restoreComment } from '../testing/moderation-http';

const HIDDEN_AT = '2026-11-13T09:45:00.000Z';
const FEEDBACK_TITLE = 'Avis des lecteurs';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const ANAS_RECIPE = aRecipe({ id: 'r-ana', title: 'Soupe d’Ana', canEdit: false });
const DEMO_RECIPE = aRecipe({ id: 'recette-1', title: 'Tarte aux poireaux', canEdit: false });

const BOBS = aComment({
  id: 'c-bob',
  authorName: 'Bob',
  body: 'Trop sucré à mon goût.',
  canEdit: false,
  canDelete: false,
});
const CLEOS = aComment({
  id: 'c-cleo',
  authorName: 'Cléo',
  body: 'Parfait avec du pain grillé.',
  canEdit: false,
  canDelete: false,
});
const ADMINS = aComment({
  id: 'c-admin',
  authorName: 'Admin',
  body: 'Merci pour la recette.',
  canEdit: true,
  canDelete: true,
});

const deleted: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};
const notFound = refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 });

const moderateComments = async (
  comments: readonly RecipeComment[],
  {
    recipe = ANAS_RECIPE,
    session = ADMIN,
  }: { readonly recipe?: Recipe; readonly session?: object | null } = {},
) => {
  const fiche = await openModeratedFiche(recipe, { session, comments });
  const { view, loaded, namesOf, fixture } = fiche;
  const articles = () => view.queryAllByRole('article');
  const articleOf = (text: string) => {
    const article = articles().find((a) => a.textContent.includes(text));
    assert(article, `commentaire « ${text} » attendu`);
    return article;
  };
  const articleWith = (text: string) => articles().filter((a) => a.textContent.includes(text));
  const action = (text: string, name: string) =>
    loaded(() => within(articleOf(text)).getByRole('button', { name }));
  const actionsOf = (text: string) =>
    namesOf(within(articleOf(text)).queryAllByRole('button')).sort();
  const askToDelete = async (text: string, title: string) => {
    const opener = await action(text, 'Supprimer');
    await userEvent.click(opener);
    await fixture.whenStable();
    const dialog = asDialog(view.getByRole('alertdialog', { name: title }));
    return { opener, dialog, inside: within(dialog) };
  };
  const feedbackTitle = () => view.getByRole('heading', { level: 3, name: FEEDBACK_TITLE });
  return {
    ...fiche,
    articles,
    articleOf,
    articleWith,
    action,
    actionsOf,
    askToDelete,
    feedbackTitle,
  };
};

describe('CommentModeration — actions proposées', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('propose Masquer et Supprimer sur chaque commentaire d’autrui à l’admin, décrits par l’en-tête du commentaire', async () => {
    const { action, actionsOf, describedTexts } = await moderateComments([BOBS, CLEOS]);
    await action(BOBS.body, 'Masquer');
    await action(CLEOS.body, 'Masquer');

    expect(actionsOf(BOBS.body)).toEqual(['Masquer', 'Supprimer']);
    expect(actionsOf(CLEOS.body)).toEqual(['Masquer', 'Supprimer']);
    expect(describedTexts(await action(BOBS.body, 'Masquer'))[0]).toMatch(/^Bob Avis /);
    expect(describedTexts(await action(BOBS.body, 'Supprimer'))[0]).toMatch(/^Bob Avis /);
  });

  it('ne double pas Supprimer sur un commentaire que l’admin peut déjà supprimer', async () => {
    const { action, actionsOf } = await moderateComments([ADMINS]);
    await action(ADMINS.body, 'Masquer');

    expect(actionsOf(ADMINS.body)).toEqual(['Masquer', 'Modifier', 'Supprimer']);
  });

  it('marque d’un badge le commentaire masqué et propose à l’admin Rétablir et Supprimer', async () => {
    const { action, actionsOf, articleOf } = await moderateComments([
      aComment({ ...BOBS, hiddenAt: HIDDEN_AT }),
      CLEOS,
    ]);
    await action(BOBS.body, 'Rétablir');

    expect(hiddenBadgesIn(articleOf(BOBS.body))).toHaveLength(1);
    expect(hiddenBadgesIn(articleOf(CLEOS.body))).toEqual([]);
    expect(actionsOf(BOBS.body)).toEqual(['Rétablir', 'Supprimer']);
  });

  it.each([
    {
      reader: 'un visiteur',
      session: null,
      comments: [BOBS],
      expected: { [BOBS.body]: [] },
    },
    {
      reader: 'un membre',
      session: aSessionBody(),
      comments: [aComment({ ...ADMINS, authorName: 'Ana Lefèvre' }), BOBS],
      expected: { [ADMINS.body]: ['Modifier', 'Supprimer'], [BOBS.body]: [] },
    },
    {
      reader: 'l’autrice de la recette',
      session: aSessionBody(),
      comments: [aComment({ ...BOBS, canDelete: true })],
      expected: { [BOBS.body]: ['Supprimer'] },
    },
  ])(
    'ne propose aucune action de modération à $reader',
    async ({ session, comments, expected }) => {
      const { actionsOf, settled } = await moderateComments(comments, { session });
      await settled();

      expect(Object.fromEntries(comments.map(({ body }) => [body, actionsOf(body)]))).toEqual(
        expected,
      );
    },
  );
});

describe('CommentModeration — masquer et rétablir', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('masque un commentaire : badge affiché, bouton Rétablir, focus conservé, toast', async () => {
    const { action, actionsOf, articleOf, nextRequest, settled, notices } = await moderateComments([
      BOBS,
      CLEOS,
    ]);

    await userEvent.click(await action(BOBS.body, 'Masquer'));
    (await nextRequest(hideComment('c-bob'))).flush(aComment({ ...BOBS, hiddenAt: HIDDEN_AT }));
    await settled();

    expect(hiddenBadgesIn(articleOf(BOBS.body))).toHaveLength(1);
    expect(hiddenBadgesIn(articleOf(CLEOS.body))).toEqual([]);
    expect(actionsOf(BOBS.body)).toEqual(['Rétablir', 'Supprimer']);
    expect(document.activeElement).toBe(await action(BOBS.body, 'Rétablir'));
    expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire masqué.' }]);
  });

  it('rétablit un commentaire masqué : badge retiré, bouton Masquer, focus conservé, toast', async () => {
    const { action, actionsOf, articleOf, nextRequest, settled, notices } = await moderateComments([
      aComment({ ...BOBS, hiddenAt: HIDDEN_AT }),
    ]);

    await userEvent.click(await action(BOBS.body, 'Rétablir'));
    (await nextRequest(restoreComment('c-bob'))).flush(BOBS);
    await settled();

    expect(hiddenBadgesIn(articleOf(BOBS.body))).toEqual([]);
    expect(actionsOf(BOBS.body)).toEqual(['Masquer', 'Supprimer']);
    expect(document.activeElement).toBe(await action(BOBS.body, 'Masquer'));
    expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire rétabli.' }]);
  });
});

describe('CommentModeration — supprimer', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('supprime un commentaire d’autrui après confirmation : ligne retirée, focus sur Avis des lecteurs, toast', async () => {
    const {
      askToDelete,
      nextRequest,
      settled,
      articles,
      articleWith,
      confirmations,
      notices,
      feedbackTitle,
      httpMock,
    } = await moderateComments([BOBS, CLEOS]);
    const { dialog, inside } = await askToDelete(BOBS.body, 'Supprimer le commentaire de Bob ?');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    deleted(await nextRequest(adminDeleteComment('c-bob')));
    await settled();

    httpMock.expectNone(deleteComment('c-bob'));
    expect(confirmations()).toEqual([]);
    expect(articleWith(BOBS.body)).toEqual([]);
    expect(articles()).toHaveLength(1);
    expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire supprimé.' }]);
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(feedbackTitle());
    });
  });

  it('supprime un commentaire sous une recette de démonstration', async () => {
    const { askToDelete, nextRequest, settled, articles, notices } = await moderateComments(
      [BOBS],
      { recipe: DEMO_RECIPE },
    );
    const { inside } = await askToDelete(BOBS.body, 'Supprimer le commentaire de Bob ?');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    deleted(await nextRequest(adminDeleteComment('c-bob')));
    await settled();

    expect(articles()).toEqual([]);
    expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire supprimé.' }]);
  });

  it('n’envoie rien quand la confirmation est annulée et rend le focus à Supprimer', async () => {
    const { askToDelete, settled, httpMock, articleWith, confirmations, notices } =
      await moderateComments([BOBS]);
    const { opener, inside } = await askToDelete(BOBS.body, 'Supprimer le commentaire de Bob ?');

    await userEvent.click(inside.getByRole('button', { name: 'Annuler' }));
    await settled();

    httpMock.expectNone(adminDeleteComment('c-bob'));
    expect(confirmations()).toEqual([]);
    expect(articleWith(BOBS.body)).toHaveLength(1);
    expect(notices()).toEqual([]);
    expect(document.activeElement).toBe(opener);
  });
});

describe('CommentModeration — échecs', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      action: 'masquage',
      run: async (fiche: Awaited<ReturnType<typeof moderateComments>>) => {
        await userEvent.click(await fiche.action(BOBS.body, 'Masquer'));
        return fiche.nextRequest(hideComment('c-bob'));
      },
    },
    {
      action: 'suppression',
      run: async (fiche: Awaited<ReturnType<typeof moderateComments>>) => {
        const { inside } = await fiche.askToDelete(BOBS.body, 'Supprimer le commentaire de Bob ?');
        await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
        return fiche.nextRequest(adminDeleteComment('c-bob'));
      },
    },
  ])('signale un commentaire disparu (404) au $action et retire sa ligne', async ({ run }) => {
    const fiche = await moderateComments([BOBS, CLEOS]);

    notFound(await run(fiche));
    await fiche.settled();

    expect(fiche.notices()).toEqual([{ kind: 'warning', text: 'Ce contenu n’existe plus.' }]);
    expect(fiche.articleWith(BOBS.body)).toEqual([]);
    expect(fiche.articles()).toHaveLength(1);
  });

  it.each(WRITE_FAILURES.filter(({ status }) => status === 403 || status === 429))(
    'notifie un refus $label du masquage et garde le commentaire tel quel',
    async ({ reply, kind, message }) => {
      const { action, actionsOf, articleOf, nextRequest, settled, notices } =
        await moderateComments([BOBS]);

      await userEvent.click(await action(BOBS.body, 'Masquer'));
      reply(await nextRequest(hideComment('c-bob')));
      await settled();

      expect(notices()).toEqual([{ kind, text: message }]);
      expect(hiddenBadgesIn(articleOf(BOBS.body))).toEqual([]);
      expect(actionsOf(BOBS.body)).toEqual(['Masquer', 'Supprimer']);
    },
  );
});

describe('CommentModeration — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec les boutons de modération', async () => {
    const { fixture, action } = await moderateComments([
      aComment({ ...BOBS, hiddenAt: HIDDEN_AT }),
      CLEOS,
    ]);
    await action(BOBS.body, 'Rétablir');
    await action(CLEOS.body, 'Masquer');

    const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
