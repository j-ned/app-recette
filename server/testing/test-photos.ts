import { createPhotoLibrary } from '../images/photo-library.js';
import { createInMemoryUploadStore, type UploadStore } from '../images/upload-store.js';
import { type Clock, systemClock } from '../rate-limit.js';
import { InMemoryImageStorage } from './in-memory-image-storage.js';
import { TEST_ORIGIN } from './test-app.js';

export const TEST_PHOTOS_BASE_URL = `${TEST_ORIGIN}/photos`;

/** Photos configurées sur des doublures, servies sous `/photos` de l'origine de l'application. */
export function withPhotos({
  clock = systemClock,
  storage = new InMemoryImageStorage(),
  uploads = createInMemoryUploadStore(),
}: {
  readonly clock?: Clock;
  readonly storage?: InMemoryImageStorage;
  readonly uploads?: UploadStore;
} = {}) {
  const photos = createPhotoLibrary({
    storage,
    uploads,
    clock,
    publicBaseUrl: TEST_PHOTOS_BASE_URL,
  });
  return { photos, storage, uploads };
}
