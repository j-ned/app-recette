import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import {
  aConversationListPage,
  aConversationSummary,
  aMessage,
  aSentMessage,
  aThreadPage,
  anUnreadCount,
  conversationsReadOf,
  isConversationOpen,
  isConversationsRead,
  isMarkRead,
  isMessageRemoval,
  isMessageSend,
  isThreadRead,
  threadReadOf,
} from '../testing/messages-http';
import { HttpMessagesGateway } from './http-messages.gateway';

describe('HttpMessagesGateway — mes conversations', () => {
  let gateway: HttpMessagesGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpMessagesGateway],
    });
    gateway = TestBed.inject(HttpMessagesGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lit la première page sans curseur, 20 conversations à la fois, et la rend telle que servie', async () => {
    const served = aConversationListPage(
      [
        aConversationSummary(),
        aConversationSummary({
          id: '2e3d4c5b-6f7a-4b8c-9d0e-1f2a3b4c5d6e',
          correspondentName: 'Bob Martin',
        }),
      ],
      'suite-1',
    );
    const page = firstValueFrom(gateway.list(null));

    const req = httpMock.expectOne(isConversationsRead());
    req.flush(served);

    expect(conversationsReadOf(req.request)).toEqual({ cursor: null, limit: '20' });
    await expect(page).resolves.toEqual(served);
  });

  it('lit la page suivante au curseur reçu, toujours 20 à la fois', async () => {
    const page = firstValueFrom(gateway.list('eyJpZCI6ImEifQ_-'));

    const req = httpMock.expectOne(isConversationsRead('eyJpZCI6ImEifQ_-'));
    req.flush(aConversationListPage());

    expect(conversationsReadOf(req.request)).toEqual({
      cursor: 'eyJpZCI6ImEifQ_-',
      limit: '20',
    });
    await expect(page).resolves.toEqual({ items: [], nextCursor: null });
  });

  it('rejette une page qui ne respecte pas le schéma', async () => {
    const page = firstValueFrom(gateway.list(null));

    httpMock
      .expectOne(isConversationsRead())
      .flush({ items: [{ ...aConversationSummary(), unread: undefined }], nextCursor: null });

    await expect(page).rejects.toBeInstanceOf(ZodError);
  });
});

const CONVERSATION_ID = '1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

describe('HttpMessagesGateway — une conversation', () => {
  let gateway: HttpMessagesGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpMessagesGateway],
    });
    gateway = TestBed.inject(HttpMessagesGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('ouvre la conversation avec un membre et rend son identifiant', async () => {
    const opened = firstValueFrom(gateway.open('user-cleo'));

    const req = httpMock.expectOne(isConversationOpen);
    req.flush({ id: CONVERSATION_ID });

    expect(req.request.body).toEqual({ recipientId: 'user-cleo' });
    await expect(opened).resolves.toEqual({ id: CONVERSATION_ID });
  });

  it('rejette une ouverture dont l’identifiant n’est pas un UUID', async () => {
    const opened = firstValueFrom(gateway.open('user-cleo'));

    httpMock.expectOne(isConversationOpen).flush({ id: 'pas-un-uuid' });

    await expect(opened).rejects.toBeInstanceOf(ZodError);
  });

  it('lit la première page du fil sans curseur, 30 messages à la fois, et la rend telle que servie', async () => {
    const served = aThreadPage({ items: [aMessage()], nextCursor: 'suite-1' });
    const page = firstValueFrom(gateway.thread(CONVERSATION_ID, null));

    const req = httpMock.expectOne(isThreadRead(CONVERSATION_ID));
    req.flush(served);

    expect(threadReadOf(req.request)).toEqual({ id: CONVERSATION_ID, cursor: null, limit: '30' });
    await expect(page).resolves.toEqual(served);
  });

  it('lit la page précédente du fil au curseur reçu', async () => {
    const page = firstValueFrom(gateway.thread(CONVERSATION_ID, 'eyJpZCI6ImEifQ_-'));

    const req = httpMock.expectOne(isThreadRead(CONVERSATION_ID, 'eyJpZCI6ImEifQ_-'));
    req.flush(aThreadPage());

    expect(threadReadOf(req.request)).toEqual({
      id: CONVERSATION_ID,
      cursor: 'eyJpZCI6ImEifQ_-',
      limit: '30',
    });
    await expect(page).resolves.toEqual(aThreadPage());
  });

  it('encode l’identifiant de la conversation dans l’adresse', () => {
    void firstValueFrom(gateway.thread('a/b?c', null)).catch(() => undefined);

    const req = httpMock.expectOne((r) => r.method === 'GET');
    req.flush(aThreadPage());

    expect(req.request.url).toBe('/api/conversations/a%2Fb%3Fc/messages');
  });

  it('rejette une page du fil qui ne respecte pas le schéma', async () => {
    const page = firstValueFrom(gateway.thread(CONVERSATION_ID, null));

    httpMock
      .expectOne(isThreadRead(CONVERSATION_ID))
      .flush({ ...aThreadPage(), conversation: { id: CONVERSATION_ID, canWrite: true } });

    await expect(page).rejects.toBeInstanceOf(ZodError);
  });

  it('envoie le texte et la recette citée, et rend le message enregistré', async () => {
    const sent = aSentMessage(aMessage({ body: 'Tu viens dimanche ?', fromViewer: true }));
    const result = firstValueFrom(
      gateway.send(CONVERSATION_ID, { body: 'Tu viens dimanche ?', recipeId: null }),
    );

    const req = httpMock.expectOne(isMessageSend(CONVERSATION_ID));
    req.flush(sent, { status: 201, statusText: 'Created' });

    expect(req.request.body).toEqual({ body: 'Tu viens dimanche ?', recipeId: null });
    await expect(result).resolves.toEqual(sent);
  });

  it('rejette un message enregistré qui ne respecte pas le schéma', async () => {
    const result = firstValueFrom(gateway.send(CONVERSATION_ID, { body: 'Salut', recipeId: null }));

    httpMock
      .expectOne(isMessageSend(CONVERSATION_ID))
      .flush({ item: { ...aMessage(), fromViewer: undefined }, recipes: [] });

    await expect(result).rejects.toBeInstanceOf(ZodError);
  });

  it('marque lu jusqu’à l’instant donné et rend le nouveau compte des non-lus', async () => {
    const result = firstValueFrom(gateway.markRead(CONVERSATION_ID, '2026-11-17T08:55:30.000Z'));

    const req = httpMock.expectOne(isMarkRead(CONVERSATION_ID));
    req.flush(anUnreadCount(2));

    expect(req.request.body).toEqual({ through: '2026-11-17T08:55:30.000Z' });
    await expect(result).resolves.toEqual({ count: 2, more: false });
  });

  it('rejette un compte des non-lus hors schéma après marquage', async () => {
    const result = firstValueFrom(gateway.markRead(CONVERSATION_ID, '2026-11-17T08:55:30.000Z'));

    httpMock.expectOne(isMarkRead(CONVERSATION_ID)).flush({ count: 100, more: true });

    await expect(result).rejects.toBeInstanceOf(ZodError);
  });

  it('supprime le message de cette conversation et se termine sans valeur', async () => {
    const messageId = '8b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
    const result = firstValueFrom(gateway.remove(CONVERSATION_ID, messageId));

    const req = httpMock.expectOne(isMessageRemoval(CONVERSATION_ID, messageId));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.url).toBe(`/api/conversations/${CONVERSATION_ID}/messages/${messageId}`);
    await expect(result).resolves.toBeUndefined();
  });

  it('encode les deux identifiants dans l’adresse de suppression', () => {
    void firstValueFrom(gateway.remove('a/b?c', 'd e/f'));

    const req = httpMock.expectOne((candidate) => candidate.method === 'DELETE');
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.url).toBe('/api/conversations/a%2Fb%3Fc/messages/d%20e%2Ff');
  });
});
