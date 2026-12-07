import { assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { aTestUser, openSession, type TestSession } from './testing/session.js';
import { buildTestApp, type TestApp } from './testing/test-app.js';

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const ACCOUNT_WRITES_PER_MINUTE = 120;
const clock = { now: () => Date.UTC(2026, 10, 6, 12, 0, 30) };
/** Une adresse par requête : aucune limite par IP n'est atteinte. */
const ipNumber = (n: number) =>
  `198.51.${String(100 + Math.floor(n / 250))}.${String((n % 250) + 1)}`;

const addFavoriteFrom = (session: TestSession, n: number) =>
  session.request(`/api/me/favorites/${demo}`, {
    method: 'PUT',
    headers: { 'x-forwarded-for': ipNumber(n) },
  });

describe('Limite d’écritures par compte', () => {
  let testApp: TestApp;
  let ana: TestSession;

  beforeEach(async () => {
    testApp = buildTestApp({ clock });
    ana = await openSession(testApp);
  });

  const exhaust = async () => {
    const statuses = new Set<number>();
    for (let n = 0; n < ACCOUNT_WRITES_PER_MINUTE; n++) {
      statuses.add((await addFavoriteFrom(ana, n)).status);
    }
    return [...statuses];
  };

  it('répond 429 avec Retry-After à la 121ᵉ écriture d’un compte dans la minute, même depuis 121 adresses', async () => {
    const accepted = await exhaust();

    const refused = await addFavoriteFrom(ana, ACCOUNT_WRITES_PER_MINUTE);

    expect(accepted).toEqual([204]);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('content-type')).toContain('application/problem+json');
    expect(refused.headers.get('retry-after')).toBe('30');
  });

  it('laisse lire le compte limité et écrire un autre compte', async () => {
    await exhaust();
    const bob = await openSession(
      testApp,
      aTestUser({ name: 'Bob', email: 'bob@famille.example' }),
    );

    const read = await ana.request('/api/me/favorites', {
      headers: { 'x-forwarded-for': ipNumber(900) },
    });
    const otherWrite = await addFavoriteFrom(bob, 901);

    expect(read.status).toBe(200);
    expect(otherWrite.status).toBe(204);
  });

  it('borne aussi les essais de mot de passe d’une session ouverte', async () => {
    await exhaust();

    const res = await ana.request('/api/auth/change-password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ipNumber(902) },
      body: JSON.stringify({
        currentPassword: 'un-essai-de-plus',
        newPassword: 'peu-importe-12345',
      }),
    });

    expect(res.status).toBe(429);
  });
});
