import { count, lt, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { AppDatabase } from './drizzle-store.js';
import { groupInvitations, sessions, verifications } from './schema.js';

/**
 * Une ligne expirée reste un jour : pendant ce délai, un lien périmé est encore reconnu comme tel
 * plutôt que pris pour un lien inconnu.
 */
export const EXPIRED_ROW_GRACE_MS = 86_400_000;

export interface ExpiredRowsReport {
  readonly sessions: number;
  readonly verifications: number;
  readonly groupInvitations: number;
}

async function purge(
  db: AppDatabase,
  table: PgTable,
  expiresAt: PgColumn,
  cutoff: Date,
): Promise<number> {
  const purged = db.$with('purged').as(
    db
      .delete(table)
      .where(lt(expiresAt, cutoff))
      .returning({ one: sql<number>`1`.as('one') }),
  );
  const [result] = await db.with(purged).select({ n: count() }).from(purged);
  return result?.n ?? 0;
}

/** Jetons de session, liens à usage unique et invitations périmés : inutilisables, mais rejouables s'ils fuient. */
export async function purgeExpiredRows(db: AppDatabase, now: Date): Promise<ExpiredRowsReport> {
  const cutoff = new Date(now.getTime() - EXPIRED_ROW_GRACE_MS);
  return {
    sessions: await purge(db, sessions, sessions.expiresAt, cutoff),
    verifications: await purge(db, verifications, verifications.expiresAt, cutoff),
    groupInvitations: await purge(db, groupInvitations, groupInvitations.expiresAt, cutoff),
  };
}
