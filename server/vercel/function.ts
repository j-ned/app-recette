import { composeApp } from '../compose.js';
import { parseEnv } from '../env.js';
import { restoreApiPath } from './api-request.js';

// Construit une fois par instance (Fluid compute) : config, clients et stores, sans état par requête.
const app = composeApp({
  env: parseEnv(process.env),
  fetch,
  clientIp: () => 'inconnue',
});

/** Gestionnaire de la fonction Vercel, à la signature Web `{ fetch }` ; `api/index.mjs` le réexporte par défaut. */
export const vercelFunction = {
  fetch: (request: Request) => app.fetch(restoreApiPath(request)),
};
