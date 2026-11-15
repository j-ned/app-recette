import type { ConfirmationRequest } from '../../../core/dialogs/confirmation-request';
import type { Recipe } from '../../../core/models/recipe.model';

export const publicationRequest = ({ title }: Pick<Recipe, 'title'>): ConfirmationRequest => ({
  title: `Rendre «\u00a0${title}\u00a0» publique ?`,
  message:
    'Tout le monde pourra la voir, avec ses commentaires et ses votes. Cette action est définitive.',
  confirmLabel: 'Rendre publique',
});
