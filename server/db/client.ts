import { sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.js';

export type PostgresDatabase = NodePgDatabase<typeof schema> & { readonly $client: Pool };

/** `request` : une requête HTTP attend la réponse. `maintenance` : migration, purge, script d'exploitation. */
export type Workload = 'request' | 'maintenance';

/** Sans réponse de la base, la demande échoue au lieu d'attendre indéfiniment. */
const CONNECTION_TIMEOUT_MS = 5_000;

/**
 * Sans ces bornes, une instruction lente ou un verrou tenu occupe une connexion du pool jusqu'à
 * l'épuiser : toutes les requêtes suivantes attendent derrière.
 */
const REQUEST_TIMEOUTS = {
  statement_timeout: 15_000,
  lock_timeout: 5_000,
  idle_in_transaction_session_timeout: 30_000,
} as const satisfies PoolConfig;

export function poolOptions(databaseUrl: string, workload: Workload): PoolConfig {
  return {
    connectionString: databaseUrl,
    connectionTimeoutMillis: CONNECTION_TIMEOUT_MS,
    ...(workload === 'request' ? REQUEST_TIMEOUTS : {}),
  };
}

/** Pool partagé par le processus : requêtes simples et transactions interactives sur le même Postgres. */
export function createDatabase(
  databaseUrl: string,
  workload: Workload = 'maintenance',
): PostgresDatabase {
  const pool = new Pool(poolOptions(databaseUrl, workload));
  // Sans écouteur, un client inactif coupé par le serveur lèverait une erreur qui arrête le processus.
  pool.on('error', (error: Error) => {
    console.error('PostgreSQL : connexion inactive perdue', { message: error.message });
  });
  return drizzle({ client: pool, schema });
}

/** Aller-retour minimal : rejette si aucune connexion n'aboutit. */
export async function pingDatabase(db: PostgresDatabase): Promise<void> {
  await db.execute(sql`select 1`);
}
