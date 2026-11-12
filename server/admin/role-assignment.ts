import { and, eq, ne, sql } from 'drizzle-orm';
import type { UserRole } from '../../src/app/core/models/user-role.model.js';
import type { AppDatabase } from '../db/drizzle-store.js';
import { users } from '../db/schema.js';
import { AccountIdSchema, type AccountId } from './account-administration.js';

type RoleAssignmentOutcome =
  | { readonly kind: 'updated'; readonly userId: AccountId }
  | { readonly kind: 'unchanged'; readonly userId: AccountId }
  | { readonly kind: 'not-found' };

/** Hors de l'API : seul le script d'exploitation change un rôle. */
export async function assignRole(
  db: AppDatabase,
  { email, role }: { readonly email: string; readonly role: UserRole },
): Promise<RoleAssignmentOutcome> {
  const sameEmail = eq(sql`lower(${users.email})`, email.trim().toLowerCase());
  const [updated] = await db
    .update(users)
    .set({ role, updatedAt: sql`now()` })
    .where(and(sameEmail, ne(users.role, role)))
    .returning({ id: users.id });
  if (updated) return { kind: 'updated', userId: AccountIdSchema.parse(updated.id) };
  const [existing] = await db.select({ id: users.id }).from(users).where(sameEmail);
  return existing
    ? { kind: 'unchanged', userId: AccountIdSchema.parse(existing.id) }
    : { kind: 'not-found' };
}
