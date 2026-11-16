import * as z from 'zod';
import { RecipeVisibilitySchema, VisibleToSchema } from './recipe-visibility.model.js';

export const RecipeIngredientSchema = z.object({
  name: z.string().min(1, "Le nom de l'ingrédient est requis"),
  amount: z.string().min(1, 'La quantité est requise'),
  category: z.string().optional(),
});

export const RecipeStepSchema = z.object({
  order: z.number().int().positive(),
  title: z.string().optional(),
  instruction: z.string().min(1, "L'instruction est requise"),
  tip: z.string().optional(),
});

export const RecipeCategorySchema = z.enum([
  'Tendances',
  'Express (<20m)',
  'Classiques & Terroir',
  'Saveurs du Monde',
  'Desserts & Douceurs',
  'Végétarien',
]);

export const RecipeDifficultySchema = z.enum(['Facile', 'Moyen', 'Difficile']);

const MatchPercentageSchema = z.number().int().min(50).max(100);
const TagsSchema = z.array(z.string());

/** Champs sans valeur par défaut : une mise à jour partielle ne doit rien compléter. */
const RecipeFieldsSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(2, 'Le titre doit comporter au moins 2 caractères'),
  synopsis: z.string().min(5, 'Le synopsis doit comporter au moins 5 caractères'),
  category: RecipeCategorySchema,
  imageUrl: z.url('URL de photo invalide'),
  bannerUrl: z.url('URL de bannière invalide').optional(),
  prepTimeMinutes: z.number().int().nonnegative(),
  cookTimeMinutes: z.number().int().nonnegative(),
  servings: z.number().int().positive(),
  difficulty: RecipeDifficultySchema,
  matchPercentage: MatchPercentageSchema,
  tags: TagsSchema,
  caloriesPerServing: z.number().int().positive().optional(),
  ingredients: z.array(RecipeIngredientSchema).min(1, 'Au moins un ingrédient requis'),
  steps: z.array(RecipeStepSchema).min(1, 'Au moins une étape requise'),
  createdAt: z.iso.datetime().or(z.string()),
});

export const RecipeContentSchema = RecipeFieldsSchema.extend({
  matchPercentage: MatchPercentageSchema.default(98),
  tags: TagsSchema.default([]),
});

/** Vue servie par l'API : le contenu, ce que le lecteur a le droit d'en faire, son masquage et son audience. */
export const RecipeSchema = RecipeContentSchema.extend({
  canEdit: z.boolean(),
  canCopy: z.boolean(),
  hiddenAt: z.iso.datetime().nullable(),
  visibility: RecipeVisibilitySchema,
});

/** Ici plutôt qu'à côté des schémas de visibilité : `recipe-visibility.model` ne peut importer `RecipeSchema` sans cycle. */
export const GroupRecipePageSchema = z
  .object({ items: z.array(RecipeSchema).readonly(), nextCursor: z.string().nullable() })
  .readonly();

export const CreateRecipeSchema = RecipeContentSchema.omit({
  id: true,
  createdAt: true,
  matchPercentage: true,
}).extend({
  matchPercentage: MatchPercentageSchema.optional(),
});

/** Corps de création : sans cible, la recette est publique. */
export const NewRecipeRequestSchema = CreateRecipeSchema.extend({
  visibleTo: VisibleToSchema.default({ kind: 'public' }),
});

/** Mise à jour partielle : l'identité (`id`, `createdAt`) n'est jamais modifiable par le client. */
export const UpdateRecipeSchema = RecipeFieldsSchema.omit({ id: true, createdAt: true }).partial();

export type RecipeIngredient = z.infer<typeof RecipeIngredientSchema>;
export type RecipeStep = z.infer<typeof RecipeStepSchema>;
export type RecipeCategory = z.infer<typeof RecipeCategorySchema>;
export type RecipeDifficulty = z.infer<typeof RecipeDifficultySchema>;
export type RecipeContent = z.infer<typeof RecipeContentSchema>;
export type Recipe = z.infer<typeof RecipeSchema>;
export type CreateRecipeInput = z.infer<typeof CreateRecipeSchema>;
export type NewRecipeRequest = z.infer<typeof NewRecipeRequestSchema>;
export type GroupRecipePage = z.infer<typeof GroupRecipePageSchema>;
export type UpdateRecipeInput = z.infer<typeof UpdateRecipeSchema>;
