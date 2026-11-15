import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import {
  aCreateGroupInput,
  aGroupDetail,
  aGroupRecipePage,
  aGroupMember,
  aGroupSummary,
  aJoinedGroup,
  aMembershipPreview,
  anInvitationPreview,
  anIssuedInvitation,
  isGroupCreation,
  isGroupDeletion,
  groupRecipesReadOf,
  isGroupLeave,
  isGroupRead,
  isGroupRecipesRead,
  isGroupUpdate,
  isGroupsRead,
  isInvitationAccept,
  isInvitationIssue,
  isInvitationPreview,
  isInvitationRevocation,
  isMemberRemoval,
} from '../testing/groups-http';
import { aGroupRecipe } from '../../recipes/testing/recipe.builder';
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

  describe('un groupe', () => {
    const GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';

    it('lit le détail d’un groupe et le rend tel que servi', async () => {
      const served = aGroupDetail({
        viewerRole: 'member',
        members: [
          aGroupMember({ isViewer: false }),
          aGroupMember({ id: 'user-bob', name: 'Bob Martin', role: 'member', isViewer: true }),
        ],
      });
      const detail = firstValueFrom(gateway.get(GROUP_ID));

      const req = httpMock.expectOne(isGroupRead(GROUP_ID));
      req.flush(served);

      expect(req.request.urlWithParams).toBe(`/api/groups/${GROUP_ID}`);
      await expect(detail).resolves.toEqual(served);
    });

    it('encode l’identifiant du groupe dans le chemin', async () => {
      const detail = firstValueFrom(gateway.get('a/b?c'));

      httpMock.expectOne({ method: 'GET', url: '/api/groups/a%2Fb%3Fc' }).flush(aGroupDetail());

      await expect(detail).resolves.toEqual(aGroupDetail());
    });

    it('rejette un détail qui ne respecte pas le schéma', async () => {
      const detail = firstValueFrom(gateway.get(GROUP_ID));

      httpMock.expectOne(isGroupRead(GROUP_ID)).flush({ ...aGroupDetail(), viewerRole: 'admin' });

      await expect(detail).rejects.toBeInstanceOf(ZodError);
    });

    it.each(['left', 'group-deleted'] as const)(
      'quitte le groupe en DELETE sur mon adhésion et rend l’issue %s',
      async (outcome) => {
        const left = firstValueFrom(gateway.leave(GROUP_ID));

        const req = httpMock.expectOne(isGroupLeave(GROUP_ID));
        req.flush({ outcome });

        expect(req.request.urlWithParams).toBe(`/api/groups/${GROUP_ID}/membership`);
        expect(req.request.body).toBeNull();
        await expect(left).resolves.toEqual({ outcome });
      },
    );

    it('rejette une issue de départ inconnue', async () => {
      const left = firstValueFrom(gateway.leave(GROUP_ID));

      httpMock.expectOne(isGroupLeave(GROUP_ID)).flush({ outcome: 'transferred' });

      await expect(left).rejects.toBeInstanceOf(ZodError);
    });

    it('retire un membre en DELETE sur son adhésion, identifiant encodé, et se termine sans valeur', async () => {
      const removed = firstValueFrom(gateway.removeMember(GROUP_ID, 'user/bob'), {
        defaultValue: 'aucune émission',
      });

      const req = httpMock.expectOne(isMemberRemoval(GROUP_ID, 'user/bob'));
      req.flush(null, { status: 204, statusText: 'No Content' });

      expect(req.request.urlWithParams).toBe(`/api/groups/${GROUP_ID}/members/user%2Fbob`);
      expect(req.request.body).toBeNull();
      await expect(removed).resolves.toBeUndefined();
    });
    it('modifie le groupe en PATCH avec le patch reçu et rend le détail servi', async () => {
      const served = aGroupDetail({ name: 'Famille Martin-Durand', description: null });
      const updated = firstValueFrom(
        gateway.update(GROUP_ID, { name: 'Famille Martin-Durand', description: null }),
      );

      const req = httpMock.expectOne(isGroupUpdate(GROUP_ID));
      req.flush(served);

      expect(req.request.urlWithParams).toBe(`/api/groups/${GROUP_ID}`);
      expect(req.request.body).toEqual({ name: 'Famille Martin-Durand', description: null });
      await expect(updated).resolves.toEqual(served);
    });

    it('rejette un détail modifié qui ne respecte pas le schéma', async () => {
      const updated = firstValueFrom(gateway.update(GROUP_ID, { name: 'Famille Martin-Durand' }));

      httpMock.expectOne(isGroupUpdate(GROUP_ID)).flush({ ...aGroupDetail(), viewerRole: 'admin' });

      await expect(updated).rejects.toBeInstanceOf(ZodError);
    });

    it('supprime le groupe en DELETE sur son chemin encodé, sans corps, et se termine sans valeur', async () => {
      const removed = firstValueFrom(gateway.remove('a/b?c'), { defaultValue: 'aucune émission' });

      const req = httpMock.expectOne(isGroupDeletion('a/b?c'));
      req.flush(null, { status: 204, statusText: 'No Content' });

      expect(req.request.urlWithParams).toBe('/api/groups/a%2Fb%3Fc');
      expect(req.request.body).toBeNull();
      await expect(removed).resolves.toBeUndefined();
    });

    it.each([1, 7, 30] as const)(
      'crée un lien d’invitation de %i jours en PUT, durée dans le corps, et rend le jeton servi',
      async (durationDays) => {
        const served = anIssuedInvitation();
        const issued = firstValueFrom(gateway.issueInvitation(GROUP_ID, durationDays));

        const req = httpMock.expectOne(isInvitationIssue(GROUP_ID));
        req.flush(served);

        expect(req.request.urlWithParams).toBe(`/api/groups/${GROUP_ID}/invitation`);
        expect(req.request.body).toEqual({ durationDays });
        await expect(issued).resolves.toEqual(served);
      },
    );

    it('rejette un lien émis dont le jeton ne respecte pas le schéma', async () => {
      const issued = firstValueFrom(gateway.issueInvitation(GROUP_ID, 7));

      httpMock
        .expectOne(isInvitationIssue(GROUP_ID))
        .flush({ ...anIssuedInvitation(), token: 'trop-court' });

      await expect(issued).rejects.toBeInstanceOf(ZodError);
    });

    it('révoque le lien en DELETE sur l’invitation du groupe, sans corps, et se termine sans valeur', async () => {
      const revoked = firstValueFrom(gateway.revokeInvitation(GROUP_ID), {
        defaultValue: 'aucune émission',
      });

      const req = httpMock.expectOne(isInvitationRevocation(GROUP_ID));
      req.flush(null, { status: 204, statusText: 'No Content' });

      expect(req.request.urlWithParams).toBe(`/api/groups/${GROUP_ID}/invitation`);
      expect(req.request.body).toBeNull();
      await expect(revoked).resolves.toBeUndefined();
    });
  });

  describe('une invitation', () => {
    const TOKEN = anIssuedInvitation().token;

    it.each([
      ['une invitation', anInvitationPreview()],
      ['un groupe dont on est déjà membre', aMembershipPreview()],
    ])(
      'lit l’aperçu en POST avec le jeton dans le corps seulement, et rend %s',
      async (_case, served) => {
        const preview = firstValueFrom(gateway.preview(TOKEN));

        const req = httpMock.expectOne(isInvitationPreview);
        req.flush(served);

        expect(req.request.urlWithParams).toBe('/api/invitations/preview');
        expect(req.request.body).toEqual({ token: TOKEN });
        await expect(preview).resolves.toEqual(served);
      },
    );

    it('rejette un aperçu qui ne respecte pas le schéma', async () => {
      const preview = firstValueFrom(gateway.preview(TOKEN));

      httpMock.expectOne(isInvitationPreview).flush({ status: 'invited', groupName: 'Famille' });

      await expect(preview).rejects.toBeInstanceOf(ZodError);
    });

    it('rejoint en POST avec le jeton dans le corps seulement, et rend le groupe rejoint', async () => {
      const joined = firstValueFrom(gateway.accept(TOKEN));

      const req = httpMock.expectOne(isInvitationAccept);
      req.flush(aJoinedGroup());

      expect(req.request.urlWithParams).toBe('/api/invitations/accept');
      expect(req.request.body).toEqual({ token: TOKEN });
      await expect(joined).resolves.toEqual(aJoinedGroup());
    });

    it('rejette une adhésion dont le groupe ne respecte pas le schéma', async () => {
      const joined = firstValueFrom(gateway.accept(TOKEN));

      httpMock.expectOne(isInvitationAccept).flush({ groupId: 'pas-un-uuid' });

      await expect(joined).rejects.toBeInstanceOf(ZodError);
    });
  });

  describe('les recettes d’un groupe', () => {
    const GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
    const famille = { id: GROUP_ID, name: 'Famille Martin' };

    it('lit la première page en GET, 12 recettes à la fois, sans curseur, et la rend telle que servie', async () => {
      const served = aGroupRecipePage(
        [
          aGroupRecipe(famille, { id: 'soupe', title: 'Soupe au pistou' }),
          aGroupRecipe(famille, { id: 'tarte', title: 'Tarte aux poireaux' }),
        ],
        'suite-1',
      );
      const page = firstValueFrom(gateway.recipes(GROUP_ID, null));

      const req = httpMock.expectOne(isGroupRecipesRead(GROUP_ID));
      req.flush(served);

      expect(groupRecipesReadOf(req.request)).toEqual({
        groupId: GROUP_ID,
        cursor: null,
        limit: '12',
      });
      await expect(page).resolves.toEqual(served);
    });

    it('lit la page suivante au curseur reçu, toujours 12 recettes à la fois', async () => {
      const page = firstValueFrom(gateway.recipes(GROUP_ID, 'eyJpZCI6InNvdXBlIn0_-'));

      const req = httpMock.expectOne(isGroupRecipesRead(GROUP_ID, 'eyJpZCI6InNvdXBlIn0_-'));
      req.flush(aGroupRecipePage());

      expect(groupRecipesReadOf(req.request)).toEqual({
        groupId: GROUP_ID,
        cursor: 'eyJpZCI6InNvdXBlIn0_-',
        limit: '12',
      });
      await expect(page).resolves.toEqual({ items: [], nextCursor: null });
    });

    it('encode l’identifiant du groupe dans l’adresse', async () => {
      const page = firstValueFrom(gateway.recipes('a/b?c', null));

      const req = httpMock.expectOne(isGroupRecipesRead('a/b?c'));
      req.flush(aGroupRecipePage());

      expect(req.request.url).toBe('/api/groups/a%2Fb%3Fc/recipes');
      await expect(page).resolves.toEqual({ items: [], nextCursor: null });
    });

    it('rejette une page qui ne respecte pas le schéma', async () => {
      const page = firstValueFrom(gateway.recipes(GROUP_ID, null));

      httpMock
        .expectOne(isGroupRecipesRead(GROUP_ID))
        .flush({ items: [{ ...aGroupRecipe(famille), visibility: undefined }], nextCursor: null });

      await expect(page).rejects.toBeInstanceOf(ZodError);
    });
  });
});
