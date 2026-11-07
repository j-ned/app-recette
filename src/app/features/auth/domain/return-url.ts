export type AppPath = string & { readonly __brand: 'AppPath' };

const HOME = '/' as AppPath;

// Le navigateur retire tabulations et sauts de ligne et lit « \ » comme « / » : « /\t/x » ou « /\x » deviennent « //x ».
const UNSAFE_CHARACTER = /[\\\t\n\r]/;

export function safeReturnUrl(raw: unknown): AppPath {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return HOME;
  if (UNSAFE_CHARACTER.test(raw)) return HOME;
  return raw as AppPath;
}

export function returnUrlQuery(url: AppPath): { readonly returnUrl?: AppPath } {
  return url === HOME ? {} : { returnUrl: url };
}
