import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import {
  type CreateRecipeInput,
  type Recipe,
  RecipeSchema,
  type UpdateRecipeInput,
} from '../src/app/core/models/recipe.model';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes';
import { createDrizzleStore } from './db/drizzle-store';
import * as schema from './db/schema';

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
      id: crypto.randomUUID(),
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

/**
 * Sans DATABASE_URL : store mémoire (dev/tests). Avec : Neon via Drizzle. Le schéma n'est
 * plus créé au démarrage : il est appliqué par `pnpm db:migrate` avant le déploiement.
 */
export function createStore(dbUrl: string | undefined): RecipeStore {
  if (dbUrl) {
    console.info('Store : PostgreSQL Neon (Drizzle)');
    return createDrizzleStore(drizzle({ client: neon(dbUrl), schema }));
  }
  console.info('Store : mémoire (aucune DATABASE_URL)');
  return createInMemoryStore();
}

export function createInMemoryStore(): RecipeStore {
  return new InMemoryStore();
}
