import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { anUnreadCount, isUnreadMessagesRead } from '../testing/messages-http';
import { HttpUnreadMessagesGateway } from './http-unread-messages.gateway';

describe('HttpUnreadMessagesGateway', () => {
  let gateway: HttpUnreadMessagesGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpUnreadMessagesGateway],
    });
    gateway = TestBed.inject(HttpUnreadMessagesGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lit le compte des non-lus sans paramètre et le rend tel que servi', async () => {
    const count = firstValueFrom(gateway.count());

    const req = httpMock.expectOne(isUnreadMessagesRead);
    req.flush(anUnreadCount(99, true));

    expect(req.request.urlWithParams).toBe('/api/messages/unread');
    await expect(count).resolves.toEqual({ count: 99, more: true });
  });

  it.each([
    ['un compte au-delà du plafond', { count: 100, more: true }],
    ['un compte sans « more »', { count: 3 }],
  ])('rejette %s', async (_case, body) => {
    const count = firstValueFrom(gateway.count());

    httpMock.expectOne(isUnreadMessagesRead).flush(body);

    await expect(count).rejects.toBeInstanceOf(ZodError);
  });
});
