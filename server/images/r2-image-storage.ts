import { AwsClient } from 'aws4fetch';
import type { ServerEnv } from '../env.js';
import { type CopyOutcome, type ImageStorage, R2Failure } from './image-storage.js';

const PRESIGNED_PUT_TTL_SECONDS = 300;

/** Sans borne, un R2 muet retient la requête HTTP et sa connexion Postgres jusqu'à l'épuisement du pool. */
const R2_TIMEOUT_MS = 10_000;
/** Le délai d'une lecture couvre aussi le transfert du contenu vers un client lent. */
const CONTENT_TIMEOUT_FACTOR = 6;

interface R2ImageStorageOptions {
  readonly r2: NonNullable<ServerEnv['r2']>;
  readonly fetch: typeof globalThis.fetch;
  readonly timeoutMs?: number;
}

const COPY_OUTCOME_OF_STATUS: Readonly<Partial<Record<number, CopyOutcome>>> = {
  412: 'source-changed',
  404: 'source-missing',
};

export function createR2ImageStorage({
  r2,
  fetch,
  timeoutMs = R2_TIMEOUT_MS,
}: R2ImageStorageOptions): ImageStorage {
  const client = new AwsClient({
    accessKeyId: r2.accessKeyId,
    secretAccessKey: r2.secretAccessKey,
    service: 's3',
    region: 'auto',
  });
  const objectUrl = (key: string) => `${r2.endpoint}/${r2.bucket}/${key}`;

  const send = async (operation: string, key: string, init: RequestInit): Promise<Response> => {
    const budget = operation === 'get' ? timeoutMs * CONTENT_TIMEOUT_FACTOR : timeoutMs;
    const signed = await client.sign(objectUrl(key), {
      ...init,
      signal: AbortSignal.timeout(budget),
    });
    try {
      return await fetch(signed);
    } catch (error) {
      throw new R2Failure(`R2 ${operation} : requête impossible`, { cause: error });
    }
  };

  const failure = async (operation: string, response: Response): Promise<R2Failure> => {
    await response.body?.cancel();
    return new R2Failure(`R2 ${operation} : statut ${String(response.status)}`, {
      status: response.status,
    });
  };

  /** `null` pour un objet absent ; toute autre réponse non réussie est une panne. */
  const sendForObject = async (
    operation: string,
    key: string,
    init: RequestInit,
  ): Promise<Response | null> => {
    const response = await send(operation, key, init);
    if (response.ok) return response;
    if (response.status === 404) {
      await response.body?.cancel();
      return null;
    }
    throw await failure(operation, response);
  };

  return {
    async presignPut({ key, contentType, byteSize }) {
      const url = new URL(objectUrl(key));
      // aws4fetch signe pour 24 h si la durée n'est pas déjà dans l'URL.
      url.searchParams.set('X-Amz-Expires', String(PRESIGNED_PUT_TTL_SECONDS));
      const signed = await client.sign(url.toString(), {
        method: 'PUT',
        headers: {
          'content-type': contentType,
          'content-length': String(byteSize),
          'if-none-match': '*',
        },
        // Sans `allHeaders`, aws4fetch ne signe ni le type ni la taille.
        aws: { signQuery: true, allHeaders: true },
      });
      return { url: signed.url };
    },

    async head(key) {
      const response = await sendForObject('head', key, { method: 'HEAD' });
      if (!response) return null;
      const size = Number(response.headers.get('content-length') ?? Number.NaN);
      const etag = response.headers.get('etag');
      if (!Number.isSafeInteger(size) || etag === null) {
        throw new R2Failure('R2 head : taille ou ETag absent de la réponse');
      }
      return { size, contentType: response.headers.get('content-type') ?? '', etag };
    },

    async readPrefix(key, length, ifMatch) {
      const range = `bytes=0-${String(length - 1)}`;
      const response = await send('readPrefix', key, {
        method: 'GET',
        headers: ifMatch === undefined ? { range } : { range, 'if-match': ifMatch },
      });
      if (response.ok) return new Uint8Array(await response.arrayBuffer()).slice(0, length);
      if (response.status === 404 || response.status === 412) {
        await response.body?.cancel();
        return response.status === 412 ? 'changed' : null;
      }
      throw await failure('readPrefix', response);
    },

    async copy({ from, to, ifMatch }) {
      const response = await send('copy', to, {
        method: 'PUT',
        headers: {
          'x-amz-copy-source': `/${r2.bucket}/${from}`,
          'x-amz-copy-source-if-match': ifMatch,
        },
      });
      if (response.ok) {
        await response.body?.cancel();
        return 'copied';
      }
      const outcome = COPY_OUTCOME_OF_STATUS[response.status];
      if (outcome) {
        await response.body?.cancel();
        return outcome;
      }
      throw await failure('copy', response);
    },

    async delete(key) {
      const response = await sendForObject('delete', key, { method: 'DELETE' });
      await response?.body?.cancel();
    },

    async get(key) {
      const response = await sendForObject('get', key, { method: 'GET' });
      if (!response) return null;
      if (!response.body) throw new R2Failure('R2 get : réponse sans contenu');
      return {
        body: response.body,
        contentType: response.headers.get('content-type') ?? 'application/octet-stream',
      };
    },
  };
}
