import type { RecipeContent } from '../../src/app/core/models/recipe.model';
import { toRow, type AppDatabase } from './drizzle-store';
import { recipes } from './schema';

/** Insère les recettes de démonstration en une requête ; sans effet sur les ids déjà présents. */
export async function seedRecipes(
  db: AppDatabase,
  data: readonly RecipeContent[],
): Promise<number> {
  if (data.length === 0) return 0;
  const inserted = await db
    .insert(recipes)
    .values(data.map((recipe) => toRow({ ...recipe, ownerId: null })))
    .onConflictDoNothing({ target: recipes.id })
    .returning({ id: recipes.id });
  return inserted.length;
}
