import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import * as dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { composeApp } from './compose.js';
import { parseEnv } from './env.js';
import { withStaticSite } from './node/site.js';

dotenv.config({ quiet: true });

/** Sortie de `ng build`, relative au dossier de lancement (racine du dépôt ou de l'image). */
const STATIC_ROOT = 'dist/app-recette/browser';

const env = parseEnv(process.env);
console.info(
  env.databaseUrl ? 'Store : PostgreSQL (Drizzle)' : 'Store : mémoire (aucune DATABASE_URL)',
);

// Le serveur construit a son processus d'import à côté de lui ; lancé depuis les sources
// (`pnpm server`), il n'en a pas et importe dans son propre processus.
const importWorkerPath = fileURLToPath(new URL('./import-worker.mjs', import.meta.url));
const hasImportWorker = existsSync(importWorkerPath);
if (env.nodeEnv === 'production' && !hasImportWorker) {
  throw new Error(`Processus d'import introuvable : ${importWorkerPath}`);
}

const api = composeApp({
  env,
  fetch,
  ...(hasImportWorker ? { importWorkerPath } : {}),
  clientIp: (c) => getConnInfo(c).remote.address ?? 'inconnue',
});
const site = withStaticSite(api, {
  root: STATIC_ROOT,
  connectSources: env.r2 ? [env.r2.endpoint] : [],
  publicOrigin: env.betterAuthUrl,
});

const server = serve({ fetch: site.fetch, port: env.port }, (info) => {
  console.info(`Serveur démarré sur http://localhost:${info.port}`);
});

// `docker stop` envoie SIGTERM : on finit les requêtes en cours avant de sortir.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.once(signal, () => {
    console.info(`${signal} reçu : arrêt du serveur`);
    server.close((error) => {
      if (error) console.error('Arrêt du serveur en erreur', { message: error.message });
      process.exit(error ? 1 : 0);
    });
  });
}
