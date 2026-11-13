import type { AuthContext, Where } from 'better-auth';
import { z } from 'zod';
import { UserRoleSchema } from '../../src/app/core/models/user-role.model.js';
import {
  AccountIdSchema,
  type AccountAdministration,
  type AccountId,
  type AdministeredAccount,
} from '../admin/account-administration.js';

interface AdapterContext {
  readonly internalAdapter: Pick<
    AuthContext['internalAdapter'],
    | 'listUsers'
    | 'countTotalUsers'
    | 'findUserById'
    | 'updateUser'
    | 'deleteUser'
    | 'deleteUserSessions'
  >;
  readonly adapter: Pick<AuthContext['adapter'], 'findMany' | 'deleteMany'>;
}

const absentAsNull = <T extends z.ZodType>(schema: T) =>
  schema.nullish().transform((value) => value ?? null);

const absentAsFalse = z
  .boolean()
  .nullish()
  .transform((value) => value ?? false);

/** Ligne lue par l'adaptateur : les colonnes du plugin admin ne figurent pas dans son type `User`. */
const AdministeredAccountSchema = z.object({
  id: AccountIdSchema,
  name: z.string(),
  email: z.string(),
  createdAt: z.date(),
  role: UserRoleSchema,
  banned: absentAsFalse,
  banReason: absentAsNull(z.string()),
  banExpires: absentAsNull(z.date()),
  twoFactorEnabled: absentAsFalse,
}) satisfies z.ZodType<AdministeredAccount>;

const AccountNameSchema = AdministeredAccountSchema.pick({ id: true, name: true });

const SessionOwnerSchema = z.object({ userId: AccountIdSchema });

/** `findMany` s'arrête à 100 lignes par défaut : la borne est posée explicitement. */
const MAX_COUNTED_SESSIONS = 1000;

function searchClauses(search: string | null): Where[] | undefined {
  if (search === null) return undefined;
  return ['email', 'name'].map((field) => ({
    field,
    operator: 'contains',
    value: search,
    mode: 'insensitive',
    connector: 'OR',
  }));
}

/** Passe par l'adaptateur de Better Auth : un seul chemin d'accès à ses tables, mémoire comme Postgres. */
export function createBetterAuthAdministration(
  context: () => Promise<AdapterContext>,
  { eraseAccountData }: { readonly eraseAccountData: (id: AccountId) => Promise<void> },
): AccountAdministration {
  return {
    async list({ search, offset, limit }) {
      const { internalAdapter } = await context();
      const where = searchClauses(search);
      const [rows, total] = await Promise.all([
        internalAdapter.listUsers(limit, offset, { field: 'createdAt', direction: 'desc' }, where),
        internalAdapter.countTotalUsers(where),
      ]);
      return { items: z.array(AdministeredAccountSchema).parse(rows), total };
    },
    async activeSessionCounts(ids, now) {
      const counts = new Map<AccountId, number>();
      if (ids.length === 0) return counts;
      const { adapter } = await context();
      const sessions = await adapter.findMany({
        model: 'session',
        where: [
          { field: 'userId', operator: 'in', value: [...ids] },
          { field: 'expiresAt', operator: 'gt', value: now },
        ],
        limit: MAX_COUNTED_SESSIONS,
      });
      for (const { userId } of z.array(SessionOwnerSchema).parse(sessions)) {
        counts.set(userId, (counts.get(userId) ?? 0) + 1);
      }
      return counts;
    },
    async namesOf(ids) {
      const names = new Map<AccountId, string>();
      if (ids.length === 0) return names;
      const { adapter } = await context();
      const users = await adapter.findMany({
        model: 'user',
        where: [{ field: 'id', operator: 'in', value: [...ids] }],
        limit: ids.length,
      });
      for (const { id, name } of z.array(AccountNameSchema).parse(users)) names.set(id, name);
      return names;
    },
    async find(id) {
      const { internalAdapter } = await context();
      const row = await internalAdapter.findUserById(id);
      return row === null ? null : AdministeredAccountSchema.parse(row);
    },
    // Même ordre que le plugin : une session ouverte après la mise à jour est refusée par son hook.
    async ban(target, { reason, expiresAt }) {
      const { internalAdapter } = await context();
      await internalAdapter.updateUser(target.id, {
        banned: true,
        banReason: reason,
        banExpires: expiresAt,
      });
      await internalAdapter.deleteUserSessions(target.id);
    },
    async unban(target) {
      const { internalAdapter } = await context();
      await internalAdapter.updateUser(target.id, {
        banned: false,
        banReason: null,
        banExpires: null,
      });
    },
    async revokeSessions(target) {
      const { internalAdapter } = await context();
      await internalAdapter.deleteUserSessions(target.id);
    },
    // Séquence du `disable` du plugin twoFactor, suivie de la révocation de toutes les sessions.
    async removeTwoFactor(target) {
      if (!target.twoFactorEnabled) return 'not-enabled';
      const { internalAdapter, adapter } = await context();
      await internalAdapter.updateUser(target.id, { twoFactorEnabled: false });
      await adapter.deleteMany({
        model: 'twoFactor',
        where: [{ field: 'userId', value: target.id }],
      });
      await internalAdapter.deleteUserSessions(target.id);
      return 'removed';
    },
    // Séquence de `/delete-user` : relancée après une panne, chaque étape reprend sans erreur.
    async deleteAccount(target) {
      await eraseAccountData(target.id);
      const { internalAdapter } = await context();
      await internalAdapter.deleteUser(target.id);
      await internalAdapter.deleteUserSessions(target.id);
    },
  };
}
