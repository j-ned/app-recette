import type { AccountStatus, AdminAccount } from '../../../core/models/admin-account.model';
import { formatLongDate } from '../../account/domain/format-date';

export type AccountRow = Readonly<{
  id: string;
  name: string;
  email: string;
  joinedOn: string;
  roleLabel: 'Administrateur' | 'Membre';
  self: boolean;
  manageable: boolean;
  banned: boolean;
  statusLabel: 'Actif' | 'Banni';
  banDetail: string | null;
  twoFactorLabel: 'Activée' | 'Désactivée';
  twoFactorEnabled: boolean;
  sessionsLabel: string;
  activeSessions: number;
}>;

const banDetailOf = (status: AccountStatus): string | null => {
  if (status.kind === 'active') return null;
  const until =
    status.expiresAt === null ? 'sans limite' : `jusqu’au ${formatLongDate(status.expiresAt)}`;
  return status.reason === null ? until : `Motif : ${status.reason} · ${until}`;
};

const sessionsLabelOf = (count: number): string => {
  if (count === 0) return 'Aucune session';
  return count === 1 ? '1 session active' : `${String(count)} sessions actives`;
};

export function toAccountRow(account: AdminAccount): AccountRow {
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    joinedOn: formatLongDate(account.createdAt),
    roleLabel: account.role === 'admin' ? 'Administrateur' : 'Membre',
    self: account.self,
    manageable: account.manageable,
    banned: account.status.kind === 'banned',
    statusLabel: account.status.kind === 'banned' ? 'Banni' : 'Actif',
    banDetail: banDetailOf(account.status),
    twoFactorLabel: account.twoFactorEnabled ? 'Activée' : 'Désactivée',
    twoFactorEnabled: account.twoFactorEnabled,
    sessionsLabel: sessionsLabelOf(account.activeSessions),
    activeSessions: account.activeSessions,
  };
}
