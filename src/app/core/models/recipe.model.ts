import * as z from 'zod';
import { RecipeRatingSchema } from './recipe-rating.model.js';
import { RecipeVisibilitySchema, VisibleToSchema } from './recipe-visibility.model.js';

/** Bornes d'une recette écrite par un compte ; une recette déjà enregistrée reste lisible au-delà. */
export const RECIPE_LIMITS = {
  title: 120,
  /** Synopsis, instruction, astuce. */
  text: 2000,
  /** Nom, quantité et rayon d'un ingrédient, titre d'une étape. */
  label: 200,
  /** Ingrédients, étapes. */
  items: 100,
  tags: 20,
  tag: 40,
  url: 2048,
  /** Une semaine. */
  minutes: 10_080,
  servings: 1000,
  calories: 100_000,
} as const;

export const RecipeCategorySchema = z.enum([
  'Tendances',
  'Express (<20m)',
  'Classiques & Terroir',
  'Saveurs du Monde',
  'Desserts & Douceurs',
  'Végétarien',
]);

export const RecipeDifficultySchema = z.enum(['Facile', 'Moyen', 'Difficile']);

type RecipeLimits = typeof RECIPE_LIMITS;

const HTTPS_ONLY = /^https$/;

/**
 * Mêmes champs, lus ou écrits. `limits` absent : lecture d'une recette enregistrée, jamais refusée
 * pour sa taille. `limits` présent : écriture par un compte, bornée et aux photos en https.
 */
function recipeSchemas(limits?: RecipeLimits) {
  const atMost = (schema: z.ZodString, max: number | undefined) =>
    max === undefined ? schema : schema.max(max, `${String(max)} caractères au plus`);
  const upTo = <T extends z.ZodNumber>(schema: T, max: number | undefined) =>
    max === undefined ? schema : schema.max(max, `${String(max)} au plus`);
  const photoUrl = (message: string) =>
    limits
      ? z.url({ protocol: HTTPS_ONLY, error: message }).max(limits.url, 'Adresse trop longue')
      : z.url(message);

  const ingredient = z.object({
    name: atMost(z.string().min(1, "Le nom de l'ingrédient est requis"), limits?.label),
    amount: atMost(z.string().min(1, 'La quantité est requise'), limits?.label),
    category: atMost(z.string(), limits?.label).optional(),
  });
  const step = z.object({
    order: z.number().int().positive(),
    title: atMost(z.string(), limits?.label).optional(),
    instruction: atMost(z.string().min(1, "L'instruction est requise"), limits?.text),
    tip: atMost(z.string(), limits?.text).optional(),
  });
  const ingredients = z.array(ingredient).min(1, 'Au moins un ingrédient requis');
  const steps = z.array(step).min(1, 'Au moins une étape requise');
  const tagList = z.array(atMost(z.string(), limits?.tag));
  const tags = limits
    ? tagList.max(limits.tags, `${String(limits.tags)} étiquettes au plus`)
    : tagList;

  /** Champs sans valeur par défaut : une mise à jour partielle ne doit rien compléter. */
  const fields = z.object({
    id: z.string().min(1),
    title: atMost(
      z.string().min(2, 'Le titre doit comporter au moins 2 caractères'),
      limits?.title,
    ),
    synopsis: atMost(
      z.string().min(5, 'Le synopsis doit comporter au moins 5 caractères'),
      limits?.text,
    ),
    category: RecipeCategorySchema,
    imageUrl: photoUrl('URL de photo invalide'),
    bannerUrl: photoUrl('URL de bannière invalide').optional(),
    prepTimeMinutes: upTo(z.number().int().nonnegative(), limits?.minutes),
    cookTimeMinutes: upTo(z.number().int().nonnegative(), limits?.minutes),
    servings: upTo(z.number().int().positive(), limits?.servings),
    difficulty: RecipeDifficultySchema,
    tags,
    caloriesPerServing: upTo(z.number().int().positive(), limits?.calories).optional(),
    ingredients: limits
      ? ingredients.max(limits.items, `${String(limits.items)} ingrédients au plus`)
      : ingredients,
    steps: limits ? steps.max(limits.items, `${String(limits.items)} étapes au plus`) : steps,
    createdAt: z.iso.datetime().or(z.string()),
  });

  return { ingredient, step, fields, content: fields.extend({ tags: tags.default([]) }) };
}

const stored = recipeSchemas();
const written = recipeSchemas(RECIPE_LIMITS);

export const RecipeIngredientSchema = stored.ingredient;
export const RecipeStepSchema = stored.step;
export const RecipeContentSchema = stored.content;

/** Vue servie par l'API : le contenu, ce que le lecteur a le droit d'en faire, son masquage et son audience. */
export const RecipeSchema = RecipeContentSchema.extend({
  canEdit: z.boolean(),
  canCopy: z.boolean(),
  hiddenAt: z.iso.datetime().nullable(),
  visibility: RecipeVisibilitySchema,
  rating: RecipeRatingSchema,
});

/** Ici plutôt qu'à côté des schémas de visibilité : `recipe-visibility.model` ne peut importer `RecipeSchema` sans cycle. */
export const GroupRecipePageSchema = z
  .object({ items: z.array(RecipeSchema).readonly(), nextCursor: z.string().nullable() })
  .readonly();

export const CreateRecipeSchema = RecipeContentSchema.omit({
  id: true,
  createdAt: true,
});

/** Recette lue sur un site : ce qu'il ne fournit pas reste vide, à compléter avant de publier. */
export const ImportedRecipeSchema = CreateRecipeSchema.extend({
  ingredients: z.array(RecipeIngredientSchema),
  steps: z.array(RecipeStepSchema),
});

/** Corps de création, borné : sans cible, la recette est publique. */
export const NewRecipeRequestSchema = written.content.omit({ id: true, createdAt: true }).extend({
  visibleTo: VisibleToSchema.default({ kind: 'public' }),
});

/** Mise à jour partielle : l'identité (`id`, `createdAt`) n'est jamais modifiable par le client. */
export const UpdateRecipeSchema = written.fields.omit({ id: true, createdAt: true }).partial();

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
