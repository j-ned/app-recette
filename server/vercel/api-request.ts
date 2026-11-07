const PATH_PARAM = '__path';
const API_ROOT = '/api';

/**
 * La règle de réécriture Vercel transmet le chemin demandé en query (`/api?__path=…`) :
 * on reconstruit l'URL d'origine pour que les routes Hono (`/api/...`) correspondent.
 */
export function restoreApiPath(request: Request): Request {
  const url = new URL(request.url);
  const rewritten = url.searchParams.get(PATH_PARAM);
  if (url.pathname !== API_ROOT || rewritten === null) return request;

  url.searchParams.delete(PATH_PARAM);
  const segments = rewritten.split('/');
  const safe =
    rewritten.length > 0 &&
    !rewritten.startsWith('/') &&
    segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..');
  url.pathname = safe ? `${API_ROOT}/${rewritten}` : API_ROOT;
  return new Request(url, request);
}
