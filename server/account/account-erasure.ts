import type { UserId } from '../auth/auth-service.js';
import type { CommentStore } from '../feedback/comment-store.js';
import type { VoteStore } from '../feedback/vote-store.js';
import type { FavoriteStore } from '../favorites/favorite-store.js';
import type { GroupStore } from '../groups/group-store.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import type { MessageStore } from '../messages/message-store.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';

interface ErasurePorts {
  readonly recipes: RecipeStore;
  readonly favorites: FavoriteStore;
  readonly comments: CommentStore;
  readonly votes: VoteStore;
  readonly groups: Pick<GroupStore, 'leaveAll'>;
  readonly messages: Pick<MessageStore, 'eraseParticipant'>;
  readonly photos?: Pick<PhotoLibrary, 'eraseAllOf'> | undefined;
  readonly clock: Clock;
}

/**
 * Sans transaction : chaque étape est idempotente, une demande relancée termine l'effacement.
 * Les photos partent en premier : une panne de stockage laisse le compte entier. Elles sont
 * balayées une seconde fois à la fin : la session reste valide pendant l'effacement et a pu envoyer
 * une photo après le premier passage.
 */
export function eraseAccountData({
  recipes,
  favorites,
  comments,
  votes,
  photos,
  groups,
  messages,
  clock,
}: ErasurePorts) {
  return async (userId: UserId): Promise<void> => {
    await photos?.eraseAllOf(userId);
    // Avant la cascade de la suppression du compte, qui effacerait ses adhésions sans transmettre la propriété.
    await groups.leaveAll(userId, new Date(clock.now()));
    await messages.eraseParticipant(userId);
    await favorites.clear(userId);
    await votes.clear(userId);
    await comments.clearAuthoredBy(userId);
    await recipes.deleteAllOwnedBy(userId);
    await photos?.eraseAllOf(userId);
  };
}
