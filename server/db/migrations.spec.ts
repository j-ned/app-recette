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

  it('créent l’inventaire des envois de photos depuis zéro : colonnes, clé, lien au compte et index', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(await columnDetailsOf(client, 'uploads')).toEqual([
      {
        column_name: 'attached_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      },
      { column_name: 'byte_size', data_type: 'integer', is_nullable: 'NO', column_default: null },
      { column_name: 'content_type', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'created_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      },
      {
        column_name: 'expires_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      },
      { column_name: 'id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'owner_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'purpose', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'status',
        data_type: 'text',
        is_nullable: 'NO',
        column_default: "'pending'::text",
      },
    ]);
    expect(await primaryKeyOf(client, 'uploads')).toEqual(['id']);
    expect(await foreignKeysOf(client, 'uploads')).toEqual([
      {
        column_name: 'owner_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    const { rows } = await client.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE tablename = 'uploads' AND indexname <> 'uploads_pkey' ORDER BY indexname`,
    );
    expect(rows.map((row) => row.indexname)).toEqual([
      'uploads_owner_id_idx',
      'uploads_pending_expires_at_idx',
    ]);
    expect(
      rows.find((row) => row.indexname === 'uploads_pending_expires_at_idx')?.indexdef,
    ).toMatch(/\(expires_at\) WHERE \(status = 'pending'::text\)$/);
  });

  describe('contraintes de l’inventaire des envois', () => {
    const insertUpload = (values: string) =>
      client.exec(`
        INSERT INTO uploads (id, owner_id, purpose, content_type, byte_size, status, expires_at)
        VALUES ${values};
      `);

    it('acceptent un envoi en attente valide', async () => {
      client = new PGlite();
      await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
      await client.exec(
        `INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example')`,
      );
      expect(await publicTables(client)).toContain('uploads');

      await insertUpload(
        `('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', 'user-ana', 'recipe', 'image/webp', 1024, 'pending', '2026-11-09T15:00:00Z')`,
      );

      expect((await client.query(`SELECT id, status FROM uploads`)).rows).toEqual([
        { id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', status: 'pending' },
      ]);
    });

    it.each([
      ['un usage inconnu', `'banner', 'image/webp', 1024, 'pending'`],
      ['un type PNG', `'recipe', 'image/png', 1024, 'pending'`],
      ['une taille nulle', `'recipe', 'image/webp', 0, 'pending'`],
      ['un statut inconnu', `'recipe', 'image/webp', 1024, 'deleted'`],
    ])('refusent %s', async (_case, columns) => {
      client = new PGlite();
      await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
      await client.exec(
        `INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example')`,
      );
      expect(await publicTables(client)).toContain('uploads');

      await expect(
        insertUpload(
          `('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', 'user-ana', ${columns}, '2026-11-09T15:00:00Z')`,
        ),
      ).rejects.toThrow(/violates check constraint/);
    });
  });

  it('gardent comptes, recettes, favoris et second facteur du schéma déployé (0000 → 0005), inventaire vide, effacé avec le compte', async () => {
    client = new PGlite();
    await migrateFrom(client, '0005_two_factor');
    await client.exec(`
      INSERT INTO users (id, name, email, two_factor_enabled)
      VALUES ('user-ana', 'Ana', 'ana@famille.example', TRUE);
      INSERT INTO two_factors (id, secret, backup_codes, user_id)
      VALUES ('tf-ana', 'secret-chiffre', 'codes-chiffres', 'user-ana');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana');
      INSERT INTO favorites (user_id, recipe_id) VALUES ('user-ana', 'soupe');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect((await client.query(`SELECT id, two_factor_enabled FROM users`)).rows).toEqual([
      { id: 'user-ana', two_factor_enabled: true },
    ]);
    expect((await client.query(`SELECT id, user_id FROM two_factors`)).rows).toEqual([
      { id: 'tf-ana', user_id: 'user-ana' },
    ]);
    expect((await client.query(`SELECT id, image_url, owner_id FROM recipes`)).rows).toEqual([
      { id: 'soupe', image_url: 'https://images.unsplash.com/s.jpg', owner_id: 'user-ana' },
    ]);
    expect((await client.query(`SELECT user_id, recipe_id FROM favorites`)).rows).toEqual([
      { user_id: 'user-ana', recipe_id: 'soupe' },
    ]);
    expect(await publicTables(client)).toContain('uploads');
    expect((await client.query(`SELECT * FROM uploads`)).rows).toEqual([]);
    await client.exec(`
      INSERT INTO uploads (id, owner_id, purpose, content_type, byte_size, expires_at)
      VALUES ('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', 'user-ana', 'avatar', 'image/jpeg', 2048,
        '2026-11-09T15:00:00Z');
    `);

    await client.exec(`DELETE FROM users WHERE id = 'user-ana'`);

    expect((await client.query(`SELECT * FROM uploads`)).rows).toEqual([]);
  });

  it('créent les tables des votes et des commentaires depuis zéro : colonnes, clés, liens en cascade et index', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(await columnDetailsOf(client, 'recipe_votes')).toEqual([
      { column_name: 'recipe_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'user_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'value', data_type: 'smallint', is_nullable: 'NO', column_default: null },
    ]);
    expect(await primaryKeyOf(client, 'recipe_votes')).toEqual(['user_id', 'recipe_id']);
    expect(await foreignKeysOf(client, 'recipe_votes')).toEqual([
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
    expect(await columnDetailsOf(client, 'recipe_comments')).toEqual([
      { column_name: 'author_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'body', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'created_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: 'now()',
      },
      {
        column_name: 'hidden_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      },
      { column_name: 'id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'kind', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'recipe_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'updated_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      },
    ]);
    expect(await primaryKeyOf(client, 'recipe_comments')).toEqual(['id']);
    expect(await foreignKeysOf(client, 'recipe_comments')).toEqual([
      {
        column_name: 'author_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
      {
        column_name: 'recipe_id',
        foreign_table: 'recipes',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    const { rows } = await client.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE tablename IN ('recipe_votes', 'recipe_comments') AND indexname NOT LIKE '%_pk%'
         AND indexname NOT LIKE '%_pkey' ORDER BY indexname`,
    );
    expect(rows.map((row) => row.indexname)).toEqual([
      'recipe_comments_author_id_idx',
      'recipe_comments_hidden_at_idx',
      'recipe_comments_page_idx',
      'recipe_votes_recipe_id_idx',
    ]);
    expect(rows.find((row) => row.indexname === 'recipe_comments_page_idx')?.indexdef).toMatch(
      /\(recipe_id, created_at DESC( NULLS LAST)?, id DESC( NULLS LAST)?\)$/,
    );
  });

  it('horodatent les commentaires à la milliseconde, comme une date JavaScript', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    const { rows } = await client.query(
      `SELECT column_name, datetime_precision FROM information_schema.columns
       WHERE table_name = 'recipe_comments' AND data_type LIKE 'timestamp%'
       ORDER BY column_name`,
    );
    expect(rows).toEqual([
      { column_name: 'created_at', datetime_precision: 3 },
      { column_name: 'hidden_at', datetime_precision: 3 },
      { column_name: 'updated_at', datetime_precision: 3 },
    ]);
  });

  describe('contraintes des votes et des commentaires', () => {
    const migratedWithAnaAndRecipe = async () => {
      client = new PGlite();
      await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
      expect(await publicTables(client)).toEqual(
        expect.arrayContaining(['recipe_comments', 'recipe_votes']),
      );
      await client.exec(`
        INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
        INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
          cook_time_minutes, servings, difficulty)
        VALUES ('soupe', 'Soupe', 'Déjà servie.', 'Tendances',
          'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile');
      `);
    };
    const insertVote = (value: string) =>
      client.exec(
        `INSERT INTO recipe_votes (user_id, recipe_id, value) VALUES ('user-ana', 'soupe', ${value})`,
      );
    const insertComment = (id: string, kind: string, body: string) =>
      client.query(
        `INSERT INTO recipe_comments (id, recipe_id, author_id, kind, body)
         VALUES ($1, 'soupe', 'user-ana', $2, $3)`,
        [id, kind, body],
      );

    it.each(['1', '-1'])('acceptent un vote valant %s', async (value) => {
      await migratedWithAnaAndRecipe();

      await insertVote(value);

      expect((await client.query(`SELECT value FROM recipe_votes`)).rows).toEqual([
        { value: Number(value) },
      ]);
    });

    it.each(['0', '2'])('refusent un vote valant %s', async (value) => {
      await migratedWithAnaAndRecipe();

      await expect(insertVote(value)).rejects.toThrow(/recipe_votes_value_check/);
    });

    it('refusent un second vote de la même personne sur la même recette', async () => {
      await migratedWithAnaAndRecipe();
      await insertVote('1');

      await expect(insertVote('-1')).rejects.toThrow(/recipe_votes_user_id_recipe_id_pk/);
    });

    it.each([
      ['un avis d’un caractère', 'avis', 'x'],
      ['une suggestion de 500 caractères accentués', 'suggestion', 'é'.repeat(500)],
    ])('acceptent %s', async (_case, kind, body) => {
      await migratedWithAnaAndRecipe();

      await insertComment('c-1', kind, body);

      expect((await client.query(`SELECT id, kind, body FROM recipe_comments`)).rows).toEqual([
        { id: 'c-1', kind, body },
      ]);
    });

    it.each([
      ['un type inconnu', 'autre', 'Très bon.', /recipe_comments_kind_check/],
      ['un texte vide', 'avis', '', /recipe_comments_body_check/],
      ['un texte de 501 caractères', 'avis', 'x'.repeat(501), /recipe_comments_body_check/],
    ])('refusent un commentaire avec %s', async (_case, kind, body, constraint) => {
      await migratedWithAnaAndRecipe();

      await expect(insertComment('c-1', kind, body)).rejects.toThrow(constraint);
    });
  });

  it('effacent les votes et les commentaires avec leur recette ou avec leur auteur, sans toucher aux autres', async () => {
    client = new PGlite();
    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
    expect(await publicTables(client)).toEqual(
      expect.arrayContaining(['recipe_comments', 'recipe_votes']),
    );
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES
        ('user-ana', 'Ana', 'ana@famille.example'),
        ('user-bob', 'Bob', 'bob@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES
        ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
          'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana'),
        ('demo', 'Recette de démonstration', 'Sans auteur.', 'Tendances',
          'https://images.unsplash.com/d.jpg', 5, 5, 2, 'Facile', NULL),
        ('tarte', 'Tarte de Bob', 'Déjà servie.', 'Tendances',
          'https://images.unsplash.com/t.jpg', 5, 5, 2, 'Facile', 'user-bob');
      INSERT INTO recipe_votes (user_id, recipe_id, value) VALUES
        ('user-ana', 'demo', 1), ('user-bob', 'demo', -1), ('user-bob', 'tarte', 1);
      INSERT INTO recipe_comments (id, recipe_id, author_id, kind, body) VALUES
        ('c-ana-demo', 'demo', 'user-ana', 'avis', 'Très bon.'),
        ('c-bob-demo', 'demo', 'user-bob', 'suggestion', 'Moins de sel.'),
        ('c-bob-tarte', 'tarte', 'user-bob', 'avis', 'Ma préférée.');
    `);

    await client.exec(`DELETE FROM recipes WHERE id = 'tarte'`);
    await client.exec(`DELETE FROM users WHERE id = 'user-ana'`);

    expect((await client.query(`SELECT user_id, recipe_id, value FROM recipe_votes`)).rows).toEqual(
      [{ user_id: 'user-bob', recipe_id: 'demo', value: -1 }],
    );
    expect((await client.query(`SELECT id FROM recipe_comments ORDER BY id`)).rows).toEqual([
      { id: 'c-bob-demo' },
    ]);
  });

  it('gardent comptes, recettes, favoris et envois du schéma déployé (0000 → 0006), votes et commentaires vides', async () => {
    client = new PGlite();
    await migrateFrom(client, '0006_uploads');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana');
      INSERT INTO favorites (user_id, recipe_id) VALUES ('user-ana', 'soupe');
      INSERT INTO uploads (id, owner_id, purpose, content_type, byte_size, expires_at)
      VALUES ('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', 'user-ana', 'avatar', 'image/jpeg', 2048,
        '2026-11-09T15:00:00Z');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect((await client.query(`SELECT id, email FROM users`)).rows).toEqual([
      { id: 'user-ana', email: 'ana@famille.example' },
    ]);
    expect((await client.query(`SELECT id, owner_id FROM recipes`)).rows).toEqual([
      { id: 'soupe', owner_id: 'user-ana' },
    ]);
    expect((await client.query(`SELECT user_id, recipe_id FROM favorites`)).rows).toEqual([
      { user_id: 'user-ana', recipe_id: 'soupe' },
    ]);
    expect((await client.query(`SELECT id, owner_id FROM uploads`)).rows).toEqual([
      { id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', owner_id: 'user-ana' },
    ]);
    expect(await publicTables(client)).toEqual(
      expect.arrayContaining(['recipe_comments', 'recipe_votes']),
    );
    expect((await client.query(`SELECT * FROM recipe_votes`)).rows).toEqual([]);
    expect((await client.query(`SELECT * FROM recipe_comments`)).rows).toEqual([]);
  });

  it('ajoutent rôle, bannissement et motif aux comptes, et l’usurpation aux sessions, depuis zéro', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    const adminColumns = ['ban_expires', 'ban_reason', 'banned', 'role'];
    expect(
      (await columnDetailsOf(client, 'users')).filter((column) =>
        adminColumns.includes(column.column_name),
      ),
    ).toEqual([
      {
        column_name: 'ban_expires',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
      },
      { column_name: 'ban_reason', data_type: 'text', is_nullable: 'YES', column_default: null },
      { column_name: 'banned', data_type: 'boolean', is_nullable: 'NO', column_default: 'false' },
      { column_name: 'role', data_type: 'text', is_nullable: 'NO', column_default: "'user'::text" },
    ]);
    expect(
      (await columnDetailsOf(client, 'sessions')).filter(
        (column) => column.column_name === 'impersonated_by',
      ),
    ).toEqual([
      {
        column_name: 'impersonated_by',
        data_type: 'text',
        is_nullable: 'YES',
        column_default: null,
      },
    ]);
  });

  it('donnent le rôle user et l’état non banni aux comptes du schéma déployé (0000 → 0007), sessions intactes', async () => {
    client = new PGlite();
    await migrateFrom(client, '0007_hesitant_puff_adder');
    await client.exec(`
      INSERT INTO users (id, name, email, two_factor_enabled)
      VALUES ('user-ana', 'Ana', 'ana@famille.example', TRUE);
      INSERT INTO sessions (id, token, expires_at, user_id)
      VALUES ('session-ana', 'jeton-ana', '2026-12-01T10:00:00Z', 'user-ana');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(
      (
        await client.query(
          `SELECT id, two_factor_enabled, role, banned, ban_reason, ban_expires FROM users`,
        )
      ).rows,
    ).toEqual([
      {
        id: 'user-ana',
        two_factor_enabled: true,
        role: 'user',
        banned: false,
        ban_reason: null,
        ban_expires: null,
      },
    ]);
    expect((await client.query(`SELECT id, user_id, impersonated_by FROM sessions`)).rows).toEqual([
      { id: 'session-ana', user_id: 'user-ana', impersonated_by: null },
    ]);
  });

  it.each(['owner', 'Admin', ''])(
    'refusent le rôle « %s », hors de user et admin',
    async (role) => {
      client = new PGlite();
      await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
      await client.exec(
        `INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example')`,
      );

      await expect(
        client.query(`UPDATE users SET role = $1 WHERE id = 'user-ana'`, [role]),
      ).rejects.toThrow('users_role_check');
    },
  );

  it('acceptent les rôles user et admin', async () => {
    client = new PGlite();
    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
    await client.exec(`
      INSERT INTO users (id, name, email, role) VALUES
        ('user-ana', 'Ana', 'ana@famille.example', 'admin'),
        ('user-bob', 'Bob', 'bob@famille.example', 'user');
    `);

    expect((await client.query(`SELECT id, role FROM users ORDER BY id`)).rows).toEqual([
      { id: 'user-ana', role: 'admin' },
      { id: 'user-bob', role: 'user' },
    ]);
  });

  it('ajoutent la date de masquage, nullable, aux recettes et aux commentaires', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    const { rows } = await client.query(
      `SELECT table_name, data_type, is_nullable, column_default, datetime_precision
       FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'hidden_at' ORDER BY table_name`,
    );
    expect(rows).toEqual([
      {
        table_name: 'recipe_comments',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
        datetime_precision: 3,
      },
      {
        table_name: 'recipes',
        data_type: 'timestamp with time zone',
        is_nullable: 'YES',
        column_default: null,
        datetime_precision: 3,
      },
    ]);
  });

  it('laissent visibles les recettes et commentaires du schéma déployé (0000 → 0008)', async () => {
    client = new PGlite();
    await migrateFrom(client, '0008_curious_the_hood');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana');
      INSERT INTO recipe_comments (id, recipe_id, author_id, kind, body)
      VALUES ('c-ana', 'soupe', 'user-ana', 'avis', 'Parfaite.');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect((await client.query(`SELECT * FROM recipes`)).rows).toEqual([
      expect.objectContaining({ id: 'soupe', owner_id: 'user-ana', hidden_at: null }),
    ]);
    expect((await client.query(`SELECT * FROM recipe_comments`)).rows).toEqual([
      expect.objectContaining({ id: 'c-ana', body: 'Parfaite.', hidden_at: null }),
    ]);
  });

  it('indexent les seuls contenus masqués, du plus récent au plus ancien', async () => {
    client = new PGlite();

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    const { rows } = await client.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname LIKE '%hidden_at%' ORDER BY indexname`,
    );
    const partialOnHiddenAt: unknown = expect.stringMatching(
      /\(hidden_at DESC( NULLS LAST)?, id DESC( NULLS LAST)?\) WHERE \(hidden_at IS NOT NULL\)$/,
    );
    expect(rows).toEqual([
      { indexname: 'recipe_comments_hidden_at_idx', indexdef: partialOnHiddenAt },
      { indexname: 'recipes_hidden_at_idx', indexdef: partialOnHiddenAt },
    ]);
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
