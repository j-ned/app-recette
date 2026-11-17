import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import {
  aConversationListPage,
  aConversationSummary,
  conversationsReadOf,
  isConversationsRead,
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
