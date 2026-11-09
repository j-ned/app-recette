import { beforeEach, describe, expect, it } from 'vitest';
import {
  UploadAvailabilitySchema,
  UploadTicketSchema,
} from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import { presignedUrlOf } from '../testing/in-memory-image-storage.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';
import { TEST_PHOTOS_BASE_URL, withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput } from '../testing/upload-builder.js';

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
