import { createInMemoryStore, type RecipeStore } from '../store.js';
import { createInMemoryGroupStore, type GroupStore } from './group-store.js';

/** Recettes et groupes en mémoire, l'un lisant les adhésions de l'autre. */
export function createInMemoryRecipesAndGroups(): {
  readonly store: RecipeStore;
  readonly groups: GroupStore;
} {
  const groups = createInMemoryGroupStore();
  return { store: createInMemoryStore(groups), groups };
}
