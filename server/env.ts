import { z } from 'zod';

const DEFAULT_ORIGIN = 'http://localhost:4200';
const BUCKET_NAME = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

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
    // Étage déclaré par l'hébergement ; absent, il se déduit de NODE_ENV.
    APP_STAGE: z.enum(['local', 'preview', 'production']).optional(),
    TRUST_PROXY: optionalString.pipe(z.enum(['true', 'false']).optional()).optional(),
    // Nom d'en-tête HTTP (token RFC 9110) ; Node présente les en-têtes en minuscules.
    CLIENT_IP_HEADER: optionalString
      .pipe(
        z
          .string()
          .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/)
          .transform((v) => v.toLowerCase())
          .optional(),
      )
      .optional(),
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
    BETTER_AUTH_SECRET: optionalString.pipe(z.string().min(32).optional()).optional(),
    BETTER_AUTH_URL: optionalString.pipe(z.url().optional()).optional(),
    GOOGLE_CLIENT_ID: optionalString.optional(),
    GOOGLE_CLIENT_SECRET: optionalString.optional(),
    RESEND_API_KEY: optionalString.optional(),
    EMAIL_FROM: optionalString
      .pipe(z.string().refine(isSender, 'expéditeur invalide').optional())
      .optional(),
    S3_ENDPOINT: optionalString
      .pipe(
        z
          .url({ protocol: /^https$/ })
          .refine(isOrigin, 'origine https seule, sans identifiants, chemin ni requête')
          .optional(),
      )
      .optional(),
    S3_ACCESS_KEY_ID: optionalString.optional(),
    S3_SECRET_ACCESS_KEY: optionalString.optional(),
    S3_BUCKET: optionalString.pipe(z.string().regex(BUCKET_NAME).optional()).optional(),
    S3_PUBLIC_BASE_URL: optionalString
      .pipe(
        z
          .url({ protocol: /^https$/ })
          .refine(isPublicBase, 'URL https sans barre finale, ni requête ni fragment')
          .optional(),
      )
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
    requirePair(
      {
        S3_ENDPOINT: env.S3_ENDPOINT,
        S3_ACCESS_KEY_ID: env.S3_ACCESS_KEY_ID,
        S3_SECRET_ACCESS_KEY: env.S3_SECRET_ACCESS_KEY,
        S3_BUCKET: env.S3_BUCKET,
        S3_PUBLIC_BASE_URL: env.S3_PUBLIC_BASE_URL,
      },
      stage === 'production',
    );
    if (stage === 'local') return;
    const required = {
      DATABASE_URL: env.DATABASE_URL,
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS?.length ? true : undefined,
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL,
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
  /**
   * En-tête posé par le dernier proxy de confiance avec l'IP du visiteur (`cf-connecting-ip`
   * derrière le tunnel Cloudflare, où X-Forwarded-For ne porte que le connecteur).
   */
  readonly clientIpHeader: string | undefined;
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
  readonly APP_STAGE?: Stage | undefined;
}): Stage {
  return env.APP_STAGE ?? (env.NODE_ENV === 'production' ? 'production' : 'local');
}

/** Valide l'environnement au démarrage ; le message ne cite que les noms de variables. */
export function parseEnv(raw: Record<string, string | undefined>): ServerEnv {
  const result = RawEnvSchema.safeParse(raw);
  if (!result.success) {
    const reasons = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`Configuration invalide — ${reasons.join(' ; ')}`);
  }
  const env = result.data;
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    allowedOrigins: env.ALLOWED_ORIGINS ?? [DEFAULT_ORIGIN],
    trustProxy: env.TRUST_PROXY === 'true',
    clientIpHeader: env.CLIENT_IP_HEADER,
    stage: stageOf(env),
    betterAuthSecret: env.BETTER_AUTH_SECRET,
    betterAuthUrl: env.BETTER_AUTH_URL ?? DEFAULT_ORIGIN,
    google:
      env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET }
        : undefined,
    resend:
      env.RESEND_API_KEY && env.EMAIL_FROM
        ? { apiKey: env.RESEND_API_KEY, from: env.EMAIL_FROM }
        : undefined,
    r2:
      env.S3_ENDPOINT &&
      env.S3_ACCESS_KEY_ID &&
      env.S3_SECRET_ACCESS_KEY &&
      env.S3_BUCKET &&
      env.S3_PUBLIC_BASE_URL
        ? {
            accessKeyId: env.S3_ACCESS_KEY_ID,
            secretAccessKey: env.S3_SECRET_ACCESS_KEY,
            bucket: env.S3_BUCKET,
            publicBaseUrl: env.S3_PUBLIC_BASE_URL,
            endpoint: env.S3_ENDPOINT,
          }
        : undefined,
  };
}

/** Point d'accès S3 : une origine nue (`https://hôte[:port]`), la clé d'objet étant ajoutée par l'adaptateur. */
function isOrigin(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed !== null && url === parsed.origin;
}

/** Base des photos : une origine, ou un chemin de l'app (`…/photos`), concaténée telle quelle. */
function isPublicBase(url: string): boolean {
  const parsed = URL.parse(url);
  if (!parsed) return false;
  if (url === parsed.origin) return true;
  return !parsed.pathname.endsWith('/') && url === parsed.origin + parsed.pathname;
}
