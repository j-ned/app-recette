import { manualKeyOf, qrModules } from './totp-uri';

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXPJBSW';
const TOTP_URI = `otpauth://totp/RecetteFlix:ana%40example.com?secret=${SECRET}&issuer=RecetteFlix&digits=6&period=30`;

describe('manualKeyOf', () => {
  it('extrait la clé secrète de l’URI, groupée par quatre caractères', () => {
    expect(manualKeyOf(TOTP_URI)).toBe(
      'JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP JBSW',
    );
  });

  it('laisse un dernier groupe plus court quand la clé ne tombe pas juste', () => {
    expect(manualKeyOf('otpauth://totp/RecetteFlix:ana?issuer=RecetteFlix&secret=ABCDEFGHIJ')).toBe(
      'ABCD EFGH IJ',
    );
  });

  it.each([
    ['sans paramètre secret', 'otpauth://totp/RecetteFlix:ana?issuer=RecetteFlix'],
    ['avec un secret vide', 'otpauth://totp/RecetteFlix:ana?secret='],
    ['qui n’est pas une URI', 'pas une uri'],
  ])('ne renvoie aucune clé pour une URI %s', (_cas, uri) => {
    expect(manualKeyOf(uri)).toBeNull();
  });
});

describe('qrModules', () => {
  it('renvoie une matrice carrée d’au moins 21 modules pour une URI réelle', () => {
    const modules = qrModules(TOTP_URI);

    expect(modules.length).toBeGreaterThanOrEqual(21);
    expect(modules.map((row: readonly boolean[]) => row.length)).toEqual(
      modules.map(() => modules.length),
    );
  });

  it('mêle modules sombres et clairs', () => {
    const cells = qrModules(TOTP_URI).flat();

    expect(new Set(cells)).toEqual(new Set([true, false]));
  });

  it('rend la même matrice pour la même URI et une autre pour une autre clé', () => {
    const other = TOTP_URI.replace(SECRET, SECRET.split('').reverse().join(''));

    expect(qrModules(TOTP_URI)).toEqual(qrModules(TOTP_URI));
    expect(qrModules(other)).not.toEqual(qrModules(TOTP_URI));
  });
});
