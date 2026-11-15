import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import {
  createGroup,
  type GroupScene,
  groupRecipesScene,
  issueLink,
  joinWith,
  jsonRequest,
  receivedProblem,
} from '../testing/groups.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput, photoBytes } from '../testing/upload-builder.js';

const RECIPES = '/api/recipes';
const MY_RECIPES = '/api/me/recipes';
const UNKNOWN_GROUP = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const T0 = Date.UTC(2026, 10, 14, 9, 0, 0);

const MyRecipeTitlesSchema = z.object({ recipes: z.array(z.object({ title: z.string() })) });

const publish = (member: TestSession, body: object) =>
  member.request(RECIPES, jsonRequest('POST', body));

async function myRecipeTitles(member: TestSession): Promise<readonly string[]> {
  const res = await member.request(MY_RECIPES);
  expect(res.status).toBe(200);
  return MyRecipeTitlesSchema.parse(await res.json()).recipes.map((recipe) => recipe.title);
}

describe('POST /api/recipes — visible par', () => {
  const clock: Clock = { now: () => T0 };
  let photos: ReturnType<typeof withPhotos>;
  let scene: GroupScene;
  let ana: TestSession;
  let bob: TestSession;
  let martin: string;
  let bobsGroup: string;

  beforeEach(async () => {
    photos = withPhotos({ clock });
    scene = await groupRecipesScene(clock, { photos: photos.photos });
    ana = await openSession(scene);
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    bobsGroup = await createGroup(bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('crée une recette réservée à un groupe de l’autrice et la rend avec son groupe', async () => {
    const res = await publish(ana, {
      ...aCreateRecipeInput({ title: 'Gratin des Martin' }),
      visibleTo: { kind: 'group', groupId: martin },
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      title: 'Gratin des Martin',
      canEdit: true,
      visibility: { kind: 'group', groupId: martin, groupName: 'Famille Martin' },
    });
  });

  it('crée une recette réservée au groupe qu’un membre a rejoint', async () => {
    await joinWith(bob, await issueLink(ana, martin));

    const res = await publish(bob, {
      ...aCreateRecipeInput({ title: 'Quiche de Bob' }),
      visibleTo: { kind: 'group', groupId: martin },
    });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      visibility: { kind: 'group', groupId: martin, groupName: 'Famille Martin' },
    });
  });

  it.each([
    ['sans visibleTo', {}],
    ['avec visibleTo public', { visibleTo: { kind: 'public' } }],
  ] as const)('crée une recette publique %s', async (_case, extra) => {
    const res = await publish(ana, { ...aCreateRecipeInput(), ...extra });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ visibility: { kind: 'public' } });
  });

  it('répond le même 422 GROUP_UNAVAILABLE pour un groupe inconnu et pour le groupe d’un autre, sans rien créer', async () => {
    const unknown = await publish(ana, {
      ...aCreateRecipeInput({ title: 'Recette égarée' }),
      visibleTo: { kind: 'group', groupId: UNKNOWN_GROUP },
    });
    const foreign = await publish(ana, {
      ...aCreateRecipeInput({ title: 'Recette égarée' }),
      visibleTo: { kind: 'group', groupId: bobsGroup },
    });

    const unknownProblem = await receivedProblem(unknown);
    expect(unknownProblem).toEqual({
      status: 422,
      mediaType: 'application/problem+json',
      body: { type: 'about:blank', status: 422, code: 'GROUP_UNAVAILABLE' },
    });
    expect(await receivedProblem(foreign)).toEqual(unknownProblem);
    expect(await myRecipeTitles(ana)).toEqual([]);
  });

  it('répond 422 GROUP_UNAVAILABLE à une autrice partie du groupe', async () => {
    await joinWith(bob, await issueLink(ana, martin));
    const left = await bob.request(`/api/groups/${martin}/membership`, { method: 'DELETE' });
    expect(left.status).toBe(200);

    const res = await publish(bob, {
      ...aCreateRecipeInput(),
      visibleTo: { kind: 'group', groupId: martin },
    });

    expect(await receivedProblem(res)).toMatchObject({
      status: 422,
      body: { code: 'GROUP_UNAVAILABLE' },
    });
    expect(await myRecipeTitles(bob)).toEqual([]);
  });

  it.each([
    ['une cible privée', { kind: 'private' }],
    ['un groupe mal formé', { kind: 'group', groupId: 'pas-un-uuid' }],
    ['un groupe sans identifiant', { kind: 'group' }],
    ['une audience inconnue', { kind: 'amis' }],
  ])('refuse 400 %s, sans rien créer', async (_case, visibleTo) => {
    const res = await publish(ana, { ...aCreateRecipeInput(), visibleTo });

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await myRecipeTitles(ana)).toEqual([]);
  });

  it('ne lit jamais l’autrice dans le corps', async () => {
    const res = await publish(ana, {
      ...aCreateRecipeInput({ title: 'Recette usurpée' }),
      ownerId: bob.userId,
      visibleTo: { kind: 'group', groupId: martin },
    });

    expect(res.status).toBe(201);
    expect(await myRecipeTitles(ana)).toEqual(['Recette usurpée']);
    expect(await myRecipeTitles(bob)).toEqual([]);
  });

  it('libère la photo envoyée quand le groupe est indisponible', async () => {
    const bytes = photoBytes('webp');
    const ticketRes = await ana.request(
      '/api/uploads',
      jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
    );
    expect(ticketRes.status).toBe(201);
    const ticket = UploadTicketSchema.parse(await ticketRes.json());
    expect(photos.storage.receiveBrowserPut(ticket, bytes)).toBe('stored');

    const res = await publish(ana, {
      ...aCreateRecipeInput({ imageUrl: ticket.publicUrl }),
      visibleTo: { kind: 'group', groupId: bobsGroup },
    });

    expect(res.status).toBe(422);
    expect(photos.storage.objectAt(`recipes/${ticket.id}.webp`)).toBeUndefined();
    expect(await photos.uploads.listOwnedBy(UserIdSchema.parse(ana.userId))).toEqual([]);
  });
});
