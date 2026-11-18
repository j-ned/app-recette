import type { CoMembership } from '../messages/message-store.js';
import { createInMemoryStore, type RecipeStore } from '../store.js';
import { createInMemoryGroupStore, type GroupStore } from './group-store.js';

/** Recettes et groupes en mémoire, l'un lisant les adhésions de l'autre, l'autre libérant les recettes du premier. */
export function createInMemoryRecipesAndGroups(): {
  readonly store: RecipeStore;
  readonly groups: GroupStore & CoMembership;
} {
  const groups = createInMemoryGroupStore({
    privatize: (groupId, author) => {
      store.privatize(groupId, author);
    },
  });
  const store = createInMemoryStore(groups);
  return { store, groups };
}
