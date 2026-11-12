import type {
  AccountStatus,
  BanDurationDays,
} from '../../src/app/core/models/admin-account.model.js';
import type { AdministeredAccount } from './account-administration.js';

const DAY_MS = 86_400_000;

/** Une échéance passée vaut levée, même avant que la connexion suivante ne remette `banned` à faux. */
export function banStatusOf(
  {
    banned,
    banReason,
    banExpires,
  }: Pick<AdministeredAccount, 'banned' | 'banReason' | 'banExpires'>,
  nowMs: number,
): AccountStatus {
  if (!banned || (banExpires !== null && banExpires.getTime() <= nowMs)) return { kind: 'active' };
  return { kind: 'banned', reason: banReason, expiresAt: banExpires?.toISOString() ?? null };
}

export function banExpiry(durationDays: BanDurationDays, nowMs: number): Date | null {
  return durationDays === null ? null : new Date(nowMs + durationDays * DAY_MS);
}
