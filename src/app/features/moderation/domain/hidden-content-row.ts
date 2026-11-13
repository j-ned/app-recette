import type { HiddenContent } from '../../../core/models/moderation.model';
import { formatLongDate } from '../../account/domain/format-date';

export type HiddenContentRow = Readonly<{
  id: string;
  kind: HiddenContent['kind'];
  kindLabel: 'Recette' | 'Commentaire';
  label: string;
  authorLabel: string;
  hiddenOn: string;
  recipeId: string;
}>;

const authorLabelOf = (authorName: string | null): string => {
  if (authorName === null) return 'Recette de démonstration';
  return authorName === '' ? '—' : authorName;
};

export function toHiddenContentRow(item: HiddenContent): HiddenContentRow {
  const hiddenOn = formatLongDate(item.hiddenAt);
  return item.kind === 'recipe'
    ? {
        id: item.id,
        kind: 'recipe',
        kindLabel: 'Recette',
        label: item.title,
        authorLabel: authorLabelOf(item.authorName),
        hiddenOn,
        recipeId: item.id,
      }
    : {
        id: item.id,
        kind: 'comment',
        kindLabel: 'Commentaire',
        label: item.excerpt,
        authorLabel: authorLabelOf(item.authorName),
        hiddenOn,
        recipeId: item.recipeId,
      };
}
