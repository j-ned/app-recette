import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;

/** Seule l'empreinte atteint la base : un vol de la table ne donne aucun lien utilisable. */
export const invitationTokenHash = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('base64url');

export function newInvitationToken(): Readonly<{ token: string; hash: string }> {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  return { token, hash: invitationTokenHash(token) };
}
