import type { Recipe } from '../../../core/models/recipe.model';
import { totalMinutes } from '../../recipes/domain/catalog-filter';

export type GroupRecipeCard = Readonly<{
  id: string;
  title: string;
  imageUrl: string;
  category: Recipe['category'];
  minutesLabel: string;
  hidden: boolean;
}>;

export const toGroupRecipeCard = (recipe: Recipe): GroupRecipeCard => ({
  id: recipe.id,
  title: recipe.title,
  imageUrl: recipe.imageUrl,
  category: recipe.category,
  minutesLabel: `${String(totalMinutes(recipe))} min`,
  hidden: recipe.hiddenAt !== null,
});
