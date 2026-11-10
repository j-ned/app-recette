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

  it.each([
    ['/photos', '/api?__photo=recipes%2Fphoto.webp', '/photos/recipes/photo.webp'],
    ['/api', '/api?__path=recipes%2F42', '/api/recipes/42'],
  ])('rattache chaque réécriture à sa racine %s', (_root, rewritten, original) => {
    const request = restoreApiPath(new Request(`${ORIGIN}${rewritten}`));

    expect(new URL(request.url).pathname).toBe(original);
  });

  it.each([
    ['__path puis __photo', '/api?__path=recipes&__photo=recipes%2Fphoto.webp'],
    ['__photo puis __path', '/api?__photo=recipes%2Fphoto.webp&__path=recipes'],
    ['__photo puis __path, chemins sûrs encodés', '/api?__photo=avatars%2Fa.jpg&__path=me%2Fimage'],
  ])('ramène à /api une requête qui porte les deux réécritures (%s)', (_cas, rewritten) => {
    const request = restoreApiPath(new Request(`${ORIGIN}${rewritten}`));

    expect(new URL(request.url).origin).toBe(ORIGIN);
    expect(new URL(request.url).pathname).toBe('/api');
  });

  it('ramène à /api une réécriture de photo vide', () => {
    const request = restoreApiPath(new Request(`${ORIGIN}/api?__photo=`));

    expect(new URL(request.url).pathname).toBe('/api');
  });

  describe.each([
    ['__photo', '/photos', 'api/recipes'],
    ['__path', '/api', 'photos/recipes/photo.webp'],
  ])('réécriture %s : un chemin encodé ne sort jamais de %s', (param, root, elsewhere) => {
    const confinedTo = (pathname: string) => pathname === '/api' || pathname.startsWith(`${root}/`);

    it.each([
      ['%2e%2e encodé deux fois', '%252e%252e'],
      ['%2E%2E encodé deux fois', '%252E%252E'],
      ['.%2e encodé deux fois', '.%252e'],
      ['%2e. encodé deux fois', '%252e.'],
      ['..%2f en un seul segment', '..%252f..'],
    ])('%s', (_case, dotDot) => {
      const request = restoreApiPath(
        new Request(`${ORIGIN}/api?${param}=${dotDot}%2F${elsewhere.replaceAll('/', '%2F')}`),
      );

      expect(new URL(request.url).pathname).toSatisfy(confinedTo);
    });
  });
});
