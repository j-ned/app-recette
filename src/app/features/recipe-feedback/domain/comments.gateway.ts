import type { Observable } from 'rxjs';
import type { CommentPage } from '../../../core/models/recipe-comment.model';

export abstract class CommentsGateway {
  /** `cursor` : jeton opaque reçu avec la page précédente, `null` pour la première. */
  abstract page(recipeId: string, cursor: string | null): Observable<CommentPage>;
}
