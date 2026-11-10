import type { UploadTicket } from '../../src/app/core/models/upload.model.js';
import type {
  CopyOutcome,
  ImageStorage,
  ObjectHead,
  StoredObject,
} from '../images/image-storage.js';

type PresignRequest = Parameters<ImageStorage['presignPut']>[0];
type CopyRequest = Parameters<ImageStorage['copy']>[0];

interface MemoryObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly etag: string;
}

export interface StorageOperation {
  readonly op: 'head' | 'readPrefix' | 'copy' | 'delete' | 'get';
  readonly key: string;
}

export const IN_MEMORY_R2_ORIGIN = 'https://r2.test';

/**
 * R2 doublé en mémoire. Comme R2, le type signé est imposé à l'envoi et l'écriture est unique ;
 * la taille signée ne l'est pas (R2 ne documente pas son contrôle) : seule la vérification serveur
 * la garantit.
 */
export class InMemoryImageStorage implements ImageStorage {
  private readonly requests: PresignRequest[] = [];
  private readonly requestByUrl = new Map<string, PresignRequest>();
  private readonly objects = new Map<string, MemoryObject>();
  private readonly log: StorageOperation[] = [];
  private writes = 0;

  get presigned(): readonly PresignRequest[] {
    return [...this.requests];
  }

  get operations(): readonly StorageOperation[] {
    return [...this.log];
  }

  get keys(): readonly string[] {
    return [...this.objects.keys()].sort();
  }

  objectAt(key: string): { readonly bytes: Uint8Array; readonly contentType: string } | undefined {
    const object = this.objects.get(key);
    return object && { bytes: object.bytes, contentType: object.contentType };
  }

  /** Dépose un objet comme s'il existait déjà dans le bucket. */
  put(key: string, bytes: Uint8Array, contentType: string): void {
    this.write(key, bytes, contentType);
  }

  /** PUT du navigateur sur l'URL du ticket, avec les en-têtes signés du ticket. */
  receiveBrowserPut(
    ticket: Pick<UploadTicket, 'uploadUrl'>,
    bytes: Uint8Array,
  ): 'stored' | 'precondition-failed' {
    const request = this.requestByUrl.get(ticket.uploadUrl);
    if (!request) throw new Error(`aucune autorisation d’envoi pour ${ticket.uploadUrl}`);
    if (this.objects.has(request.key)) return 'precondition-failed';
    this.write(request.key, bytes, request.contentType);
    return 'stored';
  }

  presignPut(request: PresignRequest) {
    const url = presignedUrlOf(request.key);
    this.requests.push(request);
    this.requestByUrl.set(url, request);
    return Promise.resolve({ url });
  }

  head(key: string): Promise<ObjectHead | null> {
    this.log.push({ op: 'head', key });
    const object = this.objects.get(key);
    return Promise.resolve(
      object
        ? { size: object.bytes.byteLength, contentType: object.contentType, etag: object.etag }
        : null,
    );
  }

  readPrefix(key: string, length: number): Promise<Uint8Array | null> {
    this.log.push({ op: 'readPrefix', key });
    return Promise.resolve(this.objects.get(key)?.bytes.slice(0, length) ?? null);
  }

  copy({ from, to, ifMatch }: CopyRequest): Promise<CopyOutcome> {
    this.log.push({ op: 'copy', key: from });
    const source = this.objects.get(from);
    if (!source) return Promise.resolve('source-missing');
    if (source.etag !== ifMatch) return Promise.resolve('source-changed');
    this.write(to, source.bytes, source.contentType);
    return Promise.resolve('copied');
  }

  delete(key: string): Promise<void> {
    this.log.push({ op: 'delete', key });
    this.objects.delete(key);
    return Promise.resolve();
  }

  get(key: string): Promise<StoredObject | null> {
    this.log.push({ op: 'get', key });
    const object = this.objects.get(key);
    return Promise.resolve(
      object ? { body: streamOf(object.bytes), contentType: object.contentType } : null,
    );
  }

  private write(key: string, bytes: Uint8Array, contentType: string): void {
    this.writes += 1;
    this.objects.set(key, {
      bytes: bytes.slice(),
      contentType,
      etag: `"etag-${String(this.writes)}"`,
    });
  }
}

const streamOf = (bytes: Uint8Array): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.slice());
      controller.close();
    },
  });

export const presignedUrlOf = (key: string): string =>
  `${IN_MEMORY_R2_ORIGIN}/photos/${key}?X-Amz-Expires=300&X-Amz-Signature=doublure`;
