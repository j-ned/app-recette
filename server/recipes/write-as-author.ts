import type { Context } from 'hono';
import type { Viewer } from '../auth/auth-service.js';
import { readScopeOf } from '../moderation/read-scope.js';
import { problem } from '../problem.js';
import type { RecipeStore, StoredRecipe } from '../store.js';
import { decideWrite } from './authorization.js';

export const recipeNotFound = (c: Context) =>
  problem(c, { title: 'Ressource introuvable', status: 404 });

export const authorOnly = (c: Context) =>
  problem(c, { title: 'Action réservée à l’auteur de la recette', status: 403 });

/** L'existence passe avant le droit : 404 pour un id inconnu ou masqué au lecteur, 403 ensuite. */
export async function writeAsAuthor(
  c: Context,
  store: RecipeStore,
  { id, viewer }: { readonly id: string; readonly viewer: Viewer },
  write: (current: StoredRecipe) => Promise<Response>,
): Promise<Response> {
  const decision = decideWrite(await store.getById(id, readScopeOf(viewer)), viewer);
  switch (decision.kind) {
    case 'not-found':
      return recipeNotFound(c);
    case 'forbidden':
      return authorOnly(c);
    case 'allowed':
      return write(decision.recipe);
  }
}
