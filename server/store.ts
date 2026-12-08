import { z } from 'zod';
import {
  type CreateRecipeInput,
  RecipeContentSchema,
  type UpdateRecipeInput,
} from '../src/app/core/models/recipe.model.js';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { type UserId, UserIdSchema } from './auth/auth-service.js';
import type { GroupId } from './groups/group-store.js';
import { newestHiddenFirst } from './moderation/hidden-content.js';
import type { Hiding, ListScope, ReadScope } from './moderation/read-scope.js';
import {
  isPast,
  type KeysetPage,
  type KeysetPageRequest,
  newestFirst,
  toKeysetPage,
} from './pagination/keyset-cursor.js';
import {
  canReadRecipe,
  type GroupDirectory,
  type GroupRecipeRelease,
  NO_GROUPS,
  StoredAudienceSchema,
} from './recipes/recipe-audience.js';

/** Recette telle que stockée : jamais servie telle quelle, l'auteur ne sort pas du serveur. */
export const StoredRecipeSchema = RecipeContentSchema.extend({
  ownerId: UserIdSchema.nullable(),
  hiddenAt: z.iso.datetime().nullable(),
  audience: StoredAudienceSchema,
});

export type StoredRecipe = z.infer<typeof StoredRecipeSchema>;

export type ReservationOutcome =
  | { readonly kind: 'reserved'; readonly recipe: StoredRecipe }
  | { readonly kind: 'not-private' }
  | { readonly kind: 'group-unavailable' }
  | { readonly kind: 'not-found' };

/** Une seule recette masquée suffit à retenir une photo : la borne garde la lecture courte. */
export const HIDDEN_WITH_PHOTO_LIMIT = 10;

export interface RecipeStore {
  getAll(scope: ListScope): Promise<StoredRecipe[]>;
  getById(id: string, scope: ReadScope): Promise<StoredRecipe | null>;
  /** Catalogue lisible dans `scope`, du plus récent au plus ancien, une page bornée à la fois. */
  page(request: KeysetPageRequest, scope: ListScope): Promise<KeysetPage<StoredRecipe>>;
  /** Recettes du groupe lisibles dans `scope`, du plus récent au plus ancien ; page vide pour un groupe inconnu. */
  pageInGroup(
    groupId: GroupId,
    request: KeysetPageRequest,
    scope: ListScope,
  ): Promise<KeysetPage<StoredRecipe>>;
  /** Recettes de `ids` lisibles dans `scope`, en une lecture : ordre de première apparition, sans doublon, inconnues ignorées. */
  listVisibleAmong(ids: readonly string[], scope: ListScope): Promise<StoredRecipe[]>;
  setHidden(id: string, hidden: Hiding): Promise<StoredRecipe | null>;
  /** Toutes les recettes masquées, de tous les auteurs, du plus récent au plus ancien masquage. */
  listHidden(limit: number): Promise<StoredRecipe[]>;
  countHidden(): Promise<number>;
  /** Identifiants des recettes masquées dont la photo est exactement `imageUrl`, au plus `HIDDEN_WITH_PHOTO_LIMIT`. */
  hiddenWithPhoto(imageUrl: string): Promise<readonly string[]>;
  listOwnedBy(ownerId: UserId, limit: number): Promise<StoredRecipe[]>;
  /** Toutes audiences, masquées comprises : ce que le compte occupe réellement. */
  countOwnedBy(ownerId: UserId): Promise<number>;
  /** Toujours publique : une recette de groupe passe par `createInGroup`. */
  create(data: CreateRecipeInput, ownerId: UserId): Promise<StoredRecipe>;
  /** `null` : groupe inconnu ou dont l'auteur n'est pas membre — rien n'est créé. */
  createInGroup(
    data: CreateRecipeInput,
    ownerId: UserId,
    groupId: GroupId,
  ): Promise<StoredRecipe | null>;
  /** Idempotent, définitif, masquage conservé ; `null` si la recette n'existe pas ou n'est pas à `ownerId`. */
  publish(id: string, ownerId: UserId): Promise<StoredRecipe | null>;
  /** Seule une recette privée de `ownerId` se réserve, et seulement à un groupe dont il est membre. */
  reserveForGroup(id: string, ownerId: UserId, groupId: GroupId): Promise<ReservationOutcome>;
  update(id: string, data: UpdateRecipeInput): Promise<StoredRecipe | null>;
  delete(id: string): Promise<boolean>;
  deleteAllOwnedBy(ownerId: UserId): Promise<void>;
}

/** Ordre de première apparition dans `ids`, chaque recette une fois ; un identifiant absent de `found` est ignoré. */
export function inRequestOrder(
  ids: readonly string[],
  found: readonly StoredRecipe[],
): StoredRecipe[] {
  const byId = new Map(found.map((recipe) => [recipe.id, recipe]));
  return [...new Set(ids)].flatMap((id) => byId.get(id) ?? []);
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
    audience: { kind: 'public' },
  }));

  constructor(private readonly directory: GroupDirectory) {}

  getAll(scope: ListScope): Promise<StoredRecipe[]> {
    return Promise.resolve(
      this.recipes.filter((r) => this.canRead(scope, r)).map((r) => this.withGroupName(r)),
    );
  }

  getById(id: string, scope: ReadScope): Promise<StoredRecipe | null> {
    const found = this.recipes.find((r) => r.id === id);
    return Promise.resolve(found && this.canRead(scope, found) ? this.withGroupName(found) : null);
  }

  page({ after, limit }: KeysetPageRequest, scope: ListScope): Promise<KeysetPage<StoredRecipe>> {
    const rows = this.recipes
      .filter((r) => this.canRead(scope, r) && (after === null || isPast(r, after)))
      .sort(newestFirst)
      .slice(0, limit + 1)
      .map((r) => this.withGroupName(r));
    return Promise.resolve(toKeysetPage(rows, limit));
  }

  pageInGroup(
    groupId: GroupId,
    { after, limit }: KeysetPageRequest,
    scope: ListScope,
  ): Promise<KeysetPage<StoredRecipe>> {
    const rows = this.recipes
      .filter((r) => r.audience.kind === 'group' && r.audience.groupId === groupId)
      .filter((r) => this.canRead(scope, r) && (after === null || isPast(r, after)))
      .sort(newestFirst)
      .slice(0, limit + 1)
      .map((r) => this.withGroupName(r));
    return Promise.resolve(toKeysetPage(rows, limit));
  }

  listVisibleAmong(ids: readonly string[], scope: ListScope): Promise<StoredRecipe[]> {
    const readable = this.recipes.filter((r) => ids.includes(r.id) && this.canRead(scope, r));
    return Promise.resolve(inRequestOrder(ids, readable).map((r) => this.withGroupName(r)));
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
    return Promise.resolve(
      this.hidden()
        .sort(newestHiddenFirst)
        .slice(0, limit)
        .map((r) => this.withGroupName(r)),
    );
  }

  countHidden(): Promise<number> {
    return Promise.resolve(this.hidden().length);
  }

  hiddenWithPhoto(imageUrl: string): Promise<readonly string[]> {
    return Promise.resolve(
      this.hidden()
        .filter((r) => r.imageUrl === imageUrl)
        .slice(0, HIDDEN_WITH_PHOTO_LIMIT)
        .map((r) => r.id),
    );
  }

  countOwnedBy(ownerId: UserId): Promise<number> {
    return Promise.resolve(this.recipes.filter((r) => r.ownerId === ownerId).length);
  }

  listOwnedBy(ownerId: UserId, limit: number): Promise<StoredRecipe[]> {
    return Promise.resolve(
      this.recipes
        .filter((r) => r.ownerId === ownerId)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || byIdDesc(a, b))
        .slice(0, limit)
        .map((r) => this.withGroupName(r)),
    );
  }

  create(data: CreateRecipeInput, ownerId: UserId): Promise<StoredRecipe> {
    return Promise.resolve(this.insert(data, ownerId, { kind: 'public' }));
  }

  createInGroup(
    data: CreateRecipeInput,
    ownerId: UserId,
    groupId: GroupId,
  ): Promise<StoredRecipe | null> {
    const groupName = this.directory.nameOf(groupId);
    if (groupName === null || !this.directory.isMember(groupId, ownerId)) {
      return Promise.resolve(null);
    }
    return Promise.resolve(this.insert(data, ownerId, { kind: 'group', groupId, groupName }));
  }

  publish(id: string, ownerId: UserId): Promise<StoredRecipe | null> {
    if (!this.ownedBy(id, ownerId)) return Promise.resolve(null);
    return Promise.resolve(
      this.replace(id, (current) => ({ ...current, audience: { kind: 'public' } })),
    );
  }

  reserveForGroup(id: string, ownerId: UserId, groupId: GroupId): Promise<ReservationOutcome> {
    const owned = this.ownedBy(id, ownerId);
    if (!owned) return Promise.resolve({ kind: 'not-found' });
    if (owned.audience.kind !== 'private') return Promise.resolve({ kind: 'not-private' });
    const groupName = this.directory.nameOf(groupId);
    if (groupName === null || !this.directory.isMember(groupId, ownerId)) {
      return Promise.resolve({ kind: 'group-unavailable' });
    }
    const recipe = this.replace(id, (current) => ({
      ...current,
      audience: { kind: 'group', groupId, groupName },
    }));
    return Promise.resolve(recipe ? { kind: 'reserved', recipe } : { kind: 'not-found' });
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

  privatize(groupId: GroupId, author: UserId | 'every-author'): void {
    this.recipes = this.recipes.map((r) =>
      r.audience.kind === 'group' &&
      r.audience.groupId === groupId &&
      (author === 'every-author' || r.ownerId === author)
        ? { ...r, audience: { kind: 'private' } }
        : r,
    );
  }

  private insert(
    data: CreateRecipeInput,
    ownerId: UserId,
    audience: StoredRecipe['audience'],
  ): StoredRecipe {
    const newRecipe = StoredRecipeSchema.parse({
      ...data,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      ownerId,
      hiddenAt: null,
      audience,
    });
    this.recipes = [newRecipe, ...this.recipes];
    return newRecipe;
  }

  private canRead(scope: ReadScope | ListScope, recipe: StoredRecipe): boolean {
    const reader = scope.kind === 'public' || scope.kind === 'unrestricted' ? null : scope.userId;
    return canReadRecipe(
      scope,
      { hiddenAt: recipe.hiddenAt, authorId: recipe.ownerId, audience: recipe.audience },
      (groupId) => reader !== null && this.directory.isMember(groupId, reader),
    );
  }

  /** Le nom d'un groupe peut changer après la création : il est relu à chaque sortie. */
  private withGroupName(recipe: StoredRecipe): StoredRecipe {
    const { audience } = recipe;
    if (audience.kind !== 'group') return { ...recipe };
    const groupName = this.directory.nameOf(audience.groupId);
    // Même garde que la clé étrangère composite : un groupe disparu sans privatisation est un bug.
    if (groupName === null) throw new Error('Recette rattachée à un groupe inexistant');
    return { ...recipe, audience: { ...audience, groupName } };
  }

  private ownedBy(id: string, ownerId: UserId): StoredRecipe | undefined {
    return this.recipes.find((r) => r.id === id && r.ownerId === ownerId);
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
    return this.withGroupName(updated);
  }
}

/** Store de développement et de test ; la prod utilise le store Drizzle. Sans annuaire, personne n'est membre de rien. */
export function createInMemoryStore(
  directory: GroupDirectory = NO_GROUPS,
): RecipeStore & GroupRecipeRelease {
  return new InMemoryStore(directory);
}

/** Même ordre que Postgres (`id desc`) pour départager deux recettes publiées au même instant. */
function byIdDesc(a: StoredRecipe, b: StoredRecipe): number {
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}
