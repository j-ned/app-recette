import { z } from 'zod';

const DEFAULT_ORIGIN = 'http://localhost:4200';
const HOST = /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const R2_ACCOUNT_ID = /^[0-9a-f]{32}$/;
const R2_BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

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
    R2_ACCOUNT_ID: optionalString.pipe(z.string().regex(R2_ACCOUNT_ID).optional()).optional(),
    R2_ACCESS_KEY_ID: optionalString.optional(),
    R2_SECRET_ACCESS_KEY: optionalString.optional(),
    R2_BUCKET: optionalString.pipe(z.string().regex(R2_BUCKET).optional()).optional(),
    R2_PUBLIC_BASE_URL: optionalString
      .pipe(
        z
          .url({ protocol: /^https$/ })
          .refine(isPublicBase, 'URL https sans barre finale, ni requête ni fragment')
          .optional(),
      )
      .optional(),
    R2_JURISDICTION: optionalString.pipe(z.enum(['eu']).optional()).optional(),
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
    requirePair(
      {
        R2_ACCOUNT_ID: env.R2_ACCOUNT_ID,
        R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID,
        R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY,
        R2_BUCKET: env.R2_BUCKET,
        R2_PUBLIC_BASE_URL: env.R2_PUBLIC_BASE_URL,
      },
      stage === 'production',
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
  /** Absent : l'envoi de photo est indisponible, la saisie d'URL reste possible. */
  readonly r2:
    | {
        readonly accountId: string;
        readonly accessKeyId: string;
        readonly secretAccessKey: string;
        readonly bucket: string;
        /** Origine du domaine public des photos, sans barre finale. */
        readonly publicBaseUrl: string;
        /** Point d'accès de l'API S3 du compte, seul hôte qui accepte les URL présignées. */
        readonly endpoint: string;
      }
    | undefined;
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
    r2:
      env.R2_ACCOUNT_ID &&
      env.R2_ACCESS_KEY_ID &&
      env.R2_SECRET_ACCESS_KEY &&
      env.R2_BUCKET &&
      env.R2_PUBLIC_BASE_URL
        ? {
            accountId: env.R2_ACCOUNT_ID,
            accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY,
            bucket: env.R2_BUCKET,
            publicBaseUrl: env.R2_PUBLIC_BASE_URL,
            endpoint: `https://${env.R2_ACCOUNT_ID}${env.R2_JURISDICTION === 'eu' ? '.eu' : ''}.r2.cloudflarestorage.com`,
          }
        : undefined,
  };
}

/** Base des photos : une origine, ou un chemin de l'app (`…/photos`), concaténée telle quelle. */
function isPublicBase(url: string): boolean {
  const parsed = URL.parse(url);
  if (!parsed) return false;
  if (url === parsed.origin) return true;
  return !parsed.pathname.endsWith('/') && url === parsed.origin + parsed.pathname;
}
