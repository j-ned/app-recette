import { assert } from 'vitest';
import type { CreateGroupInput } from '../../src/app/core/models/group.model.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import type { AppDatabase } from '../db/drizzle-store.js';
import type { GroupStore } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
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

export const groupsPath = '/api/groups';

export const groupPath = (id: string) => `/api/groups/${encodeURIComponent(id)}`;

export const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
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
