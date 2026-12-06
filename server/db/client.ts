import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.js';

export type PostgresDatabase = NodePgDatabase<typeof schema> & { readonly $client: Pool };

/** Pool partagé par le processus : requêtes simples et transactions interactives sur le même Postgres. */
export function createDatabase(databaseUrl: string): PostgresDatabase {
  const pool = new Pool({ connectionString: databaseUrl });
  // Sans écouteur, un client inactif coupé par le serveur lèverait une erreur qui arrête le processus.
  pool.on('error', (error: Error) => {
    console.error('PostgreSQL : connexion inactive perdue', { message: error.message });
  });
  return drizzle({ client: pool, schema });
}
