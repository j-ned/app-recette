import type { Recipe } from '../../../core/models/recipe.model';
import type { NoticeMessage } from '../../../core/notifications/notice';
import type { ShareOutcome } from '../../../core/browser/share-link';

/** Une recette privée n'est lisible que par son auteur : son lien n'ouvrirait rien chez un proche. */
export const isShareable = ({ visibility }: Recipe): boolean => visibility.kind !== 'private';

export function shareNotice(
  outcome: ShareOutcome,
  { visibility }: Recipe,
  url: string,
): NoticeMessage | null {
  switch (outcome) {
    case 'shared':
    case 'cancelled':
      return null;
    case 'copied':
      return {
        kind: 'success',
        text:
          visibility.kind === 'group'
            ? `Lien copié : seuls les membres de « ${visibility.groupName} » pourront l’ouvrir.`
            : 'Lien de la recette copié.',
      };
    case 'failed':
      return { kind: 'warning', text: `Copie impossible. Lien de la recette : ${url}` };
  }
}
