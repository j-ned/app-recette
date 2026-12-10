import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UserIdSchema } from './auth/auth-service.js';
import { createDrizzleUploadStore } from './db/drizzle-upload-store.js';
import * as schema from './db/schema.js';
import { createInMemoryUploadStore, type UploadStore } from './images/upload-store.js';
import { aNewUpload, anUploadId } from './testing/upload-builder.js';
import { migratedPglite } from './testing/pglite.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');

const T0 = Date.UTC(2026, 10, 9, 12, 0, 0);
const at = (ms: number) => new Date(T0 + ms);
const HOUR_MS = 3_600_000;

const byId = <T extends { readonly id: string }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => a.id.localeCompare(b.id));

interface UploadHarness {
  readonly uploads: UploadStore;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<UploadHarness> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await db.insert(schema.users).values([
    { id: ana, name: 'Ana', email: 'ana@famille.example' },
    { id: bob, name: 'Bob', email: 'bob@famille.example' },
  ]);
  return { uploads: createDrizzleUploadStore(db), dispose: () => client.close() };
}

const harnesses: Record<string, () => Promise<UploadHarness>> = {
  mémoire: () =>
    Promise.resolve({ uploads: createInMemoryUploadStore(), dispose: () => Promise.resolve() }),
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('UploadStore — %s', (_name, makeHarness) => {
  let harness: UploadHarness;
  let uploads: UploadStore;

  beforeEach(async () => {
    harness = await makeHarness();
    uploads = harness.uploads;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('enregistre un envoi en attente, sans date d’association', async () => {
    const upload = aNewUpload({ ownerId: ana, createdAt: at(0), expiresAt: at(3 * HOUR_MS) });

    const stored = await uploads.create(upload);

    expect(stored).toEqual({ ...upload, status: 'pending', attachedAt: null });
    expect(await uploads.listOwnedBy(ana)).toEqual([stored]);
  });

  describe('réclamation', () => {
    const id = anUploadId(1);

    beforeEach(async () => {
      await uploads.create(
        aNewUpload({ id, ownerId: ana, purpose: 'recipe', expiresAt: at(3 * HOUR_MS) }),
      );
    });

    it('associe l’envoi en attente du membre, pour son usage, avant expiration', async () => {
      const claimed = await uploads.claim({ id, ownerId: ana, purpose: 'recipe', now: at(1) });

      expect(claimed).toMatchObject({ id, status: 'attached', attachedAt: at(1) });
      expect(await uploads.listOwnedBy(ana)).toEqual([claimed]);
    });

    it('n’associe qu’une fois sous deux réclamations concurrentes', async () => {
      const results = await Promise.all([
        uploads.claim({ id, ownerId: ana, purpose: 'recipe', now: at(1) }),
        uploads.claim({ id, ownerId: ana, purpose: 'recipe', now: at(1) }),
      ]);

      expect(results.filter((result) => result !== null)).toHaveLength(1);
    });

    it('refuse une seconde réclamation d’un envoi déjà associé', async () => {
      await uploads.claim({ id, ownerId: ana, purpose: 'recipe', now: at(1) });

      expect(await uploads.claim({ id, ownerId: ana, purpose: 'recipe', now: at(2) })).toBeNull();
    });

    it.each([
      ['d’un autre membre', { ownerId: bob, purpose: 'recipe', now: at(1) }],
      ['pour un autre usage', { ownerId: ana, purpose: 'avatar', now: at(1) }],
      ['à l’instant d’expiration', { ownerId: ana, purpose: 'recipe', now: at(3 * HOUR_MS) }],
      ['après expiration', { ownerId: ana, purpose: 'recipe', now: at(3 * HOUR_MS + 1) }],
    ] as const)('refuse la réclamation %s, envoi laissé en attente', async (_case, claim) => {
      const result = await uploads.claim({ id, ...claim });

      expect(result).toBeNull();
      expect((await uploads.listOwnedBy(ana)).map((upload) => upload.status)).toEqual(['pending']);
    });

    it('refuse un identifiant inconnu', async () => {
      expect(
        await uploads.claim({ id: anUploadId(2), ownerId: ana, purpose: 'recipe', now: at(1) }),
      ).toBeNull();
    });
  });

  describe('comptage des envois en attente', () => {
    beforeEach(async () => {
      await uploads.create(aNewUpload({ id: anUploadId(1), ownerId: ana, expiresAt: at(100) }));
      await uploads.create(aNewUpload({ id: anUploadId(2), ownerId: ana, expiresAt: at(200) }));
      await uploads.create(aNewUpload({ id: anUploadId(3), ownerId: ana, expiresAt: at(200) }));
      await uploads.create(aNewUpload({ id: anUploadId(4), ownerId: bob, expiresAt: at(200) }));
      await uploads.claim({ id: anUploadId(3), ownerId: ana, purpose: 'recipe', now: at(0) });
    });

    it.each([
      [0, 2],
      [99, 2],
      [100, 1],
      [199, 1],
      [200, 0],
    ])(
      'à t+%i ms, compte %i envois du membre en attente et non expirés',
      async (offset, expected) => {
        expect(await uploads.countPending(ana, at(offset))).toBe(expected);
      },
    );
  });

  describe('purge des envois en attente expirés', () => {
    beforeEach(async () => {
      for (const n of [1, 2, 3]) {
        await uploads.create(aNewUpload({ id: anUploadId(n), ownerId: ana, expiresAt: at(100) }));
      }
      await uploads.create(aNewUpload({ id: anUploadId(4), ownerId: ana, expiresAt: at(500) }));
      await uploads.create(aNewUpload({ id: anUploadId(5), ownerId: bob, expiresAt: at(100) }));
      await uploads.claim({ id: anUploadId(5), ownerId: bob, purpose: 'recipe', now: at(0) });
    });

    it('supprime au plus la borne demandée et dit combien', async () => {
      const purged = await uploads.purgeExpiredPending(at(100), 2);

      expect(purged).toBe(2);
      expect(await uploads.countPending(ana, at(0))).toBe(2);
    });

    it('épargne les envois associés et ceux encore valides', async () => {
      const purged = await uploads.purgeExpiredPending(at(100), 10);

      expect(purged).toBe(3);
      expect((await uploads.listOwnedBy(ana)).map((upload) => upload.id)).toEqual([anUploadId(4)]);
      expect((await uploads.listOwnedBy(bob)).map((upload) => upload.status)).toEqual(['attached']);
    });

    it('ne supprime rien avant l’expiration', async () => {
      expect(await uploads.purgeExpiredPending(at(99), 10)).toBe(0);
    });
  });

  it('liste tous les envois du membre, en attente comme associés, et seulement les siens', async () => {
    await uploads.create(aNewUpload({ id: anUploadId(1), ownerId: ana, purpose: 'recipe' }));
    await uploads.create(aNewUpload({ id: anUploadId(2), ownerId: ana, purpose: 'avatar' }));
    await uploads.create(aNewUpload({ id: anUploadId(3), ownerId: bob }));
    await uploads.claim({ id: anUploadId(2), ownerId: ana, purpose: 'avatar', now: at(0) });

    const owned = await uploads.listOwnedBy(ana);

    expect(byId(owned).map(({ id, purpose, status }) => ({ id, purpose, status }))).toEqual([
      { id: anUploadId(1), purpose: 'recipe', status: 'pending' },
      { id: anUploadId(2), purpose: 'avatar', status: 'attached' },
    ]);
  });

  describe('lecture d’un envoi du membre', () => {
    it('rend l’envoi du membre par son identifiant, tel qu’enregistré', async () => {
      const stored = await uploads.create(aNewUpload({ id: anUploadId(1), ownerId: ana }));
      await uploads.create(aNewUpload({ id: anUploadId(2), ownerId: ana }));

      expect(await uploads.findOwned(ana, anUploadId(1))).toEqual(stored);
    });

    it('ne rend pas l’envoi d’un autre membre', async () => {
      await uploads.create(aNewUpload({ id: anUploadId(1), ownerId: bob }));

      expect(await uploads.findOwned(ana, anUploadId(1))).toBeNull();
    });

    it('ne rend rien pour un identifiant inconnu', async () => {
      await uploads.create(aNewUpload({ id: anUploadId(1), ownerId: ana }));

      expect(await uploads.findOwned(ana, anUploadId(9))).toBeNull();
    });
  });

  it('supprime un envoi, sans erreur s’il n’existe plus', async () => {
    await uploads.create(aNewUpload({ id: anUploadId(1), ownerId: ana }));
    await uploads.create(aNewUpload({ id: anUploadId(2), ownerId: ana }));

    await uploads.remove(anUploadId(1));
    await uploads.remove(anUploadId(1));

    expect((await uploads.listOwnedBy(ana)).map((upload) => upload.id)).toEqual([anUploadId(2)]);
  });
});
