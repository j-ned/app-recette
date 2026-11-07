import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import * as dotenv from 'dotenv';
import type { Context } from 'hono';
import { randomBytes } from 'node:crypto';
import { createApp } from './app';
import { createAuth } from './auth/auth';
import { DevLogEmailSender } from './auth/email';
import { createDatabase } from './db/client';
import { createDrizzleFavoriteStore } from './db/drizzle-favorite-store';
import { createDrizzleRateLimiter } from './db/drizzle-rate-limiter';
import { createDrizzleStore } from './db/drizzle-store';
import { parseEnv } from './env';
import { importRecipeFromUrl } from './importer';
import { createInMemoryFavoriteStore } from './favorites/favorite-store';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from './rate-limit';
import { createInMemoryStore } from './store';

dotenv.config({ quiet: true });

const env = parseEnv(process.env);
const db = env.databaseUrl ? createDatabase(env.databaseUrl) : undefined;
console.info(db ? 'Store : PostgreSQL Neon (Drizzle)' : 'Store : mémoire (aucune DATABASE_URL)');

// Les liens d'email portent des jetons d'accès : jamais dans les journaux d'un étage déployé.
if (env.stage !== 'local') {
  throw new Error(`Envoi d'emails non configuré pour l'étage ${env.stage}`);
}

if (!env.betterAuthSecret) {
  console.warn(
    'Auth : secret éphémère (aucun BETTER_AUTH_SECRET), sessions perdues au redémarrage',
  );
}

const rateLimiter = db ? createDrizzleRateLimiter(db) : createInMemoryRateLimiter();

const auth = createAuth({
  database: db ? { kind: 'drizzle', db } : { kind: 'memory' },
  secret: env.betterAuthSecret ?? randomBytes(32).toString('base64url'),
  baseURL: env.betterAuthUrl,
  trustedOrigins: env.allowedOrigins,
  stage: env.stage,
  emailSender: new DevLogEmailSender(),
  rateLimiter,
  clock: systemClock,
});

const socketIp = (c: Context): string => getConnInfo(c).remote.address ?? 'inconnue';

const store = db ? createDrizzleStore(db) : createInMemoryStore();

const app = createApp({
  store,
  favorites: db ? createDrizzleFavoriteStore(db) : createInMemoryFavoriteStore(store),
  rateLimiter,
  importRecipe: (url) => importRecipeFromUrl(url),
  allowedOrigins: env.allowedOrigins,
  clock: systemClock,
  clientIp: env.trustProxy ? forwardedClientIp : socketIp,
  auth,
});

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.info(`API démarrée sur http://localhost:${info.port}`);
});
