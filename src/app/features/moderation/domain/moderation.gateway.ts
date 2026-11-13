import type { Observable } from 'rxjs';
import type { HiddenContentPage } from '../../../core/models/moderation.model';
import type { Recipe } from '../../../core/models/recipe.model';
import type { RecipeComment } from '../../../core/models/recipe-comment.model';

export abstract class ModerationGateway {
  abstract hideRecipe(recipeId: string): Observable<Recipe>;
  abstract restoreRecipe(recipeId: string): Observable<Recipe>;
  abstract deleteRecipe(recipeId: string): Observable<void>;
  abstract hideComment(commentId: string): Observable<RecipeComment>;
  abstract restoreComment(commentId: string): Observable<RecipeComment>;
  abstract deleteComment(commentId: string): Observable<void>;
  abstract hiddenPage(page: number): Observable<HiddenContentPage>;
}
