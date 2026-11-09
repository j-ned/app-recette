import type { ImageStorage } from '../images/image-storage.js';

type PresignRequest = Parameters<ImageStorage['presignPut']>[0];

export const IN_MEMORY_R2_ORIGIN = 'https://r2.test';

/** R2 doublé en mémoire : chaque autorisation d'envoi demandée est retenue. */
export class InMemoryImageStorage implements ImageStorage {
  private readonly requests: PresignRequest[] = [];

  get presigned(): readonly PresignRequest[] {
    return [...this.requests];
  }

  presignPut(request: PresignRequest) {
    this.requests.push(request);
    return Promise.resolve({ url: presignedUrlOf(request.key) });
  }
}

export const presignedUrlOf = (key: string): string =>
  `${IN_MEMORY_R2_ORIGIN}/photos/${key}?X-Amz-Expires=300&X-Amz-Signature=doublure`;
