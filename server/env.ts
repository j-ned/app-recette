import { z } from 'zod';

const RawEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    DATABASE_URL: z
      .string()
      .trim()
      .transform((v) => v || undefined)
      .pipe(z.url({ protocol: /^postgres(ql)?$/ }).optional())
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
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return;
    if (!env.DATABASE_URL) {
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'requis en production' });
    }
    if (!env.ALLOWED_ORIGINS?.length) {
      ctx.addIssue({ code: 'custom', path: ['ALLOWED_ORIGINS'], message: 'requis en production' });
    }
  });

export interface ServerEnv {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly databaseUrl: string | undefined;
  readonly allowedOrigins: readonly string[];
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
    allowedOrigins: env.ALLOWED_ORIGINS ?? ['http://localhost:4200'],
  };
}
