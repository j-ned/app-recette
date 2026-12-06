import { serve } from '@hono/node-server';
import { getConnInfo } from '@hono/node-server/conninfo';
import * as dotenv from 'dotenv';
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

const api = composeApp({
  env,
  fetch,
  clientIp: (c) => getConnInfo(c).remote.address ?? 'inconnue',
});
const site = withStaticSite(api, {
  root: STATIC_ROOT,
  connectSources: env.r2 ? [env.r2.endpoint] : [],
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
