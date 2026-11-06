import { describe, expect, it } from 'vitest';
import { parseEnv } from './env';

describe('parseEnv', () => {
  it('applique des valeurs par défaut sûres en développement', () => {
    expect(parseEnv({})).toEqual({
      nodeEnv: 'development',
      port: 3000,
      databaseUrl: undefined,
      allowedOrigins: ['http://localhost:4200'],
      trustProxy: false,
      stage: 'local',
      betterAuthSecret: undefined,
      betterAuthUrl: 'http://localhost:4200',
    });
  });

  it('découpe la liste des origines autorisées', () => {
    const env = parseEnv({ ALLOWED_ORIGINS: 'https://a.example, https://b.example' });

    expect(env.allowedOrigins).toEqual(['https://a.example', 'https://b.example']);
  });

  it('exige DATABASE_URL en production', () => {
    expect(() =>
      parseEnv({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://a.example' }),
    ).toThrow(/DATABASE_URL/);
  });

  it('exige ALLOWED_ORIGINS en production', () => {
    expect(() =>
      parseEnv({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@h/db' }),
    ).toThrow(/ALLOWED_ORIGINS/);
  });

  it('refuse un port non numérique', () => {
    expect(() => parseEnv({ PORT: 'abc' })).toThrow(/PORT/);
  });

  it('ne divulgue pas DATABASE_URL dans le message d’erreur', () => {
    expect(() => parseEnv({ DATABASE_URL: 'pas-une-url-secret', PORT: 'abc' })).not.toThrow(
      /secret/,
    );
  });

  it('fait confiance au proxy sur Vercel, sauf désactivation explicite', () => {
    expect(parseEnv({ VERCEL: '1' }).trustProxy).toBe(true);
    expect(parseEnv({ VERCEL: '1', TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(parseEnv({ TRUST_PROXY: 'true' }).trustProxy).toBe(true);
  });
});

const SECRET = 'prod-secret-0123456789abcdef0123456789abcdef';

const deployed = {
  DATABASE_URL: 'postgresql://u:p@h/db',
  ALLOWED_ORIGINS: 'https://recette.example',
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://recette.example',
};

describe('parseEnv — authentification', () => {
  it.each([
    ['local', {}],
    ['production', { NODE_ENV: 'production', ...deployed }],
    ['preview', { NODE_ENV: 'production', VERCEL_ENV: 'preview', ...deployed }],
  ])('dérive l’étage %s', (stage, raw) => {
    expect(parseEnv(raw).stage).toBe(stage);
  });

  it('transmet le secret et l’URL publique d’auth fournis', () => {
    const env = parseEnv({ NODE_ENV: 'production', ...deployed });

    expect(env.betterAuthSecret).toBe(SECRET);
    expect(env.betterAuthUrl).toBe('https://recette.example');
  });

  describe.each([
    ['production', { NODE_ENV: 'production' }],
    ['preview', { NODE_ENV: 'production', VERCEL_ENV: 'preview' }],
  ])('en %s', (_stage, stageEnv) => {
    it.each(['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'])('exige %s', (name) => {
      const raw = { ...deployed, ...stageEnv, [name]: undefined };

      expect(() => parseEnv(raw)).toThrow(name);
    });
  });

  it('refuse un secret de moins de 32 caractères sans le citer', () => {
    const shortSecret = 'trop-court-secret-1234';

    expect(() => parseEnv({ BETTER_AUTH_SECRET: shortSecret })).toThrow(/BETTER_AUTH_SECRET/);
    expect(() => parseEnv({ BETTER_AUTH_SECRET: shortSecret })).not.toThrow(shortSecret);
  });

  it('refuse une URL d’auth invalide', () => {
    expect(() => parseEnv({ BETTER_AUTH_URL: 'pas-une-url' })).toThrow(/BETTER_AUTH_URL/);
  });
});
