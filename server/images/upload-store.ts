import { z } from 'zod';
import {
  UploadContentTypeSchema,
  type UploadPurpose,
  UploadPurposeSchema,
} from '../../src/app/core/models/upload.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';

export const UploadIdSchema = z.uuid().brand<'UploadId'>();

export type UploadId = z.infer<typeof UploadIdSchema>;

const NewUploadSchema = z.object({
  id: UploadIdSchema,
  ownerId: UserIdSchema,
  purpose: UploadPurposeSchema,
  contentType: UploadContentTypeSchema,
  byteSize: z.number().int().positive(),
  createdAt: z.date(),
  expiresAt: z.date(),
});

/** Inventaire d'un envoi : la base est une frontière, chaque ligne lue est revalidée. */
export const StoredUploadSchema = NewUploadSchema.extend({
  status: z.enum(['pending', 'attached']),
  attachedAt: z.date().nullable(),
});

export type NewUpload = z.infer<typeof NewUploadSchema>;
export type StoredUpload = z.infer<typeof StoredUploadSchema>;

interface UploadClaim {
  readonly id: UploadId;
  readonly ownerId: UserId;
  readonly purpose: UploadPurpose;
  readonly now: Date;
}

export interface UploadStore {
  create(upload: NewUpload): Promise<StoredUpload>;
  /** Passe l'envoi en `attached` une seule fois ; `null` s'il n'est pas réclamable. */
  claim(claim: UploadClaim): Promise<StoredUpload | null>;
  /** Envois en attente du membre dont l'expiration est strictement postérieure à `now`. */
  countPending(ownerId: UserId, now: Date): Promise<number>;
  /** Supprime au plus `limit` envois en attente expirés ; rend le nombre supprimé. */
  purgeExpiredPending(now: Date, limit: number): Promise<number>;
  /** L'envoi de ce membre, quel que soit son état ; `null` s'il n'en possède pas de tel. */
  findOwned(ownerId: UserId, id: UploadId): Promise<StoredUpload | null>;
  /** Tout l'inventaire du membre : réservé à l'effacement de compte. */
  listOwnedBy(ownerId: UserId): Promise<readonly StoredUpload[]>;
  remove(id: UploadId): Promise<void>;
}

const isLivePending = (upload: StoredUpload, now: Date) =>
  upload.status === 'pending' && upload.expiresAt.getTime() > now.getTime();

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryUploadStore(): UploadStore {
  let byId: ReadonlyMap<UploadId, StoredUpload> = new Map();

  const all = () => [...byId.values()];
  const save = (upload: StoredUpload) => {
    byId = new Map(byId).set(upload.id, upload);
    return { ...upload };
  };
  const without = (ids: ReadonlySet<UploadId>) => {
    byId = new Map([...byId].filter(([id]) => !ids.has(id)));
  };

  return {
    create(upload) {
      return Promise.resolve(save({ ...upload, status: 'pending', attachedAt: null }));
    },

    claim({ id, ownerId, purpose, now }) {
      const upload = byId.get(id);
      if (
        upload?.ownerId !== ownerId ||
        upload.purpose !== purpose ||
        !isLivePending(upload, now)
      ) {
        return Promise.resolve(null);
      }
      return Promise.resolve(save({ ...upload, status: 'attached', attachedAt: now }));
    },

    countPending(ownerId, now) {
      return Promise.resolve(
        all().filter((upload) => upload.ownerId === ownerId && isLivePending(upload, now)).length,
      );
    },

    purgeExpiredPending(now, limit) {
      const expired = all()
        .filter((upload) => upload.status === 'pending' && !isLivePending(upload, now))
        .slice(0, limit)
        .map((upload) => upload.id);
      without(new Set(expired));
      return Promise.resolve(expired.length);
    },

    findOwned(ownerId, id) {
      const upload = byId.get(id);
      return Promise.resolve(upload?.ownerId === ownerId ? { ...upload } : null);
    },

    listOwnedBy(ownerId) {
      return Promise.resolve(
        all()
          .filter((upload) => upload.ownerId === ownerId)
          .map((upload) => ({ ...upload })),
      );
    },

    remove(id) {
      without(new Set([id]));
      return Promise.resolve();
    },
  };
}
