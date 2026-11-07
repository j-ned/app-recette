import { z } from 'zod';

const DEFAULT_ORIGIN = 'http://localhost:4200';
const HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

/** `adresse` ou `Nom <adresse>` ; aucun caractère de contrôle, qui ouvrirait une injection d'en-tête. */
const SENDER = /^(?:[^<>\p{Cc}]+<(?<inner>[^<>\s]+)>|(?<bare>[^<>\s]+))$/u;

function isSender(value: string): boolean {
  const address = SENDER.exec(value)?.groups;
  return z.email().safeParse(address?.['inner'] ?? address?.['bare']).success;
}

/** Une variable déclarée vide dans `.env` vaut absence, pas valeur invalide. */
const optionalString = z
  .string()
  .trim()
  .transform((v) => v || undefined);

const RawEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: optionalString.pipe(z.url({ protocol: /^postgres(ql)?$/ }).optional()).optional(),
    // Vercel pose VERCEL=1 et écrase X-Forwarded-For : l'en-tête y est fiable.
    VERCEL: z.string().optional(),
    TRUST_PROXY: optionalString.pipe(z.enum(['true', 'false']).optional()).optional(),
    ALLOWED_ORIGINS: z
      .string()
      .transform((v) =>
        v
          .split(',')
          .map((o) => o.trim())
          .filter((o) => o.length > 0),
      )
      .pipe(z.array(z.url()))
      .optional(),
    VERCEL_ENV: z.enum(['production', 'preview', 'development']).optional(),
    // Hôtes (sans schéma) posés par Vercel : l'URL d'une preview change à chaque déploiement.
    VERCEL_BRANCH_URL: optionalString.pipe(z.string().regex(HOST).optional()).optional(),
    VERCEL_URL: optionalString.pipe(z.string().regex(HOST).optional()).optional(),
    BETTER_AUTH_SECRET: optionalString.pipe(z.string().min(32).optional()).optional(),
    BETTER_AUTH_URL: optionalString.pipe(z.url().optional()).optional(),
    GOOGLE_CLIENT_ID: optionalString.optional(),
    GOOGLE_CLIENT_SECRET: optionalString.optional(),
    RESEND_API_KEY: optionalString.optional(),
    EMAIL_FROM: optionalString
      .pipe(z.string().refine(isSender, 'expéditeur invalide').optional())
      .optional(),
  })
  .superRefine((env, ctx) => {
    const stage = stageOf(env);
    const missing = (name: string, message: string) => {
      ctx.addIssue({ code: 'custom', path: [name], message });
    };
    // À moitié configuré, le fournisseur n'échouerait qu'au premier usage.
    const requirePair = (pair: Readonly<Record<string, string | undefined>>, required: boolean) => {
      const absent = Object.keys(pair).filter((name) => pair[name] === undefined);
      if (absent.length === 0) return;
      const incomplete = absent.length < Object.keys(pair).length;
      if (!incomplete && !required) return;
      for (const name of absent) {
        missing(name, incomplete ? 'paire incomplète' : `requis en ${stage}`);
      }
    };
    requirePair(
      { GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET },
      stage === 'production',
    );
    requirePair(
      { RESEND_API_KEY: env.RESEND_API_KEY, EMAIL_FROM: env.EMAIL_FROM },
      stage !== 'local',
    );
    if (stage === 'local') return;
    const derived = stage === 'preview' ? previewOrigins(env) : [];
    const required = {
      DATABASE_URL: env.DATABASE_URL,
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS?.length || derived.length ? true : undefined,
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL ?? derived.at(0),
    };
    for (const [name, value] of Object.entries(required)) {
      if (value === undefined) missing(name, `requis en ${stage}`);
    }
  });

export type Stage = 'local' | 'preview' | 'production';

export interface ServerEnv {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly databaseUrl: string | undefined;
  readonly allowedOrigins: readonly string[];
  /** Faire confiance à X-Forwarded-For pour l'IP client (derrière un proxy de confiance). */
  readonly trustProxy: boolean;
  readonly stage: Stage;
  /** Absent en local : le serveur tire alors un secret éphémère par processus. */
  readonly betterAuthSecret: string | undefined;
  /** Origine publique du front, qui proxifie `/api`. */
  readonly betterAuthUrl: string;
  /** Absent : la connexion Google n'est pas proposée. */
  readonly google: { readonly clientId: string; readonly clientSecret: string } | undefined;
  /** Absent en local : les emails s'affichent sur la sortie du serveur. */
  readonly resend: { readonly apiKey: string; readonly from: string } | undefined;
}

function stageOf(env: {
  readonly NODE_ENV: ServerEnv['nodeEnv'];
  readonly VERCEL_ENV?: string | undefined;
}): Stage {
  switch (env.VERCEL_ENV) {
    case 'preview':
      return 'preview';
    case 'production':
      return 'production';
    case 'development':
      return 'local';
    default:
      return env.NODE_ENV === 'production' ? 'production' : 'local';
  }
}

/** Origines d'une preview : l'URL stable de la branche d'abord, puis celle du déploiement. */
function previewOrigins(env: {
  readonly VERCEL_BRANCH_URL?: string | undefined;
  readonly VERCEL_URL?: string | undefined;
}): readonly string[] {
  const hosts = [env.VERCEL_BRANCH_URL, env.VERCEL_URL].filter(
    (host): host is string => host !== undefined,
  );
  return [...new Set(hosts)].map((host) => `https://${host}`);
}

/** Valide l'environnement au démarrage ; le message ne cite que les noms de variables. */
export function parseEnv(raw: Record<string, string | undefined>): ServerEnv {
  const result = RawEnvSchema.safeParse(raw);
  if (!result.success) {
    const reasons = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuration invalide — ${reasons.join(' ; ')}`);
  }
  const env = result.data;
  const stage = stageOf(env);
  const derived = stage === 'preview' ? previewOrigins(env) : [];
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    allowedOrigins: env.ALLOWED_ORIGINS ?? (derived.length > 0 ? derived : [DEFAULT_ORIGIN]),
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY === 'true' : env.VERCEL === '1',
    stage,
    betterAuthSecret: env.BETTER_AUTH_SECRET,
    betterAuthUrl: env.BETTER_AUTH_URL ?? derived.at(0) ?? DEFAULT_ORIGIN,
    google:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
        : undefined,
    resend:
      env.RESEND_API_KEY && env.EMAIL_FROM
        ? { apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM }
        : undefined,
  };
}
