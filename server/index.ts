import { serve } from '@hono/node-server';
import * as dotenv from 'dotenv';
import { createApp } from './app';
import { createStore } from './db';
import { parseEnv } from './env';
import { importRecipeFromUrl } from './importer';

dotenv.config({ quiet: true });

const env = parseEnv(process.env);
const app = createApp({
  store: await createStore(env.databaseUrl),
  importRecipe: importRecipeFromUrl,
  allowedOrigins: env.allowedOrigins,
});

serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.info(`API démarrée sur http://localhost:${info.port}`);
});
