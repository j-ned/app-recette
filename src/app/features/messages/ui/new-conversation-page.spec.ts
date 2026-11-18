import { PlatformNavigation } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import userEvent from '@testing-library/user-event';
import { openAccountApp } from '../../account/testing/account-app.harness';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import {
  ANA,
  CLEO,
  GROUP_ID,
  GROUP_URL,
  familleSeenBy,
  normalized,
} from '../../groups/testing/group-page.harness';
import {
  aGroupSummary,
  groupsList,
  isGroupRead,
  serveJson,
} from '../../groups/testing/groups-http';
import {
  CONVERSATION_ID,
  CONVERSATION_URL,
  axeViolations,
  openConversationAt,
  serverDown,
  startConversation,
} from '../testing/conversation-app.harness';
import {
  conversationOpened,
  isConversationOpen,
  isThreadRead,
  threadArrival,
} from '../testing/messages-http';

const WRITE_URL = '/messages/ecrire/user-cleo';
const TITLE = 'Écrire un message';
const OPENING = 'Ouverture de la conversation…';
const UNAVAILABLE =
  'Vous ne pouvez pas écrire à cette personne : vous ne partagez aucun groupe avec elle.';
const OPEN_FAILED = 'La conversation n’a pas pu être ouverte.';

const recipientUnavailable = refuse(422, {
  type: 'about:blank',
  title: 'Destinataire indisponible',
  status: 422,
  code: 'RECIPIENT_UNAVAILABLE',
});

// Sous TestBed, le routeur écrit dans la navigation de plate-forme simulée, jamais dans window.history.
const visitedPaths = (): string[] =>
  TestBed.inject(PlatformNavigation)
    .entries()
    .map((entry) => new URL(entry.url ?? 'about:blank').pathname);

const opening = (reply: Reply) => ({ request: isConversationOpen, reply });

const opened = [
  opening(conversationOpened(CONVERSATION_ID)),
  threadArrival(CONVERSATION_ID),
] as const;

describe('NewConversationPage — /messages/ecrire/:memberId', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('envoie un visiteur se connecter avec l’écriture en retour', async () => {
    const { router } = await openAccountApp(WRITE_URL, null);

    expect(router.url).toBe('/connexion?returnUrl=%2Fmessages%2Fecrire%2Fuser-cleo');
  });

  it('ouvre la conversation avec ce membre, une seule fois', async () => {
    const app = await startConversation(WRITE_URL);

    const open = await app.pending(isConversationOpen);
    TestBed.tick();
    const concurrent = app.httpMock.match(isConversationOpen);
    conversationOpened(CONVERSATION_ID)(open);
    await app.respond(threadArrival(CONVERSATION_ID));

    expect(open.request.body).toEqual({ recipientId: 'user-cleo' });
    expect(concurrent).toEqual([]);
  });

  it('mène à la conversation ouverte, nommée par son correspondant', async () => {
    const app = await openConversationAt(WRITE_URL, opened);

    expect(app.router.url).toBe(CONVERSATION_URL);
    expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
      'Conversation avec Cléo Durand',
    ]);
    expect(app.field()).toBeTruthy();
  });

  it('remplace l’étape d’écriture dans l’historique : « Précédent » ramène au groupe', async () => {
    const app = await openAccountApp(GROUP_URL, undefined, [
      { request: isGroupRead(GROUP_ID), reply: serveJson(familleSeenBy(ANA)) },
    ]);
    const before = visitedPaths().length;

    await userEvent.click(app.main().getByRole('link', { name: `Écrire à ${CLEO.name}` }));
    await app.respond(...opened);

    expect(app.router.url).toBe(CONVERSATION_URL);
    expect(visitedPaths().slice(before - 1)).toEqual([GROUP_URL, CONVERSATION_URL]);
  });

  it('annonce l’ouverture en cours dans une région de statut, sous le titre « Écrire un message »', async () => {
    const app = await startConversation(WRITE_URL);
    const open = await app.pending(isConversationOpen);
    TestBed.tick();

    const statusText = normalized(app.section().getByRole('status'));
    const titles = app.main().getAllByRole('heading', { level: 1 }).map(normalized);
    conversationOpened(CONVERSATION_ID)(open);
    await app.respond(threadArrival(CONVERSATION_ID));

    expect(statusText).toBe(OPENING);
    expect(titles).toEqual([TITLE]);
  });

  describe('écrire impossible (422)', () => {
    it('explique le refus sans rien révéler de la personne, et reste sur place', async () => {
      const app = await openConversationAt(WRITE_URL, [opening(recipientUnavailable)]);

      expect(app.router.url).toBe(WRITE_URL);
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([TITLE]);
      expect(normalized(app.region())).toBe(`${TITLE} ${UNAVAILABLE} Mes groupes`);
      expect(app.section().getByRole('link', { name: 'Mes groupes' }).getAttribute('href')).toBe(
        '/groupes',
      );
      expect(app.toasts()).toEqual([]);
      expect(app.httpMock.match(isThreadRead(CONVERSATION_ID))).toEqual([]);
    });

    it('mène à Mes groupes depuis le refus', async () => {
      const app = await openConversationAt(WRITE_URL, [opening(recipientUnavailable)]);

      await userEvent.click(app.section().getByRole('link', { name: 'Mes groupes' }));
      await app.respond(groupsList([aGroupSummary()]));

      expect(app.router.url).toBe('/groupes');
      expect(app.main().getByRole('heading', { level: 1, name: 'Mes groupes' })).toBeTruthy();
    });

    it('n’a aucune violation axe sur le refus', async () => {
      const app = await openConversationAt(WRITE_URL, [opening(recipientUnavailable)]);

      expect(normalized(app.region())).toBe(`${TITLE} ${UNAVAILABLE} Mes groupes`);
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });

  describe('échec de l’ouverture', () => {
    it.each([
      { label: 'une erreur serveur', reply: serverDown },
      { label: 'une panne réseau', reply: networkFailure },
    ])('annonce l’échec sur $label dans la page, sans notification', async ({ reply }) => {
      const app = await openConversationAt(WRITE_URL, [opening(reply)]);

      expect(app.router.url).toBe(WRITE_URL);
      expect(normalized(app.section().getByRole('alert'))).toBe(OPEN_FAILED);
      expect(app.section().getByRole('button', { name: 'Réessayer' })).toBeTruthy();
      expect(app.toasts()).toEqual([]);
    });

    it('rouvre la conversation par « Réessayer » puis y mène', async () => {
      const app = await openConversationAt(WRITE_URL, [opening(serverDown)]);

      await userEvent.click(app.section().getByRole('button', { name: 'Réessayer' }));
      await app.respond(...opened);

      expect(app.router.url).toBe(CONVERSATION_URL);
      expect(
        app.main().getByRole('heading', { level: 1, name: 'Conversation avec Cléo Durand' }),
      ).toBeTruthy();
    });

    it('n’a aucune violation axe dans l’état d’échec', async () => {
      const app = await openConversationAt(WRITE_URL, [opening(serverDown)]);

      expect(normalized(app.section().getByRole('alert'))).toBe(OPEN_FAILED);
      expect(await axeViolations(app.root)).toEqual([]);
    });
  });
});
