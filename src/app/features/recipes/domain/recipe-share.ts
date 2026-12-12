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

export type ShareTargetId = 'whatsapp' | 'facebook' | 'pinterest' | 'email';

export interface ShareTarget {
  readonly id: ShareTargetId;
  readonly label: string;
  readonly href: string;
}

const enc = encodeURIComponent;

/**
 * Liens de partage simples, sans script tiers. Une recette de groupe ne s'ouvre que pour ses membres
 * et n'a pas d'aperçu : elle ne se publie pas sur Facebook ni Pinterest, elle s'envoie.
 */
export function shareTargets(
  { title, imageUrl, visibility }: Recipe,
  url: string,
): readonly ShareTarget[] {
  const message = `${title} ${url}`;
  const whatsapp: ShareTarget = {
    id: 'whatsapp',
    label: 'WhatsApp',
    href: `https://wa.me/?text=${enc(message)}`,
  };
  const email: ShareTarget = {
    id: 'email',
    label: 'E-mail',
    href: `mailto:?subject=${enc(title)}&body=${enc(message)}`,
  };
  if (visibility.kind !== 'public') return [whatsapp, email];
  return [
    whatsapp,
    {
      id: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    },
    {
      id: 'pinterest',
      label: 'Pinterest',
      href: `https://www.pinterest.com/pin/create/button/?url=${enc(url)}&media=${enc(imageUrl)}&description=${enc(title)}`,
    },
    email,
  ];
}
