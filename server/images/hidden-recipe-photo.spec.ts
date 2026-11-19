import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import { createGroup, groupRecipesScene, type GroupRecipesScene } from '../testing/groups.js';
import { hideRecipe, recipeHiddenPath } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput, anUploadId, photoBytes } from '../testing/upload-builder.js';

const NOW = Date.UTC(2026, 10, 19, 10, 0, 0);
const UNKNOWN_PHOTO = `/photos/recipes/${anUploadId(99)}.webp`;
const PRIVATE = 'private, no-store';

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const CreatedSchema = z.looseObject({ id: z.string().min(1), imageUrl: z.string() });

const pathOf = (url: string) => new URL(url).pathname;

const recipePhotoIdOf = (url: string) =>
  url.slice(`${TEST_PHOTOS_BASE_URL}/recipes/`.length, -'.webp'.length);

const cacheOf = (res: Response) => ({
  status: res.status,
  cacheControl: res.headers.get('cache-control'),
  cdnCacheControl: res.headers.get('vercel-cdn-cache-control'),
  cacheTag: res.headers.get('vercel-cache-tag'),
});

const publiclyCached = (photoId: string) => ({
  status: 200,
  cacheControl: 'public, max-age=31536000, immutable',
  cdnCacheControl: 'max-age=3600',
  cacheTag: `photo-${photoId}`,
});

const privatelyServed = {
  status: 200,
  cacheControl: PRIVATE,
  cdnCacheControl: null,
  cacheTag: null,
};

const headersBesidesCache = (res: Response) =>
  [...res.headers.entries()].filter(([name]) => name !== 'cache-control');

const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

describe('Photo d’une recette masquée', () => {
  const clock = { now: () => NOW };
  let photos: ReturnType<typeof withPhotos>;
  let scene: GroupRecipesScene;
  let admin: TestSession;
  let ana: TestSession;
  let bob: TestSession;
  let cleo: TestSession;
  let bytes: Uint8Array;
  let photoId: string;
  let photoKey: string;
  let photoPath: string;
  let soupe: string;

  type Reader =
    'le visiteur' | 'Bob' | 'Cléo, qui l’avait en favori' | 'Ana, son autrice' | 'l’admin';
  const readAs = (reader: Reader, path: string) => {
    switch (reader) {
      case 'le visiteur':
        return scene.app.request(path);
      case 'Bob':
        return bob.request(path);
      case 'Cléo, qui l’avait en favori':
        return cleo.request(path);
      case 'Ana, son autrice':
        return ana.request(path);
      case 'l’admin':
        return admin.request(path);
    }
  };

  const uploadPhoto = async (member: TestSession, content: Uint8Array) => {
    const res = await member.request(
      '/api/uploads',
      jsonRequest('POST', aCreateUploadInput({ size: content.byteLength })),
    );
    assert(res.status === 201, `envoi refusé (${String(res.status)})`);
    const ticket = UploadTicketSchema.parse(await res.json());
    assert(photos.storage.receiveBrowserPut(ticket, content) === 'stored', 'photo non reçue');
    return ticket;
  };

  const publish = async (member: TestSession, title: string, imageUrl: string) => {
    const res = await member.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ title, imageUrl })),
    );
    assert(res.status === 201, `publication refusée (${String(res.status)})`);
    return CreatedSchema.parse(await res.json());
  };

  const restore = async (id: string) => {
    const res = await admin.request(recipeHiddenPath(id), { method: 'DELETE' });
    assert(res.status === 200, `rétablissement de ${id} refusé (${String(res.status)})`);
  };

  const storageReadsDuring = async (read: () => Response | Promise<Response>) => {
    const before = photos.storage.operations.length;
    const res = await read();
    return { res, reads: photos.storage.operations.slice(before) };
  };

  beforeEach(async () => {
    photos = withPhotos({ clock });
    scene = await groupRecipesScene(clock, { photos: photos.photos });
    admin = await openAdminSession(scene);
    ana = await openSession(scene);
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    bytes = photoBytes('webp', 2048);
    const ticket = await uploadPhoto(ana, bytes);
    photoId = ticket.id;
    photoKey = `recipes/${ticket.id}.webp`;
    photoPath = pathOf(ticket.publicUrl);
    soupe = (await publish(ana, 'Soupe d’Ana', ticket.publicUrl)).id;
    const favorite = await cleo.request(`/api/me/favorites/${soupe}`, { method: 'PUT' });
    assert(favorite.status === 204, `favori refusé (${String(favorite.status)})`);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('sert la photo d’une recette visible en cache public : un an au navigateur, une heure au CDN, étiquetée par photo', async () => {
    const { res, reads } = await storageReadsDuring(() => readAs('le visiteur', photoPath));

    expect(cacheOf(res)).toEqual(publiclyCached(photoId));
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(await bytesOf(res)).toEqual(bytes);
    expect(reads).toEqual([{ op: 'get', key: photoKey }]);
  });

  it.each(['le visiteur', 'Bob', 'Cléo, qui l’avait en favori'] as const)(
    'une photo de recette masquée reste servie à qui a son adresse : %s reçoit la 404 d’une photo inconnue, sans cache partagé',
    async (reader) => {
      await hideRecipe(admin, soupe);
      const unknown = await readAs(reader, UNKNOWN_PHOTO);
      const unknownBody = await unknown.text();

      const { res, reads } = await storageReadsDuring(() => readAs(reader, photoPath));

      expect(res.status).toBe(unknown.status);
      expect(await res.text()).toBe(unknownBody);
      expect(headersBesidesCache(res)).toEqual(headersBesidesCache(unknown));
      expect(cacheOf(res)).toEqual({
        status: 404,
        cacheControl: PRIVATE,
        cdnCacheControl: null,
        cacheTag: null,
      });
      expect(reads).toEqual([]);
    },
  );

  it.each(['Ana, son autrice', 'l’admin'] as const)(
    'montre à %s la photo de la recette masquée, hors de tout cache partagé',
    async (reader) => {
      await hideRecipe(admin, soupe);

      const { res, reads } = await storageReadsDuring(() => readAs(reader, photoPath));

      expect(cacheOf(res)).toEqual(privatelyServed);
      expect(res.headers.get('content-type')).toBe('image/webp');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await bytesOf(res)).toEqual(bytes);
      expect(reads).toEqual([{ op: 'get', key: photoKey }]);
    },
  );

  it('sert de nouveau la photo en cache public quand la recette est rétablie, et la retient quand elle est masquée à nouveau', async () => {
    await hideRecipe(admin, soupe);
    const retained = await readAs('le visiteur', photoPath);
    assert(retained.status === 404, `photo masquée servie (${String(retained.status)})`);

    await restore(soupe);
    const restored = await readAs('le visiteur', photoPath);

    expect(cacheOf(restored)).toEqual(publiclyCached(photoId));
    expect(await bytesOf(restored)).toEqual(bytes);

    await hideRecipe(admin, soupe);

    expect(cacheOf(await readAs('le visiteur', photoPath))).toEqual({
      status: 404,
      cacheControl: PRIVATE,
      cdnCacheControl: null,
      cacheTag: null,
    });
  });

  it('retient une photo partagée par plusieurs recettes dès que l’une d’elles est masquée', async () => {
    await scene.recipes.create(
      aCreateRecipeInput({
        title: 'Soupe de Bob',
        imageUrl: `${TEST_PHOTOS_BASE_URL}/${photoKey}`,
      }),
      UserIdSchema.parse(bob.userId),
    );
    await hideRecipe(admin, soupe);

    const { res, reads } = await storageReadsDuring(() => readAs('le visiteur', photoPath));

    expect(cacheOf(res)).toEqual({
      status: 404,
      cacheControl: PRIVATE,
      cdnCacheControl: null,
      cacheTag: null,
    });
    expect(reads).toEqual([]);
  });

  describe('copie d’une recette dans un groupe, à sa propre photo', () => {
    let original: { readonly id: string; readonly imageUrl: string };
    let duplicate: { readonly id: string; readonly imageUrl: string };

    beforeEach(async () => {
      const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const ticket = await uploadPhoto(ana, photoBytes('webp', 1024));
      original = await publish(ana, 'Tarte d’Ana', ticket.publicUrl);
      const res = await ana.request(
        `/api/recipes/${original.id}/copies`,
        jsonRequest('POST', { groupId: martin }),
      );
      assert(res.status === 201, `copie refusée (${String(res.status)})`);
      duplicate = CreatedSchema.parse(await res.json());
      assert(duplicate.imageUrl !== original.imageUrl, 'la copie devait avoir sa propre photo');
    });

    it('sert la photo de la copie en cache public quand l’originale est masquée', async () => {
      await hideRecipe(admin, original.id);

      const res = await readAs('le visiteur', pathOf(duplicate.imageUrl));

      expect(cacheOf(res)).toEqual(publiclyCached(recipePhotoIdOf(duplicate.imageUrl)));
    });

    it('sert la photo de l’originale en cache public quand la copie est masquée', async () => {
      await hideRecipe(admin, duplicate.id);

      const res = await readAs('le visiteur', pathOf(original.imageUrl));

      expect(cacheOf(res)).toEqual(publiclyCached(recipePhotoIdOf(original.imageUrl)));
    });
  });

  it('sert un avatar en cache public, même à l’adresse que porte une recette masquée', async () => {
    const avatarId = anUploadId(7);
    const avatarBytes = photoBytes('webp', 512);
    photos.storage.put(`avatars/${avatarId}.webp`, avatarBytes, 'image/webp');
    const odd = await scene.recipes.create(
      aCreateRecipeInput({
        title: 'Recette à l’adresse d’un avatar',
        imageUrl: `${TEST_PHOTOS_BASE_URL}/avatars/${avatarId}.webp`,
      }),
      UserIdSchema.parse(ana.userId),
    );
    await hideRecipe(admin, odd.id);

    const res = await readAs('le visiteur', `/photos/avatars/${avatarId}.webp`);

    expect(cacheOf(res)).toEqual(publiclyCached(avatarId));
    expect(await bytesOf(res)).toEqual(avatarBytes);
  });
});
