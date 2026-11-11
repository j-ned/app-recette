import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpAdminAccountsGateway } from './http-admin-accounts.gateway';
import {
  aBannedStatus,
  accountsQueryOf,
  anAccountPage,
  anAdminAccount,
  isAccountsRead,
} from '../testing/admin-http';

describe('HttpAdminAccountsGateway', () => {
  let gateway: HttpAdminAccountsGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpAdminAccountsGateway],
    });
    gateway = TestBed.inject(HttpAdminAccountsGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('demande la première page sans terme de recherche quand il est vide', async () => {
    const served = anAccountPage([anAdminAccount(), anAdminAccount({ id: 'account-chloe' })]);
    const page = firstValueFrom(gateway.page({ q: '', page: 1 }));

    const req = httpMock.expectOne(isAccountsRead);
    req.flush(served);

    expect(accountsQueryOf(req.request)).toEqual({ page: '1' });
    await expect(page).resolves.toEqual(served);
  });

  it('transmet la recherche et la page demandées', async () => {
    const served = anAccountPage([anAdminAccount()], { page: 3, total: 41 });
    const page = firstValueFrom(gateway.page({ q: 'ana & co', page: 3 }));

    const req = httpMock.expectOne(isAccountsRead);
    req.flush(served);

    expect(accountsQueryOf(req.request)).toEqual({ q: 'ana & co', page: '3' });
    await expect(page).resolves.toEqual(served);
  });

  it('rend l’état banni servi par le serveur', async () => {
    const served = anAccountPage([anAdminAccount({ status: aBannedStatus('Spam', null) })]);
    const page = firstValueFrom(gateway.page({ q: '', page: 1 }));

    httpMock.expectOne(isAccountsRead).flush(served);

    await expect(page).resolves.toEqual(served);
  });

  it('rejette une page qui ne respecte pas le schéma', async () => {
    const page = firstValueFrom(gateway.page({ q: '', page: 1 }));

    httpMock.expectOne(isAccountsRead).flush({
      ...anAccountPage(),
      items: [{ ...anAdminAccount(), status: { kind: 'suspended' } }],
    });

    await expect(page).rejects.toBeInstanceOf(ZodError);
  });
});
