import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { openAccountApp, startAccountApp } from '../../account/testing/account-app.harness';
import { accountsPage, anAccountPage } from '../../admin/testing/admin-http';
import { type Reply, refuse, tooManyAttempts } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aComment } from '../../recipe-feedback/testing/feedback-http';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import {
  aHiddenComment,
  aHiddenContentPage,
  aHiddenRecipe,
  hiddenContentQueryOf,
  isHiddenContentRead,
  restoreComment,
  restoreRecipe,
  serveHiddenContent,
} from '../testing/moderation-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const ADMIN_SESSION = aSessionBody({
  id: 'user-admin',
  name: 'Admin',
  role: 'admin',
  twoFactorEnabled: true,
});

const AVIS_BOB = aHiddenComment({
  id: 'commentaire-bob',
  recipeId: 'recette-cleo',
  excerpt: 'Trop sucré à mon goût.',
  authorName: 'Bob Martin',
  hiddenAt: '2026-11-13T09:45:00.000Z',
});
const SOUPE = aHiddenRecipe({
  id: 'recette-ana',
  title: 'Soupe d’Ana',
  authorName: 'Ana Lefèvre',
  hiddenAt: '2026-11-12T23:30:00.000Z',
});
const GRATIN_DEMO = aHiddenRecipe({
  id: 'recette-demo',
  title: 'Gratin dauphinois',
  authorName: null,
  hiddenAt: '2026-11-10T08:00:00.000Z',
});
const PAGE = aHiddenContentPage([AVIS_BOB, SOUPE, GRATIN_DEMO]);

const manyComments = (count: number, from = 1) =>
  Array.from({ length: count }, (_, i) =>
    aHiddenComment({ id: `commentaire-${String(from + i)}`, excerpt: `Avis ${String(from + i)}` }),
  );
const FIRST_OF_TWO = aHiddenContentPage(manyComments(20), { total: 23 });
const SECOND_OF_TWO = aHiddenContentPage(manyComments(3, 21), { total: 23, page: 2 });

const ficheOf = (id: string, title: string) =>
  aRecipe({ id, title, canEdit: false, hiddenAt: null });
const readRecipe = (id: string) => ({ method: 'GET', url: `/api/recipes/${id}` });
const notFound = refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 });
const serverError = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });
const invalidPage: Reply = (req) => {
  req.flush({ ...PAGE, items: [{ ...SOUPE, hiddenAt: null }] });
};

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

const isInactive = (button: HTMLElement): boolean =>
  button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true';

const openHidden = async (page = PAGE, reply: Reply = serveHiddenContent(page)) => {
  const app = await openAccountApp('/admin', ADMIN_SESSION, [
    accountsPage(anAccountPage()),
    { request: isHiddenContentRead, reply },
  ]);
  const section = () => within(app.main().getByRole('region', { name: 'Contenus masqués' }));
  const heading = () => app.main().getByRole('heading', { level: 2, name: 'Contenus masqués' });
  const table = () => section().getByRole('table');
  const status = () => normalized(section().getByRole('status'));
  const bodyRows = (): HTMLTableRowElement[] =>
    Array.from(table().querySelectorAll<HTMLTableRowElement>('tbody tr'));
  const rowCells = (): string[][] =>
    bodyRows().map((row) => Array.from(row.querySelectorAll('th, td')).map(normalized));
  const labels = (): string[] => rowCells().map((cells) => cells[1] ?? '');
  const rowOf = (label: string): HTMLTableRowElement => {
    const row = bodyRows().find((candidate) => within(candidate).queryByText(label) !== null);
    if (row === undefined) throw new Error(`aucune ligne pour ${label}`);
    return row;
  };
  const actionOf = (label: string, name: 'Voir' | 'Rétablir') =>
    within(rowOf(label)).getByRole('button', { name });
  const pages = () =>
    within(app.main().getByRole('navigation', { name: 'Pages des contenus masqués' }));
  const pendingRead = () => app.pending(isHiddenContentRead);
  const readsInFlight = () => {
    TestBed.tick();
    return app.httpMock.match(isHiddenContentRead);
  };
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const describedTexts = (element: HTMLElement): string[] =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id !== '')
      .map((id) => {
        const target = document.getElementById(id);
        return target === null ? `#${id} absent` : normalized(target);
      });
  return {
    ...app,
    section,
    heading,
    table,
    status,
    rowCells,
    labels,
    rowOf,
    actionOf,
    pages,
    pendingRead,
    readsInFlight,
    toasts,
    describedTexts,
  };
};

describe('HiddenContentSection — contenus masqués dans /admin', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  describe('lecture', () => {
    it('demande la première page des contenus masqués à l’arrivée', async () => {
      const app = await startAccountApp('/admin', ADMIN_SESSION);
      await app.answer(accountsPage(anAccountPage()));

      const read = await app.pending(isHiddenContentRead);
      serveHiddenContent(PAGE)(read);
      await app.settle();

      expect(hiddenContentQueryOf(read.request)).toEqual({ page: '1' });
    });

    it('liste les contenus masqués sous les comptes, avec type, contenu, auteur et date, et annonce leur nombre', async () => {
      const { main, table, status, rowCells } = await openHidden();

      expect(main().getAllByRole('heading', { level: 2 }).map(normalized)).toEqual([
        'Comptes',
        'Contenus masqués',
      ]);
      expect(status()).toBe('3 contenus masqués');
      expect(main().getByRole('table', { name: 'Contenus masqués, page 1 sur 1' })).toBe(table());
      expect(within(table()).getAllByRole('columnheader').map(normalized)).toEqual([
        'Type',
        'Contenu',
        'Auteur',
        'Masqué le',
        'Actions',
      ]);
      expect(within(table()).getAllByRole('rowheader').map(normalized)).toEqual([
        'Trop sucré à mon goût.',
        'Soupe d’Ana',
        'Gratin dauphinois',
      ]);
      expect(rowCells()).toEqual([
        [
          'Commentaire',
          'Trop sucré à mon goût.',
          'Bob Martin',
          '13 novembre 2026',
          'Voir Rétablir',
        ],
        ['Recette', 'Soupe d’Ana', 'Ana Lefèvre', '13 novembre 2026', 'Voir Rétablir'],
        [
          'Recette',
          'Gratin dauphinois',
          'Recette de démonstration',
          '10 novembre 2026',
          'Voir Rétablir',
        ],
      ]);
    });

    it('enveloppe le tableau dans une région défilante nommée par sa légende', async () => {
      const { main, table } = await openHidden();

      const region = main().getByRole('region', { name: 'Contenus masqués, page 1 sur 1' });

      expect(region.contains(table())).toBe(true);
      expect(region.getAttribute('tabindex')).toBe('0');
    });

    it('décrit Voir et Rétablir par le contenu de leur ligne', async () => {
      const { actionOf, describedTexts } = await openHidden();

      expect(
        ['Trop sucré à mon goût.', 'Soupe d’Ana'].map((label) =>
          (['Voir', 'Rétablir'] as const).map((name) => describedTexts(actionOf(label, name))),
        ),
      ).toEqual([
        [['Trop sucré à mon goût.'], ['Trop sucré à mon goût.']],
        [['Soupe d’Ana'], ['Soupe d’Ana']],
      ]);
    });

    it('annonce qu’aucun contenu n’est masqué', async () => {
      const { section, status } = await openHidden(aHiddenContentPage([], { total: 0 }));

      expect(status()).toBe('Aucun contenu masqué.');
      expect(section().queryAllByRole('button', { name: /^(Voir|Rétablir)$/ })).toEqual([]);
    });

    it.each([
      { failure: 'un refus du serveur', reply: serverError },
      { failure: 'une réponse invalide', reply: invalidPage },
    ])('affiche l’erreur de lecture après $failure et relit sur Réessayer', async ({ reply }) => {
      const app = await openHidden(PAGE, reply);
      const failure = 'La liste des contenus masqués n’a pas pu être chargée.';

      expect(normalized(app.section().getByRole('alert'))).toBe(failure);
      expect(app.section().queryByRole('table')).toBeNull();
      expect(app.toasts()).toEqual([]);
      expect(app.main().getByRole('table', { name: /^Comptes inscrits/ })).toBeTruthy();

      await userEvent.click(app.section().getByRole('button', { name: 'Réessayer' }));
      const retry = await app.pendingRead();
      serveHiddenContent(PAGE)(retry);
      await app.settle();

      expect(hiddenContentQueryOf(retry.request)).toEqual({ page: '1' });
      expect(app.section().queryByRole('alert')).toBeNull();
      expect(app.labels()).toEqual(['Trop sucré à mon goût.', 'Soupe d’Ana', 'Gratin dauphinois']);
    });
  });

  describe('pagination', () => {
    it('a sa propre navigation, distincte de celle des comptes', async () => {
      const { main, section } = await openHidden();

      const accounts = main().getByRole('navigation', { name: 'Pages des comptes' });
      const hidden = main().getByRole('navigation', { name: 'Pages des contenus masqués' });

      expect(hidden).not.toBe(accounts);
      expect(section().getByRole('navigation')).toBe(hidden);
    });

    it('passe à la page suivante puis précédente, région occupée pendant la lecture, boutons inactifs aux bornes, focus sur Contenus masqués', async () => {
      const app = await openHidden(FIRST_OF_TWO);
      const previous = () => app.pages().getByRole('button', { name: 'Page précédente' });
      const next = () => app.pages().getByRole('button', { name: 'Page suivante' });
      expect(isInactive(previous())).toBe(true);
      await userEvent.click(previous());
      expect(app.readsInFlight()).toEqual([]);

      await userEvent.click(next());
      const forward = await app.pendingRead();
      expect(
        app
          .main()
          .getByRole('region', { name: 'Contenus masqués, page 1 sur 2' })
          .getAttribute('aria-busy'),
      ).toBe('true');
      serveHiddenContent(SECOND_OF_TWO)(forward);
      await app.settle();

      expect(hiddenContentQueryOf(forward.request)).toEqual({ page: '2' });
      expect(app.main().getByRole('table', { name: 'Contenus masqués, page 2 sur 2' })).toBe(
        app.table(),
      );
      expect(app.labels()).toEqual(['Avis 21', 'Avis 22', 'Avis 23']);
      expect(document.activeElement).toBe(app.heading());
      expect(isInactive(next())).toBe(true);
      await userEvent.click(next());
      expect(app.readsInFlight()).toEqual([]);

      await userEvent.click(previous());
      const back = await app.pendingRead();
      serveHiddenContent(FIRST_OF_TWO)(back);
      await app.settle();

      expect(hiddenContentQueryOf(back.request)).toEqual({ page: '1' });
      expect(app.main().getByRole('table', { name: 'Contenus masqués, page 1 sur 2' })).toBe(
        app.table(),
      );
      expect(document.activeElement).toBe(app.heading());
    });

    it('plafonne la pagination à 50 pages', async () => {
      const { main, table, pages } = await openHidden(
        aHiddenContentPage(manyComments(20), { total: 1234 }),
      );

      expect(main().getByRole('table', { name: 'Contenus masqués, page 1 sur 50' })).toBe(table());
      expect(pages().getByText('Page 1 sur 50')).toBeTruthy();
    });
  });

  describe('rétablir', () => {
    const TWO = aHiddenContentPage([AVIS_BOB, SOUPE]);

    it.each([
      {
        kind: 'une recette',
        label: 'Soupe d’Ana',
        restore: restoreRecipe('recette-ana'),
        restored: aRecipe({ id: 'recette-ana', title: 'Soupe d’Ana', canEdit: false }),
        kept: AVIS_BOB,
        keptLabel: 'Trop sucré à mon goût.',
        toast: 'Succès : Recette rétablie.',
      },
      {
        kind: 'un commentaire',
        label: 'Trop sucré à mon goût.',
        restore: restoreComment('commentaire-bob'),
        restored: aComment({ id: 'commentaire-bob', body: 'Trop sucré à mon goût.' }),
        kept: SOUPE,
        keptLabel: 'Soupe d’Ana',
        toast: 'Succès : Commentaire rétabli.',
      },
    ])(
      'rétablit $kind : ligne retirée, nombre mis à jour, toast, focus sur Contenus masqués',
      async ({ label, restore, restored, kept, keptLabel, toast }) => {
        const app = await openHidden(TWO);

        await userEvent.click(app.actionOf(label, 'Rétablir'));
        const sent = await app.pending(restore);
        sent.flush(restored);
        const reread = await app.pendingRead();
        serveHiddenContent(aHiddenContentPage([kept]))(reread);
        await app.settle();

        expect(hiddenContentQueryOf(reread.request)).toEqual({ page: '1' });
        expect(app.labels()).toEqual([keptLabel]);
        expect(app.status()).toBe('1 contenu masqué');
        expect(app.toasts()).toEqual([toast]);
        expect(document.activeElement).toBe(app.heading());
      },
    );

    it('n’envoie qu’un rétablissement pour un double clic', async () => {
      const app = await openHidden(TWO);

      await userEvent.dblClick(app.actionOf('Soupe d’Ana', 'Rétablir'));
      TestBed.tick();
      const sent = app.httpMock.match(restoreRecipe('recette-ana'));

      expect(sent).toHaveLength(1);
      for (const req of sent) req.flush(aRecipe({ id: 'recette-ana', canEdit: false }));
      await app.settle();
    });

    it('signale un contenu disparu et relit la liste', async () => {
      const app = await openHidden(TWO);

      await userEvent.click(app.actionOf('Soupe d’Ana', 'Rétablir'));
      notFound(await app.pending(restoreRecipe('recette-ana')));
      serveHiddenContent(aHiddenContentPage([AVIS_BOB]))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Avertissement : Ce contenu n’existe plus.']);
      expect(app.labels()).toEqual(['Trop sucré à mon goût.']);
    });

    it('annonce un refus pour trop de requêtes sans relire la liste', async () => {
      const app = await openHidden(TWO);

      await userEvent.click(app.actionOf('Soupe d’Ana', 'Rétablir'));
      tooManyAttempts(await app.pending(restoreRecipe('recette-ana')));
      await app.settle();

      expect(app.toasts()).toEqual([
        'Avertissement : Trop de requêtes. Réessayez dans 30 secondes.',
      ]);
      expect(app.readsInFlight()).toEqual([]);
      expect(app.labels()).toEqual(['Trop sucré à mon goût.', 'Soupe d’Ana']);
    });
  });

  describe('voir le contenu', () => {
    it.each([
      {
        kind: 'd’une recette masquée',
        label: 'Soupe d’Ana',
        id: 'recette-ana',
        title: 'Soupe d’Ana',
      },
      {
        kind: 'de la recette d’un commentaire masqué',
        label: 'Trop sucré à mon goût.',
        id: 'recette-cleo',
        title: 'Tarte de Cléo',
      },
    ])('ouvre la fiche $kind', async ({ label, id, title }) => {
      const app = await openHidden();

      await userEvent.click(app.actionOf(label, 'Voir'));
      (await app.pending(readRecipe(id))).flush(ficheOf(id, title));
      await app.settle();

      expect(app.view.getByRole('heading', { level: 2, name: title })).toBeTruthy();
    });

    it('relit la page courante à la fermeture de la fiche ouverte depuis la liste', async () => {
      const app = await openHidden();
      await userEvent.click(app.actionOf('Soupe d’Ana', 'Voir'));
      (await app.pending(readRecipe('recette-ana'))).flush(ficheOf('recette-ana', 'Soupe d’Ana'));
      await app.settle();

      await userEvent.click(app.view.getByRole('button', { name: 'Fermer' }));
      const reread = await app.pendingRead();
      serveHiddenContent(aHiddenContentPage([AVIS_BOB, GRATIN_DEMO]))(reread);
      await app.settle();

      expect(hiddenContentQueryOf(reread.request)).toEqual({ page: '1' });
      expect(app.view.queryByRole('heading', { level: 2, name: 'Soupe d’Ana' })).toBeNull();
      expect(app.labels()).toEqual(['Trop sucré à mon goût.', 'Gratin dauphinois']);
      expect(app.status()).toBe('2 contenus masqués');
    });

    it('signale une recette disparue à l’ouverture et relit la liste', async () => {
      const app = await openHidden();

      await userEvent.click(app.actionOf('Soupe d’Ana', 'Voir'));
      notFound(await app.pending(readRecipe('recette-ana')));
      serveHiddenContent(aHiddenContentPage([AVIS_BOB, GRATIN_DEMO]))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Avertissement : Ce contenu n’existe plus.']);
      expect(app.view.queryByRole('heading', { level: 2, name: 'Soupe d’Ana' })).toBeNull();
      expect(app.labels()).toEqual(['Trop sucré à mon goût.', 'Gratin dauphinois']);
    });
  });

  it('n’a aucune violation axe sur la page complète, contenus masqués listés', async () => {
    const { root, router, labels } = await openHidden();

    const results = await axe.run(root, AXE_OPTIONS);

    expect(router.url).toBe('/admin');
    expect(labels()).toHaveLength(3);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
