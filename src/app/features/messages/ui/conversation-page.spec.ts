import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { openAccountApp } from '../../account/testing/account-app.harness';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import { normalized } from '../../groups/testing/group-page.harness';
import {
  CONVERSATION_ID,
  CONVERSATION_URL,
  SERVICE_DOWN,
  axeViolations,
  bodiesFrom,
  newestFirst,
  notFound,
  numbered,
  openConversation,
  serverDown,
  startConversation,
} from '../testing/conversation-app.harness';
import {
  aMessage,
  aThreadPage,
  conversationsArrival,
  isMarkRead,
  isThreadRead,
  markReadArrival,
  threadArrival,
  threadPage,
  threadReadOf,
  unreadCount,
} from '../testing/messages-http';
import { PRIVACY_NOTICE, privacyNoticeIn, queryPrivacyNoticeIn } from '../testing/privacy-notice';

const LOADING = 'Chargement de la conversation…';
const READ_FAILED = 'Cette conversation n’a pas pu être chargée.';
const EMPTY = 'Aucun message pour l’instant.';
const READ_ONLY =
  'Vous ne partagez plus de groupe avec Cléo Durand : vous pouvez relire cette conversation, mais plus y écrire.';
const OLDER = 'Afficher les messages précédents';

const RECEIVED = aMessage({
  id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
  body: 'À demain pour la tarte !',
  sentAt: '2026-11-17T08:55:30.000Z',
  fromViewer: false,
});
const MINE = aMessage({
  id: '8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
  body: 'Je viens avec le dessert.',
  sentAt: '2026-11-16T09:00:30.000Z',
  fromViewer: true,
});

const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const signedOut: Reply = (req) => {
  req.flush({ success: true });
};

const conversation = (items = [RECEIVED, MINE], nextCursor: string | null = null) =>
  threadArrival(CONVERSATION_ID, { items, nextCursor });

describe('ConversationPage — /messages/:id', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('accès', () => {
    it('envoie un visiteur se connecter avec la conversation en retour', async () => {
      const { router } = await openAccountApp(CONVERSATION_URL, null);

      expect(router.url).toBe(`/connexion?returnUrl=%2Fmessages%2F${CONVERSATION_ID}`);
    });

    it('renvoie à la connexion avec Messages en retour quand on se déconnecte, sans laisser le fil à l’écran', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);

      await userEvent.click(app.view.getByRole('button', { name: 'Se déconnecter' }));
      await app.respond({ request: SIGN_OUT, reply: signedOut });

      expect(app.router.url).toBe('/connexion?returnUrl=%2Fmessages');
      expect(app.main().getByRole('heading', { level: 1, name: 'Connexion' })).toBeTruthy();
      expect(app.main().queryByRole('list', { name: 'Messages' })).toBeNull();
      expect(app.main().queryByText('À demain pour la tarte !')).toBeNull();
    });

    it('a pour seul titre de niveau 1 le nom du correspondant, focalisé, dans une section nommée par lui', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);

      expect(app.router.url).toBe(CONVERSATION_URL);
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Conversation avec Cléo Durand',
      ]);
      const title = app.section().getByRole('heading', {
        level: 1,
        name: 'Conversation avec Cléo Durand',
      });
      expect(app.main().getByRole('region', { name: 'Conversation avec Cléo Durand' })).toBe(
        app.region(),
      );
      expect(document.activeElement).toBe(title);
    });

    it('n’ajoute aucune région main, banner ni contentinfo à celles du shell', async () => {
      const { view } = await openConversation([
        conversation(),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      expect([
        view.getAllByRole('main').length,
        view.getAllByRole('banner').length,
        view.getAllByRole('contentinfo').length,
      ]).toEqual([1, 1, 1]);
    });
  });

  describe('lecture du fil', () => {
    it('demande la première page de cette conversation sans curseur, 30 messages à la fois', async () => {
      const app = await startConversation();

      const first = await app.pending(isThreadRead(CONVERSATION_ID));

      expect(threadReadOf(first.request)).toEqual({
        id: CONVERSATION_ID,
        cursor: null,
        limit: '30',
      });
      first.flush(aThreadPage());
      await app.settle();
    });

    it('annonce le chargement dans une région de statut, sans fil, jusqu’à la réponse', async () => {
      const app = await startConversation();
      const first = await app.pending(isThreadRead(CONVERSATION_ID));
      TestBed.tick();

      const statusText = normalized(app.section().getByRole('status'));
      const threadWhileLoading = app.thread();
      first.flush(aThreadPage({ items: [MINE] }));
      await app.settle();

      expect(statusText).toBe(LOADING);
      expect(threadWhileLoading).toBeNull();
      expect(app.section().queryByText(LOADING)).toBeNull();
      expect(app.items()).toHaveLength(1);
    });

    it('n’a aucune violation axe pendant le chargement', async () => {
      const app = await startConversation();
      const first = await app.pending(isThreadRead(CONVERSATION_ID));
      TestBed.tick();

      const violations = await axeViolations(app.root);
      const statusText = normalized(app.section().getByRole('status'));
      first.flush(aThreadPage());
      await app.settle();

      expect(statusText).toBe(LOADING);
      expect(violations).toEqual([]);
    });

    it('affiche les messages du plus ancien au plus récent dans une liste nommée Messages', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(1, 3) }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      expect(app.thread()?.tagName).toBe('OL');
      expect(app.bodies()).toEqual(bodiesFrom(1, 3));
    });

    it('signe chaque message de son auteur, « Vous » pour les siens, et le date', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);
      const [mine, received] = app.items();
      if (mine === undefined || received === undefined) throw new Error('deux messages attendus');
      const timeOf = (item: HTMLElement) => {
        const time = item.querySelector('time');
        return [
          time?.getAttribute('datetime'),
          time?.getAttribute('title'),
          time === null ? null : normalized(time),
        ];
      };

      expect(within(mine).getByText('Vous')).toBeTruthy();
      expect(within(mine).getByText('Je viens avec le dessert.')).toBeTruthy();
      expect(timeOf(mine)).toEqual([
        '2026-11-16T09:00:30.000Z',
        '16 novembre 2026 à 10:00',
        'hier',
      ]);
      expect(within(received).getByText('Cléo Durand')).toBeTruthy();
      expect(within(received).getByText('À demain pour la tarte !')).toBeTruthy();
      expect(timeOf(received)).toEqual([
        '2026-11-17T08:55:30.000Z',
        '17 novembre 2026 à 09:55',
        'il y a 5 minutes',
      ]);
    });

    it('affiche le HTML d’un message comme du texte, sans l’interpréter', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, {
          items: [aMessage({ body: '<b>gras</b><img src=x onerror=alert(1)>', fromViewer: true })],
        }),
      ]);
      const [only] = app.items();
      if (only === undefined) throw new Error('un message attendu');

      expect(within(only).getByText('<b>gras</b><img src=x onerror=alert(1)>')).toBeTruthy();
      expect(only.querySelector('b, img')).toBeNull();
    });

    it('annonce une conversation encore vide, sans liste, en gardant le champ d’envoi', async () => {
      const app = await openConversation([threadArrival(CONVERSATION_ID)]);

      expect(normalized(app.section().getByText(EMPTY))).toBe(EMPTY);
      expect(app.thread()).toBeNull();
      expect(app.olderButton()).toBeNull();
      expect(app.field()).toBeTruthy();
    });

    it('n’a aucune violation axe, fil affiché', async () => {
      const app = await openConversation([
        conversation([RECEIVED, MINE], 'suite-1'),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      const violations = await axeViolations(app.root);

      expect(app.items()).toHaveLength(2);
      expect(violations).toEqual([]);
    });

    it('n’a aucune violation axe, conversation vide', async () => {
      const app = await openConversation([threadArrival(CONVERSATION_ID)]);

      const violations = await axeViolations(app.root);

      expect(normalized(app.section().getByText(EMPTY))).toBe(EMPTY);
      expect(violations).toEqual([]);
    });
  });

  describe('« Afficher les messages précédents »', () => {
    it('n’est pas proposé quand la conversation tient sur une page', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);

      expect(app.olderButton()).toBeNull();
    });

    it('ajoute les messages plus anciens au-dessus, puis retire le bouton au début de la conversation', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(61, 30), nextCursor: 'suite-1' }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);
      const firstPage = app.bodies();

      (await app.loadOlder('suite-1')).flush(
        aThreadPage({ items: newestFirst(31, 30), nextCursor: 'suite-2' }),
      );
      await app.shown(60);
      const twoPages = app.bodies();
      const olderAfterTwo = app.olderButton();
      (await app.loadOlder('suite-2')).flush(aThreadPage({ items: newestFirst(29, 2) }));
      await app.shown(62);
      await app.settle();

      expect(firstPage).toEqual(bodiesFrom(61, 30));
      expect(twoPages).toEqual(bodiesFrom(31, 60));
      expect(olderAfterTwo).not.toBeNull();
      expect(app.bodies()).toEqual(bodiesFrom(29, 62));
      expect(app.olderButton()).toBeNull();
    });

    it('demande la page précédente au curseur reçu, 30 messages à la fois', async () => {
      const app = await openConversation([
        conversation([RECEIVED], 'suite-1'),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      const older = await app.loadOlder('suite-1');

      expect(threadReadOf(older.request)).toEqual({
        id: CONVERSATION_ID,
        cursor: 'suite-1',
        limit: '30',
      });
      older.flush(aThreadPage());
      await app.settle();
    });

    it('porte le focus sur le premier message ajouté', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(11, 2), nextCursor: 'suite-1' }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      (await app.loadOlder('suite-1')).flush(aThreadPage({ items: newestFirst(8, 3) }));
      await app.shown(5);
      await app.settle();

      await vi.waitFor(() => {
        expect(app.items()[0]?.contains(document.activeElement)).toBe(true);
      });
      expect(app.bodies()[0]).toBe('Message n°8');
    });

    it('ne charge qu’une page pour un double clic', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(11, 2), nextCursor: 'suite-1' }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);
      const button = app.olderButton();
      if (button === null) throw new Error(`bouton « ${OLDER} » attendu`);

      await userEvent.dblClick(button);
      const older = await app.pending(isThreadRead(CONVERSATION_ID, 'suite-1'));
      TestBed.tick();
      const concurrent = app.httpMock.match(isThreadRead(CONVERSATION_ID, 'suite-1'));
      older.flush(aThreadPage({ items: newestFirst(9, 2) }));
      await app.shown(4);
      await app.settle();

      expect(concurrent).toEqual([]);
      expect(app.bodies()).toEqual(bodiesFrom(9, 4));
    });

    it('notifie l’échec, garde le fil et permet de redemander la même page', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(11, 2), nextCursor: 'suite-1' }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      serverDown(await app.loadOlder('suite-1'));
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([SERVICE_DOWN]);
      });
      await app.settle();
      const afterFailure = app.bodies();
      (await app.loadOlder('suite-1')).flush(aThreadPage({ items: newestFirst(10, 1) }));
      await app.shown(3);
      await app.settle();

      expect(afterFailure).toEqual(bodiesFrom(11, 2));
      expect(app.bodies()).toEqual(bodiesFrom(10, 3));
    });
  });

  describe('conversation introuvable', () => {
    it('affiche « Conversation introuvable » sur 404, sans rien de la conversation, avec un lien vers Mes messages', async () => {
      const app = await openConversation([
        { request: isThreadRead(CONVERSATION_ID), reply: notFound },
      ]);

      const title = app.main().getByRole('heading', { level: 1 });
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Conversation introuvable',
      ]);
      expect(document.activeElement).toBe(title);
      expect(normalized(app.region())).toBe('Conversation introuvable Mes messages');
      expect(app.queryField()).toBeNull();
      expect(app.toasts()).toEqual([]);
      expect(app.httpMock.match(isMarkRead(CONVERSATION_ID))).toEqual([]);
    });

    it('mène à Mes messages depuis l’état introuvable', async () => {
      const app = await openConversation([
        { request: isThreadRead(CONVERSATION_ID), reply: notFound },
      ]);

      await userEvent.click(app.section().getByRole('link', { name: 'Mes messages' }));
      await app.respond(conversationsArrival([]));

      expect(app.router.url).toBe('/messages');
      expect(app.main().getByRole('heading', { level: 1, name: 'Messages' })).toBeTruthy();
    });

    it('n’a aucune violation axe dans l’état introuvable', async () => {
      const app = await openConversation([
        { request: isThreadRead(CONVERSATION_ID), reply: notFound },
      ]);

      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('échec de lecture', () => {
    it.each([
      { label: 'une erreur serveur', reply: serverDown },
      { label: 'une panne réseau', reply: networkFailure },
    ])('annonce l’échec sur $label dans la page, sans notification', async ({ reply }) => {
      const app = await openConversation([{ request: isThreadRead(CONVERSATION_ID), reply }]);

      expect(normalized(app.section().getByRole('alert'))).toBe(READ_FAILED);
      expect(app.section().getByRole('button', { name: 'Réessayer' })).toBeTruthy();
      expect(app.thread()).toBeNull();
      expect(app.queryField()).toBeNull();
      expect(app.toasts()).toEqual([]);
    });

    it('relit la conversation par « Réessayer »', async () => {
      const app = await openConversation([
        { request: isThreadRead(CONVERSATION_ID), reply: serverDown },
      ]);

      await userEvent.click(app.section().getByRole('button', { name: 'Réessayer' }));
      await app.respond(conversation(), markReadArrival(CONVERSATION_ID, 0));

      expect(app.section().queryByRole('alert')).toBeNull();
      expect(app.items()).toHaveLength(2);
      expect(
        app.section().getByRole('heading', { level: 1, name: 'Conversation avec Cléo Durand' }),
      ).toBeTruthy();
    });

    it('n’a aucune violation axe dans l’état d’échec', async () => {
      const app = await openConversation([
        { request: isThreadRead(CONVERSATION_ID), reply: serverDown },
      ]);

      expect(normalized(app.section().getByRole('alert'))).toBe(READ_FAILED);
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('lecture seule', () => {
    it('remplace le champ d’envoi par l’explication, les messages restant lisibles', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, {
          conversation: { canWrite: false },
          items: [RECEIVED, MINE],
        }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      expect(app.section().getByText(READ_ONLY)).toBeTruthy();
      expect(app.queryField()).toBeNull();
      expect(app.section().queryByRole('button', { name: 'Envoyer' })).toBeNull();
      expect(app.items()).toHaveLength(2);
    });

    it('n’a aucune violation axe en lecture seule', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { conversation: { canWrite: false }, items: [MINE] }),
      ]);

      expect(app.section().getByText(READ_ONLY)).toBeTruthy();
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('mention d’information', () => {
    const readOnlyArrival = threadArrival(CONVERSATION_ID, {
      conversation: { canWrite: false },
      items: [MINE],
    });

    // Premier élément après la mention, hors de ses descendants : il doit contenir le formulaire.
    const nextAfter = (notice: HTMLElement, region: HTMLElement) => {
      const elements = Array.from(region.querySelectorAll('*'));
      return elements
        .slice(elements.indexOf(notice) + 1)
        .find((element) => !notice.contains(element));
    };

    it.each([
      { état: 'fil affiché', items: [RECEIVED, MINE] },
      { état: 'conversation vide', items: [] },
    ])('affiche le texte exact juste au-dessus du formulaire : $état', async ({ items }) => {
      const app = await openConversation([
        conversation(items),
        ...(items.length === 0 ? [] : [markReadArrival(CONVERSATION_ID, 0)]),
      ]);

      const notice = privacyNoticeIn(app.region());
      const form = app.field().closest('form');

      expect(normalized(notice)).toBe(PRIVACY_NOTICE);
      expect(form).not.toBeNull();
      expect(nextAfter(notice, app.region())?.contains(form)).toBe(true);
    });

    it('place la mention après le fil', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);

      const notice = privacyNoticeIn(app.region());
      const thread = app.section().getByRole('list', { name: 'Messages' });

      expect(thread.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });

    it('ne porte aucun lien, ne s’accompagne d’aucun bouton de fermeture et reste exposée à tous', async () => {
      const app = await openConversation([
        conversation([RECEIVED]),
        markReadArrival(CONVERSATION_ID, 0),
      ]);
      const buttons = app.section().getAllByRole('button').map(normalized);
      expect(buttons).toEqual(['Citer une recette', 'Envoyer']);

      const notice = privacyNoticeIn(app.region());

      expect(within(notice).queryAllByRole('link')).toEqual([]);
      expect(notice.closest('[aria-hidden="true"], [hidden], .sr-only')).toBeNull();
    });

    it('n’a aucune violation axe avec la mention', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);

      const violations = await axeViolations(app.root);

      expect(normalized(privacyNoticeIn(app.region()))).toBe(PRIVACY_NOTICE);
      expect(violations).toEqual([]);
    });

    it('n’apparaît qu’une fois le formulaire affiché, après le chargement', async () => {
      const app = await startConversation();
      const first = await app.pending(isThreadRead(CONVERSATION_ID));
      TestBed.tick();
      const whileLoading = queryPrivacyNoticeIn(app.region());

      first.flush(aThreadPage({ items: [MINE] }));
      await app.settle();

      expect(whileLoading).toBeNull();
      expect(normalized(privacyNoticeIn(app.region()))).toBe(PRIVACY_NOTICE);
    });

    it('n’apparaît qu’une fois le formulaire rendu par « Réessayer » après un échec', async () => {
      const app = await openConversation([
        { request: isThreadRead(CONVERSATION_ID), reply: serverDown },
      ]);
      const whileFailed = queryPrivacyNoticeIn(app.region());

      await userEvent.click(app.section().getByRole('button', { name: 'Réessayer' }));
      await app.respond(conversation(), markReadArrival(CONVERSATION_ID, 0));

      expect(whileFailed).toBeNull();
      expect(normalized(privacyNoticeIn(app.region()))).toBe(PRIVACY_NOTICE);
    });

    it('disparaît avec le formulaire quand l’envoi révèle la lecture seule (409)', async () => {
      const app = await openConversation([conversation([MINE])]);
      const whileWriting = normalized(privacyNoticeIn(app.region()));
      await app.draft('Tu es toujours là ?');

      await userEvent.click(app.sendButton());
      refuse(409, {
        type: 'about:blank',
        title: 'Conversation en lecture seule',
        status: 409,
        code: 'CONVERSATION_READ_ONLY',
      })(await app.nextSend());
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.queryField()).toBeNull();
      });
      await app.settle();

      expect(whileWriting).toBe(PRIVACY_NOTICE);
      expect(queryPrivacyNoticeIn(app.region())).toBeNull();
    });

    it.each([
      { état: 'une conversation ouverte en lecture seule', arrival: readOnlyArrival },
      {
        état: 'une conversation introuvable',
        arrival: { request: isThreadRead(CONVERSATION_ID), reply: notFound },
      },
    ])('est absente sur $état, faute de formulaire', async ({ arrival }) => {
      const app = await openConversation([arrival]);

      expect(app.queryField()).toBeNull();
      expect(queryPrivacyNoticeIn(app.region())).toBeNull();
    });
  });

  describe('marquage lu', () => {
    it('marque lus les messages reçus jusqu’au plus récent d’entre eux et met la pastille à jour', async () => {
      const latestReceived = numbered(5, { fromViewer: false });
      const bodies: unknown[] = [];
      const app = await openConversation(
        [
          threadArrival(CONVERSATION_ID, {
            items: [numbered(6, { fromViewer: true }), latestReceived, numbered(4)],
          }),
          {
            request: isMarkRead(CONVERSATION_ID),
            reply: (req) => {
              bodies.push(req.request.body);
              unreadCount(1)(req);
            },
          },
        ],
        3,
      );

      expect(bodies).toEqual([{ through: latestReceived.sentAt }]);
      expect(app.messagesLink('Messages, 1 message non lu')).not.toBeNull();
    });

    it('retire la pastille quand plus aucun message n’est à lire', async () => {
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)], 2);

      expect(app.messagesLink('Messages')).not.toBeNull();
    });

    it.each([
      { label: 'ne contient que ses propres messages', items: [MINE] },
      { label: 'est vide', items: [] },
    ])('ne marque rien quand la conversation $label', async ({ items }) => {
      const app = await openConversation([threadArrival(CONVERSATION_ID, { items })], 2);

      expect(app.httpMock.match(isMarkRead(CONVERSATION_ID))).toEqual([]);
      expect(app.messagesLink('Messages, 2 messages non lus')).not.toBeNull();
    });

    it('garde la pastille sans rien notifier quand le marquage échoue', async () => {
      const app = await openConversation(
        [conversation(), { request: isMarkRead(CONVERSATION_ID), reply: serverDown }],
        3,
      );

      expect(app.messagesLink('Messages, 3 messages non lus')).not.toBeNull();
      expect(app.toasts()).toEqual([]);
    });

    it('ne marque qu’à l’ouverture, pas en chargeant les messages précédents', async () => {
      const app = await openConversation([
        conversation([RECEIVED], 'suite-1'),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      (await app.loadOlder('suite-1')).flush(aThreadPage({ items: [numbered(1)] }));
      await app.shown(2);
      await app.settle();

      expect(app.httpMock.match(isMarkRead(CONVERSATION_ID))).toEqual([]);
    });

    it('ne marque rien pour une conversation introuvable', async () => {
      const app = await openConversation(
        [{ request: isThreadRead(CONVERSATION_ID), reply: notFound }],
        2,
      );

      expect(app.httpMock.match(isMarkRead(CONVERSATION_ID))).toEqual([]);
      expect(app.messagesLink('Messages, 2 messages non lus')).not.toBeNull();
    });
  });

  describe('arrivée en bas du fil', () => {
    type Scroll = Readonly<{ target: Element; behavior: string | undefined }>;

    const spyScrolls = () => {
      const spy = vi.spyOn(Element.prototype, 'scrollIntoView');
      return (app: { thread: () => HTMLElement | null }): Scroll[] =>
        spy.mock.calls.flatMap(([options], i) => {
          const target = spy.mock.contexts[i];
          const list = app.thread();
          if (!(target instanceof Element) || !list?.contains(target)) return [];
          return [{ target, behavior: typeof options === 'object' ? options.behavior : undefined }];
        });
    };

    it('amène le dernier message à l’écran à l’ouverture, sans animation', async () => {
      const scrolls = spyScrolls();

      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(1, 3) }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);

      const last = app.items().at(-1);
      const [only, ...others] = scrolls(app);
      expect(others).toEqual([]);
      expect(last?.contains(only?.target ?? null)).toBe(true);
      expect(only?.behavior ?? 'auto').not.toBe('smooth');
    });

    it('ne ramène pas en bas en chargeant les messages précédents', async () => {
      const scrolls = spyScrolls();
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: newestFirst(11, 2), nextCursor: 'suite-1' }),
        markReadArrival(CONVERSATION_ID, 0),
      ]);
      const atOpening = scrolls(app).length;

      (await app.loadOlder('suite-1')).flush(aThreadPage({ items: newestFirst(8, 3) }));
      await app.shown(5);
      await app.settle();

      expect([atOpening, scrolls(app).length]).toEqual([1, 1]);
    });
  });

  describe('changement de conversation', () => {
    it('relit le fil de la conversation ouverte depuis une autre conversation', async () => {
      const otherId = '2e3d4c5b-6f7a-4b8c-9d0e-1f2a3b4c5d6e';
      const app = await openConversation([conversation(), markReadArrival(CONVERSATION_ID, 0)]);

      await app.router.navigateByUrl(`/messages/${otherId}`);
      await app.respond({
        request: isThreadRead(otherId),
        reply: threadPage({
          conversation: { id: otherId, correspondentName: 'Bob Martin' },
          items: [aMessage({ body: 'Salut Ana', fromViewer: true })],
        }),
      });

      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Conversation avec Bob Martin',
      ]);
      expect(app.items().map((item) => within(item).queryByText('Salut Ana') !== null)).toEqual([
        true,
      ]);
    });
  });
});
