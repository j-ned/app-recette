import * as z from 'zod';

export const RATING_MIN_VOTES = 5;

export const RecipeRatingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new') }).readonly(),
  z
    .object({
      kind: z.literal('rated'),
      percent: z.number().int().min(0).max(100),
      votes: z.number().int().min(RATING_MIN_VOTES),
    })
    .readonly(),
]);

export type RecipeRating = z.infer<typeof RecipeRatingSchema>;
