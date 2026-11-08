import { afterEach, assert, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { composeApp } from './compose.js';
import { parseEnv } from './env.js';
import { CookieJar } from './testing/cookies.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';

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

    it('efface les recettes d’un compte supprimé dans l’API assemblée', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const logged = vi.spyOn(console, 'info').mockImplementation(() => undefined);
      const app = composeApp({
        env: parseEnv({}),
        fetch: refusingFetch,
        clientIp: () => '127.0.0.1',
      });
      await postJson(app, '/api/auth/sign-up/email', {
        name: 'Ana',
        email: 'ana@famille.example',
        password,
        callbackURL: '/',
      });
      const link = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(
        logged.mock.calls.map((call) => String(call[0])).join('\n'),
      );
      assert(link, 'aucun lien de vérification journalisé');
      const verified = new URL(link[0]);
      const jar = new CookieJar();
      jar.store(await app.request(verified.pathname + verified.search));
      const created = await postJson(
        app,
        '/api/recipes',
        aCreateRecipeInput({ title: 'Tarte de la famille Ana' }),
        jar.header(),
      );
      assert(created.status === 201, `création refusée (${String(created.status)})`);

      const deleted = await postJson(app, '/api/auth/delete-user', { password }, jar.header());

      expect(deleted.status).toBe(200);
      const titles = z
        .array(z.object({ title: z.string() }))
        .parse(await (await app.request('/api/recipes')).json())
        .map((recipe) => recipe.title);
      expect(titles.filter((title) => title === 'Tarte de la famille Ana')).toEqual([]);
    });
  });
});
