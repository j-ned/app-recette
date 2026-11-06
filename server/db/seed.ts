import { neon } from '@neondatabase/serverless';
import * as dotenv from 'dotenv';
import { drizzle } from 'drizzle-orm/neon-http';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes';
import * as schema from './schema';
import { seedRecipes } from './seed-data';

dotenv.config({ quiet: true });

const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise pour le seed',
});

const inserted = await seedRecipes(drizzle({ client: neon(databaseUrl), schema }), INITIAL_RECIPES);
console.info(`${inserted} recette(s) de démonstration insérée(s)`);
