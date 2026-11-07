import { z } from 'zod';
import {
  type CreateRecipeInput,
  RecipeContentSchema,
  type UpdateRecipeInput,
} from '../src/app/core/models/recipe.model';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes';
import { type UserId, UserIdSchema } from './auth/auth-service';

/** Recette telle que stockée : jamais servie telle quelle, l'auteur ne sort pas du serveur. */
export const StoredRecipeSchema = RecipeContentSchema.extend({
  ownerId: UserIdSchema.nullable(),
});

export type StoredRecipe = z.infer<typeof StoredRecipeSchema>;

export interface RecipeStore {
  getAll(): Promise<StoredRecipe[]>;
  getById(id: string): Promise<StoredRecipe | null>;
  create(data: CreateRecipeInput, ownerId: UserId): Promise<StoredRecipe>;
  update(id: string, data: UpdateRecipeInput): Promise<StoredRecipe | null>;
  delete(id: string): Promise<boolean>;
  toggleFavorite(id: string): Promise<StoredRecipe | null>;
}

/** Applique un patch validé ; le résultat est revalidé pour garantir une recette complète. */
function applyPatch(current: StoredRecipe, patch: UpdateRecipeInput): StoredRecipe {
  return StoredRecipeSchema.parse({ ...current, ...patch });
}

class InMemoryStore implements RecipeStore {
  private recipes: StoredRecipe[] = INITIAL_RECIPES.map((r) => ({ ...r, ownerId: null }));

  getAll(): Promise<StoredRecipe[]> {
    return Promise.resolve([...this.recipes]);
  }

  getById(id: string): Promise<StoredRecipe | null> {
    const found = this.recipes.find((r) => r.id === id);
    return Promise.resolve(found ? { ...found } : null);
  }

  create(data: CreateRecipeInput, ownerId: UserId): Promise<StoredRecipe> {
    const newRecipe = StoredRecipeSchema.parse({
      ...data,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ownerId,
    });
    this.recipes = [newRecipe, ...this.recipes];
    return Promise.resolve(newRecipe);
  }

  update(id: string, data: UpdateRecipeInput): Promise<StoredRecipe | null> {
    return Promise.resolve(this.replace(id, (current) => applyPatch(current, data)));
  }

  delete(id: string): Promise<boolean> {
    const before = this.recipes.length;
    this.recipes = this.recipes.filter((r) => r.id !== id);
    return Promise.resolve(this.recipes.length < before);
  }

  toggleFavorite(id: string): Promise<StoredRecipe | null> {
    return Promise.resolve(
      this.replace(id, (current) => ({ ...current, isFavorite: !current.isFavorite })),
    );
  }

  private replace(
    id: string,
    change: (current: StoredRecipe) => StoredRecipe,
  ): StoredRecipe | null {
    const current = this.recipes.find((r) => r.id === id);
    if (!current) return null;
    const updated = change(current);
    this.recipes = this.recipes.map((r) => (r.id === id ? updated : r));
    return updated;
  }
}

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryStore(): RecipeStore {
  return new InMemoryStore();
}
