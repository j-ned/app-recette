import { Hono, type MiddlewareHandler } from 'hono';
import {
  ADMIN_PAGE_SIZE,
  AdminAccountQuerySchema,
  type AdminAccountPage,
} from '../../src/app/core/models/admin-account.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireAdmin } from '../auth/session.js';
import type { Clock } from '../rate-limit.js';
import type { AdminAudit } from '../security-log.js';
import { validate } from '../validate.js';
import { toAdminAccountView } from './admin-account-view.js';

interface AdminDeps {
  readonly auth: AuthService;
  readonly clock: Clock;
  readonly adminLimit: MiddlewareHandler;
  readonly adminAudit: AdminAudit;
}

/** Ordre fixe : journal, débit, rôle, puis validation — un non-admin n'apprend rien de la forme attendue. */
export function adminRoutes({ auth, clock, adminLimit, adminAudit }: AdminDeps) {
  const { administration } = auth;
  return new Hono().get(
    '/accounts',
    adminAudit('admin-accounts-list'),
    adminLimit,
    requireAdmin(auth),
    validate('query', AdminAccountQuerySchema),
    async (c) => {
      const { q, page } = c.req.valid('query');
      const nowMs = clock.now();
      const { items, total } = await administration.list({
        search: q ?? null,
        offset: (page - 1) * ADMIN_PAGE_SIZE,
        limit: ADMIN_PAGE_SIZE,
      });
      const sessions = await administration.activeSessionCounts(
        items.map(({ id }) => id),
        new Date(nowMs),
      );
      c.header('cache-control', 'no-store');
      return c.json({
        items: items.map((account) =>
          toAdminAccountView(account, c.var.admin, sessions.get(account.id) ?? 0, nowMs),
        ),
        total,
        page,
        pageSize: ADMIN_PAGE_SIZE,
      } satisfies AdminAccountPage);
    },
  );
}
