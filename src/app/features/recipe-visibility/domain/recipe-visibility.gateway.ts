import type { Observable } from 'rxjs';
import type { Recipe } from '../../../core/models/recipe.model';
import type { VisibleTo } from '../../../core/models/recipe-visibility.model';

export abstract class RecipeVisibilityGateway {
  abstract change(recipeId: string, target: VisibleTo): Observable<Recipe>;
  abstract copyToGroup(recipeId: string, groupId: string): Observable<Recipe>;
}
