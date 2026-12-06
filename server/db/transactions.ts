import type { AppDatabase } from './drizzle-store.js';

/** Exécute `work` dans une transaction ; `tx` est la seule base utilisable à l'intérieur. */
export type Transact = <T>(work: (tx: AppDatabase) => Promise<T>) => Promise<T>;

/** Transactions interactives sur la base partagée (pool node-postgres). */
export function poolTransactions(db: AppDatabase): Transact {
  return (work) => db.transaction(work);
}
