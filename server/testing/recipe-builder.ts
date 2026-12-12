import {
  type CreateRecipeInput,
  type Recipe,
  RecipeSchema,
} from '../../src/app/core/models/recipe.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { GroupId } from '../groups/group-store.js';
import { type StoredRecipe, StoredRecipeSchema } from '../store.js';

const defaults = {
  title: 'Pizza Margherita Napolitaine',
  synopsis: 'Tomate San Marzano, Mozzarella di Bufala et basilic frais.',
  category: 'Tendances',
  imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800',
  prepTimeMinutes: 20,
  cookTimeMinutes: 5,
  servings: 2,
  difficulty: 'Moyen',
  tags: ['Italien'],
  ingredients: [{ name: 'Farine', amount: '300g' }],
  steps: [{ order: 1, instruction: 'Pétrissez et laissez lever 24h.' }],
} satisfies CreateRecipeInput;

const defaultAuthor = UserIdSchema.parse('user-ana');

export const aCreateRecipeInput = (
  overrides: Partial<CreateRecipeInput> = {},
): CreateRecipeInput => ({
  ...defaults,
  ...overrides,
});

export const aStoredRecipe = (overrides: Partial<StoredRecipe> = {}): StoredRecipe =>
  StoredRecipeSchema.parse({
    ...defaults,
    id: 'recette-stockee',
    createdAt: '2026-11-07T10:00:00.000Z',
    ownerId: null,
    hiddenAt: null,
    audience: { kind: 'public' },
    ...overrides,
  });

export const aGroupRecipe = (
  group: Readonly<{ id: GroupId; name: string }>,
  overrides: Partial<StoredRecipe> = {},
): StoredRecipe =>
  aStoredRecipe({
    ownerId: defaultAuthor,
    audience: { kind: 'group', groupId: group.id, groupName: group.name },
    ...overrides,
  });

export const aPrivateRecipe = (overrides: Partial<StoredRecipe> = {}): StoredRecipe =>
  aStoredRecipe({ ownerId: defaultAuthor, audience: { kind: 'private' }, ...overrides });

/** Recette telle que l'API la sert à un lecteur anonyme : publique, sans droit d'écriture. */
export const aRecipeView = (overrides: Partial<Recipe> = {}): Recipe =>
  RecipeSchema.parse({
    ...defaults,
    id: 'recette-servie',
    createdAt: '2026-11-07T10:00:00.000Z',
    canEdit: false,
    canCopy: false,
    hiddenAt: null,
    visibility: { kind: 'public' },
    rating: { kind: 'new' },
    ...overrides,
  });
