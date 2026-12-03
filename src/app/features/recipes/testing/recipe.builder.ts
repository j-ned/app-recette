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

/** Droit de copie accordé par le serveur ; un builder ne l'accorde jamais par défaut. */
export const COPYABLE = { canCopy: true } as const;

// Le serveur n'accorde la copie que sur une recette publique.
const NOT_COPYABLE = { canCopy: false } as const;

export const aRecipe = (overrides: Partial<Recipe> = {}): Recipe =>
  RecipeSchema.parse({
    ...defaults,
    id: 'recette-serveur',
    createdAt: '2026-11-07T10:00:00.000Z',
    canEdit: true,
    canCopy: false,
    hiddenAt: null,
    visibility: { kind: 'public' },
    rating: { kind: 'new' },
    ...overrides,
  });

/** Score tel que le serveur le sert : le builder ne le calcule pas. */
export const aRatedRecipe = (
  percent: number,
  votes: number,
  overrides: Partial<Recipe> = {},
): Recipe => aRecipe({ ...overrides, rating: { kind: 'rated', percent, votes } });

export type GroupRef = Readonly<{ id: string; name: string }>;

export const FAMILLE_MARTIN: GroupRef = {
  id: '6f1c2b0e-4a3d-4c5e-9b7a-1d2e3f4a5b6c',
  name: 'Famille Martin',
};

export const aGroupRecipe = (group: GroupRef, overrides: Partial<Recipe> = {}): Recipe =>
  aRecipe({
    ...overrides,
    ...NOT_COPYABLE,
    visibility: { kind: 'group', groupId: group.id, groupName: group.name },
  });

export const aPrivateRecipe = (overrides: Partial<Recipe> = {}): Recipe =>
  aRecipe({ ...overrides, ...NOT_COPYABLE, visibility: { kind: 'private' } });
