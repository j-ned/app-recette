import { eq, sql } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { recipes } from './db/schema.js';
import type { GroupId } from './groups/group-store.js';
import type { StoredAudience } from './recipes/recipe-audience.js';
import {
  adminMartin,
  ana,
  type AudienceHarness,
  audienceHarnesses,
  bob,
  cleo,
  createdInGroup,
  GROUP_NAME,
  type GroupAudience,
  type PgliteAudienceHarness,
  pgliteAudienceHarness,
  seedGroupAudience,
} from './testing/group-audience.js';
import { aCommentInput } from './testing/comment-builder.js';
import { memberScope, moderatorScope, unrestrictedScope } from './testing/read-scopes.js';

const DEMO_IDS = INITIAL_RECIPES.map((recipe) => recipe.id);
const JEUDI_NAME = 'Amis du jeudi';
const AT = new Date('2026-11-14T10:00:00.000Z');
const LINK_EXPIRY = new Date('2026-11-21T10:00:00.000Z');
const ALL = { after: null, limit: 50 };
const PRIVATE = { kind: 'private' } as const;

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

interface ReleaseScene extends GroupAudience {
  readonly cleoInMartin: string;
  readonly anaInJeudi: string;
  readonly bobInJeudi: string;
}

async function invite(harness: AudienceHarness, group: GroupId, owner: typeof ana, token: string) {
  const issued = await harness.groups.issueInvitation(group, owner.id, {
    tokenHash: token,
    at: AT,
    expiresAt: LINK_EXPIRY,
  });
  assert(issued.kind === 'done', 'lien d’invitation refusé');
}

/** Ajoute à la Famille Martin une recette de Cléo, et fait rejoindre à Ana les Amis du jeudi de Bob, où chacun partage une recette. */
async function seedRelease(harness: AudienceHarness): Promise<ReleaseScene> {
  const seeded = await seedGroupAudience(harness);
  const { groups } = harness;
  await invite(harness, seeded.otherGroup, bob, 'J'.repeat(43));
  const joined = await groups.join('J'.repeat(43), ana, AT);
  assert(joined.kind === 'joined', 'adhésion d’Ana aux Amis du jeudi refusée');
  return {
    ...seeded,
    cleoInMartin: await createdInGroup(harness.recipes, 'Tarte de Cléo', seeded.group, cleo),
    anaInJeudi: await createdInGroup(harness.recipes, 'Flan d’Ana', seeded.otherGroup, ana),
    bobInJeudi: await createdInGroup(harness.recipes, 'Quiche de Bob', seeded.otherGroup, bob),
  };
}

describe.each(Object.entries(audienceHarnesses))(
  'Recettes rendues privées au retrait d’une adhésion — %s',
  (_name, makeHarness) => {
    let harness: AudienceHarness;
    let scene: ReleaseScene;

    const inMartin = () => ({ kind: 'group', groupId: scene.group, groupName: GROUP_NAME });
    const inJeudi = () => ({ kind: 'group', groupId: scene.otherGroup, groupName: JEUDI_NAME });

    const audiencesOf = async (
      keys: readonly (keyof ReleaseScene)[],
    ): Promise<Record<string, StoredAudience | undefined>> =>
      Object.fromEntries(
        await Promise.all(
          keys.map(
            async (key) =>
              [
                key,
                (await harness.recipes.getById(scene[key], unrestrictedScope))?.audience,
              ] as const,
          ),
        ),
      );

    const ALL_GROUP_RECIPES = [
      'groupVisible',
      'groupHidden',
      'cleoInMartin',
      'anaInJeudi',
      'bobInJeudi',
    ] as const;

    beforeEach(async () => {
      harness = await makeHarness();
      scene = await seedRelease(harness);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    it('rend privée la recette de Cléo quand elle quitte le groupe, sans toucher à celles d’Ana', async () => {
      expect(await harness.groups.leave(scene.group, cleo.id)).toEqual({ kind: 'left' });

      expect(await audiencesOf(ALL_GROUP_RECIPES)).toEqual({
        groupVisible: inMartin(),
        groupHidden: inMartin(),
        cleoInMartin: PRIVATE,
        anaInJeudi: inJeudi(),
        bobInJeudi: inJeudi(),
      });
    });

    it('rend privées les recettes d’Ana quand elle quitte le groupe qu’elle possède, transmis à Cléo, sans toucher à son autre groupe', async () => {
      expect(await harness.groups.leave(scene.group, ana.id)).toEqual({
        kind: 'transferred',
        to: cleo.id,
      });

      expect(await audiencesOf(ALL_GROUP_RECIPES)).toEqual({
        groupVisible: PRIVATE,
        groupHidden: PRIVATE,
        cleoInMartin: inMartin(),
        anaInJeudi: inJeudi(),
        bobInJeudi: inJeudi(),
      });
    });

    it('rend privées les recettes du dernier membre, dont le départ supprime le groupe', async () => {
      expect(await harness.groups.leave(scene.group, cleo.id)).toEqual({ kind: 'left' });
      expect(await harness.groups.leave(scene.group, adminMartin.id)).toEqual({ kind: 'left' });

      expect(await harness.groups.leave(scene.group, ana.id)).toEqual({ kind: 'group-deleted' });

      expect(await audiencesOf(ALL_GROUP_RECIPES)).toEqual({
        groupVisible: PRIVATE,
        groupHidden: PRIVATE,
        cleoInMartin: PRIVATE,
        anaInJeudi: inJeudi(),
        bobInJeudi: inJeudi(),
      });
    });

    it('rend privée la seule recette de Cléo quand Ana la retire du groupe', async () => {
      expect(await harness.groups.removeMember(scene.group, ana.id, cleo.id)).toEqual({
        kind: 'removed',
      });

      expect(await audiencesOf(ALL_GROUP_RECIPES)).toEqual({
        groupVisible: inMartin(),
        groupHidden: inMartin(),
        cleoInMartin: PRIVATE,
        anaInJeudi: inJeudi(),
        bobInJeudi: inJeudi(),
      });
    });

    it('rend privées les recettes de chaque auteur du groupe supprimé, sans toucher à un autre groupe', async () => {
      expect(await harness.groups.remove(scene.group, ana.id)).toEqual({ kind: 'done' });

      expect(await audiencesOf(ALL_GROUP_RECIPES)).toEqual({
        groupVisible: PRIVATE,
        groupHidden: PRIVATE,
        cleoInMartin: PRIVATE,
        anaInJeudi: inJeudi(),
        bobInJeudi: inJeudi(),
      });
    });

    it('rend privées, en quittant tous ses groupes, les recettes d’Ana dans chacun d’eux, sans toucher à celles des autres', async () => {
      await harness.groups.leaveAll(ana.id, AT);

      expect(await harness.groups.listFor(ana.id)).toEqual([]);
      expect(await audiencesOf(ALL_GROUP_RECIPES)).toEqual({
        groupVisible: PRIVATE,
        groupHidden: PRIVATE,
        cleoInMartin: inMartin(),
        anaInJeudi: PRIVATE,
        bobInJeudi: inJeudi(),
      });
    });

    it('laisse la recette privatisée à son autrice, par identifiant et dans « Mes recettes »', async () => {
      await harness.groups.leave(scene.group, cleo.id);

      expect(
        (await harness.recipes.getById(scene.cleoInMartin, memberScope(cleo.id)))?.audience,
      ).toEqual(PRIVATE);
      expect(
        (await harness.recipes.listOwnedBy(cleo.id, 50)).map(({ id, audience }) => ({
          id,
          audience,
        })),
      ).toEqual([{ id: scene.cleoInMartin, audience: PRIVATE }]);
    });

    it('retire la recette privatisée de la fiche, du catalogue et de la page du groupe des anciens co-membres', async () => {
      await harness.groups.leave(scene.group, cleo.id);

      for (const member of [ana, adminMartin]) {
        expect(
          await harness.recipes.getById(scene.cleoInMartin, memberScope(member.id)),
        ).toBeNull();
      }
      expect(
        sorted((await harness.recipes.getAll(memberScope(adminMartin.id))).map(({ id }) => id)),
      ).toEqual(sorted([...DEMO_IDS, scene.publicVisible, scene.groupVisible]));
      expect(
        sorted((await harness.recipes.getAll(moderatorScope(adminMartin.id))).map(({ id }) => id)),
      ).toEqual(
        sorted([
          ...DEMO_IDS,
          scene.publicVisible,
          scene.publicHidden,
          scene.groupVisible,
          scene.groupHidden,
        ]),
      );
      expect(
        sorted(
          (await harness.recipes.pageInGroup(scene.group, ALL, memberScope(ana.id))).items.map(
            ({ id }) => id,
          ),
        ),
      ).toEqual(sorted([scene.groupVisible, scene.groupHidden]));
    });

    it('ferme aux anciens co-membres les commentaires, votes et favoris de la recette privatisée, pas à son autrice', async () => {
      const comment = await harness.comments.create(
        scene.cleoInMartin,
        ana,
        aCommentInput({ body: 'Celle de mamie, en mieux.' }),
        AT,
        memberScope(ana.id),
      );
      assert(comment, 'commentaire d’Ana refusé');
      expect(
        await harness.votes.cast(
          adminMartin.id,
          scene.cleoInMartin,
          1,
          memberScope(adminMartin.id),
        ),
      ).toBe(true);
      expect(
        await harness.favorites.add(
          adminMartin.id,
          scene.cleoInMartin,
          memberScope(adminMartin.id),
        ),
      ).toBe(true);

      await harness.groups.leave(scene.group, cleo.id);

      expect(await harness.comments.page(scene.cleoInMartin, ALL, memberScope(ana.id))).toEqual({
        items: [],
        next: null,
      });
      expect(await harness.comments.getById(comment.id, memberScope(ana.id))).toBeNull();
      expect(
        await harness.comments.create(
          scene.cleoInMartin,
          adminMartin,
          aCommentInput(),
          AT,
          memberScope(adminMartin.id),
        ),
      ).toBeNull();
      expect(
        await harness.votes.tally(scene.cleoInMartin, adminMartin.id, memberScope(adminMartin.id)),
      ).toBeNull();
      expect(
        await harness.votes.cast(
          adminMartin.id,
          scene.cleoInMartin,
          -1,
          memberScope(adminMartin.id),
        ),
      ).toBe(false);
      expect(await harness.favorites.list(adminMartin.id, memberScope(adminMartin.id))).toEqual([]);

      expect(await harness.comments.page(scene.cleoInMartin, ALL, memberScope(cleo.id))).toEqual({
        items: [comment],
        next: null,
      });
      expect(await harness.votes.tally(scene.cleoInMartin, cleo.id, memberScope(cleo.id))).toEqual({
        up: 1,
        down: 0,
        mine: null,
      });
    });

    it('ne rend pas au groupe la recette de l’autrice qui y revient', async () => {
      await harness.groups.leave(scene.group, cleo.id);
      await invite(harness, scene.group, ana, 'R'.repeat(43));

      expect(await harness.groups.join('R'.repeat(43), cleo, AT)).toEqual({
        kind: 'joined',
        groupId: scene.group,
      });

      expect(
        (await harness.recipes.getById(scene.cleoInMartin, unrestrictedScope))?.audience,
      ).toEqual(PRIVATE);
      expect(
        (await harness.recipes.pageInGroup(scene.group, ALL, memberScope(cleo.id))).items.map(
          ({ id }) => id,
        ),
      ).toEqual([scene.groupVisible]);
    });
  },
);

describe('Recettes rendues privées au retrait d’une adhésion — Postgres : une seule transaction', () => {
  let harness: PgliteAudienceHarness;
  let scene: ReleaseScene;

  const rowOf = (id: string) =>
    harness.db
      .select({ visibility: recipes.visibility, groupId: recipes.groupId })
      .from(recipes)
      .where(eq(recipes.id, id));

  beforeEach(async () => {
    harness = await pgliteAudienceHarness();
    scene = await seedRelease(harness);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('ne privatise rien quand le retrait de l’adhésion échoue, et privatise quand il aboutit', async () => {
    await harness.db.execute(
      sql`CREATE FUNCTION refuse_departure() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'retrait d’adhésion refusé'; END $$`,
    );
    await harness.db.execute(
      sql`CREATE TRIGGER refuse_departure BEFORE DELETE ON group_members FOR EACH ROW EXECUTE FUNCTION refuse_departure()`,
    );

    await expect(harness.groups.leave(scene.group, cleo.id)).rejects.toHaveProperty(
      'cause.message',
      'retrait d’adhésion refusé',
    );

    expect(await rowOf(scene.cleoInMartin)).toEqual([
      { visibility: 'group', groupId: scene.group },
    ]);
    expect(await harness.groups.getForMember(scene.group, cleo.id)).not.toBeNull();

    await harness.db.execute(sql`DROP TRIGGER refuse_departure ON group_members`);

    await expect(harness.groups.leave(scene.group, cleo.id)).resolves.toEqual({ kind: 'left' });
    expect(await rowOf(scene.cleoInMartin)).toEqual([{ visibility: 'private', groupId: null }]);
  });
});
