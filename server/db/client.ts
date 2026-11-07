import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import type { AppDatabase } from './drizzle-store.js';
import * as schema from './schema.js';

/** Driver HTTP Neon : adapté au serverless (pas de pool à maintenir entre invocations). */
export function createDatabase(databaseUrl: string): AppDatabase {
  return drizzle({ client: neon(databaseUrl), schema });
}
