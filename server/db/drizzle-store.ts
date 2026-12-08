import { and, count, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type {
  CreateRecipeInput,
  UpdateRecipeInput,
} from '../../src/app/core/models/recipe.model.js';
import type { UserId } from '../auth/auth-service.js';
import { UNRESTRICTED_SCOPE } from '../moderation/read-scope.js';
import { toKeysetPage } from '../pagination/keyset-cursor.js';
import type { StoredAudience } from '../recipes/recipe-audience.js';
import {
  HIDDEN_WITH_PHOTO_LIMIT,
  inRequestOrder,
  type RecipeStore,
  type ReservationOutcome,
  type StoredRecipe,
  StoredRecipeSchema,
} from '../store.js';
import * as schema from './schema.js';
import { groupMembers, groups, recipes, type NewRecipeRow, type RecipeRow } from './schema.js';
import type { Transact } from './transactions.js';
import { hiddenAtAfter, recipeVisibleTo } from './visibility.js';

/** Base Drizzle Postgres, quel que soit le driver (node-postgres en prod, PGlite en test). */
export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

type RecipeWithGroupRow = RecipeRow & { readonly groupName: string | null };

/** La base est une frontière : chaque ligne est revalidée avant de sortir du store. */
function toStoredRecipe({
  visibility,
  groupId,
  groupName,
  ...row
}: RecipeWithGroupRow): StoredRecipe {
  return StoredRecipeSchema.parse({
    ...row,
    bannerUrl: row.bannerUrl ?? undefined,
    caloriesPerServing: row.caloriesPerServing ?? undefined,
    createdAt: row.createdAt.toISOString(),
    hiddenAt: row.hiddenAt?.toISOString() ?? null,
    audience: visibility === 'group' ? { kind: 'group', groupId, groupName } : { kind: visibility },
  });
}

function audienceColumns(audience: StoredAudience): Pick<NewRecipeRow, 'visibility' | 'groupId'> {
  return audience.kind === 'group'
    ? { visibility: 'group', groupId: audience.groupId }
    : { visibility: audience.kind, groupId: null };
}

export function toRow({ audience, ...recipe }: StoredRecipe): NewRecipeRow {
  return {
    ...recipe,
    ...audienceColumns(audience),
    bannerUrl: recipe.bannerUrl ?? null,
    caloriesPerServing: recipe.caloriesPerServing ?? null,
    createdAt: new Date(recipe.createdAt),
    hiddenAt: recipe.hiddenAt === null ? null : new Date(recipe.hiddenAt),
  };
}

const recipeReadColumns = {
  id: recipes.id,
  title: recipes.title,
  synopsis: recipes.synopsis,
  category: recipes.category,
  imageUrl: recipes.imageUrl,
  bannerUrl: recipes.bannerUrl,
  prepTimeMinutes: recipes.prepTimeMinutes,
  cookTimeMinutes: recipes.cookTimeMinutes,
  servings: recipes.servings,
  difficulty: recipes.difficulty,
  tags: recipes.tags,
  caloriesPerServing: recipes.caloriesPerServing,
  isFavorite: recipes.isFavorite,
  ingredients: recipes.ingredients,
  steps: recipes.steps,
  createdAt: recipes.createdAt,
  ownerId: recipes.ownerId,
  hiddenAt: recipes.hiddenAt,
  groupId: recipes.groupId,
  visibility: recipes.visibility,
} satisfies Record<keyof RecipeRow, unknown>;

/** Recettes avec le nom courant de leur groupe. */
const selectRecipes = (db: AppDatabase) =>
  db
    .select({ ...recipeReadColumns, groupName: groups.name })
    .from(recipes)
    .leftJoin(groups, eq(groups.id, recipes.groupId));

const newRecipe = (data: CreateRecipeInput, ownerId: UserId, audience: StoredAudience) =>
  StoredRecipeSchema.parse({
    ...data,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    ownerId,
    hiddenAt: null,
    audience,
  });

async function readWritten(db: AppDatabase, id: string): Promise<StoredRecipe> {
  const [row] = await selectRecipes(db).where(eq(recipes.id, id)).limit(1);
  if (!row) throw new Error('Recette écrite introuvable');
  return toStoredRecipe(row);
}

async function insertAndRead(db: AppDatabase, recipe: StoredRecipe): Promise<StoredRecipe> {
  await db.insert(recipes).values(toRow(recipe));
  return readWritten(db, recipe.id);
}

function definedFields(patch: UpdateRecipeInput): Partial<NewRecipeRow> {
  const fields: Partial<NewRecipeRow> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) Object.assign(fields, { [key]: value });
  }
  return fields;
}

export function createDrizzleStore(db: AppDatabase, transact: Transact): RecipeStore {
  const readAfterWrite = async (written: readonly unknown[], id: string) =>
    written.length === 0 ? null : store.getById(id, UNRESTRICTED_SCOPE);

  const store: RecipeStore = {
    async getAll(scope) {
      const rows = await selectRecipes(db)
        .where(recipeVisibleTo(scope))
        .orderBy(desc(recipes.createdAt));
      return rows.map(toStoredRecipe);
    },

    async getById(id, scope) {
      const [row] = await selectRecipes(db)
        .where(and(eq(recipes.id, id), recipeVisibleTo(scope)))
        .limit(1);
      return row ? toStoredRecipe(row) : null;
    },

    async page({ after, limit }, scope) {
      const rows = await selectRecipes(db)
        .where(
          and(
            recipeVisibleTo(scope),
            after === null
              ? undefined
              : sql`(${recipes.createdAt}, ${recipes.id}) < (${after.createdAt}::timestamptz, ${after.id})`,
          ),
        )
        .orderBy(desc(recipes.createdAt), desc(recipes.id))
        .limit(limit + 1);
      return toKeysetPage(rows.map(toStoredRecipe), limit);
    },

    // Ordre et filtre calqués sur `recipes_group_page_idx` : lecture par clé, sans tri.
    async pageInGroup(groupId, { after, limit }, scope) {
      const rows = await selectRecipes(db)
        .where(
          and(
            eq(recipes.groupId, groupId),
            recipeVisibleTo(scope),
            after === null
              ? undefined
              : sql`(${recipes.createdAt}, ${recipes.id}) < (${after.createdAt}::timestamptz, ${after.id})`,
          ),
        )
        .orderBy(desc(recipes.createdAt), desc(recipes.id))
        .limit(limit + 1);
      return toKeysetPage(rows.map(toStoredRecipe), limit);
    },

    async listVisibleAmong(ids, scope) {
      if (ids.length === 0) return [];
      const rows = await selectRecipes(db).where(
        and(inArray(recipes.id, [...new Set(ids)]), recipeVisibleTo(scope)),
      );
      return inRequestOrder(ids, rows.map(toStoredRecipe));
    },

    async setHidden(id, hidden) {
      const written = await db
        .update(recipes)
        .set({ hiddenAt: hiddenAtAfter(recipes.hiddenAt, hidden) })
        .where(eq(recipes.id, id))
        .returning({ id: recipes.id });
      return readAfterWrite(written, id);
    },

    async listHidden(limit) {
      const rows = await selectRecipes(db)
        .where(isNotNull(recipes.hiddenAt))
        .orderBy(desc(recipes.hiddenAt), desc(recipes.id))
        .limit(limit);
      return rows.map(toStoredRecipe);
    },

    async countHidden() {
      const [row] = await db
        .select({ hidden: count() })
        .from(recipes)
        .where(isNotNull(recipes.hiddenAt));
      return row?.hidden ?? 0;
    },

    async hiddenWithPhoto(imageUrl) {
      const rows = await db
        .select({ id: recipes.id })
        .from(recipes)
        .where(and(isNotNull(recipes.hiddenAt), eq(recipes.imageUrl, imageUrl)))
        .limit(HIDDEN_WITH_PHOTO_LIMIT);
      return rows.map(({ id }) => id);
    },

    async countOwnedBy(ownerId) {
      const [row] = await db
        .select({ owned: count() })
        .from(recipes)
        .where(eq(recipes.ownerId, ownerId));
      return row?.owned ?? 0;
    },

    async listOwnedBy(ownerId, limit) {
      const rows = await selectRecipes(db)
        .where(eq(recipes.ownerId, ownerId))
        .orderBy(desc(recipes.createdAt), desc(recipes.id))
        .limit(limit);
      return rows.map(toStoredRecipe);
    },

    create(data, ownerId) {
      return insertAndRead(db, newRecipe(data, ownerId, { kind: 'public' }));
    },

    // Verrou du groupe avant l'écriture : même ordre que les départs, l'adhésion ne bouge pas entre-temps.
    createInGroup(data, ownerId, groupId) {
      return transact(async (tx) => {
        const [group] = await tx
          .select({ name: groups.name })
          .from(groups)
          .where(eq(groups.id, groupId))
          .for('update');
        const [membership] = await tx
          .select({ userId: groupMembers.userId })
          .from(groupMembers)
          .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, ownerId)));
        if (!group || !membership) return null;
        return insertAndRead(
          tx,
          newRecipe(data, ownerId, { kind: 'group', groupId, groupName: group.name }),
        );
      });
    },

    async publish(id, ownerId) {
      const written = await db
        .update(recipes)
        .set({ visibility: 'public', groupId: null })
        .where(and(eq(recipes.id, id), eq(recipes.ownerId, ownerId)))
        .returning({ id: recipes.id });
      return readAfterWrite(written, id);
    },

    // Groupe puis recette verrouillés : même ordre que les départs, aucune réservation pendant un départ.
    reserveForGroup(id, ownerId, groupId) {
      return transact(async (tx): Promise<ReservationOutcome> => {
        const [group] = await tx
          .select({ id: groups.id })
          .from(groups)
          .where(eq(groups.id, groupId))
          .for('update');
        const [membership] = await tx
          .select({ userId: groupMembers.userId })
          .from(groupMembers)
          .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, ownerId)));
        const [recipe] = await tx
          .select({ visibility: recipes.visibility })
          .from(recipes)
          .where(and(eq(recipes.id, id), eq(recipes.ownerId, ownerId)))
          .for('update');
        if (!recipe) return { kind: 'not-found' };
        if (recipe.visibility !== 'private') return { kind: 'not-private' };
        if (!group || !membership) return { kind: 'group-unavailable' };
        await tx
          .update(recipes)
          .set({ visibility: 'group', groupId })
          .where(
            and(
              eq(recipes.id, id),
              eq(recipes.ownerId, ownerId),
              eq(recipes.visibility, 'private'),
            ),
          );
        return { kind: 'reserved', recipe: await readWritten(tx, id) };
      });
    },

    async update(id, patch) {
      const fields = definedFields(patch);
      if (Object.keys(fields).length === 0) return store.getById(id, UNRESTRICTED_SCOPE);
      const written = await db
        .update(recipes)
        .set(fields)
        .where(eq(recipes.id, id))
        .returning({ id: recipes.id });
      return readAfterWrite(written, id);
    },

    async delete(id) {
      const rows = await db.delete(recipes).where(eq(recipes.id, id)).returning({ id: recipes.id });
      return rows.length > 0;
    },

    async deleteAllOwnedBy(ownerId) {
      await db.delete(recipes).where(eq(recipes.ownerId, ownerId));
    },
  };
  return store;
}
