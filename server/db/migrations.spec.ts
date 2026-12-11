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

// initdb (~1,4 s) puis les migrations, rejoués à chaque test, faisaient de ce fichier le plus lent de
// la suite : chaque état migré (jusqu'à un tag, ou entièrement) est calculé une fois par worker, puis
// rechargé (~0,3 s) dans une base neuve et isolée.
const FULLY_MIGRATED = '*';
const snapshots = new Map<string, Promise<File | Blob>>();

async function snapshotOf(state: string): Promise<File | Blob> {
  const client = new PGlite();
  try {
    if (state === FULLY_MIGRATED) {
      await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
    } else {
      await migrateFrom(client, state);
    }
    return await client.dumpDataDir('none');
  } finally {
    await client.close();
  }
}

/** Base neuve et isolée, migrée jusqu'au tag `state`, ou entièrement (`FULLY_MIGRATED`). */
async function pgliteAt(state: string): Promise<PGlite> {
  let snapshot = snapshots.get(state);
  if (!snapshot) {
    snapshot = snapshotOf(state);
    snapshots.set(state, snapshot);
  }
  return new PGlite({ loadDataDir: await snapshot });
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
    client = await pgliteAt(FULLY_MIGRATED);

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
    client = await pgliteAt(FULLY_MIGRATED);

    const { rows } = await client.query(
      `SELECT is_nullable FROM information_schema.columns
       WHERE table_name = 'recipes' AND column_name = 'owner_id'`,
    );
    expect(rows).toEqual([{ is_nullable: 'YES' }]);
    expect(
      (await foreignKeysOf(client, 'recipes')).filter(
        (key) => z.looseObject({ foreign_table: z.literal('users') }).safeParse(key).success,
      ),
    ).toEqual([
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
        owner_id: null,
      }),
    ]);
    expect(recipes.rows[0]).not.toHaveProperty('is_favorite');
    expect(users.rows).toEqual([{ id: 'user-ana', email: 'ana@famille.example' }]);
  });

  it('créent la table des favoris par compte, liée aux comptes et aux recettes, depuis zéro', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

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

  it('retirent la colonne de favori global du schéma déployé (0000 → 0003), recettes intactes', async () => {
    client = await pgliteAt('0003_recipes_owner');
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

    const recipes = await client.query(`SELECT id, title, owner_id FROM recipes ORDER BY id`);
    expect(recipes.rows).toEqual([
      { id: 'favorite', title: 'Recette favorite', owner_id: null },
      { id: 'ordinaire', title: 'Recette d’Ana', owner_id: 'user-ana' },
    ]);
    const kept = await client.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_name = 'recipes' AND column_name IN ('is_favorite', 'match_percentage')`,
    );
    expect(kept.rows).toEqual([{ column_name: 'match_percentage' }]);
    expect(await publicTables(client)).toContain('favorites');
    expect((await client.query(`SELECT * FROM favorites`)).rows).toEqual([]);
  });
  it('ajoutent la double authentification depuis zéro : drapeau du compte et table du second facteur', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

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
    client = await pgliteAt(FULLY_MIGRATED);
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
    client = await pgliteAt('0004_favorites');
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
    client = await pgliteAt('0004_favorites');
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
    client = await pgliteAt(FULLY_MIGRATED);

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
      client = await pgliteAt(FULLY_MIGRATED);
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
      client = await pgliteAt(FULLY_MIGRATED);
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
    client = await pgliteAt('0005_two_factor');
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
    client = await pgliteAt(FULLY_MIGRATED);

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
    client = await pgliteAt(FULLY_MIGRATED);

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
      client = await pgliteAt(FULLY_MIGRATED);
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
    client = await pgliteAt(FULLY_MIGRATED);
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
    client = await pgliteAt('0006_uploads');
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
    client = await pgliteAt(FULLY_MIGRATED);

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
    client = await pgliteAt('0007_hesitant_puff_adder');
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
      client = await pgliteAt(FULLY_MIGRATED);
      await client.exec(
        `INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example')`,
      );

      await expect(
        client.query(`UPDATE users SET role = $1 WHERE id = 'user-ana'`, [role]),
      ).rejects.toThrow('users_role_check');
    },
  );

  it('acceptent les rôles user et admin', async () => {
    client = await pgliteAt(FULLY_MIGRATED);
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
    client = await pgliteAt(FULLY_MIGRATED);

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
    client = await pgliteAt('0008_curious_the_hood');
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
    client = await pgliteAt(FULLY_MIGRATED);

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

  it('créent les tables des groupes, des adhésions et des invitations depuis zéro', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

    expect(await columnDetailsOf(client, 'groups')).toEqual([
      {
        column_name: 'created_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      },
      { column_name: 'description', data_type: 'text', is_nullable: 'YES', column_default: null },
      { column_name: 'id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'name', data_type: 'text', is_nullable: 'NO', column_default: null },
    ]);
    expect(await columnDetailsOf(client, 'group_members')).toEqual([
      { column_name: 'group_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      {
        column_name: 'joined_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      },
      { column_name: 'role', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'seq', data_type: 'bigint', is_nullable: 'NO', column_default: null },
      { column_name: 'user_id', data_type: 'text', is_nullable: 'NO', column_default: null },
    ]);
    expect(await columnDetailsOf(client, 'group_invitations')).toEqual([
      {
        column_name: 'created_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      },
      {
        column_name: 'expires_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      },
      { column_name: 'group_id', data_type: 'text', is_nullable: 'NO', column_default: null },
      { column_name: 'token_hash', data_type: 'text', is_nullable: 'NO', column_default: null },
    ]);
    expect(await primaryKeyOf(client, 'groups')).toEqual(['id']);
    expect(await primaryKeyOf(client, 'group_members')).toEqual(['group_id', 'user_id']);
    expect(await primaryKeyOf(client, 'group_invitations')).toEqual(['group_id']);
    expect(await foreignKeysOf(client, 'group_members')).toEqual([
      {
        column_name: 'group_id',
        foreign_table: 'groups',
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
    expect(await foreignKeysOf(client, 'group_invitations')).toEqual([
      {
        column_name: 'group_id',
        foreign_table: 'groups',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    const identity = await client.query(
      `SELECT is_identity, identity_generation FROM information_schema.columns
       WHERE table_name = 'group_members' AND column_name = 'seq'`,
    );
    expect(identity.rows).toEqual([{ is_identity: 'YES', identity_generation: 'ALWAYS' }]);
    const precisions = await client.query(
      `SELECT table_name, column_name, datetime_precision FROM information_schema.columns
       WHERE table_name IN ('groups', 'group_members', 'group_invitations')
         AND data_type LIKE 'timestamp%'
       ORDER BY table_name, column_name`,
    );
    expect(precisions.rows).toEqual([
      { table_name: 'group_invitations', column_name: 'created_at', datetime_precision: 3 },
      { table_name: 'group_invitations', column_name: 'expires_at', datetime_precision: 3 },
      { table_name: 'group_members', column_name: 'joined_at', datetime_precision: 3 },
      { table_name: 'groups', column_name: 'created_at', datetime_precision: 3 },
    ]);
    const indexes = await client.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE tablename IN ('groups', 'group_members', 'group_invitations')
         AND indexname NOT LIKE '%_pk' AND indexname NOT LIKE '%_pkey'
       ORDER BY indexname`,
    );
    expect(indexes.rows).toEqual([
      {
        indexname: 'group_invitations_token_hash_idx',
        indexdef: expect.stringMatching(/^CREATE UNIQUE INDEX .* \(token_hash\)$/) as unknown,
      },
      {
        indexname: 'group_members_one_owner_idx',
        indexdef: expect.stringMatching(
          /^CREATE UNIQUE INDEX .* \(group_id\) WHERE \(role = 'owner'::text\)$/,
        ) as unknown,
      },
      {
        indexname: 'group_members_user_id_idx',
        indexdef: expect.stringMatching(/^CREATE INDEX .* \(user_id\)$/) as unknown,
      },
    ]);
    const checks = await client.query(
      `SELECT conname FROM pg_constraint
       WHERE contype = 'c'
         AND conrelid IN ('groups'::regclass, 'group_members'::regclass,
           'group_invitations'::regclass)
       ORDER BY conname`,
    );
    expect(checks.rows).toEqual([
      { conname: 'group_invitations_token_hash_check' },
      { conname: 'group_members_role_check' },
      { conname: 'groups_description_check' },
      { conname: 'groups_name_check' },
    ]);
  });

  describe('contraintes des groupes', () => {
    const TOKEN_HASH = 'a'.repeat(43);

    const migratedWithAnaAndBob = async () => {
      client = await pgliteAt(FULLY_MIGRATED);
      await client.exec(`
        INSERT INTO users (id, name, email) VALUES
          ('user-ana', 'Ana', 'ana@famille.example'),
          ('user-bob', 'Bob', 'bob@famille.example');
      `);
    };
    const insertGroup = (id: string, name: string, description: string | null) =>
      client.query(
        `INSERT INTO groups (id, name, description, created_at)
         VALUES ($1, $2, $3, '2026-11-14T09:30:00.000Z')`,
        [id, name, description],
      );
    const insertMember = (groupId: string, userId: string, role: string) =>
      client.query(
        `INSERT INTO group_members (group_id, user_id, role, joined_at)
         VALUES ($1, $2, $3, '2026-11-14T09:30:00.000Z')`,
        [groupId, userId, role],
      );
    const insertInvitation = (groupId: string, tokenHash: string) =>
      client.query(
        `INSERT INTO group_invitations (group_id, token_hash, expires_at, created_at)
         VALUES ($1, $2, '2026-11-21T09:30:00.000Z', '2026-11-14T09:30:00.000Z')`,
        [groupId, tokenHash],
      );

    it('acceptent un groupe au nom de 60 caractères et à la description de 280, et ses adhésions numérotées par arrivée', async () => {
      await migratedWithAnaAndBob();

      await insertGroup('g-1', 'é'.repeat(60), 'é'.repeat(280));
      await insertMember('g-1', 'user-ana', 'owner');
      await insertMember('g-1', 'user-bob', 'member');
      await insertInvitation('g-1', TOKEN_HASH);

      const members = await client.query(
        `SELECT user_id, role FROM group_members ORDER BY seq DESC`,
      );
      expect(members.rows).toEqual([
        { user_id: 'user-bob', role: 'member' },
        { user_id: 'user-ana', role: 'owner' },
      ]);
      expect((await client.query(`SELECT group_id FROM group_invitations`)).rows).toEqual([
        { group_id: 'g-1' },
      ]);
    });

    it('refusent un second propriétaire et une adhésion en double dans un même groupe', async () => {
      await migratedWithAnaAndBob();
      await insertGroup('g-1', 'Famille Martin', null);
      await insertMember('g-1', 'user-ana', 'owner');

      await expect(insertMember('g-1', 'user-bob', 'owner')).rejects.toThrow(
        /group_members_one_owner_idx/,
      );
      await expect(insertMember('g-1', 'user-ana', 'member')).rejects.toThrow(
        /group_members_group_id_user_id_pk/,
      );
      await insertGroup('g-2', 'Amis du jeudi', null);
      await insertMember('g-2', 'user-bob', 'owner');
      expect(
        (await client.query(`SELECT group_id, user_id, role FROM group_members ORDER BY group_id`))
          .rows,
      ).toEqual([
        { group_id: 'g-1', user_id: 'user-ana', role: 'owner' },
        { group_id: 'g-2', user_id: 'user-bob', role: 'owner' },
      ]);
    });

    it.each([
      ['un nom vide', '', null, /groups_name_check/],
      ['un nom de 61 caractères', 'é'.repeat(61), null, /groups_name_check/],
      ['une description vide', 'Famille Martin', '', /groups_description_check/],
      [
        'une description de 281 caractères',
        'Famille Martin',
        'é'.repeat(281),
        /groups_description_check/,
      ],
    ])('refusent un groupe avec %s', async (_case, name, description, constraint) => {
      await migratedWithAnaAndBob();

      await expect(insertGroup('g-1', name, description)).rejects.toThrow(constraint);
    });

    it.each(['admin', 'Owner', ''])('refusent le rôle d’adhésion « %s »', async (role) => {
      await migratedWithAnaAndBob();
      await insertGroup('g-1', 'Famille Martin', null);

      await expect(insertMember('g-1', 'user-ana', role)).rejects.toThrow(
        /group_members_role_check/,
      );
    });

    it.each([
      ['de 42 caractères', 'a'.repeat(42), /group_invitations_token_hash_check/],
      ['de 44 caractères', 'a'.repeat(44), /group_invitations_token_hash_check/],
    ])('refusent une empreinte de lien %s', async (_case, tokenHash, constraint) => {
      await migratedWithAnaAndBob();
      await insertGroup('g-1', 'Famille Martin', null);

      await expect(insertInvitation('g-1', tokenHash)).rejects.toThrow(constraint);
    });

    it('refusent deux liens de même empreinte', async () => {
      await migratedWithAnaAndBob();
      await insertGroup('g-1', 'Famille Martin', null);
      await insertGroup('g-2', 'Amis du jeudi', null);
      await insertInvitation('g-1', TOKEN_HASH);

      await expect(insertInvitation('g-2', TOKEN_HASH)).rejects.toThrow(
        /group_invitations_token_hash_idx/,
      );
    });

    it('suppriment adhésions et lien avec leur groupe, et l’adhésion avec son compte', async () => {
      await migratedWithAnaAndBob();
      await insertGroup('g-1', 'Famille Martin', null);
      await insertGroup('g-2', 'Amis du jeudi', null);
      await insertMember('g-1', 'user-ana', 'owner');
      await insertMember('g-1', 'user-bob', 'member');
      await insertMember('g-2', 'user-bob', 'owner');
      await insertMember('g-2', 'user-ana', 'member');
      await insertInvitation('g-1', TOKEN_HASH);
      await insertInvitation('g-2', 'b'.repeat(43));

      await client.exec(`DELETE FROM groups WHERE id = 'g-1'`);
      await client.exec(`DELETE FROM users WHERE id = 'user-ana'`);

      expect((await client.query(`SELECT id FROM groups`)).rows).toEqual([{ id: 'g-2' }]);
      expect(
        (await client.query(`SELECT group_id, user_id, role FROM group_members`)).rows,
      ).toEqual([{ group_id: 'g-2', user_id: 'user-bob', role: 'owner' }]);
      expect((await client.query(`SELECT group_id FROM group_invitations`)).rows).toEqual([
        { group_id: 'g-2' },
      ]);
    });
  });

  it('s’appliquent sur le schéma déployé (0000 → 0009) sans toucher aux données, tables des groupes vides', async () => {
    client = await pgliteAt('0009_complete_micromacro');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana');
      INSERT INTO favorites (user_id, recipe_id) VALUES ('user-ana', 'soupe');
      INSERT INTO recipe_comments (id, recipe_id, author_id, kind, body)
      VALUES ('c-ana', 'soupe', 'user-ana', 'avis', 'Parfaite.');
    `);
    expect(await publicTables(client)).not.toContain('groups');

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect((await client.query(`SELECT id, email FROM users`)).rows).toEqual([
      { id: 'user-ana', email: 'ana@famille.example' },
    ]);
    expect((await client.query(`SELECT id, owner_id, hidden_at FROM recipes`)).rows).toEqual([
      { id: 'soupe', owner_id: 'user-ana', hidden_at: null },
    ]);
    expect((await client.query(`SELECT user_id, recipe_id FROM favorites`)).rows).toEqual([
      { user_id: 'user-ana', recipe_id: 'soupe' },
    ]);
    expect((await client.query(`SELECT id, body FROM recipe_comments`)).rows).toEqual([
      { id: 'c-ana', body: 'Parfaite.' },
    ]);
    expect(await publicTables(client)).toEqual(
      expect.arrayContaining(['group_invitations', 'group_members', 'groups']),
    );
    expect((await client.query(`SELECT * FROM groups`)).rows).toEqual([]);
    expect((await client.query(`SELECT * FROM group_members`)).rows).toEqual([]);
    expect((await client.query(`SELECT * FROM group_invitations`)).rows).toEqual([]);
  });

  it('ajoutent aux recettes une visibilité publique par défaut et un groupe facultatif, depuis zéro', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

    expect(
      (await columnDetailsOf(client, 'recipes')).filter(({ column_name }) =>
        ['group_id', 'visibility'].includes(column_name),
      ),
    ).toEqual([
      { column_name: 'group_id', data_type: 'text', is_nullable: 'YES', column_default: null },
      {
        column_name: 'visibility',
        data_type: 'text',
        is_nullable: 'NO',
        column_default: "'public'::text",
      },
    ]);
  });

  it('lient une recette de groupe à l’adhésion de son autrice, sans cascade, et contraignent la visibilité', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

    const { rows } = await client.query(
      `SELECT c.conname, c.contype, c.confdeltype, c.confmatchtype,
         (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(num, ord)
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.num)::text AS columns,
         c.confrelid::regclass::text AS foreign_table,
         (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(num, ord)
           JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.num)::text AS foreign_columns
       FROM pg_constraint c
       WHERE c.conrelid = 'recipes'::regclass AND c.contype IN ('c', 'f')
       ORDER BY c.conname`,
    );
    expect(rows).toEqual([
      expect.objectContaining({ conname: 'recipes_calories_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_category_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_difficulty_check', contype: 'c' }),
      {
        conname: 'recipes_group_author_membership_fk',
        contype: 'f',
        confdeltype: 'a',
        confmatchtype: 's',
        columns: '{group_id,owner_id}',
        foreign_table: 'group_members',
        foreign_columns: '{group_id,user_id}',
      },
      expect.objectContaining({ conname: 'recipes_group_visibility_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_lists_check', contype: 'c' }),
      expect.objectContaining({
        conname: 'recipes_owner_id_users_id_fk',
        contype: 'f',
        foreign_table: 'users',
      }),
      expect.objectContaining({ conname: 'recipes_restricted_owner_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_servings_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_times_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_title_check', contype: 'c' }),
      expect.objectContaining({ conname: 'recipes_visibility_check', contype: 'c' }),
    ]);
  });

  it('indexent les recettes de chaque groupe, de la plus récente à la plus ancienne', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

    const { rows } = await client.query<{ indexdef: string }>(
      `SELECT indexdef FROM pg_indexes
       WHERE schemaname = 'public' AND indexname = 'recipes_group_page_idx'`,
    );
    const groupPage: unknown = expect.stringMatching(
      /\(group_id, created_at DESC( NULLS FIRST)?, id DESC( NULLS FIRST)?\) WHERE \(group_id IS NOT NULL\)$/,
    );
    expect(rows).toEqual([{ indexdef: groupPage }]);
  });

  describe('contraintes de la visibilité des recettes', () => {
    const migratedWithMartin = async () => {
      client = await pgliteAt(FULLY_MIGRATED);
      await client.exec(`
        INSERT INTO users (id, name, email) VALUES
          ('user-ana', 'Ana', 'ana@famille.example'),
          ('user-bob', 'Bob', 'bob@famille.example');
        INSERT INTO groups (id, name, description, created_at)
        VALUES ('g-1', 'Famille Martin', NULL, '2026-11-14T09:30:00.000Z');
        INSERT INTO group_members (group_id, user_id, role, joined_at)
        VALUES ('g-1', 'user-ana', 'owner', '2026-11-14T09:30:00.000Z');
      `);
    };
    const insertRecipe = (
      id: string,
      {
        ownerId,
        visibility,
        groupId,
      }: { ownerId: string | null; visibility: string; groupId: string | null },
    ) =>
      client.query(
        `INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
           cook_time_minutes, servings, difficulty, owner_id, visibility, group_id)
         VALUES ($1, 'Gratin', 'Un gratin.', 'Tendances', 'https://images.unsplash.com/g.jpg',
           10, 20, 4, 'Facile', $2, $3, $4)`,
        [id, ownerId, visibility, groupId],
      );

    it('acceptent une démonstration publique, une recette du groupe de son autrice et une recette privée', async () => {
      await migratedWithMartin();

      await insertRecipe('demo', { ownerId: null, visibility: 'public', groupId: null });
      await insertRecipe('groupe', { ownerId: 'user-ana', visibility: 'group', groupId: 'g-1' });
      await insertRecipe('privee', { ownerId: 'user-ana', visibility: 'private', groupId: null });

      expect(
        (await client.query(`SELECT id, visibility, group_id FROM recipes ORDER BY id`)).rows,
      ).toEqual([
        { id: 'demo', visibility: 'public', group_id: null },
        { id: 'groupe', visibility: 'group', group_id: 'g-1' },
        { id: 'privee', visibility: 'private', group_id: null },
      ]);
    });

    it.each([
      ['une visibilité inconnue', 'user-ana', 'secret', null, /recipes_visibility_check/],
      [
        'une recette de groupe sans groupe',
        'user-ana',
        'group',
        null,
        /recipes_group_visibility_check/,
      ],
      [
        'une recette privée rattachée à un groupe',
        'user-ana',
        'private',
        'g-1',
        /recipes_group_visibility_check/,
      ],
      [
        'une recette publique rattachée à un groupe',
        'user-ana',
        'public',
        'g-1',
        /recipes_group_visibility_check/,
      ],
      ['une recette privée sans autrice', null, 'private', null, /recipes_restricted_owner_check/],
      [
        'une recette de groupe sans autrice',
        null,
        'group',
        'g-1',
        /recipes_restricted_owner_check/,
      ],
      [
        'une recette de groupe d’une personne qui n’en est pas membre',
        'user-bob',
        'group',
        'g-1',
        /recipes_group_author_membership_fk/,
      ],
    ])('refusent %s', async (_case, ownerId, visibility, groupId, constraint) => {
      await migratedWithMartin();

      await expect(insertRecipe('r-1', { ownerId, visibility, groupId })).rejects.toThrow(
        constraint,
      );
    });

    it('refusent de retirer l’adhésion d’une autrice qui a une recette dans le groupe', async () => {
      await migratedWithMartin();
      await insertRecipe('groupe', { ownerId: 'user-ana', visibility: 'group', groupId: 'g-1' });

      await expect(
        client.exec(`DELETE FROM group_members WHERE group_id = 'g-1' AND user_id = 'user-ana'`),
      ).rejects.toThrow(/recipes_group_author_membership_fk/);
    });

    it('effacent en une instruction le compte d’une autrice, ses adhésions et ses recettes de groupe', async () => {
      await migratedWithMartin();
      await insertRecipe('groupe', { ownerId: 'user-ana', visibility: 'group', groupId: 'g-1' });

      await client.exec(`DELETE FROM users WHERE id = 'user-ana'`);

      expect((await client.query(`SELECT id FROM recipes`)).rows).toEqual([]);
      expect((await client.query(`SELECT user_id FROM group_members`)).rows).toEqual([]);
    });
  });

  it('rendent publiques les recettes du schéma déployé (0000 → 0010), données intactes', async () => {
    client = await pgliteAt('0010_groups');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
        cook_time_minutes, servings, difficulty, owner_id)
      VALUES ('soupe', 'Soupe d’Ana', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/s.jpg', 10, 20, 4, 'Facile', 'user-ana'),
        ('demo', 'Démonstration', 'Déjà servie.', 'Tendances',
        'https://images.unsplash.com/d.jpg', 10, 20, 4, 'Facile', NULL);
      INSERT INTO favorites (user_id, recipe_id) VALUES ('user-ana', 'soupe');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(
      (await client.query(`SELECT id, owner_id, visibility, group_id FROM recipes ORDER BY id`))
        .rows,
    ).toEqual([
      { id: 'demo', owner_id: null, visibility: 'public', group_id: null },
      { id: 'soupe', owner_id: 'user-ana', visibility: 'public', group_id: null },
    ]);
    expect((await client.query(`SELECT user_id, recipe_id FROM favorites`)).rows).toEqual([
      { user_id: 'user-ana', recipe_id: 'soupe' },
    ]);
  });

  it('créent les tables des conversations et des messages depuis zéro', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

    const timestamp = (column_name: string, is_nullable: 'YES' | 'NO') => ({
      column_name,
      data_type: 'timestamp with time zone',
      is_nullable,
      column_default: null,
    });
    const text = (column_name: string, is_nullable: 'YES' | 'NO') => ({
      column_name,
      data_type: 'text',
      is_nullable,
      column_default: null,
    });
    expect(await columnDetailsOf(client, 'conversations')).toEqual([
      timestamp('created_at', 'NO'),
      timestamp('high_read_at', 'YES'),
      text('id', 'NO'),
      timestamp('low_read_at', 'YES'),
      text('user_high', 'NO'),
      text('user_low', 'NO'),
    ]);
    expect(await columnDetailsOf(client, 'messages')).toEqual([
      text('body', 'NO'),
      text('conversation_id', 'NO'),
      timestamp('created_at', 'NO'),
      text('id', 'NO'),
      text('recipe_id', 'YES'),
      text('sender_id', 'NO'),
    ]);
    expect(await primaryKeyOf(client, 'conversations')).toEqual(['id']);
    expect(await primaryKeyOf(client, 'messages')).toEqual(['id']);
    expect(await foreignKeysOf(client, 'conversations')).toEqual([
      {
        column_name: 'user_high',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
      {
        column_name: 'user_low',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    expect(await foreignKeysOf(client, 'messages')).toEqual([
      {
        column_name: 'conversation_id',
        foreign_table: 'conversations',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
      {
        column_name: 'sender_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    const precisions = await client.query(
      `SELECT table_name, column_name, datetime_precision FROM information_schema.columns
       WHERE table_name IN ('conversations', 'messages') AND data_type LIKE 'timestamp%'
       ORDER BY table_name, column_name`,
    );
    expect(precisions.rows).toEqual([
      { table_name: 'conversations', column_name: 'created_at', datetime_precision: 3 },
      { table_name: 'conversations', column_name: 'high_read_at', datetime_precision: 3 },
      { table_name: 'conversations', column_name: 'low_read_at', datetime_precision: 3 },
      { table_name: 'messages', column_name: 'created_at', datetime_precision: 3 },
    ]);
    const indexes = await client.query<{ indexname: string; indexdef: string }>(
      `SELECT indexname, indexdef FROM pg_indexes
       WHERE tablename IN ('conversations', 'messages')
         AND indexname NOT LIKE '%_pk' AND indexname NOT LIKE '%_pkey'
       ORDER BY indexname`,
    );
    expect(indexes.rows).toEqual([
      {
        indexname: 'conversations_pair_idx',
        indexdef: expect.stringMatching(
          /^CREATE UNIQUE INDEX .* \(user_low, user_high\)$/,
        ) as unknown,
      },
      {
        indexname: 'conversations_user_high_idx',
        indexdef: expect.stringMatching(/^CREATE INDEX .* \(user_high\)$/) as unknown,
      },
      {
        indexname: 'messages_created_at_idx',
        indexdef: expect.stringMatching(/^CREATE INDEX .* \(created_at\)$/) as unknown,
      },
      {
        indexname: 'messages_sender_id_idx',
        indexdef: expect.stringMatching(/^CREATE INDEX .* \(sender_id\)$/) as unknown,
      },
      {
        indexname: 'messages_thread_idx',
        indexdef: expect.stringMatching(
          /^CREATE INDEX .* \(conversation_id, created_at DESC( NULLS FIRST)?, id DESC( NULLS FIRST)?\)$/,
        ) as unknown,
      },
    ]);
    const checks = await client.query<{ conname: string; definition: string }>(
      `SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint
       WHERE contype = 'c' AND conrelid IN ('conversations'::regclass, 'messages'::regclass)
       ORDER BY conname`,
    );
    expect(checks.rows).toEqual([
      {
        conname: 'conversations_pair_order_check',
        definition: 'CHECK (((user_low COLLATE "C") < (user_high COLLATE "C")))',
      },
      {
        conname: 'messages_body_check',
        definition: 'CHECK (((char_length(body) >= 1) AND (char_length(body) <= 1000)))',
      },
    ]);
  });

  it('ajoutent la messagerie sans modifier ni supprimer aucune table existante', async () => {
    client = new PGlite();
    const journal = JournalSchema.parse(
      JSON.parse(await readFile(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')),
    );
    const tag = journal.entries.map((entry) => entry.tag).find((name) => name.startsWith('0012_'));
    expect(tag).toMatch(/^0012_/);
    const ddl = await readFile(join(MIGRATIONS, `${tag ?? ''}.sql`), 'utf8');

    const altered = [...ddl.matchAll(/ALTER TABLE "(\w+)"/g)].map((match) => match[1]);
    const created = [...ddl.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]);

    expect(created.sort()).toEqual(['conversations', 'messages']);
    expect(new Set(altered)).toEqual(new Set(['conversations', 'messages']));
    expect(ddl).not.toMatch(/\bDROP\b/);
  });

  describe('contraintes de la messagerie', () => {
    const migratedWithPeople = async () => {
      client = await pgliteAt(FULLY_MIGRATED);
      await client.exec(`
        INSERT INTO users (id, name, email) VALUES
          ('user-a', 'Ana', 'ana@famille.example'),
          ('user-B', 'Bob', 'bob@famille.example'),
          ('user-c', 'Cléo', 'cleo@famille.example');
      `);
    };
    const insertConversation = (id: string, low: string, high: string) =>
      client.query(
        `INSERT INTO conversations (id, user_low, user_high, created_at)
         VALUES ($1, $2, $3, '2026-11-16T09:00:00.000Z')`,
        [id, low, high],
      );
    const insertMessage = (id: string, conversationId: string, senderId: string, body: string) =>
      client.query(
        `INSERT INTO messages (id, conversation_id, sender_id, body, created_at)
         VALUES ($1, $2, $3, $4, '2026-11-16T09:00:00.000Z')`,
        [id, conversationId, senderId, body],
      );

    it('acceptent une paire rangée par ordre de code et des messages de 1 et 1 000 caractères', async () => {
      await migratedWithPeople();

      await insertConversation('c-1', 'user-B', 'user-a');
      await insertConversation('c-2', 'user-a', 'user-c');
      await insertMessage('m-1', 'c-1', 'user-a', 'é');
      await insertMessage('m-2', 'c-1', 'user-B', 'é'.repeat(1000));

      expect(
        (await client.query(`SELECT id, user_low, user_high FROM conversations ORDER BY id`)).rows,
      ).toEqual([
        { id: 'c-1', user_low: 'user-B', user_high: 'user-a' },
        { id: 'c-2', user_low: 'user-a', user_high: 'user-c' },
      ]);
      expect((await client.query(`SELECT id FROM messages ORDER BY id`)).rows).toEqual([
        { id: 'm-1' },
        { id: 'm-2' },
      ]);
    });

    it.each([
      ['inversée', 'user-c', 'user-a'],
      ['inversée selon l’ordre de code', 'user-a', 'user-B'],
      ['d’un compte avec lui-même', 'user-a', 'user-a'],
    ])('refusent une paire %s', async (_case, low, high) => {
      await migratedWithPeople();

      await expect(insertConversation('c-1', low, high)).rejects.toThrow(
        /conversations_pair_order_check/,
      );
    });

    it('refusent une seconde conversation pour la même paire', async () => {
      await migratedWithPeople();
      await insertConversation('c-1', 'user-a', 'user-c');

      await expect(insertConversation('c-2', 'user-a', 'user-c')).rejects.toThrow(
        /conversations_pair_idx/,
      );
    });

    it.each([
      ['vide', ''],
      ['de 1 001 caractères', 'é'.repeat(1001)],
    ])('refusent un message %s', async (_case, body) => {
      await migratedWithPeople();
      await insertConversation('c-1', 'user-a', 'user-c');

      await expect(insertMessage('m-1', 'c-1', 'user-a', body)).rejects.toThrow(
        /messages_body_check/,
      );
    });

    it('effacent conversations et messages avec le compte de l’un des participants, et les messages avec leur conversation', async () => {
      await migratedWithPeople();
      await insertConversation('c-ac', 'user-a', 'user-c');
      await insertConversation('c-ba', 'user-B', 'user-a');
      await insertConversation('c-bc', 'user-B', 'user-c');
      await insertMessage('m-ac', 'c-ac', 'user-c', 'Pour Ana');
      await insertMessage('m-ba', 'c-ba', 'user-B', 'Pour Ana aussi');
      await insertMessage('m-bc-1', 'c-bc', 'user-c', 'Pour Bob');
      await insertMessage('m-bc-2', 'c-bc', 'user-B', 'Pour Cléo');

      await client.exec(`DELETE FROM users WHERE id = 'user-a'`);
      await client.exec(`DELETE FROM messages WHERE id = 'm-bc-1'`);

      expect((await client.query(`SELECT id FROM conversations`)).rows).toEqual([{ id: 'c-bc' }]);
      expect((await client.query(`SELECT id FROM messages`)).rows).toEqual([{ id: 'm-bc-2' }]);

      await client.exec(`DELETE FROM conversations WHERE id = 'c-bc'`);

      expect((await client.query(`SELECT id FROM messages`)).rows).toEqual([]);
    });
  });

  it('s’appliquent sur le schéma déployé (0000 → 0011) sans toucher aux données, messagerie vide', async () => {
    client = await pgliteAt('0011_group_recipes');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO groups (id, name, created_at)
      VALUES ('g-1', 'Famille Martin', '2026-11-14T09:30:00.000Z');
      INSERT INTO group_members (group_id, user_id, role, joined_at)
      VALUES ('g-1', 'user-ana', 'owner', '2026-11-14T09:30:00.000Z');
    `);
    expect(await publicTables(client)).not.toContain('conversations');

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect((await client.query(`SELECT id, name FROM users`)).rows).toEqual([
      { id: 'user-ana', name: 'Ana' },
    ]);
    expect((await client.query(`SELECT group_id, user_id, role FROM group_members`)).rows).toEqual([
      { group_id: 'g-1', user_id: 'user-ana', role: 'owner' },
    ]);
    expect((await client.query(`SELECT * FROM conversations`)).rows).toEqual([]);
    expect((await client.query(`SELECT * FROM messages`)).rows).toEqual([]);
  });

  it('créent la table des effacements de compte en cours depuis zéro : un compte, une date à la milliseconde', async () => {
    client = await pgliteAt(FULLY_MIGRATED);

    expect(await columnDetailsOf(client, 'account_erasures')).toEqual([
      {
        column_name: 'started_at',
        data_type: 'timestamp with time zone',
        is_nullable: 'NO',
        column_default: null,
      },
      { column_name: 'user_id', data_type: 'text', is_nullable: 'NO', column_default: null },
    ]);
    const precision = await client.query(
      `SELECT datetime_precision FROM information_schema.columns
       WHERE table_name = 'account_erasures' AND column_name = 'started_at'`,
    );
    expect(precision.rows).toEqual([{ datetime_precision: 3 }]);
    expect(await primaryKeyOf(client, 'account_erasures')).toEqual(['user_id']);
    expect(await foreignKeysOf(client, 'account_erasures')).toEqual([
      {
        column_name: 'user_id',
        foreign_table: 'users',
        foreign_column: 'id',
        delete_rule: 'CASCADE',
      },
    ]);
    const secondaryIndexes = await client.query(
      `SELECT indexname FROM pg_indexes
       WHERE tablename = 'account_erasures' AND indexname NOT LIKE '%_pkey'`,
    );
    expect(secondaryIndexes.rows).toEqual([]);
  });

  describe('contraintes des effacements de compte en cours', () => {
    const migratedWithAccounts = async () => {
      client = await pgliteAt(FULLY_MIGRATED);
      await client.exec(`
        INSERT INTO users (id, name, email) VALUES
          ('user-eve', 'Ève', 'eve@famille.example'),
          ('user-bob', 'Bob', 'bob@famille.example');
      `);
    };
    const insertErasure = (userId: string) =>
      client.query(
        `INSERT INTO account_erasures (user_id, started_at) VALUES ($1, '2026-11-19T10:00:00.000Z')`,
        [userId],
      );

    it('refusent une seconde barrière pour le même compte et une barrière sans compte', async () => {
      await migratedWithAccounts();
      expect(await publicTables(client)).toContain('account_erasures');
      await insertErasure('user-eve');

      await expect(insertErasure('user-eve')).rejects.toMatchObject({ code: '23505' });
      await expect(insertErasure('user-inconnu')).rejects.toMatchObject({ code: '23503' });
    });

    it('effacent la barrière avec son compte, sans toucher à celle d’un autre', async () => {
      await migratedWithAccounts();
      expect(await publicTables(client)).toContain('account_erasures');
      await insertErasure('user-eve');
      await insertErasure('user-bob');

      await client.exec(`DELETE FROM users WHERE id = 'user-eve'`);

      expect((await client.query(`SELECT user_id FROM account_erasures`)).rows).toEqual([
        { user_id: 'user-bob' },
      ]);
    });
  });

  it('ajoutent les effacements de compte sans modifier ni supprimer aucune table existante', async () => {
    client = new PGlite();
    const journal = JournalSchema.parse(
      JSON.parse(await readFile(join(MIGRATIONS, 'meta', '_journal.json'), 'utf8')),
    );
    const tag = journal.entries.map((entry) => entry.tag).find((name) => name.startsWith('0013_'));
    expect(tag).toMatch(/^0013_/);
    const ddl = await readFile(join(MIGRATIONS, `${tag ?? ''}.sql`), 'utf8');

    const altered = [...ddl.matchAll(/ALTER TABLE "(\w+)"/g)].map((match) => match[1]);
    const created = [...ddl.matchAll(/CREATE TABLE "(\w+)"/g)].map((match) => match[1]);

    expect(created).toEqual(['account_erasures']);
    expect(new Set(altered)).toEqual(new Set(['account_erasures']));
    expect(ddl).not.toMatch(/\bDROP\b|\bTRUNCATE\b|\bDELETE FROM\b|\bUPDATE "/);
  });

  it('s’appliquent sur le schéma déployé (0000 → 0012) sans toucher aux données, aucun effacement en cours', async () => {
    client = await pgliteAt('0012_messaging');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES
        ('user-ana', 'Ana', 'ana@famille.example'),
        ('user-bob', 'Bob', 'bob@famille.example');
      INSERT INTO groups (id, name, created_at)
      VALUES ('g-1', 'Famille Martin', '2026-11-14T09:30:00.000Z');
      INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES
        ('g-1', 'user-ana', 'owner', '2026-11-14T09:30:00.000Z'),
        ('g-1', 'user-bob', 'member', '2026-11-14T09:31:00.000Z');
      INSERT INTO conversations (id, user_low, user_high, created_at)
      VALUES ('c-ab', 'user-ana', 'user-bob', '2026-11-16T09:00:00.000Z');
      INSERT INTO messages (id, conversation_id, sender_id, body, created_at)
      VALUES ('m-1', 'c-ab', 'user-bob', 'Pour Ana', '2026-11-16T09:00:00.000Z');
    `);
    expect(await publicTables(client)).not.toContain('account_erasures');

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect((await client.query(`SELECT id, email FROM users ORDER BY id`)).rows).toEqual([
      { id: 'user-ana', email: 'ana@famille.example' },
      { id: 'user-bob', email: 'bob@famille.example' },
    ]);
    expect(
      (await client.query(`SELECT group_id, user_id, role FROM group_members ORDER BY seq`)).rows,
    ).toEqual([
      { group_id: 'g-1', user_id: 'user-ana', role: 'owner' },
      { group_id: 'g-1', user_id: 'user-bob', role: 'member' },
    ]);
    expect((await client.query(`SELECT id, sender_id, body FROM messages`)).rows).toEqual([
      { id: 'm-1', sender_id: 'user-bob', body: 'Pour Ana' },
    ]);
    expect(await publicTables(client)).toContain('account_erasures');
    expect((await client.query(`SELECT * FROM account_erasures`)).rows).toEqual([]);
  });

  it('effacent les jetons Google gardés par le schéma déployé (0000 → 0013), comptes et mots de passe intacts', async () => {
    client = await pgliteAt('0013_account_erasures');
    await client.exec(`
      INSERT INTO users (id, name, email) VALUES ('user-ana', 'Ana', 'ana@famille.example');
      INSERT INTO accounts (id, account_id, provider_id, user_id, access_token, refresh_token,
        id_token, access_token_expires_at, scope)
      VALUES ('acc-google', 'google-sub-ana', 'google', 'user-ana', 'jeton-acces',
        'jeton-rafraichissement', 'jeton-identite', '2026-12-01T10:00:00.000Z', 'openid email');
      INSERT INTO accounts (id, account_id, provider_id, user_id, password)
      VALUES ('acc-mdp', 'user-ana', 'credential', 'user-ana', 'empreinte-du-mot-de-passe');
    `);

    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });

    expect(
      (
        await client.query(
          `SELECT id, account_id, provider_id, user_id, access_token, refresh_token, id_token,
             access_token_expires_at, refresh_token_expires_at, password
           FROM accounts ORDER BY id`,
        )
      ).rows,
    ).toEqual([
      {
        id: 'acc-google',
        account_id: 'google-sub-ana',
        provider_id: 'google',
        user_id: 'user-ana',
        access_token: null,
        refresh_token: null,
        id_token: null,
        access_token_expires_at: null,
        refresh_token_expires_at: null,
        password: null,
      },
      {
        id: 'acc-mdp',
        account_id: 'user-ana',
        provider_id: 'credential',
        user_id: 'user-ana',
        access_token: null,
        refresh_token: null,
        id_token: null,
        access_token_expires_at: null,
        refresh_token_expires_at: null,
        password: 'empreinte-du-mot-de-passe',
      },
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
