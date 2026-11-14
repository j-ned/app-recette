import { describe, expect, it } from 'vitest';
import { invitationTokenHash, newInvitationToken } from './invitation-token.js';

const BASE64URL_43 = /^[A-Za-z0-9_-]{43}$/;

describe('Jeton d’invitation', () => {
  it('tire un jeton de 32 octets encodé en 43 caractères base64url', () => {
    const { token } = newInvitationToken();

    expect(token).toMatch(BASE64URL_43);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
  });

  it('tire un jeton différent à chaque émission', () => {
    const tokens = Array.from({ length: 50 }, () => newInvitationToken().token);

    expect(new Set(tokens).size).toBe(50);
  });

  it('accompagne le jeton de son empreinte, distincte du jeton', () => {
    const { token, hash } = newInvitationToken();

    expect(hash).toMatch(BASE64URL_43);
    expect(hash).not.toBe(token);
    expect(invitationTokenHash(token)).toBe(hash);
  });

  it('calcule l’empreinte SHA-256 du jeton, en base64url', () => {
    expect(invitationTokenHash('a'.repeat(43))).toBe('ZtNPunH49FD35FWYhT5Tv8I7vRKQJ8uxMaL0_9eHjNA');
  });

  it('donne une empreinte stable pour un jeton et différente pour deux jetons', () => {
    const token = 'Q'.repeat(43);

    expect(invitationTokenHash(token)).toBe(invitationTokenHash(token));
    expect(invitationTokenHash(token)).not.toBe(invitationTokenHash('R'.repeat(43)));
  });
});
