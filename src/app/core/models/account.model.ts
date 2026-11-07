import { z } from 'zod';
import { UserNameSchema } from './user-name.model.js';
import { RecipeSchema } from './recipe.model.js';

/** Strict : Better Auth accepterait aussi une `image` arbitraire, affichée plus tard. */
export const UpdateUserSchema = z.strictObject({ name: UserNameSchema });

export const MyRecipesResponseSchema = z.object({
  recipes: z.array(RecipeSchema),
  hasMore: z.boolean(),
});

export type MyRecipes = z.infer<typeof MyRecipesResponseSchema>;
