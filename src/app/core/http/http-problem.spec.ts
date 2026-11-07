import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { toAppError } from './http-problem';

const httpError = (status: number, error: unknown, headers: Record<string, string> = {}) =>
  new HttpErrorResponse({ status, error, headers: new HttpHeaders(headers) });

const problem = (status: number, extra: object = {}) => ({
  type: 'about:blank',
  title: 'Refus',
  status,
  ...extra,
});

describe('toAppError', () => {
  it.each([
    [
      'une 401 Better Auth garde son code',
      httpError(401, { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }),
      { kind: 'unauthenticated', code: 'INVALID_EMAIL_OR_PASSWORD' },
    ],
    ['une 401 problem+json', httpError(401, problem(401)), { kind: 'unauthenticated' }],
    [
      'une 403 Better Auth garde son code',
      httpError(403, { code: 'EMAIL_NOT_VERIFIED', message: 'Email not verified' }),
      { kind: 'forbidden', code: 'EMAIL_NOT_VERIFIED' },
    ],
    ['une 403 problem+json', httpError(403, problem(403)), { kind: 'forbidden' }],
    [
      'un code qui n’est pas une chaîne est ignoré',
      httpError(403, { code: 42 }),
      { kind: 'forbidden' },
    ],
    [
      'une 429 lit son délai dans Retry-After',
      httpError(429, problem(429), { 'Retry-After': '30' }),
      { kind: 'rate-limited', retryAfterSeconds: 30 },
    ],
    [
      'une 429 sans Retry-After',
      httpError(429, problem(429)),
      { kind: 'rate-limited', retryAfterSeconds: null },
    ],
    [
      'une 429 au Retry-After illisible',
      httpError(429, problem(429), { 'Retry-After': 'demain' }),
      { kind: 'rate-limited', retryAfterSeconds: null },
    ],
    [
      'une 429 au Retry-After négatif',
      httpError(429, problem(429), { 'Retry-After': '-5' }),
      { kind: 'rate-limited', retryAfterSeconds: null },
    ],
    [
      'une 400 problem+json garde ses erreurs de champ',
      httpError(400, problem(400, { errors: [{ path: 'email', message: 'Email invalide' }] })),
      { kind: 'invalid', errors: [{ path: 'email', message: 'Email invalide' }] },
    ],
    [
      'une 400 aux erreurs malformées',
      httpError(400, problem(400, { errors: [{ path: 3 }] })),
      { kind: 'invalid', errors: [] },
    ],
    ['une 400 sans corps', httpError(400, null), { kind: 'invalid', errors: [] }],
    ['une 404', httpError(404, problem(404)), { kind: 'not-found' }],
    ['une panne réseau', httpError(0, new ProgressEvent('error')), { kind: 'network' }],
    ['une 500', httpError(500, problem(500)), { kind: 'server' }],
    ['une 503 au corps texte', httpError(503, 'Service Unavailable'), { kind: 'server' }],
  ])('%s', (_case: string, error: HttpErrorResponse, expected: object) => {
    expect(toAppError(error)).toEqual(expected);
  });

  it.each([
    [
      'une 422 problem+json est une saisie invalide',
      httpError(422, problem(422, { errors: [{ path: 'email', message: 'Email invalide' }] })),
      { kind: 'invalid', errors: [{ path: 'email', message: 'Email invalide' }] },
    ],
    [
      'une 422 Better Auth garde son code',
      httpError(422, { code: 'USER_ALREADY_EXISTS', message: 'User already exists' }),
      { kind: 'invalid', errors: [], code: 'USER_ALREADY_EXISTS' },
    ],
    [
      'une 400 Better Auth garde son code',
      httpError(400, { code: 'INVALID_TOKEN', message: 'Invalid token' }),
      { kind: 'invalid', errors: [], code: 'INVALID_TOKEN' },
    ],
    [
      'une 422 au code non textuel l’ignore',
      httpError(422, { code: 42 }),
      { kind: 'invalid', errors: [] },
    ],
    [
      'une 404 Better Auth garde son code',
      httpError(404, { code: 'USER_NOT_FOUND', message: 'User not found' }),
      { kind: 'not-found', code: 'USER_NOT_FOUND' },
    ],
    ['une 404 au code non textuel l’ignore', httpError(404, { code: null }), { kind: 'not-found' }],
  ])('%s', (_case: string, error: HttpErrorResponse, expected: object) => {
    expect(toAppError(error)).toStrictEqual(expected);
  });

  it.each([
    ['une erreur JavaScript', new Error('réponse non conforme')],
    ['une valeur quelconque', 'oups'],
    ['undefined', undefined],
  ])('traite %s comme une erreur serveur', (_case: string, error: unknown) => {
    expect(toAppError(error)).toEqual({ kind: 'server' });
  });
});
