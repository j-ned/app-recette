import { z } from 'zod';
import {
  type CreateRecipeInput,
  RecipeContentSchema,
  type UpdateRecipeInput,
} from '../src/app/core/models/recipe.model.js';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { type UserId, UserIdSchema } from './auth/auth-service.js';
import { newestHiddenFirst } from './moderation/hidden-content.js';
import { type Hiding, isVisibleTo, type ReadScope } from './moderation/read-scope.js';

/** Recette telle que stockée : jamais servie telle quelle, l'auteur ne sort pas du serveur. */
export const StoredRecipeSchema = RecipeContentSchema.extend({
  ownerId: UserIdSchema.nullable(),
  hiddenAt: z.iso.datetime().nullable(),
});

export type StoredRecipe = z.infer<typeof StoredRecipeSchema>;

export interface RecipeStore {
  getAll(scope: ReadScope): Promise<StoredRecipe[]>;
  getById(id: string, scope: ReadScope): Promise<StoredRecipe | null>;
  setHidden(id: string, hidden: Hiding): Promise<StoredRecipe | null>;
  /** Toutes les recettes masquées, de tous les auteurs, du plus récent au plus ancien masquage. */
  listHidden(limit: number): Promise<StoredRecipe[]>;
  countHidden(): Promise<number>;
  listOwnedBy(ownerId: UserId, limit: number): Promise<StoredRecipe[]>;
  create(data: CreateRecipeInput, ownerId: UserId): Promise<StoredRecipe>;
  update(id: string, data: UpdateRecipeInput): Promise<StoredRecipe | null>;
  delete(id: string): Promise<boolean>;
  deleteAllOwnedBy(ownerId: UserId): Promise<void>;
}

/** Applique un patch validé ; le résultat est revalidé pour garantir une recette complète. */
function applyPatch(current: StoredRecipe, patch: UpdateRecipeInput): StoredRecipe {
  return StoredRecipeSchema.parse({ ...current, ...patch });
}

class InMemoryStore implements RecipeStore {
  private recipes: StoredRecipe[] = INITIAL_RECIPES.map((r) => ({
    ...r,
    ownerId: null,
    hiddenAt: null,
  }));

  getAll(scope: ReadScope): Promise<StoredRecipe[]> {
    return Promise.resolve(this.recipes.filter((r) => isVisibleToReader(scope, r)));
  }

  getById(id: string, scope: ReadScope): Promise<StoredRecipe | null> {
    const found = this.recipes.find((r) => r.id === id);
    return Promise.resolve(found && isVisibleToReader(scope, found) ? { ...found } : null);
  }

  setHidden(id: string, hidden: Hiding): Promise<StoredRecipe | null> {
    return Promise.resolve(
      this.replace(id, (current) => ({
        ...current,
        hiddenAt: hidden === null ? null : (current.hiddenAt ?? hidden.at.toISOString()),
      })),
    );
  }

  listHidden(limit: number): Promise<StoredRecipe[]> {
    return Promise.resolve(this.hidden().sort(newestHiddenFirst).slice(0, limit));
  }

  countHidden(): Promise<number> {
    return Promise.resolve(this.hidden().length);
  }

  listOwnedBy(ownerId: UserId, limit: number): Promise<StoredRecipe[]> {
    return Promise.resolve(
      this.recipes
        .filter((r) => r.ownerId === ownerId)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || byIdDesc(a, b))
        .slice(0, limit),
    );
  }

  create(data: CreateRecipeInput, ownerId: UserId): Promise<StoredRecipe> {
    const newRecipe = StoredRecipeSchema.parse({
      ...data,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ownerId,
      hiddenAt: null,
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

  deleteAllOwnedBy(ownerId: UserId): Promise<void> {
    this.recipes = this.recipes.filter((r) => r.ownerId !== ownerId);
    return Promise.resolve();
  }

  private hidden(): StoredRecipe[] {
    return this.recipes.filter((r) => r.hiddenAt !== null);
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

const isVisibleToReader = (scope: ReadScope, recipe: StoredRecipe) =>
  isVisibleTo(scope, { hiddenAt: recipe.hiddenAt, authorId: recipe.ownerId });

/** Même ordre que Postgres (`id desc`) pour départager deux recettes publiées au même instant. */
function byIdDesc(a: StoredRecipe, b: StoredRecipe): number {
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}
