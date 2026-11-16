import { assert, beforeEach, describe, expect, it } from 'vitest';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import { InMemoryImageStorage } from '../testing/in-memory-image-storage.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import { aNewUpload, anUploadId, photoBytes } from '../testing/upload-builder.js';
import { type CopyOutcome, type ImageStorage, R2Failure } from './image-storage.js';
import { createInMemoryUploadStore, type UploadId, type UploadStore } from './upload-store.js';

const T0 = Date.UTC(2026, 10, 9, 12, 0, 0);
const clock: Clock = { now: () => T0 };
const ANA = UserIdSchema.parse('user-ana');
const BOB = UserIdSchema.parse('user-bob');
const SOURCE_ID = anUploadId(1);
const SOURCE_KEY = `recipes/${SOURCE_ID}.webp`;
const SOURCE_URL = `${TEST_PHOTOS_BASE_URL}/${SOURCE_KEY}`;
const UNSPLASH = 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

type CopyBehaviour = Exclude<CopyOutcome, 'copied'> | 'throws';

const COPY_FAILURE = new R2Failure('R2 copy : statut 503', { status: 503 });
const DELETE_FAILURE = new R2Failure('R2 delete : statut 503', { status: 503 });

/** Le stockage répond à la copie par l'issue imposée ; la suppression peut tomber en panne. */
class FailingCopyStorage extends InMemoryImageStorage {
  constructor(
    private readonly behaviour: CopyBehaviour,
    private readonly deleteFails = false,
  ) {
    super();
  }

  override copy(): Promise<CopyOutcome> {
    return this.behaviour === 'throws'
      ? Promise.reject(COPY_FAILURE)
      : Promise.resolve(this.behaviour);
  }

  override delete(key: string): Promise<void> {
    return this.deleteFails ? Promise.reject(DELETE_FAILURE) : super.delete(key);
  }
}

/** Relève l'inventaire d'Ana au moment où la copie est demandée au stockage. */
class InventoryWitnessStorage extends InMemoryImageStorage {
  rowsAtCopy: readonly (readonly [UploadId, string])[] | null = null;

  constructor(private readonly uploads: UploadStore) {
    super();
  }

  override async copy(request: Parameters<ImageStorage['copy']>[0]): Promise<CopyOutcome> {
    this.rowsAtCopy = (await this.uploads.listOwnedBy(ANA)).map(({ id, status }) => [id, status]);
    return super.copy(request);
  }
}

/** Inventaire en mémoire dont les réclamations sont refusées une fois `refuse()` appelé. */
const claimsRefusable = () => {
  const inner = createInMemoryUploadStore();
  let refusing = false;
  const store: UploadStore = {
    ...inner,
    claim: (claim) => (refusing ? Promise.resolve(null) : inner.claim(claim)),
  };
  return {
    store,
    refuse: () => {
      refusing = true;
    },
  };
};

describe('PhotoLibrary.duplicate', () => {
  let photos: ReturnType<typeof withPhotos>;
  const bytes = photoBytes('webp', 180_000);

  const build = (
    storage: InMemoryImageStorage = new InMemoryImageStorage(),
    uploads: UploadStore = createInMemoryUploadStore(),
  ) => {
    photos = withPhotos({ clock, storage, uploads });
  };

  /** Photo définitive associée à une recette du membre : ligne `attached` et objet présent. */
  const attachedPhoto = async (
    ownerId = ANA,
    id: UploadId = SOURCE_ID,
    { stored = true }: { readonly stored?: boolean } = {},
  ) => {
    await photos.uploads.create(aNewUpload({ id, ownerId, byteSize: bytes.byteLength }));
    await photos.uploads.claim({ id, ownerId, purpose: 'recipe', now: new Date(T0) });
    if (stored) photos.storage.put(`recipes/${id}.webp`, bytes, 'image/webp');
  };

  const rowsOf = async (ownerId = ANA) =>
    (await photos.uploads.listOwnedBy(ownerId)).map(({ id, status }) => [id, status]);

  beforeEach(() => {
    build();
  });

  describe('photo reprise telle quelle, sans solliciter le stockage', () => {
    it.each([
      ['une adresse externe', UNSPLASH],
      [
        'une adresse hébergée qui ne désigne aucune photo',
        `${TEST_PHOTOS_BASE_URL}/divers/menu.webp`,
      ],
    ])('kept pour %s', async (_case, url) => {
      const result = await photos.photos.duplicate(ANA, 'recipe', url);

      expect(result).toStrictEqual({ kind: 'kept' });
      expect(photos.storage.operations).toEqual([]);
      expect(photos.storage.keys).toEqual([]);
      expect(await rowsOf()).toEqual([]);
    });

    it('kept pour la photo inventoriée au nom d’un autre membre, qui la garde', async () => {
      await attachedPhoto(BOB);
      const before = photos.storage.operations.length;

      const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      expect(result).toStrictEqual({ kind: 'kept' });
      expect(photos.storage.operations.slice(before)).toEqual([]);
      expect(photos.storage.keys).toEqual([SOURCE_KEY]);
      expect(await rowsOf(BOB)).toEqual([[SOURCE_ID, 'attached']]);
      expect(await rowsOf()).toEqual([]);
    });

    it('kept pour une adresse définitive sans ligne d’inventaire', async () => {
      photos.storage.put(SOURCE_KEY, bytes, 'image/webp');

      const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      expect(result).toStrictEqual({ kind: 'kept' });
      expect(photos.storage.operations).toEqual([]);
      expect(photos.storage.keys).toEqual([SOURCE_KEY]);
    });

    it('kept pour la photo de profil du membre présentée comme photo de recette', async () => {
      const avatarId = anUploadId(7);
      await photos.uploads.create(
        aNewUpload({ id: avatarId, ownerId: ANA, purpose: 'avatar', byteSize: bytes.byteLength }),
      );
      await photos.uploads.claim({
        id: avatarId,
        ownerId: ANA,
        purpose: 'avatar',
        now: new Date(T0),
      });
      photos.storage.put(`avatars/${avatarId}.webp`, bytes, 'image/webp');

      const result = await photos.photos.duplicate(
        ANA,
        'recipe',
        `${TEST_PHOTOS_BASE_URL}/avatars/${avatarId}.webp`,
      );

      expect(result).toStrictEqual({ kind: 'kept' });
      expect(photos.storage.operations).toEqual([]);
      expect(await rowsOf()).toEqual([[avatarId, 'attached']]);
    });
  });

  describe('photo inventoriée du membre', () => {
    it('copie l’objet vers une nouvelle clé, inventoriée au nom du membre, la source intacte', async () => {
      await attachedPhoto();

      const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      assert(result.kind === 'attached', `copie attendue, reçu ${result.kind}`);
      expect(result.id).toMatch(UUID);
      expect(result.id).not.toBe(SOURCE_ID);
      expect(result.key).toBe(`recipes/${result.id}.webp`);
      expect(result.publicUrl).toBe(`${TEST_PHOTOS_BASE_URL}/recipes/${result.id}.webp`);
      expect(photos.storage.keys).toEqual([SOURCE_KEY, result.key].sort());
      expect(photos.storage.objectAt(result.key)).toEqual({ bytes, contentType: 'image/webp' });
      expect(photos.storage.objectAt(SOURCE_KEY)).toEqual({ bytes, contentType: 'image/webp' });
      expect(await photos.uploads.listOwnedBy(ANA)).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: SOURCE_ID, status: 'attached' }),
          expect.objectContaining({
            id: result.id,
            ownerId: ANA,
            purpose: 'recipe',
            contentType: 'image/webp',
            byteSize: bytes.byteLength,
            status: 'attached',
            attachedAt: new Date(T0),
          }),
        ]),
      );
      expect(await photos.uploads.listOwnedBy(ANA)).toHaveLength(2);
    });

    it('copie depuis l’objet examiné, sans rien supprimer', async () => {
      await attachedPhoto();
      const before = photos.storage.operations.length;

      await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      expect(photos.storage.operations.slice(before)).toEqual([
        { op: 'head', key: SOURCE_KEY },
        { op: 'copy', key: SOURCE_KEY },
      ]);
    });

    it('inventorie la copie, réclamée, avant d’écrire l’objet', async () => {
      const uploads = createInMemoryUploadStore();
      const storage = new InventoryWitnessStorage(uploads);
      build(storage, uploads);
      await attachedPhoto();

      const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      assert(result.kind === 'attached', `copie attendue, reçu ${result.kind}`);
      expect(storage.rowsAtCopy).toEqual([
        [SOURCE_ID, 'attached'],
        [result.id, 'attached'],
      ]);
    });

    it('tire une nouvelle clé à chaque copie', async () => {
      await attachedPhoto();

      const first = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);
      const second = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      const keyOf = (result: typeof first) => (result.kind === 'attached' ? result.key : null);
      expect([first.kind, second.kind]).toEqual(['attached', 'attached']);
      expect(keyOf(first)).not.toBe(keyOf(second));
      expect(photos.storage.keys).toEqual([SOURCE_KEY, keyOf(first), keyOf(second)].sort());
      expect(await photos.uploads.listOwnedBy(ANA)).toHaveLength(3);
    });

    it('unavailable quand l’objet inventorié est absent du stockage, sans rien écrire', async () => {
      await attachedPhoto(ANA, SOURCE_ID, { stored: false });

      const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      expect(result).toStrictEqual({ kind: 'unavailable' });
      expect(photos.storage.keys).toEqual([]);
      expect(await rowsOf()).toEqual([[SOURCE_ID, 'attached']]);
    });
  });

  describe('copie refusée ou en panne', () => {
    it.each(['source-missing', 'source-changed'] as const)(
      'unavailable quand le stockage répond %s, sans objet ni ligne laissés',
      async (outcome) => {
        build(new FailingCopyStorage(outcome));
        await attachedPhoto();

        const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

        expect(result).toStrictEqual({ kind: 'unavailable' });
        expect(photos.storage.keys).toEqual([SOURCE_KEY]);
        expect(await rowsOf()).toEqual([[SOURCE_ID, 'attached']]);
      },
    );

    it('unavailable sans rien copier quand la ligne de la copie ne peut être réclamée', async () => {
      const claims = claimsRefusable();
      build(new InMemoryImageStorage(), claims.store);
      await attachedPhoto();
      claims.refuse();

      const result = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL);

      expect(result).toStrictEqual({ kind: 'unavailable' });
      expect(photos.storage.operations.filter(({ op }) => op === 'copy')).toEqual([]);
      expect(photos.storage.keys).toEqual([SOURCE_KEY]);
      expect(await rowsOf()).toEqual([[SOURCE_ID, 'attached']]);
    });

    it('relance la panne du stockage après avoir retiré la ligne de la copie', async () => {
      build(new FailingCopyStorage('throws'));
      await attachedPhoto();

      await expect(photos.photos.duplicate(ANA, 'recipe', SOURCE_URL)).rejects.toBe(COPY_FAILURE);

      expect(photos.storage.keys).toEqual([SOURCE_KEY]);
      expect(await rowsOf()).toEqual([[SOURCE_ID, 'attached']]);
    });

    it('relance les deux pannes ensemble quand la libération échoue aussi', async () => {
      build(new FailingCopyStorage('throws', true));
      await attachedPhoto();

      const failure: unknown = await photos.photos.duplicate(ANA, 'recipe', SOURCE_URL).then(
        () => null,
        (error: unknown) => error,
      );

      expect(failure).toBeInstanceOf(AggregateError);
      expect(failure instanceof AggregateError ? failure.errors : []).toEqual([
        COPY_FAILURE,
        DELETE_FAILURE,
      ]);
    });
  });
});
