import type { Recipe } from '../../../core/models/recipe.model';

export type VisibilityAction = 'publish' | 'reserve' | 'copy';

// Une copie naît non masquée : copier une recette masquée effacerait la modération.
export function visibilityActions(
  recipe: Pick<Recipe, 'canEdit' | 'visibility' | 'hiddenAt'>,
): readonly VisibilityAction[] {
  if (!recipe.canEdit) return [];
  switch (recipe.visibility.kind) {
    case 'private':
      return ['publish', 'reserve'];
    case 'group':
      return ['publish'];
    case 'public':
      return recipe.hiddenAt === null ? ['copy'] : [];
  }
}
