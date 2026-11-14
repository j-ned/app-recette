import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import {
  aCreateGroupInput,
  aGroupDetail,
  aGroupSummary,
  isGroupCreation,
  isGroupsRead,
} from '../testing/groups-http';
import { HttpGroupsGateway } from './http-groups.gateway';

describe('HttpGroupsGateway', () => {
  let gateway: HttpGroupsGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpGroupsGateway],
    });
    gateway = TestBed.inject(HttpGroupsGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('lit mes groupes sans paramètre et les rend dans l’ordre servi', async () => {
    const served = [
      aGroupSummary({ id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d', name: 'Amis du jeudi' }),
      aGroupSummary(),
    ];
    const groups = firstValueFrom(gateway.list());

    const req = httpMock.expectOne(isGroupsRead);
    req.flush(served);

    expect(req.request.urlWithParams).toBe('/api/groups');
    await expect(groups).resolves.toEqual(served);
  });

  it('rend une liste vide', async () => {
    const groups = firstValueFrom(gateway.list());

    httpMock.expectOne(isGroupsRead).flush([]);

    await expect(groups).resolves.toEqual([]);
  });

  it('rejette une liste qui ne respecte pas le schéma', async () => {
    const groups = firstValueFrom(gateway.list());

    httpMock.expectOne(isGroupsRead).flush([{ ...aGroupSummary(), memberCount: 0 }]);

    await expect(groups).rejects.toBeInstanceOf(ZodError);
  });

  it('crée un groupe en POST avec le nom et la description, et rend le détail servi', async () => {
    const served = aGroupDetail({ name: 'Les Dupont', description: 'Recettes de famille' });
    const created = firstValueFrom(
      gateway.create(aCreateGroupInput({ name: 'Les Dupont', description: 'Recettes de famille' })),
    );

    const req = httpMock.expectOne(isGroupCreation);
    req.flush(served, { status: 201, statusText: 'Created' });

    expect(req.request.body).toEqual({ name: 'Les Dupont', description: 'Recettes de famille' });
    await expect(created).resolves.toEqual(served);
  });

  it('envoie une description absente comme nulle', async () => {
    const created = firstValueFrom(gateway.create(aCreateGroupInput({ description: null })));

    const req = httpMock.expectOne(isGroupCreation);
    req.flush(aGroupDetail(), { status: 201, statusText: 'Created' });

    expect(req.request.body).toEqual({ name: 'Famille Martin', description: null });
    await expect(created).resolves.toEqual(aGroupDetail());
  });

  it('rejette un détail de création qui ne respecte pas le schéma', async () => {
    const created = firstValueFrom(gateway.create(aCreateGroupInput()));

    httpMock
      .expectOne(isGroupCreation)
      .flush({ ...aGroupDetail(), viewerRole: 'admin' }, { status: 201, statusText: 'Created' });

    await expect(created).rejects.toBeInstanceOf(ZodError);
  });
});
