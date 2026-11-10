import type { UploadContentType } from '../../../core/models/upload.model';

export interface EncodeTarget {
  readonly fit: 'within' | 'square';
  readonly edge: number;
  readonly quality: number;
}

export interface EncodedImage {
  readonly blob: Blob;
  readonly contentType: UploadContentType;
}

export abstract class ImageEncoder {
  abstract encode(file: File, target: EncodeTarget): Promise<EncodedImage>;
}
