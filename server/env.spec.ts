import * as dotenv from 'dotenv';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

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
      google: undefined,
      resend: undefined,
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

const GOOGLE_CLIENT_ID = 'client-factice.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = 'GOCSPX-secret-factice-0123456789';
const RESEND_API_KEY = 're_cle_factice_0123456789abcdef';
const EMAIL_FROM = 'RecetteFlix <noreply@recette.example>';

const googleEnv = { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET };
const resendEnv = { RESEND_API_KEY, EMAIL_FROM };

const deployed = {
  DATABASE_URL: 'postgresql://u:p@h/db',
  ALLOWED_ORIGINS: 'https://recette.example',
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://recette.example',
  ...googleEnv,
  ...resendEnv,
};

const PRODUCTION = { NODE_ENV: 'production' };
const PREVIEW = { NODE_ENV: 'production', VERCEL_ENV: 'preview' };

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

describe('parseEnv — Google', () => {
  it('transmet la paire d’identifiants Google fournie', () => {
    expect(parseEnv({ ...PRODUCTION, ...deployed }).google).toEqual({
      clientId: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
    });
  });

  it.each(['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'])('exige %s en production', (name) => {
    const raw = {
      ...deployed,
      ...PRODUCTION,
      GOOGLE_CLIENT_ID: undefined,
      GOOGLE_CLIENT_SECRET: undefined,
    };

    expect(() => parseEnv(raw)).toThrow(name);
  });

  it.each([
    ['preview', PREVIEW],
    ['local', {}],
  ])('se passe de Google en %s', (_stage, stageEnv) => {
    const raw = {
      ...deployed,
      ...stageEnv,
      GOOGLE_CLIENT_ID: undefined,
      GOOGLE_CLIENT_SECRET: undefined,
    };

    expect(parseEnv(raw).google).toBeUndefined();
  });

  it('traite une paire Google déclarée vide comme absente en preview', () => {
    const raw = { ...deployed, ...PREVIEW, GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: ' ' };

    expect(parseEnv(raw).google).toBeUndefined();
  });

  describe.each([
    ['local', {}],
    ['preview', PREVIEW],
    ['production', PRODUCTION],
  ])('en %s, paire incomplète', (_stage, stageEnv) => {
    it.each([
      [
        'GOOGLE_CLIENT_SECRET',
        { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET: undefined },
        GOOGLE_CLIENT_ID,
      ],
      [
        'GOOGLE_CLIENT_ID',
        { GOOGLE_CLIENT_ID: undefined, GOOGLE_CLIENT_SECRET },
        GOOGLE_CLIENT_SECRET,
      ],
    ])('lève en citant %s, sans citer la valeur fournie', (missing, pair, provided) => {
      const raw = { ...deployed, ...stageEnv, ...pair };

      expect(() => parseEnv(raw)).toThrow(missing);
      expect(() => parseEnv(raw)).not.toThrow(provided);
    });
  });
});

describe('parseEnv — envoi des emails (Resend)', () => {
  it('transmet la clé et l’expéditeur fournis', () => {
    expect(parseEnv({ ...PRODUCTION, ...deployed }).resend).toEqual({
      apiKey: RESEND_API_KEY,
      from: EMAIL_FROM,
    });
  });

  describe.each([
    ['production', PRODUCTION],
    ['preview', PREVIEW],
  ])('en %s', (_stage, stageEnv) => {
    it.each(['RESEND_API_KEY', 'EMAIL_FROM'])('exige %s', (name) => {
      const raw = { ...deployed, ...stageEnv, [name]: undefined };

      expect(() => parseEnv(raw)).toThrow(name);
    });
  });

  it('accepte en local une configuration Resend complète', () => {
    expect(parseEnv(resendEnv).resend).toEqual({ apiKey: RESEND_API_KEY, from: EMAIL_FROM });
  });

  it('refuse en local une clé Resend sans expéditeur, qui n’enverrait rien', () => {
    expect(() => parseEnv({ RESEND_API_KEY })).toThrow(/EMAIL_FROM/);
  });

  it('ne cite pas la clé Resend quand la configuration est refusée', () => {
    const raw = { ...deployed, ...PRODUCTION, EMAIL_FROM: undefined };

    expect(() => parseEnv(raw)).toThrow(/EMAIL_FROM/);
    expect(() => parseEnv(raw)).not.toThrow(RESEND_API_KEY);
  });

  it.each(['noreply@recette.example', 'RecetteFlix <noreply@recette.example>'])(
    'accepte l’expéditeur %s',
    (from) => {
      expect(parseEnv({ ...resendEnv, EMAIL_FROM: from }).resend?.from).toBe(from);
    },
  );

  it.each([
    'pas-une-adresse',
    'RecetteFlix <pas-une-adresse>',
    'RecetteFlix <noreply@recette.example',
    'RecetteFlix noreply@recette.example',
    'RecetteFlix <noreply@recette.example>\r\nBcc: espion@evil.example',
  ])('refuse l’expéditeur %j', (from) => {
    expect(() => parseEnv({ ...resendEnv, EMAIL_FROM: from })).toThrow(/EMAIL_FROM/);
  });
});

describe('.env.example', () => {
  const example = dotenv.parse(readFileSync('.env.example', 'utf8'));

  it.each([
    'BETTER_AUTH_SECRET',
    'BETTER_AUTH_URL',
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'RESEND_API_KEY',
    'EMAIL_FROM',
  ])('documente %s', (name) => {
    expect(Object.keys(example)).toContain(name);
  });

  it('démarre tel quel en local, sans Google ni Resend', () => {
    const env = parseEnv(example);

    expect(env.stage).toBe('local');
    expect(env.google).toBeUndefined();
    expect(env.resend).toBeUndefined();
  });
});

describe('parseEnv — déploiement Vercel', () => {
  const deployedWithoutOrigins = Object.fromEntries(
    Object.entries(deployed).filter(
      ([name]) => name !== 'BETTER_AUTH_URL' && name !== 'ALLOWED_ORIGINS',
    ),
  );

  it('reconnaît la production Vercel même sans NODE_ENV', () => {
    expect(parseEnv({ ...deployed, VERCEL_ENV: 'production' }).stage).toBe('production');
  });

  it('traite `vercel dev` comme un étage local', () => {
    expect(parseEnv({ VERCEL_ENV: 'development' }).stage).toBe('local');
  });

  it('déduit en preview l’origine publique des URL de déploiement fournies par Vercel', () => {
    const env = parseEnv({
      ...PREVIEW,
      ...deployedWithoutOrigins,
      VERCEL_BRANCH_URL: 'app-recette-git-feat-x.vercel.app',
      VERCEL_URL: 'app-recette-abc123.vercel.app',
    });

    expect(env.betterAuthUrl).toBe('https://app-recette-git-feat-x.vercel.app');
    expect(env.allowedOrigins).toEqual([
      'https://app-recette-git-feat-x.vercel.app',
      'https://app-recette-abc123.vercel.app',
    ]);
  });

  it('garde en preview les origines déclarées explicitement', () => {
    const env = parseEnv({
      ...PREVIEW,
      ...deployed,
      VERCEL_BRANCH_URL: 'app-recette-git-feat-x.vercel.app',
      VERCEL_URL: 'app-recette-abc123.vercel.app',
    });

    expect(env.betterAuthUrl).toBe('https://recette.example');
    expect(env.allowedOrigins).toEqual(['https://recette.example']);
  });

  it('exige en preview une origine quand Vercel n’en fournit aucune', () => {
    expect(() => parseEnv({ ...PREVIEW, ...deployedWithoutOrigins })).toThrow(/BETTER_AUTH_URL/);
  });

  it('ne déduit jamais l’origine de production des URL de déploiement', () => {
    expect(() =>
      parseEnv({
        ...PRODUCTION,
        ...deployedWithoutOrigins,
        VERCEL_URL: 'app-recette-abc123.vercel.app',
      }),
    ).toThrow(/BETTER_AUTH_URL/);
  });
});
