import type { MiddlewareHandler } from 'hono';
import { AccountIdSchema, type AccountId } from './admin/account-administration.js';
import { UserIdSchema, type AuthService, type UserId } from './auth/auth-service.js';
import { collectRefusedUser } from './auth/refusal-scope.js';
import { isSecondFactorRefusal } from './auth/second-factor-policy.js';
import type { Clock } from './rate-limit.js';
import { IdParamSchema } from './validate.js';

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

type ModerationAction =
  | 'admin-recipe-hide'
  | 'admin-recipe-restore'
  | 'admin-recipe-delete'
  | 'admin-recipe-edit'
  | 'admin-comment-hide'
  | 'admin-comment-restore'
  | 'admin-comment-delete'
  | 'admin-hidden-list';

/** Identifiants opaques seulement : ni titre, ni texte, ni nom d'auteur. */
export interface ModerationAuditEvent {
  readonly action: ModerationAction;
  readonly outcome: SecurityOutcome;
  readonly actorId?: UserId;
  readonly contentId?: string;
  readonly at: string;
}

/** Ressource refusée par un navigateur : une directive et une origine, aucun texte libre. */
export interface CspViolationEvent {
  readonly action: 'csp-violation';
  readonly outcome: 'refused';
  readonly directive: string;
  readonly blocked: string;
}

export type SecurityEvent =
  AccountSecurityEvent | AdminAuditEvent | ModerationAuditEvent | CspViolationEvent;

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
export function recordOrReport(log: SecurityLog, event: SecurityEvent): void {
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

interface AuditedRequest {
  readonly outcome: SecurityOutcome;
  readonly actor: { readonly actorId?: UserId };
  readonly id: string | undefined;
  readonly at: string;
}

/** Monté avant limiteur et garde : un refus de rôle laisse la même trace qu'un succès. */
function auditedRoute(
  { auth, securityLog, clock }: AdminAuditDeps,
  eventOf: (request: AuditedRequest) => SecurityEvent,
): MiddlewareHandler {
  return async (c, next) => {
    const viewer = await auth.getViewer(c.req.raw.headers);
    await next();
    const outcome = outcomeOf(c.res.status);
    if (outcome === undefined) return;
    recordOrReport(
      securityLog,
      eventOf({
        outcome,
        actor: viewer.kind === 'user' ? { actorId: viewer.id } : {},
        id: c.req.param('id'),
        at: new Date(clock.now()).toISOString(),
      }),
    );
  };
}

export function adminAudit(deps: AdminAuditDeps) {
  return (action: AdminAction): MiddlewareHandler =>
    auditedRoute(deps, ({ outcome, actor, id, at }) => {
      const target = AccountIdSchema.safeParse(id);
      return {
        action,
        outcome,
        ...actor,
        ...(target.success ? { targetId: target.data } : {}),
        at,
      };
    });
}

export type AdminAudit = ReturnType<typeof adminAudit>;

export function moderationAudit(deps: AdminAuditDeps) {
  return (action: ModerationAction): MiddlewareHandler =>
    auditedRoute(deps, ({ outcome, actor, id, at }) => {
      const content = IdParamSchema.shape.id.safeParse(id);
      return {
        action,
        outcome,
        ...actor,
        ...(content.success ? { contentId: content.data } : {}),
        at,
      };
    });
}

export type ModerationAudit = ReturnType<typeof moderationAudit>;
