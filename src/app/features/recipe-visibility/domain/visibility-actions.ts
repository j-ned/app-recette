import type { Recipe } from '../../../core/models/recipe.model';

export type VisibilityAction = 'publish' | 'reserve' | 'copy';

// Le droit de copier est décidé par le serveur (auteur ou démonstration, recette non masquée).
export function visibilityActions(
  recipe: Pick<Recipe, 'canEdit' | 'canCopy' | 'visibility'>,
): readonly VisibilityAction[] {
  switch (recipe.visibility.kind) {
    case 'private':
      return recipe.canEdit ? ['publish', 'reserve'] : [];
    case 'group':
      return recipe.canEdit ? ['publish'] : [];
    case 'public':
      return recipe.canCopy ? ['copy'] : [];
  }
}
