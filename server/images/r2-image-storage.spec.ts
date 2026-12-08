import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEnv } from '../env.js';
import { expectedPresignature } from '../testing/sigv4.js';
import { R2Failure } from './image-storage.js';
import { createR2ImageStorage } from './r2-image-storage.js';

type R2Config = NonNullable<ServerEnv['r2']>;

const ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
const SECRET_ACCESS_KEY = 'secret-r2-factice-0123456789abcdef';

const r2 = {
  accessKeyId: 'AKIDEXAMPLE0123',
  secretAccessKey: SECRET_ACCESS_KEY,
  bucket: 'recetteflix-photos',
  publicBaseUrl: 'https://photos.nedellec-julien.fr',
  endpoint: `https://${ACCOUNT_ID}.eu.r2.cloudflarestorage.com`,
} satisfies R2Config;

const KEY = 'tmp/6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const NOW = Date.UTC(2026, 10, 9, 12, 0, 0);

interface PutRequest {
  readonly key: string;
  readonly contentType: 'image/webp' | 'image/jpeg';
  readonly byteSize: number;
}

const webpPut: PutRequest = { key: KEY, contentType: 'image/webp', byteSize: 1234 };

describe('createR2ImageStorage — autorisation d’envoi', () => {
  let requests: Request[];

  const recordingFetch: typeof fetch = (input, init) => {
    requests.push(new Request(input, init));
    return Promise.resolve(new Response(null, { status: 200 }));
  };

  const presign = async (config: R2Config = r2, put: PutRequest = webpPut) =>
    new URL(
      (await createR2ImageStorage({ r2: config, fetch: recordingFetch }).presignPut(put)).url,
    );

  beforeEach(() => {
    requests = [];
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('vise la clé dans le bucket, en style chemin, sur le point d’accès S3 du compte', async () => {
    const url = await presign();

    expect(url.origin + url.pathname).toBe(
      `https://${ACCOUNT_ID}.eu.r2.cloudflarestorage.com/recetteflix-photos/${KEY}`,
    );
  });

  it('suit le point d’accès configuré, hors juridiction UE', async () => {
    const url = await presign({
      ...r2,
      endpoint: `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`,
    });

    expect(url.origin + url.pathname).toBe(
      `https://${ACCOUNT_ID}.r2.cloudflarestorage.com/recetteflix-photos/${KEY}`,
    );
  });

  it('expire au bout de 300 secondes', async () => {
    expect((await presign()).searchParams.get('X-Amz-Expires')).toBe('300');
  });

  it('signe le type, la taille, l’hôte et l’écriture unique', async () => {
    expect((await presign()).searchParams.get('X-Amz-SignedHeaders')).toBe(
      'content-length;content-type;host;if-none-match',
    );
  });

  it('signe pour R2 : région auto, service s3, à l’instant courant', async () => {
    const url = await presign();

    expect(url.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(url.searchParams.get('X-Amz-Date')).toBe('20261109T120000Z');
    expect(url.searchParams.get('X-Amz-Credential')).toBe(
      'AKIDEXAMPLE0123/20261109/auto/s3/aws4_request',
    );
  });

  it.each([
    ['WebP', webpPut],
    ['JPEG plus lourd', { key: KEY, contentType: 'image/jpeg', byteSize: 1_572_864 } as const],
  ])(
    'produit la signature SigV4 attendue pour un PUT %s avec ses en-têtes signés',
    async (_case, put) => {
      const url = await presign(r2, put);

      expect(url.searchParams.get('X-Amz-Signature')).toBe(
        expectedPresignature({
          url,
          method: 'PUT',
          headers: {
            'content-length': String(put.byteSize),
            'content-type': put.contentType,
            'if-none-match': '*',
          },
          secretAccessKey: SECRET_ACCESS_KEY,
          region: 'auto',
          service: 's3',
        }),
      );
    },
  );

  it('reproduit une signature connue pour des entrées figées', async () => {
    expect((await presign()).searchParams.get('X-Amz-Signature')).toBe(
      'f7f29dad0a93aa8f6bcd203160124ea7d0cd7da3740d9a4e19814372383aacb9',
    );
  });

  it('n’expose jamais la clé secrète dans l’autorisation rendue', async () => {
    const presigned = await createR2ImageStorage({ r2, fetch: recordingFetch }).presignPut(webpPut);

    expect(JSON.stringify(presigned)).not.toContain(SECRET_ACCESS_KEY);
  });

  it('présigne sans aucun appel réseau', async () => {
    await presign();

    expect(requests).toEqual([]);
  });
});

describe('createR2ImageStorage — lecture, copie et suppression d’objets', () => {
  const FINAL_KEY = 'recipes/6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d.webp';
  const OBJECT_URL = `${r2.endpoint}/${r2.bucket}/`;
  let requests: Request[];
  let respond: (request: Request) => Response | Promise<Response>;

  const recordingFetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return respond(request);
  };
  const storage = () => createR2ImageStorage({ r2, fetch: recordingFetch });
  const only = (): Request => {
    expect(requests).toHaveLength(1);
    const [request] = requests;
    assert(request);
    return request;
  };
  const credentialOf = (request: Request): string | null =>
    /Credential=([^,]+)/.exec(request.headers.get('authorization') ?? '')?.[1] ??
    new URL(request.url).searchParams.get('X-Amz-Credential');
  const signedHeadersOf = (request: Request): readonly string[] =>
    (
      /SignedHeaders=([^,]+)/.exec(request.headers.get('authorization') ?? '')?.[1] ??
      new URL(request.url).searchParams.get('X-Amz-SignedHeaders') ??
      ''
    ).split(';');
  const targetOf = (request: Request): string => {
    const url = new URL(request.url);
    return url.origin + url.pathname;
  };

  beforeEach(() => {
    requests = [];
    respond = () => new Response(null, { status: 200 });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('head', () => {
    it('lit la taille, le type et l’ETag de l’objet par une requête HEAD signée', async () => {
      respond = () =>
        new Response(null, {
          status: 200,
          headers: {
            'content-length': '1234',
            'content-type': 'image/webp',
            etag: '"9b2cf535f27731c974343645a3985328"',
          },
        });

      const head = await storage().head(KEY);

      expect(head).toEqual({
        size: 1234,
        contentType: 'image/webp',
        etag: '"9b2cf535f27731c974343645a3985328"',
      });
      const request = only();
      expect(request.method).toBe('HEAD');
      expect(targetOf(request)).toBe(`${OBJECT_URL}${KEY}`);
      expect(credentialOf(request)).toBe('AKIDEXAMPLE0123/20261109/auto/s3/aws4_request');
    });

    it('rend null pour un objet absent', async () => {
      respond = () => new Response(null, { status: 404 });

      expect(await storage().head(KEY)).toBeNull();
    });
  });

  describe('head — réponse incomplète', () => {
    it.each([
      ['sans taille', { 'content-type': 'image/webp', etag: '"e"' }],
      ['sans ETag', { 'content-length': '1234', 'content-type': 'image/webp' }],
      [
        'à la taille illisible',
        { 'content-length': 'beaucoup', 'content-type': 'image/webp', etag: '"e"' },
      ],
    ])('lève R2Failure pour un objet %s', async (_case, headers) => {
      respond = () => new Response(null, { status: 200, headers });

      await expect(storage().head(KEY)).rejects.toBeInstanceOf(R2Failure);
    });
  });

  describe('readPrefix', () => {
    it('lit les premiers octets par une plage, sans télécharger l’objet', async () => {
      const prefix = new Uint8Array([
        0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50, 5, 6, 7, 8,
      ]);
      respond = () => new Response(prefix, { status: 206 });

      const bytes = await storage().readPrefix(KEY, 16);

      expect(bytes).toEqual(prefix);
      const request = only();
      expect(request.method).toBe('GET');
      expect(targetOf(request)).toBe(`${OBJECT_URL}${KEY}`);
      expect(request.headers.get('range')).toBe('bytes=0-15');
      expect(credentialOf(request)).toBe('AKIDEXAMPLE0123/20261109/auto/s3/aws4_request');
    });

    it('rend null pour un objet absent', async () => {
      respond = () => new Response(null, { status: 404 });

      expect(await storage().readPrefix(KEY, 16)).toBeNull();
    });
  });

  describe('copy', () => {
    const copyRequest = { from: KEY, to: FINAL_KEY, ifMatch: '"9b2cf535f27731c974343645a3985328"' };

    it('copie côté R2 l’objet vérifié vers sa clé définitive, à condition qu’il n’ait pas changé', async () => {
      const outcome = await storage().copy(copyRequest);

      expect(outcome).toBe('copied');
      const request = only();
      expect(request.method).toBe('PUT');
      expect(targetOf(request)).toBe(`${OBJECT_URL}${FINAL_KEY}`);
      expect(request.headers.get('x-amz-copy-source')).toBe(`/${r2.bucket}/${KEY}`);
      expect(request.headers.get('x-amz-copy-source-if-match')).toBe(copyRequest.ifMatch);
      expect(signedHeadersOf(request)).toEqual(
        expect.arrayContaining(['host', 'x-amz-copy-source', 'x-amz-copy-source-if-match']),
      );
    });

    it.each([
      [412, 'source-changed'],
      [404, 'source-missing'],
    ] as const)('rend %s → %s', async (status, expected) => {
      respond = () => new Response(null, { status });

      expect(await storage().copy(copyRequest)).toBe(expected);
    });
  });

  describe('delete', () => {
    it.each([204, 404])(
      'supprime l’objet par une requête DELETE signée, sans erreur sur %s',
      async (status) => {
        respond = () => new Response(null, { status });

        await expect(storage().delete(FINAL_KEY)).resolves.toBeUndefined();
        const request = only();
        expect(request.method).toBe('DELETE');
        expect(targetOf(request)).toBe(`${OBJECT_URL}${FINAL_KEY}`);
        expect(credentialOf(request)).toBe('AKIDEXAMPLE0123/20261109/auto/s3/aws4_request');
      },
    );
  });

  describe('get', () => {
    it('rend le contenu et le type de l’objet lu par une requête GET signée', async () => {
      const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
      respond = () =>
        new Response(bytes, { status: 200, headers: { 'content-type': 'image/jpeg' } });

      const object = await storage().get(FINAL_KEY);

      assert(object);
      expect(object.contentType).toBe('image/jpeg');
      expect(new Uint8Array(await new Response(object.body).arrayBuffer())).toEqual(bytes);
      const request = only();
      expect(request.method).toBe('GET');
      expect(targetOf(request)).toBe(`${OBJECT_URL}${FINAL_KEY}`);
      expect(credentialOf(request)).toBe('AKIDEXAMPLE0123/20261109/auto/s3/aws4_request');
    });

    it('rend null pour un objet absent', async () => {
      respond = () => new Response('<Error><Code>NoSuchKey</Code></Error>', { status: 404 });

      expect(await storage().get(FINAL_KEY)).toBeNull();
    });
  });

  it('get : lève R2Failure pour une réponse réussie sans contenu', async () => {
    respond = () => new Response(null, { status: 200, headers: { 'content-type': 'image/webp' } });

    await expect(storage().get(FINAL_KEY)).rejects.toBeInstanceOf(R2Failure);
  });

  describe('panne de R2', () => {
    const operations = [
      ['head', (s: ReturnType<typeof storage>) => s.head(KEY)],
      ['readPrefix', (s: ReturnType<typeof storage>) => s.readPrefix(KEY, 16)],
      [
        'copy',
        (s: ReturnType<typeof storage>) => s.copy({ from: KEY, to: FINAL_KEY, ifMatch: '"e"' }),
      ],
      ['delete', (s: ReturnType<typeof storage>) => s.delete(FINAL_KEY)],
      ['get', (s: ReturnType<typeof storage>) => s.get(FINAL_KEY)],
    ] as const;

    it.each(operations)(
      '%s : une réponse 5xx lève R2Failure sans secret dans le message',
      async (_op, run) => {
        respond = () => new Response('<Error><Code>InternalError</Code></Error>', { status: 503 });

        const error: unknown = await run(storage()).then(
          () => undefined,
          (rejection: unknown) => rejection,
        );

        expect(error).toBeInstanceOf(R2Failure);
        assert(error instanceof Error);
        expect(error.message).not.toContain(SECRET_ACCESS_KEY);
      },
    );

    it.each(operations)(
      '%s : une erreur réseau lève R2Failure en conservant la cause',
      async (_op, run) => {
        const networkError = new TypeError('fetch failed');
        respond = () => Promise.reject(networkError);

        const error: unknown = await run(storage()).then(
          () => undefined,
          (rejection: unknown) => rejection,
        );

        expect(error).toBeInstanceOf(R2Failure);
        assert(error instanceof Error);
        expect(error.cause).toBe(networkError);
        expect(error.message).not.toContain(SECRET_ACCESS_KEY);
      },
    );
  });
});

describe('createR2ImageStorage — R2 qui ne répond pas', () => {
  const FINAL_KEY = 'recipes/6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d.webp';

  /**
   * Un vrai fetch retient sa requête tant que la connexion vit. Sans cette référence, le
   * ramasse-miettes collecte la requête avec son relais d'annulation, et le délai ne tombe jamais.
   */
  const inFlight = new Set<unknown>();

  /** Ne répond jamais : seule l'annulation portée par la requête y met fin. */
  const silentFetch: typeof fetch = (input, init) => {
    inFlight.add(input);
    // Le signal de la requête reçue, pas celui d'une copie : une copie ne le suit que faiblement.
    const signal = input instanceof Request ? input.signal : init?.signal;
    assert(signal, 'requête envoyée sans signal d’annulation');
    const cancelled = () =>
      signal.reason instanceof Error ? signal.reason : new Error('requête annulée');
    return new Promise((_resolve, reject) => {
      if (signal.aborted) reject(cancelled());
      else
        signal.addEventListener('abort', () => {
          reject(cancelled());
        });
    });
  };
  const storage = () => createR2ImageStorage({ r2, fetch: silentFetch, timeoutMs: 20 });

  it.each([
    ['head', () => storage().head(FINAL_KEY)],
    ['readPrefix', () => storage().readPrefix(FINAL_KEY, 16)],
    ['copy', () => storage().copy({ from: KEY, to: FINAL_KEY, ifMatch: '"etag"' })],
    ['delete', () => storage().delete(FINAL_KEY)],
    ['get', () => storage().get(FINAL_KEY)],
  ])(
    '%s abandonne par une R2Failure au lieu d’attendre sans fin',
    async (_operation, call) => {
      await expect(call()).rejects.toBeInstanceOf(R2Failure);
    },
    1000,
  );
});
