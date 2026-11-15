import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { UserId } from '../auth/auth-service.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import { seedRecipes } from '../db/seed-data.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';
import type { AdminScene } from './admin.js';
import { pgliteHarness } from './auth-spec-harness.js';
import { aCreateRecipeInput } from './recipe-builder.js';
import type { TestSession } from './session.js';
import { buildTestApp } from './test-app.js';

/** Stores Drizzle et authentification sur la même base : un masquage se lit comme en production. */
export async function moderationScene(
  clock: Clock,
  { photos }: { readonly photos?: PhotoLibrary } = {},
): Promise<AdminScene> {
  const harness = await pgliteHarness();
  assert(harness.database.kind === 'drizzle', 'base Drizzle attendue');
  const { db } = harness.database;
  await seedRecipes(db, INITIAL_RECIPES);
  const testApp = buildTestApp(
    {
      clock,
      photos,
      store: createDrizzleStore(db, (work) => db.transaction(work)),
      favorites: createDrizzleFavoriteStore(db),
      votes: createDrizzleVoteStore(db),
      comments: createDrizzleCommentStore(db),
    },
    { database: harness.database },
  );
  return { ...testApp, db, dispose: harness.dispose };
}

export const adminRecipePath = (id: string) => `/api/admin/recipes/${encodeURIComponent(id)}`;

export const adminCommentPath = (id: string) => `/api/admin/comments/${encodeURIComponent(id)}`;

export const recipeHiddenPath = (id: string) =>
  `/api/admin/recipes/${encodeURIComponent(id)}/hidden`;

export async function hideRecipe(admin: TestSession, id: string): Promise<void> {
  const res = await admin.request(recipeHiddenPath(id), { method: 'PUT' });
  assert(res.status === 200, `masquage de ${id} refusé (${String(res.status)})`);
}

export const commentHiddenPath = (id: string) =>
  `/api/admin/comments/${encodeURIComponent(id)}/hidden`;

export async function hideComment(admin: TestSession, id: string): Promise<void> {
  const res = await admin.request(commentHiddenPath(id), { method: 'PUT' });
  assert(res.status === 200, `masquage du commentaire ${id} refusé (${String(res.status)})`);
}

export const MATRIX_HIDDEN_AT = new Date('2026-11-12T09:30:00.000Z');

export interface RecipeVisibilityMatrix {
  readonly demoVisible: string;
  readonly demoHidden: string;
  readonly anaVisible: string;
  readonly anaHidden: string;
}

/** Démonstrations hors matrice : visibles de tous, quel que soit le lecteur. */
export const UNTOUCHED_DEMO_IDS = INITIAL_RECIPES.slice(2).map((recipe) => recipe.id);

export async function seedRecipeVisibilityMatrix(
  store: RecipeStore,
  ana: UserId,
): Promise<RecipeVisibilityMatrix> {
  const [demoVisible, demoHidden] = INITIAL_RECIPES;
  assert(demoVisible && demoHidden, 'deux recettes de démonstration attendues');
  const anaVisible = await store.create(aCreateRecipeInput({ title: 'Gratin d’Ana' }), ana);
  const anaHidden = await store.create(aCreateRecipeInput({ title: 'Soupe d’Ana' }), ana);
  await store.setHidden(demoHidden.id, { at: MATRIX_HIDDEN_AT });
  await store.setHidden(anaHidden.id, { at: MATRIX_HIDDEN_AT });
  return {
    demoVisible: demoVisible.id,
    demoHidden: demoHidden.id,
    anaVisible: anaVisible.id,
    anaHidden: anaHidden.id,
  };
}
