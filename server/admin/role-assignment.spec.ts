import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppDatabase } from '../db/drizzle-store.js';
import * as schema from '../db/schema.js';
import { aSeededAccount, insertAccounts } from '../testing/admin.js';
import { migratedPglite } from '../testing/pglite.js';
import { assignRole } from './role-assignment.js';

const SEEDED_AT = new Date('2025-06-01T10:00:00.000Z');

describe('assignRole', () => {
  let client: PGlite;
  let db: AppDatabase;

  beforeEach(async () => {
    client = await migratedPglite();
    db = drizzle({ client, schema });
    await insertAccounts(db, [
      aSeededAccount({ id: 'user-ana', email: 'ana@famille.example', createdAt: SEEDED_AT }),
      aSeededAccount({
        id: 'user-bob',
        name: 'Bob',
        email: 'bob@famille.example',
        createdAt: SEEDED_AT,
      }),
      aSeededAccount({
        id: 'user-eve',
        name: 'Eve',
        email: 'eve@famille.example',
        createdAt: SEEDED_AT,
        role: 'admin',
      }),
    ]);
  });

  afterEach(async () => {
    await client.close();
  });

  const accounts = async () =>
    (
      await client.query<{ id: string; role: string; updated_at: Date }>(
        `SELECT id, role, updated_at FROM users ORDER BY id`,
      )
    ).rows;

  it('promeut admin le seul compte désigné par son email', async () => {
    const outcome = await assignRole(db, { email: 'ana@famille.example', role: 'admin' });

    expect(outcome).toEqual({ kind: 'updated', userId: 'user-ana' });
    const rows = await accounts();
    expect(rows.map(({ id, role }) => ({ id, role }))).toEqual([
      { id: 'user-ana', role: 'admin' },
      { id: 'user-bob', role: 'user' },
      { id: 'user-eve', role: 'admin' },
    ]);
    expect(rows[0]?.updated_at.getTime()).toBeGreaterThan(SEEDED_AT.getTime());
    expect(rows[1]?.updated_at).toEqual(SEEDED_AT);
  });

  it('rétrograde un admin en user', async () => {
    const outcome = await assignRole(db, { email: 'eve@famille.example', role: 'user' });

    expect(outcome).toEqual({ kind: 'updated', userId: 'user-eve' });
    expect((await accounts()).map(({ id, role }) => ({ id, role }))).toEqual([
      { id: 'user-ana', role: 'user' },
      { id: 'user-bob', role: 'user' },
      { id: 'user-eve', role: 'user' },
    ]);
  });

  it('rend unchanged sans écrire quand le rôle est déjà le bon', async () => {
    const outcome = await assignRole(db, { email: 'eve@famille.example', role: 'admin' });

    expect(outcome).toEqual({ kind: 'unchanged', userId: 'user-eve' });
    expect((await accounts()).find(({ id }) => id === 'user-eve')).toEqual({
      id: 'user-eve',
      role: 'admin',
      updated_at: SEEDED_AT,
    });
  });

  it('retrouve le compte quelle que soit la casse de l’email saisi', async () => {
    const outcome = await assignRole(db, { email: 'BOB@Famille.Example', role: 'admin' });

    expect(outcome).toEqual({ kind: 'updated', userId: 'user-bob' });
    expect((await accounts()).find(({ id }) => id === 'user-bob')?.role).toBe('admin');
  });

  it('rend not-found pour un email inconnu sans rien modifier', async () => {
    const before = await accounts();

    const outcome = await assignRole(db, { email: 'inconnu@famille.example', role: 'admin' });

    expect(outcome).toEqual({ kind: 'not-found' });
    expect(await accounts()).toEqual(before);
  });
});
