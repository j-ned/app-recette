import type { Recipe } from '../../core/models/recipe.model';
import type { IconName } from './icon/icon-sprite.generated';

export type VisibilityLabel = Readonly<{ text: string; icon?: IconName }>;

export const visibilityLabel = (
  visibility: Recipe['visibility'],
  { showPublic }: Readonly<{ showPublic: boolean }>,
): VisibilityLabel | null => {
  switch (visibility.kind) {
    case 'public':
      return showPublic ? { text: 'Publique' } : null;
    case 'group':
      return { icon: 'users-three', text: `Groupe ${visibility.groupName}` };
    case 'private':
      return { icon: 'lock', text: 'Privée' };
  }
};
