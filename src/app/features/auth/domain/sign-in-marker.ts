import { type AppPath, safeReturnUrl } from './return-url';

export const SIGN_IN_MARKER = { name: 'connexion', value: 'reussie' } as const;

const MARKER_PAIR = `${SIGN_IN_MARKER.name}=${SIGN_IN_MARKER.value}`;
const PARSING_ORIGIN = 'http://app.invalid';

export const hasSignInMarker = (url: string): boolean =>
  new URL(url, PARSING_ORIGIN).searchParams
    .getAll(SIGN_IN_MARKER.name)
    .includes(SIGN_IN_MARKER.value);

const splitFragment = (url: string): { readonly head: string; readonly fragment: string } => {
  const fragmentStart = url.indexOf('#');
  return fragmentStart === -1
    ? { head: url, fragment: '' }
    : { head: url.slice(0, fragmentStart), fragment: url.slice(fragmentStart) };
};

// La marque est ajoutée ou retirée sur le texte de l'URL : l'encodage des autres paramètres reste celui reçu.
export function withSignInMarker(url: AppPath): string {
  if (hasSignInMarker(url)) return url;
  const { head, fragment } = splitFragment(url);
  const separator = !head.includes('?') ? '?' : /[?&]$/.test(head) ? '' : '&';
  return `${head}${separator}${MARKER_PAIR}${fragment}`;
}

export function withoutSignInMarker(url: AppPath): AppPath {
  const { head, fragment } = splitFragment(url);
  const queryStart = head.indexOf('?');
  if (queryStart === -1) return url;
  const kept = head
    .slice(queryStart + 1)
    .split('&')
    .filter((pair) => pair !== MARKER_PAIR);
  const query = kept.length === 0 ? '' : `?${kept.join('&')}`;
  return safeReturnUrl(`${head.slice(0, queryStart)}${query}${fragment}`);
}
