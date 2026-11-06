import { z } from 'zod';

const DEFAULT_ORIGIN = 'http://localhost:4200';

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
    TRUST_PROXY: z.enum(['true', 'false']).optional(),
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
    BETTER_AUTH_SECRET: optionalString.pipe(z.string().min(32).optional()).optional(),
    BETTER_AUTH_URL: optionalString.pipe(z.url().optional()).optional(),
  })
  .superRefine((env, ctx) => {
    const stage = stageOf(env);
    if (stage === 'local') return;
    const required = {
      DATABASE_URL: env.DATABASE_URL,
      ALLOWED_ORIGINS: env.ALLOWED_ORIGINS?.length ? env.ALLOWED_ORIGINS : undefined,
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: env.BETTER_AUTH_URL,
    };
    for (const [name, value] of Object.entries(required)) {
      if (value === undefined) {
        ctx.addIssue({ code: 'custom', path: [name], message: `requis en ${stage}` });
      }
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
}

function stageOf(env: {
  readonly NODE_ENV: ServerEnv['nodeEnv'];
  readonly VERCEL_ENV?: string | undefined;
}): Stage {
  if (env.VERCEL_ENV === 'preview') return 'preview';
  return env.NODE_ENV === 'production' ? 'production' : 'local';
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
    trustProxy: env.TRUST_PROXY ? env.TRUST_PROXY === 'true' : env.VERCEL === '1',
    stage: stageOf(env),
    betterAuthSecret: env.BETTER_AUTH_SECRET,
    betterAuthUrl: env.BETTER_AUTH_URL ?? DEFAULT_ORIGIN,
  };
}
