import type { HttpRequest } from '@angular/common/http';
import {
  ADMIN_PAGE_SIZE,
  type AdminAccount,
  type AdminAccountPage,
  AdminAccountSchema,
} from '../../../core/models/admin-account.model';
import type { ExpectedRequest } from '../../account/testing/account-app.harness';
import type { Reply } from '../../auth/testing/auth-page.harness';

const ACCOUNTS_PATH = '/api/admin/accounts';

const urlOf = (req: HttpRequest<unknown>): URL => new URL(req.urlWithParams, 'http://localhost');

export const isAccountsRead = (req: HttpRequest<unknown>): boolean =>
  req.method === 'GET' && urlOf(req).pathname === ACCOUNTS_PATH;

export const accountsQueryOf = (req: HttpRequest<unknown>): Record<string, string> =>
  Object.fromEntries(urlOf(req).searchParams);

export const anAdminAccount = (overrides: Partial<AdminAccount> = {}): AdminAccount =>
  AdminAccountSchema.parse({
    id: 'account-bob',
    name: 'Bob Martin',
    email: 'bob@example.com',
    createdAt: '2026-03-11T23:30:00.000Z',
    role: 'user',
    status: { kind: 'active' },
    twoFactorEnabled: false,
    activeSessions: 0,
    self: false,
    manageable: true,
    ...overrides,
  });

export const aBannedStatus = (
  reason: string | null = 'Spam répété',
  expiresAt: string | null = '2026-11-18T10:00:00.000Z',
): AdminAccount['status'] => ({ kind: 'banned', reason, expiresAt });

export const anAccountPage = (
  items: readonly AdminAccount[] = [anAdminAccount()],
  overrides: Partial<Omit<AdminAccountPage, 'items'>> = {},
): AdminAccountPage => ({
  items,
  total: items.length,
  page: 1,
  pageSize: ADMIN_PAGE_SIZE,
  ...overrides,
});

export const servePage =
  (page: AdminAccountPage): Reply =>
  (req) => {
    req.flush(page);
  };

export const accountsPage = (page: AdminAccountPage): ExpectedRequest => ({
  request: isAccountsRead,
  reply: servePage(page),
});
