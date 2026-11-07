import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import * as dotenv from 'dotenv';
import { composeApp } from './compose.js';
import { parseEnv } from './env.js';

dotenv.config({ quiet: true });

const env = parseEnv(process.env);
console.info(
  env.databaseUrl ? 'Store : PostgreSQL Neon (Drizzle)' : 'Store : mémoire (aucune DATABASE_URL)',
);

const app = composeApp({
  env,
  fetch,
  clientIp: (c) => getConnInfo(c).remote.address ?? 'inconnue',
});

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.info(`API démarrée sur http://localhost:${info.port}`);
});
