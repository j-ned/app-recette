type SniffedImageType = 'image/webp' | 'image/jpeg' | 'image/png';

/** En deçà, aucun des formats reconnus n'a d'en-tête complet. */
const MIN_HEADER_BYTES = 12;

const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];
const JPEG_SOI = [0xff, 0xd8, 0xff];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const startsAt = (bytes: Uint8Array, offset: number, expected: readonly number[]): boolean =>
  expected.every((byte, index) => bytes[offset + index] === byte);

/** Type d'image d'après les octets magiques ; `null` pour tout autre contenu. */
export function sniffImageType(bytes: Uint8Array): SniffedImageType | null {
  if (bytes.byteLength < MIN_HEADER_BYTES) return null;
  if (startsAt(bytes, 0, RIFF) && startsAt(bytes, 8, WEBP)) return 'image/webp';
  if (startsAt(bytes, 0, JPEG_SOI)) return 'image/jpeg';
  if (startsAt(bytes, 0, PNG_SIGNATURE)) return 'image/png';
  return null;
}
