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
      clientIpHeader: undefined,
      stage: 'local',
      betterAuthSecret: undefined,
      betterAuthUrl: 'http://localhost:4200',
      google: undefined,
      resend: undefined,
      r2: undefined,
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

  it('ne fait confiance au proxy que sur déclaration explicite', () => {
    expect(parseEnv({}).trustProxy).toBe(false);
    expect(parseEnv({ VERCEL: '1' }).trustProxy).toBe(false);
    expect(parseEnv({ TRUST_PROXY: 'false' }).trustProxy).toBe(false);
    expect(parseEnv({ TRUST_PROXY: 'true' }).trustProxy).toBe(true);
  });

  it('lit l’en-tête d’IP client déclaré, en minuscules', () => {
    expect(parseEnv({ CLIENT_IP_HEADER: 'CF-Connecting-IP' }).clientIpHeader).toBe(
      'cf-connecting-ip',
    );
  });

  it('refuse un nom d’en-tête d’IP client invalide', () => {
    expect(() => parseEnv({ CLIENT_IP_HEADER: 'cf connecting ip' })).toThrow(/CLIENT_IP_HEADER/);
  });
});

const SECRET = 'prod-secret-0123456789abcdef0123456789abcdef';

const GOOGLE_CLIENT_ID = 'client-factice.apps.googleusercontent.com';
const GOOGLE_CLIENT_SECRET = 'GOCSPX-secret-factice-0123456789';
const RESEND_API_KEY = 're_cle_factice_0123456789abcdef';
const EMAIL_FROM = 'RecetteFlix <noreply@recette.example>';

const googleEnv = { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET };
const resendEnv = { RESEND_API_KEY, EMAIL_FROM };

const S3_ENDPOINT = 'https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com';
const S3_SECRET_ACCESS_KEY = 'secret-s3-factice-0123456789abcdef';

const s3Env = {
  S3_ENDPOINT,
  S3_ACCESS_KEY_ID: 'AKIDEXAMPLE0123',
  S3_SECRET_ACCESS_KEY,
  S3_BUCKET: 'recetteflix-photos',
  S3_PUBLIC_BASE_URL: 'https://photos.nedellec-julien.fr',
};

const S3_GROUP = Object.keys(s3Env);

const DATABASE_URL = 'postgresql://u:p@h/db';

const deployedWithoutR2 = {
  DATABASE_URL,
  ALLOWED_ORIGINS: 'https://recette.example',
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://recette.example',
  ...googleEnv,
  ...resendEnv,
};

const deployed = { ...deployedWithoutR2, ...s3Env };

const PRODUCTION = { NODE_ENV: 'production' };
const PREVIEW = { NODE_ENV: 'production', APP_STAGE: 'preview' };

describe('parseEnv — authentification', () => {
  it.each([
    ['local', {}],
    ['production', { NODE_ENV: 'production', ...deployed }],
    ['preview', { NODE_ENV: 'production', APP_STAGE: 'preview', ...deployed }],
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
    ['preview', { NODE_ENV: 'production', APP_STAGE: 'preview' }],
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

  it.each(S3_GROUP)('documente %s sans valeur', (name) => {
    expect(example[name]).toBe('');
  });

  it.each(['R2_ACCOUNT_ID', 'R2_JURISDICTION'])('ne documente plus %s', (name) => {
    expect(readFileSync('.env.example', 'utf8')).not.toContain(name);
  });

  it('démarre tel quel en local, sans Google ni Resend', () => {
    const env = parseEnv(example);

    expect(env.stage).toBe('local');
    expect(env.google).toBeUndefined();
    expect(env.resend).toBeUndefined();
  });
});

describe('parseEnv — étage déclaré', () => {
  it('reconnaît la production déclarée même sans NODE_ENV', () => {
    expect(parseEnv({ ...deployed, APP_STAGE: 'production' }).stage).toBe('production');
  });

  it('garde l’étage local déclaré même avec NODE_ENV=production', () => {
    expect(parseEnv({ NODE_ENV: 'production', APP_STAGE: 'local' }).stage).toBe('local');
  });

  it('refuse un étage inconnu', () => {
    expect(() => parseEnv({ APP_STAGE: 'staging' })).toThrow(/APP_STAGE/);
  });

  it('exige en preview les origines publiques, que plus aucun hébergeur ne déduit', () => {
    const withoutOrigins = Object.fromEntries(
      Object.entries(deployed).filter(
        ([name]) => name !== 'BETTER_AUTH_URL' && name !== 'ALLOWED_ORIGINS',
      ),
    );

    expect(() =>
      parseEnv({ ...PREVIEW, ...withoutOrigins, VERCEL_URL: 'app-recette-abc123.vercel.app' }),
    ).toThrow(/BETTER_AUTH_URL/);
  });
});

function refusalOf(raw: Record<string, string | undefined>): string {
  try {
    parseEnv(raw);
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw error;
  }
  return expect.unreachable('configuration acceptée');
}

describe('parseEnv — photos sur stockage S3', () => {
  it('transmet le groupe S3 complet avec le point d’accès tel que déclaré', () => {
    expect(parseEnv(s3Env).r2).toEqual({
      accessKeyId: 'AKIDEXAMPLE0123',
      secretAccessKey: S3_SECRET_ACCESS_KEY,
      bucket: 'recetteflix-photos',
      publicBaseUrl: 'https://photos.nedellec-julien.fr',
      endpoint: S3_ENDPOINT,
    });
  });

  it.each([
    ['local', {}],
    ['preview', { ...PREVIEW, ...deployedWithoutR2 }],
  ])('démarre sans stockage S3 en %s, envoi de photo indisponible', (_stage, raw) => {
    expect(parseEnv(raw).r2).toBeUndefined();
  });

  describe.each([
    ['NODE_ENV=production', PRODUCTION],
    ['APP_STAGE=production', { APP_STAGE: 'production' }],
  ])('en production (%s), sans stockage S3', (_case, stageEnv) => {
    const raw = { ...stageEnv, ...deployedWithoutR2 };

    it.each(S3_GROUP)('refuse de démarrer en citant %s', (name) => {
      expect(() => parseEnv(raw)).toThrow(name);
    });

    it('ne cite aucune valeur secrète de la configuration refusée', () => {
      const message = refusalOf(raw);

      expect(
        [SECRET, GOOGLE_CLIENT_SECRET, RESEND_API_KEY, DATABASE_URL].filter((secret) =>
          message.includes(secret),
        ),
      ).toEqual([]);
    });
  });

  it('refuse en production un groupe S3 déclaré vide, en citant les cinq variables', () => {
    const empty = Object.fromEntries(S3_GROUP.map((name) => [name, '']));
    const message = refusalOf({ ...PRODUCTION, ...deployedWithoutR2, ...empty });

    expect(S3_GROUP.filter((name) => !message.includes(name))).toEqual([]);
  });

  it('traite un groupe S3 déclaré vide comme absent', () => {
    const empty = Object.fromEntries(S3_GROUP.map((name) => [name, '']));

    expect(parseEnv(empty).r2).toBeUndefined();
  });

  describe.each([
    ['local', {}],
    ['preview', { ...PREVIEW, ...deployed }],
    ['production', { ...PRODUCTION, ...deployed }],
  ])('en %s, groupe incomplet', (_stage, stageEnv) => {
    it.each(S3_GROUP)('lève en citant %s', (name) => {
      const raw = { ...stageEnv, ...s3Env, [name]: undefined };

      expect(() => parseEnv(raw)).toThrow(name);
    });
  });

  it('ne cite pas la clé secrète quand le groupe est refusé', () => {
    const raw = { ...s3Env, S3_BUCKET: undefined };

    expect(() => parseEnv(raw)).toThrow(/S3_BUCKET/);
    expect(() => parseEnv(raw)).not.toThrow(S3_SECRET_ACCESS_KEY);
  });

  it.each([
    ['en http', 'http://photos.nedellec-julien.fr'],
    ['avec une barre finale', 'https://photos.nedellec-julien.fr/'],
    ['sous un chemin avec une barre finale', 'https://recetteflix.nedellec-julien.fr/photos/'],
    ['avec un fragment', 'https://recetteflix.nedellec-julien.fr/photos#x'],
    ['avec une requête', 'https://photos.nedellec-julien.fr?v=1'],
    ['qui n’est pas une URL', 'photos.nedellec-julien.fr'],
  ])('refuse une base publique %s', (_case, base) => {
    expect(() => parseEnv({ ...s3Env, S3_PUBLIC_BASE_URL: base })).toThrow(/S3_PUBLIC_BASE_URL/);
  });

  it('accepte une base publique sous un chemin de l’application, sans barre finale', () => {
    expect(
      parseEnv({ ...s3Env, S3_PUBLIC_BASE_URL: 'https://recetteflix.nedellec-julien.fr/photos' }).r2
        ?.publicBaseUrl,
    ).toBe('https://recetteflix.nedellec-julien.fr/photos');
  });

  it.each([
    ['en http', 'http://s3.nedellec-julien.fr'],
    ['avec une barre finale', 'https://s3.nedellec-julien.fr/'],
    ['sous un chemin', 'https://s3.nedellec-julien.fr/bucket'],
    ['avec une requête', 'https://s3.nedellec-julien.fr?x=1'],
    ['avec des identifiants', 'https://user:mdp@s3.nedellec-julien.fr'],
    ['qui n’est pas une URL', 's3.nedellec-julien.fr'],
  ])('refuse un point d’accès %s', (_case, endpoint) => {
    expect(() => parseEnv({ ...s3Env, S3_ENDPOINT: endpoint })).toThrow(/S3_ENDPOINT/);
  });

  it('accepte le point d’accès d’un stockage S3 hors Cloudflare, avec un port', () => {
    expect(
      parseEnv({ ...s3Env, S3_ENDPOINT: 'https://minio.nedellec-julien.fr:9000' }).r2,
    ).toMatchObject({
      endpoint: 'https://minio.nedellec-julien.fr:9000',
    });
  });

  it.each(['Recetteflix-Photos', 'ab', '-photos', 'photos-', 'photos_famille'])(
    'refuse le nom de bucket %j',
    (bucket) => {
      expect(() => parseEnv({ ...s3Env, S3_BUCKET: bucket })).toThrow(/S3_BUCKET/);
    },
  );
});
