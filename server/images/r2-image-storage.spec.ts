import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ServerEnv } from '../env.js';
import { expectedPresignature } from '../testing/sigv4.js';
import { createR2ImageStorage } from './r2-image-storage.js';

type R2Config = NonNullable<ServerEnv['r2']>;

const ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
const SECRET_ACCESS_KEY = 'secret-r2-factice-0123456789abcdef';

const r2 = {
  accountId: ACCOUNT_ID,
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
