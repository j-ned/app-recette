import { drizzle } from 'drizzle-orm/pglite';
import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import * as schema from '../db/schema.js';
import type { Transact } from '../db/transactions.js';
import { seedRecipes } from '../db/seed-data.js';
import { createInMemoryFavoriteStore, type FavoriteStore } from '../favorites/favorite-store.js';
import { type CommentStore, createInMemoryCommentStore } from '../feedback/comment-store.js';
import { createInMemoryVoteStore, type VoteStore } from '../feedback/vote-store.js';
import type { GroupId, GroupMemberIdentity, GroupStore } from '../groups/group-store.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import type { RecipeStore } from '../store.js';
import { aCreateGroupInput } from './group-builder.js';
import { MATRIX_HIDDEN_AT } from './moderation.js';
import { migratedPglite } from './pglite.js';
import { aCreateRecipeInput } from './recipe-builder.js';

const person = (id: string, name: string): GroupMemberIdentity => ({
  id: UserIdSchema.parse(id),
  name,
});

export const ana = person('user-ana', 'Ana');
export const bob = person('user-bob', 'Bob');
export const cleo = person('user-cleo', 'Cléo');
export const eve = person('user-eve', 'Ève');
export const admin = person('user-admin', 'Admin');
export const adminMartin = person('user-admin-martin', 'Admin Martin');

const PEOPLE = [ana, bob, cleo, eve, admin, adminMartin];

export const GROUP_NAME = 'Famille Martin';

const SEEDED_AT = new Date('2026-11-14T09:00:00.000Z');
const LINK_EXPIRY = new Date('2026-11-21T09:00:00.000Z');
const MARTIN_LINK = 'M'.repeat(43);

export interface AudienceHarness {
  readonly recipes: RecipeStore;
  readonly groups: GroupStore;
  readonly comments: CommentStore;
  readonly votes: VoteStore;
  readonly favorites: FavoriteStore;
  readonly dispose: () => Promise<void>;
}

function memoryHarness(): Promise<AudienceHarness> {
  const { store, groups } = createInMemoryRecipesAndGroups();
  return Promise.resolve({
    recipes: store,
    groups,
    comments: createInMemoryCommentStore(store),
    votes: createInMemoryVoteStore(store),
    favorites: createInMemoryFavoriteStore(store),
    dispose: () => Promise.resolve(),
  });
}

export interface PgliteAudienceHarness extends AudienceHarness {
  readonly db: AppDatabase;
  /** Instructions SQL émises depuis la dernière remise à zéro (`statements.length = 0`). */
  readonly statements: string[];
}

export async function pgliteAudienceHarness(): Promise<PgliteAudienceHarness> {
  const client = await migratedPglite();
  const statements: string[] = [];
  const db = drizzle({
    client,
    schema,
    logger: {
      logQuery: (query) => {
        statements.push(query);
      },
    },
  });
  await seedRecipes(db, INITIAL_RECIPES);
  await db
    .insert(schema.users)
    .values(PEOPLE.map(({ id, name }) => ({ id, name, email: `${id}@famille.example` })));
  const transact: Transact = (work) => db.transaction(work);
  return {
    db,
    statements,
    recipes: createDrizzleStore(db, transact),
    groups: createDrizzleGroupStore(db, transact),
    comments: createDrizzleCommentStore(db),
    votes: createDrizzleVoteStore(db),
    favorites: createDrizzleFavoriteStore(db),
    dispose: () => client.close(),
  };
}

export const audienceHarnesses: Record<string, () => Promise<AudienceHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteAudienceHarness,
};

export interface GroupAudience {
  readonly group: GroupId;
  readonly otherGroup: GroupId;
  readonly publicVisible: string;
  readonly publicHidden: string;
  readonly groupVisible: string;
  readonly groupHidden: string;
}

export async function createdGroup(
  groups: GroupStore,
  owner: GroupMemberIdentity,
  name: string,
): Promise<GroupId> {
  const outcome = await groups.create(owner, aCreateGroupInput({ name }), SEEDED_AT);
  assert(outcome.kind === 'created', `création du groupe ${name} refusée`);
  return outcome.group.id;
}

export async function createdInGroup(
  recipes: RecipeStore,
  title: string,
  group: GroupId,
  author: GroupMemberIdentity = ana,
): Promise<string> {
  const created = await recipes.createInGroup(aCreateRecipeInput({ title }), author.id, group);
  assert(created, `recette « ${title} » refusée pour le groupe`);
  return created.id;
}

/**
 * Famille Martin : Ana (propriétaire), Cléo et Admin Martin membres, Ève partie ; Bob possède un
 * autre groupe ; Admin n'est membre de rien. Ana publie une recette publique et une de groupe,
 * chacune visible et masquée.
 */
export async function seedGroupAudience(harness: AudienceHarness): Promise<GroupAudience> {
  const { groups, recipes } = harness;
  const group = await createdGroup(groups, ana, GROUP_NAME);
  const otherGroup = await createdGroup(groups, bob, 'Amis du jeudi');
  const issued = await groups.issueInvitation(group, ana.id, {
    tokenHash: MARTIN_LINK,
    at: SEEDED_AT,
    expiresAt: LINK_EXPIRY,
  });
  assert(issued.kind === 'done', 'lien d’invitation refusé');
  for (const member of [cleo, eve, adminMartin]) {
    const joined = await groups.join(MARTIN_LINK, member, SEEDED_AT);
    assert(joined.kind === 'joined', `adhésion de ${member.name} refusée`);
  }
  const left = await groups.leave(group, eve.id);
  assert(left.kind === 'left', 'départ d’Ève refusé');

  const publicVisible = await recipes.create(aCreateRecipeInput({ title: 'Tarte d’Ana' }), ana.id);
  const publicHidden = await recipes.create(aCreateRecipeInput({ title: 'Soupe d’Ana' }), ana.id);
  const groupVisible = await createdInGroup(recipes, 'Gratin des Martin', group);
  const groupHidden = await createdInGroup(recipes, 'Clafoutis des Martin', group);
  await recipes.setHidden(publicHidden.id, { at: MATRIX_HIDDEN_AT });
  await recipes.setHidden(groupHidden, { at: MATRIX_HIDDEN_AT });
  return {
    group,
    otherGroup,
    publicVisible: publicVisible.id,
    publicHidden: publicHidden.id,
    groupVisible,
    groupHidden,
  };
}
