import { encode } from 'uqr';

const KEY_GROUP = /.{1,4}/g;

/** Clé à saisir à la main quand le QR code ne peut pas être scanné, groupée pour la recopier. */
export function manualKeyOf(totpURI: string): string | null {
  if (!URL.canParse(totpURI)) return null;
  const secret = new URL(totpURI).searchParams.get('secret');
  if (!secret) return null;
  return (secret.match(KEY_GROUP) ?? []).join(' ');
}

/** Matrice du QR code, `true` pour un module sombre ; la marge de silence est laissée au rendu. */
export function qrModules(totpURI: string): readonly (readonly boolean[])[] {
  return encode(totpURI, { ecc: 'M', border: 0 }).data;
}
