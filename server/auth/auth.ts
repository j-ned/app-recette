import { betterAuth } from 'better-auth';
import { createAuthMiddleware, isAPIError } from 'better-auth/api';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { admin } from 'better-auth/plugins/admin';
import { magicLink } from 'better-auth/plugins/magic-link';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { createHash } from 'node:crypto';
import { PASSWORD_LENGTH, type DeviceSession } from '../../src/app/core/models/account.model.js';
import { UserRoleSchema } from '../../src/app/core/models/user-role.model.js';
import type { AppDatabase } from '../db/drizzle-store.js';
import { accounts, sessions, twoFactors, users, verifications } from '../db/schema.js';
import type { ServerEnv, Stage } from '../env.js';
import { RATE_LIMIT_WINDOWS, type Clock, type RateLimiter } from '../rate-limit.js';
import {
  UserIdSchema,
  type AuthService,
  type CredentialGuard,
  type RevokeOutcome,
  type SetPasswordOutcome,
  type UserId,
  type Viewer,
} from './auth-service.js';
import { betterAuthLogger } from './auth-log.js';
import { redirectBannedLinkSignIn } from './banned-sign-in-policy.js';
import { createBetterAuthAdministration } from './better-auth-administration.js';
import type { EmailSender } from './email.js';
import {
  emailChangeConfirmationEmail,
  magicLinkEmail,
  passwordResetEmail,
  verificationEmail,
} from './email-templates.js';
import { refusePasswordlessSecondFactor } from './second-factor-policy.js';
import { rememberSignUpBrowser, signedUpInThisBrowser } from './sign-up-browser-proof.js';

export interface CreateAuthOptions {
  readonly database:
    { readonly kind: 'memory' } | { readonly kind: 'drizzle'; readonly db: AppDatabase };
  readonly secret: string;
  /** Origine publique du front : les liens envoyés par email pointent dessus. */
  readonly baseURL: string;
  readonly trustedOrigins: readonly string[];
  readonly stage: Stage;
  readonly emailSender: EmailSender;
  /** Absent : la connexion Google répond « fournisseur introuvable ». */
  readonly google?: ServerEnv['google'];
  readonly rateLimiter: RateLimiter;
  readonly clock: Clock;
  /** Absent : seuls le compte, ses sessions et ses comptes liés sont effacés. */
  readonly eraseAccountData?: (userId: UserId) => Promise<void>;
}

function adapterFor(database: CreateAuthOptions['database']) {
  return database.kind === 'drizzle'
    ? drizzleAdapter(database.db, {
        provider: 'pg',
        schema: {
          user: users,
          session: sessions,
          account: accounts,
          verification: verifications,
          twoFactor: twoFactors,
        },
      })
    : memoryAdapter({ user: [], session: [], account: [], verification: [], twoFactor: [] });
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const withoutToken = (record: Readonly<Record<string, unknown>>) =>
  Object.fromEntries(Object.entries(record).filter(([key]) => key !== 'token'));

/** Le jeton de session ne vit que dans le cookie HttpOnly : un script de page ne doit pas le lire. */
function withoutSessionToken(body: unknown): unknown {
  // `list-sessions` renvoie un tableau de sessions, chacune avec son jeton.
  if (Array.isArray(body)) return body.map(withoutSessionToken);
  if (!isRecord(body)) return body;
  const top = withoutToken(body);
  return isRecord(body['session']) ? { ...top, session: withoutToken(body['session']) } : top;
}

async function stripSessionToken(response: Response): Promise<Response> {
  const isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
  if (!response.ok || !isJson) return response;
  const raw = await response.text();
  const body = raw === '' ? raw : JSON.stringify(withoutSessionToken(JSON.parse(raw)));
  const headers = new Headers(response.headers);
  headers.delete('content-length');
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

/** Nom affiché par l'application d'authentification en regard du code. */
const TOTP_ISSUER = 'RecetteFlix';

/** Au-delà, une action sensible sans mot de passe exige de se reconnecter. */
const FRESH_SESSION_SECONDS = 600;

/** Budget serré d'un demandeur pour une adresse : un tiers n'épuise que le sien, pas celui du titulaire. */
const EMAILS_PER_ADDRESS_PER_REQUESTER_PER_HOUR = 3;
/** Plafond tous demandeurs confondus : une boîte ne reçoit jamais plus, d'où que viennent les demandes. */
const EMAILS_PER_ADDRESS_PER_HOUR = 10;
const HOUR_MS = RATE_LIMIT_WINDOWS.hour;

/** Posé par le serveur sur la requête confiée à Better Auth ; une valeur envoyée par le client est écrasée. */
const REQUESTER_HEADER = 'x-rf-requester';
const UNKNOWN_REQUESTER = 'inconnu';

function stampedWithRequester(request: Request, requester: string | null): Request {
  const headers = new Headers(request.headers);
  headers.set(REQUESTER_HEADER, requester ?? UNKNOWN_REQUESTER);
  return new Request(request, { headers });
}

const requesterOf = (request: Request | undefined): string =>
  request?.headers.get(REQUESTER_HEADER) ?? UNKNOWN_REQUESTER;

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Préfixe que Better Auth donne aux liens de réinitialisation dans `verifications.identifier`. */
const RESET_LINK_PREFIX = 'reset-password:';

/** Le préfixe reste lisible : les liens d'un compte se retrouvent sans connaître leurs jetons. */
const resetLinkFingerprint = (identifier: string): Promise<string> =>
  Promise.resolve(RESET_LINK_PREFIX + sha256(identifier.slice(RESET_LINK_PREFIX.length)));

/** Les jetons remis par le fournisseur ne sont écrits nulle part, à la création comme au rafraîchissement. */
function withoutProviderTokens<T extends object>(account: T): T {
  const kept = { ...account };
  for (const field of ['accessToken', 'refreshToken', 'idToken'] as const) {
    if (field in kept) Object.assign(kept, { [field]: null });
  }
  return kept;
}

/** Empreintes de l'adresse normalisée : le compteur ne garde ni l'email ni l'adresse IP en clair. */
function budgetKeys(email: string, requester: string) {
  const address = email.trim().toLowerCase();
  return {
    address: `auth-email:${sha256(address)}`,
    fromRequester: `auth-email-from:${sha256(`${address}\n${requester}`)}`,
  };
}

type EmailMessage = Parameters<EmailSender['send']>[0];
type LimitedSend = (message: EmailMessage, request: Request | undefined) => Promise<void>;

/**
 * Au-delà du budget, l'email ne part pas mais la réponse HTTP reste celle du cas nominal :
 * un refus visible dirait à un tiers que l'adresse a un compte.
 */
function limitedPerAddress(
  sender: EmailSender,
  { rateLimiter, clock }: Pick<CreateAuthOptions, 'rateLimiter' | 'clock'>,
): LimitedSend {
  return async (message, request) => {
    const now = clock.now();
    const within = async (key: string, limit: number) =>
      (await rateLimiter.hit({ key, limit, windowMs: HOUR_MS, now })).allowed;
    const keys = budgetKeys(message.to, requesterOf(request));
    // Le plafond de l'adresse n'est entamé que par un demandeur encore dans son propre budget.
    if (!(await within(keys.fromRequester, EMAILS_PER_ADDRESS_PER_REQUESTER_PER_HOUR))) return;
    if (!(await within(keys.address, EMAILS_PER_ADDRESS_PER_HOUR))) return;
    await sender.send(message);
  };
}

export function createAuth(options: CreateAuthOptions): AuthService {
  const sendLimited = limitedPerAddress(options.emailSender, options);
  const eraseAccountData = async (id: string) => {
    await options.eraseAccountData?.(UserIdSchema.parse(id));
  };
  /** Requêtes en cours qui changent un facteur du compte : adresse email ou double authentification. */
  const factorChanges = new WeakSet();
  const auth = betterAuth({
    database: adapterFor(options.database),
    databaseHooks: {
      // L'application ne rappelle jamais Google au nom d'un compte : ses jetons ne sont pas gardés.
      account: {
        create: { before: (account) => Promise.resolve({ data: withoutProviderTokens(account) }) },
        update: { before: (changes) => Promise.resolve({ data: withoutProviderTokens(changes) }) },
      },
      user: {
        update: {
          before: (changes, ctx) => {
            if (ctx && ('email' in changes || 'twoFactorEnabled' in changes))
              factorChanges.add(ctx);
            return Promise.resolve();
          },
          // Qui change un facteur chasse les sessions ouvertes avec l'ancien, sauf celle qui agit.
          after: async (user, ctx) => {
            if (!ctx || !factorChanges.delete(ctx)) return;
            const acting = ctx.context.newSession ?? ctx.context.session;
            await closeOtherSessionsOf(user.id, acting?.session.token ?? null);
          },
        },
      },
    },
    secret: options.secret,
    baseURL: options.baseURL,
    trustedOrigins: [...options.trustedOrigins],
    telemetry: { enabled: false },
    logger: betterAuthLogger,
    // Sans relance, la bibliothèque puis `better-call` journalisent l'erreur brute, paramètres SQL compris.
    onAPIError: { throw: true },
    rateLimit: { enabled: false },
    session: { freshAge: FRESH_SESSION_SECONDS },
    // Une copie de la base ne livre pas de lien de réinitialisation utilisable : seule l'empreinte
    // du jeton est stockée. Les liens émis avant ce réglage restent acceptés par la bibliothèque.
    verification: {
      storeIdentifier: {
        default: 'plain',
        overrides: { [RESET_LINK_PREFIX]: { hash: resetLinkFingerprint } },
      },
    },
    user: {
      changeEmail: {
        enabled: true,
        // Sans ce rappel, la nouvelle adresse est vérifiée seule et l'ancienne n'est jamais prévenue.
        sendChangeEmailConfirmation: ({ user, url }, request) =>
          sendLimited({ to: user.email, ...emailChangeConfirmationEmail({ url }) }, request),
      },
      // Sans `sendDeleteAccountVerification` : la preuve est le mot de passe ou une session fraîche.
      deleteUser: {
        enabled: true,
        beforeDelete: (user) => eraseAccountData(user.id),
      },
    },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      // Mêmes champs que ceux qu'ajoute le plugin admin à un compte créé : sans eux, `role: null`
      // dans la réponse d'inscription désigne une adresse déjà inscrite.
      customSyntheticUser: ({ coreFields, additionalFields, id }) => ({
        ...coreFields,
        ...additionalFields,
        id,
        role: 'user',
        banned: false,
        banReason: null,
        banExpires: null,
        twoFactorEnabled: false,
      }),
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      sendResetPassword: ({ user, url }, request) =>
        sendLimited({ to: user.email, ...passwordResetEmail({ url }) }, request),
      // Qui récupère son compte par email en chasse quiconque tenait une session ou un autre lien.
      revokeSessionsOnPasswordReset: true,
      onPasswordReset: ({ user }) => discardPasswordResetLinksOf(user.id),
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      // Le lien prouve l'adresse, pas le mot de passe : un tiers a pu inscrire l'adresse d'autrui.
      beforeEmailVerification: async (user, request) => {
        if (signedUpInThisBrowser(request, user.id, options.secret)) return;
        await revokeUnprovenAccessOf(user.id);
      },
      sendVerificationEmail: ({ user, url }, request) =>
        sendLimited({ to: user.email, ...verificationEmail({ url }) }, request),
    },
    socialProviders: options.google ? { google: options.google } : {},
    plugins: [
      magicLink({
        storeToken: 'hashed',
        expiresIn: 600,
        sendMagicLink: ({ email, url }, ctx) =>
          sendLimited({ to: email, ...magicLinkEmail({ url }) }, ctx?.request),
      }),
      twoFactor({ issuer: TOTP_ISSUER, allowPasswordless: false }),
      // Pour son schéma et son refus de session des comptes bannis : ses routes sont fermées.
      admin({ bannedUserMessage: 'Ce compte est suspendu.' }),
    ],
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        const bannedRedirect = redirectBannedLinkSignIn(ctx);
        if (bannedRedirect) return bannedRedirect;
        await refusePasswordlessSecondFactor(ctx);
        rememberSignUpBrowser(ctx, { secret: options.secret, secure: options.stage !== 'local' });
        return undefined;
      }),
    },
    advanced: {
      useSecureCookies: options.stage !== 'local',
      cookiePrefix: 'rf',
      // Better Auth saute ce contrôle quand NODE_ENV=test : le figer garde la protection testée.
      disableOriginCheck: false,
    },
  });

  /** Le propriétaire de l'adresse n'hérite d'aucun accès créé avant qu'il la prouve. */
  async function revokeUnprovenAccessOf(userId: string): Promise<void> {
    const { internalAdapter } = await auth.$context;
    const linked = await internalAdapter.findAccounts(userId);
    await Promise.all(linked.map(({ id }) => internalAdapter.deleteAccount(id)));
    await internalAdapter.deleteUserSessions(userId);
  }

  async function discardPasswordResetLinksOf(userId: string): Promise<void> {
    const context = await auth.$context;
    await context.adapter.deleteMany({
      model: 'verification',
      where: [
        { field: 'value', value: userId },
        { field: 'identifier', operator: 'starts_with', value: RESET_LINK_PREFIX },
      ],
    });
  }

  /** `keptToken` nul : aucune session n'agit (lien ouvert hors session), toutes sont fermées. */
  async function closeOtherSessionsOf(userId: string, keptToken: string | null): Promise<void> {
    const { internalAdapter } = await auth.$context;
    const others = (await activeSessionsOf(userId)).filter(({ token }) => token !== keptToken);
    await Promise.all(others.map(({ token }) => internalAdapter.deleteSession(token)));
  }

  // `list-sessions` exige une session fraîche et `revoke-session` le jeton visé : lecture directe.
  async function activeSessionsOf(userId: string) {
    const context = await auth.$context;
    return context.internalAdapter.listSessions(userId, { onlyActiveSessions: true });
  }

  return {
    handler: async (request, requester) =>
      stripSessionToken(await auth.handler(stampedWithRequester(request, requester))),
    async getViewer(headers): Promise<Viewer> {
      const session = await auth.api.getSession({ headers });
      return session
        ? {
            kind: 'user',
            id: UserIdSchema.parse(session.user.id),
            name: session.user.name,
            role: UserRoleSchema.parse(session.user.role),
            twoFactorEnabled: session.user.twoFactorEnabled === true,
          }
        : { kind: 'anonymous' };
    },
    async setPassword(headers, newPassword): Promise<SetPasswordOutcome> {
      const session = await auth.api.getSession({ headers });
      const ageMs = session ? options.clock.now() - session.session.createdAt.getTime() : Infinity;
      // `set-password` de Better Auth ne contrôle pas la fraîcheur : la preuve est faite ici.
      if (ageMs >= FRESH_SESSION_SECONDS * 1000) return 'reauth-required';
      try {
        await auth.api.setPassword({ headers, body: { newPassword } });
        // Le premier mot de passe est un nouveau facteur : les sessions ouvertes sans lui se ferment.
        if (session) await closeOtherSessionsOf(session.user.id, session.session.token);
        return 'set';
      } catch (error) {
        if (isAPIError(error) && error.body?.code === 'PASSWORD_ALREADY_SET') return 'already-set';
        throw error;
      }
    },
    async listSessions(headers): Promise<readonly DeviceSession[]> {
      const current = await auth.api.getSession({ headers });
      if (!current) return [];
      return (await activeSessionsOf(current.user.id)).map((session) => ({
        id: session.id,
        current: session.id === current.session.id,
        userAgent: session.userAgent === '' ? null : (session.userAgent ?? null),
        createdAt: session.createdAt.toISOString(),
        updatedAt: session.updatedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
      }));
    },
    async revokeSession(headers, sessionId): Promise<RevokeOutcome> {
      const current = await auth.api.getSession({ headers });
      if (!current) return 'not-found';
      if (sessionId === current.session.id) return 'current';
      const target = (await activeSessionsOf(current.user.id)).find(({ id }) => id === sessionId);
      if (!target) return 'not-found';
      const context = await auth.$context;
      await context.internalAdapter.deleteSession(target.token);
      return 'revoked';
    },
    async setImage(headers, image) {
      const current = await auth.api.getSession({ headers });
      const previous = current?.user.image ?? null;
      await auth.api.updateUser({ headers, body: { image } });
      return { previous };
    },
    async credentialGuard(headers): Promise<CredentialGuard> {
      const current = await auth.api.getSession({ headers });
      if (!current) return { twoFactorEnabled: false, credentialAccountId: null };
      const context = await auth.$context;
      const credential = (await context.internalAdapter.findAccounts(current.user.id)).find(
        ({ providerId }) => providerId === 'credential',
      );
      return {
        twoFactorEnabled: current.user.twoFactorEnabled === true,
        credentialAccountId: credential?.id ?? null,
      };
    },
    administration: createBetterAuthAdministration(() => auth.$context, { eraseAccountData }),
  };
}
