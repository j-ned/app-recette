import { composeApp } from '../server/compose.js';
import { parseEnv } from '../server/env.js';
import { restoreApiPath } from '../server/vercel/api-request.js';

// Construit une fois par instance (Fluid compute) : config, clients et stores, sans état par requête.
const app = composeApp({
  env: parseEnv(process.env),
  fetch,
  clientIp: () => 'inconnue',
});

export default {
  fetch: (request: Request) => app.fetch(restoreApiPath(request)),
};
