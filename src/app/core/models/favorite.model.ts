import { z } from 'zod';

const FavoriteIdsSchema = z.array(z.string().min(1).max(128)).max(500);

export const MergeFavoritesSchema = z.object({ recipeIds: FavoriteIdsSchema });
