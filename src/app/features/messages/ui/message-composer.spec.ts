import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import { normalized } from '../../groups/testing/group-page.harness';
import {
  CONVERSATION_ID,
  NOW,
  axeViolations,
  describedTexts,
  notFound,
  numbered,
  openConversation,
  serverDown,
} from '../testing/conversation-app.harness';
import { aMessage, isMarkRead, messageSent, threadArrival } from '../testing/messages-http';

const EMPTY_BODY = 'Écrivez votre message.';
const TOO_LONG = 'Le message ne doit pas dépasser 1 000 caractères.';
const SENT = 'Message envoyé.';
const READ_ONLY =
  'Vous ne partagez plus de groupe avec Cléo Durand : vous pouvez relire cette conversation, mais plus y écrire.';

const problem = (status: number, title: string, extra: object = {}) => ({
  type: 'about:blank',
  title,
  status,
  ...extra,
});

// Fil de départ : deux messages de la personne connectée, aucun marquage lu à servir.
const openWriting = () =>
  openConversation([
    threadArrival(CONVERSATION_ID, {
      items: [numbered(2, { fromViewer: true }), numbered(1, { fromViewer: true })],
    }),
  ]);

const sentReply = (body: string) =>
  messageSent(
    aMessage({
      id: '9c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
      body,
      sentAt: new Date(NOW).toISOString(),
      fromViewer: true,
    }),
  );

const statusTexts = (app: Awaited<ReturnType<typeof openWriting>>): string[] =>
  app.section().queryAllByRole('status').map(normalized);

describe('MessageComposer — écrire dans une conversation', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('saisie', () => {
    it('propose un champ « Votre message » vide, compteur à zéro sur 1000, et « Envoyer »', async () => {
      const app = await openWriting();

      expect(app.field().value).toBe('');
      expect(describedTexts(app.field())).toEqual(['0/1000']);
      expect(app.sendButton().getAttribute('type')).toBe('submit');
    });

    it('compte les caractères saisis sur 1000', async () => {
      const app = await openWriting();

      await app.draft('Tu viens dimanche ?');

      expect(describedTexts(app.field())).toEqual(['19/1000']);
    });

    it('compte un émoji pour deux, comme le serveur', async () => {
      const app = await openWriting();

      await app.draft('😀😀😀');

      expect(describedTexts(app.field())).toEqual(['6/1000']);
    });
  });

  describe('validation', () => {
    it.each([
      { label: 'un texte vide', text: '', message: EMPTY_BODY, counter: '0/1000' },
      { label: 'un texte fait d’espaces', text: '   ', message: EMPTY_BODY, counter: '3/1000' },
      {
        label: 'un texte de 1001 caractères',
        text: 'a'.repeat(1001),
        message: TOO_LONG,
        counter: '1001/1000',
      },
      {
        label: '501 émojis (1002 unités)',
        text: '😀'.repeat(501),
        message: TOO_LONG,
        counter: '1002/1000',
      },
    ])(
      'refuse $label sans rien envoyer et le dit sous le champ',
      async ({ text, message, counter }) => {
        const app = await openWriting();
        if (text !== '') await app.draft(text);

        await userEvent.click(app.sendButton());
        await app.settle();

        expect(app.sends()).toEqual([]);
        expect(app.field().getAttribute('aria-invalid')).toBe('true');
        expect(describedTexts(app.field())).toEqual([counter, message].sort());
        expect(document.activeElement).toBe(app.field());
      },
    );

    it('accepte un texte de 1000 caractères exactement', async () => {
      const app = await openWriting();
      await app.draft('b'.repeat(1000));

      await userEvent.click(app.sendButton());
      const req = await app.nextSend();

      expect(req.request.body).toEqual({ body: 'b'.repeat(1000), recipeId: null });
    });

    it('n’a aucune violation axe avec une erreur affichée', async () => {
      const app = await openWriting();

      await userEvent.click(app.sendButton());
      await app.settle();

      expect(describedTexts(app.field())).toEqual(['0/1000', EMPTY_BODY].sort());
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('envoi', () => {
    it('envoie le texte à cette conversation, sans recette citée', async () => {
      const app = await openWriting();
      await app.draft('Tu viens dimanche ?');

      await userEvent.click(app.sendButton());
      const req = await app.nextSend();

      expect(req.request.body).toEqual({ body: 'Tu viens dimanche ?', recipeId: null });
      sentReply('Tu viens dimanche ?')(req);
      await app.settle();
    });

    it('ajoute le message envoyé à la fin du fil, signé « Vous », vide le champ, le focalise et l’annonce', async () => {
      const app = await openWriting();
      await app.draft('Tu viens dimanche ?');

      await userEvent.click(app.sendButton());
      sentReply('Tu viens dimanche ?')(await app.nextSend());
      await app.shown(3);
      await app.settle();

      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2', 'Tu viens dimanche ?']);
      const last = app.items()[2];
      if (last === undefined) throw new Error('trois messages attendus');
      expect(within(last).getByText('Vous')).toBeTruthy();
      expect(app.field().value).toBe('');
      expect(app.field().getAttribute('aria-invalid')).not.toBe('true');
      expect(describedTexts(app.field())).toEqual(['0/1000']);
      expect(document.activeElement).toBe(app.field());
      expect(statusTexts(app)).toEqual([SENT]);
      expect(app.toasts()).toEqual([]);
    });

    it('prépare la région de statut avant l’envoi, vide', async () => {
      const app = await openWriting();

      expect(statusTexts(app)).toEqual(['']);
    });

    it('ajoute le premier message d’une conversation vide et retire l’annonce du fil vide', async () => {
      const app = await openConversation([threadArrival(CONVERSATION_ID)]);
      await app.draft('Bonjour Cléo');

      await userEvent.click(app.sendButton());
      sentReply('Bonjour Cléo')(await app.nextSend());
      await app.shown(1);
      await app.settle();

      expect(app.section().queryByText('Aucun message pour l’instant.')).toBeNull();
      expect(app.bodies()).toEqual(['Bonjour Cléo']);
    });

    it('ne marque rien comme lu après un envoi', async () => {
      const app = await openWriting();
      await app.draft('Salut');

      await userEvent.click(app.sendButton());
      sentReply('Salut')(await app.nextSend());
      await app.shown(3);
      await app.settle();

      expect(app.httpMock.match(isMarkRead(CONVERSATION_ID))).toEqual([]);
    });

    it('signale l’envoi en cours sur le bouton', async () => {
      const app = await openWriting();
      await app.draft('Salut');

      await userEvent.click(app.sendButton());
      const req = await app.nextSend();
      TestBed.tick();
      const busy = app.sendButton().getAttribute('aria-busy');
      sentReply('Salut')(req);
      await app.shown(3);
      await app.settle();

      expect(busy).toBe('true');
      expect(app.sendButton().getAttribute('aria-busy')).not.toBe('true');
    });

    it('n’envoie qu’un message pour un double clic sur « Envoyer »', async () => {
      const app = await openWriting();
      await app.draft('Salut');

      await userEvent.dblClick(app.sendButton());
      const req = await app.nextSend();
      const concurrent = app.sends();
      sentReply('Salut')(req);
      await app.shown(3);
      await app.settle();

      expect(concurrent).toEqual([]);
      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2', 'Salut']);
    });

    it('n’a aucune violation axe après un envoi', async () => {
      const app = await openWriting();
      await app.draft('Salut');

      await userEvent.click(app.sendButton());
      sentReply('Salut')(await app.nextSend());
      await app.shown(3);
      await app.settle();

      expect(statusTexts(app)).toEqual([SENT]);
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('refus et échecs', () => {
    it('passe en lecture seule, prévient et porte le focus sur l’explication quand plus aucun groupe n’est partagé (409)', async () => {
      const app = await openWriting();
      await app.draft('Tu es toujours là ?');

      await userEvent.click(app.sendButton());
      refuse(
        409,
        problem(409, 'Conversation en lecture seule', { code: 'CONVERSATION_READ_ONLY' }),
      )(await app.nextSend());
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([
          'Avertissement : Vous ne partagez plus de groupe avec cette personne : la conversation est en lecture seule.',
        ]);
      });
      await app.settle();

      expect(app.queryField()).toBeNull();
      expect(document.activeElement).toBe(app.section().getByText(READ_ONLY));
      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2']);
    });

    it.each<{ label: string; reply: Reply; toast: string }>([
      {
        label: '400 requête refusée',
        reply: refuse(
          400,
          problem(400, 'Requête invalide', {
            errors: [{ path: 'body', message: 'Écrivez votre message.' }],
          }),
        ),
        toast: 'Erreur : La demande a été refusée par le serveur.',
      },
      {
        label: '429 avec Retry-After',
        reply: refuse(429, problem(429, 'Trop de requêtes'), { 'Retry-After': '30' }),
        toast: 'Avertissement : Trop de requêtes. Réessayez dans 30 secondes.',
      },
      {
        label: '429 sans Retry-After',
        reply: refuse(429, problem(429, 'Trop de requêtes')),
        toast: 'Avertissement : Trop de requêtes. Réessayez dans quelques instants.',
      },
      {
        label: '500 serveur',
        reply: serverDown,
        toast: 'Erreur : Le service est indisponible. Réessayez plus tard.',
      },
      {
        label: 'panne réseau',
        reply: networkFailure,
        toast: 'Erreur : Connexion au serveur impossible. Vérifiez votre réseau.',
      },
    ])('notifie l’échec sur $label, garde la saisie et le fil', async ({ reply, toast }) => {
      const app = await openWriting();
      await app.draft('Tu viens dimanche ?');

      await userEvent.click(app.sendButton());
      reply(await app.nextSend());
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([toast]);
      });
      await app.settle();

      expect(app.field().value).toBe('Tu viens dimanche ?');
      expect(describedTexts(app.field())).toEqual(['19/1000']);
      expect(app.bodies()).toEqual(['Message n°1', 'Message n°2']);
      expect(statusTexts(app)).toEqual(['']);
    });

    it('renvoie le brouillon conservé après un échec', async () => {
      const app = await openWriting();
      await app.draft('Tu viens dimanche ?');
      await userEvent.click(app.sendButton());
      serverDown(await app.nextSend());
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toHaveLength(1);
      });
      await app.settle();

      await userEvent.click(app.sendButton());
      const retry = await app.nextSend();
      sentReply('Tu viens dimanche ?')(retry);
      await app.shown(3);
      await app.settle();

      expect(retry.request.body).toEqual({ body: 'Tu viens dimanche ?', recipeId: null });
      expect(app.field().value).toBe('');
    });

    it('affiche « Conversation introuvable » quand la conversation a disparu (404)', async () => {
      const app = await openWriting();
      await app.draft('Allô ?');

      await userEvent.click(app.sendButton());
      notFound(await app.nextSend());
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
          'Conversation introuvable',
        ]);
      });
      await app.settle();

      expect(app.queryField()).toBeNull();
      expect(app.thread()).toBeNull();
    });
  });
});
