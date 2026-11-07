import { safeReturnUrl } from './return-url';

describe('safeReturnUrl', () => {
  it.each([
    ['la racine', '/'],
    ['un chemin interne', '/recettes/nouvelle'],
    ['un chemin interne avec sa query', '/recettes/nouvelle?source=navbar'],
    ['un chemin interne avec son fragment', '/recettes/nouvelle#etape-2'],
  ])('garde %s', (_case: string, raw: string) => {
    expect(safeReturnUrl(raw)).toBe(raw);
  });

  it.each([
    ['une URL protocol-relative', '//evil.example'],
    ['une URL protocol-relative avec chemin', '//evil.example/recettes'],
    ['un antislash après la barre', '/\\evil.example'],
    ['deux antislashs', '\\\\evil.example'],
    ['une URL absolue https', 'https://evil.example'],
    ['une URL absolue sans barre de chemin', 'https:evil.example'],
    ['un schéma javascript', 'javascript:alert(1)'],
    ['un schéma javascript précédé d’une barre encodée', '%2Fjavascript:alert(1)'],
    ['des barres encodées', '%2F%2Fevil.example'],
    ['des antislashs encodés', '%5C%5Cevil.example'],
    ['une tabulation que le navigateur retire entre deux barres', '/\t/evil.example'],
    ['un retour à la ligne que le navigateur retire entre deux barres', '/\r\n/evil.example'],
    ['un espace avant une URL protocol-relative', ' //evil.example'],
    ['un chemin relatif', 'recettes/nouvelle'],
    ['une chaîne vide', ''],
  ])('ramène à / pour %s', (_case: string, raw: string) => {
    expect(safeReturnUrl(raw)).toBe('/');
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['un nombre', 42],
    ['un tableau de chemins', ['/recettes/nouvelle']],
    ['un objet', { path: '/recettes/nouvelle' }],
  ])('ramène à / pour une valeur non textuelle : %s', (_case: string, raw: unknown) => {
    expect(safeReturnUrl(raw)).toBe('/');
  });
});
