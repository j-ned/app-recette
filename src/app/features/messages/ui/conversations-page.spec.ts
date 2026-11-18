import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { ConversationSummary } from '../../../core/models/message.model';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { Clock } from '../../../core/time/clock';
import { openAccountApp, startAccountApp } from '../../account/testing/account-app.harness';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { AXE_OPTIONS, normalized } from '../../groups/testing/group-page.harness';
import { aGroupSummary, groupsList } from '../../groups/testing/groups-http';
import {
  aConversationListPage,
  aConversationSummary,
  conversationsPage,
  conversationsReadOf,
  isConversationsRead,
} from '../testing/messages-http';

const NOW = Date.parse('2026-11-17T09:00:30.000Z');
const CLOCK = { provide: Clock, useValue: { now: () => NOW } };
const ANA_SESSION = aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre' });

const LOADING = 'Chargement des conversations…';
const READ_FAILED = 'Vos conversations n’ont pas pu être chargées.';
const EMPTY =
  'Vous n’avez encore aucune conversation. Écrivez à un membre depuis la page d’un de vos groupes.';
const MORE = 'Afficher plus de conversations';
const NOTICE =
  'Vos messages sont privés : seuls vous et votre correspondant pouvez les lire. Ils sont conservés un an puis effacés automatiquement, et supprimés avec votre compte. L’administration du site n’y a pas accès depuis l’application. Ils ne sont pas chiffrés de bout en bout : la personne qui exploite le site peut techniquement y accéder en base.';
const SERVICE_DOWN = 'Erreur : Le service est indisponible. Réessayez plus tard.';

const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const signedOut: Reply = (req) => {
  req.flush({ success: true });
};

const serverDown = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

const CLEO = aConversationSummary({
  id: '1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
  correspondentName: 'Cléo Durand',
  unread: true,
  lastMessage: {
    excerpt: 'À demain pour la tarte !',
    sentAt: '2026-11-17T08:55:30.000Z',
    fromViewer: false,
  },
});
const BOB = aConversationSummary({
  id: '2e3d4c5b-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
  correspondentName: 'Bob Martin',
  unread: false,
  lastMessage: {
    excerpt: 'Merci pour la recette',
    sentAt: '2026-11-16T09:00:30.000Z',
    fromViewer: true,
  },
});
const EVE = aConversationSummary({
  id: '3f4e5d6c-7a8b-4c9d-8e1f-2a3b4c5d6e7f',
  correspondentName: 'Ève Petit',
  unread: false,
  lastMessage: {
    excerpt: 'Le gratin était parfait',
    sentAt: '2026-11-17T06:00:30.000Z',
    fromViewer: false,
  },
});

const numbered = (from: number, count: number): ConversationSummary[] =>
  Array.from({ length: count }, (_, i) =>
    aConversationSummary({
      id: `00000000-0000-4000-8000-${String(from + i).padStart(12, '0')}`,
      correspondentName: `Membre n°${from + i}`,
    }),
  );

const namesOf = (conversations: readonly ConversationSummary[]): string[] =>
  conversations.map(({ correspondentName }) => correspondentName);

const ranks = (count: number): number[] => Array.from({ length: count }, (_, i) => i);

const withConversations = <T extends Awaited<ReturnType<typeof startAccountApp>>>(app: T) => {
  const region = () => app.main().getByRole('region', { name: 'Messages' });
  const section = () => within(region());
  const items = () => section().queryAllByRole('listitem');
  const links = () => items().map((item) => within(item).getByRole('link'));
  // Rang de la ligne qui porte chaque nom, -1 si aucune.
  const rowsOf = (names: readonly string[]) =>
    names.map((name) => items().findIndex((item) => within(item).queryByText(name) !== null));
  const more = () => section().queryByRole('button', { name: MORE });
  const nextRequest = (cursor: string) => app.pending(isConversationsRead(cursor));
  const loadMore = async (cursor: string) => {
    const button = more();
    if (button === null) throw new Error('bouton « Afficher plus de conversations » attendu');
    await userEvent.click(button);
    return nextRequest(cursor);
  };
  const shown = (count: number) =>
    vi.waitFor(() => {
      TestBed.tick();
      expect(items()).toHaveLength(count);
    });
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  return {
    ...app,
    region,
    section,
    items,
    links,
    rowsOf,
    more,
    nextRequest,
    loadMore,
    shown,
    toasts,
  };
};

const openConversations = async (firstPage: Reply) =>
  withConversations(
    await openAccountApp(
      '/messages',
      ANA_SESSION,
      [{ request: isConversationsRead(), reply: firstPage }],
      [CLOCK],
    ),
  );

const serving = (items: readonly ConversationSummary[], nextCursor: string | null = null): Reply =>
  conversationsPage(items, nextCursor);

const axeViolations = async (root: HTMLElement): Promise<string[]> =>
  (await axe.run(root, AXE_OPTIONS)).violations.map(
    (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );

describe('ConversationsPage — /messages', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('accès', () => {
    it('envoie un visiteur se connecter avec /messages en retour', async () => {
      const { router } = await openAccountApp('/messages', null);

      expect(router.url).toBe('/connexion?returnUrl=%2Fmessages');
    });

    it('ramène le visiteur sur Messages une fois connecté', async () => {
      const { router, main, signInAs } = await openAccountApp('/messages', null, [], [CLOCK]);

      await signInAs(ANA_SESSION, [{ request: isConversationsRead(), reply: serving([CLEO]) }]);

      expect(router.url).toBe('/messages');
      expect(main().getByRole('heading', { level: 1, name: 'Messages' })).toBeTruthy();
    });

    it('renvoie à la connexion avec Messages en retour quand on se déconnecte, sans laisser la liste à l’écran', async () => {
      const app = await openConversations(serving([CLEO]));

      await userEvent.click(app.view.getByRole('button', { name: 'Se déconnecter' }));
      await app.respond({ request: SIGN_OUT, reply: signedOut });

      expect(app.router.url).toBe('/connexion?returnUrl=%2Fmessages');
      expect(app.main().getByRole('heading', { level: 1, name: 'Connexion' })).toBeTruthy();
      expect(app.main().queryByRole('region', { name: 'Messages' })).toBeNull();
      expect(app.main().queryByText('Cléo Durand')).toBeNull();
    });

    it('a pour seul titre de niveau 1 Messages, dans une section nommée par lui', async () => {
      const { main, region, router } = await openConversations(serving([CLEO]));

      expect(router.url).toBe('/messages');
      expect(main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual(['Messages']);
      expect(within(region()).getByRole('heading', { level: 1, name: 'Messages' })).toBeTruthy();
    });

    it('n’ajoute aucune région main, banner ni contentinfo à celles du shell', async () => {
      const { view } = await openConversations(serving([CLEO]));

      expect([
        view.getAllByRole('main').length,
        view.getAllByRole('banner').length,
        view.getAllByRole('contentinfo').length,
      ]).toEqual([1, 1, 1]);
    });
  });

  describe('lecture', () => {
    it('demande la première page sans curseur, 20 conversations à la fois', async () => {
      const app = await startAccountApp('/messages', ANA_SESSION, [CLOCK]);

      const first = await app.pending(isConversationsRead());

      expect(conversationsReadOf(first.request)).toEqual({ cursor: null, limit: '20' });
      first.flush(aConversationListPage());
      await app.settle();
    });

    it('annonce le chargement dans une région de statut, sans liste, jusqu’à la réponse', async () => {
      const app = withConversations(await startAccountApp('/messages', ANA_SESSION, [CLOCK]));
      const first = await app.pending(isConversationsRead());
      TestBed.tick();

      const statusText = normalized(app.section().getByRole('status'));
      const listWhileLoading = app.section().queryByRole('list');
      first.flush(aConversationListPage([CLEO]));
      await app.settle();

      expect(statusText).toBe(LOADING);
      expect(listWhileLoading).toBeNull();
      expect(app.section().queryByText(LOADING)).toBeNull();
      expect(app.items()).toHaveLength(1);
    });

    it('n’a aucune violation axe pendant le chargement', async () => {
      const app = withConversations(await startAccountApp('/messages', ANA_SESSION, [CLOCK]));
      const first = await app.pending(isConversationsRead());
      TestBed.tick();

      const violations = await axeViolations(app.root);
      const statusText = normalized(app.section().getByRole('status'));
      first.flush(aConversationListPage());
      await app.settle();

      expect(statusText).toBe(LOADING);
      expect(violations).toEqual([]);
    });

    it('liste les conversations dans l’ordre servi, sans les retrier', async () => {
      const { items, rowsOf } = await openConversations(serving([EVE, CLEO, BOB]));

      expect(items()).toHaveLength(3);
      expect(rowsOf(['Ève Petit', 'Cléo Durand', 'Bob Martin'])).toEqual([0, 1, 2]);
    });

    it('mène chaque conversation à sa page, un seul lien par ligne', async () => {
      const { items } = await openConversations(serving([CLEO, BOB]));

      expect(
        items().map((item) =>
          within(item)
            .getAllByRole('link')
            .map((link) => link.getAttribute('href')),
        ),
      ).toEqual([[`/messages/${CLEO.id}`], [`/messages/${BOB.id}`]]);
    });

    it('montre pour un message reçu non lu le correspondant, l’extrait, la date relative et « Non lu »', async () => {
      const { items } = await openConversations(serving([CLEO]));
      const [row] = items();
      if (row === undefined) throw new Error('une ligne attendue');
      const inRow = within(row);
      const time = row.querySelector('time');

      expect(inRow.getByText('Cléo Durand')).toBeTruthy();
      expect(inRow.getByText('À demain pour la tarte !')).toBeTruthy();
      expect(inRow.getByText('Non lu')).toBeTruthy();
      expect([
        time?.getAttribute('datetime'),
        time?.getAttribute('title'),
        time === null ? null : normalized(time),
      ]).toEqual(['2026-11-17T08:55:30.000Z', '17 novembre 2026 à 09:55', 'il y a 5 minutes']);
    });

    it('préfixe « Vous : » son propre dernier message et ne marque pas « Non lu » une conversation lue', async () => {
      const { items } = await openConversations(serving([BOB]));
      const [row] = items();
      if (row === undefined) throw new Error('une ligne attendue');
      const time = row.querySelector('time');

      expect(within(row).getByText('Vous : Merci pour la recette')).toBeTruthy();
      expect(within(row).queryByText('Non lu')).toBeNull();
      expect([time?.getAttribute('datetime'), time === null ? null : normalized(time)]).toEqual([
        '2026-11-16T09:00:30.000Z',
        'hier',
      ]);
    });

    it('marque « Non lu » les seules conversations non lues', async () => {
      const { items } = await openConversations(serving([EVE, CLEO, BOB]));

      expect(items().map((item) => within(item).queryByText('Non lu') !== null)).toEqual([
        false,
        true,
        false,
      ]);
    });

    it('ouvre la conversation choisie depuis son lien', async () => {
      const app = await openConversations(serving([CLEO, BOB]));
      const navigate = vi.spyOn(app.router, 'navigateByUrl').mockResolvedValue(true);
      const [, bobRow] = app.items();
      if (bobRow === undefined) throw new Error('deux lignes attendues');

      await userEvent.click(within(bobRow).getByRole('link'));

      expect(navigate.mock.calls.map(([target]) => String(target))).toEqual([
        `/messages/${BOB.id}`,
      ]);
    });

    it('n’a aucune violation axe, liste affichée', async () => {
      const { root, items } = await openConversations(serving([CLEO, BOB, EVE], 'suite-1'));

      const violations = await axeViolations(root);

      expect(items()).toHaveLength(3);
      expect(violations).toEqual([]);
    });
  });

  describe('aucune conversation', () => {
    it('annonce l’état vide avec un lien vers Mes groupes, sans liste ni « Afficher plus »', async () => {
      const { section, more } = await openConversations(serving([]));

      expect(normalized(section().getByText(EMPTY))).toBe(EMPTY);
      expect(section().queryByRole('list')).toBeNull();
      expect(more()).toBeNull();
      expect(section().getByRole('link', { name: 'Mes groupes' }).getAttribute('href')).toBe(
        '/groupes',
      );
    });

    it('mène à Mes groupes depuis l’état vide', async () => {
      const app = await openConversations(serving([]));

      await userEvent.click(app.section().getByRole('link', { name: 'Mes groupes' }));
      await app.respond(groupsList([aGroupSummary()]));

      expect(app.router.url).toBe('/groupes');
      expect(app.main().getByRole('heading', { level: 1, name: 'Mes groupes' })).toBeTruthy();
    });

    it('n’a aucune violation axe dans l’état vide', async () => {
      const { root, section } = await openConversations(serving([]));

      const violations = await axeViolations(root);

      expect(normalized(section().getByText(EMPTY))).toBe(EMPTY);
      expect(violations).toEqual([]);
    });
  });

  describe('échec de lecture', () => {
    it.each([
      { label: 'une erreur serveur', reply: serverDown },
      { label: 'une panne réseau', reply: networkFailure },
    ])('annonce l’échec sur $label dans la page, sans notification', async ({ reply }) => {
      const app = await openConversations(reply);

      expect(normalized(app.section().getByRole('alert'))).toBe(READ_FAILED);
      expect(app.section().getByRole('button', { name: 'Réessayer' })).toBeTruthy();
      expect(app.section().queryByText(EMPTY)).toBeNull();
      expect(app.items()).toEqual([]);
      expect(app.toasts()).toEqual([]);
    });

    it('relit la première page par « Réessayer »', async () => {
      const app = await openConversations(serverDown);

      await userEvent.click(app.section().getByRole('button', { name: 'Réessayer' }));
      await app.respond({ request: isConversationsRead(), reply: serving([CLEO]) });

      expect(app.items()).toHaveLength(1);
      expect(within(app.items()[0] ?? document.body).getByText('Cléo Durand')).toBeTruthy();
      expect(app.section().queryByRole('alert')).toBeNull();
    });

    it('n’a aucune violation axe dans l’état d’échec', async () => {
      const app = await openConversations(serverDown);

      const violations = await axeViolations(app.root);

      expect(normalized(app.section().getByRole('alert'))).toBe(READ_FAILED);
      expect(violations).toEqual([]);
    });
  });

  describe('mention d’information', () => {
    const noticeIn = (region: HTMLElement): HTMLElement =>
      within(region).getByText(
        (_, element) =>
          element !== null &&
          normalized(element) === NOTICE &&
          Array.from(element.children).every((child) => normalized(child) !== NOTICE),
      );

    const placementOf = (region: HTMLElement) => {
      const notice = noticeIn(region);
      const title = within(region).getByRole('heading', { level: 1, name: 'Messages' });
      const status = within(region).getByRole('status');
      return {
        text: normalized(notice),
        afterTitle: title.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING,
        beforeContent: notice.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING,
      };
    };

    const underTitle = {
      text: NOTICE,
      afterTitle: Node.DOCUMENT_POSITION_FOLLOWING,
      beforeContent: Node.DOCUMENT_POSITION_FOLLOWING,
    };

    it.each([
      { état: 'liste affichée', reply: serving([CLEO]) },
      { état: 'aucune conversation', reply: serving([]) },
      { état: 'échec de lecture', reply: serverDown },
    ])(
      'affiche la mention au texte exact sous le titre, avant le contenu : $état',
      async ({ reply }) => {
        const { region } = await openConversations(reply);

        expect(placementOf(region())).toEqual(underTitle);
      },
    );

    it('affiche la mention sous le titre dès le chargement', async () => {
      const app = withConversations(await startAccountApp('/messages', ANA_SESSION, [CLOCK]));
      const first = await app.pending(isConversationsRead());
      TestBed.tick();

      const whileLoading = placementOf(app.region());
      const statusText = normalized(app.section().getByRole('status'));
      first.flush(aConversationListPage());
      await app.settle();

      expect(statusText).toBe(LOADING);
      expect(whileLoading).toEqual(underTitle);
    });

    it('ne porte ni lien ni bouton de fermeture, et ne se cache ni à l’écran ni aux lecteurs d’écran', async () => {
      const { region, section } = await openConversations(serving([CLEO]));

      const notice = noticeIn(region());

      expect(within(notice).queryAllByRole('link')).toEqual([]);
      expect(section().queryAllByRole('button')).toEqual([]);
      expect(notice.closest('[aria-hidden="true"], [hidden], .sr-only')).toBeNull();
    });

    it('n’a aucune violation axe avec la mention, liste affichée', async () => {
      const { root, region } = await openConversations(serving([CLEO]));

      const violations = await axeViolations(root);

      expect(normalized(noticeIn(region()))).toBe(NOTICE);
      expect(violations).toEqual([]);
    });
  });

  describe('« Afficher plus de conversations »', () => {
    it('ajoute la page suivante à la suite, puis retire le bouton en fin de liste', async () => {
      const app = await openConversations(serving(numbered(0, 20), 'suite-1'));
      const firstPage = app.rowsOf(namesOf(numbered(0, 20)));

      (await app.loadMore('suite-1')).flush(aConversationListPage(numbered(20, 20), 'suite-2'));
      await app.shown(40);
      const twoPages = app.rowsOf(namesOf(numbered(0, 40)));
      const moreAfterTwo = app.more();
      (await app.loadMore('suite-2')).flush(aConversationListPage(numbered(40, 2)));
      await app.shown(42);
      await app.settle();

      expect(firstPage).toEqual(ranks(20));
      expect(twoPages).toEqual(ranks(40));
      expect(moreAfterTwo).not.toBeNull();
      expect(app.rowsOf(namesOf(numbered(0, 42)))).toEqual(ranks(42));
      expect(app.more()).toBeNull();
    });

    it('demande la page suivante au curseur reçu, 20 conversations à la fois', async () => {
      const app = await openConversations(serving(numbered(0, 20), 'suite-1'));

      const next = await app.loadMore('suite-1');

      expect(conversationsReadOf(next.request)).toEqual({ cursor: 'suite-1', limit: '20' });
      next.flush(aConversationListPage());
      await app.settle();
    });

    it('ne montre qu’une fois une conversation remontée en tête pendant la pagination', async () => {
      const app = await openConversations(serving([CLEO, BOB], 'suite-1'));

      (await app.loadMore('suite-1')).flush(aConversationListPage([BOB, EVE]));
      await app.shown(3);
      await app.settle();

      expect(app.links().map((link) => link.getAttribute('href'))).toEqual([
        `/messages/${CLEO.id}`,
        `/messages/${BOB.id}`,
        `/messages/${EVE.id}`,
      ]);
    });

    it('porte le focus sur la première conversation ajoutée', async () => {
      const app = await openConversations(serving(numbered(0, 20), 'suite-1'));

      (await app.loadMore('suite-1')).flush(aConversationListPage(numbered(20, 3)));
      await app.shown(23);
      await app.settle();

      await vi.waitFor(() => {
        expect(document.activeElement).toBe(app.links()[20]);
      });
      expect(app.links()[20]?.getAttribute('href')).toBe(`/messages/${numbered(20, 1)[0]?.id}`);
    });

    it('ne charge qu’une page pour un double clic', async () => {
      const app = await openConversations(serving(numbered(0, 20), 'suite-1'));
      const button = app.more();
      if (button === null) throw new Error('bouton « Afficher plus de conversations » attendu');

      await userEvent.dblClick(button);
      const next = await app.nextRequest('suite-1');
      TestBed.tick();
      const concurrent = app.httpMock.match(isConversationsRead('suite-1'));
      next.flush(aConversationListPage(numbered(20, 2)));
      await app.shown(22);
      await app.settle();

      expect(concurrent).toEqual([]);
      expect(app.items()).toHaveLength(22);
      expect(app.rowsOf(namesOf(numbered(0, 22)))).toEqual(ranks(22));
    });

    it('notifie l’échec, garde la liste et permet de redemander la même page', async () => {
      const app = await openConversations(serving(numbered(0, 20), 'suite-1'));

      serverDown(await app.loadMore('suite-1'));
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([SERVICE_DOWN]);
      });
      await app.settle();
      const afterFailure = app.rowsOf(namesOf(numbered(0, 20)));
      const retry = await app.loadMore('suite-1');
      retry.flush(aConversationListPage(numbered(20, 1)));
      await app.shown(21);
      await app.settle();

      expect(afterFailure).toEqual(ranks(20));
      expect(app.items()).toHaveLength(21);
      expect(app.rowsOf(namesOf(numbered(0, 21)))).toEqual(ranks(21));
    });
  });
});
