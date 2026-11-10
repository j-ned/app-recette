import { signedInNotice } from './signed-in-notice';

describe('signedInNotice', () => {
  it('souhaite la bienvenue par son nom à qui vient de se connecter', () => {
    expect(signedInNotice('Ana Lefèvre')).toEqual({
      kind: 'success',
      text: 'Connexion réussie. Bienvenue, Ana Lefèvre !',
    });
  });

  it('garde le nom tel quel, sans l’interpréter', () => {
    expect(signedInNotice('<b>Ana</b> & Léo')).toEqual({
      kind: 'success',
      text: 'Connexion réussie. Bienvenue, <b>Ana</b> & Léo !',
    });
  });

  it.each([
    ['sans nom', null],
    ['avec un nom vide', ''],
    ['avec un nom fait d’espaces', '   '],
    ['avec un nom fait de blancs mêlés', ' \t\n '],
  ])('souhaite la bienvenue sans nom %s', (_case: string, name: string | null) => {
    expect(signedInNotice(name)).toEqual({
      kind: 'success',
      text: 'Connexion réussie. Bienvenue !',
    });
  });
});
