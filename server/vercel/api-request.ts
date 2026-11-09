const API_ROOT = '/api';

/** Paramètre de requête posé par chaque réécriture Vercel → racine du chemin d'origine. */
const ROOT_OF_PARAM = { __path: API_ROOT, __photo: '/photos' } as const;

const isSafeRelativePath = (path: string): boolean =>
  path.length > 0 &&
  !path.startsWith('/') &&
  path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');

/**
 * Les réécritures Vercel transmettent le chemin demandé en query (`/api?__path=…`,
 * `/api?__photo=…`) : on reconstruit l'URL d'origine pour que les routes Hono correspondent.
 */
export function restoreApiPath(request: Request): Request {
  const url = new URL(request.url);
  if (url.pathname !== API_ROOT) return request;
  for (const [param, root] of Object.entries(ROOT_OF_PARAM)) {
    const rewritten = url.searchParams.get(param);
    if (rewritten === null) continue;
    url.searchParams.delete(param);
    url.pathname = isSafeRelativePath(rewritten) ? `${root}/${rewritten}` : API_ROOT;
    // La normalisation WHATWG décode `%2e%2e` en `..` : on vérifie le chemin final, pas l'entrée.
    if (url.pathname !== API_ROOT && !url.pathname.startsWith(`${root}/`)) {
      url.pathname = API_ROOT;
    }
    return new Request(url, request);
  }
  return request;
}
