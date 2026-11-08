import { createHmac } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Decode(encoded: string): Buffer {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of encoded.replace(/=+$/, '').toUpperCase()) {
    const value = BASE32_ALPHABET.indexOf(char);
    if (value < 0) throw new Error(`caractère base32 invalide : ${char}`);
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

interface TotpOptions {
  readonly at?: number;
  readonly digits?: number;
  readonly periodSeconds?: number;
}

/** RFC 6238 (HMAC-SHA1) : oracle indépendant du code d'authentification testé. */
export function totp(
  key: Uint8Array,
  { at = Date.now(), digits = 6, periodSeconds = 30 }: TotpOptions = {},
): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / periodSeconds)));
  const mac = createHmac('sha1', key).update(counter).digest();
  const offset = (mac.at(-1) ?? 0) & 0x0f;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, '0');
}

export function secretOfTotpUri(totpURI: string): Buffer {
  const secret = new URL(totpURI).searchParams.get('secret');
  if (secret === null) throw new Error('aucun secret dans l’URI TOTP');
  return base32Decode(secret);
}

export const totpCodeFor = (totpURI: string, at: number = Date.now()): string =>
  totp(secretOfTotpUri(totpURI), { at });
