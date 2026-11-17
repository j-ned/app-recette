import { messageDeletionRequest } from './message-confirmations';

describe('messageDeletionRequest (supprimer un message)', () => {
  it('prévient que le message disparaîtra pour les deux participants et confirme par Supprimer', () => {
    expect(messageDeletionRequest()).toEqual({
      title: 'Supprimer ce message ?',
      message: 'Il disparaîtra pour vous deux. Cette action est définitive.',
      confirmLabel: 'Supprimer',
    });
  });
});
