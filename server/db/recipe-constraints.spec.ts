import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  RecipeCategorySchema,
  RecipeDifficultySchema,
} from '../../src/app/core/models/recipe.model.js';
import * as schema from './schema.js';

const MIGRATIONS = 'server/db/migrations';

interface RecipeColumns {
  readonly title: string;
  readonly category: string;
  readonly prep: number;
  readonly cook: number;
  readonly servings: number;
  readonly difficulty: string;
  readonly calories: number | null;
  readonly tags: string;
  readonly ingredients: string;
  readonly steps: string;
}

const VALID: RecipeColumns = {
  title: 'Tarte aux poireaux',
  category: 'Classiques & Terroir',
  prep: 20,
  cook: 35,
  servings: 4,
  difficulty: 'Facile',
  calories: 320,
  tags: '[]',
  ingredients: '[]',
  steps: '[]',
};

describe('Contraintes de la table recipes (Postgres)', () => {
  let client: PGlite;

  const insertRecipe = (id: string, columns: Partial<RecipeColumns> = {}) => {
    const row = { ...VALID, ...columns };
    return client.query(
      `INSERT INTO recipes (id, title, synopsis, category, image_url, prep_time_minutes,
         cook_time_minutes, servings, difficulty, calories_per_serving, tags, ingredients, steps)
       VALUES ($1, $2, 'Un classique.', $3, 'https://images.example/tarte.jpg', $4, $5, $6, $7, $8,
         $9::jsonb, $10::jsonb, $11::jsonb)`,
      [
        id,
        row.title,
        row.category,
        row.prep,
        row.cook,
        row.servings,
        row.difficulty,
        row.calories,
        row.tags,
        row.ingredients,
        row.steps,
      ],
    );
  };

  beforeEach(async () => {
    client = new PGlite();
    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
  });

  afterEach(async () => {
    await client.close();
  });

  it.each<[string, Partial<RecipeColumns>, RegExp]>([
    ['une catégorie inconnue', { category: 'Plats du jour' }, /recipes_category_check/],
    ['une difficulté inconnue', { difficulty: 'Extrême' }, /recipes_difficulty_check/],
    ['une préparation négative', { prep: -1 }, /recipes_times_check/],
    ['une cuisson négative', { cook: -1 }, /recipes_times_check/],
    ['zéro portion', { servings: 0 }, /recipes_servings_check/],
    ['zéro calorie', { calories: 0 }, /recipes_calories_check/],
    ['un titre de 121 caractères', { title: 'é'.repeat(121) }, /recipes_title_check/],
    ['des tags qui ne sont pas une liste', { tags: '{}' }, /recipes_lists_check/],
    ['des ingrédients qui ne sont pas une liste', { ingredients: '"sel"' }, /recipes_lists_check/],
    ['des étapes qui ne sont pas une liste', { steps: '42' }, /recipes_lists_check/],
  ])('refusent une recette avec %s', async (_case, columns, constraint) => {
    await expect(insertRecipe('r-refusee', columns)).rejects.toThrow(constraint);
  });

  it('acceptent une recette aux bornes : durées nulles, une portion, calories absentes, titre de 120 caractères', async () => {
    await insertRecipe('r-bornes', {
      prep: 0,
      cook: 0,
      servings: 1,
      calories: null,
      title: 'é'.repeat(120),
    });

    expect((await client.query(`SELECT id FROM recipes WHERE id = 'r-bornes'`)).rows).toEqual([
      { id: 'r-bornes' },
    ]);
  });

  it('acceptent chaque catégorie et chaque difficulté que l’application valide', async () => {
    const categories = RecipeCategorySchema.options;
    const difficulties = RecipeDifficultySchema.options;

    for (const [index, category] of categories.entries()) {
      await insertRecipe(`r-categorie-${String(index)}`, { category });
    }
    for (const [index, difficulty] of difficulties.entries()) {
      await insertRecipe(`r-difficulte-${String(index)}`, { difficulty });
    }

    expect((await client.query(`SELECT count(*)::int AS total FROM recipes`)).rows).toEqual([
      { total: categories.length + difficulties.length },
    ]);
  });
});

describe('Contrainte de la table rate_limits (Postgres)', () => {
  let client: PGlite;

  beforeEach(async () => {
    client = new PGlite();
    await migrate(drizzle({ client, schema }), { migrationsFolder: MIGRATIONS });
  });

  afterEach(async () => {
    await client.close();
  });

  it('refuse un compteur à zéro', async () => {
    await expect(
      client.query(`INSERT INTO rate_limits (key, window_start, count) VALUES ('k', 1, 0)`),
    ).rejects.toThrow(/rate_limits_count_check/);
  });
});
