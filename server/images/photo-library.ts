import type { CreateUploadInput, UploadTicket } from '../../src/app/core/models/upload.model.js';
import type { UserId } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import type { ImageStorage } from './image-storage.js';
import { finalKey, tmpKey } from './photo-keys.js';
import { UploadIdSchema, type UploadStore } from './upload-store.js';

/** Le temps de remplir la fiche après l'envoi. */
const TICKET_LIFETIME_MS = 3 * 3_600_000;
const PRESIGNED_URL_LIFETIME_MS = 300_000;
const MAX_PENDING_PER_OWNER = 10;

type IssueTicketResult =
  | { readonly kind: 'issued'; readonly ticket: UploadTicket }
  | { readonly kind: 'too-many-pending' };

interface PhotoLibraryDeps {
  readonly storage: ImageStorage;
  readonly uploads: UploadStore;
  readonly clock: Clock;
  readonly publicBaseUrl: string;
}

export interface PhotoLibrary {
  issueTicket(ownerId: UserId, input: CreateUploadInput): Promise<IssueTicketResult>;
}

export function createPhotoLibrary({
  storage,
  uploads,
  clock,
  publicBaseUrl,
}: PhotoLibraryDeps): PhotoLibrary {
  return {
    async issueTicket(ownerId, { purpose, contentType, size }) {
      const now = new Date(clock.now());
      if ((await uploads.countPending(ownerId, now)) >= MAX_PENDING_PER_OWNER) {
        return { kind: 'too-many-pending' };
      }
      const id = UploadIdSchema.parse(crypto.randomUUID());
      const { url } = await storage.presignPut({ key: tmpKey(id), contentType, byteSize: size });
      await uploads.create({
        id,
        ownerId,
        purpose,
        contentType,
        byteSize: size,
        createdAt: now,
        expiresAt: new Date(now.getTime() + TICKET_LIFETIME_MS),
      });
      return {
        kind: 'issued',
        ticket: {
          id,
          uploadUrl: url,
          headers: { 'content-type': contentType, 'if-none-match': '*' },
          publicUrl: `${publicBaseUrl}/${finalKey(purpose, id, contentType)}`,
          expiresAt: new Date(now.getTime() + PRESIGNED_URL_LIFETIME_MS).toISOString(),
        },
      };
    },
  };
}
