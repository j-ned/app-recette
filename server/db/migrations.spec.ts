import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import * as schema from './schema.js';

const MIGRATIONS = 'server/db/migrations';
const AUTH_TABLES = ['accounts', 'sessions', 'users', 'verifications'];
const AUTH_INDEXES = [
  'accounts_user_id_idx',
  'sessions_user_id_idx',
  'verifications_identifier_idx',
];

const JournalSchema = z.looseObject({ entries: z.array(z.looseObject({ tag: z.string() })) });

/** Reconstitue le dossier de migrations tel qu'il était à un tag donné (schéma déjà déployé). */
async function migrationsUpTo(lastTag: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'migrations-'));
  await cp(MIGRATIONS, folder, { recursive: true });
  const journalPath = join(folder, 'meta', '_journal.json');
  const journal = JournalSchema.parse(JSON.parse(await readFile(journalPath, 'utf8')));
  const lastIndex = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (lastIndex < 0) throw new Error(`migration ${lastTag} absente du journal`);
  const entries = journal.entries.slice(0, lastIndex + 1);
  await writeFile(journalPath, JSON.stringify({ ...journal, entries }));
  return folder;
}

async function publicTables(client: PGlite): Promise<readonly string[]> {
  const { rows } = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' ORDER BY table_name`,
  );
  return rows.map((row) => row.table_name);
}

async function publicIndexes(client: PGlite): Promise<readonly string[]> {
  const { rows } = await client.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' ORDER BY indexname`,
  );
  return rows.map((row) => row.indexname);
}

async function foreignKeysOf(client: PGlite, table: string) {
  const { rows } = await client.query(
    `SELECT kcu.column_name, ccu.table_name AS foreign_table, ccu.column_name AS foreign_column,
       rc.delete_rule
     FROM information_schema.referential_constraints rc
     JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = rc.constraint_name
     JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = rc.constraint_name
     WHERE kcu.table_name = $1
     ORDER BY kcu.column_name`,
    [table],
  );
  return rows;
}

async function primaryKeyOf(client: PGlite, table: string): Promise<readonly string[]> {
  const { rows } = await client.query<{ column_name: string }>(
    `SELECT kcu.column_name
     FROM information_schema.table_constraints tc
     JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name
     WHERE tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY'
     ORDER BY kcu.ordinal_position`,
    [table],
  );
  return rows.map((row) => row.column_name);
}

async function columnsOf(client: PGlite, table: string) {
  const { rows } = await client.query(
    `SELECT column_name, is_nullable FROM information_schema.columns
     WHERE table_name = $1 ORDER BY column_name`,
    [table],
  );
  return rows;
}

interface ColumnDetails {
  readonly column_name: string;
  readonly data_type: string;
  readonly is_nullable: 'YES' | 'NO';
  readonly column_default: string | null;
}

async function columnDetailsOf(client: PGlite, table: string) {
  const { rows } = await client.query<ColumnDetails>(
    `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns
     WHERE table_name = $1 ORDER BY column_name`,
    [table],
  );
  return rows;
}

async function uniqueIndexesOf(client: PGlite, table: string): Promise<readonly string[]> {
  const { rows } = await client.query<{ indexname: string }>(
    `SELECT i.relname AS indexname
     FROM pg_index x
     JOIN pg_class i ON i.oid = x.indexrelid
     JOIN pg_class t ON t.oid = x.indrelid
     WHERE t.relname = $1 AND x.indisunique AND NOT x.indisprimary
     ORDER BY i.relname`,
    [table],
  );
  return rows.map((row) => row.indexname);
}

async function migrateFrom(client: PGlite, lastTag: string): Promise<void> {
  const deployed = await migrationsUpTo(lastTag);
  try {
    await migrate(drizzle({ client, schema }), { migrationsFolder: deployed });
  } finally {
    await rm(deployed, { recursive: true, force: true });
  }
}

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

  it('créent les tables d’authentification et leurs index depuis zéro', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(await publicTables(client)).toEqual(expect.arrayContaining(AUTH_TABLES));
    expect(await publicIndexes(client)).toEqual(expect.arrayContaining(AUTH_INDEXES));
  });

  it('s’appliquent sur le schéma déployé (0000 + 0001) sans toucher aux données', async () => {
    client = new PGlite();
    const db = drizzle({ client, schema });
    const deployed = await migrationsUpTo('0001_rate_limits');
    try {
      await migrate(db, { migrationsFolder: deployed });
    } finally {
      await rm(deployed, { recursive: true, force: true });
    }
    await client.exec(`
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty)
      VALUES ('deployee', 'Recette en production', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/y.jpg', 10, 15, 4, 'Moyen');
      INSERT INTO rate_limits (key, window_start, count) VALUES ('write:203.0.113.7', 0, 3);
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const recipes = await client.query(`SELECT id, title, servings FROM recipes ORDER BY id`);
    const limits = await client.query(`SELECT key, count FROM rate_limits`);
    expect(recipes.rows).toEqual([{ id: 'deployee', title: 'Recette en production', servings: 4 }]);
    expect(limits.rows).toEqual([{ key: 'write:203.0.113.7', count: 3 }]);
    expect(await publicTables(client)).toEqual(expect.arrayContaining(AUTH_TABLES));
  });

  it('relient chaque recette à un auteur facultatif, supprimé avec son compte, depuis zéro', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    const { rows } = await client.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_name = 'recipes' AND column_name = 'owner_id'`,
    );
    expect(rows).toEqual([{ is_nullable: 'YES' }]);
    expect(await foreignKeysOf(client, 'recipes')).toEqual([
      {
        column_name: 'owner_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    expect(await publicIndexes(client)).toContain('recipes_owner_id_idx');
  });

  it('laissent sans auteur les recettes du schéma déployé (0000 → 0002), données intactes', async () => {
    client = new PGlite();
    const db = drizzle({ client, schema });
    const deployed = await migrationsUpTo('0002_auth_tables');
    try {
      await migrate(db, { migrationsFolder: deployed });
    } finally {
      await rm(deployed, { recursive: true, force: true });
    }
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, is_favorite)
      VALUES ('deployee', 'Recette en production', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/y.jpg', 10, 15, 4, 'Moyen', TRUE);
    `);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    const recipes = await client.query(`SELECT * FROM recipes`);
    const users = await client.query(`SELECT id, email FROM users`);
    expect(recipes.rows).toEqual([
      expect.objectContaining({
        id: 'deployee',
        title: 'Recette en production',
        servings: 4,
        is_favorite: true,
        owner_id: null,
      }),
    ]);
    expect(users.rows).toEqual([{ id: 'user-ana', email: 'ana@famille.example' }]);
  });

  it('créent la table des favoris par compte, liée aux comptes et aux recettes, depuis zéro', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(await columnsOf(client, 'favorites')).toEqual([
      { column_name: 'created_at', is_nullable: 'NO' },
      { column_name: 'recipe_id', is_nullable: 'NO' },
      { column_name: 'user_id', is_nullable: 'NO' },
    ]);
    expect(await primaryKeyOf(client, 'favorites')).toEqual(['user_id', 'recipe_id']);
    expect(await foreignKeysOf(client, 'favorites')).toEqual([
      {
        column_name: 'recipe_id',
        foreign_table: 'recipes',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
      {
        column_name: 'user_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    expect(await publicIndexes(client)).toContain('favorites_recipe_id_idx');
  });

  it('gardent la colonne de favori global et ses valeurs sur le schéma déployé (0000 → 0003)', async () => {
    client = new PGlite();
    await migrateFrom(client, '0003_recipes_owner');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, is_favorite, owner_id)
      VALUES
        ('favorite', 'Recette favorite', 'Déjà servie.', 'Tendances',
          'https://images.unsplash.com/y.jpg', 10, 15, 4, 'Moyen', TRUE, NULL),
        ('ordinaire', 'Recette d’Ana', 'Déjà servie.', 'Tendances',
          'https://images.unsplash.com/z.jpg', 5, 5, 2, 'Facile', FALSE, 'user-ana');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    const recipes = await client.query(
      `SELECT id, title, is_favorite, owner_id FROM recipes ORDER BY id`,
    );
    expect(recipes.rows).toEqual([
      { id: 'favorite', title: 'Recette favorite', is_favorite: true, owner_id: null },
      { id: 'ordinaire', title: 'Recette d’Ana', is_favorite: false, owner_id: 'user-ana' },
    ]);
    expect(await publicTables(client)).toContain('favorites');
    expect((await client.query(`SELECT * FROM favorites`)).rows).toEqual([]);
  });
  it('ajoutent la double authentification depuis zéro : drapeau du compte et table du second facteur', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(
      (await columnDetailsOf(client, 'users')).filter(
        (column) => column.column_name === 'two_factor_enabled',
      ),
    ).toEqual([
      {
        column_name: 'two_factor_enabled',
        data_type: 'boolean',
        is_nullable: 'NO',
        column_default: 'false',
      },
    ]);
    expect(await columnDetailsOf(client, 'two_factors')).toEqual([
      { column_name: 'backup_codes', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'failed_verification_count',
        data_type: 'integer',
        is_nullable: 'NO',
        column_default: '0',
      },
      { column_name: 'id', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'locked_until',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      },
      { column_name: 'secret', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'user_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'verified', data_type: 'boolean', is_nullable: 'NO', column_default: 'true' },
    ]);
    expect(await primaryKeyOf(client, 'two_factors')).toEqual(['id']);
    expect(await foreignKeysOf(client, 'two_factors')).toEqual([
      {
        column_name: 'user_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    expect(await uniqueIndexesOf(client, 'two_factors')).toEqual(['two_factors_user_id_idx']);
  });

  it('refusent un second facteur en double pour le même compte', async () => {
    client = new PGlite();
    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
    expect(await publicTables(client)).toContain('two_factors');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO two_factors (id, secret, backup_codes, user_id)
      VALUES ('tf-1', 'secret-chiffre', 'codes-chiffres', 'user-ana');
    `);

    await expect(
      client.exec(`
        INSERT INTO two_factors (id, secret, backup_codes, user_id)
        VALUES ('tf-2', 'autre-secret', 'autres-codes', 'user-ana');
      `),
    ).rejects.toThrow('two_factors_user_id_idx');
  });

  it('gardent comptes, sessions, recettes et favoris du schéma déployé (0000 → 0004), 2FA inactive', async () => {
    client = new PGlite();
    await migrateFrom(client, '0004_favorites');
    await client.exec(`
      INSERT INTO users (id, name, email, email_verified)
      VALUES ('user-ana', 'Ana', 'ana@famille.example', TRUE);
      INSERT INTO sessions (id, token, expires_at, user_id)
      VALUES ('session-ana', 'jeton-ana', '2026-12-01T10:00:00Z', 'user-ana');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana');
      INSERT INTO favorites (user_id, recipe_id) VALUES ('user-ana', 'soupe');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(await columnsOf(client, 'users')).toContainEqual({
      column_name: 'two_factor_enabled',
      is_nullable: 'NO',
    });
    const users = await client.query(
      `SELECT id, email, email_verified, two_factor_enabled FROM users`,
    );
    expect(users.rows).toEqual([
      {
        id: 'user-ana',
        email: 'ana@famille.example',
        email_verified: true,
        two_factor_enabled: false,
      },
    ]);
    expect((await client.query(`SELECT id, user_id FROM sessions`)).rows).toEqual([
      { id: 'session-ana', user_id: 'user-ana' },
    ]);
    expect((await client.query(`SELECT id, owner_id FROM recipes`)).rows).toEqual([
      { id: 'soupe', owner_id: 'user-ana' },
    ]);
    expect((await client.query(`SELECT user_id, recipe_id FROM favorites`)).rows).toEqual([
      { user_id: 'user-ana', recipe_id: 'soupe' },
    ]);
    expect((await client.query(`SELECT * FROM two_factors`)).rows).toEqual([]);
  });

  it('effacent le second facteur et les favoris avec le compte, sur le schéma migré depuis 0004', async () => {
    client = new PGlite();
    await migrateFrom(client, '0004_favorites');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty)
      VALUES ('demo', 'Recette de démonstration', 'Sans auteur.', 'Tendances',
        'https://images.unsplash.com/d.jpg', 5, 5, 2, 'Facile');
      INSERT INTO favorites (user_id, recipe_id) VALUES ('user-ana', 'demo');
    `);
    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
    expect(await publicTables(client)).toContain('two_factors');
    await client.exec(`
      INSERT INTO two_factors (id, secret, backup_codes, user_id)
      VALUES ('tf-ana', 'secret-chiffre', 'codes-chiffres', 'user-ana');
    `);

    await client.exec(`DELETE FROM users WHERE id = 'user-ana'`);

    expect((await client.query(`SELECT * FROM two_factors`)).rows).toEqual([]);
    expect((await client.query(`SELECT * FROM favorites`)).rows).toEqual([]);
    expect((await client.query(`SELECT id FROM recipes`)).rows).toEqual([{ id: 'demo' }]);
  });

  it('ne changent rien à une seconde application', async () => {
    client = new PGlite();
    const db = drizzle({ client, schema });
    await migrate(db, { migrationsFolder: MIGRATIONS });
    expect(await publicTables(client)).toContain('two_factors');
    await client.exec(`
      INSERT INTO users (id, name, email, two_factor_enabled)
      VALUES ('user-ana', 'Ana', 'ana@famille.example', TRUE);
      INSERT INTO two_factors (id, secret, backup_codes, user_id, verified)
      VALUES ('tf-ana', 'secret-chiffre', 'codes-chiffres', 'user-ana', TRUE);
    `);
    const tablesBefore = await publicTables(client);
    const indexesBefore = await publicIndexes(client);

    await migrate(db, { migrationsFolder: MIGRATIONS });

    expect(await publicTables(client)).toEqual(tablesBefore);
    expect(await publicIndexes(client)).toEqual(indexesBefore);
    expect((await client.query(`SELECT id, two_factor_enabled FROM users`)).rows).toEqual([
      { id: 'user-ana', two_factor_enabled: true },
    ]);
    expect(
      (
        await client.query(
          `SELECT id, user_id, verified, failed_verification_count FROM two_factors`,
        )
      ).rows,
    ).toEqual([
      { id: 'tf-ana', user_id: 'user-ana', verified: true, failed_verification_count: 0 },
    ]);
  });
});
