import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { type GroupId, GroupIdSchema } from './groups/group-store.js';
import type { ListScope, ReadScope } from './moderation/read-scope.js';
import type { KeysetCursor } from './pagination/keyset-cursor.js';
import type { StoredRecipe } from './store.js';
import {
  admin,
  adminMartin,
  ana,
  type AudienceHarness,
  audienceHarnesses,
  bob,
  cleo,
  createdInGroup,
  eve,
  GROUP_NAME,
  type GroupAudience,
  type PgliteAudienceHarness,
  pgliteAudienceHarness,
  seedGroupAudience,
} from './testing/group-audience.js';
import { aCommentInput } from './testing/comment-builder.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import {
  memberScope,
  moderatorScope,
  publicScope,
  unrestrictedScope,
} from './testing/read-scopes.js';

type Seeded = Exclude<keyof GroupAudience, 'group' | 'otherGroup'>;

const DEMO_IDS = INITIAL_RECIPES.map((recipe) => recipe.id);
const UNKNOWN_GROUP: GroupId = GroupIdSchema.parse('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d');
const AT = new Date('2026-11-14T10:00:00.000Z');
const ALL = { after: null, limit: 50 };

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

const newestFirst = (recipes: readonly StoredRecipe[]) =>
  [...recipes].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );

const isGroupRecipe = (key: Seeded) => key === 'groupVisible' || key === 'groupHidden';

const LIST_READERS: readonly (readonly [string, ListScope, readonly Seeded[]])[] = [
  ['le visiteur', publicScope, ['publicVisible']],
  ['Bob, membre d’un autre groupe', memberScope(bob.id), ['publicVisible']],
  ['Ève, partie du groupe', memberScope(eve.id), ['publicVisible']],
  ['Cléo, membre du groupe', memberScope(cleo.id), ['publicVisible', 'groupVisible']],
  [
    'Ana, l’autrice',
    memberScope(ana.id),
    ['publicVisible', 'publicHidden', 'groupVisible', 'groupHidden'],
  ],
  ['l’administration hors du groupe', moderatorScope(admin.id), ['publicVisible', 'publicHidden']],
  [
    'l’administration membre du groupe',
    moderatorScope(adminMartin.id),
    ['publicVisible', 'publicHidden', 'groupVisible', 'groupHidden'],
  ],
];

const BY_ID_READERS: readonly (readonly [string, ReadScope, readonly Seeded[]])[] = [
  ['le visiteur', publicScope, ['publicVisible']],
  ['Bob, membre d’un autre groupe', memberScope(bob.id), ['publicVisible']],
  ['Ève, partie du groupe', memberScope(eve.id), ['publicVisible']],
  ['Cléo, membre du groupe', memberScope(cleo.id), ['publicVisible', 'groupVisible']],
  [
    'Ana, l’autrice',
    memberScope(ana.id),
    ['publicVisible', 'publicHidden', 'groupVisible', 'groupHidden'],
  ],
  [
    'l’administration par identifiant',
    unrestrictedScope,
    ['publicVisible', 'publicHidden', 'groupVisible', 'groupHidden'],
  ],
];

const EXCLUDED_FROM_GROUP: readonly (readonly [string, ReadScope])[] = [
  ['le visiteur', publicScope],
  ['Bob, membre d’un autre groupe', memberScope(bob.id)],
  ['Ève, partie du groupe', memberScope(eve.id)],
];

const ADMITTED_TO_GROUP: readonly (readonly [string, ReadScope])[] = [
  ['Cléo, membre du groupe', memberScope(cleo.id)],
  ['Ana, l’autrice', memberScope(ana.id)],
  ['l’administration par identifiant', unrestrictedScope],
];

describe.each(Object.entries(audienceHarnesses))(
  'Audience des recettes de groupe — %s',
  (_name, makeHarness) => {
    let harness: AudienceHarness;
    let seeded: GroupAudience;

    const idsOf = (keys: readonly Seeded[]) => keys.map((key) => seeded[key]);

    beforeEach(async () => {
      harness = await makeHarness();
      seeded = await seedGroupAudience(harness);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    describe('RecipeStore', () => {
      it('crée une recette réservée au groupe de son autrice, avec le nom du groupe', async () => {
        const created = await harness.recipes.createInGroup(
          aCreateRecipeInput({ title: 'Pot-au-feu des Martin' }),
          ana.id,
          seeded.group,
        );

        expect(created).toMatchObject({
          title: 'Pot-au-feu des Martin',
          ownerId: ana.id,
          hiddenAt: null,
          audience: { kind: 'group', groupId: seeded.group, groupName: GROUP_NAME },
        });
        expect(await harness.recipes.getById(created?.id ?? '', memberScope(cleo.id))).toEqual(
          created,
        );
      });

      it('crée publique une recette ordinaire', async () => {
        const created = await harness.recipes.create(aCreateRecipeInput(), ana.id);

        expect(created.audience).toEqual({ kind: 'public' });
      });

      it.each([
        ['un groupe dont l’autrice n’est pas membre', 'otherGroup'],
        ['un groupe inconnu', 'unknown'],
      ] as const)('refuse la création pour %s, sans rien enregistrer', async (_case, target) => {
        const before = await harness.recipes.listOwnedBy(ana.id, 50);
        const groupId = target === 'unknown' ? UNKNOWN_GROUP : seeded.otherGroup;

        const created = await harness.recipes.createInGroup(
          aCreateRecipeInput({ title: 'Recette égarée' }),
          ana.id,
          groupId,
        );

        expect(created).toBeNull();
        expect(await harness.recipes.listOwnedBy(ana.id, 50)).toEqual(before);
      });

      it('refuse la création à une personne partie du groupe', async () => {
        expect(
          await harness.recipes.createInGroup(aCreateRecipeInput(), eve.id, seeded.group),
        ).toBeNull();
      });

      it.each(LIST_READERS)(
        'liste à %s les démonstrations et exactement les recettes attendues',
        async (_reader, scope, expected) => {
          const listed = await harness.recipes.getAll(scope);

          expect(sorted(listed.map((recipe) => recipe.id))).toEqual(
            sorted([...DEMO_IDS, ...idsOf(expected)]),
          );
        },
      );

      it.each(BY_ID_READERS)(
        'ne rend par identifiant à %s que les recettes attendues',
        async (_reader, scope, expected) => {
          const keys: readonly Seeded[] = [
            'publicVisible',
            'publicHidden',
            'groupVisible',
            'groupHidden',
          ];
          const found: Seeded[] = [];
          for (const key of keys) {
            if ((await harness.recipes.getById(seeded[key], scope)) !== null) found.push(key);
          }

          expect(found).toEqual(expected);
        },
      );

      it('rend le nom courant du groupe après son renommage', async () => {
        const renamed = await harness.groups.update(seeded.group, ana.id, {
          name: 'Famille Martin-Durand',
        });
        expect(renamed.kind).toBe('done');

        expect(
          (await harness.recipes.getById(seeded.groupVisible, memberScope(cleo.id)))?.audience,
        ).toEqual({
          kind: 'group',
          groupId: seeded.group,
          groupName: 'Famille Martin-Durand',
        });
      });

      it('rend à l’autrice ses recettes de groupe dans « Mes recettes », avec leur audience', async () => {
        const owned = await harness.recipes.listOwnedBy(ana.id, 10);

        expect(
          sorted(
            owned.filter((recipe) => recipe.audience.kind === 'group').map((recipe) => recipe.id),
          ),
        ).toEqual(sorted([seeded.groupVisible, seeded.groupHidden]));
        expect(owned).toHaveLength(4);
      });

      it('ne montre pas aux membres d’un groupe les recettes d’un autre groupe', async () => {
        const otherGroupRecipe = await harness.recipes.createInGroup(
          aCreateRecipeInput({ title: 'Quiche du jeudi' }),
          bob.id,
          seeded.otherGroup,
        );

        expect(otherGroupRecipe).not.toBeNull();
        expect(
          (await harness.recipes.getAll(memberScope(cleo.id))).map((recipe) => recipe.title),
        ).not.toContain('Quiche du jeudi');
        expect(
          await harness.recipes.getById(otherGroupRecipe?.id ?? '', memberScope(cleo.id)),
        ).toBeNull();
      });
    });

    describe('RecipeStore — page du groupe', () => {
      const FIRST_PAGE = { after: null, limit: 12 };

      it.each(LIST_READERS)(
        'rend à %s exactement les recettes du groupe qu’il peut lister',
        async (_reader, scope, expected) => {
          const page = await harness.recipes.pageInGroup(seeded.group, FIRST_PAGE, scope);

          expect(sorted(page.items.map((recipe) => recipe.id))).toEqual(
            sorted(idsOf(expected.filter(isGroupRecipe))),
          );
          expect(page.next).toBeNull();
        },
      );

      it('ne mêle pas aux recettes d’un groupe celles d’un autre groupe', async () => {
        const quiche = await harness.recipes.createInGroup(
          aCreateRecipeInput({ title: 'Quiche du jeudi' }),
          bob.id,
          seeded.otherGroup,
        );

        const martin = await harness.recipes.pageInGroup(
          seeded.group,
          FIRST_PAGE,
          memberScope(ana.id),
        );
        const jeudi = await harness.recipes.pageInGroup(
          seeded.otherGroup,
          FIRST_PAGE,
          memberScope(bob.id),
        );

        expect(sorted(martin.items.map((recipe) => recipe.id))).toEqual(
          sorted([seeded.groupVisible, seeded.groupHidden]),
        );
        expect(jeudi.items.map((recipe) => recipe.id)).toEqual([quiche?.id]);
      });

      it('rend une page vide pour un groupe inconnu', async () => {
        expect(
          await harness.recipes.pageInGroup(UNKNOWN_GROUP, FIRST_PAGE, memberScope(ana.id)),
        ).toEqual({ items: [], next: null });
      });

      it('pagine du plus récent au plus ancien, sans doublon ni trou, et reprend après la dernière recette rendue', async () => {
        for (const [title, author] of [
          ['Pot-au-feu', ana],
          ['Tian', cleo],
          ['Flan', ana],
          ['Gaufres', cleo],
          ['Crêpes', ana],
        ] as const) {
          expect(
            await harness.recipes.createInGroup(
              aCreateRecipeInput({ title }),
              author.id,
              seeded.group,
            ),
          ).not.toBeNull();
        }
        const scope = memberScope(ana.id);
        const everything = await harness.recipes.pageInGroup(
          seeded.group,
          { after: null, limit: 48 },
          scope,
        );

        const pages: string[][] = [];
        const cursors: (KeysetCursor | null)[] = [];
        const lastOfPages: (KeysetCursor | null)[] = [];
        let after: KeysetCursor | null = null;
        do {
          const page = await harness.recipes.pageInGroup(seeded.group, { after, limit: 2 }, scope);
          pages.push(page.items.map((recipe) => recipe.id));
          const last = page.items.at(-1);
          cursors.push(page.next);
          lastOfPages.push(last ? { createdAt: last.createdAt, id: last.id } : null);
          after = page.next;
        } while (after !== null && pages.length < 10);

        expect(everything.next).toBeNull();
        expect(everything.items.map((recipe) => recipe.id)).toEqual(
          newestFirst(everything.items).map((recipe) => recipe.id),
        );
        expect(pages.map((ids) => ids.length)).toEqual([2, 2, 2, 1]);
        expect(pages.flat()).toEqual(everything.items.map((recipe) => recipe.id));
        expect(cursors).toEqual([...lastOfPages.slice(0, 3), null]);
      });
    });

    describe('RecipeStore — recettes citées', () => {
      const SEEDED: readonly Seeded[] = [
        'publicVisible',
        'publicHidden',
        'groupVisible',
        'groupHidden',
      ];

      it.each(LIST_READERS)(
        'rend à %s exactement les recettes demandées qu’il peut lister',
        async (_reader, scope, expected) => {
          const found = await harness.recipes.listVisibleAmong(idsOf(SEEDED), scope);

          expect(found.map((recipe) => recipe.id)).toEqual(idsOf(expected));
        },
      );

      it('suit l’ordre de la demande, rend chaque recette une seule fois et ignore les identifiants inconnus', async () => {
        const found = await harness.recipes.listVisibleAmong(
          [
            seeded.groupVisible,
            'recette-inconnue',
            seeded.publicVisible,
            seeded.groupVisible,
            seeded.publicVisible,
          ],
          memberScope(cleo.id),
        );

        expect(found.map((recipe) => recipe.id)).toEqual([
          seeded.groupVisible,
          seeded.publicVisible,
        ]);
      });

      it('rend chaque recette comme la lecture par identifiant, avec le nom courant du groupe', async () => {
        const renamed = await harness.groups.update(seeded.group, ana.id, {
          name: 'Famille Martin-Durand',
        });
        expect(renamed.kind).toBe('done');
        const scope = memberScope(cleo.id);

        const found = await harness.recipes.listVisibleAmong(
          [seeded.groupVisible, seeded.publicVisible],
          scope,
        );

        expect(found).toEqual([
          await harness.recipes.getById(seeded.groupVisible, scope),
          await harness.recipes.getById(seeded.publicVisible, scope),
        ]);
        expect(found[0]?.audience).toEqual({
          kind: 'group',
          groupId: seeded.group,
          groupName: 'Famille Martin-Durand',
        });
      });

      it('rend une liste vide quand aucune recette n’est demandée', async () => {
        expect(await harness.recipes.listVisibleAmong([], memberScope(ana.id))).toEqual([]);
      });

      it('ne rend une recette devenue privée qu’à son autrice, ni au groupe ni à l’administration', async () => {
        const carnet = await createdInGroup(harness.recipes, 'Carnet de Cléo', seeded.group, cleo);
        const left = await harness.groups.leave(seeded.group, cleo.id);
        expect(left.kind).toBe('left');

        const seen = await Promise.all(
          [memberScope(cleo.id), memberScope(ana.id), moderatorScope(adminMartin.id)].map(
            async (scope) =>
              (await harness.recipes.listVisibleAmong([carnet], scope)).map((recipe) => recipe.id),
          ),
        );

        expect(seen).toEqual([[carnet], [], []]);
      });

      it('ne rend la recette d’un autre groupe qu’à ses membres', async () => {
        const quiche = await createdInGroup(
          harness.recipes,
          'Quiche du jeudi',
          seeded.otherGroup,
          bob,
        );
        const asked = [quiche, seeded.publicVisible];

        const forCleo = await harness.recipes.listVisibleAmong(asked, memberScope(cleo.id));
        const forBob = await harness.recipes.listVisibleAmong(asked, memberScope(bob.id));

        expect(forCleo.map((recipe) => recipe.id)).toEqual([seeded.publicVisible]);
        expect(forBob.map((recipe) => recipe.id)).toEqual(asked);
      });
    });

    describe('CommentStore', () => {
      const commentOnGroupRecipe = async (recipeId: string) => {
        const created = await harness.comments.create(
          recipeId,
          cleo,
          aCommentInput({ body: 'Recette de mamie, ne pas diffuser.' }),
          AT,
          unrestrictedScope,
        );
        expect(created).not.toBeNull();
        return created;
      };

      it.each(EXCLUDED_FROM_GROUP)(
        'rend une page vide et ne retrouve pas le commentaire pour %s',
        async (_reader, scope) => {
          const comment = await commentOnGroupRecipe(seeded.groupVisible);

          expect(await harness.comments.page(seeded.groupVisible, ALL, scope)).toEqual({
            items: [],
            next: null,
          });
          expect(await harness.comments.getById(comment?.id ?? '', scope)).toBeNull();
        },
      );

      it.each(ADMITTED_TO_GROUP)('rend la page et le commentaire à %s', async (_reader, scope) => {
        const comment = await commentOnGroupRecipe(seeded.groupVisible);

        expect(await harness.comments.page(seeded.groupVisible, ALL, scope)).toEqual({
          items: [comment],
          next: null,
        });
        expect(await harness.comments.getById(comment?.id ?? '', scope)).toEqual(comment);
      });

      it.each([
        ['Bob', bob],
        ['Ève', eve],
      ] as const)('refuse le commentaire de %s, sans rien enregistrer', async (_name, author) => {
        expect(
          await harness.comments.create(
            seeded.groupVisible,
            author,
            aCommentInput(),
            AT,
            memberScope(author.id),
          ),
        ).toBeNull();

        expect(await harness.comments.page(seeded.groupVisible, ALL, unrestrictedScope)).toEqual({
          items: [],
          next: null,
        });
      });

      it('accepte le commentaire d’un membre du groupe', async () => {
        const created = await harness.comments.create(
          seeded.groupVisible,
          cleo,
          aCommentInput(),
          AT,
          memberScope(cleo.id),
        );

        expect(created).toMatchObject({ recipeId: seeded.groupVisible, authorId: cleo.id });
      });

      it('cache aux membres les commentaires d’une recette de groupe masquée, pas à l’autrice', async () => {
        const comment = await commentOnGroupRecipe(seeded.groupHidden);

        expect(await harness.comments.page(seeded.groupHidden, ALL, memberScope(cleo.id))).toEqual({
          items: [],
          next: null,
        });
        expect(await harness.comments.page(seeded.groupHidden, ALL, memberScope(ana.id))).toEqual({
          items: [comment],
          next: null,
        });
      });
    });

    describe('VoteStore', () => {
      it.each(EXCLUDED_FROM_GROUP)(
        'ne compte rien et refuse le vote pour %s',
        async (_reader, scope) => {
          await harness.votes.cast(cleo.id, seeded.groupVisible, 1, unrestrictedScope);

          expect(await harness.votes.tally(seeded.groupVisible, bob.id, scope)).toBeNull();
          expect(await harness.votes.cast(bob.id, seeded.groupVisible, -1, scope)).toBe(false);
          expect(await harness.votes.tally(seeded.groupVisible, null, unrestrictedScope)).toEqual({
            up: 1,
            down: 0,
            mine: null,
          });
        },
      );

      it.each(ADMITTED_TO_GROUP)('compte les votes pour %s', async (_reader, scope) => {
        await harness.votes.cast(cleo.id, seeded.groupVisible, 1, unrestrictedScope);

        expect(await harness.votes.tally(seeded.groupVisible, cleo.id, scope)).toEqual({
          up: 1,
          down: 0,
          mine: 1,
        });
      });

      it('accepte le vote d’un membre du groupe', async () => {
        expect(
          await harness.votes.cast(cleo.id, seeded.groupVisible, -1, memberScope(cleo.id)),
        ).toBe(true);
      });

      it('ne compte pas pour un membre les votes d’une recette de groupe masquée', async () => {
        expect(
          await harness.votes.tally(seeded.groupHidden, cleo.id, memberScope(cleo.id)),
        ).toBeNull();
        expect(await harness.votes.tally(seeded.groupHidden, ana.id, memberScope(ana.id))).toEqual({
          up: 0,
          down: 0,
          mine: null,
        });
      });
    });

    describe('FavoriteStore', () => {
      it('garde le favori d’un membre qui quitte le groupe, sans plus le lui rendre', async () => {
        await harness.favorites.add(cleo.id, seeded.groupVisible, memberScope(cleo.id));
        await harness.favorites.add(cleo.id, seeded.publicVisible, memberScope(cleo.id));

        expect((await harness.groups.leave(seeded.group, cleo.id)).kind).toBe('left');

        expect(await harness.favorites.list(cleo.id, memberScope(cleo.id))).toEqual([
          seeded.publicVisible,
        ]);
        expect(
          await harness.favorites.merge(cleo.id, [seeded.groupVisible], memberScope(cleo.id)),
        ).toEqual([seeded.publicVisible]);
      });

      it('rend à un membre son favori sur une recette du groupe', async () => {
        expect(
          await harness.favorites.add(cleo.id, seeded.groupVisible, memberScope(cleo.id)),
        ).toBe(true);

        expect(await harness.favorites.list(cleo.id, memberScope(cleo.id))).toEqual([
          seeded.groupVisible,
        ]);
      });

      it('refuse d’ajouter ou de fusionner une recette de groupe pour Bob', async () => {
        const [demo] = DEMO_IDS;

        expect(await harness.favorites.add(bob.id, seeded.groupVisible, memberScope(bob.id))).toBe(
          false,
        );
        expect(
          await harness.favorites.merge(
            bob.id,
            [seeded.groupVisible, demo ?? ''],
            memberScope(bob.id),
          ),
        ).toEqual([demo]);
      });

      it('laisse l’administration poser un favori par identifiant sans le lui lister hors du groupe', async () => {
        expect(await harness.favorites.add(admin.id, seeded.groupVisible, unrestrictedScope)).toBe(
          true,
        );

        expect(await harness.favorites.list(admin.id, moderatorScope(admin.id))).toEqual([]);
        expect(
          await harness.favorites.merge(
            admin.id,
            [seeded.groupVisible, seeded.publicHidden],
            moderatorScope(admin.id),
          ),
        ).toEqual([seeded.publicHidden]);
      });

      it('liste à l’administration membre du groupe ses favoris sur les recettes du groupe', async () => {
        await harness.favorites.add(adminMartin.id, seeded.groupHidden, unrestrictedScope);

        expect(
          await harness.favorites.list(adminMartin.id, moderatorScope(adminMartin.id)),
        ).toEqual([seeded.groupHidden]);
      });
    });
  },
);

describe('RecipeStore.listVisibleAmong — Postgres', () => {
  let harness: PgliteAudienceHarness;
  let seeded: GroupAudience;

  beforeEach(async () => {
    harness = await pgliteAudienceHarness();
    seeded = await seedGroupAudience(harness);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('lit toutes les recettes demandées en une seule instruction', async () => {
    harness.statements.length = 0;

    const found = await harness.recipes.listVisibleAmong(
      [
        seeded.publicVisible,
        seeded.publicHidden,
        seeded.groupVisible,
        seeded.groupHidden,
        'recette-inconnue',
      ],
      memberScope(ana.id),
    );

    expect(harness.statements).toHaveLength(1);
    expect(found).toHaveLength(4);
  });
});
