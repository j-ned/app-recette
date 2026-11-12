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
  isBan,
  isDeleteAccount,
  isRemoveTwoFactor,
  isRevokeSessions,
  isUnban,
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

  it('envoie le bannissement en POST avec le motif et la durée', async () => {
    const done = firstValueFrom(
      gateway.ban('account-bob', { reason: 'Spam répété', durationDays: 30 }),
    );

    const req = httpMock.expectOne(isBan('account-bob'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.body).toEqual({ reason: 'Spam répété', durationDays: 30 });
    await expect(done).resolves.toBeFalsy();
  });

  it('transmet un bannissement sans limite avec une durée nulle', async () => {
    const done = firstValueFrom(gateway.ban('account-bob', { reason: 'Spam', durationDays: null }));

    const req = httpMock.expectOne(isBan('account-bob'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.body).toEqual({ reason: 'Spam', durationDays: null });
    await expect(done).resolves.toBeFalsy();
  });

  it('envoie le débannissement en DELETE sans corps', async () => {
    const done = firstValueFrom(gateway.unban('account-chloe'));

    const req = httpMock.expectOne(isUnban('account-chloe'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.body).toBeNull();
    await expect(done).resolves.toBeFalsy();
  });

  it('encode l’identifiant du compte dans le chemin', () => {
    void firstValueFrom(gateway.unban('compte/étrange'));

    const req = httpMock.expectOne(isUnban('compte/étrange'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.url).toBe('/api/admin/accounts/compte%2F%C3%A9trange/ban');
  });

  it('propage le refus du serveur', async () => {
    const done = firstValueFrom(gateway.ban('account-denis', { reason: 'Spam', durationDays: 7 }));

    httpMock
      .expectOne(isBan('account-denis'))
      .flush(
        { code: 'ADMIN_TARGET', title: 'Action impossible sur un compte administrateur' },
        { status: 403, statusText: 'Forbidden' },
      );

    await expect(done).rejects.toMatchObject({ status: 403, error: { code: 'ADMIN_TARGET' } });
  });

  it('révoque les sessions d’un compte en DELETE sans corps', async () => {
    const done = firstValueFrom(gateway.revokeSessions('account-bob'));

    const req = httpMock.expectOne(isRevokeSessions('account-bob'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.body).toBeNull();
    await expect(done).resolves.toBeFalsy();
  });

  it('retire la double authentification d’un compte en DELETE sans corps', async () => {
    const done = firstValueFrom(gateway.removeTwoFactor('account-bob'));

    const req = httpMock.expectOne(isRemoveTwoFactor('account-bob'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.body).toBeNull();
    await expect(done).resolves.toBeFalsy();
  });

  it.each([
    ['sessions', (id: string) => gateway.revokeSessions(id), isRevokeSessions],
    ['two-factor', (id: string) => gateway.removeTwoFactor(id), isRemoveTwoFactor],
  ])('encode l’identifiant du compte dans le chemin …/%s', (segment, act, matcher) => {
    void firstValueFrom(act('compte/étrange'));

    const req = httpMock.expectOne(matcher('compte/étrange'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.url).toBe(`/api/admin/accounts/compte%2F%C3%A9trange/${segment}`);
  });

  it('propage le refus d’une double authentification déjà retirée', async () => {
    const done = firstValueFrom(gateway.removeTwoFactor('account-bob'));

    httpMock
      .expectOne(isRemoveTwoFactor('account-bob'))
      .flush(
        { code: 'TWO_FACTOR_NOT_ENABLED', title: 'Double authentification inactive' },
        { status: 409, statusText: 'Conflict' },
      );

    await expect(done).rejects.toMatchObject({
      status: 409,
      error: { code: 'TWO_FACTOR_NOT_ENABLED' },
    });
  });

  it('supprime un compte en DELETE sans corps', async () => {
    const done = firstValueFrom(gateway.deleteAccount('account-bob'));

    const req = httpMock.expectOne(isDeleteAccount('account-bob'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.body).toBeNull();
    await expect(done).resolves.toBeFalsy();
  });

  it('encode l’identifiant du compte supprimé dans le chemin', () => {
    void firstValueFrom(gateway.deleteAccount('compte/étrange'));

    const req = httpMock.expectOne(isDeleteAccount('compte/étrange'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.url).toBe('/api/admin/accounts/compte%2F%C3%A9trange');
  });
});
