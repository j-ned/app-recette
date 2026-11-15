import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import type { GroupMemberIdentity } from './groups/group-store.js';
import { GroupIdSchema } from './groups/group-store.js';
import {
  ana,
  type AudienceHarness,
  audienceHarnesses,
  bob,
  cleo,
  createdGroup,
  createdInGroup,
  eve,
  GROUP_NAME,
  type GroupAudience,
  seedGroupAudience,
} from './testing/group-audience.js';
import { aCommentInput } from './testing/comment-builder.js';
import { MATRIX_HIDDEN_AT } from './testing/moderation.js';
import { memberScope, publicScope, unrestrictedScope } from './testing/read-scopes.js';

const [DEMO_RECIPE] = INITIAL_RECIPES;
assert(DEMO_RECIPE, 'recette de démonstration attendue');
const UNKNOWN_GROUP = GroupIdSchema.parse('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d');
const AT = new Date('2026-11-14T10:00:00.000Z');
const ALL = { after: null, limit: 50 };
const PUBLIC = { kind: 'public' } as const;
const PRIVATE = { kind: 'private' } as const;

interface ChangeScene extends GroupAudience {
  readonly anaPrivate: string;
  readonly cleoPrivate: string;
  readonly evePrivate: string;
}

/** Une recette privée naît du départ de son autrice d'un groupe où elle était seule. */
async function privateRecipeOf(
  harness: AudienceHarness,
  author: GroupMemberIdentity,
  title: string,
): Promise<string> {
  const drafts = await createdGroup(harness.groups, author, `Brouillons de ${author.name}`);
  const id = await createdInGroup(harness.recipes, title, drafts, author);
  const left = await harness.groups.leave(drafts, author.id);
  assert(left.kind === 'group-deleted', `départ de ${author.name} de ses brouillons refusé`);
  return id;
}

async function seedChange(harness: AudienceHarness): Promise<ChangeScene> {
  const seeded = await seedGroupAudience(harness);
  return {
    ...seeded,
    anaPrivate: await privateRecipeOf(harness, ana, 'Carnet d’Ana'),
    cleoPrivate: await privateRecipeOf(harness, cleo, 'Carnet de Cléo'),
    evePrivate: await privateRecipeOf(harness, eve, 'Carnet d’Ève'),
  };
}

describe.each(Object.entries(audienceHarnesses))(
  'RecipeStore — changer la visibilité — %s',
  (_name, makeHarness) => {
    let harness: AudienceHarness;
    let scene: ChangeScene;

    const inMartin = () => ({ kind: 'group', groupId: scene.group, groupName: GROUP_NAME });
    const audienceOf = async (id: string) =>
      (await harness.recipes.getById(id, unrestrictedScope))?.audience;
    const catalogueIds = async () =>
      (await harness.recipes.getAll(publicScope)).map((recipe) => recipe.id);

    beforeEach(async () => {
      harness = await makeHarness();
      scene = await seedChange(harness);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    describe('publish', () => {
      it('rend publique une recette de groupe, lue alors par un visiteur et par Bob', async () => {
        const published = await harness.recipes.publish(scene.groupVisible, ana.id);

        expect(published).toMatchObject({
          id: scene.groupVisible,
          title: 'Gratin des Martin',
          ownerId: ana.id,
          hiddenAt: null,
          audience: PUBLIC,
        });
        expect(await audienceOf(scene.groupVisible)).toEqual(PUBLIC);
        expect((await harness.recipes.getById(scene.groupVisible, publicScope))?.id).toBe(
          scene.groupVisible,
        );
        expect((await harness.recipes.getById(scene.groupVisible, memberScope(bob.id)))?.id).toBe(
          scene.groupVisible,
        );
        expect(await catalogueIds()).toContain(scene.groupVisible);
      });

      it('rend publique une recette privée de son autrice', async () => {
        const published = await harness.recipes.publish(scene.anaPrivate, ana.id);

        expect(published).toMatchObject({ id: scene.anaPrivate, audience: PUBLIC });
        expect((await harness.recipes.getById(scene.anaPrivate, publicScope))?.audience).toEqual(
          PUBLIC,
        );
      });

      it('rend telle quelle une recette déjà publique', async () => {
        const before = await harness.recipes.getById(scene.publicVisible, unrestrictedScope);

        const published = await harness.recipes.publish(scene.publicVisible, ana.id);

        expect(published).toEqual(before);
      });

      it('garde masquée la recette de groupe masquée qu’elle publie', async () => {
        const published = await harness.recipes.publish(scene.groupHidden, ana.id);

        expect(published).toMatchObject({
          audience: PUBLIC,
          hiddenAt: MATRIX_HIDDEN_AT.toISOString(),
        });
        expect(await harness.recipes.getById(scene.groupHidden, publicScope)).toBeNull();
        expect(await catalogueIds()).not.toContain(scene.groupHidden);
      });

      it.each([
        ['la recette de groupe d’Ana, par Cléo', 'groupVisible', cleo],
        ['la recette privée d’Ana, par Bob', 'anaPrivate', bob],
      ] as const)('rend null et ne change rien pour %s', async (_case, key, intruder) => {
        const before = await audienceOf(scene[key]);

        expect(await harness.recipes.publish(scene[key], intruder.id)).toBeNull();

        expect(await audienceOf(scene[key])).toEqual(before);
      });

      it.each([
        ['une recette inconnue', 'recette-inconnue'],
        ['une recette de démonstration sans autrice', DEMO_RECIPE.id],
      ])('rend null pour %s', async (_case, id) => {
        expect(await harness.recipes.publish(id, ana.id)).toBeNull();
      });

      it('rend publics avec la recette les commentaires et votes posés par les membres', async () => {
        const comment = await harness.comments.create(
          scene.groupVisible,
          cleo,
          aCommentInput({ body: 'Celle de mamie, en mieux.' }),
          AT,
          memberScope(cleo.id),
        );
        assert(comment, 'commentaire de Cléo refusé');
        expect(await harness.votes.cast(cleo.id, scene.groupVisible, 1, memberScope(cleo.id))).toBe(
          true,
        );

        await harness.recipes.publish(scene.groupVisible, ana.id);

        expect(await harness.comments.page(scene.groupVisible, ALL, publicScope)).toEqual({
          items: [comment],
          next: null,
        });
        expect(await harness.votes.tally(scene.groupVisible, null, publicScope)).toEqual({
          up: 1,
          down: 0,
          mine: null,
        });
      });
    });

    describe('reserveForGroup', () => {
      it('réserve une recette privée d’Ana à son groupe, lue alors par Cléo et pas par Bob', async () => {
        const outcome = await harness.recipes.reserveForGroup(
          scene.anaPrivate,
          ana.id,
          scene.group,
        );

        expect(outcome).toMatchObject({
          kind: 'reserved',
          recipe: { id: scene.anaPrivate, ownerId: ana.id, audience: inMartin() },
        });
        expect(await audienceOf(scene.anaPrivate)).toEqual(inMartin());
        expect((await harness.recipes.getById(scene.anaPrivate, memberScope(cleo.id)))?.id).toBe(
          scene.anaPrivate,
        );
        expect(await harness.recipes.getById(scene.anaPrivate, memberScope(bob.id))).toBeNull();
        expect(
          (await harness.recipes.pageInGroup(scene.group, ALL, memberScope(cleo.id))).items.map(
            ({ id }) => id,
          ),
        ).toContain(scene.anaPrivate);
      });

      it('réserve la recette privée d’un membre qui ne possède pas le groupe', async () => {
        const outcome = await harness.recipes.reserveForGroup(
          scene.cleoPrivate,
          cleo.id,
          scene.group,
        );

        expect(outcome).toMatchObject({ kind: 'reserved', recipe: { audience: inMartin() } });
        expect((await harness.recipes.getById(scene.cleoPrivate, memberScope(ana.id)))?.id).toBe(
          scene.cleoPrivate,
        );
      });

      it.each([
        ['une recette publique', 'publicVisible', PUBLIC],
        ['une recette déjà réservée au groupe', 'groupVisible', 'group'],
        ['une recette de groupe masquée', 'groupHidden', 'group'],
      ] as const)('refuse not-private pour %s, sans la changer', async (_case, key, kept) => {
        const outcome = await harness.recipes.reserveForGroup(scene[key], ana.id, scene.group);

        expect(outcome).toEqual({ kind: 'not-private' });
        expect(await audienceOf(scene[key])).toEqual(kept === 'group' ? inMartin() : kept);
      });

      it.each([
        ['un groupe inconnu', ana, 'anaPrivate', () => UNKNOWN_GROUP],
        ['le groupe de Bob, dont Ana n’est pas membre', ana, 'anaPrivate', 'otherGroup'],
        ['le groupe qu’Ève a quitté', eve, 'evePrivate', 'group'],
      ] as const)(
        'refuse group-unavailable pour %s, la recette reste privée',
        async (_case, author, key, target) => {
          const groupId = typeof target === 'function' ? target() : scene[target];

          const outcome = await harness.recipes.reserveForGroup(scene[key], author.id, groupId);

          expect(outcome).toEqual({ kind: 'group-unavailable' });
          expect(await audienceOf(scene[key])).toEqual(PRIVATE);
        },
      );

      it('refuse not-found pour une recette inconnue', async () => {
        expect(
          await harness.recipes.reserveForGroup('recette-inconnue', ana.id, scene.group),
        ).toEqual({ kind: 'not-found' });
      });

      it('refuse not-found à Bob qui vise la recette privée d’Ana pour son propre groupe', async () => {
        const outcome = await harness.recipes.reserveForGroup(
          scene.anaPrivate,
          bob.id,
          scene.otherGroup,
        );

        expect(outcome).toEqual({ kind: 'not-found' });
        expect(await audienceOf(scene.anaPrivate)).toEqual(PRIVATE);
      });

      it('laisse la recette réservée redevenir privée quand son autrice quitte le groupe', async () => {
        await harness.recipes.reserveForGroup(scene.cleoPrivate, cleo.id, scene.group);

        expect(await harness.groups.leave(scene.group, cleo.id)).toEqual({ kind: 'left' });

        expect(await audienceOf(scene.cleoPrivate)).toEqual(PRIVATE);
      });
    });
  },
);
