import { eq } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import * as schema from '../db/schema.js';
import { anAdminUser, openAdminSession, type AdminScene } from '../testing/admin.js';
import { adminRecipePath, hideRecipe, moderationScene } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { browserRequest, openSession, type TestSession } from '../testing/session.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput, anUploadId, photoBytes } from '../testing/upload-builder.js';

const NOW = Date.UTC(2026, 10, 13, 10, 0, 0);
const NOW_ISO = '2026-11-13T10:00:00.000Z';
const EXTERNAL = 'https://cdn.example.org/tarte.jpg';

const [demoRecipe] = INITIAL_RECIPES;
assert(demoRecipe, 'au moins une recette de démonstration');
const demo = demoRecipe.id;

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const CreatedSchema = z.object({ id: z.string().min(1) });

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

describe('Modifier une recette de démonstration (admin)', () => {
  let scene: AdminScene;
  let photos: ReturnType<typeof withPhotos>;
  let admin: TestSession;
  let ana: TestSession;
  let anas: string;

  const edit = (session: TestSession, id: string, body: unknown) =>
    session.request(adminRecipePath(id), jsonRequest('PUT', body));

  const storedRowOf = async (id: string) => {
    const rows = await scene.db
      .select({
        ownerId: schema.recipes.ownerId,
        title: schema.recipes.title,
        imageUrl: schema.recipes.imageUrl,
      })
      .from(schema.recipes)
      .where(eq(schema.recipes.id, id));
    return rows;
  };

  const editEvents = () =>
    scene.securityLog.events.filter((event) => event.action.endsWith('-edit'));

  beforeEach(async () => {
    const clock = { now: () => NOW };
    photos = withPhotos({ clock });
    scene = await moderationScene(clock, { photos: photos.photos });
    admin = await openAdminSession(scene, anAdminUser());
    ana = await openSession(scene);
    const published = await ana.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ title: 'Clafoutis aux cerises' })),
    );
    assert(published.status === 201, `publication refusée (${String(published.status)})`);
    anas = CreatedSchema.parse(await published.json()).id;
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('modifie une recette de démonstration, qui reste sans propriétaire', async () => {
    const res = await edit(admin, demo, { title: 'Tarte revisitée' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: demo,
      title: 'Tarte revisitée',
      category: demoRecipe.category,
      imageUrl: demoRecipe.imageUrl,
      canEdit: false,
      hiddenAt: null,
    });
    expect(await storedRowOf(demo)).toEqual([
      { ownerId: null, title: 'Tarte revisitée', imageUrl: demoRecipe.imageUrl },
    ]);
    expect(await (await ana.request(`/api/recipes/${demo}`)).json()).toMatchObject({
      title: 'Tarte revisitée',
      canEdit: false,
    });
    expect(
      await problemOf(
        await ana.request(`/api/recipes/${demo}`, jsonRequest('PUT', { title: 'Détournée' })),
      ),
    ).toMatchObject(aProblem(403));
  });

  it('modifie une recette de démonstration masquée, qui reste masquée', async () => {
    await hideRecipe(admin, demo);

    const res = await edit(admin, demo, { title: 'Tarte revisitée' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: demo,
      title: 'Tarte revisitée',
      hiddenAt: NOW_ISO,
    });
    expect(await problemOf(await scene.app.request(`/api/recipes/${demo}`))).toMatchObject(
      aProblem(404),
    );
  });

  it('refuse 403 OWNED_RECIPE la recette d’un membre, sans la modifier', async () => {
    const res = await edit(admin, anas, { title: 'Réécrite' });

    expect(await problemOf(res)).toMatchObject({
      status: 403,
      problemJson: true,
      body: {
        status: 403,
        code: 'OWNED_RECIPE',
        title: 'Recette d’un membre : seul son auteur la modifie',
      },
    });
    expect(await storedRowOf(anas)).toEqual([
      {
        ownerId: ana.userId,
        title: 'Clafoutis aux cerises',
        imageUrl: aCreateRecipeInput().imageUrl,
      },
    ]);
  });

  it.each([
    { cas: 'la photo hébergée d’une recette d’Ana', hosted: 'ana', url: '' },
    {
      cas: 'une adresse de photo hébergée sans envoi',
      hosted: 'adresse',
      url: `${TEST_PHOTOS_BASE_URL}/recipes/${anUploadId(9)}.webp`,
    },
    {
      cas: 'un envoi temporaire sous la base des photos',
      hosted: 'adresse',
      url: `${TEST_PHOTOS_BASE_URL}/tmp/${anUploadId(9)}`,
    },
    {
      cas: 'une adresse de photo sous la base des photos avec paramètres',
      hosted: 'adresse',
      url: `${TEST_PHOTOS_BASE_URL}/recipes/${anUploadId(9)}.webp?w=800`,
    },
  ] as const)(
    'refuse 422 HOSTED_PHOTO_UNSUPPORTED pour $cas, sans toucher au stockage',
    async ({ hosted, url }) => {
      let imageUrl: string = url;
      if (hosted === 'ana') {
        const bytes = photoBytes('webp');
        const ticketRes = await ana.request(
          '/api/uploads',
          jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
        );
        const ticket = UploadTicketSchema.parse(await ticketRes.json());
        assert(photos.storage.receiveBrowserPut(ticket, bytes) === 'stored', 'photo non reçue');
        const published = await ana.request(
          '/api/recipes',
          jsonRequest('POST', aCreateRecipeInput({ imageUrl: ticket.publicUrl })),
        );
        assert(published.status === 201, `publication refusée (${String(published.status)})`);
        imageUrl = ticket.publicUrl;
      }
      const keysBefore = photos.storage.keys;
      const operationsBefore = photos.storage.operations.length;

      const res = await edit(admin, demo, { title: 'Tarte revisitée', imageUrl });

      expect(await problemOf(res)).toMatchObject({
        status: 422,
        problemJson: true,
        body: { status: 422, code: 'HOSTED_PHOTO_UNSUPPORTED' },
      });
      expect(await storedRowOf(demo)).toEqual([
        { ownerId: null, title: demoRecipe.title, imageUrl: demoRecipe.imageUrl },
      ]);
      expect(photos.storage.operations.slice(operationsBefore)).toEqual([]);
      expect(photos.storage.keys).toEqual(keysBefore);
    },
  );

  it('accepte une adresse de photo externe', async () => {
    const res = await edit(admin, demo, { imageUrl: EXTERNAL });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: demo, imageUrl: EXTERNAL });
    expect(await storedRowOf(demo)).toEqual([
      { ownerId: null, title: demoRecipe.title, imageUrl: EXTERNAL },
    ]);
  });

  it('refuse 400 un corps invalide, sans rien modifier', async () => {
    const res = await edit(admin, demo, { title: 'x' });

    expect(await problemOf(res)).toMatchObject(aProblem(400));
    expect(await storedRowOf(demo)).toEqual([
      { ownerId: null, title: demoRecipe.title, imageUrl: demoRecipe.imageUrl },
    ]);
  });

  it('refuse 401 sans session et 403 à un compte user avant toute validation', async () => {
    const anonymous = await scene.app.request(
      adminRecipePath(demo),
      browserRequest(jsonRequest('PUT', { title: 'Tarte revisitée' })),
    );
    const invalidByUser = await edit(ana, demo, { title: 'x' });
    const ownByUser = await edit(ana, anas, { title: 'Clafoutis revisité' });

    expect(await problemOf(anonymous)).toMatchObject(aProblem(401));
    const roleRefusal = {
      status: 403,
      problemJson: true,
      body: { status: 403, title: 'Action réservée à l’administration' },
    };
    expect(await problemOf(invalidByUser)).toMatchObject(roleRefusal);
    expect(await problemOf(ownByUser)).toMatchObject(roleRefusal);
    expect(await storedRowOf(demo)).toEqual([
      { ownerId: null, title: demoRecipe.title, imageUrl: demoRecipe.imageUrl },
    ]);
  });

  it('répond 404 pour une recette inconnue, refus journalisé', async () => {
    const res = await edit(admin, 'inconnue', { title: 'Tarte revisitée' });

    expect(await problemOf(res)).toMatchObject(aProblem(404));
    expect(editEvents()).toEqual([
      {
        action: 'admin-recipe-edit',
        outcome: 'refused',
        actorId: admin.userId,
        contentId: 'inconnue',
        at: NOW_ISO,
      },
    ]);
  });

  it('journalise la modification et le refus sur la recette d’un membre, sans titre', async () => {
    expect((await edit(admin, demo, { title: 'Tarte revisitée' })).status).toBe(200);
    expect((await edit(admin, anas, { title: 'Réécrite' })).status).toBe(403);

    expect(editEvents()).toEqual([
      {
        action: 'admin-recipe-edit',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: demo,
        at: NOW_ISO,
      },
      {
        action: 'admin-recipe-edit',
        outcome: 'refused',
        actorId: admin.userId,
        contentId: anas,
        at: NOW_ISO,
      },
    ]);
  });
});
