import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import {
  ADMIN_PAGE_SIZE,
  AdminAccountQuerySchema,
  BanAccountSchema,
  type AdminAccountPage,
} from '../../src/app/core/models/admin-account.model.js';
import type { AdminViewer, AuthService } from '../auth/auth-service.js';
import { requireAdmin } from '../auth/session.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import type { AdminAudit } from '../security-log.js';
import { IdParamSchema, validate } from '../validate.js';
import { decideAccountAction } from './account-action.js';
import {
  AccountIdSchema,
  type AccountId,
  type ManageableAccount,
} from './account-administration.js';
import { toAdminAccountView } from './admin-account-view.js';
import { banExpiry } from './ban-status.js';

interface AdminDeps {
  readonly auth: AuthService;
  readonly clock: Clock;
  readonly adminLimit: MiddlewareHandler;
  readonly adminAudit: AdminAudit;
}

const AccountParamSchema = z.object({ id: IdParamSchema.shape.id.pipe(AccountIdSchema) });

const REFUSED_TARGETS = {
  self: { code: 'SELF_TARGET', title: 'Action impossible sur votre propre compte' },
  'admin-target': { code: 'ADMIN_TARGET', title: 'Action impossible sur un compte administrateur' },
} as const;

const noContent = (c: Context) => c.body(null, 204);

/** Ordre fixe : journal, débit, rôle, puis validation — un non-admin n'apprend rien de la forme attendue. */
export function adminRoutes({ auth, clock, adminLimit, adminAudit }: AdminDeps) {
  const { administration } = auth;

  /** L'existence passe avant le droit ; l'écriture ne reçoit qu'une cible décidée gérable. */
  async function onManageable(
    c: Context,
    actor: AdminViewer,
    id: AccountId,
    write: (target: ManageableAccount) => Promise<Response>,
  ): Promise<Response> {
    const decision = decideAccountAction(actor, await administration.find(id));
    if (decision.kind === 'not-found') {
      return problem(c, { title: 'Ressource introuvable', status: 404 });
    }
    if (decision.kind !== 'allowed') {
      return problem(c, { ...REFUSED_TARGETS[decision.kind], status: 403 });
    }
    return write(decision.target);
  }

  return new Hono()
    .get(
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
    )
    .post(
      '/accounts/:id/ban',
      adminAudit('admin-account-ban'),
      adminLimit,
      requireAdmin(auth),
      validate('param', AccountParamSchema),
      validate('json', BanAccountSchema),
      async (c) => {
        const { reason, durationDays } = c.req.valid('json');
        return onManageable(c, c.var.admin, c.req.valid('param').id, async (target) => {
          await administration.ban(target, {
            reason,
            expiresAt: banExpiry(durationDays, clock.now()),
          });
          return noContent(c);
        });
      },
    )
    .delete(
      '/accounts/:id/ban',
      adminAudit('admin-account-unban'),
      adminLimit,
      requireAdmin(auth),
      validate('param', AccountParamSchema),
      async (c) =>
        onManageable(c, c.var.admin, c.req.valid('param').id, async (target) => {
          await administration.unban(target);
          return noContent(c);
        }),
    )
    .delete(
      '/accounts/:id/sessions',
      adminAudit('admin-sessions-revoke'),
      adminLimit,
      requireAdmin(auth),
      validate('param', AccountParamSchema),
      async (c) =>
        onManageable(c, c.var.admin, c.req.valid('param').id, async (target) => {
          await administration.revokeSessions(target);
          return noContent(c);
        }),
    )
    .delete(
      '/accounts/:id/two-factor',
      adminAudit('admin-two-factor-remove'),
      adminLimit,
      requireAdmin(auth),
      validate('param', AccountParamSchema),
      async (c) =>
        onManageable(c, c.var.admin, c.req.valid('param').id, async (target) =>
          (await administration.removeTwoFactor(target)) === 'removed'
            ? noContent(c)
            : problem(c, {
                code: 'TWO_FACTOR_NOT_ENABLED',
                title: 'Double authentification déjà inactive',
                status: 409,
              }),
        ),
    )
    .delete(
      '/accounts/:id',
      adminAudit('admin-account-delete'),
      adminLimit,
      requireAdmin(auth),
      validate('param', AccountParamSchema),
      async (c) =>
        onManageable(c, c.var.admin, c.req.valid('param').id, async (target) => {
          await administration.deleteAccount(target);
          return noContent(c);
        }),
    );
}
