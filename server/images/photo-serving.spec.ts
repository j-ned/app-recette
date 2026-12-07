import { beforeEach, describe, expect, it } from 'vitest';
import { RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { openSession } from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';
import { withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput, anUploadId, photoBytes } from '../testing/upload-builder.js';

const ID = anUploadId(42);
/** Le navigateur garde une clé définitive un an ; le CDN, une heure : une photo retenue cesse vite d'être servie. */
const PUBLIC_PHOTO = {
  cacheControl: 'public, max-age=31536000, immutable',
  cdnCacheControl: 'max-age=3600',
};
/** Une adresse inconnue redemandée en rafale n'atteint R2 qu'une fois par minute. */
const BRIEFLY = 'public, max-age=0, s-maxage=60';

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const bytesOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

const outcomeOf = (res: Response) => ({
  status: res.status,
  contentType: res.headers.get('content-type'),
  cacheControl: res.headers.get('cache-control'),
  cdnCacheControl: res.headers.get('cdn-cache-control'),
});

const BRIEFLY_CACHED_NOT_FOUND = {
  status: 404,
  contentType: 'application/problem+json; charset=utf-8',
  cacheControl: BRIEFLY,
  cdnCacheControl: null,
};

describe('Diffusion des photos hébergées', () => {
  let photos: ReturnType<typeof withPhotos>;
  let testApp: TestApp;

  beforeEach(() => {
    photos = withPhotos();
    testApp = buildTestApp({ photos: photos.photos });
  });

  it('sert, sans session, la photo d’une recette publiée à son adresse publique', async () => {
    const ana = await openSession(testApp);
    const bytes = photoBytes('webp');
    const ticket = UploadTicketSchema.parse(
      await (
        await ana.request('/api/uploads', postJson(aCreateUploadInput({ size: bytes.byteLength })))
      ).json(),
    );
    photos.storage.receiveBrowserPut(ticket, bytes);
    const created = await ana.request(
      '/api/recipes',
      postJson(aCreateRecipeInput({ imageUrl: ticket.publicUrl })),
    );
    const { imageUrl } = RecipeSchema.parse(await created.json());

    const res = await testApp.app.request(new URL(imageUrl).pathname);

    expect(res.status).toBe(200);
    expect(await bytesOf(res)).toEqual(bytes);
  });

  it.each([
    ['une photo de recette WebP', 'recipes', 'webp', 'image/webp', photoBytes('webp', 2048)],
    ['une photo de recette JPEG', 'recipes', 'jpg', 'image/jpeg', photoBytes('jpeg', 2048)],
    ['un avatar WebP', 'avatars', 'webp', 'image/webp', photoBytes('webp', 1024)],
    ['un avatar JPEG', 'avatars', 'jpg', 'image/jpeg', photoBytes('jpeg', 1024)],
  ] as const)(
    'sert %s avec son type, un an au navigateur, une heure au CDN, étiquetée par photo, sans détection de type',
    async (_case, folder, extension, contentType, bytes) => {
      photos.storage.put(`${folder}/${ID}.${extension}`, bytes, contentType);

      const res = await testApp.app.request(`/photos/${folder}/${ID}.${extension}`);

      expect(outcomeOf(res)).toEqual({ status: 200, contentType, ...PUBLIC_PHOTO });
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(await bytesOf(res)).toEqual(bytes);
      expect(photos.storage.operations).toEqual([
        { op: 'get', key: `${folder}/${ID}.${extension}` },
      ]);
    },
  );

  it('404 en cache court partagé pour une photo absente du bucket', async () => {
    const res = await testApp.app.request(`/photos/recipes/${ID}.webp`);

    expect(outcomeOf(res)).toEqual(BRIEFLY_CACHED_NOT_FOUND);
  });

  describe('404 en cache court partagé, sans lire le bucket', () => {
    beforeEach(() => {
      photos.storage.put(`tmp/${ID}`, photoBytes('html', 512), 'image/webp');
      photos.storage.put(`recipes/${ID}.webp`, photoBytes('webp', 512), 'image/webp');
    });

    it.each([
      ['la zone temporaire', `/photos/tmp/${ID}`],
      ['la zone temporaire avec une extension', `/photos/tmp/${ID}.webp`],
      ['un dossier inconnu', `/photos/banners/${ID}.webp`],
      ['un dossier en majuscules', `/photos/Recipes/${ID}.webp`],
      ['un nom qui n’est pas un identifiant', '/photos/recipes/pas-un-uuid.webp'],
      ['une extension non servie', `/photos/recipes/${ID}.png`],
      ['une extension doublée', `/photos/recipes/${ID}.webp.html`],
      ['un nom sans extension', `/photos/recipes/${ID}`],
      ['un sous-dossier', `/photos/recipes/${ID}/x.webp`],
      ['une remontée encodée vers la zone temporaire', `/photos/recipes/%2e%2e%2Ftmp%2F${ID}`],
      ['une remontée encodée en majuscules', `/photos/recipes/%2E%2E/tmp/${ID}`],
      ['une barre encodée dans le nom', `/photos/recipes/..%2Ftmp%2F${ID}`],
      ['une barre oblique inverse', `/photos/recipes/..%5Ctmp%5C${ID}`],
      ['un nom vide', '/photos/recipes/'],
      ['un dossier seul', '/photos/recipes'],
    ])('pour %s', async (_case, path) => {
      const res = await testApp.app.request(path);

      expect(outcomeOf(res)).toEqual(BRIEFLY_CACHED_NOT_FOUND);
      expect(photos.storage.operations).toEqual([]);
    });
  });
});

describe('Débit des demandes de photos', () => {
  const clock = { now: () => Date.UTC(2026, 10, 9, 12, 0, 30) };
  const photoFrom = (testApp: TestApp, ip: string) =>
    testApp.app.request(`/photos/recipes/${ID}.webp`, { headers: { 'x-forwarded-for': ip } });

  it('répond 429 avec Retry-After, sans cache partagé, au-delà de 600 demandes par minute et par IP', async () => {
    const testApp = buildTestApp({ photos: withPhotos().photos, clock });
    const statuses = new Set<number>();
    for (let n = 0; n < 600; n++) statuses.add((await photoFrom(testApp, '203.0.113.7')).status);

    const refused = await photoFrom(testApp, '203.0.113.7');
    const other = await photoFrom(testApp, '198.51.100.4');

    expect([...statuses]).toEqual([404]);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe('30');
    expect(refused.headers.get('cache-control')).toBe('private, no-store');
    expect(other.status).toBe(404);
  });

  it('ne publie pas le compteur du lecteur dans une réponse que le CDN ressert', async () => {
    const res = await photoFrom(
      buildTestApp({ photos: withPhotos().photos, clock }),
      '203.0.113.7',
    );

    expect(res.headers.get('ratelimit-limit')).toBeNull();
    expect(res.headers.get('ratelimit-remaining')).toBeNull();
  });
});

describe('Diffusion des photos sans R2 configuré', () => {
  it('404 en cache court partagé : aucune photo n’existe dans cet environnement', async () => {
    const res = await buildTestApp().app.request(`/photos/recipes/${ID}.webp`);

    expect(outcomeOf(res)).toEqual(BRIEFLY_CACHED_NOT_FOUND);
  });
});
