import type { MiddlewareHandler } from 'hono';
import { AccountIdSchema, type AccountId } from './admin/account-administration.js';
import { UserIdSchema, type AuthService, type UserId } from './auth/auth-service.js';
import { collectRefusedUser } from './auth/refusal-scope.js';
import { isSecondFactorRefusal } from './auth/second-factor-policy.js';
import type { Clock } from './rate-limit.js';

type SecurityAction =
  | 'password-change'
  | 'password-set'
  | 'email-change-request'
  | 'two-factor-enable'
  | 'two-factor-disable'
  | 'backup-codes-regenerate'
  | 'second-factor-verify'
  | 'session-revoke'
  | 'other-sessions-revoke'
  | 'all-sessions-revoke'
  | 'login-method-link'
  | 'login-method-unlink'
  | 'account-delete'
  | 'passwordless-sign-in';

type SecurityOutcome = 'succeeded' | 'refused';

/** Aucun champ libre : une donnée personnelle n'a nulle part où entrer. */
interface AccountSecurityEvent {
  readonly action: SecurityAction;
  readonly outcome: SecurityOutcome;
  readonly userId?: UserId;
}

type AdminAction =
  | 'admin-accounts-list'
  | 'admin-account-ban'
  | 'admin-account-unban'
  | 'admin-sessions-revoke'
  | 'admin-two-factor-remove'
  | 'admin-account-delete'
  | 'admin-role-change';

/** Ni email, ni motif, ni terme de recherche : des identifiants opaques seulement. */
export interface AdminAuditEvent {
  readonly action: AdminAction;
  readonly outcome: SecurityOutcome;
  readonly actorId?: UserId;
  readonly targetId?: AccountId;
  readonly at: string;
}

export type SecurityEvent = AccountSecurityEvent | AdminAuditEvent;

export interface SecurityLog {
  record(event: SecurityEvent): void;
}

export const consoleSecurityLog: SecurityLog = {
  record(event) {
    console.info(JSON.stringify(event));
  },
};

/** Les 3xx et 5xx ne disent ni succès ni refus : ils ne laissent pas de trace. */
function outcomeOf(status: number): SecurityOutcome | undefined {
  if (status >= 200 && status < 300) return 'succeeded';
  if (status >= 400 && status < 500) return 'refused';
  return undefined;
}

/** Un journal en panne ne doit pas empêcher un utilisateur de se protéger. */
function recordOrReport(log: SecurityLog, event: SecurityEvent): void {
  try {
    log.record(event);
  } catch (error) {
    console.error('Journal de sécurité indisponible', { action: event.action, error });
  }
}

/** Monté avant limiteur et gardes : leurs refus sont journalisés comme ceux du handler. */
export function securityAudit(auth: Pick<AuthService, 'getViewer'>, log: SecurityLog) {
  const audit =
    (action: SecurityAction): MiddlewareHandler =>
    async (c, next) => {
      const viewer = await auth.getViewer(c.req.raw.headers);
      await next();
      const outcome = outcomeOf(c.res.status);
      if (outcome === undefined) return;
      recordOrReport(
        log,
        viewer.kind === 'user' ? { action, outcome, userId: viewer.id } : { action, outcome },
      );
    };

  const passwordlessSignIn: MiddlewareHandler = async (c, next) => {
    const { refusedUserId } = await collectRefusedUser(next);
    if (!(await isSecondFactorRefusal(c.res))) return;
    const userId = UserIdSchema.safeParse(refusedUserId);
    recordOrReport(
      log,
      userId.success
        ? { action: 'passwordless-sign-in', outcome: 'refused', userId: userId.data }
        : { action: 'passwordless-sign-in', outcome: 'refused' },
    );
  };

  return { audit, passwordlessSignIn };
}

export type SecurityAudit = ReturnType<typeof securityAudit>;

interface AdminAuditDeps {
  readonly auth: Pick<AuthService, 'getViewer'>;
  readonly securityLog: SecurityLog;
  readonly clock: Clock;
}

/** Monté avant limiteur et garde : un refus de rôle laisse la même trace qu'un succès. */
export function adminAudit({ auth, securityLog, clock }: AdminAuditDeps) {
  return (action: AdminAction): MiddlewareHandler =>
    async (c, next) => {
      const viewer = await auth.getViewer(c.req.raw.headers);
      await next();
      const outcome = outcomeOf(c.res.status);
      if (outcome === undefined) return;
      const target = AccountIdSchema.safeParse(c.req.param('id'));
      recordOrReport(securityLog, {
        action,
        outcome,
        ...(viewer.kind === 'user' ? { actorId: viewer.id } : {}),
        ...(target.success ? { targetId: target.data } : {}),
        at: new Date(clock.now()).toISOString(),
      });
    };
}

export type AdminAudit = ReturnType<typeof adminAudit>;
