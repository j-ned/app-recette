import {
  AdminAccountSchema,
  type AdminAccount,
} from '../../src/app/core/models/admin-account.model.js';
import type { AdminViewer } from '../auth/auth-service.js';
import { decideAccountAction } from './account-action.js';
import type { AdministeredAccount } from './account-administration.js';
import { banStatusOf } from './ban-status.js';

/** `manageable` ne sert que l'affichage : chaque action redécide côté serveur. */
export function toAdminAccountView(
  account: AdministeredAccount,
  actor: AdminViewer,
  activeSessions: number,
  nowMs: number,
): AdminAccount {
  const accountId: string = account.id;
  const self = accountId === actor.id;
  return AdminAccountSchema.parse({
    id: account.id,
    name: account.name,
    email: account.email,
    createdAt: account.createdAt.toISOString(),
    role: account.role,
    status: banStatusOf(account, nowMs),
    twoFactorEnabled: account.twoFactorEnabled,
    activeSessions,
    self,
    manageable: decideAccountAction(actor, account).kind === 'allowed',
  });
}
