import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { assert, expect } from 'vitest';
import { z } from 'zod';
import type { CreateGroupInput } from '../../src/app/core/models/group.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import { users } from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import type { Transact } from '../db/transactions.js';
import type { GroupMemberIdentity, GroupStore } from '../groups/group-store.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';
import { pgliteHarness } from './auth-spec-harness.js';
import { aCreateGroupInput } from './group-builder.js';
import type { TestSession } from './session.js';
import { buildTestApp, type TestApp } from './test-app.js';

export interface GroupScene extends TestApp {
  readonly db: AppDatabase;
  readonly groups: GroupStore;
  readonly dispose: () => Promise<void>;
}

/** Store des groupes et authentification sur la même base : les adhésions visent de vrais comptes. */
export async function groupScene(clock: Clock): Promise<GroupScene> {
  const harness = await pgliteHarness();
  assert(harness.database.kind === 'drizzle', 'base Drizzle attendue');
  const { db } = harness.database;
  const groups = createDrizzleGroupStore(db, (work) => db.transaction(work));
  const testApp = buildTestApp({ clock, groups }, { database: harness.database });
  return { ...testApp, db, groups, dispose: harness.dispose };
}

export interface GroupRecipesScene extends GroupScene {
  readonly recipes: RecipeStore;
  /** Instructions SQL émises depuis la dernière remise à zéro (`statements.length = 0`). */
  readonly statements: string[];
}

/** Recettes, retours, groupes, messages et authentification sur la même base, sous une même transaction. */
export async function groupRecipesScene(
  clock: Clock,
  { photos }: { readonly photos?: PhotoLibrary } = {},
): Promise<GroupRecipesScene> {
  const statements: string[] = [];
  const harness = await pgliteHarness({ statements });
  assert(harness.database.kind === 'drizzle', 'base Drizzle attendue');
  const { db } = harness.database;
  await seedRecipes(db, INITIAL_RECIPES);
  const transact: Transact = (work) => db.transaction(work);
  const groups = createDrizzleGroupStore(db, transact);
  const recipes = createDrizzleStore(db, transact);
  const testApp = buildTestApp(
    {
      clock,
      photos,
      groups,
      store: recipes,
      favorites: createDrizzleFavoriteStore(db),
      votes: createDrizzleVoteStore(db),
      comments: createDrizzleCommentStore(db),
      messages: createDrizzleMessageStore(db),
    },
    { database: harness.database },
  );
  return { ...testApp, db, groups, recipes, statements, dispose: harness.dispose };
}

/** État que laisse le départ de son autrice : la recette n'est plus lisible que d'elle. */
export async function markPrivate(db: AppDatabase, recipeId: string): Promise<void> {
  await db.execute(
    sql`UPDATE recipes SET visibility = 'private', group_id = NULL WHERE id = ${recipeId}`,
  );
}

export const groupsPath = '/api/groups';

export const groupPath = (id: string) => `/api/groups/${encodeURIComponent(id)}`;

export const groupRecipesPath = (id: string, query = '') =>
  `${groupPath(id)}/recipes${query === '' ? '' : `?${query}`}`;

export const invitationPath = (groupId: string) => `${groupPath(groupId)}/invitation`;

export const invitationPreviewPath = '/api/invitations/preview';

export const invitationAcceptPath = '/api/invitations/accept';

export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const ProblemSchema = z.object({
  type: z.string(),
  status: z.number(),
  code: z.string().optional(),
});

export const mediaTypeOf = (res: Response) =>
  res.headers.get('content-type')?.split(';')[0] ?? null;

export async function received(res: Response) {
  const body: unknown = await res.json();
  return { status: res.status, mediaType: mediaTypeOf(res), body };
}

export async function receivedProblem(res: Response) {
  const body: unknown = await res.json();
  const parsed = ProblemSchema.safeParse(body);
  return { status: res.status, mediaType: mediaTypeOf(res), body: parsed.data ?? body };
}

export const problemResponse = (status: number, code?: string) => ({
  status,
  mediaType: 'application/problem+json',
  body: { type: 'about:blank', status, ...(code === undefined ? {} : { code }) },
});

export async function createGroup(
  session: TestSession,
  input: CreateGroupInput = aCreateGroupInput(),
): Promise<string> {
  const res = await session.request(groupsPath, jsonRequest('POST', input));
  assert(res.status === 201, `création de groupe refusée (${String(res.status)})`);
  const body: unknown = await res.json();
  assert(
    typeof body === 'object' && body !== null && 'id' in body && typeof body.id === 'string',
    'identifiant de groupe attendu',
  );
  return body.id;
}

/** Empreinte attendue en base : SHA-256 du jeton, encodée en base64url. */
export const fingerprintOf = (token: string) =>
  createHash('sha256').update(token).digest('base64url');

/** Rend le jeton brut, que seule la réponse d'émission contient. */
export async function issueLink(
  session: TestSession,
  groupId: string,
  durationDays = 7,
): Promise<string> {
  const res = await session.request(invitationPath(groupId), jsonRequest('PUT', { durationDays }));
  assert(res.status === 200, `émission de lien refusée (${String(res.status)})`);
  return z.object({ token: z.string() }).parse(await res.json()).token;
}

export async function joinWith(session: TestSession, token: string): Promise<string> {
  const res = await session.request(invitationAcceptPath, jsonRequest('POST', { token }));
  assert(res.status === 200, `adhésion refusée (${String(res.status)})`);
  return z.object({ groupId: z.string() }).parse(await res.json()).groupId;
}

/** Comptes créés en base sans session : seul le nombre de membres compte pour ces scènes. */
export async function addMembers(
  scene: GroupScene,
  token: string,
  count: number,
  at: Date,
): Promise<void> {
  const crowd: GroupMemberIdentity[] = Array.from({ length: count }, (_, index) => ({
    id: UserIdSchema.parse(`user-crowd-${String(index + 1)}`),
    name: `Membre ${String(index + 1)}`,
  }));
  await scene.db
    .insert(users)
    .values(crowd.map(({ id, name }) => ({ id, name, email: `${id}@famille.example` })));
  for (const member of crowd) {
    const outcome = await scene.groups.join(fingerprintOf(token), member, at);
    expect(outcome.kind).toBe('joined');
  }
}
