import { fileURLToPath } from 'node:url';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { CommentPageSchema } from '../src/app/core/models/recipe-comment.model.js';
import { VoteTallySchema } from '../src/app/core/models/recipe-vote.model.js';
import { composeApp, type ComposeOptions } from './compose.js';
import { parseEnv } from './env.js';
import { CookieJar } from './testing/cookies.js';
import { aCommentInput } from './testing/comment-builder.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { totpCodeFor } from './testing/totp.js';

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const refusingFetch: typeof fetch = () => Promise.reject(new Error('réseau interdit en test'));

describe('composeApp', () => {
  it('assemble une API servie en local sur les stores mémoire', async () => {
    const app = composeApp({
      env: parseEnv({}),
      fetch: refusingFetch,
      clientIp: () => '127.0.0.1',
    });

    const health = await app.request('/api/health');
    const recipes = await app.request('/api/recipes');

    expect(health.status).toBe(200);
    expect(recipes.status).toBe(200);
    expect(await recipes.json()).toEqual(
      expect.arrayContaining([expect.objectContaining({ canEdit: false })]),
    );
  });

  it('protège les écritures de l’API assemblée', async () => {
    const app = composeApp({
      env: parseEnv({}),
      fetch: refusingFetch,
      clientIp: () => '127.0.0.1',
    });

    const res = await app.request('/api/recipes', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:4200' },
      body: '{}',
    });

    expect(res.status).toBe(401);
  });

  describe('suppression de compte', () => {
    const LOCAL_ORIGIN = 'http://localhost:4200';
    const password = 'correct-horse-battery';

    afterEach(() => {
      vi.restoreAllMocks();
    });

    const postJson = (
      app: ReturnType<typeof composeApp>,
      path: string,
      body: unknown,
      cookie = '',
    ) =>
      app.request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: LOCAL_ORIGIN, cookie },
        body: JSON.stringify(body),
      });

    it('efface les recettes, les commentaires et les votes d’un compte supprimé dans l’API assemblée', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const logged = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const app = composeApp({
        env: parseEnv({}),
        fetch: refusingFetch,
        clientIp: () => '127.0.0.1',
      });
      const jar = new CookieJar();
      jar.store(
        await postJson(app, '/api/auth/sign-up/email', {
          name: 'Ana',
          email: 'ana@famille.example',
          password,
          callbackURL: '/',
        }),
      );
      const link = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(
        logged.mock.calls.map((call) => String(call[0])).join('\n'),
      );
      assert(link, 'aucun lien de vérification journalisé');
      const verified = new URL(link[0]);
      jar.store(
        await app.request(verified.pathname + verified.search, {
          headers: { cookie: jar.header() },
        }),
      );
      const created = await postJson(
        app,
        '/api/recipes',
        aCreateRecipeInput({ title: 'Tarte de la famille Ana' }),
        jar.header(),
      );
      assert(created.status === 201, `création refusée (${String(created.status)})`);
      const commented = await postJson(
        app,
        `/api/recipes/${demo}/comments`,
        aCommentInput(),
        jar.header(),
      );
      assert(commented.status === 201, `commentaire refusé (${String(commented.status)})`);
      const voted = await app.request(`/api/recipes/${demo}/vote`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', origin: LOCAL_ORIGIN, cookie: jar.header() },
        body: JSON.stringify({ value: 1 }),
      });
      assert(voted.status === 200, `vote refusé (${String(voted.status)})`);

      const deleted = await postJson(app, '/api/auth/delete-user', { password }, jar.header());

      expect(deleted.status).toBe(200);
      const titles = z
        .array(z.object({ title: z.string() }))
        .parse(await (await app.request('/api/recipes')).json())
        .map((recipe) => recipe.title);
      expect(titles.filter((title) => title === 'Tarte de la famille Ana')).toEqual([]);
      const comments = CommentPageSchema.parse(
        await (await app.request(`/api/recipes/${demo}/comments`)).json(),
      );
      expect(comments.items).toEqual([]);
      expect(
        VoteTallySchema.parse(await (await app.request(`/api/recipes/${demo}/votes`)).json()),
      ).toEqual({ up: 0, down: 0, mine: null, rating: { kind: 'new' } });
    });

    it('journalise la suppression en une ligne JSON sans donnée personnelle sur la sortie d’information', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const logged = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const app = composeApp({
        env: parseEnv({}),
        fetch: refusingFetch,
        clientIp: () => '127.0.0.1',
      });
      const jar = new CookieJar();
      jar.store(
        await postJson(app, '/api/auth/sign-up/email', {
          name: 'Ana',
          email: 'ana@famille.example',
          password,
          callbackURL: '/',
        }),
      );
      const link = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(
        logged.mock.calls.map((call) => String(call[0])).join('\n'),
      );
      assert(link, 'aucun lien de vérification journalisé');
      const verified = new URL(link[0]);
      jar.store(
        await app.request(verified.pathname + verified.search, {
          headers: { cookie: jar.header() },
        }),
      );
      const session = z
        .object({ user: z.object({ id: z.string() }) })
        .parse(
          await (
            await app.request('/api/auth/get-session', { headers: { cookie: jar.header() } })
          ).json(),
        );
      const before = logged.mock.calls.length;

      const deleted = await postJson(app, '/api/auth/delete-user', { password }, jar.header());

      expect(deleted.status).toBe(200);
      const lines: readonly unknown[][] = logged.mock.calls.slice(before);
      expect(lines).toHaveLength(1);
      const [line] = lines;
      assert(line, 'aucune ligne journalisée');
      expect(line).toHaveLength(1);
      const [entry] = line;
      assert(typeof entry === 'string', 'ligne non textuelle');
      expect(entry).not.toContain('\n');
      expect(JSON.parse(entry)).toStrictEqual({
        action: 'account-delete',
        outcome: 'succeeded',
        userId: session.user.id,
      });
    });

    it('journalise sous l’identifiant du compte le refus d’un lien magique pour un compte protégé par la 2FA', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const logged = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const app = composeApp({
        env: parseEnv({}),
        fetch: refusingFetch,
        clientIp: () => '127.0.0.1',
      });
      const linkFor = (path: string) => {
        const match = new RegExp(`https?://\\S+/api/auth/${path}\\?\\S+`).exec(
          logged.mock.calls.map((call) => String(call[0])).join('\n'),
        );
        assert(match, `aucun lien ${path} journalisé`);
        const url = new URL(match[0]);
        return url.pathname + url.search;
      };
      const jar = new CookieJar();
      jar.store(
        await postJson(app, '/api/auth/sign-up/email', {
          name: 'Ana',
          email: 'ana@famille.example',
          password,
          callbackURL: '/',
        }),
      );
      jar.store(await app.request(linkFor('verify-email'), { headers: { cookie: jar.header() } }));
      const session = z
        .object({ user: z.object({ id: z.string() }) })
        .parse(
          await (
            await app.request('/api/auth/get-session', { headers: { cookie: jar.header() } })
          ).json(),
        );
      const enabled = await postJson(
        app,
        '/api/auth/two-factor/enable',
        { password },
        jar.header(),
      );
      jar.store(enabled);
      const { totpURI } = z.object({ totpURI: z.string() }).parse(await enabled.json());
      jar.store(
        await postJson(
          app,
          '/api/auth/two-factor/verify-totp',
          { code: totpCodeFor(totpURI) },
          jar.header(),
        ),
      );
      await postJson(app, '/api/auth/sign-in/magic-link', {
        email: 'ana@famille.example',
        callbackURL: '/',
      });
      const magicLink = linkFor('magic-link/verify');
      const before = logged.mock.calls.length;

      const res = await app.request(magicLink);

      expect(res.status).toBe(302);
      const lines: readonly unknown[][] = logged.mock.calls.slice(before);
      expect(lines.map((line) => JSON.parse(String(line[0])) as unknown)).toStrictEqual([
        { action: 'passwordless-sign-in', outcome: 'refused', userId: session.user.id },
      ]);
    });
  });
});

describe('composeApp — IP client derrière le tunnel Cloudflare', () => {
  const TUNNEL_CONNECTOR = '172.18.0.5';
  const signInFrom = (app: ReturnType<typeof composeApp>, visitor: string) =>
    app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost:4200',
        'cf-connecting-ip': visitor,
        'x-forwarded-for': TUNNEL_CONNECTOR,
      },
      body: JSON.stringify({ email: 'inconnu@famille.example', password: 'mauvais-mot-de-passe' }),
    });

  // Fenêtre fixe d'une minute : 11 essais qui chevaucheraient un changement de minute repartiraient
  // de zéro. L'horloge est figée en fin de minute, là où l'ancien test échouait en CI.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-06T10:00:59.800Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('compte les tentatives de connexion par visiteur, pas par connecteur du tunnel', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const app = composeApp({
      env: parseEnv({ TRUST_PROXY: 'true', CLIENT_IP_HEADER: 'cf-connecting-ip' }),
      fetch: refusingFetch,
      clientIp: () => TUNNEL_CONNECTOR,
    });
    const attempts = [];
    for (let n = 0; n < 11; n++) attempts.push((await signInFrom(app, '203.0.113.7')).status);

    const other = await signInFrom(app, '198.51.100.4');

    expect(attempts.at(-1)).toBe(429);
    expect(other.status).not.toBe(429);
  });

  it('refuse 400 une connexion arrivée sans passer par le tunnel, et garde la sonde de santé ouverte', async () => {
    const app = composeApp({
      env: parseEnv({ TRUST_PROXY: 'true', CLIENT_IP_HEADER: 'cf-connecting-ip' }),
      fetch: refusingFetch,
      clientIp: () => TUNNEL_CONNECTOR,
    });

    const direct = await app.request('/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost:4200' },
      body: JSON.stringify({ email: 'inconnu@famille.example', password: 'mauvais-mot-de-passe' }),
    });
    const health = await app.request('/api/health');

    expect(direct.status).toBe(400);
    expect(health.status).toBe(200);
  });
});

describe('composeApp — photos sur R2', () => {
  const LOCAL_ORIGIN = 'http://localhost:4200';
  const ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
  const r2Env = {
    S3_ENDPOINT: `https://${ACCOUNT_ID}.eu.r2.cloudflarestorage.com`,
    S3_ACCESS_KEY_ID: 'AKIDEXAMPLE0123',
    S3_SECRET_ACCESS_KEY: 'secret-s3-factice-0123456789abcdef',
    S3_BUCKET: 'recetteflix-photos',
    S3_PUBLIC_BASE_URL: 'https://recetteflix.nedellec-julien.fr/photos',
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function signedIn(
    raw: Record<string, string>,
    r2: typeof fetch = refusingFetch,
    importWorker: Pick<ComposeOptions, 'importWorkerPath'> = {},
  ) {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const logged = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const fetch = vi.fn(r2);
    const app = composeApp({
      env: parseEnv(raw),
      fetch,
      clientIp: () => '127.0.0.1',
      ...importWorker,
    });
    const jar = new CookieJar();
    jar.store(
      await app.request('/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: LOCAL_ORIGIN },
        body: JSON.stringify({
          name: 'Ana',
          email: 'ana@famille.example',
          password: 'correct-horse-battery',
          callbackURL: '/',
        }),
      }),
    );
    const link = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(
      logged.mock.calls.map((call) => String(call[0])).join('\n'),
    );
    assert(link, 'aucun lien de vérification journalisé');
    const verified = new URL(link[0]);
    jar.store(
      await app.request(verified.pathname + verified.search, { headers: { cookie: jar.header() } }),
    );
    const request = (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set('origin', LOCAL_ORIGIN);
      headers.set('cookie', jar.header());
      return app.request(path, { ...init, headers });
    };
    return { request, fetch };
  }

  it("confie l'import d'URL au processus d'import quand le serveur en a un", async () => {
    const importWorkerPath = fileURLToPath(
      new URL('./testing/import-workers/fake-worker.mjs', import.meta.url),
    );
    const { request } = await signedIn({}, refusingFetch, { importWorkerPath });

    const imported = await request('/api/recipes/import-url', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://essai.invalid/recette' }),
    });
    const refused = await request('/api/recipes/import-url', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://essai.invalid/refus' }),
    });

    expect(imported.status).toBe(200);
    expect(await imported.json()).toMatchObject({ title: 'Tarte aux pommes' });
    expect(refused.status).toBe(422);
    expect(await refused.json()).toMatchObject({ detail: 'Adresse de destination non autorisée' });
  });

  it('signe en local, sans réseau, une autorisation d’envoi vers le bucket R2 configuré', async () => {
    const { request, fetch } = await signedIn(r2Env);

    const res = await request('/api/uploads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose: 'recipe', contentType: 'image/webp', size: 245_760 }),
    });

    expect(res.status).toBe(201);
    const ticket = z
      .object({ id: z.uuid(), uploadUrl: z.url(), publicUrl: z.url() })
      .parse(await res.json());
    const uploadUrl = new URL(ticket.uploadUrl);
    expect(uploadUrl.origin + uploadUrl.pathname).toBe(
      `https://${ACCOUNT_ID}.eu.r2.cloudflarestorage.com/recetteflix-photos/tmp/${ticket.id}`,
    );
    expect(uploadUrl.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(ticket.publicUrl).toBe(
      `https://recetteflix.nedellec-julien.fr/photos/recipes/${ticket.id}.webp`,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('efface sur R2 l’envoi en attente d’un compte supprimé dans l’API assemblée', async () => {
    const answeringDeletes: typeof globalThis.fetch = (input, init) =>
      input instanceof Request && input.method === 'DELETE'
        ? Promise.resolve(new Response(null, { status: 204 }))
        : refusingFetch(input, init);
    const { request, fetch } = await signedIn(r2Env, answeringDeletes);
    const issued = await request('/api/uploads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ purpose: 'recipe', contentType: 'image/webp', size: 245_760 }),
    });
    const ticket = z.object({ id: z.uuid() }).parse(await issued.json());

    const deleted = await request('/api/auth/delete-user', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'correct-horse-battery' }),
    });

    expect(deleted.status).toBe(200);
    expect(
      fetch.mock.calls.map(([input]) =>
        input instanceof Request ? `${input.method} ${input.url}` : String(input),
      ),
    ).toEqual([
      `DELETE https://${ACCOUNT_ID}.eu.r2.cloudflarestorage.com/recetteflix-photos/tmp/${ticket.id}`,
    ]);
  });

  it.each([
    ['avec', r2Env, true],
    ['sans', {}, false],
  ])('annonce sans session l’envoi de photo %s R2 configuré', async (_case, raw, enabled) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const app = composeApp({
      env: parseEnv(raw),
      fetch: refusingFetch,
      clientIp: () => '127.0.0.1',
    });

    const res = await app.request('/api/uploads/availability');

    expect(await res.json()).toEqual({ enabled });
  });
});
