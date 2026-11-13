import type { RecipeComment } from '../../../core/models/recipe-comment.model';

export type CommentChange =
  | { readonly kind: 'replaced'; readonly comment: RecipeComment }
  | { readonly kind: 'removed'; readonly id: string };
