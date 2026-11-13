import { commentDeletionRequest } from './comment-deletion';
import { toCommentRow } from './comment-row';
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

  it('se construit depuis une ligne affichée, pour la modération d’un commentaire', () => {
    const row = toCommentRow(
      aComment({ authorName: 'Cléo', canEdit: false, canDelete: false }),
      Date.UTC(2026, 10, 11, 12, 0, 0),
    );

    expect(commentDeletionRequest(row)).toEqual({
      title: 'Supprimer le commentaire de Cléo ?',
      message: 'Cette action est définitive.',
      confirmLabel: 'Supprimer',
    });
  });
});
