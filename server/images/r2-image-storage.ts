import { AwsClient } from 'aws4fetch';
import type { ServerEnv } from '../env.js';
import type { ImageStorage } from './image-storage.js';

const PRESIGNED_PUT_TTL_SECONDS = 300;

interface R2ImageStorageOptions {
  readonly r2: NonNullable<ServerEnv['r2']>;
  readonly fetch: typeof globalThis.fetch;
}

export function createR2ImageStorage({ r2 }: R2ImageStorageOptions): ImageStorage {
  const client = new AwsClient({
    accessKeyId: r2.accessKeyId,
    secretAccessKey: r2.secretAccessKey,
    service: 's3',
    region: 'auto',
  });

  return {
    async presignPut({ key, contentType, byteSize }) {
      const url = new URL(`${r2.endpoint}/${r2.bucket}/${key}`);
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
  };
}
