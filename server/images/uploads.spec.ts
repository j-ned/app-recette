import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UploadAvailabilitySchema,
  UploadTicketSchema,
} from '../../src/app/core/models/upload.model.js';
import { RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import { type ImageStorage, R2Failure } from './image-storage.js';
import { createPhotoLibrary } from './photo-library.js';
import { createR2ImageStorage } from './r2-image-storage.js';
import { createInMemoryUploadStore } from './upload-store.js';
import { InMemoryImageStorage, presignedUrlOf } from '../testing/in-memory-image-storage.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import {
  aCreateUploadInput,
  aNewUpload,
  anUploadId,
  photoBytes,
} from '../testing/upload-builder.js';
import { createInMemoryStore, type RecipeStore } from '../store.js';

class VanishingBeforeReadStorage extends InMemoryImageStorage {
  override async readPrefix(key: string, length: number) {
    await this.delete(key);
    return super.readPrefix(key, length);
  }
}

class CopyRefusingStorage extends InMemoryImageStorage {
  constructor(private readonly outcome: 'source-changed' | 'source-missing') {
    super();
  }

  override copy(): ReturnType<ImageStorage['copy']> {
    return Promise.resolve(this.outcome);
  }
}

class FinalDeleteFailingStorage extends InMemoryImageStorage {
  constructor(private readonly failure: R2Failure) {
    super();
  }

  override delete(key: string) {
    return key.startsWith('recipes/') ? Promise.reject(this.failure) : super.delete(key);
  }
}

const storeFailingOnCreate = (failure: Error): RecipeStore => {
  const healthy = createInMemoryStore();
  return {
    getAll: (scope) => healthy.getAll(scope),
    page: (request, scope) => healthy.page(request, scope),
    countOwnedBy: (ownerId) => healthy.countOwnedBy(ownerId),
    getById: (id, scope) => healthy.getById(id, scope),
    setHidden: (id, hidden) => healthy.setHidden(id, hidden),
    listHidden: (limit) => healthy.listHidden(limit),
    countHidden: () => healthy.countHidden(),
    hiddenWithPhoto: (imageUrl) => healthy.hiddenWithPhoto(imageUrl),
    listOwnedBy: (ownerId, limit) => healthy.listOwnedBy(ownerId, limit),
    create: () => Promise.reject(failure),
    createInGroup: (data, ownerId, groupId) => healthy.createInGroup(data, ownerId, groupId),
    pageInGroup: (groupId, request, scope) => healthy.pageInGroup(groupId, request, scope),
    listVisibleAmong: (ids, scope) => healthy.listVisibleAmong(ids, scope),
    publish: (id, ownerId) => healthy.publish(id, ownerId),
    reserveForGroup: (id, ownerId, groupId) => healthy.reserveForGroup(id, ownerId, groupId),
    update: (id, data) => healthy.update(id, data),
    delete: (id) => healthy.delete(id),
    deleteAllOwnedBy: (ownerId) => healthy.deleteAllOwnedBy(ownerId),
  };
};

const UPLOADS = '/api/uploads';
const AVAILABILITY = '/api/uploads/availability';
const FOREIGN_ORIGIN = 'https://evil.example';

const T0 = Date.UTC(2026, 10, 9, 12, 0, 0);
const TICKET_LIFETIME_MS = 3 * 3_600_000;
const PRESIGNED_URL_LIFETIME_MS = 300_000;

const postJson = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const requestTicket = (session: TestSession, body: unknown = aCreateUploadInput()) =>
  session.request(UPLOADS, postJson(body));

async function expectProblem(res: Response, status: number, code?: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  const body: unknown = await res.json();
  expect(body).toMatchObject(code === undefined ? { status } : { status, code });
}

describe('Autorisation d’envoi d’une photo', () => {
  let now: number;
  const clock: Clock = { now: () => now };
  let photos: ReturnType<typeof withPhotos>;
  let testApp: TestApp;
  let session: TestSession;

  beforeEach(async () => {
    now = T0;
    photos = withPhotos({ clock });
    testApp = buildTestApp({ clock, photos: photos.photos });
    session = await openSession(testApp);
  });

  describe('délivrée à un membre connecté', () => {
    it('rend une autorisation conforme au contrat partagé, vers une clé temporaire tirée par le serveur', async () => {
      const res = await requestTicket(session);

      expect(res.status).toBe(201);
      const ticket = UploadTicketSchema.parse(await res.json());
      expect(photos.storage.presigned).toEqual([
        { key: `tmp/${ticket.id}`, contentType: 'image/webp', byteSize: 245_760 },
      ]);
      expect(ticket.uploadUrl).toBe(presignedUrlOf(`tmp/${ticket.id}`));
      expect(ticket.headers).toEqual({ 'content-type': 'image/webp', 'if-none-match': '*' });
      expect(ticket.expiresAt).toBe(new Date(T0 + PRESIGNED_URL_LIFETIME_MS).toISOString());
    });

    it.each([
      ['une photo de recette WebP', 'recipe', 'image/webp', 'recipes', 'webp'],
      ['une photo de recette JPEG', 'recipe', 'image/jpeg', 'recipes', 'jpg'],
      ['un avatar WebP', 'avatar', 'image/webp', 'avatars', 'webp'],
      ['un avatar JPEG', 'avatar', 'image/jpeg', 'avatars', 'jpg'],
    ] as const)(
      'annonce pour %s l’adresse publique définitive sur le domaine des photos',
      async (_case, purpose, contentType, folder, extension) => {
        const res = await requestTicket(
          session,
          aCreateUploadInput({ purpose, contentType, size: 100_000 }),
        );

        const ticket = UploadTicketSchema.parse(await res.json());
        expect(ticket.publicUrl).toBe(
          `${TEST_PHOTOS_BASE_URL}/${folder}/${ticket.id}.${extension}`,
        );
      },
    );

    it('inscrit l’envoi en attente au nom du membre, valable trois heures', async () => {
      const res = await requestTicket(session);
      const ticket = UploadTicketSchema.parse(await res.json());

      expect(await photos.uploads.listOwnedBy(UserIdSchema.parse(session.userId))).toEqual([
        {
          id: ticket.id,
          ownerId: session.userId,
          purpose: 'recipe',
          contentType: 'image/webp',
          byteSize: 245_760,
          status: 'pending',
          createdAt: new Date(T0),
          expiresAt: new Date(T0 + TICKET_LIFETIME_MS),
          attachedAt: null,
        },
      ]);
    });

    it('ne laisse fuir ni l’identifiant ni l’adresse du membre dans l’autorisation', async () => {
      const res = await requestTicket(session);

      const raw = await res.text();
      expect(raw).not.toContain(session.userId);
      expect(raw).not.toContain(session.email);
    });

    it('tire une clé différente à chaque demande', async () => {
      const first = UploadTicketSchema.parse(await (await requestTicket(session)).json());
      const second = UploadTicketSchema.parse(await (await requestTicket(session)).json());

      expect(second.id).not.toBe(first.id);
    });

    it.each([
      ['une photo de recette au plafond de 1,5 Mio', 'recipe', 1_572_864],
      ['un avatar au plafond de 256 Kio', 'avatar', 262_144],
      ['une photo de recette au-delà du plafond d’un avatar', 'recipe', 262_145],
    ] as const)('accepte %s', async (_case, purpose, size) => {
      const res = await requestTicket(session, aCreateUploadInput({ purpose, size }));

      expect(res.status).toBe(201);
    });
  });

  describe('refusée', () => {
    const issued = async () => ({
      presigned: photos.storage.presigned,
      pending: await photos.uploads.listOwnedBy(UserIdSchema.parse(session.userId)),
    });

    it('401 sans session', async () => {
      const res = await testApp.app.request(
        UPLOADS,
        browserRequest(postJson(aCreateUploadInput())),
      );

      await expectProblem(res, 401);
      expect(photos.storage.presigned).toEqual([]);
    });

    it.each([
      ['un type PNG', { ...aCreateUploadInput(), contentType: 'image/png' }],
      ['un type GIF', { ...aCreateUploadInput(), contentType: 'image/gif' }],
      ['une taille nulle', aCreateUploadInput({ size: 0 })],
      ['une taille négative', aCreateUploadInput({ size: -1 })],
      ['une taille non entière', aCreateUploadInput({ size: 1024.5 })],
      [
        'une photo de recette au-delà de 1,5 Mio',
        aCreateUploadInput({ purpose: 'recipe', size: 1_572_865 }),
      ],
      ['un avatar au-delà de 256 Kio', aCreateUploadInput({ purpose: 'avatar', size: 262_145 })],
      ['un usage inconnu', { ...aCreateUploadInput(), purpose: 'banner' }],
      ['une clé choisie par le client', { ...aCreateUploadInput(), key: 'recipes/la-mienne.webp' }],
      ['un propriétaire choisi par le client', { ...aCreateUploadInput(), ownerId: 'user-bob' }],
      ['un corps sans taille', { purpose: 'recipe', contentType: 'image/webp' }],
    ])('400 pour %s, sans rien autoriser', async (_case, body) => {
      const res = await requestTicket(session, body);

      await expectProblem(res, 400);
      expect(await issued()).toEqual({ presigned: [], pending: [] });
    });

    it('415 pour un corps qui n’est pas du JSON', async () => {
      const res = await session.request(UPLOADS, {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify(aCreateUploadInput()),
      });

      await expectProblem(res, 415);
      expect(await issued()).toEqual({ presigned: [], pending: [] });
    });

    it('403 pour une demande venue d’une origine étrangère', async () => {
      const res = await testApp.app.request(
        UPLOADS,
        browserRequest(
          {
            method: 'POST',
            headers: { 'content-type': 'text/plain' },
            body: JSON.stringify(aCreateUploadInput()),
          },
          { cookie: session.cookie, origin: FOREIGN_ORIGIN },
        ),
      );

      await expectProblem(res, 403);
      expect(await issued()).toEqual({ presigned: [], pending: [] });
    });
  });

  describe('plafond des envois en attente', () => {
    const fillPendingQuota = async () => {
      for (let i = 0; i < 10; i++) expect((await requestTicket(session)).status).toBe(201);
    };

    it('429 TOO_MANY_PENDING_UPLOADS au 11ᵉ envoi en attente du membre', async () => {
      await fillPendingQuota();

      const res = await requestTicket(session);

      await expectProblem(res, 429, 'TOO_MANY_PENDING_UPLOADS');
      expect(photos.storage.presigned).toHaveLength(10);
    });

    it('accepte à nouveau une demande une fois les envois en attente expirés', async () => {
      await fillPendingQuota();
      now = T0 + TICKET_LIFETIME_MS;

      const res = await requestTicket(session);

      expect(res.status).toBe(201);
    });

    it('compte chaque membre à part', async () => {
      await fillPendingQuota();
      const bob = await openSession(
        testApp,
        aTestUser({ name: 'Bob', email: 'bob@famille.example' }),
      );

      const res = await requestTicket(bob);

      expect(res.status).toBe(201);
    });
  });

  describe('envois abandonnés', () => {
    const HOUR_MS = 3_600_000;
    const bob = UserIdSchema.parse('user-bob');

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const pendingUntil = (id: number, ownerId: typeof bob, expiresAt: number) =>
      photos.uploads.create(
        aNewUpload({
          id: anUploadId(id),
          ownerId,
          createdAt: new Date(T0),
          expiresAt: new Date(expiresAt),
        }),
      );

    const inventoryOf = async (...owners: readonly (typeof bob)[]) =>
      (await Promise.all(owners.map((owner) => photos.uploads.listOwnedBy(owner))))
        .flat()
        .map((upload) => [upload.id, upload.status])
        .sort(([a = ''], [b = '']) => a.localeCompare(b));

    it('efface à chaque demande d’autorisation les envois en attente expirés de tous les membres, sans toucher aux envois associés ni aux envois encore valides', async () => {
      const ana = UserIdSchema.parse(session.userId);
      await pendingUntil(1, ana, T0 + HOUR_MS);
      await pendingUntil(2, bob, T0 + HOUR_MS);
      await pendingUntil(3, ana, T0 + 2 * HOUR_MS);
      await pendingUntil(4, ana, T0 + HOUR_MS);
      await photos.uploads.claim({
        id: anUploadId(4),
        ownerId: ana,
        purpose: 'recipe',
        now: new Date(T0),
      });
      await pendingUntil(5, ana, T0 + 5 * HOUR_MS);
      now = T0 + 2 * HOUR_MS;

      const res = await requestTicket(session);

      expect(res.status).toBe(201);
      const ticket = UploadTicketSchema.parse(await res.json());
      expect(await inventoryOf(ana, bob)).toEqual(
        [
          [anUploadId(4), 'attached'],
          [anUploadId(5), 'pending'],
          [ticket.id, 'pending'],
        ].sort(([a = ''], [b = '']) => a.localeCompare(b)),
      );
    });

    it('n’efface qu’un nombre borné d’envois expirés par demande', async () => {
      const purge = vi.spyOn(photos.uploads, 'purgeExpiredPending');
      expect((await requestTicket(session)).status).toBe(201);
      const [call] = purge.mock.calls;
      assert(call, 'aucune purge à la demande d’autorisation');
      const [at, limit] = call;
      expect(at).toEqual(new Date(T0));
      expect(Number.isSafeInteger(limit)).toBe(true);
      expect(limit).toBeGreaterThanOrEqual(1);
      expect(limit).toBeLessThanOrEqual(1_000);
      for (let i = 0; i < limit + 2; i++) await pendingUntil(100 + i, bob, T0 + HOUR_MS);
      now = T0 + 2 * HOUR_MS;

      expect((await requestTicket(session)).status).toBe(201);

      expect(await inventoryOf(bob)).toHaveLength(2);
    });
  });

  it('429 avec Retry-After à la 21ᵉ demande de la minute depuis la même adresse', async () => {
    const bob = await openSession(
      testApp,
      aTestUser({ name: 'Bob', email: 'bob@famille.example' }),
    );
    const eve = await openSession(
      testApp,
      aTestUser({ name: 'Eve', email: 'eve@famille.example' }),
    );
    for (const member of [session, bob]) {
      for (let i = 0; i < 10; i++) expect((await requestTicket(member)).status).toBe(201);
    }

    const res = await requestTicket(eve);

    await expectProblem(res, 429);
    expect(res.headers.get('retry-after')).toBe('60');
  });

  describe('disponibilité', () => {
    it('annonce sans session l’envoi de photo disponible quand R2 est configuré', async () => {
      const res = await testApp.app.request(AVAILABILITY);

      expect(res.status).toBe(200);
      expect(UploadAvailabilitySchema.parse(await res.json())).toEqual({ enabled: true });
    });
  });
});

describe('Autorisation d’envoi sans R2 configuré', () => {
  let testApp: TestApp;
  let session: TestSession;

  beforeEach(async () => {
    testApp = buildTestApp();
    session = await openSession(testApp);
  });

  it('annonce sans session l’envoi de photo indisponible', async () => {
    const res = await testApp.app.request(AVAILABILITY);

    expect(res.status).toBe(200);
    expect(UploadAvailabilitySchema.parse(await res.json())).toEqual({ enabled: false });
  });

  it('503 UPLOADS_UNAVAILABLE à une demande d’autorisation valide', async () => {
    const res = await requestTicket(session);

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: 503, code: 'UPLOADS_UNAVAILABLE' });
  });

  it('401 sans session, avant de dire l’envoi indisponible', async () => {
    const res = await testApp.app.request(UPLOADS, browserRequest(postJson(aCreateUploadInput())));

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ status: 401 });
  });

  it('400 pour un corps invalide, avant de dire l’envoi indisponible', async () => {
    const res = await requestTicket(session, aCreateUploadInput({ size: 0 }));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ status: 400 });
  });
});

describe('Création d’une recette avec une photo envoyée', () => {
  const RECIPES = '/api/recipes';
  const UNSPLASH = 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800';
  let now: number;
  const clock: Clock = { now: () => now };
  let photos: ReturnType<typeof withPhotos>;
  let store: RecipeStore;
  let testApp: TestApp;
  let ana: TestSession;

  const build = async (recipeStore: RecipeStore = createInMemoryStore()) => {
    store = recipeStore;
    testApp = buildTestApp({ clock, store, photos: photos.photos });
    ana = await openSession(testApp);
  };

  const ticketFor = async (
    member: TestSession,
    input: Parameters<typeof aCreateUploadInput>[0] = {},
  ) => {
    const res = await requestTicket(member, aCreateUploadInput(input));
    expect(res.status).toBe(201);
    return UploadTicketSchema.parse(await res.json());
  };

  const uploadPhoto = async (
    member: TestSession,
    bytes: Uint8Array = photoBytes('webp'),
    input: Parameters<typeof aCreateUploadInput>[0] = {},
  ) => {
    const ticket = await ticketFor(member, { size: bytes.byteLength, ...input });
    expect(photos.storage.receiveBrowserPut(ticket, bytes)).toBe('stored');
    return ticket;
  };

  const createRecipe = (member: TestSession, imageUrl: string) =>
    member.request(RECIPES, postJson(aCreateRecipeInput({ imageUrl })));

  const ticketsOf = (member: TestSession) =>
    photos.uploads.listOwnedBy(UserIdSchema.parse(member.userId));

  const recipesOf = (member: TestSession) =>
    store.listOwnedBy(UserIdSchema.parse(member.userId), 10);

  beforeEach(async () => {
    now = T0;
    photos = withPhotos({ clock });
    await build();
  });

  it.each([
    ['WebP', 'image/webp', photoBytes('webp'), 'webp'],
    ['JPEG', 'image/jpeg', photoBytes('jpeg'), 'jpg'],
  ] as const)(
    'publie la recette avec sa photo %s copiée à son adresse définitive',
    async (_format, contentType, bytes, extension) => {
      const ticket = await uploadPhoto(ana, bytes, { contentType });

      const res = await createRecipe(ana, ticket.publicUrl);

      expect(res.status).toBe(201);
      const recipe = RecipeSchema.parse(await res.json());
      expect(recipe.imageUrl).toBe(`${TEST_PHOTOS_BASE_URL}/recipes/${ticket.id}.${extension}`);
      expect(photos.storage.objectAt(`recipes/${ticket.id}.${extension}`)).toEqual({
        bytes,
        contentType,
      });
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached', attachedAt: new Date(T0) }),
      ]);
    },
  );

  it('publie une recette à photo externe comme avant, sans solliciter R2', async () => {
    const res = await createRecipe(ana, UNSPLASH);

    expect(res.status).toBe(201);
    expect(RecipeSchema.parse(await res.json()).imageUrl).toBe(UNSPLASH);
    expect(photos.storage.operations).toEqual([]);
  });

  describe('refus d’une photo non conforme, objet temporaire et autorisation supprimés', () => {
    it.each([
      ['plus lourde qu’annoncé', photoBytes('webp', 245_761), 245_760, 'IMAGE_TOO_LARGE'],
      ['plus légère qu’annoncé', photoBytes('webp', 245_759), 245_760, 'IMAGE_TOO_LARGE'],
      ['une page HTML annoncée WebP', photoBytes('html', 245_760), 245_760, 'IMAGE_REJECTED'],
      ['un JPEG annoncé WebP', photoBytes('jpeg', 245_760), 245_760, 'IMAGE_REJECTED'],
      ['un PNG annoncé WebP', photoBytes('png', 245_760), 245_760, 'IMAGE_REJECTED'],
    ] as const)('422 pour %s', async (_case, bytes, announced, code) => {
      const ticket = await ticketFor(ana, { size: announced });
      photos.storage.receiveBrowserPut(ticket, bytes);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, code);
      expect(photos.storage.keys).toEqual([]);
      expect(await ticketsOf(ana)).toEqual([]);
      expect(await recipesOf(ana)).toEqual([]);
    });
  });

  describe('photo pas encore envoyée', () => {
    it('422 UPLOAD_INCOMPLETE en gardant l’autorisation en attente', async () => {
      const ticket = await ticketFor(ana);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_INCOMPLETE');
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'pending' }),
      ]);
      expect(await recipesOf(ana)).toEqual([]);
    });

    it('accepte la recette une fois la photo envoyée', async () => {
      const ticket = await ticketFor(ana);
      await expectProblem(await createRecipe(ana, ticket.publicUrl), 422, 'UPLOAD_INCOMPLETE');
      photos.storage.receiveBrowserPut(ticket, photoBytes('webp'));

      const res = await createRecipe(ana, ticket.publicUrl);

      expect(res.status).toBe(201);
      expect(photos.storage.objectAt(`recipes/${ticket.id}.webp`)).toBeDefined();
    });
  });

  describe('422 UPLOAD_NOT_FOUND, sans rien associer', () => {
    it('pour la photo envoyée par un autre membre, laissée intacte', async () => {
      const bob = await openSession(
        testApp,
        aTestUser({ name: 'Bob', email: 'bob@famille.example' }),
      );
      const ticket = await uploadPhoto(bob);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(photos.storage.keys).toEqual([`tmp/${ticket.id}`]);
      expect(await ticketsOf(bob)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'pending' }),
      ]);
    });

    it('pour une autorisation expirée', async () => {
      const ticket = await uploadPhoto(ana);
      now = T0 + TICKET_LIFETIME_MS;

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await recipesOf(ana)).toEqual([]);
    });

    it('pour une photo envoyée comme avatar', async () => {
      const ticket = await uploadPhoto(ana, photoBytes('webp', 100_000), { purpose: 'avatar' });

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'pending' }),
      ]);
    });

    it('pour un avatar présenté sous une adresse de recette', async () => {
      const ticket = await uploadPhoto(ana, photoBytes('webp', 100_000), { purpose: 'avatar' });

      const res = await createRecipe(ana, `${TEST_PHOTOS_BASE_URL}/recipes/${ticket.id}.webp`);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(photos.storage.keys).toEqual([`tmp/${ticket.id}`]);
    });

    it('pour l’adresse temporaire collée telle quelle', async () => {
      const ticket = await uploadPhoto(ana);

      const res = await createRecipe(ana, `${TEST_PHOTOS_BASE_URL}/tmp/${ticket.id}`);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(photos.storage.operations).toEqual([]);
    });

    it('pour une adresse hébergée qui ne désigne aucun envoi', async () => {
      const res = await createRecipe(ana, `${TEST_PHOTOS_BASE_URL}/recipes/${anUploadId(99)}.webp`);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await recipesOf(ana)).toEqual([]);
    });

    it('pour la photo d’une recette déjà publiée par un autre membre, qui la garde', async () => {
      const ticket = await uploadPhoto(ana);
      expect((await createRecipe(ana, ticket.publicUrl)).status).toBe(201);
      const bob = await openSession(
        testApp,
        aTestUser({ name: 'Bob', email: 'bob@famille.example' }),
      );

      const res = await createRecipe(bob, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await recipesOf(bob)).toEqual([]);
      expect(photos.storage.objectAt(`recipes/${ticket.id}.webp`)).toBeDefined();
    });

    it('pour une seconde recette avec la même photo, la première la gardant', async () => {
      const ticket = await uploadPhoto(ana);
      expect((await createRecipe(ana, ticket.publicUrl)).status).toBe(201);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await recipesOf(ana)).toHaveLength(1);
      expect(photos.storage.objectAt(`recipes/${ticket.id}.webp`)).toBeDefined();
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
    });
  });

  describe('quand l’enregistrement de la recette échoue après l’association', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('500, photo définitive et autorisation supprimées', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await build(storeFailingOnCreate(new Error('Panne simulée de la base')));
      const ticket = await uploadPhoto(ana);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 500);
      expect(photos.storage.objectAt(`recipes/${ticket.id}.webp`)).toBeUndefined();
      expect(await ticketsOf(ana)).toEqual([]);
    });

    it('signale l’échec de la libération avec celui de l’enregistrement, sans l’avaler', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const storeFailure = new Error('Panne simulée de la base');
      const releaseFailure = new R2Failure('R2 delete : statut 503');
      photos = withPhotos({ clock, storage: new FinalDeleteFailingStorage(releaseFailure) });
      await build(storeFailingOnCreate(storeFailure));
      const ticket = await uploadPhoto(ana);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 500);
      const logged = consoleError.mock.calls.find(([message]) => message === 'Erreur non gérée');
      expect(logged?.[1]).toMatchObject({ error: { errors: [storeFailure, releaseFailure] } });
    });
  });

  describe('objet qui change sous la vérification', () => {
    it('422 UPLOAD_INCOMPLETE si l’objet disparaît entre son examen et sa lecture', async () => {
      photos = withPhotos({ clock, storage: new VanishingBeforeReadStorage() });
      await build();
      const ticket = await uploadPhoto(ana);

      const res = await createRecipe(ana, ticket.publicUrl);

      await expectProblem(res, 422, 'UPLOAD_INCOMPLETE');
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'pending' }),
      ]);
    });

    it.each(['source-changed', 'source-missing'] as const)(
      '422 UPLOAD_NOT_FOUND quand la copie rend %s, objet temporaire et autorisation supprimés',
      async (outcome) => {
        photos = withPhotos({ clock, storage: new CopyRefusingStorage(outcome) });
        await build();
        const ticket = await uploadPhoto(ana);

        const res = await createRecipe(ana, ticket.publicUrl);

        await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
        expect(photos.storage.keys).toEqual([]);
        expect(await ticketsOf(ana)).toEqual([]);
        expect(await recipesOf(ana)).toEqual([]);
      },
    );
  });
});

describe('Lecture de l’en-tête d’une photo liée à l’objet examiné', () => {
  const ENDPOINT = 'https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com';
  const BUCKET = 'recetteflix-photos';
  const EXAMINED_ETAG = '"etag-page-html"';
  const SWAPPED_ETAG = '"etag-webp-glissee"';
  const SIZE = 245_760;

  /** L'ETag de R2 dépend du contenu : un objet échangé puis rétabli passe la copie conditionnelle. */
  const swappingBucket = () => {
    const requests: Request[] = [];
    const respond = (request: Request): Response => {
      switch (request.method) {
        case 'HEAD':
          return new Response(null, {
            status: 200,
            headers: {
              'content-length': String(SIZE),
              'content-type': 'image/webp',
              etag: EXAMINED_ETAG,
            },
          });
        case 'GET': {
          const ifMatch = request.headers.get('if-match');
          if (ifMatch !== null && ifMatch !== SWAPPED_ETAG) {
            return new Response(null, { status: 412 });
          }
          return new Response(photoBytes('webp', SIZE).slice(0, 16), {
            status: 206,
            headers: { etag: SWAPPED_ETAG },
          });
        }
        case 'PUT':
          return request.headers.get('x-amz-copy-source-if-match') === EXAMINED_ETAG
            ? new Response('<CopyObjectResult/>', { status: 200 })
            : new Response(null, { status: 412 });
        default:
          return new Response(null, { status: 204 });
      }
    };
    const network: typeof fetch = (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      return Promise.resolve(respond(request));
    };
    const keyOf = (request: Request) => new URL(request.url).pathname.slice(`/${BUCKET}/`.length);
    return {
      network,
      requests,
      calls: () => requests.map((request) => `${request.method} ${keyOf(request)}`),
    };
  };

  const clock: Clock = { now: () => T0 };

  it('422 UPLOAD_NOT_FOUND quand l’objet a changé depuis son examen, objet temporaire et autorisation supprimés', async () => {
    const bucket = swappingBucket();
    const uploads = createInMemoryUploadStore();
    const photos = createPhotoLibrary({
      storage: createR2ImageStorage({
        r2: {
          accessKeyId: 'AKIDEXAMPLE0123',
          secretAccessKey: 'secret-r2-factice-0123456789abcdef',
          bucket: BUCKET,
          publicBaseUrl: TEST_PHOTOS_BASE_URL,
          endpoint: ENDPOINT,
        },
        fetch: bucket.network,
      }),
      uploads,
      clock,
      publicBaseUrl: TEST_PHOTOS_BASE_URL,
    });
    const store = createInMemoryStore();
    const ana = await openSession(buildTestApp({ clock, store, photos }));
    const issued = await requestTicket(ana, aCreateUploadInput({ size: SIZE }));
    expect(issued.status).toBe(201);
    const ticket = UploadTicketSchema.parse(await issued.json());
    const tmp = `tmp/${ticket.id}`;

    const res = await ana.request(
      '/api/recipes',
      postJson(aCreateRecipeInput({ imageUrl: ticket.publicUrl })),
    );

    await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
    expect(bucket.calls()).toEqual([`HEAD ${tmp}`, `GET ${tmp}`, `DELETE ${tmp}`]);
    const read = bucket.requests.find((request) => request.method === 'GET');
    expect(read?.headers.get('if-match')).toBe(EXAMINED_ETAG);
    expect(read?.headers.get('range')).toBe('bytes=0-15');
    const owner = UserIdSchema.parse(ana.userId);
    expect(await uploads.listOwnedBy(owner)).toEqual([]);
    expect(await store.listOwnedBy(owner, 10)).toEqual([]);
  });
});
