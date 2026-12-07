import { assert, beforeEach, describe, expect, it } from 'vitest';
import { eraseAccountData } from '../account/account-erasure.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryCommentStore } from '../feedback/comment-store.js';
import { createInMemoryVoteStore } from '../feedback/vote-store.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import { createInMemoryMessageStore } from '../messages/message-store.js';
import type { Clock } from '../rate-limit.js';
import { InMemoryImageStorage } from '../testing/in-memory-image-storage.js';
import { TEST_PHOTOS_BASE_URL } from '../testing/test-photos.js';
import { aCreateUploadInput, photoBytes } from '../testing/upload-builder.js';
import type { CopyOutcome, ImageStorage } from './image-storage.js';
import { createPhotoLibrary, type PhotoLibrary } from './photo-library.js';
import { createInMemoryUploadStore, UploadIdSchema, type UploadStore } from './upload-store.js';
import type { UploadPurpose } from '../../src/app/core/models/upload.model.js';

const ana = UserIdSchema.parse('user-ana');
const NOW = Date.UTC(2026, 10, 9, 12, 0, 0);
const clock: Clock = { now: () => NOW };

/** Stockage dont la prochaine copie est précédée d'un événement concurrent. */
class InterleavedCopyStorage extends InMemoryImageStorage {
  beforeNextCopy: (() => Promise<void>) | null = null;

  override async copy(request: Parameters<ImageStorage['copy']>[0]): Promise<CopyOutcome> {
    const concurrent = this.beforeNextCopy;
    this.beforeNextCopy = null;
    await concurrent?.();
    return super.copy(request);
  }
}

describe('Photo attachée pendant l’effacement du compte', () => {
  let storage: InterleavedCopyStorage;
  let uploads: UploadStore;
  let photos: PhotoLibrary;

  beforeEach(() => {
    storage = new InterleavedCopyStorage();
    uploads = createInMemoryUploadStore();
    photos = createPhotoLibrary({ storage, uploads, clock, publicBaseUrl: TEST_PHOTOS_BASE_URL });
  });

  const uploaded = async (owner: UserId, purpose: UploadPurpose) => {
    const issued = await photos.issueTicket(owner, aCreateUploadInput({ purpose }));
    assert(issued.kind === 'issued', 'ticket refusé');
    storage.receiveBrowserPut(issued.ticket, photoBytes('webp'));
    return { id: UploadIdSchema.parse(issued.ticket.id) };
  };

  it.each(['avatar', 'recipe'] as const)(
    'ne laisse aucun objet %s quand le compte est effacé pendant la copie définitive',
    async (purpose) => {
      const ticket = await uploaded(ana, purpose);
      storage.beforeNextCopy = () => photos.eraseAllOf(ana);

      const attached = await photos.attach(ana, purpose, ticket.id);

      expect(attached).toEqual({ kind: 'rejected', reason: 'not-found' });
      expect(storage.keys).toEqual([]);
      expect(await uploads.listOwnedBy(ana)).toEqual([]);
    },
  );

  it('ne laisse aucune copie de photo quand le compte est effacé pendant la duplication', async () => {
    const ticket = await uploaded(ana, 'recipe');
    const original = await photos.attach(ana, 'recipe', ticket.id);
    assert(original.kind === 'attached', 'photo d’origine non attachée');
    storage.beforeNextCopy = () => photos.eraseAllOf(ana);

    const copy = await photos.duplicate(ana, 'recipe', original.publicUrl);

    expect(copy).toEqual({ kind: 'unavailable' });
    expect(storage.keys).toEqual([]);
    expect(await uploads.listOwnedBy(ana)).toEqual([]);
  });

  it('efface aussi la photo envoyée pendant que le reste du compte s’effaçait', async () => {
    const { store: recipes, groups } = createInMemoryRecipesAndGroups();
    const erase = eraseAccountData({
      recipes,
      favorites: createInMemoryFavoriteStore(recipes),
      comments: createInMemoryCommentStore(recipes),
      votes: createInMemoryVoteStore(recipes),
      messages: createInMemoryMessageStore(groups),
      photos,
      clock,
      groups: {
        // Étape qui suit le premier balayage des photos : la session du compte est encore valide.
        async leaveAll(userId, at) {
          const ticket = await uploaded(userId, 'avatar');
          await photos.attach(userId, 'avatar', ticket.id);
          return groups.leaveAll(userId, at);
        },
      },
    });

    await erase(ana);

    expect(storage.keys).toEqual([]);
    expect(await uploads.listOwnedBy(ana)).toEqual([]);
  });
});
