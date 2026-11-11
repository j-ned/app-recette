import type { Observable } from 'rxjs';
import type {
  CommentPage,
  CreateCommentInput,
  RecipeComment,
  UpdateCommentInput,
} from '../../../core/models/recipe-comment.model';

export abstract class CommentsGateway {
  /** `cursor` : jeton opaque reçu avec la page précédente, `null` pour la première. */
  abstract page(recipeId: string, cursor: string | null): Observable<CommentPage>;
  abstract create(recipeId: string, input: CreateCommentInput): Observable<RecipeComment>;
  abstract update(commentId: string, input: UpdateCommentInput): Observable<RecipeComment>;
  abstract remove(commentId: string): Observable<void>;
}
