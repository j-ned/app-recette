import { z } from 'zod';
import type { UserRole } from '../../src/app/core/models/user-role.model.js';

/** Compte visé par l'administration : distinct d'un `UserId`, qui ne vient que d'une session. */
export const AccountIdSchema = z.string().min(1).brand<'AccountId'>();

export type AccountId = z.infer<typeof AccountIdSchema>;

export type AdministeredAccount = Readonly<{
  id: AccountId;
  name: string;
  email: string;
  createdAt: Date;
  role: UserRole;
  banned: boolean;
  banReason: string | null;
  banExpires: Date | null;
  twoFactorEnabled: boolean;
}>;

declare const manageable: unique symbol;

/** Cible d'une écriture : seule `decideAccountAction` la fabrique. */
export type ManageableAccount = AdministeredAccount & { readonly [manageable]: true };

export interface AccountAdministration {
  list(query: {
    readonly search: string | null;
    readonly offset: number;
    readonly limit: number;
  }): Promise<{ readonly items: readonly AdministeredAccount[]; readonly total: number }>;
  activeSessionCounts(
    ids: readonly AccountId[],
    now: Date,
  ): Promise<ReadonlyMap<AccountId, number>>;
  /** Les identifiants inconnus sont absents de la table rendue. */
  namesOf(ids: readonly AccountId[]): Promise<ReadonlyMap<AccountId, string>>;
  find(id: AccountId): Promise<AdministeredAccount | null>;
  /** Révoque aussi toutes ses sessions. */
  ban(
    target: ManageableAccount,
    ban: { readonly reason: string; readonly expiresAt: Date | null },
  ): Promise<void>;
  unban(target: ManageableAccount): Promise<void>;
  revokeSessions(target: ManageableAccount): Promise<void>;
  /** Efface secret et codes de secours, puis révoque ses sessions. */
  removeTwoFactor(target: ManageableAccount): Promise<'removed' | 'not-enabled'>;
  /** Efface ses données (photos comprises) avant le compte : une panne laisse le compte entier. */
  deleteAccount(target: ManageableAccount): Promise<void>;
}
