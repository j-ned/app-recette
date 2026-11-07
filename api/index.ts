import { composeApp } from '../server/compose';
import { parseEnv } from '../server/env';
import { restoreApiPath } from '../server/vercel/api-request';

// Construit une fois par instance (Fluid compute) : config, clients et stores, sans état par requête.
const app = composeApp({
  env: parseEnv(process.env),
  fetch,
  clientIp: () => 'inconnue',
});

export default {
  fetch: (request: Request) => app.fetch(restoreApiPath(request)),
};
