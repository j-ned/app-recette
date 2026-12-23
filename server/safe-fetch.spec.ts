import { createServer, type Server } from 'node:http';
import { afterAll, assert, beforeAll, describe, expect, it } from 'vitest';
import { fetchPublicHtml, isPublicAddress, UnsafeUrlError } from './safe-fetch.js';

describe('isPublicAddress', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.5',
    '172.16.0.1',
    '192.168.1.10',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:169.254.169.254',
    '192.88.99.1',
    // Formes IPv6 qui transportent une adresse IPv4 interne (compatible, 6to4, NAT64 local, Teredo).
    '::127.0.0.1',
    '::10.0.0.1',
    '2002:a00:1::',
    '64:ff9b::a00:1',
    '64:ff9b:1::a00:1',
    '2001:0:1::1',
    // Plages IPv6 hors de l'espace public alloué.
    'fec0::1',
    '100::1',
    '2001:db8::1',
    '3fff::1',
    '4000::1',
    'ff02::1',
  ])('refuse l’adresse non publique %s', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  it.each(['93.184.216.34', '151.101.1.69', '2606:4700::6810:84e5', '2001:4860:4860::8888'])(
    'accepte l’adresse publique %s',
    (ip) => {
      expect(isPublicAddress(ip)).toBe(true);
    },
  );

  it('refuse ce qui n’est pas une adresse IP', () => {
    expect(isPublicAddress('pas-une-ip')).toBe(false);
  });
});

describe('fetchPublicHtml', () => {
  let server: Server;
  let base: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/recette') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<html><title>ok</title></html>');
      } else if (req.url === '/redirige-interne') {
        res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data/' });
        res.end();
      } else if (req.url === '/redirige-ok') {
        res.writeHead(302, { location: '/recette' });
        res.end();
      } else if (req.url === '/boucle') {
        res.writeHead(302, { location: '/boucle' });
        res.end();
      } else if (req.url === '/json') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      } else if (req.url === '/enorme') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('x'.repeat(3 * 1024 * 1024));
      } else if (/^\/refus-\d+$/.test(req.url ?? '')) {
        res.writeHead(Number(req.url?.slice('/refus-'.length)));
        res.end();
      } else if (req.url === '/lent') {
        res.writeHead(200, { 'content-type': 'text/html' });
        // Ne termine jamais : seul le timeout peut conclure.
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    assert(typeof address === 'object' && address !== null);
    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  /** Le serveur de test est local : on autorise le loopback, et seulement lui. */
  const loopbackOnly = { isAllowedAddress: (ip: string) => ip === '127.0.0.1', allowAnyPort: true };

  it('refuse par défaut une cible sur le réseau local', async () => {
    await expect(fetchPublicHtml(`${base}/recette`)).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it('refuse un nom d’hôte qui résout vers une adresse interne', async () => {
    await expect(fetchPublicHtml('http://localhost/recette')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it('refuse un schéma autre que http(s)', async () => {
    await expect(fetchPublicHtml('file:///etc/passwd')).rejects.toBeInstanceOf(UnsafeUrlError);
  });

  it('refuse un port non standard', async () => {
    await expect(fetchPublicHtml('http://example.com:6379/')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it('refuse des identifiants dans l’URL', async () => {
    await expect(fetchPublicHtml('https://user:pass@example.com/')).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it('renvoie le HTML d’une cible autorisée', async () => {
    await expect(fetchPublicHtml(`${base}/recette`, loopbackOnly)).resolves.toContain(
      '<title>ok</title>',
    );
  });

  it('suit une redirection vers une cible autorisée', async () => {
    await expect(fetchPublicHtml(`${base}/redirige-ok`, loopbackOnly)).resolves.toContain('ok');
  });

  it('refuse une redirection vers le service de métadonnées cloud', async () => {
    await expect(fetchPublicHtml(`${base}/redirige-interne`, loopbackOnly)).rejects.toBeInstanceOf(
      UnsafeUrlError,
    );
  });

  it('abandonne après trop de redirections', async () => {
    await expect(fetchPublicHtml(`${base}/boucle`, loopbackOnly)).rejects.toThrow(/redirections/);
  });

  it('refuse une réponse qui n’est pas du HTML', async () => {
    await expect(fetchPublicHtml(`${base}/json`, loopbackOnly)).rejects.toThrow(/HTML/);
  });

  it('refuse une page au-delà de la taille maximale', async () => {
    await expect(fetchPublicHtml(`${base}/enorme`, loopbackOnly)).rejects.toThrow(/volumineuse/);
  });

  it('abandonne une page qui ne répond pas à temps', async () => {
    await expect(
      fetchPublicHtml(`${base}/lent`, { ...loopbackOnly, timeoutMs: 200 }),
    ).rejects.toThrow(/temps/);
  });

  it.each([401, 402, 403, 451])(
    'explique que le site refuse l’import (statut %i)',
    async (status) => {
      await expect(
        fetchPublicHtml(`${base}/refus-${String(status)}`, loopbackOnly),
      ).rejects.toThrow('Ce site n’autorise pas l’import automatique');
    },
  );

  it('signale un statut HTTP en erreur', async () => {
    await expect(fetchPublicHtml(`${base}/absente`, loopbackOnly)).rejects.toThrow(/404/);
  });
});
