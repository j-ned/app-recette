import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import {
  type UploadContentType,
  type UploadPurpose,
  UploadTicketSchema,
} from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { AuthService } from '../auth/auth-service.js';
import { createAuth, type CreateAuthOptions } from '../auth/auth.js';
import { createDrizzleUploadStore } from '../db/drizzle-upload-store.js';
import * as schema from '../db/schema.js';
import { createPhotoLibrary } from '../images/photo-library.js';
import { createInMemoryUploadStore, type UploadStore } from '../images/upload-store.js';
import { createInMemoryRateLimiter, type Clock } from '../rate-limit.js';
import { CookieJar } from '../testing/cookies.js';
import { GOOGLE, signedGoogleIdToken, stubGoogleCertsEndpoint } from '../testing/google.js';
import { InMemoryImageStorage } from '../testing/in-memory-image-storage.js';
import { migratedPglite } from '../testing/pglite.js';
import { RecordingEmailSender } from '../testing/recording-email-sender.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp, TEST_ORIGIN, type TestApp } from '../testing/test-app.js';
import { TEST_PHOTOS_BASE_URL } from '../testing/test-photos.js';
import { aCreateUploadInput, anUploadId, photoBytes } from '../testing/upload-builder.js';

const AVATAR = '/api/me/avatar';
const T0 = Date.UTC(2026, 10, 9, 12, 0, 0);
const GOOGLE_PICTURE = 'https://lh3.googleusercontent.com/a/photo-de-ana=s96-c';

type Member = Pick<TestSession, 'request'>;

interface PhotoHarness {
  readonly database: CreateAuthOptions['database'];
  readonly storage: InMemoryImageStorage;
  readonly uploads: UploadStore;
  readonly photos: ReturnType<typeof createPhotoLibrary>;
  readonly dispose: () => Promise<void>;
}

const photosOn = (uploads: UploadStore, clock: Clock) => {
  const storage = new InMemoryImageStorage();
  const photos = createPhotoLibrary({
    storage,
    uploads,
    clock,
    publicBaseUrl: TEST_PHOTOS_BASE_URL,
  });
  return { storage, uploads, photos };
};

const harnesses: Record<string, (clock: Clock) => Promise<PhotoHarness>> = {
  mémoire: (clock) =>
    Promise.resolve({
      database: { kind: 'memory' },
      ...photosOn(createInMemoryUploadStore(), clock),
      dispose: () => Promise.resolve(),
    }),
  'Postgres (Drizzle + migrations)': async (clock) => {
    const client = await migratedPglite();
    const db = drizzle({ client, schema });
    return {
      database: { kind: 'drizzle', db },
      ...photosOn(createDrizzleUploadStore(db), clock),
      dispose: () => client.close(),
    };
  },
};

const jsonRequest = (method: 'POST' | 'PUT', body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const setAvatar = (member: Member, body: unknown) =>
  member.request(AVATAR, jsonRequest('PUT', body));

const removeAvatar = (member: Member) => member.request(AVATAR, { method: 'DELETE' });

async function imageOf(member: Member): Promise<string | null> {
  const res = await member.request('/api/auth/get-session');
  const session = GetSessionResponseSchema.parse(await res.json());
  assert(session, 'session attendue');
  return session.user.image;
}

async function expectProblem(res: Response, status: number, code?: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  const body: unknown = await res.json();
  expect(body).toMatchObject(code === undefined ? { status } : { status, code });
}

async function expectNoContent(res: Response): Promise<void> {
  expect(res.status).toBe(204);
  expect(await res.text()).toBe('');
}

/** Compte créé par Google, dont la photo de profil Google est déjà dans `users.image`. */
async function openGoogleSession({ app }: TestApp): Promise<Member> {
  stubGoogleCertsEndpoint();
  const res = await app.request(
    '/api/auth/sign-in/social',
    browserRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        provider: 'google',
        idToken: {
          token: signedGoogleIdToken({
            sub: 'google-ana',
            email: 'ana.google@famille.example',
            picture: GOOGLE_PICTURE,
          }),
        },
        callbackURL: '/',
      }),
    }),
  );
  assert(res.status === 200, `connexion Google refusée (${String(res.status)})`);
  const jar = new CookieJar();
  jar.store(res);
  const cookie = jar.header();
  const member: Member = {
    request: async (path, init) => app.request(path, browserRequest(init, { cookie })),
  };
  assert((await imageOf(member)) === GOOGLE_PICTURE, 'photo Google attendue dans la session');
  return member;
}

describe.each(Object.entries(harnesses))('Photo de profil — %s', (_name, makeHarness) => {
  const clock: Clock = { now: () => T0 };
  let harness: PhotoHarness;
  let testApp: TestApp;
  let ana: TestSession;

  beforeEach(async () => {
    harness = await makeHarness(clock);
    testApp = buildTestApp(
      { clock, photos: harness.photos },
      { database: harness.database, google: GOOGLE },
    );
    ana = await openSession(testApp);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await harness.dispose();
  });

  const openBobSession = () =>
    openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));

  const uploadPhoto = async (
    member: Member,
    {
      purpose = 'avatar',
      contentType = 'image/webp',
      bytes = photoBytes('webp'),
      sent = true,
    }: {
      readonly purpose?: UploadPurpose;
      readonly contentType?: UploadContentType;
      readonly bytes?: Uint8Array;
      readonly sent?: boolean;
    } = {},
  ) => {
    const res = await member.request(
      '/api/uploads',
      jsonRequest('POST', aCreateUploadInput({ purpose, contentType, size: bytes.byteLength })),
    );
    expect(res.status).toBe(201);
    const ticket = UploadTicketSchema.parse(await res.json());
    if (sent) expect(harness.storage.receiveBrowserPut(ticket, bytes)).toBe('stored');
    return ticket;
  };

  const withAvatar = async (member: Member) => {
    const ticket = await uploadPhoto(member);
    await expectNoContent(await setAvatar(member, { uploadId: ticket.id }));
    return ticket;
  };

  const ticketsOf = (member: TestSession) =>
    harness.uploads.listOwnedBy(UserIdSchema.parse(member.userId));

  const storageCallsDuring = async (action: () => Promise<Response>) => {
    const before = harness.storage.operations.length;
    const res = await action();
    return { res, calls: harness.storage.operations.slice(before) };
  };

  describe('ajout', () => {
    it.each([
      ['WebP', 'image/webp', photoBytes('webp'), 'webp'],
      ['JPEG', 'image/jpeg', photoBytes('jpeg'), 'jpg'],
    ] as const)(
      'enregistre la photo %s envoyée, que la session renvoie à son adresse définitive',
      async (_format, contentType, bytes, extension) => {
        const ticket = await uploadPhoto(ana, { contentType, bytes });

        const res = await setAvatar(ana, { uploadId: ticket.id });

        await expectNoContent(res);
        expect(await imageOf(ana)).toBe(
          `${TEST_PHOTOS_BASE_URL}/avatars/${ticket.id}.${extension}`,
        );
        expect(harness.storage.keys).toEqual([`avatars/${ticket.id}.${extension}`]);
        expect(harness.storage.objectAt(`avatars/${ticket.id}.${extension}`)).toEqual({
          bytes,
          contentType,
        });
        expect(await ticketsOf(ana)).toEqual([
          expect.objectContaining({ id: ticket.id, status: 'attached', attachedAt: new Date(T0) }),
        ]);
      },
    );

    it('remplace une photo Google sans rien supprimer d’autre que l’envoi temporaire', async () => {
      const member = await openGoogleSession(testApp);
      const ticket = await uploadPhoto(member);

      const { res, calls } = await storageCallsDuring(() =>
        setAvatar(member, { uploadId: ticket.id }),
      );

      await expectNoContent(res);
      expect(await imageOf(member)).toBe(`${TEST_PHOTOS_BASE_URL}/avatars/${ticket.id}.webp`);
      expect(calls.filter(({ op }) => op === 'delete')).toEqual([
        { op: 'delete', key: `tmp/${ticket.id}` },
      ]);
    });
  });

  describe('remplacement', () => {
    it('remplace la photo hébergée et supprime l’ancienne, objet et inventaire', async () => {
      await withAvatar(ana);
      const next = await uploadPhoto(ana);

      const res = await setAvatar(ana, { uploadId: next.id });

      await expectNoContent(res);
      expect(await imageOf(ana)).toBe(`${TEST_PHOTOS_BASE_URL}/avatars/${next.id}.webp`);
      expect(harness.storage.keys).toEqual([`avatars/${next.id}.webp`]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: next.id, status: 'attached' }),
      ]);
    });

    it('refuse une nouvelle photo non conforme en gardant l’ancienne, objet et inventaire', async () => {
      const previous = await withAvatar(ana);
      const forged = await uploadPhoto(ana, { bytes: photoBytes('html') });

      const res = await setAvatar(ana, { uploadId: forged.id });

      await expectProblem(res, 422, 'IMAGE_REJECTED');
      expect(await imageOf(ana)).toBe(`${TEST_PHOTOS_BASE_URL}/avatars/${previous.id}.webp`);
      expect(harness.storage.keys).toEqual([`avatars/${previous.id}.webp`]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: previous.id, status: 'attached' }),
      ]);
    });
  });

  describe('retrait', () => {
    it('retire la photo hébergée : plus d’image, objet et inventaire supprimés', async () => {
      await withAvatar(ana);

      const res = await removeAvatar(ana);

      await expectNoContent(res);
      expect(await imageOf(ana)).toBeNull();
      expect(harness.storage.keys).toEqual([]);
      expect(await ticketsOf(ana)).toEqual([]);
    });

    it('retire une photo Google non hébergée sans solliciter R2', async () => {
      const member = await openGoogleSession(testApp);

      const { res, calls } = await storageCallsDuring(() => removeAvatar(member));

      await expectNoContent(res);
      expect(await imageOf(member)).toBeNull();
      expect(calls).toEqual([]);
    });

    it('répond 204 sans solliciter R2 quand il n’y a aucune photo', async () => {
      const { res, calls } = await storageCallsDuring(() => removeAvatar(ana));

      await expectNoContent(res);
      expect(await imageOf(ana)).toBeNull();
      expect(calls).toEqual([]);
    });
  });

  describe('envoi refusé, photo inchangée', () => {
    it('422 UPLOAD_NOT_FOUND pour une photo envoyée pour une recette, laissée en attente', async () => {
      const ticket = await uploadPhoto(ana, { purpose: 'recipe' });

      const res = await setAvatar(ana, { uploadId: ticket.id });

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await imageOf(ana)).toBeNull();
      expect(harness.storage.keys).toEqual([`tmp/${ticket.id}`]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, purpose: 'recipe', status: 'pending' }),
      ]);
    });

    it('422 UPLOAD_NOT_FOUND pour la photo d’un autre membre, qui la garde', async () => {
      const bob = await openBobSession();
      const ticket = await uploadPhoto(bob);

      const res = await setAvatar(ana, { uploadId: ticket.id });

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await imageOf(ana)).toBeNull();
      expect(await imageOf(bob)).toBeNull();
      expect(harness.storage.keys).toEqual([`tmp/${ticket.id}`]);
      expect(await ticketsOf(bob)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'pending' }),
      ]);
    });

    it('422 UPLOAD_NOT_FOUND pour un envoi inconnu', async () => {
      const res = await setAvatar(ana, { uploadId: anUploadId(99) });

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await imageOf(ana)).toBeNull();
    });

    it('422 UPLOAD_INCOMPLETE quand la photo n’est pas encore arrivée, envoi gardé en attente', async () => {
      const ticket = await uploadPhoto(ana, { sent: false });

      const res = await setAvatar(ana, { uploadId: ticket.id });

      await expectProblem(res, 422, 'UPLOAD_INCOMPLETE');
      expect(await imageOf(ana)).toBeNull();
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'pending' }),
      ]);
    });

    it.each([
      ['un identifiant qui n’est pas un uuid', { uploadId: 'avatars/autre.webp' }],
      ['une clé en trop', { uploadId: anUploadId(1), image: 'https://evil.example/pixel.png' }],
      ['un corps vide', {}],
    ])('400 pour %s, sans rien solliciter', async (_cas, body) => {
      const { res, calls } = await storageCallsDuring(() => setAvatar(ana, body));

      await expectProblem(res, 400);
      expect(await imageOf(ana)).toBeNull();
      expect(calls).toEqual([]);
    });

    it('415 pour un corps qui n’est pas du JSON', async () => {
      const res = await ana.request(AVATAR, {
        method: 'PUT',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify({ uploadId: anUploadId(1) }),
      });

      await expectProblem(res, 415);
      expect(await imageOf(ana)).toBeNull();
    });
  });

  it.each([
    [
      'l’ajout',
      async (app: TestApp) =>
        app.app.request(AVATAR, browserRequest(jsonRequest('PUT', { uploadId: anUploadId(1) }))),
    ],
    [
      'le retrait',
      async (app: TestApp) => app.app.request(AVATAR, browserRequest({ method: 'DELETE' })),
    ],
  ])('401 pour %s sans session, sans solliciter R2', async (_cas, send) => {
    const { res, calls } = await storageCallsDuring(() => send(testApp));

    await expectProblem(res, 401);
    expect(calls).toEqual([]);
  });

  it('refuse toujours qu’update-user écrive l’image, photo hébergée inchangée', async () => {
    const ticket = await withAvatar(ana);

    const res = await ana.request(
      '/api/auth/update-user',
      jsonRequest('POST', {
        name: 'Ana',
        image: `${TEST_PHOTOS_BASE_URL}/avatars/${anUploadId(7)}.webp`,
      }),
    );

    expect(res.status).toBe(400);
    expect(await imageOf(ana)).toBe(`${TEST_PHOTOS_BASE_URL}/avatars/${ticket.id}.webp`);
  });
});

/** Authentification réelle dont l'écriture d'une nouvelle image tombe en panne à la demande. */
function appWithFailingImageWrite(clock: Clock) {
  const emails = new RecordingEmailSender();
  const rateLimiter = createInMemoryRateLimiter();
  const real = createAuth({
    database: { kind: 'memory' },
    secret: 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0',
    baseURL: TEST_ORIGIN,
    trustedOrigins: [TEST_ORIGIN],
    stage: 'local',
    emailSender: emails,
    rateLimiter,
    clock,
  });
  let failing = false;
  const auth: AuthService = {
    ...real,
    setImage: (headers, image) =>
      failing && image !== null
        ? Promise.reject(new Error('Panne simulée de la base'))
        : real.setImage(headers, image),
  };
  const library = photosOn(createInMemoryUploadStore(), clock);
  const built = buildTestApp({ clock, rateLimiter, auth, photos: library.photos });
  const testApp: TestApp = { ...built, emails };
  return {
    testApp,
    ...library,
    failImageWrite: () => {
      failing = true;
    },
  };
}

describe('Photo de profil — écriture de l’image en panne', () => {
  it('garde l’ancienne photo et libère la nouvelle quand l’image ne peut être enregistrée', async () => {
    const clock: Clock = { now: () => T0 };
    const scene = appWithFailingImageWrite(clock);
    const ana = await openSession(scene.testApp);
    const upload = async () => {
      const bytes = photoBytes('webp');
      const res = await ana.request(
        '/api/uploads',
        jsonRequest('POST', aCreateUploadInput({ purpose: 'avatar', size: bytes.byteLength })),
      );
      const ticket = UploadTicketSchema.parse(await res.json());
      expect(scene.storage.receiveBrowserPut(ticket, bytes)).toBe('stored');
      return ticket;
    };
    const previous = await upload();
    await expectNoContent(await setAvatar(ana, { uploadId: previous.id }));
    const next = await upload();
    scene.failImageWrite();

    const res = await setAvatar(ana, { uploadId: next.id });

    expect(res.status).toBe(500);
    expect(await imageOf(ana)).toBe(`${TEST_PHOTOS_BASE_URL}/avatars/${previous.id}.webp`);
    expect(scene.storage.keys).toEqual([`avatars/${previous.id}.webp`]);
    expect(await scene.uploads.listOwnedBy(UserIdSchema.parse(ana.userId))).toEqual([
      expect.objectContaining({ id: previous.id, status: 'attached' }),
    ]);
  });
});

describe('Photo de profil — sans R2 configuré', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('503 UPLOADS_UNAVAILABLE pour l’ajout', async () => {
    const testApp = buildTestApp();
    const ana = await openSession(testApp);

    const res = await setAvatar(ana, { uploadId: anUploadId(1) });

    await expectProblem(res, 503, 'UPLOADS_UNAVAILABLE');
    expect(await imageOf(ana)).toBeNull();
  });

  it('400 pour un corps invalide, avant de dire l’envoi indisponible', async () => {
    const testApp = buildTestApp();
    const ana = await openSession(testApp);

    const res = await setAvatar(ana, { uploadId: 'pas-un-uuid' });

    await expectProblem(res, 400);
    expect(await imageOf(ana)).toBeNull();
  });

  it('retire une photo Google', async () => {
    const testApp = buildTestApp({}, { google: GOOGLE });
    const member = await openGoogleSession(testApp);

    const res = await removeAvatar(member);

    await expectNoContent(res);
    expect(await imageOf(member)).toBeNull();
  });
});

describe('Photo de profil — limitation de débit', () => {
  it('répond 429 avec Retry-After à la 61ᵉ écriture de la minute depuis la même adresse', async () => {
    const clock: Clock = { now: () => T0 };
    const { photos } = photosOn(createInMemoryUploadStore(), clock);
    const testApp = buildTestApp({ clock, photos });
    const ana = await openSession(testApp);
    const removeFrom = (ip: string) =>
      ana.request(AVATAR, { method: 'DELETE', headers: { 'x-forwarded-for': ip } });

    for (let i = 0; i < 60; i++) expect((await removeFrom('203.0.113.7')).status).toBe(204);
    const blocked = await removeFrom('203.0.113.7');
    const otherIp = await removeFrom('198.51.100.9');

    await expectProblem(blocked, 429);
    expect(blocked.headers.get('retry-after')).toBe('60');
    expect(otherIp.status).toBe(204);
  });
});
