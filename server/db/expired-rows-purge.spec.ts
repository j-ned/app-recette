import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migratedPglite } from '../testing/pglite.js';
import { EXPIRED_ROW_GRACE_MS, purgeExpiredRows } from './expired-rows-purge.js';
import * as schema from './schema.js';

// Loin de l'heure réelle : une purge qui lirait l'horloge système effacerait tout.
const NOW = new Date(Date.UTC(2031, 5, 15, 3, 0, 0));
const before = (ms: number) => new Date(NOW.getTime() - ms);
const LONG_EXPIRED = before(EXPIRED_ROW_GRACE_MS + 1);
const JUST_IN_GRACE = before(EXPIRED_ROW_GRACE_MS);
const STILL_VALID = new Date(NOW.getTime() + 60_000);
const TOKEN_HASH = 'a'.repeat(43);

describe('purgeExpiredRows — Postgres (Drizzle + migrations)', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    client = await migratedPglite();
    db = drizzle({ client, schema });
    await db
      .insert(schema.users)
      .values({ id: 'user-ana', name: 'Ana', email: 'ana@famille.example' });
  });

  afterEach(async () => {
    await client.close();
  });

  const session = (id: string, expiresAt: Date) => ({
    id,
    token: `jeton-${id}`,
    expiresAt,
    userId: 'user-ana',
  });
  const verification = (id: string, expiresAt: Date) => ({
    id,
    identifier: `reset-password:${id}`,
    value: 'user-ana',
    expiresAt,
  });
  const group = (id: string) => ({ id, name: `Groupe ${id}`, createdAt: before(0) });
  const invitation = (groupId: string, expiresAt: Date) => ({
    groupId,
    tokenHash: TOKEN_HASH.slice(0, 42) + groupId.slice(-1),
    expiresAt,
    createdAt: before(0),
  });

  const seed = async () => {
    await db
      .insert(schema.sessions)
      .values([
        session('s-ancienne', LONG_EXPIRED),
        session('s-limite', JUST_IN_GRACE),
        session('s-valide', STILL_VALID),
      ]);
    await db
      .insert(schema.verifications)
      .values([
        verification('v-ancienne', LONG_EXPIRED),
        verification('v-limite', JUST_IN_GRACE),
        verification('v-valide', STILL_VALID),
      ]);
    await db.insert(schema.groups).values([group('g1'), group('g2'), group('g3')]);
    await db
      .insert(schema.groupInvitations)
      .values([
        invitation('g1', LONG_EXPIRED),
        invitation('g2', JUST_IN_GRACE),
        invitation('g3', STILL_VALID),
      ]);
  };

  const remaining = async () => ({
    sessions: (await db.select({ id: schema.sessions.id }).from(schema.sessions))
      .map(({ id }) => id)
      .sort(),
    verifications: (await db.select({ id: schema.verifications.id }).from(schema.verifications))
      .map(({ id }) => id)
      .sort(),
    groupInvitations: (
      await db.select({ id: schema.groupInvitations.groupId }).from(schema.groupInvitations)
    )
      .map(({ id }) => id)
      .sort(),
  });

  it('efface sessions, vérifications et invitations expirées depuis plus d’un jour, et rend leur nombre', async () => {
    await seed();

    const report = await purgeExpiredRows(db, NOW);

    expect(report).toEqual({ sessions: 1, verifications: 1, groupInvitations: 1 });
    expect(await remaining()).toEqual({
      sessions: ['s-limite', 's-valide'],
      verifications: ['v-limite', 'v-valide'],
      groupInvitations: ['g2', 'g3'],
    });
  });

  it('garde les groupes et le compte : seules les lignes expirées partent', async () => {
    await seed();

    await purgeExpiredRows(db, NOW);

    expect(await db.select().from(schema.groups)).toHaveLength(3);
    expect(await db.select().from(schema.users)).toHaveLength(1);
  });

  it('rend des zéros quand rien n’a expiré', async () => {
    expect(await purgeExpiredRows(db, NOW)).toEqual({
      sessions: 0,
      verifications: 0,
      groupInvitations: 0,
    });
  });

  it('garde une ligne expirée pendant un jour', () => {
    expect(EXPIRED_ROW_GRACE_MS).toBe(86_400_000);
  });
});
