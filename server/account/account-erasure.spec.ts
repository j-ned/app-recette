import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import * as schema from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import { createInMemoryFavoriteStore, type FavoriteStore } from '../favorites/favorite-store.js';
import { type CommentStore, createInMemoryCommentStore } from '../feedback/comment-store.js';
import { createInMemoryVoteStore, type VoteStore } from '../feedback/vote-store.js';
import { type GroupMemberIdentity, type GroupStore } from '../groups/group-store.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import {
  type ConversationId,
  createInMemoryMessageStore,
  type MessageStore,
} from '../messages/message-store.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import { aSendMessageInput, joinGroup } from '../testing/messages.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { eraseAccountData } from './account-erasure.js';
import { migratedPglite } from '../testing/pglite.js';
import { memberScope, publicScope, unrestrictedScope } from '../testing/read-scopes.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');
const cleo = UserIdSchema.parse('user-cleo');

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const COMMENTED_AT = new Date(Date.UTC(2026, 10, 11, 10, 0, 0));
const ALL = { after: null, limit: 50 };

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

const ERASED_AT = Date.UTC(2031, 5, 15, 3, 0, 0);
const erasureClock: Clock = { now: () => ERASED_AT };

interface ErasureHarness {
  readonly recipes: RecipeStore;
  readonly favorites: FavoriteStore;
  readonly comments: CommentStore;
  readonly votes: VoteStore;
  readonly groups: GroupStore;
  readonly messages: MessageStore;
  readonly clock: Clock;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<ErasureHarness> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: ana, name: 'Ana', email: 'ana@famille.example' },
    { id: bob, name: 'Bob', email: 'bob@famille.example' },
    { id: cleo, name: 'Cléo', email: 'cleo@famille.example' },
  ]);
  return {
    recipes: createDrizzleStore(db, (work) => db.transaction(work)),
    favorites: createDrizzleFavoriteStore(db),
    comments: createDrizzleCommentStore(db),
    votes: createDrizzleVoteStore(db),
    groups: createDrizzleGroupStore(db, (work) => db.transaction(work)),
    messages: createDrizzleMessageStore(db),
    clock: erasureClock,
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<ErasureHarness> {
  const { store: recipes, groups } = createInMemoryRecipesAndGroups();
  return Promise.resolve({
    recipes,
    favorites: createInMemoryFavoriteStore(recipes),
    comments: createInMemoryCommentStore(recipes),
    votes: createInMemoryVoteStore(recipes),
    groups,
    messages: createInMemoryMessageStore(groups),
    clock: erasureClock,
    dispose: () => Promise.resolve(),
  });
}

const harnesses: Record<string, () => Promise<ErasureHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('eraseAccountData — %s', (_name, makeHarness) => {
  let harness: ErasureHarness;

  beforeEach(async () => {
    harness = await makeHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const seedTwoAccounts = async () => {
    const { recipes, favorites } = harness;
    const anaRecipe = await recipes.create(aCreateRecipeInput({ title: 'Tarte aux pommes' }), ana);
    const bobRecipe = await recipes.create(aCreateRecipeInput({ title: 'Gratin de Bob' }), bob);
    await favorites.add(ana, demo, unrestrictedScope);
    await favorites.add(ana, bobRecipe.id, unrestrictedScope);
    await favorites.add(bob, anaRecipe.id, unrestrictedScope);
    await favorites.add(bob, demo, unrestrictedScope);
    return { anaRecipe, bobRecipe };
  };

  it('efface les recettes et les favoris du compte, sans toucher à ceux d’un autre ni aux démos', async () => {
    const { bobRecipe } = await seedTwoAccounts();

    await eraseAccountData(harness)(ana);

    expect(await harness.recipes.listOwnedBy(ana, 10)).toEqual([]);
    expect(await harness.favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await harness.recipes.listOwnedBy(bob, 10)).toEqual([bobRecipe]);
    expect(await harness.favorites.list(bob, memberScope(bob))).toEqual([demo]);
    expect(sorted((await harness.recipes.getAll(publicScope)).map((recipe) => recipe.id))).toEqual(
      sorted([...INITIAL_RECIPES.map((recipe) => recipe.id), bobRecipe.id]),
    );
  });

  it('efface les commentaires et les votes du compte, et les commentaires d’autrui sous ses recettes, sans toucher au reste', async () => {
    const { anaRecipe, bobRecipe } = await seedTwoAccounts();
    const { comments, votes } = harness;
    const comment = async (recipeId: string, author: UserId, name: string, body: string) => {
      const created = await comments.create(
        recipeId,
        { id: author, name },
        aCommentInput({ body }),
        COMMENTED_AT,
        unrestrictedScope,
      );
      assert(created, `commentaire refusé sur ${recipeId}`);
      return created;
    };
    await comment(demo, ana, 'Ana', 'Ana sur la démo');
    await comment(bobRecipe.id, ana, 'Ana', 'Ana sur le gratin');
    const bobOnDemo = await comment(demo, bob, 'Bob', 'Bob sur la démo');
    await comment(anaRecipe.id, bob, 'Bob', 'Bob sur la tarte');
    await votes.cast(ana, demo, 1, unrestrictedScope);
    await votes.cast(ana, bobRecipe.id, -1, unrestrictedScope);
    await votes.cast(bob, demo, 1, unrestrictedScope);
    await votes.cast(bob, anaRecipe.id, 1, unrestrictedScope);

    await eraseAccountData(harness)(ana);

    expect(await comments.page(demo, ALL, unrestrictedScope)).toEqual({
      items: [bobOnDemo],
      next: null,
    });
    expect(await comments.page(bobRecipe.id, ALL, unrestrictedScope)).toEqual({
      items: [],
      next: null,
    });
    expect(await comments.page(anaRecipe.id, ALL, unrestrictedScope)).toEqual({
      items: [],
      next: null,
    });
    expect(await votes.tally(demo, ana, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: null });
    expect(await votes.tally(demo, bob, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
    expect(await votes.tally(bobRecipe.id, bob, unrestrictedScope)).toEqual({
      up: 0,
      down: 0,
      mine: null,
    });
  });

  it('se relance sans erreur après un effacement complet', async () => {
    await seedTwoAccounts();
    const erase = eraseAccountData(harness);
    await erase(ana);

    await erase(ana);

    expect(await harness.recipes.listOwnedBy(ana, 10)).toEqual([]);
    expect(await harness.favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await harness.favorites.list(bob, memberScope(bob))).toEqual([demo]);
  });

  it('termine un effacement interrompu après la suppression des recettes', async () => {
    await seedTwoAccounts();
    await harness.recipes.deleteAllOwnedBy(ana);

    await eraseAccountData(harness)(ana);

    expect(await harness.favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await harness.recipes.listOwnedBy(ana, 10)).toEqual([]);
  });

  it('quitte les groupes du compte effacé : transmis au plus ancien membre, supprimés s’il y était seul, sans toucher aux groupes des autres', async () => {
    const { groups } = harness;
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 14, 9, minute, 0));
    const identity = (id: UserId, name: string): GroupMemberIdentity => ({ id, name });
    const link = (tokenHash: string, minute: number) => ({
      tokenHash,
      at: at(minute),
      expiresAt: new Date(at(minute).getTime() + 7 * 86_400_000),
    });
    const createdBy = async (owner: GroupMemberIdentity, name: string, minute: number) => {
      const outcome = await groups.create(owner, aCreateGroupInput({ name }), at(minute));
      assert(outcome.kind === 'created', `création refusée (${outcome.kind})`);
      return outcome.group.id;
    };
    const family = await createdBy(identity(ana, 'Ana'), 'Famille Martin', 0);
    await groups.issueInvitation(family, ana, link('A'.repeat(43), 1));
    await groups.join('A'.repeat(43), identity(bob, 'Bob'), at(2));
    await groups.join('A'.repeat(43), identity(cleo, 'Cléo'), at(3));
    const alone = await createdBy(identity(ana, 'Ana'), 'Carnet d’Ana', 4);
    await groups.issueInvitation(alone, ana, link('C'.repeat(43), 5));
    const bobs = await createdBy(identity(bob, 'Bob'), 'Amis du jeudi', 6);
    await groups.issueInvitation(bobs, bob, link('B'.repeat(43), 7));
    await groups.join('B'.repeat(43), identity(ana, 'Ana'), at(8));

    await eraseAccountData(harness)(ana);

    expect(await groups.listFor(ana)).toEqual([]);
    expect(await groups.listFor(bob)).toEqual([
      { id: bobs, name: 'Amis du jeudi', memberCount: 1, role: 'owner' },
      { id: family, name: 'Famille Martin', memberCount: 2, role: 'owner' },
    ]);
    expect(await groups.getForMember(family, cleo)).toMatchObject({
      members: [
        { id: bob, role: 'owner' },
        { id: cleo, role: 'member' },
      ],
      invitation: null,
    });
    expect((await groups.getForMember(bobs, bob))?.invitation).toEqual({
      expiresAt: '2026-11-21T09:07:00.000Z',
    });
    expect(await groups.previewInvitation('C'.repeat(43), cleo, at(9))).toEqual({
      kind: 'invalid',
    });
  });

  it('efface une autrice de recettes de groupe : ses recettes partent, celle de Cléo reste au groupe transmis', async () => {
    const { groups, recipes } = harness;
    const at = new Date(Date.UTC(2026, 10, 14, 9, 0, 0));
    const created = await groups.create(
      { id: ana, name: 'Ana' },
      aCreateGroupInput({ name: 'Famille Martin' }),
      at,
    );
    assert(created.kind === 'created', `création refusée (${created.kind})`);
    const family = created.group.id;
    await groups.issueInvitation(family, ana, {
      tokenHash: 'A'.repeat(43),
      at,
      expiresAt: new Date(at.getTime() + 7 * 86_400_000),
    });
    await groups.join('A'.repeat(43), { id: cleo, name: 'Cléo' }, at);
    await recipes.createInGroup(aCreateRecipeInput({ title: 'Gratin d’Ana' }), ana, family);
    const cleoRecipe = await recipes.createInGroup(
      aCreateRecipeInput({ title: 'Tarte de Cléo' }),
      cleo,
      family,
    );
    assert(cleoRecipe, 'recette de Cléo refusée pour le groupe');

    await eraseAccountData(harness)(ana);

    expect(await recipes.listOwnedBy(ana, 10)).toEqual([]);
    expect((await recipes.getById(cleoRecipe.id, memberScope(cleo)))?.audience).toEqual({
      kind: 'group',
      groupId: family,
      groupName: 'Famille Martin',
    });
    expect((await groups.getForMember(family, cleo))?.members).toMatchObject([
      { id: cleo, role: 'owner' },
    ]);
  });
  it('retient le compte effacé de tout nouveau groupe pendant dix minutes à l’heure de l’horloge', async () => {
    const eraseAna = eraseAccountData(harness);
    const anaIdentity: GroupMemberIdentity = { id: ana, name: 'Ana' };
    const createAt = (ms: number) =>
      harness.groups.create(anaIdentity, aCreateGroupInput(), new Date(ms));

    await eraseAna(ana);

    expect(await createAt(ERASED_AT + 10 * 60_000 - 1)).toEqual({ kind: 'account-closing' });
    expect((await createAt(ERASED_AT + 10 * 60_000)).kind).toBe('created');
  });

  describe('messagerie', () => {
    const at = (second: number) => new Date(Date.UTC(2026, 10, 16, 9, 0, second));
    const EMPTY = { items: [], next: null };
    const LIST = { after: null, limit: 20 };

    const opened = async (viewer: UserId, recipient: UserId): Promise<ConversationId> => {
      const outcome = await harness.messages.open(viewer, recipient, at(0));
      assert(outcome.kind === 'opened', 'conversation attendue');
      return outcome.id;
    };

    const sent = async (id: ConversationId, sender: UserId, body: string, second: number) => {
      const message = await harness.messages.send(
        id,
        sender,
        aSendMessageInput({ body }),
        at(second),
      );
      assert(message, `message « ${body} » refusé`);
      return message;
    };

    /** Famille Martin réunit Ana, Bob et Cléo ; Ana écrit à Cléo et à Bob, Bob écrit à Cléo. */
    const threeConversations = async () => {
      const ownerAna = { id: ana, name: 'Ana' };
      const created = await harness.groups.create(
        ownerAna,
        aCreateGroupInput({ name: 'Famille Martin' }),
        at(0),
      );
      assert(created.kind === 'created', `création refusée (${created.kind})`);
      await joinGroup(harness.groups, created.group.id, ownerAna, { id: bob, name: 'Bob' });
      await joinGroup(harness.groups, created.group.id, ownerAna, { id: cleo, name: 'Cléo' });
      const withCleo = await opened(ana, cleo);
      const withBob = await opened(bob, ana);
      const between = await opened(cleo, bob);
      await sent(withCleo, ana, 'Ana à Cléo', 1);
      await sent(withCleo, cleo, 'Cléo à Ana', 2);
      await sent(withBob, ana, 'Ana à Bob', 3);
      const kept = await sent(between, bob, 'Bob à Cléo', 4);
      return { withCleo, withBob, between, kept };
    };

    it('efface les conversations du compte pour les deux participants, messages de l’autre compris', async () => {
      const { withCleo, withBob } = await threeConversations();

      await eraseAccountData(harness)(ana);

      expect([
        await harness.messages.header(withCleo, cleo),
        await harness.messages.header(withBob, bob),
      ]).toEqual([null, null]);
      expect([
        await harness.messages.page(withCleo, cleo, LIST),
        await harness.messages.page(withBob, bob, LIST),
      ]).toEqual([EMPTY, EMPTY]);
      expect(await harness.messages.list(ana, LIST)).toEqual(EMPTY);
    });

    it('laisse intactes les conversations entre les autres comptes et ce qui leur reste à lire', async () => {
      const { between, kept } = await threeConversations();

      await eraseAccountData(harness)(ana);

      expect((await harness.messages.list(cleo, LIST)).items.map((item) => item.id)).toEqual([
        between,
      ]);
      expect(await harness.messages.page(between, cleo, LIST)).toEqual({
        items: [kept],
        next: null,
      });
      expect([
        await harness.messages.unreadCount(cleo),
        await harness.messages.unreadCount(bob),
      ]).toEqual([
        { count: 1, more: false },
        { count: 0, more: false },
      ]);
    });

    it('se relance sans erreur après un effacement complet de la messagerie', async () => {
      const { withCleo, between, kept } = await threeConversations();
      const erase = eraseAccountData(harness);
      await erase(ana);

      await erase(ana);

      expect(await harness.messages.header(withCleo, cleo)).toBeNull();
      expect(await harness.messages.page(between, bob, LIST)).toEqual({
        items: [kept],
        next: null,
      });
    });

    it('termine un effacement interrompu après l’étape de la messagerie', async () => {
      const { withCleo } = await threeConversations();
      await harness.favorites.add(ana, demo, unrestrictedScope);
      await harness.messages.eraseParticipant(ana);

      await eraseAccountData(harness)(ana);

      expect(await harness.messages.header(withCleo, cleo)).toBeNull();
      expect(await harness.favorites.list(ana, memberScope(ana))).toEqual([]);
    });
  });
});
