import type * as z from 'zod';
import {
  type CreateRecipeInput,
  NewRecipeRequestSchema,
  type Recipe,
  RecipeSchema,
} from '../../../core/models/recipe.model';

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

export const aCreateRecipeInput = (
  overrides: Partial<CreateRecipeInput> = {},
): CreateRecipeInput => ({ ...defaults, ...overrides });

export type NewRecipeRequestBody = z.infer<typeof NewRecipeRequestSchema>;

/** Par défaut, demande de création d'une recette publique. */
export const aNewRecipeRequest = (
  overrides: Partial<NewRecipeRequestBody> = {},
): NewRecipeRequestBody => NewRecipeRequestSchema.parse({ ...defaults, ...overrides });

export const aRecipe = (overrides: Partial<Recipe> = {}): Recipe =>
  RecipeSchema.parse({
    ...defaults,
    id: 'recette-serveur',
    createdAt: '2026-11-07T10:00:00.000Z',
    matchPercentage: 98,
    canEdit: true,
    hiddenAt: null,
    visibility: { kind: 'public' },
    ...overrides,
  });

export type GroupRef = Readonly<{ id: string; name: string }>;

export const FAMILLE_MARTIN: GroupRef = {
  id: '6f1c2b0e-4a3d-4c5e-9b7a-1d2e3f4a5b6c',
  name: 'Famille Martin',
};

export const aGroupRecipe = (group: GroupRef, overrides: Partial<Recipe> = {}): Recipe =>
  aRecipe({
    ...overrides,
    visibility: { kind: 'group', groupId: group.id, groupName: group.name },
  });

export const aPrivateRecipe = (overrides: Partial<Recipe> = {}): Recipe =>
  aRecipe({ ...overrides, visibility: { kind: 'private' } });
