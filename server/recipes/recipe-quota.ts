import type { Context } from 'hono';
import type { UserId } from '../auth/auth-service.js';
import { problem } from '../problem.js';
import type { RecipeStore } from '../store.js';

/** Au-delà, un compte ne crée ni ne copie de recette : la base et les listes restent bornées. */
export const RECIPES_PER_ACCOUNT = 500;

/**
 * Lecture puis écriture sans verrou : deux créations simultanées peuvent dépasser d'une unité.
 * La borne protège le stockage, elle n'est pas un invariant métier.
 */
export async function recipeQuotaReached(
  store: Pick<RecipeStore, 'countOwnedBy'>,
  ownerId: UserId,
): Promise<boolean> {
  return (await store.countOwnedBy(ownerId)) >= RECIPES_PER_ACCOUNT;
}

export const recipeQuotaRefused = (c: Context) =>
  problem(c, {
    title: 'Nombre maximal de recettes atteint',
    status: 422,
    code: 'RECIPE_QUOTA_REACHED',
    detail: `Un compte garde au plus ${String(RECIPES_PER_ACCOUNT)} recettes. Supprimez-en une pour en ajouter.`,
  });
