import * as dotenv from 'dotenv';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { createDatabase } from './client.js';
import { seedRecipes } from './seed-data.js';

dotenv.config({ quiet: true });

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise pour le seed',
});

const db = createDatabase(databaseUrl);
try {
  const inserted = await seedRecipes(db, INITIAL_RECIPES);
  console.info(`${inserted} recette(s) de démonstration insérée(s)`);
} finally {
  await db.$client.end();
}
