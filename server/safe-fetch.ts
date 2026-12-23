import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { Agent, fetch, type Response } from 'undici';
import { ImportFailure, UnsafeUrlError } from './errors.js';

export { UnsafeUrlError } from './errors.js';

/** Plages IPv4 non routables publiquement : loopback, privé, lien-local (métadonnées cloud), CGNAT… */
const NON_PUBLIC_IPV4 = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  NON_PUBLIC_IPV4.addSubnet(net, prefix, 'ipv4');
}

/**
 * Seul espace IPv6 public alloué. Tout le reste est refusé sans être énuméré : loopback, privé,
 * lien-local, et les formes qui transportent une adresse IPv4 (compatible, mappée, NAT64).
 */
const GLOBAL_IPV6 = new BlockList();
GLOBAL_IPV6.addSubnet('2000::', 3, 'ipv6');

/** Exceptions dans cet espace : protocoles IETF (dont Teredo), documentation, 6to4. */
const NON_PUBLIC_IPV6 = new BlockList();
for (const [net, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const) {
  NON_PUBLIC_IPV6.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(ip: string): boolean {
  switch (isIP(ip)) {
    case 4:
      return !NON_PUBLIC_IPV4.check(ip, 'ipv4');
    case 6:
      return GLOBAL_IPV6.check(ip, 'ipv6') && !NON_PUBLIC_IPV6.check(ip, 'ipv6');
    default:
      return false;
  }
}

export interface FetchHtmlOptions {
  /** Politique d'adresse appliquée à chaque connexion ; remplaçable uniquement en test. */
  readonly isAllowedAddress?: (ip: string) => boolean;
  /** Autorise les ports non standard ; uniquement en test (serveur local éphémère). */
  readonly allowAnyPort?: boolean;
  readonly timeoutMs?: number;
}

const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 8_000;
/** Statuts d'un site qui écarte les robots ou réserve ses pages : réessayer n'y changerait rien. */
const ACCESS_REFUSED = new Set([401, 402, 403, 451]);
const STANDARD_PORTS = new Set(['', '80', '443']);

function assertSafeUrl(raw: string | URL, opts: Required<FetchHtmlOptions>): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('URL invalide');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeUrlError('Seules les URL http(s) sont acceptées');
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError('Les identifiants dans l’URL ne sont pas acceptés');
  }
  if (!opts.allowAnyPort && !STANDARD_PORTS.has(url.port)) {
    throw new UnsafeUrlError('Port non autorisé');
  }
  // Une IP littérale ne passe pas par le lookup DNS : elle est vérifiée ici.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) !== 0 && !opts.isAllowedAddress(host)) {
    throw new UnsafeUrlError('Adresse de destination non autorisée');
  }
  return url;
}

/**
 * Lookup DNS vérifié à la connexion même : couvre le DNS rebinding et chaque saut de
 * redirection, contrairement à une résolution préalable suivie d'un fetch.
 */
function guardedLookup(isAllowed: (ip: string) => boolean): LookupFunction {
  return (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (error, addresses: LookupAddress[]) => {
      if (error) {
        callback(error, '', 0);
        return;
      }
      const [first] = addresses;
      if (!first || addresses.some((a) => !isAllowed(a.address))) {
        callback(new UnsafeUrlError('Adresse de destination non autorisée'), '', 0);
        return;
      }
      if (options.all) {
        callback(null, addresses);
      } else {
        callback(null, first.address, first.family);
      }
    });
  };
}

function unwrapFetchError(error: unknown): unknown {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new ImportFailure('Le site a mis trop de temps à répondre', { cause: error });
  }
  let current: unknown = error;
  while (current instanceof Error) {
    if (current instanceof ImportFailure) return current;
    current = current.cause;
  }
  return new ImportFailure('Impossible de joindre le site', { cause: error });
}

async function readBounded(response: Response): Promise<string> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
    await response.body?.cancel();
    throw new ImportFailure('La page ne renvoie pas de HTML');
  }
  if (!response.body) return '';
  const decoder = new TextDecoder();
  let received = 0;
  let html = '';
  for await (const chunk of response.body as AsyncIterable<unknown>) {
    if (!(chunk instanceof Uint8Array)) throw new ImportFailure('Réponse illisible');
    received += chunk.byteLength;
    if (received > MAX_HTML_BYTES) {
      throw new ImportFailure('Page trop volumineuse pour être importée');
    }
    html += decoder.decode(chunk, { stream: true });
  }
  return html + decoder.decode();
}

/** Récupère le HTML d'une page publique en refusant toute cible interne (anti-SSRF). */
export async function fetchPublicHtml(
  rawUrl: string,
  options: FetchHtmlOptions = {},
): Promise<string> {
  const opts: Required<FetchHtmlOptions> = {
    isAllowedAddress: options.isAllowedAddress ?? isPublicAddress,
    allowAnyPort: options.allowAnyPort ?? false,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
  const agent = new Agent({ connect: { lookup: guardedLookup(opts.isAllowedAddress) } });
  const signal = AbortSignal.timeout(opts.timeoutMs);
  let url = assertSafeUrl(rawUrl, opts);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await fetch(url, {
        dispatcher: agent,
        redirect: 'manual',
        signal,
        headers: {
          'user-agent': 'RecetteFlixImporter/1.0 (+import de recettes)',
          accept: 'text/html,application/xhtml+xml;q=0.9',
          'accept-language': 'fr-FR,fr;q=0.9,en;q=0.8',
        },
      });
      const location = response.headers.get('location');
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        url = assertSafeUrl(new URL(location, url), opts);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new ImportFailure(
          ACCESS_REFUSED.has(response.status)
            ? 'Ce site n’autorise pas l’import automatique. Recopiez la recette dans le formulaire.'
            : `Impossible d’accéder au site (${response.status})`,
        );
      }
      return await readBounded(response);
    }
    throw new ImportFailure('Trop de redirections');
  } catch (error) {
    throw unwrapFetchError(error);
  } finally {
    await agent.destroy();
  }
}
