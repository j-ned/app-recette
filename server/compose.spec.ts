import { describe, expect, it } from 'vitest';
import { composeApp } from './compose.js';
import { parseEnv } from './env.js';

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
});
