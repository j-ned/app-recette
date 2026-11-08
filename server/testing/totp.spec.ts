import { describe, expect, it } from 'vitest';
import { base32Decode, secretOfTotpUri, totp, totpCodeFor } from './totp.js';

const RFC_6238_SHA1_KEY = Buffer.from('12345678901234567890', 'ascii');

describe('oracle TOTP des tests', () => {
  it.each([
    [59, '94287082'],
    [1_111_111_109, '07081804'],
    [1_111_111_111, '14050471'],
    [1_234_567_890, '89005924'],
    [2_000_000_000, '69279037'],
    [20_000_000_000, '65353130'],
  ])('reproduit le vecteur SHA-1 de la RFC 6238 à T = %i s', (seconds, expected) => {
    expect(totp(RFC_6238_SHA1_KEY, { at: seconds * 1000, digits: 8 })).toBe(expected);
  });

  it('donne un code à 6 chiffres par défaut, constant dans une période de 30 s', () => {
    const start = 1_234_567_890_000 - (1_234_567_890_000 % 30_000);

    expect(totp(RFC_6238_SHA1_KEY, { at: start })).toBe(
      totp(RFC_6238_SHA1_KEY, { at: start + 29_999 }),
    );
    expect(totp(RFC_6238_SHA1_KEY, { at: start })).toMatch(/^\d{6}$/);
    expect(totp(RFC_6238_SHA1_KEY, { at: start })).not.toBe(
      totp(RFC_6238_SHA1_KEY, { at: start + 30_000 }),
    );
  });

  it.each([
    ['MZXW6YTBOI', 'foobar'],
    ['MZXW6YQ=', 'foob'],
    ['mzxw6', 'foo'],
  ])('décode la base32 de la RFC 4648 : %s', (encoded, expected) => {
    expect(base32Decode(encoded).toString('ascii')).toBe(expected);
  });

  it('lit le secret d’une URI otpauth et en calcule le code courant', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const uri = `otpauth://totp/RecetteFlix:ana%40famille.example?secret=${secret}&issuer=RecetteFlix&digits=6&period=30`;

    expect(secretOfTotpUri(uri)).toEqual(RFC_6238_SHA1_KEY);
    expect(totpCodeFor(uri, 59_000)).toBe('287082');
  });
});
