import type { Context } from 'hono';
import { problem } from '../problem.js';
import type { PhotoLibrary } from './photo-library.js';

type PhotoRefusal = Extract<
  Awaited<ReturnType<PhotoLibrary['attach']>>,
  { kind: 'rejected' }
>['reason'];

const PHOTO_REFUSALS = {
  'not-found': { title: 'Photo introuvable', code: 'UPLOAD_NOT_FOUND' },
  incomplete: { title: 'Photo pas encore reçue', code: 'UPLOAD_INCOMPLETE' },
  'too-large': { title: 'Photo non conforme à l’envoi annoncé', code: 'IMAGE_TOO_LARGE' },
  'type-mismatch': { title: 'Photo refusée', code: 'IMAGE_REJECTED' },
  'not-an-image': { title: 'Photo refusée', code: 'IMAGE_REJECTED' },
} as const satisfies Record<PhotoRefusal, { title: string; code: string }>;

export function photoRefused(c: Context, reason: PhotoRefusal): Response {
  return problem(c, { ...PHOTO_REFUSALS[reason], status: 422 });
}

export function photosUnavailable(c: Context): Response {
  return problem(c, {
    title: 'Envoi de photo indisponible',
    status: 503,
    code: 'UPLOADS_UNAVAILABLE',
  });
}

/**
 * Enregistre l'usage d'une photo associée ; s'il échoue ou ne trouve plus sa cible (`null`),
 * l'association est défaite.
 */
export async function withPhotoReleasedOnFailure<T>(
  photos: PhotoLibrary,
  photo: Parameters<PhotoLibrary['release']>[0],
  record: () => Promise<T>,
): Promise<T> {
  const recorded = await record().catch(async (error: unknown) => {
    try {
      await photos.release(photo);
    } catch (releaseError) {
      throw new AggregateError([error, releaseError], 'Usage non enregistré, photo non libérée', {
        cause: releaseError,
      });
    }
    throw error;
  });
  if (recorded === null) await photos.release(photo);
  return recorded;
}
