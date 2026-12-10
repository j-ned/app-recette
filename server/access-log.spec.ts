import { afterEach, describe, expect, it, vi } from 'vitest';
import { redactedPath } from './access-log.js';
import { buildTestApp } from './testing/test-app.js';

describe('redactedPath', () => {
  it('retire la chaîne de requête', () => {
    expect(redactedPath('/api/admin/accounts?q=ana%40famille.example')).toBe('/api/admin/accounts');
  });

  it('retire le jeton d’un lien de vérification', () => {
    expect(redactedPath('/api/auth/verify-email?token=jeton-secret')).toBe(
      '/api/auth/verify-email',
    );
  });

  it('masque le jeton porté par le chemin du lien de réinitialisation', () => {
    expect(redactedPath('/api/auth/reset-password/jeton-secret?callbackURL=%2F')).toBe(
      '/api/auth/reset-password/[masqué]',
    );
  });

  it('laisse intact un chemin sans rien de sensible', () => {
    expect(redactedPath('/api/auth/reset-password')).toBe('/api/auth/reset-password');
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
