import { commentDeletionRequest } from './comment-deletion';
import { aComment } from '../testing/feedback-http';

describe('commentDeletionRequest', () => {
  it('demande à l’auteur de confirmer la suppression de son commentaire', () => {
    expect(
      commentDeletionRequest(aComment({ authorName: 'Ana', canEdit: true, canDelete: true })),
    ).toEqual({
      title: 'Supprimer votre commentaire ?',
      message: 'Cette action est définitive.',
      confirmLabel: 'Supprimer',
    });
  });

  it.each(['Bob', 'Cléo'])(
    'nomme %s quand la personne propriétaire de la recette modère son commentaire',
    (authorName) => {
      expect(
        commentDeletionRequest(aComment({ authorName, canEdit: false, canDelete: true })),
      ).toEqual({
        title: `Supprimer le commentaire de ${authorName} ?`,
        message: 'Cette action est définitive.',
        confirmLabel: 'Supprimer',
      });
    },
  );
});
