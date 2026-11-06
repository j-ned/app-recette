export interface SetCookie {
  readonly name: string;
  readonly value: string;
  readonly attributes: ReadonlySet<string>;
}

export function parseSetCookie(line: string): SetCookie {
  const [pair = '', ...attributes] = line.split(';').map((part) => part.trim());
  const separator = pair.indexOf('=');
  return {
    name: pair.slice(0, separator),
    value: pair.slice(separator + 1),
    attributes: new Set(attributes.map((attribute) => attribute.toLowerCase())),
  };
}

export function setCookies(response: Response): readonly SetCookie[] {
  return response.headers.getSetCookie().map(parseSetCookie);
}

/** Rejoue côté test ce que fait un navigateur : garde, remplace et efface les cookies reçus. */
export class CookieJar {
  readonly #cookies = new Map<string, string>();

  store(response: Response): void {
    for (const cookie of setCookies(response)) {
      if (cookie.value === '' || cookie.attributes.has('max-age=0')) {
        this.#cookies.delete(cookie.name);
      } else {
        this.#cookies.set(cookie.name, cookie.value);
      }
    }
  }

  header(): string {
    return [...this.#cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }
}
