import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { openedAsModal } from '../../../../testing/dialog-polyfill';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import { normalized } from '../../groups/testing/group-page.harness';
import {
  CONVERSATION_ID,
  SERVICE_DOWN,
  axeViolations,
  notFound,
  numbered,
  openConversation,
  serverDown,
} from '../testing/conversation-app.harness';
import {
  isMarkRead,
  isMessageRemoval,
  isThreadRead,
  markReadArrival,
  messageRemoved,
  threadArrival,
  threadPage,
} from '../testing/messages-http';

const CONFIRM_TITLE = 'Supprimer ce message ?';
const CONFIRM_MESSAGE = 'Il disparaîtra pour vous deux. Cette action est définitive.';
const REMOVED = 'Succès : Message supprimé.';
const GONE = 'Avertissement : Ce message n’existe plus.';
const EMPTY = 'Aucun message pour l’instant.';
const READ_ONLY =
  'Vous ne partagez plus de groupe avec Cléo Durand : vous pouvez relire cette conversation, mais plus y écrire.';

const ONE = numbered(1, { fromViewer: true });
const TWO = numbered(2, { fromViewer: false });
const THREE = numbered(3, { fromViewer: true });
const idOf = (n: number): string => numbered(n).id;

// Fil : n°1 (Vous), n°2 (Cléo), n°3 (Vous), servi du plus récent au plus ancien.
const openThread = (canWrite = true) =>
  openConversation([
    threadArrival(CONVERSATION_ID, { conversation: { canWrite }, items: [THREE, TWO, ONE] }),
    markReadArrival(CONVERSATION_ID, 0),
  ]);

type ThreadApp = Awaited<ReturnType<typeof openThread>>;

const problem = (status: number, title: string, extra: object = {}) => ({
  type: 'about:blank',
  title,
  status,
  ...extra,
});

const confirmRemoval = async (app: ThreadApp, body: string) => {
  const asked = await app.askToRemove(body);
  await userEvent.click(asked.inside.getByRole('button', { name: 'Supprimer' }));
  return asked;
};

const itemAt = (app: ThreadApp, index: number): HTMLElement => {
  const found = app.items()[index];
  if (found === undefined) throw new Error(`message n°${String(index + 1)} du fil attendu`);
  return found;
};

describe('ConversationPage — supprimer un de ses messages', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('bouton « Supprimer »', () => {
    it('le propose sur chacun de ses messages, décrit par leur texte, jamais sur ceux du correspondant', async () => {
      const app = await openThread();

      expect(app.removeButtonsPerItem()).toEqual([1, 0, 1]);
      const first = app.removeButton('Message n°1');
      const third = app.removeButton('Message n°3');
      expect(first !== null && itemAt(app, 0).contains(first)).toBe(true);
      expect(third !== null && itemAt(app, 2).contains(third)).toBe(true);
    });

    it('le propose aussi en lecture seule', async () => {
      const app = await openThread(false);

      expect(app.section().getByText(READ_ONLY)).toBeTruthy();
      expect(app.removeButtonsPerItem()).toEqual([1, 0, 1]);
    });
  });

  describe('confirmation', () => {
    it('demande confirmation dans une modale avant toute requête', async () => {
      const app = await openThread();

      const { dialog, inside } = await app.askToRemove('Message n°1');

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        app.view.getByRole('alertdialog', { name: CONFIRM_TITLE, description: CONFIRM_MESSAGE }),
      ).toBe(dialog);
      expect(inside.getAllByRole('button').map(normalized)).toEqual(['Annuler', 'Supprimer']);
      expect(app.removals()).toEqual([]);
    });

    it.each([
      [
        'Annuler',
        async (dialog: HTMLDialogElement) => {
          await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
        },
      ],
      [
        'Échap',
        async () => {
          await userEvent.keyboard('{Escape}');
        },
      ],
    ])('annuler par %s ne supprime rien et rend le focus au bouton', async (_way, dismiss) => {
      const app = await openThread();
      const { opener, dialog } = await app.askToRemove('Message n°3');

      await dismiss(dialog);
      await app.settle();

      expect(app.removals()).toEqual([]);
      expect(app.confirmations()).toEqual([]);
      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2', 'Message n°3']);
      expect(app.toasts()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    });

    it('n’a aucune violation axe, confirmation ouverte', async () => {
      const app = await openThread();

      await app.askToRemove('Message n°1');

      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('suppression confirmée', () => {
    it('supprime ce message de cette conversation, le retire du fil et l’annonce', async () => {
      const app = await openThread();

      await confirmRemoval(app, 'Message n°1');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(1)),
        reply: messageRemoved,
      });

      expect(app.confirmations()).toEqual([]);
      expect(app.bodies()).toEqual(['Message n°2', 'Message n°3']);
      expect(app.toasts()).toEqual([REMOVED]);
      app.httpMock.expectNone(isMarkRead(CONVERSATION_ID));
      app.httpMock.expectNone(isThreadRead(CONVERSATION_ID));
    });

    it('porte le focus sur le message qui suivait', async () => {
      const app = await openThread();

      await confirmRemoval(app, 'Message n°1');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(1)),
        reply: messageRemoved,
      });

      expect(app.bodies()[0]).toBe('Message n°2');
      expect(document.activeElement).toBe(itemAt(app, 0));
    });

    it('porte le focus sur le message précédent quand le plus récent est supprimé', async () => {
      const app = await openThread();

      await confirmRemoval(app, 'Message n°3');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(3)),
        reply: messageRemoved,
      });

      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2']);
      expect(document.activeElement).toBe(itemAt(app, 1));
    });

    it('annonce le fil vide et porte le focus sur le champ quand le seul message est supprimé', async () => {
      const app = await openConversation([threadArrival(CONVERSATION_ID, { items: [ONE] })]);

      await confirmRemoval(app, 'Message n°1');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(1)),
        reply: messageRemoved,
      });

      expect(app.thread()).toBeNull();
      expect(normalized(app.section().getByText(EMPTY))).toBe(EMPTY);
      expect(document.activeElement).toBe(app.field());
    });

    it('supprime aussi en lecture seule, l’explication restant affichée', async () => {
      const app = await openThread(false);

      await confirmRemoval(app, 'Message n°3');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(3)),
        reply: messageRemoved,
      });

      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2']);
      expect(app.toasts()).toEqual([REMOVED]);
      expect(app.section().getByText(READ_ONLY)).toBeTruthy();
      expect(document.activeElement).toBe(itemAt(app, 1));
    });

    it('n’envoie qu’une suppression quand on insiste pendant la requête', async () => {
      const app = await openThread();
      const { opener } = await confirmRemoval(app, 'Message n°1');
      const removal = await app.pending(isMessageRemoval(CONVERSATION_ID, idOf(1)));

      await userEvent.click(opener);
      TestBed.tick();

      expect(app.confirmations()).toEqual([]);
      expect(app.removals()).toEqual([]);
      messageRemoved(removal);
      await app.settle();
      expect(app.bodies()).toEqual(['Message n°2', 'Message n°3']);
    });

    it('n’a aucune violation axe après une suppression', async () => {
      const app = await openThread();

      await confirmRemoval(app, 'Message n°1');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(1)),
        reply: messageRemoved,
      });

      expect(app.toasts()).toEqual([REMOVED]);
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('refus et échecs', () => {
    it.each<{ label: string; reply: Reply; toast: string }>([
      {
        label: '403 réservé à l’auteur',
        reply: refuse(403, problem(403, 'Action réservée', { code: 'MESSAGE_AUTHOR_ONLY' })),
        toast: 'Erreur : Cette action ne vous est pas autorisée.',
      },
      {
        label: '429 trop de requêtes',
        reply: refuse(429, problem(429, 'Trop de requêtes')),
        toast: 'Avertissement : Trop de requêtes. Réessayez dans quelques instants.',
      },
      { label: '500', reply: serverDown, toast: SERVICE_DOWN },
      {
        label: 'réseau',
        reply: networkFailure,
        toast: 'Erreur : Connexion au serveur impossible. Vérifiez votre réseau.',
      },
    ])(
      '$label : notifie, garde le message et rend le focus au bouton',
      async ({ reply, toast }) => {
        const app = await openThread();
        const { opener } = await confirmRemoval(app, 'Message n°3');

        await app.respond({ request: isMessageRemoval(CONVERSATION_ID, idOf(3)), reply });

        expect(app.toasts()).toEqual([toast]);
        expect(app.bodies()).toEqual(['Message n°1', 'Message n°2', 'Message n°3']);
        expect(document.activeElement).toBe(opener);
        app.httpMock.expectNone(isThreadRead(CONVERSATION_ID));
      },
    );

    it('permet de redemander la suppression après un échec', async () => {
      const app = await openThread();
      await confirmRemoval(app, 'Message n°3');
      await app.respond({ request: isMessageRemoval(CONVERSATION_ID, idOf(3)), reply: serverDown });

      await confirmRemoval(app, 'Message n°3');
      await app.respond({
        request: isMessageRemoval(CONVERSATION_ID, idOf(3)),
        reply: messageRemoved,
      });

      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2']);
      expect(app.toasts()).toEqual([SERVICE_DOWN, REMOVED]);
    });

    it('404 : prévient que le message n’existe plus et relit le fil', async () => {
      const app = await openConversation([
        threadArrival(CONVERSATION_ID, { items: [numbered(4, { fromViewer: true }), THREE] }),
      ]);

      await confirmRemoval(app, 'Message n°3');
      await app.respond(
        { request: isMessageRemoval(CONVERSATION_ID, idOf(3)), reply: notFound },
        {
          request: isThreadRead(CONVERSATION_ID),
          reply: threadPage({ items: [numbered(4, { fromViewer: true })] }),
        },
      );

      expect(app.toasts()).toEqual([GONE]);
      expect(app.bodies()).toEqual(['Message n°4']);
    });

    it('404 sur une conversation disparue : la relecture mène à « Conversation introuvable »', async () => {
      const app = await openConversation([threadArrival(CONVERSATION_ID, { items: [THREE] })]);

      await confirmRemoval(app, 'Message n°3');
      await app.respond(
        { request: isMessageRemoval(CONVERSATION_ID, idOf(3)), reply: notFound },
        { request: isThreadRead(CONVERSATION_ID), reply: notFound },
      );

      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Conversation introuvable',
      ]);
      expect(app.toasts()).toEqual([GONE]);
    });
  });
});
