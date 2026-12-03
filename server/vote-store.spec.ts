import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from './auth/auth-service.js';
import { createDrizzleStore, type AppDatabase } from './db/drizzle-store.js';
import { createDrizzleVoteStore } from './db/drizzle-vote-store.js';
import * as schema from './db/schema.js';
import { seedRecipes } from './db/seed-data.js';
import { createInMemoryVoteStore, type VoteStore } from './feedback/vote-store.js';
import { createInMemoryStore, type RecipeStore } from './store.js';
import { MATRIX_HIDDEN_AT, seedRecipeVisibilityMatrix } from './testing/moderation.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { migratedPglite } from './testing/pglite.js';
import { memberScope, publicScope, unrestrictedScope } from './testing/read-scopes.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');
const cleo = UserIdSchema.parse('user-cleo');
const withoutVote = UserIdSchema.parse('user-sans-vote');

const [first, second] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(first && second, 'au moins deux recettes de démonstration');

const noVote = { up: 0, down: 0, mine: null };

interface VoteHarness {
  readonly votes: VoteStore;
  readonly recipes: RecipeStore;
  readonly dispose: () => Promise<void>;
}

interface PgliteVoteHarness extends VoteHarness {
  readonly db: AppDatabase;
}

async function pgliteHarness(): Promise<PgliteVoteHarness> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: ana, name: 'Ana', email: 'ana@famille.example' },
    { id: bob, name: 'Bob', email: 'bob@famille.example' },
    { id: cleo, name: 'Cléo', email: 'cleo@famille.example' },
  ]);
  return {
    db,
    votes: createDrizzleVoteStore(db),
    recipes: createDrizzleStore(db, (work) => db.transaction(work)),
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<VoteHarness> {
  const recipes = createInMemoryStore();
  return Promise.resolve({
    votes: createInMemoryVoteStore(recipes),
    recipes,
    dispose: () => Promise.resolve(),
  });
}

const harnesses: Record<string, () => Promise<VoteHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('VoteStore — %s', (_name, makeHarness) => {
  let harness: VoteHarness;
  let votes: VoteStore;

  beforeEach(async () => {
    harness = await makeHarness();
    votes = harness.votes;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('compte zéro pouce sur une recette sans vote, pour un visiteur comme pour un compte', async () => {
    expect(await votes.tally(first, null, unrestrictedScope)).toEqual(noVote);
    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual(noVote);
  });

  it('enregistre un pouce levé sur la seule recette votée', async () => {
    expect(await votes.cast(ana, first, 1, unrestrictedScope)).toBe(true);

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
    expect(await votes.tally(second, ana, unrestrictedScope)).toEqual(noVote);
  });

  it('enregistre un pouce baissé', async () => {
    expect(await votes.cast(ana, first, -1, unrestrictedScope)).toBe(true);

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({ up: 0, down: 1, mine: -1 });
  });

  it('remplace le vote quand la même personne change d’avis, sans en ajouter un second', async () => {
    await votes.cast(ana, first, 1, unrestrictedScope);

    expect(await votes.cast(ana, first, -1, unrestrictedScope)).toBe(true);
    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({ up: 0, down: 1, mine: -1 });
  });

  it('garde un seul vote quand la même personne envoie deux fois le même pouce', async () => {
    await votes.cast(ana, first, 1, unrestrictedScope);

    expect(await votes.cast(ana, first, 1, unrestrictedScope)).toBe(true);
    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
  });

  it('additionne les votes de chacun et ne rend que le vote du lecteur demandé', async () => {
    await votes.cast(ana, first, 1, unrestrictedScope);
    await votes.cast(bob, first, 1, unrestrictedScope);
    await votes.cast(cleo, first, -1, unrestrictedScope);
    await votes.cast(bob, second, -1, unrestrictedScope);

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({ up: 2, down: 1, mine: 1 });
    expect(await votes.tally(first, cleo, unrestrictedScope)).toEqual({ up: 2, down: 1, mine: -1 });
    expect(await votes.tally(first, withoutVote, unrestrictedScope)).toEqual({
      up: 2,
      down: 1,
      mine: null,
    });
    expect(await votes.tally(first, null, unrestrictedScope)).toEqual({
      up: 2,
      down: 1,
      mine: null,
    });
  });

  it('retire le vote de la seule personne qui le retire', async () => {
    await votes.cast(ana, first, 1, unrestrictedScope);
    await votes.cast(bob, first, -1, unrestrictedScope);

    await votes.retract(ana, first);

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({
      up: 0,
      down: 1,
      mine: null,
    });
    expect(await votes.tally(first, bob, unrestrictedScope)).toEqual({ up: 0, down: 1, mine: -1 });
  });

  it('accepte le retrait d’un vote absent ou sur une recette inconnue, sans effet', async () => {
    await votes.cast(ana, first, 1, unrestrictedScope);

    await votes.retract(ana, second);
    await votes.retract(ana, 'recette-inconnue');
    await votes.retract(bob, first);

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
  });

  it('refuse un vote sur une recette inconnue, sans rien enregistrer', async () => {
    expect(await votes.cast(ana, 'recette-inconnue', 1, unrestrictedScope)).toBe(false);

    expect(await votes.tally('recette-inconnue', ana, unrestrictedScope)).toBeNull();
  });

  it('vide les votes du seul compte visé, et termine sans effet une seconde fois', async () => {
    await votes.cast(ana, first, 1, unrestrictedScope);
    await votes.cast(ana, second, -1, unrestrictedScope);
    await votes.cast(bob, first, 1, unrestrictedScope);

    await votes.clear(ana);
    await votes.clear(ana);
    await votes.clear(withoutVote);

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({
      up: 1,
      down: 0,
      mine: null,
    });
    expect(await votes.tally(second, ana, unrestrictedScope)).toEqual(noVote);
    expect(await votes.tally(first, bob, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
  });

  it('oublie les votes d’une recette supprimée, sans toucher à ceux des autres recettes', async () => {
    const created = await harness.recipes.create(aCreateRecipeInput(), ana);
    await votes.cast(bob, created.id, 1, unrestrictedScope);
    await votes.cast(ana, created.id, -1, unrestrictedScope);
    await votes.cast(bob, first, 1, unrestrictedScope);

    await harness.recipes.delete(created.id);

    expect(await votes.tally(created.id, bob, unrestrictedScope)).toBeNull();
    expect(await votes.tally(first, bob, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
  });

  describe('décompte agrégé d’une liste de recettes', () => {
    it('rend une carte vide pour une liste vide', async () => {
      await votes.cast(ana, first, 1, unrestrictedScope);

      expect(await votes.countAmong([])).toEqual(new Map());
    });

    it('ne rend que les recettes demandées qui ont au moins un vote', async () => {
      await votes.cast(ana, first, 1, unrestrictedScope);

      expect(await votes.countAmong([first, second, 'recette-inconnue'])).toEqual(
        new Map([[first, { up: 1, down: 0 }]]),
      );
    });

    it('compte chaque recette après un vote, un changement d’avis et un retrait', async () => {
      await votes.cast(ana, first, 1, unrestrictedScope);
      await votes.cast(bob, first, 1, unrestrictedScope);
      await votes.cast(cleo, first, -1, unrestrictedScope);
      await votes.cast(bob, second, -1, unrestrictedScope);
      await votes.cast(ana, first, -1, unrestrictedScope);
      await votes.retract(cleo, first);

      expect(await votes.countAmong([first, second])).toEqual(
        new Map([
          [first, { up: 1, down: 1 }],
          [second, { up: 0, down: 1 }],
        ]),
      );
    });

    it('compte une seule fois une recette demandée plusieurs fois', async () => {
      await votes.cast(ana, first, 1, unrestrictedScope);
      await votes.cast(bob, first, -1, unrestrictedScope);

      expect(await votes.countAmong([first, first, first])).toEqual(
        new Map([[first, { up: 1, down: 1 }]]),
      );
    });

    it('ne compte pas les votes des recettes qui ne sont pas demandées', async () => {
      await votes.cast(ana, first, 1, unrestrictedScope);
      await votes.cast(bob, second, 1, unrestrictedScope);
      await votes.cast(cleo, second, -1, unrestrictedScope);

      expect(await votes.countAmong([second])).toEqual(new Map([[second, { up: 1, down: 1 }]]));
    });
  });

  describe('visibilité', () => {
    const seedVotedMatrix = async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana);
      await votes.cast(bob, m.anaHidden, 1, unrestrictedScope);
      await votes.cast(cleo, m.anaHidden, -1, unrestrictedScope);
      await votes.cast(bob, m.demoHidden, 1, unrestrictedScope);
      return m;
    };

    it.each([
      ['le visiteur', null, publicScope],
      ['Bob', bob, memberScope(bob)],
    ] as const)(
      'ne compte rien et rend null pour une recette masquée invisible du lecteur (%s)',
      async (_reader, voter, scope) => {
        const m = await seedVotedMatrix();

        expect(await votes.tally(m.anaHidden, voter, scope)).toBeNull();
        expect(await votes.tally(m.demoHidden, voter, scope)).toBeNull();
        expect(await votes.tally(m.anaVisible, voter, scope)).toEqual(noVote);
      },
    );

    it('compte les votes de la recette masquée pour son autrice et sans restriction', async () => {
      const m = await seedVotedMatrix();

      expect(await votes.tally(m.anaHidden, ana, memberScope(ana))).toEqual({
        up: 1,
        down: 1,
        mine: null,
      });
      expect(await votes.tally(m.anaHidden, bob, unrestrictedScope)).toEqual({
        up: 1,
        down: 1,
        mine: 1,
      });
      expect(await votes.tally(m.demoHidden, null, unrestrictedScope)).toEqual({
        up: 1,
        down: 0,
        mine: null,
      });
      expect(await votes.tally(m.demoHidden, ana, memberScope(ana))).toBeNull();
    });

    it('refuse un vote sur une recette masquée invisible, sans rien enregistrer', async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana);

      expect(await votes.cast(bob, m.anaHidden, 1, memberScope(bob))).toBe(false);
      expect(await votes.cast(ana, m.demoHidden, -1, memberScope(ana))).toBe(false);

      expect(await votes.tally(m.anaHidden, bob, unrestrictedScope)).toEqual(noVote);
      expect(await votes.tally(m.demoHidden, ana, unrestrictedScope)).toEqual(noVote);
    });

    it('accepte le vote de l’autrice sur sa recette masquée', async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana);

      expect(await votes.cast(ana, m.anaHidden, 1, memberScope(ana))).toBe(true);

      expect(await votes.tally(m.anaHidden, ana, memberScope(ana))).toEqual({
        up: 1,
        down: 0,
        mine: 1,
      });
    });

    it('conserve les votes d’une recette masquée et les recompte après rétablissement', async () => {
      const created = await harness.recipes.create(aCreateRecipeInput(), ana);
      expect(await votes.cast(bob, created.id, 1, memberScope(bob))).toBe(true);
      expect(await votes.cast(cleo, created.id, -1, memberScope(cleo))).toBe(true);

      await harness.recipes.setHidden(created.id, { at: MATRIX_HIDDEN_AT });
      expect(await votes.tally(created.id, bob, memberScope(bob))).toBeNull();
      await harness.recipes.setHidden(created.id, null);

      expect(await votes.tally(created.id, bob, memberScope(bob))).toEqual({
        up: 1,
        down: 1,
        mine: 1,
      });
    });
  });
});

describe('VoteStore — Postgres : cycle de vie lié aux comptes', () => {
  let harness: PgliteVoteHarness;

  beforeEach(async () => {
    harness = await pgliteHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('fait disparaître les votes d’un compte supprimé, sans toucher à ceux des autres', async () => {
    const { db, votes } = harness;
    await votes.cast(ana, first, -1, unrestrictedScope);
    await votes.cast(bob, first, 1, unrestrictedScope);

    await db.delete(schema.users).where(eq(schema.users.id, ana));

    expect(await votes.tally(first, ana, unrestrictedScope)).toEqual({
      up: 1,
      down: 0,
      mine: null,
    });
    expect(await votes.tally(first, bob, unrestrictedScope)).toEqual({ up: 1, down: 0, mine: 1 });
  });
});
