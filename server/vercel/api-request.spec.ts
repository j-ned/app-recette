import { describe, expect, it } from 'vitest';
import { restoreApiPath } from './api-request.js';

const ORIGIN = 'https://recette.example';

describe('restoreApiPath', () => {
  it.each([
    ['/api?__path=recipes', '/api/recipes'],
    ['/api?__path=recipes%2F42', '/api/recipes/42'],
    ['/api?__path=auth%2Fsign-in%2Femail', '/api/auth/sign-in/email'],
    ['/api?q=tarte&__path=recipes', '/api/recipes?q=tarte'],
    ['/api?__path=recipes&category=Tendances&q=a%26b', '/api/recipes?category=Tendances&q=a%26b'],
  ])('reconstruit %s en %s', (rewritten, original) => {
    const request = restoreApiPath(new Request(`${ORIGIN}${rewritten}`));

    expect(new URL(request.url).pathname + new URL(request.url).search).toBe(original);
  });

  it('laisse intacte une requête dont le chemin d’origine est déjà conservé', () => {
    const request = restoreApiPath(new Request(`${ORIGIN}/api/recipes?q=tarte`));

    expect(request.url).toBe(`${ORIGIN}/api/recipes?q=tarte`);
  });

  it.each([
    ['un chemin qui remonte', '/api?__path=..%2Fadmin'],
    ['un chemin absolu', '/api?__path=%2F%2Fevil.example'],
    ['un chemin vide', '/api?__path='],
  ])('ramène à /api la requête pour %s', (_cas, rewritten) => {
    const request = restoreApiPath(new Request(`${ORIGIN}${rewritten}`));

    expect(new URL(request.url).origin).toBe(ORIGIN);
    expect(new URL(request.url).pathname).toBe('/api');
  });

  it('conserve la méthode, les en-têtes et le corps', async () => {
    const original = new Request(`${ORIGIN}/api?__path=recipes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: 'rf.session_token=t' },
      body: JSON.stringify({ title: 'Tarte' }),
    });

    const request = restoreApiPath(original);

    expect(request.method).toBe('POST');
    expect(request.headers.get('cookie')).toBe('rf.session_token=t');
    expect(await request.json()).toEqual({ title: 'Tarte' });
  });
});
