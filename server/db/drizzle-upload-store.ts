import { and, asc, eq, gt, inArray, lte } from 'drizzle-orm';
import type { UserId } from '../auth/auth-service.js';
import { StoredUploadSchema, type StoredUpload, type UploadStore } from '../images/upload-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { uploads } from './schema.js';

const toStoredUpload = (row: typeof uploads.$inferSelect): StoredUpload =>
  StoredUploadSchema.parse(row);

export function createDrizzleUploadStore(db: AppDatabase): UploadStore {
  const pendingOf = (ownerId: UserId) =>
    and(eq(uploads.ownerId, ownerId), eq(uploads.status, 'pending'));

  return {
    async create(upload) {
      const [row] = await db.insert(uploads).values(upload).returning();
      if (!row) throw new Error('Insertion d’envoi sans ligne retournée');
      return toStoredUpload(row);
    },

    // Mise à jour conditionnelle : la base arbitre deux réclamations concurrentes.
    async claim({ id, ownerId, purpose, now }) {
      const [row] = await db
        .update(uploads)
        .set({ status: 'attached', attachedAt: now })
        .where(
          and(
            eq(uploads.id, id),
            pendingOf(ownerId),
            eq(uploads.purpose, purpose),
            gt(uploads.expiresAt, now),
          ),
        )
        .returning();
      return row ? toStoredUpload(row) : null;
    },

    async countPending(ownerId, now) {
      return db.$count(uploads, and(pendingOf(ownerId), gt(uploads.expiresAt, now)));
    },

    async purgeExpiredPending(now, limit) {
      const expired = db
        .select({ id: uploads.id })
        .from(uploads)
        .where(and(eq(uploads.status, 'pending'), lte(uploads.expiresAt, now)))
        .orderBy(asc(uploads.expiresAt))
        .limit(limit);
      const purged = await db
        .delete(uploads)
        .where(inArray(uploads.id, expired))
        .returning({ id: uploads.id });
      return purged.length;
    },

    async findOwned(ownerId, id) {
      const [row] = await db
        .select()
        .from(uploads)
        .where(and(eq(uploads.id, id), eq(uploads.ownerId, ownerId)))
        .limit(1);
      return row ? toStoredUpload(row) : null;
    },

    async listOwnedBy(ownerId) {
      const rows = await db.select().from(uploads).where(eq(uploads.ownerId, ownerId));
      return rows.map(toStoredUpload);
    },

    async remove(id) {
      await db.delete(uploads).where(eq(uploads.id, id));
    },
  };
}
