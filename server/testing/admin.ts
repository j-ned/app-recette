import { eq } from 'drizzle-orm';
import { assert } from 'vitest';
import type { UserRole } from '../../src/app/core/models/user-role.model.js';
import { AccountIdSchema, type AdministeredAccount } from '../admin/account-administration.js';
import { assignRole } from '../admin/role-assignment.js';
import { UserIdSchema, type AdminViewer } from '../auth/auth-service.js';
import type { AppDatabase } from '../db/drizzle-store.js';
import { sessions, users } from '../db/schema.js';
import type { Clock } from '../rate-limit.js';
import { pgliteHarness } from './auth-spec-harness.js';
import {
  aTestUser,
  enableTwoFactorIn,
  openSession,
  type TestSession,
  type TestUser,
} from './session.js';
import { buildTestApp, type TestApp } from './test-app.js';

export interface AdminScene extends TestApp {
  readonly db: AppDatabase;
  readonly dispose: () => Promise<void>;
}

/** Application complète sur un Postgres migré : un admin n'existe qu'en base. */
export async function adminScene(clock?: Clock): Promise<AdminScene> {
  const harness = await pgliteHarness();
  assert(harness.database.kind === 'drizzle', 'base Drizzle attendue');
  const testApp = buildTestApp(clock === undefined ? {} : { clock }, {
    database: harness.database,
  });
  return { ...testApp, db: harness.database.db, dispose: harness.dispose };
}

export const anAdminUser = (overrides: Partial<TestUser> = {}): TestUser =>
  aTestUser({ name: 'Admin', email: 'admin@famille.example', ...overrides });

export async function promoteToAdmin(db: AppDatabase, email: string): Promise<void> {
  const outcome = await assignRole(db, { email, role: 'admin' });
  assert(outcome.kind === 'updated', `promotion de ${email} refusée (${outcome.kind})`);
}

export async function openAdminSession(
  scene: AdminScene,
  user: TestUser = anAdminUser(),
): Promise<TestSession> {
  const session = await openSession(scene, user);
  await promoteToAdmin(scene.db, session.email);
  // Sans second facteur, le rôle admin n'ouvre aucun privilège.
  return enableTwoFactorIn(scene, user, session);
}

export async function roleOf(db: AppDatabase, email: string): Promise<UserRole | undefined> {
  const [row] = await db.select({ role: users.role }).from(users).where(eq(users.email, email));
  return row?.role;
}

export interface SeededAccount {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly createdAt: Date;
  readonly role: UserRole;
  readonly banned: boolean;
  readonly banReason: string | null;
  readonly banExpires: Date | null;
  readonly twoFactorEnabled: boolean;
}

export const aSeededAccount = (overrides: Partial<SeededAccount> = {}): SeededAccount => ({
  id: 'user-ana',
  name: 'Ana',
  email: 'ana@famille.example',
  createdAt: new Date('2025-06-01T10:00:00.000Z'),
  role: 'user',
  banned: false,
  banReason: null,
  banExpires: null,
  twoFactorEnabled: false,
  ...overrides,
});

export const anAdministeredAccount = (
  overrides: Partial<SeededAccount> = {},
): AdministeredAccount => {
  const seeded = aSeededAccount(overrides);
  return { ...seeded, id: AccountIdSchema.parse(seeded.id) };
};

export const anAdminActor = ({ id = 'admin-1', name = 'Admin' } = {}): AdminViewer => ({
  kind: 'user',
  id: UserIdSchema.parse(id),
  name,
  role: 'admin',
  twoFactorEnabled: true,
});

/** Comptes posés en base sans passer par l'inscription : dates d'inscription maîtrisées. */
export async function insertAccounts(
  db: AppDatabase,
  accounts: readonly SeededAccount[],
): Promise<void> {
  await db.insert(users).values(
    accounts.map((account) => ({
      ...account,
      emailVerified: true,
      updatedAt: account.createdAt,
    })),
  );
}

export async function insertSessions(
  db: AppDatabase,
  userId: string,
  expiries: readonly Date[],
): Promise<void> {
  await db.insert(sessions).values(
    expiries.map((expiresAt, index) => ({
      id: `session-${userId}-${String(index)}`,
      token: `jeton-${userId}-${String(index)}`,
      expiresAt,
      userId,
    })),
  );
}
