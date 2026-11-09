import { DOCUMENT, Injectable, inject } from '@angular/core';
import type { UploadContentType } from '../../../core/models/upload.model';
import type { EncodeTarget, EncodedImage, ImageEncoder } from '../domain/image-encoder';
import { centerSquare, fitWithin } from '../domain/image-sizing';

const toBlob = (
  canvas: HTMLCanvasElement,
  type: UploadContentType,
  quality: number,
): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob === null) reject(new Error('Encodage de la photo impossible'));
        else resolve(blob);
      },
      type,
      quality,
    );
  });

@Injectable()
export class CanvasImageEncoder implements ImageEncoder {
  private readonly document = inject(DOCUMENT);

  async encode(file: File, target: EncodeTarget): Promise<EncodedImage> {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const canvas = this.document.createElement('canvas');
    try {
      this.draw(canvas, bitmap, target);
      return await this.compress(canvas, target.quality);
    } finally {
      bitmap.close();
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  private draw(canvas: HTMLCanvasElement, bitmap: ImageBitmap, target: EncodeTarget): void {
    const context = canvas.getContext('2d');
    if (context === null) throw new Error('Canvas 2D indisponible');
    if (target.fit === 'square') {
      const { x, y, size } = centerSquare(bitmap.width, bitmap.height);
      const edge = Math.min(size, target.edge);
      canvas.width = edge;
      canvas.height = edge;
      this.paintBackground(context, edge, edge);
      context.drawImage(bitmap, x, y, size, size, 0, 0, edge, edge);
    } else {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, target.edge);
      canvas.width = width;
      canvas.height = height;
      this.paintBackground(context, width, height);
      context.drawImage(bitmap, 0, 0, width, height);
    }
  }

  // Sans fond opaque, les zones transparentes deviennent noires dans le repli JPEG.
  private paintBackground(context: CanvasRenderingContext2D, width: number, height: number): void {
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
  }

  private async compress(canvas: HTMLCanvasElement, quality: number): Promise<EncodedImage> {
    const webp = await toBlob(canvas, 'image/webp', quality);
    if (webp.type === 'image/webp') return { blob: webp, contentType: 'image/webp' };
    const jpeg = await toBlob(canvas, 'image/jpeg', quality);
    if (jpeg.type !== 'image/jpeg') throw new Error('Encodage JPEG indisponible');
    return { blob: jpeg, contentType: 'image/jpeg' };
  }
}
