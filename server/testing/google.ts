import { type MockInstance, vi } from 'vitest';

export const GOOGLE = {
  clientId: 'client-factice.apps.googleusercontent.com',
  clientSecret: 'GOCSPX-secret-factice-0123456789',
};

const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

export interface GoogleProfile {
  readonly sub: string;
  readonly email: string;
}

const base64Url = (value: object): string =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

/** Better Auth lit le profil Google dans le jeton d'identité reçu du point de jeton, sans le revérifier. */
function idTokenFor({ sub, email }: GoogleProfile): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: 'https://accounts.google.com',
    aud: GOOGLE.clientId,
    sub,
    email,
    email_verified: true,
    name: 'Profil Google',
    iat: now,
    exp: now + 3600,
  };
  return `${base64Url({ alg: 'RS256', typ: 'JWT' })}.${base64Url(claims)}.signature-factice`;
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
