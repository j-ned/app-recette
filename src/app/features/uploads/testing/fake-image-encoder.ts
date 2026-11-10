import type { UploadContentType } from '../../../core/models/upload.model';
import { type EncodeTarget, type EncodedImage, ImageEncoder } from '../domain/image-encoder';

type Outcome = (file: File, target: EncodeTarget) => EncodedImage | Error;

export interface EncodeCall {
  readonly file: File;
  readonly target: EncodeTarget;
}

export const encodedImage = (
  size: number,
  contentType: UploadContentType = 'image/webp',
): EncodedImage => ({
  blob: new Blob([new Uint8Array(size)], { type: contentType }),
  contentType,
});

export const aPhotoFile = (name = 'tarte.jpg', size = 2_400_000): File =>
  new File([new Uint8Array(size)], name, { type: 'image/jpeg' });

export class FakeImageEncoder extends ImageEncoder {
  readonly calls: EncodeCall[] = [];
  private outcome: Outcome = () => encodedImage(245_760);

  override encode(file: File, target: EncodeTarget): Promise<EncodedImage> {
    this.calls.push({ file, target });
    const result = this.outcome(file, target);
    return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
  }

  producing(outcome: Outcome): this {
    this.outcome = outcome;
    return this;
  }
}
