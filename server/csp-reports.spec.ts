import { describe, expect, it } from 'vitest';
import { buildTestApp, type TestApp } from './testing/test-app.js';

const report = (fields: Record<string, unknown>) => ({
  'csp-report': {
    'document-uri': 'https://recette.example/compte/securite?jeton=secret',
    'effective-directive': 'script-src-elem',
    'blocked-uri': 'https://evil.example/x.js?token=abc',
    ...fields,
  },
});

const send = ({ app }: TestApp, body: string, contentType = 'application/csp-report') =>
  app.request('/api/csp-reports', {
    method: 'POST',
    headers: { 'content-type': contentType, 'x-forwarded-for': '203.0.113.7' },
    body,
  });

describe('POST /api/csp-reports — collecte des violations de la politique de contenu', () => {
  it('journalise la directive et l’origine bloquée, sans chemin, requête ni page d’origine', async () => {
    const testApp = buildTestApp();

    const res = await send(testApp, JSON.stringify(report({})));

    expect(res.status).toBe(204);
    expect(testApp.securityLog.events).toEqual([
      {
        action: 'csp-violation',
        outcome: 'refused',
        directive: 'script-src-elem',
        blocked: 'https://evil.example',
      },
    ]);
  });

  it.each(['inline', 'eval', 'data', 'blob'])(
    'garde le mot-clé « %s » d’une ressource sans origine',
    async (keyword) => {
      const testApp = buildTestApp();

      await send(testApp, JSON.stringify(report({ 'blocked-uri': keyword })));

      expect(testApp.securityLog.events).toEqual([
        {
          action: 'csp-violation',
          outcome: 'refused',
          directive: 'script-src-elem',
          blocked: keyword,
        },
      ]);
    },
  );

  it('range sous « other » une ressource bloquée qui n’est ni une URL ni un mot-clé connu', async () => {
    const testApp = buildTestApp();

    await send(testApp, JSON.stringify(report({ 'blocked-uri': 'texte libre\n{"action":"x"}' })));

    expect(testApp.securityLog.events).toEqual([
      {
        action: 'csp-violation',
        outcome: 'refused',
        directive: 'script-src-elem',
        blocked: 'other',
      },
    ]);
  });

  it.each([
    [
      'une directive qui n’en est pas une',
      JSON.stringify(report({ 'effective-directive': 'a b\n' })),
    ],
    ['une directive démesurée', JSON.stringify(report({ 'effective-directive': 'a'.repeat(65) }))],
    ['un rapport sans enveloppe', JSON.stringify({ 'effective-directive': 'img-src' })],
    ['un corps qui n’est pas du JSON', '<csp-report/>'],
  ])('refuse 400 %s, sans rien journaliser', async (_name, body) => {
    const testApp = buildTestApp();

    const res = await send(testApp, body);

    expect(res.status).toBe(400);
    expect(testApp.securityLog.events).toEqual([]);
  });

  it('refuse 429 au-delà de 30 rapports par minute pour un même visiteur', async () => {
    const testApp = buildTestApp();
    const body = JSON.stringify(report({}));
    for (let sent = 0; sent < 30; sent += 1) {
      expect((await send(testApp, body)).status).toBe(204);
    }

    const res = await send(testApp, body);

    expect(res.status).toBe(429);
    expect(testApp.securityLog.events).toHaveLength(30);
  });
});
