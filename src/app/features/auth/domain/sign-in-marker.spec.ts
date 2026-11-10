import { safeReturnUrl } from './return-url';
import { withSignInMarker, withoutSignInMarker } from './sign-in-marker';

const marked = (raw: string): string => withSignInMarker(safeReturnUrl(raw));

describe('withSignInMarker', () => {
  it.each([
    ['la racine', '/', '/?connexion=reussie'],
    ['un chemin simple', '/recettes/nouvelle', '/recettes/nouvelle?connexion=reussie'],
    [
      'un chemin avec sa query',
      '/recettes/nouvelle?import=1',
      '/recettes/nouvelle?import=1&connexion=reussie',
    ],
    [
      'un chemin avec son fragment',
      '/recettes/nouvelle#etape-2',
      '/recettes/nouvelle?connexion=reussie#etape-2',
    ],
    [
      'un chemin avec sa query et son fragment',
      '/recettes/nouvelle?import=1#etape-2',
      '/recettes/nouvelle?import=1&connexion=reussie#etape-2',
    ],
    ['une URL déjà marquée', '/?connexion=reussie', '/?connexion=reussie'],
  ])('marque %s', (_case: string, raw: string, expected: string) => {
    expect(marked(raw)).toBe(expected);
  });

  it('conserve la valeur décodée d’un paramètre encodé', () => {
    const url = new URL(marked('/?q=tarte%20aux%20pommes%26poires'), 'http://app.test');

    expect(url.pathname).toBe('/');
    expect([...url.searchParams]).toEqual([
      ['q', 'tarte aux pommes&poires'],
      ['connexion', 'reussie'],
    ]);
  });

  it('ne double pas la marque d’une URL déjà marquée parmi d’autres paramètres', () => {
    const url = new URL(marked('/compte/favoris?connexion=reussie&tri=recent'), 'http://app.test');

    expect(url.pathname).toBe('/compte/favoris');
    expect(url.searchParams.getAll('connexion')).toEqual(['reussie']);
    expect(url.searchParams.getAll('tri')).toEqual(['recent']);
  });
});

describe('withoutSignInMarker', () => {
  it.each([
    ['la seule marque', '/?connexion=reussie', '/'],
    ['la marque d’un chemin', '/compte/favoris?connexion=reussie', '/compte/favoris'],
    [
      'la marque en gardant le fragment',
      '/recettes/nouvelle?connexion=reussie#etape-2',
      '/recettes/nouvelle#etape-2',
    ],
    [
      'la marque au milieu des autres paramètres',
      '/compte/favoris?tri=recent&connexion=reussie&vue=grille',
      '/compte/favoris?tri=recent&vue=grille',
    ],
    [
      'la marque en gardant l’encodage reçu des autres paramètres',
      '/?q=tarte%20aux%20pommes&connexion=reussie#liste',
      '/?q=tarte%20aux%20pommes#liste',
    ],
  ])('retire %s', (_case: string, raw: string, expected: string) => {
    expect(withoutSignInMarker(safeReturnUrl(raw))).toBe(expected);
  });

  it.each([
    ['une adresse sans marque', '/recettes/nouvelle?import=1#etape-2'],
    ['un autre paramètre « connexion »', '/compte/favoris?connexion=en-cours'],
    ['un fragment qui ressemble à la marque', '/recettes/nouvelle#connexion=reussie'],
  ])('laisse intacte %s', (_case: string, raw: string) => {
    expect(withoutSignInMarker(safeReturnUrl(raw))).toBe(raw);
  });

  it('défait exactement la marque posée', () => {
    const original = safeReturnUrl('/recettes/nouvelle?import=1#etape-2');

    expect(withoutSignInMarker(safeReturnUrl(withSignInMarker(original)))).toBe(original);
  });
});
