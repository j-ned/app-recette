import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, describe, expect, it } from 'vitest';
import * as schema from './schema';

/** DDL exécutée au démarrage par l'ancien serveur, avant les migrations versionnées. */
const LEGACY_DDL = `
  CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, synopsis TEXT NOT NULL, category TEXT NOT NULL,
    image_url TEXT NOT NULL, banner_url TEXT, prep_time_minutes INTEGER NOT NULL,
    cook_time_minutes INTEGER NOT NULL, servings INTEGER NOT NULL, difficulty TEXT NOT NULL,
    match_percentage INTEGER NOT NULL DEFAULT 98, tags JSONB NOT NULL DEFAULT '[]'::jsonb,
    calories_per_serving INTEGER, is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
    ingredients JSONB NOT NULL DEFAULT '[]'::jsonb, steps JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
    cook_time_minutes, servings, difficulty)
  VALUES ('ancienne', 'Recette existante', 'Déjà en base.', 'Tendances',
    'https://images.unsplash.com/x.jpg', 5, 5, 1, 'Facile');
`;

describe('migrations', () => {
  let client: PGlite;

  afterEach(async () => {
    await client.close();
  });

  it('s’appliquent sur une base vide', async () => {
    client = new PGlite();
    const db = drizzle({ client, schema });

    await migrate(db, { migrationsFolder: 'server/db/migrations' });

    expect(await db.select().from(schema.recipes)).toEqual([]);
  });

  it('s’appliquent sur une base créée par l’ancien serveur sans perdre de données', async () => {
    client = new PGlite();
    await client.exec(LEGACY_DDL);
    const db = drizzle({ client, schema });

    await migrate(db, { migrationsFolder: 'server/db/migrations' });

    const rows = await db.select({ id: schema.recipes.id }).from(schema.recipes);
    expect(rows).toEqual([{ id: 'ancienne' }]);
  });
});
