import { z } from 'zod';
import { UserNameSchema } from './user-name.model.js';
import { RecipeSchema } from './recipe.model.js';

/** Strict : Better Auth accepterait aussi une `image` arbitraire, affichée plus tard. */
export const UpdateUserSchema = z.strictObject({ name: UserNameSchema });

/** Une seule règle pour Better Auth (inscription, changement) et la définition du mot de passe. */
export const PASSWORD_LENGTH = { min: 12, max: 128 } as const;

export const SetPasswordSchema = z.strictObject({
  newPassword: z
    .string()
    .min(
      PASSWORD_LENGTH.min,
      `Le mot de passe doit contenir au moins ${String(PASSWORD_LENGTH.min)} caractères.`,
    )
    .max(
      PASSWORD_LENGTH.max,
      `Le mot de passe ne doit pas dépasser ${String(PASSWORD_LENGTH.max)} caractères.`,
    ),
});

export const MyRecipesResponseSchema = z.object({
  recipes: z.array(RecipeSchema),
  hasMore: z.boolean(),
});

export type MyRecipes = z.infer<typeof MyRecipesResponseSchema>;

export const LinkedAccountSchema = z.object({ id: z.string(), providerId: z.string() });

export const LinkedAccountsSchema = z.array(LinkedAccountSchema);

export type LinkedAccount = z.infer<typeof LinkedAccountSchema>;
