import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import * as dotenv from 'dotenv';
import type { Context } from 'hono';
import { createApp } from './app';
import { createDatabase } from './db/client';
import { createDrizzleRateLimiter } from './db/drizzle-rate-limiter';
import { createDrizzleStore } from './db/drizzle-store';
import { parseEnv } from './env';
import { importRecipeFromUrl } from './importer';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from './rate-limit';
import { createInMemoryStore } from './store';

dotenv.config({ quiet: true });

const env = parseEnv(process.env);
const db = env.databaseUrl ? createDatabase(env.databaseUrl) : undefined;
console.info(db ? 'Store : PostgreSQL Neon (Drizzle)' : 'Store : mémoire (aucune DATABASE_URL)');

const socketIp = (c: Context): string => getConnInfo(c).remote.address ?? 'inconnue';

const app = createApp({
  store: db ? createDrizzleStore(db) : createInMemoryStore(),
  rateLimiter: db ? createDrizzleRateLimiter(db) : createInMemoryRateLimiter(),
  importRecipe: (url) => importRecipeFromUrl(url),
  allowedOrigins: env.allowedOrigins,
  clock: systemClock,
  clientIp: env.trustProxy ? forwardedClientIp : socketIp,
});

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.info(`API démarrée sur http://localhost:${info.port}`);
});
