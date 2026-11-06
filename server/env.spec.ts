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
