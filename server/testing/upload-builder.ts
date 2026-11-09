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
