import type { Context } from 'hono';
import { randomBytes } from 'node:crypto';
import { createApp } from './app';
import { createAuth } from './auth/auth';
import { emailSenderFor } from './auth/email';
import { createDatabase } from './db/client';
import { createDrizzleFavoriteStore } from './db/drizzle-favorite-store';
import { createDrizzleRateLimiter } from './db/drizzle-rate-limiter';
import { createDrizzleStore } from './db/drizzle-store';
import type { ServerEnv } from './env';
import { createInMemoryFavoriteStore } from './favorites/favorite-store';
import { importRecipeFromUrl } from './importer';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from './rate-limit';
import { createInMemoryStore } from './store';

export interface ComposeOptions {
  readonly env: ServerEnv;
  readonly fetch: typeof globalThis.fetch;
  /** IP lue sur la socket quand aucun proxy de confiance ne pose X-Forwarded-For. */
  readonly clientIp: (c: Context) => string;
}

/** Assemble l'API à partir de l'environnement validé : partagé par le serveur Node et Vercel. */
export function composeApp({ env, fetch, clientIp }: ComposeOptions) {
  const db = env.databaseUrl ? createDatabase(env.databaseUrl) : undefined;
  const rateLimiter = db ? createDrizzleRateLimiter(db) : createInMemoryRateLimiter();
  const store = db ? createDrizzleStore(db) : createInMemoryStore();

  if (!env.betterAuthSecret) {
    console.warn(
      'Auth : secret éphémère (aucun BETTER_AUTH_SECRET), sessions perdues au redémarrage',
    );
  }

  const auth = createAuth({
    database: db ? { kind: 'drizzle', db } : { kind: 'memory' },
    secret: env.betterAuthSecret ?? randomBytes(32).toString('base64url'),
    baseURL: env.betterAuthUrl,
    trustedOrigins: env.allowedOrigins,
    stage: env.stage,
    emailSender: emailSenderFor(env, fetch),
    google: env.google,
    rateLimiter,
    clock: systemClock,
  });

  return createApp({
    store,
    favorites: db ? createDrizzleFavoriteStore(db) : createInMemoryFavoriteStore(store),
    rateLimiter,
    importRecipe: (url) => importRecipeFromUrl(url),
    allowedOrigins: env.allowedOrigins,
    clock: systemClock,
    clientIp: env.trustProxy ? forwardedClientIp : clientIp,
    auth,
  });
}
