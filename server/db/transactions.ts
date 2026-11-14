import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import type { AppDatabase } from './drizzle-store.js';
import * as schema from './schema.js';

/** Exécute `work` dans une transaction ; `tx` est la seule base utilisable à l'intérieur. */
export type Transact = <T>(work: (tx: AppDatabase) => Promise<T>) => Promise<T>;

/** Le driver HTTP Neon n'a pas de transaction interactive : un pool WebSocket par transaction. */
export function neonTransactions(databaseUrl: string): Transact {
  return async (work) => {
    const pool = new Pool({ connectionString: databaseUrl });
    // Sans écouteur, une connexion inactive coupée lèverait une erreur hors de toute promesse.
    pool.on('error', (error: Error) => {
      console.error('Transaction Neon : connexion perdue', { message: error.message });
    });
    try {
      return await drizzle({ client: pool, schema }).transaction(work);
    } finally {
      await pool.end();
    }
  };
}
