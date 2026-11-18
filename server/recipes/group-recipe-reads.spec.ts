import { afterAll, assert, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Clock } from '../rate-limit.js';
import { anAdminUser, openAdminSession } from '../testing/admin.js';
import {
  createGroup,
  type GroupScene,
  groupRecipesScene,
  issueLink,
  joinWith,
  jsonRequest,
  markPrivate,
} from '../testing/groups.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';

const GROUP_NAME = 'Famille Martin';
const SECRET_COMMENT = 'Recette de mamie, ne pas diffuser.';
const T0 = Date.UTC(2026, 10, 14, 9, 0, 0);

const READERS = ['le visiteur', 'Bob', 'Ève', 'Cléo', 'Ana', 'Admin', 'Admin Martin'] as const;
type Reader = (typeof READERS)[number];
type SignedInReader = Exclude<Reader, 'le visiteur'>;

const TARGETS = ['de groupe', 'privée'] as const;
type Target = (typeof TARGETS)[number];

interface Access {
  readonly byId: readonly Reader[];
  readonly inList: readonly Reader[];
  readonly commentAuthor: SignedInReader;
}

/** Bob est membre d'un autre groupe ; Ève a quitté « Famille Martin » ; Admin n'est membre de rien. */
const ACCESS: Record<Target, Access> = {
  'de groupe': {
    byId: ['Cléo', 'Ana', 'Admin', 'Admin Martin'],
    inList: ['Cléo', 'Ana', 'Admin Martin'],
    commentAuthor: 'Cléo',
  },
  privée: {
    byId: ['Ana', 'Admin', 'Admin Martin'],
    inList: ['Ana'],
    commentAuthor: 'Ana',
  },
};

const TITLES: Record<Target, string> = {
  'de groupe': 'Gratin secret des Martin',
  privée: 'Carnet privé d’Ana',
};

const QUERIES: Record<Target, string> = { 'de groupe': 'secret', privée: 'carnet' };

const MARTIN_MEMBERS: readonly Reader[] = ['Ana', 'Cléo', 'Admin Martin'];

interface TargetWorld {
  readonly target: Target;
  readonly recipeId: string;
  readonly commentId: string;
  readonly groupId: string;
  readonly send: (reader: Reader, path: string, init?: RequestInit) => Promise<Response>;
}

interface Expectation {
  readonly status: number;
  readonly listed?: boolean;
}

interface Probe {
  readonly route: string;
  readonly applies: (reader: Reader, target: Target) => boolean;
  readonly expected: (reader: Reader, target: Target) => Expectation;
  readonly request: (world: TargetWorld, reader: Reader) => Promise<Response>;
  readonly listedIds?: (body: unknown) => readonly string[];
}

const canRead = (reader: Reader, target: Target) => ACCESS[target].byId.includes(reader);
const lists = (reader: Reader, target: Target) => ACCESS[target].inList.includes(reader);
const isAdmin = (reader: Reader) => reader === 'Admin' || reader === 'Admin Martin';
const everyone = () => true;

const readStatus = (reader: Reader, target: Target, allowed: number): Expectation => ({
  status: canRead(reader, target) ? allowed : 404,
});

const signedInStatus = (
  reader: Reader,
  target: Target,
  whenReadable: (reader: SignedInReader) => number,
): Expectation => {
  if (reader === 'le visiteur') return { status: 401 };
  return { status: canRead(reader, target) ? whenReadable(reader) : 404 };
};

const recipePath = (world: TargetWorld) => `/api/recipes/${world.recipeId}`;
const commentPath = (world: TargetWorld) => `/api/comments/${world.commentId}`;

const CatalogueSchema = z.array(z.object({ id: z.string() }));
const RecipeIdsSchema = z.object({ recipeIds: z.array(z.string()) });
const MyRecipesSchema = z.object({ recipes: z.array(z.object({ id: z.string() })) });
const GroupPageSchema = z.object({ items: z.array(z.object({ id: z.string() })) });

const catalogueIds = (body: unknown) => CatalogueSchema.parse(body).map((recipe) => recipe.id);
const favoriteIds = (body: unknown) => RecipeIdsSchema.parse(body).recipeIds;

const adminRoute = (
  route: string,
  request: (world: TargetWorld, reader: Reader) => Promise<Response>,
): Probe => ({
  route,
  applies: (reader) => !isAdmin(reader),
  expected: (reader) => ({ status: reader === 'le visiteur' ? 401 : 403 }),
  request,
});

const PROBES: readonly Probe[] = [
  {
    route: 'GET /api/recipes',
    applies: everyone,
    expected: (reader, target) => ({ status: 200, listed: lists(reader, target) }),
    request: (world, reader) => world.send(reader, '/api/recipes'),
    listedIds: catalogueIds,
  },
  {
    route: 'GET /api/recipes',
    applies: everyone,
    expected: (reader, target) => ({ status: 200, listed: lists(reader, target) }),
    request: (world, reader) => world.send(reader, `/api/recipes?q=${QUERIES[world.target]}`),
    listedIds: catalogueIds,
  },
  {
    route: 'GET /api/recipes/:id',
    applies: everyone,
    expected: (reader, target) => readStatus(reader, target, 200),
    request: (world, reader) => world.send(reader, recipePath(world)),
  },
  {
    route: 'PUT /api/recipes/:id',
    applies: everyone,
    expected: (reader, target) => signedInStatus(reader, target, (r) => (r === 'Ana' ? 200 : 403)),
    request: (world, reader) =>
      world.send(reader, recipePath(world), jsonRequest('PUT', { title: TITLES[world.target] })),
  },
  {
    route: 'DELETE /api/recipes/:id',
    applies: (reader) => reader !== 'Ana',
    expected: (reader, target) => signedInStatus(reader, target, () => 403),
    request: (world, reader) => world.send(reader, recipePath(world), { method: 'DELETE' }),
  },
  {
    route: 'PUT /api/recipes/:id/visibility',
    applies: (reader) => reader !== 'Ana',
    expected: (reader, target) => signedInStatus(reader, target, () => 403),
    request: (world, reader) =>
      world.send(reader, `${recipePath(world)}/visibility`, jsonRequest('PUT', { kind: 'public' })),
  },
  {
    route: 'POST /api/recipes/:id/copies',
    applies: everyone,
    expected: (reader, target) => signedInStatus(reader, target, (r) => (r === 'Ana' ? 409 : 403)),
    request: (world, reader) =>
      world.send(
        reader,
        `${recipePath(world)}/copies`,
        jsonRequest('POST', { groupId: world.groupId }),
      ),
  },
  {
    route: 'GET /api/recipes/:id/comments',
    applies: everyone,
    expected: (reader, target) => readStatus(reader, target, 200),
    request: (world, reader) => world.send(reader, `${recipePath(world)}/comments`),
  },
  {
    route: 'POST /api/recipes/:id/comments',
    applies: everyone,
    expected: (reader, target) => signedInStatus(reader, target, () => 201),
    request: (world, reader) =>
      world.send(
        reader,
        `${recipePath(world)}/comments`,
        jsonRequest('POST', { kind: 'avis', body: 'Très bon.' }),
      ),
  },
  {
    route: 'PATCH /api/comments/:id',
    applies: everyone,
    expected: (reader, target) =>
      signedInStatus(reader, target, (r) => (r === ACCESS[target].commentAuthor ? 200 : 403)),
    request: (world, reader) =>
      world.send(reader, commentPath(world), jsonRequest('PATCH', { body: SECRET_COMMENT })),
  },
  {
    route: 'DELETE /api/comments/:id',
    applies: (reader, target) => reader !== 'Ana' && reader !== ACCESS[target].commentAuthor,
    expected: (reader, target) => signedInStatus(reader, target, () => 403),
    request: (world, reader) => world.send(reader, commentPath(world), { method: 'DELETE' }),
  },
  {
    route: 'GET /api/recipes/:id/votes',
    applies: everyone,
    expected: (reader, target) => readStatus(reader, target, 200),
    request: (world, reader) => world.send(reader, `${recipePath(world)}/votes`),
  },
  {
    route: 'PUT /api/recipes/:id/vote',
    applies: everyone,
    expected: (reader, target) => signedInStatus(reader, target, () => 200),
    request: (world, reader) =>
      world.send(reader, `${recipePath(world)}/vote`, jsonRequest('PUT', { value: 1 })),
  },
  {
    route: 'DELETE /api/recipes/:id/vote',
    applies: everyone,
    expected: (reader, target) => signedInStatus(reader, target, () => 200),
    request: (world, reader) =>
      world.send(reader, `${recipePath(world)}/vote`, { method: 'DELETE' }),
  },
  {
    route: 'GET /api/me/favorites',
    applies: everyone,
    expected: (reader, target) =>
      reader === 'le visiteur' ? { status: 401 } : { status: 200, listed: lists(reader, target) },
    request: (world, reader) => world.send(reader, '/api/me/favorites'),
    listedIds: favoriteIds,
  },
  {
    route: 'PUT /api/me/favorites/:id',
    applies: everyone,
    expected: (reader, target) => signedInStatus(reader, target, () => 204),
    request: (world, reader) =>
      world.send(reader, `/api/me/favorites/${world.recipeId}`, { method: 'PUT' }),
  },
  {
    route: 'POST /api/me/favorites/merge',
    applies: everyone,
    expected: (reader, target) =>
      reader === 'le visiteur' ? { status: 401 } : { status: 200, listed: lists(reader, target) },
    request: (world, reader) =>
      world.send(
        reader,
        '/api/me/favorites/merge',
        jsonRequest('POST', { recipeIds: [world.recipeId] }),
      ),
    listedIds: favoriteIds,
  },
  {
    route: 'GET /api/groups/:id/recipes',
    applies: everyone,
    expected: (reader, target) => {
      if (reader === 'le visiteur') return { status: 401 };
      if (!MARTIN_MEMBERS.includes(reader)) return { status: 404 };
      return { status: 200, listed: target === 'de groupe' && lists(reader, target) };
    },
    request: (world, reader) => world.send(reader, `/api/groups/${world.groupId}/recipes`),
    listedIds: (body) => GroupPageSchema.parse(body).items.map((recipe) => recipe.id),
  },
  {
    route: 'GET /api/me/recipes',
    applies: everyone,
    expected: (reader) =>
      reader === 'le visiteur' ? { status: 401 } : { status: 200, listed: reader === 'Ana' },
    request: (world, reader) => world.send(reader, '/api/me/recipes'),
    listedIds: (body) => MyRecipesSchema.parse(body).recipes.map((recipe) => recipe.id),
  },
  adminRoute('PUT /api/admin/recipes/:id/hidden', (world, reader) =>
    world.send(reader, `/api/admin/recipes/${world.recipeId}/hidden`, { method: 'PUT' }),
  ),
  adminRoute('DELETE /api/admin/recipes/:id/hidden', (world, reader) =>
    world.send(reader, `/api/admin/recipes/${world.recipeId}/hidden`, { method: 'DELETE' }),
  ),
  adminRoute('PUT /api/admin/recipes/:id', (world, reader) =>
    world.send(
      reader,
      `/api/admin/recipes/${world.recipeId}`,
      jsonRequest('PUT', { title: TITLES[world.target] }),
    ),
  ),
  adminRoute('DELETE /api/admin/recipes/:id', (world, reader) =>
    world.send(reader, `/api/admin/recipes/${world.recipeId}`, { method: 'DELETE' }),
  ),
  adminRoute('GET /api/admin/hidden', (world, reader) => world.send(reader, '/api/admin/hidden')),
  adminRoute('PUT /api/admin/comments/:id/hidden', (world, reader) =>
    world.send(reader, `/api/admin/comments/${world.commentId}/hidden`, { method: 'PUT' }),
  ),
  adminRoute('DELETE /api/admin/comments/:id/hidden', (world, reader) =>
    world.send(reader, `/api/admin/comments/${world.commentId}/hidden`, { method: 'DELETE' }),
  ),
  adminRoute('DELETE /api/admin/comments/:id', (world, reader) =>
    world.send(reader, `/api/admin/comments/${world.commentId}`, { method: 'DELETE' }),
  ),
];

const casesFor = (target: Target) =>
  PROBES.flatMap((probe) =>
    READERS.filter((reader) => probe.applies(reader, target)).map((reader) => ({
      route: probe.route,
      reader,
      expected: probe.expected(reader, target),
      probe,
    })),
  );

type Inventoried =
  | { readonly line: number; readonly swept: true }
  | { readonly line: number; readonly swept: false; readonly reason: string };

/** Toute route qui lit une recette, un commentaire, un vote ou un favori : balayée, ou pourquoi non. */
const RECIPE_READ_ROUTES: Record<string, Inventoried> = {
  'GET /api/recipes': { line: 1, swept: true },
  'GET /api/recipes/:id': { line: 2, swept: true },
  'PUT /api/recipes/:id': { line: 3, swept: true },
  'DELETE /api/recipes/:id': { line: 3, swept: true },
  'PUT /api/recipes/:id/visibility': { line: 3, swept: true },
  'POST /api/recipes/:id/copies': { line: 3, swept: true },
  'GET /api/recipes/:id/comments': { line: 4, swept: true },
  'POST /api/recipes/:id/comments': { line: 5, swept: true },
  'PATCH /api/comments/:id': { line: 6, swept: true },
  'DELETE /api/comments/:id': { line: 6, swept: true },
  'GET /api/recipes/:id/votes': { line: 7, swept: true },
  'PUT /api/recipes/:id/vote': { line: 7, swept: true },
  'DELETE /api/recipes/:id/vote': { line: 7, swept: true },
  'GET /api/me/favorites': { line: 8, swept: true },
  'PUT /api/me/favorites/:id': { line: 8, swept: true },
  'POST /api/me/favorites/merge': { line: 8, swept: true },
  'GET /api/groups/:id/recipes': { line: 9, swept: true },
  'GET /api/me/recipes': { line: 10, swept: true },
  'PUT /api/admin/recipes/:id/hidden': { line: 11, swept: true },
  'DELETE /api/admin/recipes/:id/hidden': { line: 11, swept: true },
  'PUT /api/admin/recipes/:id': { line: 11, swept: true },
  'DELETE /api/admin/recipes/:id': { line: 11, swept: true },
  'GET /api/admin/hidden': { line: 11, swept: true },
  'PUT /api/admin/comments/:id/hidden': { line: 11, swept: true },
  'DELETE /api/admin/comments/:id/hidden': { line: 11, swept: true },
  'DELETE /api/admin/comments/:id': { line: 11, swept: true },
  'DELETE /api/me/favorites/:id': {
    line: 12,
    swept: false,
    reason: 'aucune lecture : 204 constant',
  },
  'POST /api/recipes': {
    line: 0,
    swept: false,
    reason: 'création : group-recipe-creation.spec.ts',
  },
  'POST /api/recipes/import-url': {
    line: 0,
    swept: false,
    reason: 'page externe, aucune recette stockée',
  },
  'GET /photos/:folder/:file': {
    line: 13,
    swept: false,
    reason: 'non filtrée : adresse R2 non devinable',
  },
  'GET /api/conversations/:id/messages': {
    line: 14,
    swept: false,
    reason: 'citations : messages/message-citations.spec.ts',
  },
  'POST /api/conversations/:id/messages': {
    line: 14,
    swept: false,
    reason: 'citations : messages/message-citations.spec.ts',
  },
};

const READS_RECIPES =
  /^\/(photos\/|api\/(recipes|comments|me\/(favorites|recipes)|admin\/(recipes|comments|hidden)|groups\/:id\/recipes|conversations\/:id\/messages$))/;

const sorted = (values: Iterable<string>) => [...values].sort((a, b) => a.localeCompare(b));

describe('Inventaire des lectures de recettes', () => {
  it('déclare dans l’inventaire chaque route de l’application qui lit une recette', () => {
    const { app } = buildTestApp();

    const reading = app.routes
      .filter((route) => route.method !== 'ALL' && READS_RECIPES.test(route.path))
      .map((route) => `${route.method} ${route.path}`);

    expect(sorted(new Set(reading))).toEqual(sorted(Object.keys(RECIPE_READ_ROUTES)));
  });

  it('balaie chaque route déclarée balayée', () => {
    const sweptRoutes = Object.entries(RECIPE_READ_ROUTES)
      .filter(([, { swept }]) => swept)
      .map(([route]) => route);

    expect(sorted(new Set(PROBES.map((probe) => probe.route)))).toEqual(sorted(sweptRoutes));
  });
});

async function openWorld(target: Target): Promise<{ scene: GroupScene; world: TargetWorld }> {
  const scene = await groupRecipesScene({ now: () => T0 } satisfies Clock);
  const person = (name: string, email: string) => openSession(scene, aTestUser({ name, email }));
  const sessions: Record<SignedInReader, TestSession> = {
    Ana: await openSession(scene),
    Bob: await person('Bob', 'bob@famille.example'),
    Ève: await person('Ève', 'eve@famille.example'),
    Cléo: await person('Cléo', 'cleo@famille.example'),
    Admin: await openAdminSession(scene),
    'Admin Martin': await openAdminSession(
      scene,
      anAdminUser({ name: 'Admin Martin', email: 'admin.martin@famille.example' }),
    ),
  };
  const groupId = await createGroup(sessions.Ana, aCreateGroupInput({ name: GROUP_NAME }));
  await createGroup(sessions.Bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
  const token = await issueLink(sessions.Ana, groupId);
  for (const member of ['Cléo', 'Ève', 'Admin Martin'] as const) {
    await joinWith(sessions[member], token);
  }

  let requestCount = 0;
  const send = async (reader: Reader, path: string, init: RequestInit = {}) => {
    requestCount += 1;
    const headers = new Headers(init.headers);
    headers.set(
      'x-forwarded-for',
      `10.14.${String(requestCount >> 8)}.${String(requestCount & 255)}`,
    );
    const request = { ...init, headers };
    return reader === 'le visiteur'
      ? await scene.app.request(path, browserRequest(request))
      : await sessions[reader].request(path, request);
  };

  const created = await send(
    'Ana',
    '/api/recipes',
    jsonRequest('POST', {
      ...aCreateRecipeInput({ title: TITLES[target] }),
      ...(target === 'de groupe' ? { visibleTo: { kind: 'group', groupId } } : {}),
    }),
  );
  assert(created.status === 201, `création de la recette ${target} refusée`);
  const recipeId = z.object({ id: z.string() }).parse(await created.json()).id;
  if (target === 'privée') await markPrivate(scene.db, recipeId);

  const commented = await send(
    ACCESS[target].commentAuthor,
    `/api/recipes/${recipeId}/comments`,
    jsonRequest('POST', { kind: 'avis', body: SECRET_COMMENT }),
  );
  assert(commented.status === 201, `commentaire sur la recette ${target} refusé`);
  const commentId = z.object({ id: z.string() }).parse(await commented.json()).id;

  for (const reader of ['Ana', 'Cléo', 'Ève', 'Admin', 'Admin Martin'] as const) {
    await send(reader, `/api/me/favorites/${recipeId}`, { method: 'PUT' });
  }
  const left = await send('Ève', `/api/groups/${groupId}/membership`, { method: 'DELETE' });
  assert(left.status === 200, 'départ d’Ève refusé');

  return { scene, world: { target, recipeId, commentId, groupId, send } };
}

describe.each(TARGETS)('Balayage des lectures — recette %s', (target) => {
  let scene: GroupScene | undefined;
  let world: TargetWorld;
  const secrets = [TITLES[target], GROUP_NAME, SECRET_COMMENT];

  beforeAll(async () => {
    ({ scene, world } = await openWorld(target));
  }, 120_000);

  afterAll(async () => {
    await scene?.dispose();
  });

  it.each(casesFor(target))(
    '$route par $reader : $expected.status',
    async ({ reader, expected, probe }) => {
      const res = await probe.request(world, reader);
      const text = await res.text();

      expect(res.status).toBe(expected.status);
      if (probe.listedIds !== undefined && expected.listed !== undefined) {
        const ids = probe.listedIds(JSON.parse(text));
        expect(ids.includes(world.recipeId)).toBe(expected.listed);
      }
      const revealed = res.ok && expected.listed !== false;
      if (!revealed) {
        for (const secret of secrets) expect(text).not.toContain(secret);
      }
    },
  );

  it.each(ACCESS[target].byId)(
    'rend la fiche avec son audience à %s, qui la voit par identifiant',
    async (reader) => {
      const res = await world.send(reader, recipePath(world));

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        id: world.recipeId,
        visibility:
          target === 'de groupe'
            ? { kind: 'group', groupId: world.groupId, groupName: GROUP_NAME }
            : { kind: 'private' },
      });
    },
  );

  it('rend la recette avec son audience dans « Mes recettes » de son autrice', async () => {
    const res = await world.send('Ana', '/api/me/recipes');

    const mine = z
      .object({ recipes: z.array(z.looseObject({ id: z.string() })) })
      .parse(await res.json())
      .recipes.find((recipe) => recipe.id === world.recipeId);
    expect(mine).toMatchObject({
      visibility:
        target === 'de groupe'
          ? { kind: 'group', groupId: world.groupId, groupName: GROUP_NAME }
          : { kind: 'private' },
    });
  });

  it('cumule le masquage : la recette masquée sort de la vue des membres, pas de celle de l’autrice', async () => {
    const hidden = await world.send('Admin', `/api/admin/recipes/${world.recipeId}/hidden`, {
      method: 'PUT',
    });
    expect(hidden.status).toBe(200);
    try {
      expect((await world.send('Cléo', recipePath(world))).status).toBe(404);
      expect((await world.send('Admin Martin', recipePath(world))).status).toBe(200);
      expect((await world.send('Ana', recipePath(world))).status).toBe(200);
    } finally {
      const restored = await world.send('Admin', `/api/admin/recipes/${world.recipeId}/hidden`, {
        method: 'DELETE',
      });
      expect(restored.status).toBe(200);
    }
    expect((await world.send('Cléo', recipePath(world))).status).toBe(
      canRead('Cléo', target) ? 200 : 404,
    );
  });
});
