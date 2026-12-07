import { afterEach, describe, expect, it, vi } from 'vitest';
import { redactAccessLogLine } from './access-log.js';
import { buildTestApp } from './testing/test-app.js';

describe('redactAccessLogLine', () => {
  it('retire la chaîne de requête d’une ligne d’entrée', () => {
    expect(redactAccessLogLine('<-- GET /api/admin/accounts?q=ana%40famille.example')).toBe(
      '<-- GET /api/admin/accounts',
    );
  });

  it('garde le statut et la durée d’une ligne de sortie', () => {
    expect(redactAccessLogLine('--> GET /api/auth/verify-email?token=jeton-secret 302 12ms')).toBe(
      '--> GET /api/auth/verify-email 302 12ms',
    );
  });

  it('masque le jeton porté par le chemin du lien de réinitialisation', () => {
    expect(
      redactAccessLogLine('<-- GET /api/auth/reset-password/jeton-secret?callbackURL=%2F'),
    ).toBe('<-- GET /api/auth/reset-password/[masqué]');
  });

  it('laisse intacte une ligne sans rien de sensible', () => {
    expect(redactAccessLogLine('--> POST /api/auth/reset-password 200 3ms')).toBe(
      '--> POST /api/auth/reset-password 200 3ms',
    );
  });
});

describe('Journal d’accès de l’application', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('n’écrit ni jeton de lien ni terme de recherche sur la sortie standard', async () => {
    const printed: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => {
      printed.push(parts.join(' '));
    });
    const { app } = buildTestApp();

    await app.request('/api/auth/reset-password/jeton-secret?callbackURL=%2Freinitialiser');
    await app.request('/api/auth/verify-email?token=jeton-de-verification');
    await app.request('/api/recipes?q=terme-cherche');

    const output = printed.join('\n');
    expect(output).toContain('/api/auth/reset-password/[masqué]');
    expect(output).not.toContain('jeton-secret');
    expect(output).not.toContain('jeton-de-verification');
    expect(output).not.toContain('terme-cherche');
    expect(output).not.toContain('callbackURL');
  });
});
