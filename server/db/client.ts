import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import type { AppDatabase } from './drizzle-store';
import * as schema from './schema';

/** Driver HTTP Neon : adapté au serverless (pas de pool à maintenir entre invocations). */
export function createDatabase(databaseUrl: string): AppDatabase {
  return drizzle({ client: neon(databaseUrl), schema });
}
