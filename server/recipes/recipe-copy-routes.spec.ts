import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { type CreateRecipeInput, RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import { CommentPageSchema } from '../../src/app/core/models/recipe-comment.model.js';
import { VoteTallySchema } from '../../src/app/core/models/recipe-vote.model.js';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import { openAdminSession } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupRecipesPath,
  groupRecipesScene,
  type GroupRecipesScene,
  issueLink,
  joinWith,
  jsonRequest,
  problemResponse,
  receivedProblem,
} from '../testing/groups.js';
import { adminRecipePath, hideRecipe } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput, photoBytes } from '../testing/upload-builder.js';

const T0 = Date.UTC(2026, 10, 15, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const UNKNOWN_GROUP = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const UNSPLASH = 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800';
const PUBLIC = { kind: 'public' } as const;
const PRIVATE = { kind: 'private' } as const;
const MARTIN_NAME = 'Famille Martin';
const HOSTED_RECIPE_PHOTO = new RegExp(
  `^${TEST_PHOTOS_BASE_URL.replaceAll('.', '\\.')}/recipes/[0-9a-f-]{36}\\.webp$`,
);

const [DEMO_RECIPE] = INITIAL_RECIPES;
assert(DEMO_RECIPE, 'recette de démonstration attendue');

const IdSchema = z.object({ id: z.string() });
const GroupPageIdsSchema = z.object({ items: z.array(IdSchema) });
const MyRecipeIdsSchema = z.object({ recipes: z.array(IdSchema) });
const FavoritesSchema = z.object({ recipeIds: z.array(z.string()) });

const tarteContent = {
  title: 'Tarte Tatin d’Ana',
  bannerUrl: 'https://images.unsplash.com/photo-1568571780765-9276ac8b75a2?w=1600',
  caloriesPerServing: 420,
  tags: ['Dessert', 'Automne'],
} satisfies Partial<CreateRecipeInput>;

const recipePath = (id: string) => `/api/recipes/${encodeURIComponent(id)}`;
const copiesPath = (id: string) => `${recipePath(id)}/copies`;

const sorted = (values: readonly string[]) => [...values].sort((a, b) => a.localeCompare(b));

const withIp = (init: RequestInit, ip: string): RequestInit => {
  const headers = new Headers(init.headers);
  headers.set('x-forwarded-for', ip);
  return { ...init, headers };
};

const copy = (session: TestSession, id: string, body: unknown, ip = '203.0.113.10') =>
  session.request(copiesPath(id), withIp(jsonRequest('POST', body), ip));

describe('POST /api/recipes/:id/copies', () => {
  let photos: ReturnType<typeof withPhotos>;
  let scene: GroupRecipesScene;
  let ana: TestSession;
  let bob: TestSession;
  let cleo: TestSession;
  let admin: TestSession;
  let martin: string;
  let bobsGroup: string;
  let tarte: string;
  let tartePhotoId: string;
  let tartePhotoKey: string;
  let groupRecipe: string;
  let privateRecipe: string;

  const uploadPhoto = async (member: TestSession) => {
    const bytes = photoBytes('webp');
    const res = await member.request(
      '/api/uploads',
      jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
    );
    assert(res.status === 201, `autorisation refusée (${String(res.status)})`);
    const ticket = UploadTicketSchema.parse(await res.json());
    assert(photos.storage.receiveBrowserPut(ticket, bytes) === 'stored', 'dépôt refusé');
    return ticket;
  };

  const created = async (session: TestSession, body: object) => {
    const res = await session.request('/api/recipes', jsonRequest('POST', body));
    assert(res.status === 201, `création refusée (${String(res.status)})`);
    return IdSchema.parse(await res.json()).id;
  };

  /** Une recette privée naît du départ de son autrice d'un groupe où elle était seule. */
  const privateOf = async (session: TestSession, title: string) => {
    const drafts = await createGroup(session, aCreateGroupInput({ name: 'Brouillons' }));
    const id = await created(session, {
      ...aCreateRecipeInput({ title }),
      visibleTo: { kind: 'group', groupId: drafts },
    });
    const left = await session.request(`${groupPath(drafts)}/membership`, { method: 'DELETE' });
    assert(left.status === 200, 'départ des brouillons refusé');
    return { id, drafts };
  };

  const ficheOf = async (session: TestSession, id: string) => {
    const res = await session.request(recipePath(id));
    assert(res.status === 200, `fiche illisible (${String(res.status)})`);
    return RecipeSchema.parse(await res.json());
  };

  const statusFor = async (session: TestSession | null, id: string) =>
    (session ? await session.request(recipePath(id)) : await scene.app.request(recipePath(id)))
      .status;

  const groupPageIds = async (session: TestSession, groupId = martin) => {
    const res = await session.request(groupRecipesPath(groupId));
    assert(res.status === 200, `page du groupe illisible (${String(res.status)})`);
    return sorted(GroupPageIdsSchema.parse(await res.json()).items.map(({ id }) => id));
  };

  const myRecipeIds = async (session: TestSession) => {
    const res = await session.request('/api/me/recipes');
    assert(res.status === 200, `mes recettes illisibles (${String(res.status)})`);
    return sorted(MyRecipeIdsSchema.parse(await res.json()).recipes.map(({ id }) => id));
  };

  const anaUploads = async () =>
    (await photos.uploads.listOwnedBy(UserIdSchema.parse(ana.userId)))
      .map(({ id, status }) => `${id}:${status}`)
      .sort();

  /** Ce qu'aucun refus ne doit changer : les recettes d'Ana, la page du groupe, ses photos. */
  const footprint = async () => ({
    mine: await myRecipeIds(ana),
    group: await groupPageIds(ana),
    keys: photos.storage.keys,
    uploads: await anaUploads(),
  });

  const copiedFrom = async (res: Response) => {
    assert(res.status === 201, `copie refusée (${String(res.status)})`);
    return RecipeSchema.parse(await res.json());
  };

  const photoAt = async (url: string) => {
    const res = await scene.app.request(new URL(url).pathname);
    return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
  };

  beforeEach(async () => {
    photos = withPhotos({ clock });
    scene = await groupRecipesScene(clock, { photos: photos.photos });
    ana = await openSession(scene);
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    admin = await openAdminSession(scene);
    martin = await createGroup(ana, aCreateGroupInput({ name: MARTIN_NAME }));
    bobsGroup = await createGroup(bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
    await joinWith(cleo, await issueLink(ana, martin));
    const ticket = await uploadPhoto(ana);
    tartePhotoId = ticket.id;
    tartePhotoKey = `recipes/${ticket.id}.webp`;
    tarte = await created(ana, aCreateRecipeInput({ ...tarteContent, imageUrl: ticket.publicUrl }));
    groupRecipe = await created(ana, {
      ...aCreateRecipeInput({ title: 'Gratin des Martin' }),
      visibleTo: { kind: 'group', groupId: martin },
    });
    privateRecipe = (await privateOf(ana, 'Carnet d’Ana')).id;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await scene.dispose();
  });

  describe('copie réussie', () => {
    it('201 : la copie, réservée au groupe et éditable, égale à sa fiche relue par l’autrice', async () => {
      const res = await copy(ana, tarte, { groupId: martin });

      expect(res.status).toBe(201);
      expect(res.headers.get('content-type')).toContain('application/json');
      const body: unknown = await res.json();
      const { id } = IdSchema.parse(body);
      expect(id).not.toBe(tarte);
      expect(body).toMatchObject({
        title: tarteContent.title,
        canEdit: true,
        hiddenAt: null,
        visibility: { kind: 'group', groupId: martin, groupName: MARTIN_NAME },
      });
      expect(body).toEqual(await (await ana.request(recipePath(id))).json());
    });

    it('reprend tout le contenu de l’originale', async () => {
      const original = await ficheOf(ana, tarte);

      const duplicate = await copiedFrom(await copy(ana, tarte, { groupId: martin }));

      expect(duplicate).toEqual({
        ...original,
        id: duplicate.id,
        createdAt: duplicate.createdAt,
        imageUrl: duplicate.imageUrl,
        visibility: duplicate.visibility,
        canCopy: false,
      });
      expect(duplicate).toMatchObject(tarteContent);
    });

    it('donne à la copie sa propre photo hébergée, aux mêmes octets, inventoriée au nom de l’autrice', async () => {
      const original = await ficheOf(ana, tarte);

      const duplicate = await copiedFrom(await copy(ana, tarte, { groupId: martin }));

      expect(duplicate.imageUrl).toMatch(HOSTED_RECIPE_PHOTO);
      expect(duplicate.imageUrl).not.toBe(original.imageUrl);
      const [served, source] = [
        await photoAt(duplicate.imageUrl),
        await photoAt(original.imageUrl),
      ];
      expect(served.status).toBe(200);
      expect(source.status).toBe(200);
      expect(served.bytes).toEqual(source.bytes);
      expect(photos.storage.keys).toHaveLength(2);
      const copyPhotoId = duplicate.imageUrl.slice(
        `${TEST_PHOTOS_BASE_URL}/recipes/`.length,
        -'.webp'.length,
      );
      expect(await anaUploads()).toEqual(
        sorted([`${tartePhotoId}:attached`, `${copyPhotoId}:attached`]),
      );
    });

    it('reprend telle quelle une photo externe, sans solliciter le stockage', async () => {
      const quiche = await created(
        ana,
        aCreateRecipeInput({ title: 'Quiche', imageUrl: UNSPLASH }),
      );
      const before = photos.storage.operations.length;

      const duplicate = await copiedFrom(await copy(ana, quiche, { groupId: martin }));

      expect(duplicate.imageUrl).toBe(UNSPLASH);
      expect(photos.storage.operations.slice(before)).toEqual([]);
    });

    it('montre la copie aux membres du groupe, sur sa page, et à personne d’autre', async () => {
      const duplicate = await copiedFrom(await copy(ana, tarte, { groupId: martin }));

      expect(await groupPageIds(cleo)).toEqual(sorted([duplicate.id, groupRecipe]));
      expect(await statusFor(cleo, duplicate.id)).toBe(200);
      expect(await statusFor(null, duplicate.id)).toBe(404);
      expect(await statusFor(bob, duplicate.id)).toBe(404);
      expect(await myRecipeIds(ana)).toContain(duplicate.id);
    });

    it('laisse l’originale publique et inchangée, avec ses commentaires, votes et favoris ; la copie n’en a aucun', async () => {
      const commented = await cleo.request(
        `${recipePath(tarte)}/comments`,
        jsonRequest('POST', aCommentInput({ body: 'La meilleure tatin.' })),
      );
      assert(commented.status === 201, 'commentaire refusé');
      const voted = await cleo.request(
        `${recipePath(tarte)}/vote`,
        jsonRequest('PUT', { value: 1 }),
      );
      assert(voted.status === 200, 'vote refusé');
      const favorite = await cleo.request(`/api/me/favorites/${tarte}`, { method: 'PUT' });
      assert(favorite.ok, 'favori refusé');
      const before: unknown = await (await ana.request(recipePath(tarte))).json();

      const duplicate = await copiedFrom(await copy(ana, tarte, { groupId: martin }));

      const commentsOn = async (id: string) =>
        CommentPageSchema.parse(
          await (await cleo.request(`${recipePath(id)}/comments`)).json(),
        ).items.map(({ body }) => body);
      const tallyOn = async (id: string) =>
        VoteTallySchema.parse(await (await cleo.request(`${recipePath(id)}/votes`)).json());
      expect(await (await ana.request(recipePath(tarte))).json()).toEqual(before);
      expect((await ficheOf(cleo, tarte)).visibility).toEqual(PUBLIC);
      expect(await statusFor(null, tarte)).toBe(200);
      expect(await commentsOn(tarte)).toEqual(['La meilleure tatin.']);
      expect(await tallyOn(tarte)).toEqual({ up: 1, down: 0, mine: 1, rating: { kind: 'new' } });
      expect(await commentsOn(duplicate.id)).toEqual([]);
      expect(await tallyOn(duplicate.id)).toEqual({
        up: 0,
        down: 0,
        mine: null,
        rating: { kind: 'new' },
      });
      expect(
        FavoritesSchema.parse(await (await cleo.request('/api/me/favorites')).json()).recipeIds,
      ).toEqual([tarte]);
    });

    it('accepte plusieurs copies de la même recette vers le même groupe', async () => {
      const first = await copiedFrom(await copy(ana, tarte, { groupId: martin }));
      const second = await copiedFrom(await copy(ana, tarte, { groupId: martin }));

      expect(first.id).not.toBe(second.id);
      expect(first.imageUrl).not.toBe(second.imageUrl);
      expect(await groupPageIds(cleo)).toEqual(sorted([first.id, second.id, groupRecipe]));
    });

    it('rend privée la copie quand l’autrice quitte le groupe, l’originale restant publique', async () => {
      const duplicate = await copiedFrom(await copy(ana, tarte, { groupId: martin }));

      const left = await ana.request(`${groupPath(martin)}/membership`, { method: 'DELETE' });

      expect(left.status).toBe(200);
      expect((await ficheOf(ana, duplicate.id)).visibility).toEqual(PRIVATE);
      expect(await statusFor(cleo, duplicate.id)).toBe(404);
      expect((await ficheOf(bob, tarte)).visibility).toEqual(PUBLIC);
    });
  });

  describe('autorisation', () => {
    it('refuse 401 sans session, sans rien créer', async () => {
      const before = await footprint();

      const res = await scene.app.request(
        copiesPath(tarte),
        browserRequest(jsonRequest('POST', { groupId: martin })),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
      expect(await footprint()).toEqual(before);
    });

    it.each([
      ['Cléo, membre du groupe qui lit la recette publique', () => cleo],
      ['l’admin, qui ne copie pas pour modérer', () => admin],
    ])(
      'refuse 403 à %s, avec le refus des autres actions réservées à l’autrice',
      async (_case, intruder) => {
        const before = await footprint();

        const res = await copy(intruder(), tarte, { groupId: martin });
        const edit = await intruder().request(
          recipePath(tarte),
          jsonRequest('PUT', { title: 'Tatin détournée' }),
        );

        expect(res.status).toBe(403);
        expect(edit.status).toBe(403);
        expect(await res.json()).toEqual(await edit.json());
        expect(await footprint()).toEqual(before);
      },
    );

    it('copie pour l’autrice, à son nom, une recette de démonstration sans autrice', async () => {
      const before = await footprint();

      const res = await copy(ana, DEMO_RECIPE.id, { groupId: martin });

      const { id } = await copiedFrom(res);
      expect(await footprint()).toEqual({
        ...before,
        mine: sorted([...before.mine, id]),
        group: sorted([...before.group, id]),
      });
    });

    it.each([
      ['la recette de groupe', () => groupRecipe],
      ['la recette privée', () => privateRecipe],
    ])(
      'répond à Bob le 404 d’une recette inconnue pour %s, sans rien révéler',
      async (_case, id) => {
        const res = await copy(bob, id(), { groupId: bobsGroup });
        const unknown = await copy(bob, 'recette-inconnue', { groupId: bobsGroup });

        const text = await res.text();
        expect(res.status).toBe(404);
        expect(text).toBe(await unknown.text());
        expect(text).not.toContain('Martin');
        expect(text).not.toContain('Carnet');
      },
    );

    it('répond 404 à Cléo pour la recette publique masquée, qu’elle ne lit plus', async () => {
      await hideRecipe(admin, tarte);

      const res = await copy(cleo, tarte, { groupId: martin });

      expect(await receivedProblem(res)).toEqual(problemResponse(404));
    });
  });

  describe('recette non copiable', () => {
    it.each([
      ['une recette de groupe', () => groupRecipe],
      ['une recette privée', () => privateRecipe],
    ])('refuse 409 RECIPE_NOT_PUBLIC pour %s, sans rien créer', async (_case, id) => {
      const before = await footprint();

      const res = await copy(ana, id(), { groupId: martin });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'RECIPE_NOT_PUBLIC'));
      expect(await footprint()).toEqual(before);
    });

    it('refuse 409 RECIPE_NOT_PUBLIC avant de regarder le groupe visé', async () => {
      const res = await copy(ana, groupRecipe, { groupId: UNKNOWN_GROUP });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'RECIPE_NOT_PUBLIC'));
    });

    it('refuse 409 RECIPE_NOT_PUBLIC pour une recette de groupe masquée', async () => {
      await hideRecipe(admin, groupRecipe);

      const res = await copy(ana, groupRecipe, { groupId: martin });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'RECIPE_NOT_PUBLIC'));
    });

    it('refuse 409 RECIPE_HIDDEN à l’autrice de la recette publique masquée, sans rien créer ni copier', async () => {
      await hideRecipe(admin, tarte);
      const before = await footprint();

      const res = await copy(ana, tarte, { groupId: martin });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'RECIPE_HIDDEN'));
      expect(await footprint()).toEqual(before);
    });
  });

  describe('groupe indisponible', () => {
    it('répond le même 422 GROUP_UNAVAILABLE pour un groupe inconnu, d’un autre, supprimé ou quitté, photo dupliquée libérée', async () => {
      const { drafts } = await privateOf(ana, 'Second carnet d’Ana');
      const club = await createGroup(bob, aCreateGroupInput({ name: 'Club cuisine' }));
      await joinWith(ana, await issueLink(bob, club));
      const left = await ana.request(`${groupPath(club)}/membership`, { method: 'DELETE' });
      assert(left.status === 200, 'départ du club refusé');
      const before = await footprint();

      const unknown = await copy(ana, tarte, { groupId: UNKNOWN_GROUP });
      const foreign = await copy(ana, tarte, { groupId: bobsGroup });
      const deleted = await copy(ana, tarte, { groupId: drafts });
      const quitted = await copy(ana, tarte, { groupId: club });

      const unknownBody: unknown = await unknown.json();
      expect(unknown.status).toBe(422);
      expect(unknownBody).toEqual({
        type: 'about:blank',
        title: 'Groupe indisponible',
        status: 422,
        code: 'GROUP_UNAVAILABLE',
      });
      expect([foreign.status, await foreign.json()]).toEqual([422, unknownBody]);
      expect([deleted.status, await deleted.json()]).toEqual([422, unknownBody]);
      expect([quitted.status, await quitted.json()]).toEqual([422, unknownBody]);
      expect(await footprint()).toEqual(before);
    });
  });

  describe('photo introuvable', () => {
    it('refuse 422 PHOTO_UNAVAILABLE quand l’objet de la photo a disparu, signalé par sa seule clé, sans rien créer', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await photos.storage.delete(tartePhotoKey);
      const before = await footprint();

      const res = await copy(ana, tarte, { groupId: martin });

      expect(await receivedProblem(res)).toEqual(problemResponse(422, 'PHOTO_UNAVAILABLE'));
      expect(await footprint()).toEqual(before);
      expect(consoleError.mock.calls).toEqual([[expect.any(String), { key: tartePhotoKey }]]);
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain(ana.email);
    });
  });

  describe('validation', () => {
    it.each([
      ['un corps vide', {}],
      ['un groupe mal formé', { groupId: 'pas-un-uuid' }],
      ['un groupe nul', { groupId: null }],
    ])('refuse 400 %s, sans rien créer', async (_case, body) => {
      const before = await footprint();

      const res = await copy(ana, tarte, body);

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await footprint()).toEqual(before);
    });

    it('refuse 400 un identifiant de recette trop long', async () => {
      const res = await copy(ana, 'x'.repeat(129), { groupId: martin });

      expect(await receivedProblem(res)).toMatchObject({ status: 400 });
    });
  });

  describe('limite de débit', () => {
    it('partage le budget des changements de visibilité : 10 changements puis une copie → 429', async () => {
      const statuses = [];
      for (let index = 0; index < 10; index++) {
        const res = await ana.request(
          `${recipePath(tarte)}/visibility`,
          withIp(jsonRequest('PUT', PUBLIC), '203.0.113.7'),
        );
        statuses.push(res.status);
      }

      const blocked = await copy(ana, tarte, { groupId: martin }, '203.0.113.7');
      const otherIp = await copy(ana, tarte, { groupId: martin }, '198.51.100.9');

      expect(statuses).toEqual(Array<number>(10).fill(200));
      expect(blocked.headers.get('ratelimit-limit')).toBe('10');
      expect(blocked.headers.get('retry-after')).toBe('30');
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect(otherIp.status).toBe(201);
    });

    it('compte chaque copie dans ce budget : 10 copies puis un changement de visibilité → 429, les écritures restant permises', async () => {
      const quiche = await created(
        ana,
        aCreateRecipeInput({ title: 'Quiche', imageUrl: UNSPLASH }),
      );
      const statuses = [];
      for (let index = 0; index < 10; index++) {
        statuses.push((await copy(ana, quiche, { groupId: martin }, '203.0.113.8')).status);
      }

      const blocked = await ana.request(
        `${recipePath(quiche)}/visibility`,
        withIp(jsonRequest('PUT', PUBLIC), '203.0.113.8'),
      );
      const edit = await ana.request(
        recipePath(quiche),
        withIp(jsonRequest('PUT', { title: 'Quiche lorraine' }), '203.0.113.8'),
      );

      expect(statuses).toEqual(Array<number>(10).fill(201));
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect(edit.status).toBe(200);
    });
  });
  describe('copie d’une recette de démonstration', () => {
    const demoPath = recipePath(DEMO_RECIPE.id);

    const demoAsVisitor = async (): Promise<unknown> => {
      const res = await scene.app.request(demoPath);
      assert(res.status === 200, `démonstration illisible (${String(res.status)})`);
      return res.json();
    };

    it('201 : Cléo copie la démonstration dans son groupe, copie à son nom, photo reprise sans stockage', async () => {
      const demo = await ficheOf(cleo, DEMO_RECIPE.id);
      const shownBefore = await demoAsVisitor();
      const operations = photos.storage.operations.length;

      const res = await copy(cleo, DEMO_RECIPE.id, { groupId: martin });

      expect(res.status).toBe(201);
      const body: unknown = await res.json();
      const duplicate = RecipeSchema.parse(body);
      expect(body).toMatchObject({
        title: DEMO_RECIPE.title,
        imageUrl: DEMO_RECIPE.imageUrl,
        canEdit: true,
        canCopy: false,
        hiddenAt: null,
        visibility: { kind: 'group', groupId: martin, groupName: MARTIN_NAME },
      });
      expect(duplicate).toEqual({
        ...demo,
        id: duplicate.id,
        createdAt: duplicate.createdAt,
        canEdit: true,
        canCopy: false,
        visibility: duplicate.visibility,
      });
      expect(body).toEqual(await (await cleo.request(recipePath(duplicate.id))).json());
      expect(await myRecipeIds(cleo)).toEqual([duplicate.id]);
      expect(await groupPageIds(ana)).toEqual(sorted([duplicate.id, groupRecipe]));
      expect(await demoAsVisitor()).toEqual(shownBefore);
      expect(photos.storage.operations.slice(operations)).toEqual([]);
    });

    it('201 : l’admin copie la démonstration dans un groupe dont elle est membre', async () => {
      await joinWith(admin, await issueLink(ana, martin));

      const res = await copy(admin, DEMO_RECIPE.id, { groupId: martin });

      expect(res.status).toBe(201);
      expect(await res.json()).toMatchObject({
        title: DEMO_RECIPE.title,
        canEdit: true,
        visibility: { kind: 'group', groupId: martin, groupName: MARTIN_NAME },
      });
    });

    it('répond le même 422 GROUP_UNAVAILABLE à Bob et à l’admin, qui ne sont pas membres du groupe visé, sans rien créer', async () => {
      const before = await footprint();

      const byBob = await copy(bob, DEMO_RECIPE.id, { groupId: martin });
      const byAdmin = await copy(admin, DEMO_RECIPE.id, { groupId: martin });

      const unavailable = {
        type: 'about:blank',
        title: 'Groupe indisponible',
        status: 422,
        code: 'GROUP_UNAVAILABLE',
      };
      expect([byBob.status, await byBob.json()]).toEqual([422, unavailable]);
      expect([byAdmin.status, await byAdmin.json()]).toEqual([422, unavailable]);
      expect([await myRecipeIds(bob), await myRecipeIds(admin)]).toEqual([[], []]);
      expect(await footprint()).toEqual(before);
    });

    it('refuse 401 au visiteur', async () => {
      const res = await scene.app.request(
        copiesPath(DEMO_RECIPE.id),
        browserRequest(jsonRequest('POST', { groupId: martin })),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
    });

    it('répond à Cléo, pour une démonstration masquée, le 404 d’une recette inconnue', async () => {
      await hideRecipe(admin, DEMO_RECIPE.id);

      const res = await copy(cleo, DEMO_RECIPE.id, { groupId: martin });
      const unknown = await copy(cleo, 'recette-inconnue', { groupId: martin });

      expect(res.status).toBe(404);
      expect(await res.text()).toBe(await unknown.text());
    });

    it('refuse 409 RECIPE_HIDDEN à l’admin, qui lit la démonstration masquée', async () => {
      await hideRecipe(admin, DEMO_RECIPE.id);
      await joinWith(admin, await issueLink(ana, martin));

      const res = await copy(admin, DEMO_RECIPE.id, { groupId: martin });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'RECIPE_HIDDEN'));
    });

    it.each([
      ['la modifier', () => jsonRequest('PUT', { title: 'Démonstration détournée' }), ''],
      ['la supprimer', () => ({ method: 'DELETE' }), ''],
      [
        'en changer la visibilité',
        () => jsonRequest('PUT', { kind: 'group', groupId: martin }),
        '/visibility',
      ],
    ])('laisse refusé à Cléo (403) de %s', async (_case, init, suffix) => {
      const res = await cleo.request(`${demoPath}${suffix}`, init());

      expect(await receivedProblem(res)).toEqual(problemResponse(403));
    });

    it('laisse la démonstration servie à l’identique quand Cléo supprime sa copie, sans rien supprimer du stockage', async () => {
      const duplicate = await copiedFrom(await copy(cleo, DEMO_RECIPE.id, { groupId: martin }));
      const shownBefore = await demoAsVisitor();
      const operations = photos.storage.operations.length;

      const res = await cleo.request(recipePath(duplicate.id), { method: 'DELETE' });

      expect(res.status).toBe(200);
      expect(await statusFor(cleo, duplicate.id)).toBe(404);
      expect(await demoAsVisitor()).toEqual(shownBefore);
      expect(photos.storage.operations.slice(operations)).toEqual([]);
    });

    it('laisse la copie de Cléo intacte quand l’admin supprime la démonstration', async () => {
      const duplicate = await copiedFrom(await copy(cleo, DEMO_RECIPE.id, { groupId: martin }));
      const copyBefore = await ficheOf(cleo, duplicate.id);
      const operations = photos.storage.operations.length;

      const res = await admin.request(adminRecipePath(DEMO_RECIPE.id), { method: 'DELETE' });

      expect(res.status).toBe(204);
      expect(await statusFor(null, DEMO_RECIPE.id)).toBe(404);
      expect(await ficheOf(cleo, duplicate.id)).toEqual(copyBefore);
      expect(photos.storage.operations.slice(operations)).toEqual([]);
    });

    it('rend privée à Cléo sa copie quand elle quitte le groupe', async () => {
      const duplicate = await copiedFrom(await copy(cleo, DEMO_RECIPE.id, { groupId: martin }));

      const left = await cleo.request(`${groupPath(martin)}/membership`, { method: 'DELETE' });

      expect(left.status).toBe(200);
      expect(await ficheOf(cleo, duplicate.id)).toMatchObject({
        canEdit: true,
        visibility: PRIVATE,
      });
      expect(await statusFor(ana, duplicate.id)).toBe(404);
    });
  });
});

describe('POST /api/recipes/:id/copies sans stockage de photos configuré', () => {
  let scene: GroupRecipesScene;

  afterEach(async () => {
    await scene.dispose();
  });

  it('reprend l’adresse de la photo telle quelle', async () => {
    scene = await groupRecipesScene(clock);
    const ana = await openSession(scene);
    const martin = await createGroup(ana, aCreateGroupInput({ name: MARTIN_NAME }));
    const imageUrl = `${TEST_PHOTOS_BASE_URL}/recipes/00000000-0000-4000-8000-000000000042.webp`;
    const tarte = await scene.recipes.create(
      aCreateRecipeInput({ imageUrl }),
      UserIdSchema.parse(ana.userId),
    );

    const res = await copy(ana, tarte.id, { groupId: martin });

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      imageUrl,
      visibility: { kind: 'group', groupId: martin, groupName: MARTIN_NAME },
    });
  });
});
