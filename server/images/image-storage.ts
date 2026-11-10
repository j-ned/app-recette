import type { UploadContentType } from '../../src/app/core/models/upload.model.js';

interface PresignPutRequest {
  readonly key: string;
  readonly contentType: UploadContentType;
  readonly byteSize: number;
}

export interface ObjectHead {
  readonly size: number;
  readonly contentType: string;
  /** Tel que rendu par le stockage, guillemets compris : il est renvoyé tel quel en `if-match`. */
  readonly etag: string;
}

export type CopyOutcome = 'copied' | 'source-changed' | 'source-missing';

export interface StoredObject {
  readonly body: ReadableStream<Uint8Array>;
  readonly contentType: string;
}

/** Panne du stockage d'objets ; le message ne porte que l'opération et le statut. */
export class R2Failure extends Error {
  override readonly name = 'R2Failure';
  /** Statut HTTP rendu par le stockage ; `null` s'il n'a pas répondu ou a répondu sans erreur. */
  readonly status: number | null;

  constructor(message: string, { status, ...options }: ErrorOptions & { status?: number } = {}) {
    super(message, options);
    this.status = status ?? null;
  }
}

/** Frontière d'I/O vers le stockage d'objets des photos. */
export interface ImageStorage {
  /** URL d'envoi à usage court, signée pour ce type, cette taille et une écriture unique. */
  presignPut(request: PresignPutRequest): Promise<{ readonly url: string }>;
  head(key: string): Promise<ObjectHead | null>;
  /** `changed` : l'objet n'a plus l'ETag `ifMatch` examiné. */
  readPrefix(key: string, length: number, ifMatch?: string): Promise<Uint8Array | 'changed' | null>;
  /** Copie côté stockage, seulement si la source a toujours l'ETag `ifMatch`. */
  copy(request: {
    readonly from: string;
    readonly to: string;
    readonly ifMatch: string;
  }): Promise<CopyOutcome>;
  /** Idempotent : un objet déjà absent n'est pas une erreur. */
  delete(key: string): Promise<void>;
  get(key: string): Promise<StoredObject | null>;
}
