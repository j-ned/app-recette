import type { CreateUploadInput } from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { type NewUpload, type UploadId, UploadIdSchema } from '../images/upload-store.js';

/** Identifiant d'envoi déterministe, distinct pour chaque `n`. */
export const anUploadId = (n: number): UploadId =>
  UploadIdSchema.parse(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`);

export const aNewUpload = (overrides: Partial<NewUpload> = {}): NewUpload => ({
  id: anUploadId(1),
  ownerId: UserIdSchema.parse('user-ana'),
  purpose: 'recipe',
  contentType: 'image/webp',
  byteSize: 245_760,
  createdAt: new Date(Date.UTC(2026, 10, 9, 12, 0, 0)),
  expiresAt: new Date(Date.UTC(2026, 10, 9, 15, 0, 0)),
  ...overrides,
});

export const aCreateUploadInput = (
  overrides: Partial<CreateUploadInput> = {},
): CreateUploadInput => ({
  purpose: 'recipe',
  contentType: 'image/webp',
  size: 245_760,
  ...overrides,
});

type PhotoFormat = 'webp' | 'jpeg' | 'png' | 'gif' | 'svg' | 'html';

const ascii = (text: string): number[] => [...new TextEncoder().encode(text)];

const littleEndian32 = (value: number): number[] => [
  value & 0xff,
  (value >>> 8) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 24) & 0xff,
];

const HEADER_OF: Record<PhotoFormat, (size: number) => number[]> = {
  webp: (size) => [...ascii('RIFF'), ...littleEndian32(size - 8), ...ascii('WEBPVP8 ')],
  jpeg: () => [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, ...ascii('JFIF'), 0x00],
  png: () => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d],
  gif: () => ascii('GIF89a'),
  svg: () => ascii('<svg xmlns="http://www.w3.org/2000/svg">'),
  html: () => ascii('<!doctype html><script>alert(1)</script>'),
};

/** Octets d'un fichier du format donné : en-tête réel puis remplissage jusqu'à `size`. */
export function photoBytes(format: PhotoFormat, size = 245_760): Uint8Array {
  const header = HEADER_OF[format](size);
  if (size < header.length) throw new RangeError(`${format} : au moins ${header.length} octets`);
  const bytes = new Uint8Array(size).fill(0x2a);
  bytes.set(header);
  return bytes;
}
