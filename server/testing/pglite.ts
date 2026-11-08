import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

const MIGRATIONS = 'server/db/migrations';

// Démarrer PGlite à vide coûte ~1,4 s (initdb) ; recharger un répertoire déjà migré, ~0,3 s.
let snapshot: Promise<File | Blob> | undefined;

async function migratedSnapshot(): Promise<File | Blob> {
  const client = new PGlite();
  try {
    await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS });
    return await client.dumpDataDir('none');
  } finally {
    await client.close();
  }
}

/** Une base Postgres neuve et isolée, migrée par les vraies migrations (une fois par worker). */
export async function migratedPglite(): Promise<PGlite> {
  snapshot ??= migratedSnapshot();
  return new PGlite({ loadDataDir: await snapshot });
}
