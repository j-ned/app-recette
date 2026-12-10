import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecipeSchema, type UpdateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { ServerEnv } from '../env.js';
import { type Clock } from '../rate-limit.js';
import { createInMemoryStore, type RecipeStore } from '../store.js';
import type { ImageStorage } from './image-storage.js';
import { createPhotoLibrary } from './photo-library.js';
import { createR2ImageStorage } from './r2-image-storage.js';
import { createInMemoryUploadStore, type UploadStore } from './upload-store.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import { createGroup, groupRecipesScene } from '../testing/groups.js';
import { InMemoryImageStorage } from '../testing/in-memory-image-storage.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { publicScope, unrestrictedScope } from '../testing/read-scopes.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import {
  aCreateUploadInput,
  aNewUpload,
  anUploadId,
  photoBytes,
} from '../testing/upload-builder.js';

const R2_CONFIG = {
  accessKeyId: 'AKIDEXAMPLE0123',
  secretAccessKey: 'secret-r2-factice-0123456789abcdef',
  bucket: 'recetteflix-photos',
  publicBaseUrl: TEST_PHOTOS_BASE_URL,
  endpoint: 'https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com',
} satisfies NonNullable<ServerEnv['r2']>;

/** Les photos définitives sont supprimées par le vrai adaptateur R2, devant un réseau doublé. */
class FinalDeleteThroughR2 extends InMemoryImageStorage {
  private readonly r2: ImageStorage;

  constructor(network: typeof fetch) {
    super();
    this.r2 = createR2ImageStorage({ r2: R2_CONFIG, fetch: network });
  }

  override delete(key: string) {
    return key.startsWith('recipes/') ? this.r2.delete(key) : super.delete(key);
  }
}

const answering503: typeof fetch = () => Promise.resolve(new Response(null, { status: 503 }));
const unreachable: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));

type FailingWrite = 'update' | 'delete';
type WriteOutcome = 'throws' | 'vanished';

/** Store sain jusqu'à ce qu'une écriture tombe en panne ou ne trouve plus la recette. */
function storeWithFailingWrite() {
  const healthy = createInMemoryStore();
  let failing: { readonly write: FailingWrite; readonly outcome: WriteOutcome } | null = null;
  const outage = () => Promise.reject(new Error('Panne simulée de la base'));
  const fails = (write: FailingWrite) => failing?.write === write;
  const store: RecipeStore = {
    getAll: (scope) => healthy.getAll(scope),
    page: (request, scope) => healthy.page(request, scope),
    countOwnedBy: (ownerId) => healthy.countOwnedBy(ownerId),
    getById: (id, scope) => healthy.getById(id, scope),
    setHidden: (id, hidden) => healthy.setHidden(id, hidden),
    listHidden: (limit) => healthy.listHidden(limit),
    countHidden: () => healthy.countHidden(),
    hiddenWithPhoto: (imageUrl) => healthy.hiddenWithPhoto(imageUrl),
    listOwnedBy: (ownerId, limit) => healthy.listOwnedBy(ownerId, limit),
    create: (data, ownerId) => healthy.create(data, ownerId),
    createInGroup: (data, ownerId, groupId) => healthy.createInGroup(data, ownerId, groupId),
    pageInGroup: (groupId, request, scope) => healthy.pageInGroup(groupId, request, scope),
    listVisibleAmong: (ids, scope) => healthy.listVisibleAmong(ids, scope),
    publish: (id, ownerId) => healthy.publish(id, ownerId),
    reserveForGroup: (id, ownerId, groupId) => healthy.reserveForGroup(id, ownerId, groupId),
    update: (id, data) => {
      if (!fails('update')) return healthy.update(id, data);
      return failing?.outcome === 'vanished' ? Promise.resolve(null) : outage();
    },
    delete: (id) => {
      if (!fails('delete')) return healthy.delete(id);
      return failing?.outcome === 'vanished' ? Promise.resolve(false) : outage();
    },
    deleteAllOwnedBy: (ownerId) => healthy.deleteAllOwnedBy(ownerId),
  };
  return {
    store,
    fail: (write: FailingWrite, outcome: WriteOutcome = 'throws') => {
      failing = { write, outcome };
    },
  };
}

type FailingInventoryRead = 'findOwned' | 'remove';

const INVENTORY_OUTAGE_MESSAGE = 'Panne simulée de l’inventaire, base db-secret.internal';

class InventoryOutage extends Error {
  override readonly name = 'InventoryOutage';
}

/** Inventaire sain jusqu'à la panne déclenchée ; `healthy` sert aux constats du test. */
function inventoryWithFailure() {
  const healthy = createInMemoryUploadStore();
  let failing: FailingInventoryRead | null = null;
  const outage = () => Promise.reject(new InventoryOutage(INVENTORY_OUTAGE_MESSAGE));
  const uploads: UploadStore = {
    create: (upload) => healthy.create(upload),
    claim: (claim) => healthy.claim(claim),
    countPending: (ownerId, now) => healthy.countPending(ownerId, now),
    purgeExpiredPending: (now, limit) => healthy.purgeExpiredPending(now, limit),
    findOwned: (ownerId, id) =>
      failing === 'findOwned' ? outage() : healthy.findOwned(ownerId, id),
    listOwnedBy: (ownerId) => healthy.listOwnedBy(ownerId),
    remove: (id) => (failing === 'remove' ? outage() : healthy.remove(id)),
  };
  return {
    uploads,
    healthy,
    fail: (operation: FailingInventoryRead) => {
      failing = operation;
    },
  };
}

const RECIPES = '/api/recipes';
const UNSPLASH = 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800';
const OTHER_EXTERNAL = 'https://cdn.example.org/pizza.jpg';
const T0 = Date.UTC(2026, 10, 9, 12, 0, 0);

const jsonRequest = (method: 'POST' | 'PUT', body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const finalKeyOf = (ticket: { readonly id: string }) => `recipes/${ticket.id}.webp`;

async function expectProblem(res: Response, status: number, code?: string): Promise<void> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  const body: unknown = await res.json();
  expect(body).toMatchObject(code === undefined ? { status } : { status, code });
}

describe('Photo d’une recette remplacée ou supprimée', () => {
  const clock: Clock = { now: () => T0 };
  let photos: ReturnType<typeof withPhotos>;
  let recipes: ReturnType<typeof storeWithFailingWrite>;
  let testApp: TestApp;
  let ana: TestSession;

  const build = async ({
    storage = new InMemoryImageStorage(),
    inventory,
  }: {
    readonly storage?: InMemoryImageStorage;
    readonly inventory?: ReturnType<typeof inventoryWithFailure>;
  } = {}) => {
    photos = inventory
      ? {
          storage,
          uploads: inventory.healthy,
          photos: createPhotoLibrary({
            storage,
            uploads: inventory.uploads,
            clock,
            publicBaseUrl: TEST_PHOTOS_BASE_URL,
          }),
        }
      : withPhotos({ clock, storage });
    recipes = storeWithFailingWrite();
    testApp = buildTestApp({ clock, store: recipes.store, photos: photos.photos });
    ana = await openSession(testApp);
  };

  const openBobSession = () =>
    openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));

  const uploadPhoto = async (member: TestSession) => {
    const bytes = photoBytes('webp');
    const res = await member.request(
      '/api/uploads',
      jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
    );
    expect(res.status).toBe(201);
    const ticket = UploadTicketSchema.parse(await res.json());
    expect(photos.storage.receiveBrowserPut(ticket, bytes)).toBe('stored');
    return ticket;
  };

  const publish = async (member: TestSession, imageUrl: string) => {
    const res = await member.request(
      RECIPES,
      jsonRequest('POST', aCreateRecipeInput({ imageUrl })),
    );
    expect(res.status).toBe(201);
    return RecipeSchema.parse(await res.json()).id;
  };

  const publishWithPhoto = async (member: TestSession) => {
    const ticket = await uploadPhoto(member);
    return { id: await publish(member, ticket.publicUrl), ticket };
  };

  const update = (member: TestSession, id: string, patch: UpdateRecipeInput) =>
    member.request(`${RECIPES}/${id}`, jsonRequest('PUT', patch));

  const remove = (member: TestSession, id: string) =>
    member.request(`${RECIPES}/${id}`, { method: 'DELETE' });

  const imageOf = async (id: string) =>
    (await recipes.store.getById(id, unrestrictedScope))?.imageUrl;

  const ticketsOf = (member: TestSession) =>
    photos.uploads.listOwnedBy(UserIdSchema.parse(member.userId));

  const storageCallsDuring = async (action: () => Promise<Response>) => {
    const before = photos.storage.operations.length;
    const res = await action();
    return { res, calls: photos.storage.operations.slice(before) };
  };

  const expectOneLogOf = (consoleError: { mock: { calls: unknown[][] } }, details: object) => {
    expect(consoleError.mock.calls).toHaveLength(1);
    expect(consoleError.mock.calls[0]).toEqual([expect.any(String), details]);
    const message: unknown = consoleError.mock.calls[0]?.[0];
    expect(message).not.toContain(ana.email);
    expect(message).not.toContain(ana.userId);
  };

  const writes = {
    'le remplacement': (id: string) => update(ana, id, { imageUrl: UNSPLASH }),
    'la suppression': (id: string) => remove(ana, id),
  } as const;

  const expectWriteDone = async (ecriture: keyof typeof writes, id: string, res: Response) => {
    expect(res.status).toBe(200);
    if (ecriture === 'la suppression') {
      expect(await res.json()).toEqual({ id });
      expect(await recipes.store.getById(id, unrestrictedScope)).toBeNull();
    } else {
      expect(RecipeSchema.parse(await res.json()).imageUrl).toBe(UNSPLASH);
    }
  };

  beforeEach(async () => {
    await build();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('remplacement par l’auteur', () => {
    it('remplace une photo hébergée par une autre et supprime l’ancienne, objet et inventaire', async () => {
      const { id } = await publishWithPhoto(ana);
      const next = await uploadPhoto(ana);

      const res = await update(ana, id, { imageUrl: next.publicUrl });

      expect(res.status).toBe(200);
      expect(RecipeSchema.parse(await res.json()).imageUrl).toBe(next.publicUrl);
      expect(photos.storage.keys).toEqual([finalKeyOf(next)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: next.id, status: 'attached', attachedAt: new Date(T0) }),
      ]);
    });

    it('remplace une photo hébergée par une adresse externe et supprime l’ancienne', async () => {
      const { id } = await publishWithPhoto(ana);

      const res = await update(ana, id, { imageUrl: UNSPLASH });

      expect(res.status).toBe(200);
      expect(RecipeSchema.parse(await res.json()).imageUrl).toBe(UNSPLASH);
      expect(photos.storage.keys).toEqual([]);
      expect(await ticketsOf(ana)).toEqual([]);
    });

    it('remplace une adresse externe par une photo envoyée, sans rien supprimer d’autre', async () => {
      const id = await publish(ana, UNSPLASH);
      const next = await uploadPhoto(ana);

      const { res, calls } = await storageCallsDuring(() =>
        update(ana, id, { imageUrl: next.publicUrl }),
      );

      expect(res.status).toBe(200);
      expect(await imageOf(id)).toBe(next.publicUrl);
      expect(photos.storage.keys).toEqual([finalKeyOf(next)]);
      expect(calls.filter(({ op }) => op === 'delete')).toEqual([
        { op: 'delete', key: `tmp/${next.id}` },
      ]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: next.id, status: 'attached' }),
      ]);
    });

    it('remplace une adresse externe par une autre sans solliciter R2', async () => {
      const id = await publish(ana, UNSPLASH);

      const { res, calls } = await storageCallsDuring(() =>
        update(ana, id, { imageUrl: OTHER_EXTERNAL }),
      );

      expect(res.status).toBe(200);
      expect(await imageOf(id)).toBe(OTHER_EXTERNAL);
      expect(calls).toEqual([]);
    });

    it('refuse une nouvelle photo non conforme en gardant l’ancienne et la recette intactes', async () => {
      const { id, ticket: old } = await publishWithPhoto(ana);
      const bytes = photoBytes('html');
      const ticketRes = await ana.request(
        '/api/uploads',
        jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
      );
      const forged = UploadTicketSchema.parse(await ticketRes.json());
      photos.storage.receiveBrowserPut(forged, bytes);

      const res = await update(ana, id, { imageUrl: forged.publicUrl, title: 'Retouchée' });

      await expectProblem(res, 422, 'IMAGE_REJECTED');
      expect(await recipes.store.getById(id, unrestrictedScope)).toMatchObject({
        imageUrl: old.publicUrl,
        title: aCreateRecipeInput().title,
      });
      expect(photos.storage.keys).toEqual([finalKeyOf(old)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: old.id, status: 'attached' }),
      ]);
    });
  });

  describe('mise à jour qui garde la même photo, sans aucun appel R2', () => {
    it.each([
      { cas: 'adresse absente du corps', patch: () => ({ title: 'Revue' }) },
      {
        cas: 'adresse hébergée renvoyée telle quelle',
        patch: (imageUrl: string) => ({ title: 'Revue', imageUrl }),
      },
    ])('200 pour une $cas', async ({ patch }) => {
      const { id, ticket } = await publishWithPhoto(ana);

      const { res, calls } = await storageCallsDuring(() =>
        update(ana, id, patch(ticket.publicUrl)),
      );

      expect(res.status).toBe(200);
      expect(await recipes.store.getById(id, unrestrictedScope)).toMatchObject({
        title: 'Revue',
        imageUrl: ticket.publicUrl,
      });
      expect(calls).toEqual([]);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
    });
  });

  describe('adresse hébergée qui n’est ni la photo actuelle ni un envoi en attente du membre', () => {
    it('422 UPLOAD_NOT_FOUND pour la photo d’une autre recette du membre, que celle-ci garde', async () => {
      const { id: first, ticket } = await publishWithPhoto(ana);
      const second = await publish(ana, UNSPLASH);

      const res = await update(ana, second, { imageUrl: ticket.publicUrl });

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await imageOf(second)).toBe(UNSPLASH);
      expect(await imageOf(first)).toBe(ticket.publicUrl);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
    });

    it('422 UPLOAD_NOT_FOUND pour la photo de la recette d’un autre membre, qui la garde', async () => {
      const bob = await openBobSession();
      const { id: bobs, ticket } = await publishWithPhoto(bob);
      const anas = await publish(ana, UNSPLASH);

      const res = await update(ana, anas, { imageUrl: ticket.publicUrl });

      await expectProblem(res, 422, 'UPLOAD_NOT_FOUND');
      expect(await imageOf(anas)).toBe(UNSPLASH);
      expect(await imageOf(bobs)).toBe(ticket.publicUrl);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
      expect(await ticketsOf(bob)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
    });
  });

  describe('suppression de la recette', () => {
    it('supprime sa photo hébergée, objet et inventaire', async () => {
      const { id } = await publishWithPhoto(ana);

      const res = await remove(ana, id);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ id });
      expect(await recipes.store.getById(id, unrestrictedScope)).toBeNull();
      expect(photos.storage.keys).toEqual([]);
      expect(await ticketsOf(ana)).toEqual([]);
    });

    it('ne sollicite pas R2 pour une recette à photo externe', async () => {
      const id = await publish(ana, UNSPLASH);

      const { res, calls } = await storageCallsDuring(() => remove(ana, id));

      expect(res.status).toBe(200);
      expect(calls).toEqual([]);
    });

    it('ne supprime rien pour une recette de démonstration, que personne ne peut retirer', async () => {
      const demo = (await recipes.store.getAll(publicScope)).find(
        (recipe) => recipe.ownerId === null,
      );
      expect(demo).toBeDefined();
      const demoId = demo?.id ?? '';
      const { ticket } = await publishWithPhoto(ana);

      const { res, calls } = await storageCallsDuring(() => remove(ana, demoId));

      await expectProblem(res, 403);
      expect(calls).toEqual([]);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
    });
  });

  describe('écriture d’un non-auteur', () => {
    it.each([
      { ecriture: 'le remplacement', withBobPhoto: true },
      { ecriture: 'la suppression', withBobPhoto: false },
    ])('403 pour $ecriture, sans rien supprimer ni associer', async ({ withBobPhoto }) => {
      const { id, ticket } = await publishWithPhoto(ana);
      const bob = await openBobSession();
      const bobsPhoto = await uploadPhoto(bob);

      const { res, calls } = await storageCallsDuring(() =>
        withBobPhoto ? update(bob, id, { imageUrl: bobsPhoto.publicUrl }) : remove(bob, id),
      );

      await expectProblem(res, 403);
      expect(calls).toEqual([]);
      expect(await imageOf(id)).toBe(ticket.publicUrl);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket), `tmp/${bobsPhoto.id}`].sort());
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
      expect(await ticketsOf(bob)).toEqual([
        expect.objectContaining({ id: bobsPhoto.id, status: 'pending' }),
      ]);
    });
  });

  describe('photo hébergée d’un autre membre portée par la recette', () => {
    it.each([
      {
        ecriture: 'le remplacement',
        write: (id: string) => update(ana, id, { imageUrl: UNSPLASH }),
      },
      { ecriture: 'la suppression', write: (id: string) => remove(ana, id) },
    ])('pour $ecriture, la photo de l’autre membre n’est jamais supprimée', async ({ write }) => {
      const bob = await openBobSession();
      const { id: bobs, ticket } = await publishWithPhoto(bob);
      const anas = await recipes.store.create(
        aCreateRecipeInput({ imageUrl: ticket.publicUrl }),
        UserIdSchema.parse(ana.userId),
      );

      const res = await write(anas.id);

      expect(res.status).toBe(200);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
      expect(await ticketsOf(bob)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
      expect(await imageOf(bobs)).toBe(ticket.publicUrl);
    });
  });

  describe('quand l’écriture de la recette échoue', () => {
    it('libère la nouvelle photo associée et garde l’ancienne', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { id, ticket: old } = await publishWithPhoto(ana);
      const next = await uploadPhoto(ana);
      recipes.fail('update');

      const res = await update(ana, id, { imageUrl: next.publicUrl });

      await expectProblem(res, 500);
      expect(await imageOf(id)).toBe(old.publicUrl);
      expect(photos.storage.keys).toEqual([finalKeyOf(old)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: old.id, status: 'attached' }),
      ]);
    });

    it.each([
      { ecriture: 'le remplacement', panne: 'update' as const, imageUrl: UNSPLASH },
      { ecriture: 'la suppression', panne: 'delete' as const, imageUrl: null },
    ])('garde l’ancienne photo quand $ecriture échoue', async ({ panne, imageUrl }) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { id, ticket } = await publishWithPhoto(ana);
      recipes.fail(panne);

      const res = imageUrl === null ? await remove(ana, id) : await update(ana, id, { imageUrl });

      await expectProblem(res, 500);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
    });
  });

  describe('quand R2 refuse de supprimer l’ancienne photo', () => {
    it.each([
      {
        ecriture: 'le remplacement',
        panne: 'statut 503',
        network: answering503,
        logged: { status: 503 },
      },
      {
        ecriture: 'la suppression',
        panne: 'statut 503',
        network: answering503,
        logged: { status: 503 },
      },
      {
        ecriture: 'le remplacement',
        panne: 'R2 injoignable',
        network: unreachable,
        logged: { error: 'R2Failure' },
      },
      {
        ecriture: 'la suppression',
        panne: 'R2 injoignable',
        network: unreachable,
        logged: { error: 'R2Failure' },
      },
    ] as const)(
      '$ecriture réussit malgré $panne, signalé une fois par la clé et le statut ou le nom de la panne, la ligne restant',
      async ({ ecriture, network, logged }) => {
        await build({ storage: new FinalDeleteThroughR2(network) });
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { id, ticket } = await publishWithPhoto(ana);

        const res = await writes[ecriture](id);

        await expectWriteDone(ecriture, id, res);
        const key = finalKeyOf(ticket);
        expectOneLogOf(consoleError, { key, ...logged });
        expect(await ticketsOf(ana)).toEqual([
          expect.objectContaining({ id: ticket.id, status: 'attached' }),
        ]);
      },
    );
  });

  describe('quand l’inventaire tombe en panne après l’écriture réussie', () => {
    it.each([
      { ecriture: 'le remplacement', panne: 'findOwned', objetRestant: true },
      { ecriture: 'la suppression', panne: 'findOwned', objetRestant: true },
      { ecriture: 'le remplacement', panne: 'remove', objetRestant: false },
      { ecriture: 'la suppression', panne: 'remove', objetRestant: false },
    ] as const)(
      '$ecriture réussit malgré la panne de $panne, signalée une fois par la clé et le nom de la panne, sans son message',
      async ({ ecriture, panne, objetRestant }) => {
        const inventory = inventoryWithFailure();
        await build({ inventory });
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const { id, ticket } = await publishWithPhoto(ana);
        inventory.fail(panne);

        const res = await writes[ecriture](id);

        await expectWriteDone(ecriture, id, res);
        const key = finalKeyOf(ticket);
        expectOneLogOf(consoleError, { key, error: 'InventoryOutage' });
        expect(JSON.stringify(consoleError.mock.calls)).not.toContain('db-secret.internal');
        expect(photos.storage.keys).toEqual(objetRestant ? [key] : []);
        expect(await ticketsOf(ana)).toEqual([
          expect.objectContaining({ id: ticket.id, status: 'attached' }),
        ]);
      },
    );
  });

  describe('quand la recette disparaît entre sa lecture et son écriture', () => {
    it('404 au remplacement, la nouvelle photo libérée et l’ancienne gardée', async () => {
      const { id, ticket: old } = await publishWithPhoto(ana);
      const next = await uploadPhoto(ana);
      recipes.fail('update', 'vanished');

      const res = await update(ana, id, { imageUrl: next.publicUrl });

      await expectProblem(res, 404);
      expect(photos.storage.keys).toEqual([finalKeyOf(old)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: old.id, status: 'attached' }),
      ]);
    });

    it('404 à la suppression, la photo gardée', async () => {
      const { id, ticket } = await publishWithPhoto(ana);
      recipes.fail('delete', 'vanished');

      const res = await remove(ana, id);

      await expectProblem(res, 404);
      expect(photos.storage.keys).toEqual([finalKeyOf(ticket)]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: ticket.id, status: 'attached' }),
      ]);
    });
  });

  it('enregistre l’adresse canonique de la photo, quelle que soit la graphie envoyée', async () => {
    const id = await publish(ana, UNSPLASH);
    const next = await uploadPhoto(ana);
    const shouted = new URL(next.publicUrl);
    const submitted = `${shouted.protocol}//${shouted.host.toUpperCase()}${shouted.pathname}`;

    const res = await update(ana, id, { imageUrl: submitted });

    expect(res.status).toBe(200);
    expect(await imageOf(id)).toBe(next.publicUrl);
  });

  describe('photo de profil portée par une recette', () => {
    const AVATAR_ID = anUploadId(7);
    const AVATAR_KEY = `avatars/${AVATAR_ID}.webp`;

    it.each([
      { adresse: 'son adresse d’avatar', path: AVATAR_KEY },
      { adresse: 'une adresse de recette', path: `recipes/${AVATAR_ID}.webp` },
    ])('n’est jamais supprimée avec la recette qui la désigne sous $adresse', async ({ path }) => {
      const owner = UserIdSchema.parse(ana.userId);
      const bytes = photoBytes('webp', 100_000);
      await photos.uploads.create(
        aNewUpload({
          id: AVATAR_ID,
          ownerId: owner,
          purpose: 'avatar',
          byteSize: bytes.byteLength,
          createdAt: new Date(T0),
          expiresAt: new Date(T0 + 3 * 3_600_000),
        }),
      );
      await photos.uploads.claim({
        id: AVATAR_ID,
        ownerId: owner,
        purpose: 'avatar',
        now: new Date(T0),
      });
      photos.storage.put(AVATAR_KEY, bytes, 'image/webp');
      const recipe = await recipes.store.create(
        aCreateRecipeInput({ imageUrl: `${TEST_PHOTOS_BASE_URL}/${path}` }),
        owner,
      );

      const res = await remove(ana, recipe.id);

      expect(res.status).toBe(200);
      expect(photos.storage.keys).toEqual([AVATAR_KEY]);
      expect(await ticketsOf(ana)).toEqual([
        expect.objectContaining({ id: AVATAR_ID, purpose: 'avatar', status: 'attached' }),
      ]);
    });
  });
});

interface CopyScene extends TestApp {
  readonly dispose: () => Promise<void>;
}

const copyScenes: Record<string, (photos: ReturnType<typeof withPhotos>) => Promise<CopyScene>> = {
  mémoire: (photos) =>
    Promise.resolve({
      ...buildTestApp({ clock: { now: () => T0 }, photos: photos.photos }),
      dispose: () => Promise.resolve(),
    }),
  'Postgres (Drizzle + migrations)': (photos) =>
    groupRecipesScene({ now: () => T0 }, { photos: photos.photos }),
};

describe.each(Object.entries(copyScenes))(
  'Photos d’une recette et de sa copie dans un groupe — %s',
  (_name, makeScene) => {
    let photos: ReturnType<typeof withPhotos>;
    let scene: CopyScene;
    let ana: TestSession;
    let original: { readonly id: string; readonly imageUrl: string };
    let duplicate: { readonly id: string; readonly imageUrl: string };

    const PhotoOfSchema = RecipeSchema.pick({ id: true, imageUrl: true });

    const served = async (imageUrl: string) => {
      const res = await scene.app.request(new URL(imageUrl).pathname);
      return { status: res.status, bytes: new Uint8Array(await res.arrayBuffer()) };
    };

    const uploadIdOf = (imageUrl: string) =>
      imageUrl.slice(`${TEST_PHOTOS_BASE_URL}/recipes/`.length, -'.webp'.length);

    const ticketsOf = async () =>
      (await photos.uploads.listOwnedBy(UserIdSchema.parse(ana.userId)))
        .map(({ id, status }) => `${id}:${status}`)
        .sort();

    const keyOf = (imageUrl: string) => `recipes/${uploadIdOf(imageUrl)}.webp`;

    beforeEach(async () => {
      photos = withPhotos({ clock: { now: () => T0 } });
      scene = await makeScene(photos);
      ana = await openSession(scene);
      const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const bytes = photoBytes('webp');
      const ticketRes = await ana.request(
        '/api/uploads',
        jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
      );
      const ticket = UploadTicketSchema.parse(await ticketRes.json());
      expect(photos.storage.receiveBrowserPut(ticket, bytes)).toBe('stored');
      const published = await ana.request(
        RECIPES,
        jsonRequest('POST', aCreateRecipeInput({ imageUrl: ticket.publicUrl })),
      );
      expect(published.status).toBe(201);
      original = PhotoOfSchema.parse(await published.json());
      const copied = await ana.request(
        `${RECIPES}/${original.id}/copies`,
        jsonRequest('POST', { groupId: martin }),
      );
      expect(copied.status).toBe(201);
      duplicate = PhotoOfSchema.parse(await copied.json());
    });

    afterEach(async () => {
      await scene.dispose();
    });

    it.each([
      { supprimee: 'l’originale', gardee: 'la copie', pick: () => [original, duplicate] as const },
      { supprimee: 'la copie', gardee: 'l’originale', pick: () => [duplicate, original] as const },
    ])(
      'supprimer $supprimee efface sa photo et laisse celle de $gardee servie',
      async ({ pick }) => {
        const [removed, kept] = pick();
        const before = await served(kept.imageUrl);

        const res = await ana.request(`${RECIPES}/${removed.id}`, { method: 'DELETE' });

        expect(res.status).toBe(200);
        expect(await served(kept.imageUrl)).toEqual(before);
        expect(before.status).toBe(200);
        expect((await served(removed.imageUrl)).status).toBe(404);
        expect(photos.storage.keys).toEqual([keyOf(kept.imageUrl)]);
        expect(await ticketsOf()).toEqual([`${uploadIdOf(kept.imageUrl)}:attached`]);
      },
    );

    it.each([
      { remplacee: 'l’originale', gardee: 'la copie', pick: () => [original, duplicate] as const },
      { remplacee: 'la copie', gardee: 'l’originale', pick: () => [duplicate, original] as const },
    ])('remplacer la photo de $remplacee laisse celle de $gardee servie', async ({ pick }) => {
      const [replaced, kept] = pick();

      const res = await ana.request(
        `${RECIPES}/${replaced.id}`,
        jsonRequest('PUT', { imageUrl: UNSPLASH }),
      );

      expect(res.status).toBe(200);
      expect((await served(kept.imageUrl)).status).toBe(200);
      expect((await served(replaced.imageUrl)).status).toBe(404);
      expect(photos.storage.keys).toEqual([keyOf(kept.imageUrl)]);
      expect(await ticketsOf()).toEqual([`${uploadIdOf(kept.imageUrl)}:attached`]);
    });
  },
);
