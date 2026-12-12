import { Pipe, type PipeTransform } from '@angular/core';

/** Largeurs proposées au navigateur, qui choisit selon `sizes` et la densité de l'écran. */
export const PHOTO_WIDTHS = [320, 480, 640, 960] as const;

/** Largeur de repli d'une carte, pour un navigateur qui ignore `srcset`. */
export const CARD_PHOTO_WIDTH = 640;

// Seul hôte qui redimensionne à la demande (Imgix derrière) : les autres photos restent telles quelles.
const RESIZABLE_HOST = 'images.unsplash.com';

const resizableUrl = (url: string): URL | null => {
  if (!URL.canParse(url)) return null;
  const parsed = new URL(url);
  return parsed.protocol === 'https:' && parsed.hostname === RESIZABLE_HOST ? parsed : null;
};

const withWidth = (resizable: URL, width: number): string => {
  const sized = new URL(resizable);
  sized.searchParams.set('w', String(width));
  sized.searchParams.set('q', '75');
  sized.searchParams.set('auto', 'format');
  return sized.href;
};

export const resizedPhoto = (url: string, width: number): string => {
  const resizable = resizableUrl(url);
  return resizable === null ? url : withWidth(resizable, width);
};

export const photoSrcset = (url: string): string | null => {
  const resizable = resizableUrl(url);
  if (resizable === null) return null;
  return PHOTO_WIDTHS.map((width) => `${withWidth(resizable, width)} ${String(width)}w`).join(', ');
};

@Pipe({ name: 'resizedPhoto' })
export class ResizedPhotoPipe implements PipeTransform {
  transform(url: string, width: number = CARD_PHOTO_WIDTH): string {
    return resizedPhoto(url, width);
  }
}

@Pipe({ name: 'photoSrcset' })
export class PhotoSrcsetPipe implements PipeTransform {
  transform(url: string): string | null {
    return photoSrcset(url);
  }
}
