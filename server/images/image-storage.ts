import type { UploadContentType } from '../../src/app/core/models/upload.model.js';

interface PresignPutRequest {
  readonly key: string;
  readonly contentType: UploadContentType;
  readonly byteSize: number;
}

/** Frontière d'I/O vers le stockage d'objets des photos. */
export interface ImageStorage {
  /** URL d'envoi à usage court, signée pour ce type, cette taille et une écriture unique. */
  presignPut(request: PresignPutRequest): Promise<{ readonly url: string }>;
}
