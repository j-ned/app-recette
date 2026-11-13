import * as z from 'zod';

export const FavoriteIdListSchema = z.array(z.string().min(1).max(128));

export const MergeFavoritesSchema = z.object({ recipeIds: FavoriteIdListSchema.max(500) });

export const FavoriteIdsResponseSchema = z.object({ recipeIds: FavoriteIdListSchema });
