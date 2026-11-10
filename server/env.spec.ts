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

const R2_ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
const R2_SECRET_ACCESS_KEY = 'secret-r2-factice-0123456789abcdef';

const r2Env = {
  R2_ACCOUNT_ID,
  R2_ACCESS_KEY_ID: 'AKIDEXAMPLE0123',
  R2_SECRET_ACCESS_KEY,
  R2_BUCKET: 'recetteflix-photos',
  R2_PUBLIC_BASE_URL: 'https://photos.nedellec-julien.fr',
};

const R2_GROUP = Object.keys(r2Env);

const DATABASE_URL = 'postgresql://u:p@h/db';

const deployedWithoutR2 = {
  DATABASE_URL,
  ALLOWED_ORIGINS: 'https://recette.example',
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://recette.example',
  ...googleEnv,
  ...resendEnv,
};

const deployed = { ...deployedWithoutR2, ...r2Env };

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

  it.each(R2_GROUP)('documente %s sans valeur', (name) => {
    expect(example[name]).toBe('');
  });

  it('documente R2_JURISDICTION en commentaire, sans la poser', () => {
    expect(Object.keys(example)).not.toContain('R2_JURISDICTION');
    expect(readFileSync('.env.example', 'utf8')).toMatch(/^#\s*R2_JURISDICTION=/m);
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

function refusalOf(raw: Record<string, string | undefined>): string {
  try {
    parseEnv(raw);
  } catch (error) {
    if (error instanceof Error) return error.message;
    throw error;
  }
  return expect.unreachable('configuration acceptée');
}

describe('parseEnv — photos sur R2', () => {
  it('transmet le groupe R2 complet avec le point d’accès S3 du compte', () => {
    expect(parseEnv(r2Env).r2).toEqual({
      accountId: R2_ACCOUNT_ID,
      accessKeyId: 'AKIDEXAMPLE0123',
      secretAccessKey: R2_SECRET_ACCESS_KEY,
      bucket: 'recetteflix-photos',
      publicBaseUrl: 'https://photos.nedellec-julien.fr',
      endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    });
  });

  it('dirige vers le point d’accès européen pour un bucket de juridiction UE', () => {
    expect(parseEnv({ ...r2Env, R2_JURISDICTION: 'eu' }).r2?.endpoint).toBe(
      `https://${R2_ACCOUNT_ID}.eu.r2.cloudflarestorage.com`,
    );
  });

  it.each([
    ['local', {}],
    ['preview', { ...PREVIEW, ...deployedWithoutR2 }],
  ])('démarre sans R2 en %s, envoi de photo indisponible', (_stage, raw) => {
    expect(parseEnv(raw).r2).toBeUndefined();
  });

  describe.each([
    ['NODE_ENV=production', PRODUCTION],
    ['VERCEL_ENV=production', { VERCEL_ENV: 'production' }],
  ])('en production (%s), sans R2', (_case, stageEnv) => {
    const raw = { ...stageEnv, ...deployedWithoutR2 };

    it.each(R2_GROUP)('refuse de démarrer en citant %s', (name) => {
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

  it('refuse en production un groupe R2 déclaré vide, en citant les cinq variables', () => {
    const empty = Object.fromEntries(R2_GROUP.map((name) => [name, '']));
    const message = refusalOf({ ...PRODUCTION, ...deployedWithoutR2, ...empty });

    expect(R2_GROUP.filter((name) => !message.includes(name))).toEqual([]);
  });

  it('traite un groupe R2 déclaré vide comme absent', () => {
    const empty = Object.fromEntries(R2_GROUP.map((name) => [name, '']));

    expect(parseEnv(empty).r2).toBeUndefined();
  });

  describe.each([
    ['local', {}],
    ['preview', { ...PREVIEW, ...deployed }],
    ['production', { ...PRODUCTION, ...deployed }],
  ])('en %s, groupe incomplet', (_stage, stageEnv) => {
    it.each(R2_GROUP)('lève en citant %s', (name) => {
      const raw = { ...stageEnv, ...r2Env, [name]: undefined };

      expect(() => parseEnv(raw)).toThrow(name);
    });
  });

  it('ne cite pas la clé secrète quand le groupe est refusé', () => {
    const raw = { ...r2Env, R2_BUCKET: undefined };

    expect(() => parseEnv(raw)).toThrow(/R2_BUCKET/);
    expect(() => parseEnv(raw)).not.toThrow(R2_SECRET_ACCESS_KEY);
  });

  it.each([
    ['en http', 'http://photos.nedellec-julien.fr'],
    ['avec une barre finale', 'https://photos.nedellec-julien.fr/'],
    ['sous un chemin avec une barre finale', 'https://recetteflix.nedellec-julien.fr/photos/'],
    ['avec un fragment', 'https://recetteflix.nedellec-julien.fr/photos#x'],
    ['avec une requête', 'https://photos.nedellec-julien.fr?v=1'],
    ['qui n’est pas une URL', 'photos.nedellec-julien.fr'],
  ])('refuse une base publique %s', (_case, base) => {
    expect(() => parseEnv({ ...r2Env, R2_PUBLIC_BASE_URL: base })).toThrow(/R2_PUBLIC_BASE_URL/);
  });

  it('accepte une base publique sous un chemin de l’application, sans barre finale', () => {
    expect(
      parseEnv({ ...r2Env, R2_PUBLIC_BASE_URL: 'https://recetteflix.nedellec-julien.fr/photos' }).r2
        ?.publicBaseUrl,
    ).toBe('https://recetteflix.nedellec-julien.fr/photos');
  });

  it.each([
    ['trop court', '0123456789abcdef'],
    ['non hexadécimal', '0123456789abcdef0123456789abcdeg'],
    ['en majuscules', '0123456789ABCDEF0123456789ABCDEF'],
  ])('refuse un identifiant de compte %s', (_case, accountId) => {
    expect(() => parseEnv({ ...r2Env, R2_ACCOUNT_ID: accountId })).toThrow(/R2_ACCOUNT_ID/);
  });

  it.each(['Recetteflix-Photos', 'ab', '-photos', 'photos-', 'photos_famille'])(
    'refuse le nom de bucket %j',
    (bucket) => {
      expect(() => parseEnv({ ...r2Env, R2_BUCKET: bucket })).toThrow(/R2_BUCKET/);
    },
  );

  it('refuse une juridiction autre que l’UE', () => {
    expect(() => parseEnv({ ...r2Env, R2_JURISDICTION: 'fedramp' })).toThrow(/R2_JURISDICTION/);
  });
});
