import type { CommentKind, RecipeComment } from '../../../core/models/recipe-comment.model';
import { exactDateTime, relativeTime } from '../../../core/time/relative-time';

export type CommentRow = Readonly<{
  id: string;
  authorName: string;
  kind: CommentKind;
  kindLabel: string;
  body: string;
  createdAt: string;
  publishedAgo: string;
  publishedAt: string;
  edited: boolean;
  canEdit: boolean;
  canDelete: boolean;
  hidden: boolean;
}>;

const KIND_LABELS: Readonly<Record<CommentKind, string>> = {
  avis: 'Avis',
  suggestion: 'Suggestion de modification',
};

export function toCommentRow(comment: RecipeComment, nowMs: number): CommentRow {
  return {
    id: comment.id,
    authorName: comment.authorName,
    kind: comment.kind,
    kindLabel: KIND_LABELS[comment.kind],
    body: comment.body,
    createdAt: comment.createdAt,
    publishedAgo: relativeTime(comment.createdAt, nowMs),
    publishedAt: exactDateTime(comment.createdAt),
    edited: comment.editedAt !== null,
    canEdit: comment.canEdit,
    canDelete: comment.canDelete,
    hidden: comment.hiddenAt !== null,
  };
}
