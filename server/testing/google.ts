import { createSign, generateKeyPairSync } from 'node:crypto';
import { type MockInstance, vi } from 'vitest';

export const GOOGLE = {
  clientId: 'client-factice.apps.googleusercontent.com',
  clientSecret: 'GOCSPX-secret-factice-0123456789',
};

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_CERTS_ENDPOINT = 'https://www.googleapis.com/oauth2/v3/certs';

export interface GoogleProfile {
  readonly sub: string;
  readonly email: string;
  readonly picture?: string;
}

const base64Url = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

function claimsOf({ sub, email, picture }: GoogleProfile) {
  const now = Math.floor(Date.now() / 1000);
  return {
    ...(picture === undefined ? {} : { picture }),
    iss: 'https://accounts.google.com',
    aud: GOOGLE.clientId,
    sub,
    email,
    email_verified: true,
    name: 'Profil Google',
    iat: now,
    exp: now + 3600,
  };
}

/** Better Auth lit le profil Google dans le jeton d'identité reçu du point de jeton, sans le revérifier. */
function idTokenFor(profile: GoogleProfile): string {
  return `${base64Url({ alg: 'RS256', typ: 'JWT' })}.${base64Url(claimsOf(profile))}.signature-factice`;
}

const SIGNING_KEY_ID = 'cle-de-test';
const signingKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });

/** Jeton d'identité réellement signé (RS256) par une clé que seul le point de clés doublé publie. */
export function signedGoogleIdToken(profile: GoogleProfile): string {
  const signingInput = `${base64Url({ alg: 'RS256', typ: 'JWT', kid: SIGNING_KEY_ID })}.${base64Url(claimsOf(profile))}`;
  const signature = createSign('RSA-SHA256')
    .update(signingInput)
    .sign(signingKeys.privateKey)
    .toString('base64url');
  return `${signingInput}.${signature}`;
}

const urlOf = (input: Parameters<typeof fetch>[0]): string =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

/** Seul le point de jeton de Google répond ; tout autre appel sortant échoue. */
export function stubGoogleTokenEndpoint(profile: GoogleProfile): MockInstance<typeof fetch> {
  return vi.spyOn(globalThis, 'fetch').mockImplementation((input) =>
    urlOf(input) === GOOGLE_TOKEN_ENDPOINT
      ? Promise.resolve(
          Response.json({
            access_token: 'jeton-acces-factice',
            token_type: 'Bearer',
            expires_in: 3600,
            scope: 'openid email profile',
            id_token: idTokenFor(profile),
          }),
        )
      : Promise.reject(new Error(`appel réseau sortant inattendu : ${urlOf(input)}`)),
  );
}

/** Seul le point de clés publiques de Google répond ; tout autre appel sortant échoue. */
export function stubGoogleCertsEndpoint(): MockInstance<typeof fetch> {
  const publicJwk = {
    ...signingKeys.publicKey.export({ format: 'jwk' }),
    kid: SIGNING_KEY_ID,
    alg: 'RS256',
    use: 'sig',
  };
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation((input) =>
      urlOf(input) === GOOGLE_CERTS_ENDPOINT
        ? Promise.resolve(Response.json({ keys: [publicJwk] }))
        : Promise.reject(new Error(`appel réseau sortant inattendu : ${urlOf(input)}`)),
    );
}
