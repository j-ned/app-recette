import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { memoryAdapter } from 'better-auth/adapters/memory';
import type { AppDatabase } from '../db/drizzle-store';
import { accounts, sessions, users, verifications } from '../db/schema';
import type { Stage } from '../env';
import { UserIdSchema, type AuthService, type Viewer } from './auth-service';
import type { EmailSender } from './email';
import { verificationEmail } from './email-templates';

export interface CreateAuthOptions {
  readonly database:
    { readonly kind: 'memory' } | { readonly kind: 'drizzle'; readonly db: AppDatabase };
  readonly secret: string;
  /** Origine publique du front : les liens envoyés par email pointent dessus. */
  readonly baseURL: string;
  readonly trustedOrigins: readonly string[];
  readonly stage: Stage;
  readonly emailSender: EmailSender;
}

function adapterFor(database: CreateAuthOptions['database']) {
  return database.kind === 'drizzle'
    ? drizzleAdapter(database.db, {
        provider: 'pg',
        schema: { user: users, session: sessions, account: accounts, verification: verifications },
      })
    : memoryAdapter({ user: [], session: [], account: [], verification: [] });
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

export function createAuth(options: CreateAuthOptions): AuthService {
  const { emailSender } = options;
  const auth = betterAuth({
    database: adapterFor(options.database),
    secret: options.secret,
    baseURL: options.baseURL,
    trustedOrigins: [...options.trustedOrigins],
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    emailAndPassword: { enabled: true, requireEmailVerification: true, minPasswordLength: 12 },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: ({ user, url }) =>
        emailSender.send({ to: user.email, ...verificationEmail({ name: user.name, url }) }),
    },
    advanced: {
      useSecureCookies: options.stage !== 'local',
      cookiePrefix: 'rf',
      // Better Auth saute ce contrôle quand NODE_ENV=test : le figer garde la protection testée.
      disableOriginCheck: false,
    },
  });

  return {
    handler: async (request) => stripSessionToken(await auth.handler(request)),
    async getViewer(headers): Promise<Viewer> {
      const session = await auth.api.getSession({ headers });
      return session
        ? { kind: 'user', id: UserIdSchema.parse(session.user.id) }
        : { kind: 'anonymous' };
    },
  };
}
