import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import {
  type CreateRecipeInput,
  type Recipe,
  RecipeSchema,
  type UpdateRecipeInput,
} from '../src/app/core/models/recipe.model';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes';

export interface RecipeStore {
  getAll(): Promise<Recipe[]>;
  getById(id: string): Promise<Recipe | null>;
  create(data: CreateRecipeInput): Promise<Recipe>;
  update(id: string, data: UpdateRecipeInput): Promise<Recipe | null>;
  delete(id: string): Promise<boolean>;
  toggleFavorite(id: string): Promise<Recipe | null>;
}

/** Applique un patch validé ; le résultat est revalidé pour garantir une recette complète. */
function applyPatch(current: Recipe, patch: UpdateRecipeInput): Recipe {
  return RecipeSchema.parse({ ...current, ...patch });
}

class InMemoryStore implements RecipeStore {
  private recipes: Recipe[] = INITIAL_RECIPES.map((r) => ({ ...r }));

  getAll(): Promise<Recipe[]> {
    return Promise.resolve([...this.recipes]);
  }

  getById(id: string): Promise<Recipe | null> {
    const found = this.recipes.find((r) => r.id === id);
    return Promise.resolve(found ? { ...found } : null);
  }

  create(data: CreateRecipeInput): Promise<Recipe> {
    const newRecipe = RecipeSchema.parse({
      ...data,
      id: `recette-${Date.now()}`,
      createdAt: new Date().toISOString(),
    });
    this.recipes = [newRecipe, ...this.recipes];
    return Promise.resolve(newRecipe);
  }

  update(id: string, data: UpdateRecipeInput): Promise<Recipe | null> {
    return Promise.resolve(this.replace(id, (current) => applyPatch(current, data)));
  }

  delete(id: string): Promise<boolean> {
    const before = this.recipes.length;
    this.recipes = this.recipes.filter((r) => r.id !== id);
    return Promise.resolve(this.recipes.length < before);
  }

  toggleFavorite(id: string): Promise<Recipe | null> {
    return Promise.resolve(
      this.replace(id, (current) => ({ ...current, isFavorite: !current.isFavorite })),
    );
  }

  private replace(id: string, change: (current: Recipe) => Recipe): Recipe | null {
    const current = this.recipes.find((r) => r.id === id);
    if (!current) return null;
    const updated = change(current);
    this.recipes = this.recipes.map((r) => (r.id === id ? updated : r));
    return updated;
  }
}

class NeonStore implements RecipeStore {
  private sql: NeonQueryFunction<false, false>;

  constructor(connectionString: string) {
    this.sql = neon(connectionString);
  }

  async init(): Promise<void> {
    await this.sql`
      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        synopsis TEXT NOT NULL,
        category TEXT NOT NULL,
        image_url TEXT NOT NULL,
        banner_url TEXT,
        prep_time_minutes INTEGER NOT NULL,
        cook_time_minutes INTEGER NOT NULL,
        servings INTEGER NOT NULL,
        difficulty TEXT NOT NULL,
        match_percentage INTEGER NOT NULL DEFAULT 98,
        tags JSONB NOT NULL DEFAULT '[]'::jsonb,
        calories_per_serving INTEGER,
        is_favorite BOOLEAN NOT NULL DEFAULT FALSE,
        ingredients JSONB NOT NULL DEFAULT '[]'::jsonb,
        steps JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `;

    // Seed if empty
    const countResult = await this.sql`SELECT COUNT(*)::int as count FROM recipes;`;
    const count = (countResult[0] as { count: number }).count;
    if (count === 0) {
      console.log('Seeding initial recipes in Neon database...');
      for (const recipe of INITIAL_RECIPES) {
        await this.sql`
          INSERT INTO recipes (
            id, title, synopsis, category, image_url, banner_url,
            prep_time_minutes, cook_time_minutes, servings, difficulty,
            match_percentage, tags, calories_per_serving, is_favorite,
            ingredients, steps, created_at
          ) VALUES (
            ${recipe.id}, ${recipe.title}, ${recipe.synopsis}, ${recipe.category},
            ${recipe.imageUrl}, ${recipe.bannerUrl ?? null}, ${recipe.prepTimeMinutes},
            ${recipe.cookTimeMinutes}, ${recipe.servings}, ${recipe.difficulty},
            ${recipe.matchPercentage}, ${JSON.stringify(recipe.tags)},
            ${recipe.caloriesPerServing ?? null}, ${recipe.isFavorite},
            ${JSON.stringify(recipe.ingredients)}, ${JSON.stringify(recipe.steps)},
            ${recipe.createdAt}
          )
          ON CONFLICT (id) DO NOTHING;
        `;
      }
      console.log('Neon database seeded successfully.');
    }
  }

  private mapRow(row: Record<string, unknown>): Recipe {
    return RecipeSchema.parse({
      id: row['id'],
      title: row['title'],
      synopsis: row['synopsis'],
      category: row['category'],
      imageUrl: row['image_url'],
      bannerUrl: row['banner_url'] ?? undefined,
      prepTimeMinutes: row['prep_time_minutes'],
      cookTimeMinutes: row['cook_time_minutes'],
      servings: row['servings'],
      difficulty: row['difficulty'],
      matchPercentage: row['match_percentage'],
      tags: row['tags'] ?? [],
      caloriesPerServing: row['calories_per_serving'] ?? undefined,
      isFavorite: Boolean(row['is_favorite']),
      ingredients: row['ingredients'] ?? [],
      steps: row['steps'] ?? [],
      createdAt:
        row['created_at'] instanceof Date
          ? row['created_at'].toISOString()
          : String(row['created_at']),
    });
  }

  async getAll(): Promise<Recipe[]> {
    const rows = await this.sql`SELECT * FROM recipes ORDER BY created_at DESC;`;
    return rows.map((r) => this.mapRow(r as Record<string, unknown>));
  }

  async getById(id: string): Promise<Recipe | null> {
    const rows = await this.sql`SELECT * FROM recipes WHERE id = ${id} LIMIT 1;`;
    if (rows.length === 0) return null;
    return this.mapRow(rows[0] as Record<string, unknown>);
  }

  async create(data: CreateRecipeInput): Promise<Recipe> {
    const id = `recette-${Date.now()}`;
    const createdAt = new Date().toISOString();
    const matchPercentage = data.matchPercentage ?? 98;
    const isFavorite = data.isFavorite ?? false;

    await this.sql`
      INSERT INTO recipes (
        id, title, synopsis, category, image_url, banner_url,
        prep_time_minutes, cook_time_minutes, servings, difficulty,
        match_percentage, tags, calories_per_serving, is_favorite,
        ingredients, steps, created_at
      ) VALUES (
        ${id}, ${data.title}, ${data.synopsis}, ${data.category},
        ${data.imageUrl}, ${data.bannerUrl ?? null}, ${data.prepTimeMinutes},
        ${data.cookTimeMinutes}, ${data.servings}, ${data.difficulty},
        ${matchPercentage}, ${JSON.stringify(data.tags)},
        ${data.caloriesPerServing ?? null}, ${isFavorite},
        ${JSON.stringify(data.ingredients)}, ${JSON.stringify(data.steps)},
        ${createdAt}
      );
    `;

    return {
      ...data,
      id,
      createdAt,
      matchPercentage,
      isFavorite,
    };
  }

  async update(id: string, data: UpdateRecipeInput): Promise<Recipe | null> {
    const current = await this.getById(id);
    if (!current) return null;

    const merged = applyPatch(current, data);
    await this.sql`
      UPDATE recipes SET
        title = ${merged.title},
        synopsis = ${merged.synopsis},
        category = ${merged.category},
        image_url = ${merged.imageUrl},
        banner_url = ${merged.bannerUrl ?? null},
        prep_time_minutes = ${merged.prepTimeMinutes},
        cook_time_minutes = ${merged.cookTimeMinutes},
        servings = ${merged.servings},
        difficulty = ${merged.difficulty},
        match_percentage = ${merged.matchPercentage},
        tags = ${JSON.stringify(merged.tags)},
        calories_per_serving = ${merged.caloriesPerServing ?? null},
        is_favorite = ${merged.isFavorite},
        ingredients = ${JSON.stringify(merged.ingredients)},
        steps = ${JSON.stringify(merged.steps)}
      WHERE id = ${id};
    `;
    return merged;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.sql`DELETE FROM recipes WHERE id = ${id} RETURNING id;`;
    return result.length > 0;
  }

  async toggleFavorite(id: string): Promise<Recipe | null> {
    const current = await this.getById(id);
    if (!current) return null;
    const newFav = !current.isFavorite;
    await this.sql`UPDATE recipes SET is_favorite = ${newFav} WHERE id = ${id};`;
    return { ...current, isFavorite: newFav };
  }
}

/**
 * Sans DATABASE_URL : store mémoire (dev/tests). Avec : Neon, et un échec d'initialisation
 * fait échouer le démarrage plutôt que de servir une API branchée sur une base absente.
 */
export async function createStore(dbUrl: string | undefined): Promise<RecipeStore> {
  if (dbUrl) {
    const store = new NeonStore(dbUrl);
    await store.init();
    console.info('Store : PostgreSQL Neon');
    return store;
  }
  console.info('Store : mémoire (aucune DATABASE_URL)');
  return createInMemoryStore();
}

export function createInMemoryStore(): RecipeStore {
  return new InMemoryStore();
}
