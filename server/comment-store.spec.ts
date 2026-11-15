import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from './auth/auth-service.js';
import { createDrizzleCommentStore } from './db/drizzle-comment-store.js';
import { createDrizzleStore, type AppDatabase } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import { seedRecipes } from './db/seed-data.js';
import type { CommentCursor } from './feedback/comment-cursor.js';
import {
  type CommentAuthor,
  type CommentStore,
  createInMemoryCommentStore,
  type StoredComment,
} from './feedback/comment-store.js';
import { createInMemoryStore, type RecipeStore } from './store.js';
import { aCommentInput } from './testing/comment-builder.js';
import type { ReadScope } from './moderation/read-scope.js';
import { MATRIX_HIDDEN_AT, seedRecipeVisibilityMatrix } from './testing/moderation.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { migratedPglite } from './testing/pglite.js';
import { memberScope, publicScope, unrestrictedScope } from './testing/read-scopes.js';

const ana: CommentAuthor = { id: UserIdSchema.parse('user-ana'), name: 'Ana' };
const bob: CommentAuthor = { id: UserIdSchema.parse('user-bob'), name: 'Bob' };
const cleo: CommentAuthor = { id: UserIdSchema.parse('user-cleo'), name: 'Cléo' };

const [first, second] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(first && second, 'au moins deux recettes de démonstration');

const AUTHOR_IDS = [ana.id, bob.id, cleo.id];

const atMinute = (minute: number) => new Date(Date.UTC(2026, 10, 11, 10, minute, 0, 0));

const ALL = { after: null, limit: 50 };

const byIdDesc = (a: StoredComment, b: StoredComment) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

const positionOf = (comment: StoredComment): CommentCursor => ({
  createdAt: comment.createdAt,
  id: comment.id,
});

interface CommentHarness {
  readonly comments: CommentStore;
  readonly recipes: RecipeStore;
  readonly dispose: () => Promise<void>;
}

interface PgliteCommentHarness extends CommentHarness {
  readonly db: AppDatabase;
  readonly queries: string[];
}

async function pgliteHarness(): Promise<PgliteCommentHarness> {
  const client = await migratedPglite();
  const queries: string[] = [];
  const db = drizzle({
    client,
    schema,
    logger: {
      logQuery: (query) => {
        queries.push(query);
      },
    },
  });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: ana.id, name: ana.name, email: 'ana@famille.example' },
    { id: bob.id, name: bob.name, email: 'bob@famille.example' },
    { id: cleo.id, name: cleo.name, email: 'cleo@famille.example' },
  ]);
  queries.length = 0;
  return {
    db,
    queries,
    comments: createDrizzleCommentStore(db),
    recipes: createDrizzleStore(db, (work) => db.transaction(work)),
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<CommentHarness> {
  const recipes = createInMemoryStore();
  return Promise.resolve({
    comments: createInMemoryCommentStore(recipes),
    recipes,
    dispose: () => Promise.resolve(),
  });
}

const harnesses: Record<string, () => Promise<CommentHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('CommentStore — %s', (_name, makeHarness) => {
  let harness: CommentHarness;
  let comments: CommentStore;

  const post = async (
    recipeId: string,
    author: CommentAuthor,
    minute: number,
    body = `Commentaire de la minute ${String(minute)}`,
  ): Promise<StoredComment> => {
    const created = await comments.create(
      recipeId,
      author,
      aCommentInput({ body }),
      atMinute(minute),
      unrestrictedScope,
    );
    assert(created, `commentaire refusé sur ${recipeId}`);
    return created;
  };

  const walk = async (recipeId: string, limit: number, scope: ReadScope = unrestrictedScope) => {
    const pages: (readonly string[])[] = [];
    let after: CommentCursor | null = null;
    do {
      const page = await comments.page(recipeId, { after, limit }, scope);
      pages.push(page.items.map((comment) => comment.id));
      after = page.next;
    } while (after !== null && pages.length < 10);
    return pages;
  };

  beforeEach(async () => {
    harness = await makeHarness();
    comments = harness.comments;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('ne rend aucun commentaire, ni suite, pour une recette sans commentaire', async () => {
    expect(await comments.page(first, ALL, unrestrictedScope)).toEqual({ items: [], next: null });
  });

  it('rend le commentaire créé avec son auteur, son type, son texte et sa date', async () => {
    const created = await comments.create(
      first,
      ana,
      aCommentInput({ kind: 'suggestion', body: 'Un peu moins de sel ?' }),
      atMinute(0),
      unrestrictedScope,
    );

    expect(created).toEqual({
      id: expect.stringMatching(/.+/) as unknown,
      recipeId: first,
      authorId: ana.id,
      authorName: 'Ana',
      kind: 'suggestion',
      body: 'Un peu moins de sel ?',
      createdAt: '2026-11-11T10:00:00.000Z',
      updatedAt: null,
      hiddenAt: null,
    });
    expect(await comments.page(first, ALL, unrestrictedScope)).toEqual({
      items: [created],
      next: null,
    });
  });

  it('refuse un commentaire sur une recette inconnue, sans rien enregistrer', async () => {
    expect(
      await comments.create(
        'recette-inconnue',
        ana,
        aCommentInput(),
        atMinute(0),
        unrestrictedScope,
      ),
    ).toBeNull();

    expect(await comments.page('recette-inconnue', ALL, unrestrictedScope)).toEqual({
      items: [],
      next: null,
    });
  });

  it('classe les commentaires du plus récent au plus ancien', async () => {
    const early = await post(first, ana, 1);
    const late = await post(first, bob, 30);
    const middle = await post(first, cleo, 12);

    const { items } = await comments.page(first, ALL, unrestrictedScope);

    expect(items.map((comment) => comment.id)).toEqual([late.id, middle.id, early.id]);
    expect(new Set([early.id, middle.id, late.id]).size).toBe(3);
  });

  it('départage par identifiant décroissant les commentaires publiés au même instant', async () => {
    const sameInstant = [
      await post(first, ana, 5),
      await post(first, bob, 5),
      await post(first, cleo, 5),
    ];
    const older = await post(first, ana, 4);

    const { items } = await comments.page(first, ALL, unrestrictedScope);

    expect(items.map((comment) => comment.id)).toEqual([
      ...[...sameInstant].sort(byIdDesc).map((comment) => comment.id),
      older.id,
    ]);
  });

  it('ne rend que les commentaires de la recette demandée', async () => {
    const onFirst = await post(first, ana, 1);
    await post(second, bob, 2);

    expect(
      (await comments.page(first, ALL, unrestrictedScope)).items.map((comment) => comment.id),
    ).toEqual([onFirst.id]);
  });

  it('coupe la page à la limite et désigne par le curseur le dernier commentaire rendu', async () => {
    await post(first, ana, 1);
    const newest = await post(first, bob, 3);
    const lastShown = await post(first, cleo, 2);

    const page = await comments.page(first, { after: null, limit: 2 }, unrestrictedScope);

    expect(page.items.map((comment) => comment.id)).toEqual([newest.id, lastShown.id]);
    expect(page.next).toEqual(positionOf(lastShown));
  });

  it('ne rend pas de curseur quand la page contient exactement les derniers commentaires', async () => {
    await post(first, ana, 1);
    await post(first, bob, 2);

    expect(
      (await comments.page(first, { after: null, limit: 2 }, unrestrictedScope)).next,
    ).toBeNull();
  });

  it('reprend après le curseur, sans doublon ni trou, même à horodatage égal', async () => {
    await post(first, ana, 1);
    await post(first, bob, 2);
    await post(first, cleo, 2);
    await post(first, ana, 2);
    await post(first, bob, 3);
    await post(first, cleo, 3);
    await post(second, ana, 2);
    const everything = (await comments.page(first, ALL, unrestrictedScope)).items.map(
      (comment) => comment.id,
    );

    const pages = await walk(first, 2);

    expect(pages.map((ids) => ids.length)).toEqual([2, 2, 2]);
    expect(pages.flat()).toEqual(everything);
    expect(everything).toHaveLength(6);
  });

  it('rend une page vide, sans curseur, après le plus ancien commentaire', async () => {
    const only = await post(first, ana, 1);

    expect(
      await comments.page(first, { after: positionOf(only), limit: 10 }, unrestrictedScope),
    ).toEqual({
      items: [],
      next: null,
    });
  });

  it('oublie les commentaires d’une recette supprimée, sans toucher à ceux des autres', async () => {
    const created = await harness.recipes.create(aCreateRecipeInput(), bob.id);
    await post(created.id, ana, 1);
    const kept = await post(first, ana, 2);

    await harness.recipes.delete(created.id);

    expect(await comments.page(created.id, ALL, unrestrictedScope)).toEqual({
      items: [],
      next: null,
    });
    expect((await comments.page(first, ALL, unrestrictedScope)).items).toEqual([kept]);
  });

  it('relit un commentaire par son identifiant, avec le nom de son auteur', async () => {
    const created = await post(first, ana, 1);
    await post(first, bob, 2);

    expect(await comments.getById(created.id, unrestrictedScope)).toEqual(created);
  });

  it('ne trouve ni un commentaire inconnu, ni un commentaire d’une recette supprimée', async () => {
    const recipe = await harness.recipes.create(aCreateRecipeInput(), bob.id);
    const orphan = await post(recipe.id, ana, 1);
    await harness.recipes.delete(recipe.id);

    expect(await comments.getById('commentaire-inconnu', unrestrictedScope)).toBeNull();
    expect(await comments.getById(orphan.id, unrestrictedScope)).toBeNull();
  });

  it('modifie le texte, garde le type et la date de publication, et date la modification', async () => {
    const created = await comments.create(
      first,
      ana,
      aCommentInput({ kind: 'suggestion', body: 'Un peu moins de sel ?' }),
      atMinute(0),
      unrestrictedScope,
    );
    assert(created, 'commentaire attendu');

    const updated = await comments.update(
      created.id,
      { body: 'Un peu moins de poivre ?' },
      atMinute(45),
    );

    const expected = {
      ...created,
      body: 'Un peu moins de poivre ?',
      updatedAt: '2026-11-11T10:45:00.000Z',
    };
    expect(updated).toEqual(expected);
    expect((await comments.page(first, ALL, unrestrictedScope)).items).toEqual([expected]);
  });

  it('change le type sans toucher au texte', async () => {
    const created = await post(first, ana, 1, 'Ajoutez une pincée de muscade.');

    const updated = await comments.update(created.id, { kind: 'suggestion' }, atMinute(2));

    expect(updated).toEqual({
      ...created,
      kind: 'suggestion',
      updatedAt: '2026-11-11T10:02:00.000Z',
    });
  });

  it('ne modifie que le commentaire visé', async () => {
    const target = await post(first, ana, 1);
    const other = await post(first, bob, 2);

    await comments.update(target.id, { body: 'Texte corrigé' }, atMinute(3));

    expect(await comments.getById(other.id, unrestrictedScope)).toEqual(other);
  });

  it('refuse de modifier un commentaire inconnu', async () => {
    await post(first, ana, 1);

    expect(await comments.update('commentaire-inconnu', { body: 'Texte' }, atMinute(2))).toBeNull();
  });

  it('supprime le seul commentaire visé, puis répond qu’il n’existe plus', async () => {
    const target = await post(first, ana, 1);
    const kept = await post(first, bob, 2);

    const removed = await comments.remove(target.id);
    const again = await comments.remove(target.id);

    expect(removed).toBe(true);
    expect(again).toBe(false);
    expect((await comments.page(first, ALL, unrestrictedScope)).items).toEqual([kept]);
    expect(await comments.getById(target.id, unrestrictedScope)).toBeNull();
  });

  it('refuse de supprimer un commentaire inconnu', async () => {
    const kept = await post(first, ana, 1);

    expect(await comments.remove('commentaire-inconnu')).toBe(false);
    expect((await comments.page(first, ALL, unrestrictedScope)).items).toEqual([kept]);
  });

  it('efface les commentaires du seul auteur visé sur toutes les recettes, et termine sans effet une seconde fois', async () => {
    await post(first, ana, 1);
    await post(second, ana, 2);
    const kept = await post(first, bob, 3);

    await comments.clearAuthoredBy(ana.id);
    await comments.clearAuthoredBy(ana.id);
    await comments.clearAuthoredBy(cleo.id);

    expect(await comments.page(first, ALL, unrestrictedScope)).toEqual({
      items: [kept],
      next: null,
    });
    expect(await comments.page(second, ALL, unrestrictedScope)).toEqual({ items: [], next: null });
  });

  describe('visibilité de la recette', () => {
    const seedCommentedMatrix = async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana.id);
      const onAnaHidden = await post(m.anaHidden, bob, 1);
      const onDemoHidden = await post(m.demoHidden, bob, 2);
      return { m, onAnaHidden, onDemoHidden };
    };

    it.each([
      ['le visiteur', publicScope],
      ['Bob', memberScope(bob.id)],
    ] as const)(
      'rend une page vide pour une recette masquée invisible du lecteur (%s)',
      async (_reader, scope) => {
        const { m } = await seedCommentedMatrix();

        expect(await comments.page(m.anaHidden, ALL, scope)).toEqual({ items: [], next: null });
        expect(await comments.page(m.demoHidden, ALL, scope)).toEqual({ items: [], next: null });
      },
    );

    it('rend la page d’une recette masquée à son autrice et sans restriction', async () => {
      const { m, onAnaHidden, onDemoHidden } = await seedCommentedMatrix();

      expect(await comments.page(m.anaHidden, ALL, memberScope(ana.id))).toEqual({
        items: [onAnaHidden],
        next: null,
      });
      expect(await comments.page(m.demoHidden, ALL, memberScope(ana.id))).toEqual({
        items: [],
        next: null,
      });
      expect(await comments.page(m.demoHidden, ALL, unrestrictedScope)).toEqual({
        items: [onDemoHidden],
        next: null,
      });
    });

    it('refuse un commentaire sur une recette masquée invisible, sans rien enregistrer', async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana.id);

      expect(
        await comments.create(m.anaHidden, bob, aCommentInput(), atMinute(1), memberScope(bob.id)),
      ).toBeNull();
      expect(
        await comments.create(m.demoHidden, ana, aCommentInput(), atMinute(2), memberScope(ana.id)),
      ).toBeNull();

      expect(await comments.page(m.anaHidden, ALL, unrestrictedScope)).toEqual({
        items: [],
        next: null,
      });
      expect(await comments.page(m.demoHidden, ALL, unrestrictedScope)).toEqual({
        items: [],
        next: null,
      });
    });

    it('accepte le commentaire de l’autrice sur sa recette masquée', async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana.id);

      const created = await comments.create(
        m.anaHidden,
        ana,
        aCommentInput({ body: 'Je la retravaille.' }),
        atMinute(3),
        memberScope(ana.id),
      );

      expect(created).toMatchObject({ recipeId: m.anaHidden, authorId: ana.id });
      expect(await comments.page(m.anaHidden, ALL, memberScope(ana.id))).toEqual({
        items: [created],
        next: null,
      });
    });

    it('ne retrouve pas par identifiant un commentaire d’une recette masquée invisible', async () => {
      const { onAnaHidden } = await seedCommentedMatrix();

      expect(await comments.getById(onAnaHidden.id, publicScope)).toBeNull();
      expect(await comments.getById(onAnaHidden.id, memberScope(bob.id))).toBeNull();
      expect(await comments.getById(onAnaHidden.id, memberScope(ana.id))).toEqual(onAnaHidden);
      expect(await comments.getById(onAnaHidden.id, unrestrictedScope)).toEqual(onAnaHidden);
    });

    it('rend de nouveau les commentaires d’une recette rétablie', async () => {
      const { m, onAnaHidden } = await seedCommentedMatrix();

      await harness.recipes.setHidden(m.anaHidden, null);

      expect(await comments.page(m.anaHidden, ALL, publicScope)).toEqual({
        items: [onAnaHidden],
        next: null,
      });
    });
  });

  describe('visibilité du commentaire', () => {
    const FIRST_HIDING = new Date('2026-11-12T09:30:00.000Z');
    const SECOND_HIDING = new Date('2026-11-12T18:45:00.000Z');
    const MATRIX_HIDDEN_ISO = MATRIX_HIDDEN_AT.toISOString();

    const seedHiddenComments = async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana.id);
      const anaOwn = await post(m.anaVisible, ana, 1, 'Ana sur son gratin');
      const bobHidden = await post(m.anaVisible, bob, 2, 'Bob, masqué par la modération');
      const bobVisible = await post(m.anaVisible, bob, 3, 'Bob, toujours visible');
      const underHiddenRecipe = await post(m.anaHidden, bob, 4, 'Bob sous la soupe masquée');
      await comments.setHidden(bobHidden.id, { at: MATRIX_HIDDEN_AT });
      await comments.setHidden(underHiddenRecipe.id, { at: MATRIX_HIDDEN_AT });
      return { m, anaOwn, bobHidden, bobVisible, underHiddenRecipe };
    };

    it.each([
      ['le visiteur', publicScope],
      ['Ana, propriétaire de la recette', memberScope(ana.id)],
      ['Cléo, autre membre', memberScope(cleo.id)],
    ] as const)('omet le commentaire masqué de la page lue par %s', async (_reader, scope) => {
      const { m, anaOwn, bobVisible } = await seedHiddenComments();

      expect(await comments.page(m.anaVisible, ALL, scope)).toEqual({
        items: [bobVisible, anaOwn],
        next: null,
      });
    });

    it.each([
      ['Bob, son auteur', memberScope(bob.id)],
      ['sans restriction', unrestrictedScope],
    ] as const)(
      'rend le commentaire masqué, à sa place dans l’ordre, à %s',
      async (_reader, scope) => {
        const { m, anaOwn, bobHidden, bobVisible } = await seedHiddenComments();

        expect(await comments.page(m.anaVisible, ALL, scope)).toEqual({
          items: [bobVisible, { ...bobHidden, hiddenAt: MATRIX_HIDDEN_ISO }, anaOwn],
          next: null,
        });
      },
    );

    it('pagine sans saut ni doublon autour d’un commentaire masqué', async () => {
      const { m, anaOwn, bobHidden, bobVisible } = await seedHiddenComments();

      const firstPublicPage = await comments.page(
        m.anaVisible,
        { after: null, limit: 1 },
        publicScope,
      );

      expect(firstPublicPage).toEqual({ items: [bobVisible], next: positionOf(bobVisible) });
      expect(await walk(m.anaVisible, 1, publicScope)).toEqual([[bobVisible.id], [anaOwn.id]]);
      expect(await walk(m.anaVisible, 1, memberScope(bob.id))).toEqual([
        [bobVisible.id],
        [bobHidden.id],
        [anaOwn.id],
      ]);
      expect(
        await comments.page(m.anaVisible, { after: positionOf(bobHidden), limit: 1 }, publicScope),
      ).toEqual({ items: [anaOwn], next: null });
    });

    it('ne retrouve pas par identifiant un commentaire masqué pour un autre que son auteur', async () => {
      const { bobHidden } = await seedHiddenComments();
      const expected = { ...bobHidden, hiddenAt: MATRIX_HIDDEN_ISO };

      expect(await comments.getById(bobHidden.id, publicScope)).toBeNull();
      expect(await comments.getById(bobHidden.id, memberScope(ana.id))).toBeNull();
      expect(await comments.getById(bobHidden.id, memberScope(cleo.id))).toBeNull();
      expect(await comments.getById(bobHidden.id, memberScope(bob.id))).toEqual(expected);
      expect(await comments.getById(bobHidden.id, unrestrictedScope)).toEqual(expected);
    });

    it('ne rend un commentaire masqué sous une recette masquée que sans restriction', async () => {
      const { m, underHiddenRecipe } = await seedHiddenComments();
      const expected = { ...underHiddenRecipe, hiddenAt: MATRIX_HIDDEN_ISO };

      expect(await comments.page(m.anaHidden, ALL, memberScope(ana.id))).toEqual({
        items: [],
        next: null,
      });
      expect(await comments.getById(underHiddenRecipe.id, memberScope(ana.id))).toBeNull();
      expect(await comments.getById(underHiddenRecipe.id, memberScope(bob.id))).toBeNull();
      expect(await comments.page(m.anaHidden, ALL, unrestrictedScope)).toEqual({
        items: [expected],
        next: null,
      });
    });

    it('masque et rétablit un commentaire, et garde la première date de masquage', async () => {
      const created = await post(first, bob, 1);

      const hidden = await comments.setHidden(created.id, { at: FIRST_HIDING });
      const hiddenAgain = await comments.setHidden(created.id, { at: SECOND_HIDING });

      expect(hidden).toEqual({ ...created, hiddenAt: FIRST_HIDING.toISOString() });
      expect(hiddenAgain).toEqual(hidden);
      expect(await comments.getById(created.id, unrestrictedScope)).toEqual(hidden);
      expect(await comments.getById(created.id, publicScope)).toBeNull();

      const restored = await comments.setHidden(created.id, null);

      expect(restored).toEqual({ ...created, hiddenAt: null });
      expect(await comments.getById(created.id, publicScope)).toEqual(restored);
      expect((await comments.page(first, ALL, publicScope)).items).toEqual([restored]);
    });

    it('rétablit sans effet un commentaire visible', async () => {
      const visible = await post(first, ana, 1);

      expect(await comments.setHidden(visible.id, null)).toEqual(visible);
      expect(await comments.getById(visible.id, publicScope)).toEqual(visible);
    });

    it('répond null en masquant ou rétablissant un commentaire inconnu', async () => {
      expect(await comments.setHidden('commentaire-inconnu', { at: FIRST_HIDING })).toBeNull();
      expect(await comments.setHidden('commentaire-inconnu', null)).toBeNull();
    });

    it('ne touche pas la date de masquage par une modification du texte', async () => {
      const created = await post(first, bob, 1);
      await comments.setHidden(created.id, { at: FIRST_HIDING });

      const updated = await comments.update(created.id, { body: 'Texte corrigé' }, atMinute(5));

      expect(updated).toEqual({
        ...created,
        body: 'Texte corrigé',
        updatedAt: '2026-11-11T10:05:00.000Z',
        hiddenAt: FIRST_HIDING.toISOString(),
      });
      expect(await comments.getById(created.id, memberScope(bob.id))).toEqual(updated);
    });

    describe('liste des commentaires masqués', () => {
      const hidingAt = (hour: number) => new Date(Date.UTC(2026, 10, 12, hour, 0, 0));

      it('liste les commentaires masqués du plus récent au plus ancien, bornés par la limite', async () => {
        const oldest = await post(first, bob, 1);
        const newest = await post(first, ana, 2);
        const middle = await post(second, cleo, 3);
        await post(first, cleo, 4);
        await comments.setHidden(oldest.id, { at: hidingAt(9) });
        await comments.setHidden(newest.id, { at: hidingAt(11) });
        await comments.setHidden(middle.id, { at: hidingAt(10) });
        const hidden = (comment: StoredComment, hour: number) => ({
          ...comment,
          hiddenAt: hidingAt(hour).toISOString(),
        });

        expect(await comments.listHidden(10)).toEqual([
          hidden(newest, 11),
          hidden(middle, 10),
          hidden(oldest, 9),
        ]);
        expect(await comments.listHidden(2)).toEqual([hidden(newest, 11), hidden(middle, 10)]);
      });

      it('départage par identifiant décroissant les commentaires masqués au même instant', async () => {
        const posted = [
          await post(first, bob, 1),
          await post(first, ana, 2),
          await post(first, cleo, 3),
        ];
        for (const comment of posted) {
          await comments.setHidden(comment.id, { at: hidingAt(9) });
        }

        expect((await comments.listHidden(10)).map((comment) => comment.id)).toEqual(
          posted.map((comment) => comment.id).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0)),
        );
      });

      it('liste les commentaires masqués de toutes les recettes, masquées comprises, avec le nom de leur auteur', async () => {
        const { bobHidden, underHiddenRecipe } = await seedHiddenComments();

        expect(await comments.listHidden(10)).toEqual(
          [
            { ...bobHidden, hiddenAt: MATRIX_HIDDEN_ISO },
            { ...underHiddenRecipe, hiddenAt: MATRIX_HIDDEN_ISO },
          ].sort(byIdDesc),
        );
      });

      it('compte les commentaires masqués', async () => {
        expect(await comments.countHidden()).toBe(0);

        await seedHiddenComments();

        expect(await comments.countHidden()).toBe(2);
      });

      it('n’y fait plus figurer un commentaire rétabli', async () => {
        const { bobHidden, underHiddenRecipe } = await seedHiddenComments();

        await comments.setHidden(bobHidden.id, null);

        expect(await comments.listHidden(10)).toEqual([
          { ...underHiddenRecipe, hiddenAt: MATRIX_HIDDEN_ISO },
        ]);
        expect(await comments.countHidden()).toBe(1);
      });

      it('n’y fait plus figurer le commentaire masqué d’une recette supprimée', async () => {
        const { m, bobHidden } = await seedHiddenComments();

        await harness.recipes.delete(m.anaHidden);

        expect(await comments.listHidden(10)).toEqual([
          { ...bobHidden, hiddenAt: MATRIX_HIDDEN_ISO },
        ]);
        expect(await comments.countHidden()).toBe(1);
      });
    });
  });
});

describe('CommentStore — Postgres : lecture jointe aux comptes', () => {
  let harness: PgliteCommentHarness;

  beforeEach(async () => {
    harness = await pgliteHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const insertDirectly = (
    rows: readonly {
      readonly id: string;
      readonly authorId: string;
      readonly createdAt?: Date;
    }[],
  ) =>
    harness.db.insert(schema.recipeComments).values(
      rows.map((row) => ({
        id: row.id,
        recipeId: first,
        authorId: row.authorId,
        kind: 'avis' as const,
        body: `Commentaire ${row.id}`,
        ...(row.createdAt === undefined ? {} : { createdAt: row.createdAt }),
      })),
    );

  it('affiche le nom courant de l’auteur après un renommage', async () => {
    await insertDirectly([{ id: 'c-1', authorId: ana.id, createdAt: atMinute(1) }]);

    await harness.db
      .update(schema.users)
      .set({ name: 'Ana Martin' })
      .where(eq(schema.users.id, ana.id));

    const { items } = await harness.comments.page(first, ALL, unrestrictedScope);
    expect(items.map((comment) => comment.authorName)).toEqual(['Ana Martin']);
  });

  it('relit par identifiant le nom courant de l’auteur après un renommage', async () => {
    await insertDirectly([{ id: 'c-1', authorId: ana.id, createdAt: atMinute(1) }]);

    await harness.db
      .update(schema.users)
      .set({ name: 'Ana Martin' })
      .where(eq(schema.users.id, ana.id));

    expect((await harness.comments.getById('c-1', unrestrictedScope))?.authorName).toBe(
      'Ana Martin',
    );
  });

  it('lit une page et les noms de tous ses auteurs en une seule requête', async () => {
    await insertDirectly(
      Array.from({ length: 9 }, (_, i) => ({
        id: `c-${String(i)}`,
        authorId: AUTHOR_IDS[i % AUTHOR_IDS.length] ?? ana.id,
        createdAt: atMinute(i),
      })),
    );
    harness.queries.length = 0;
    const { queries } = harness;

    const { items } = await harness.comments.page(
      first,
      { after: null, limit: 5 },
      unrestrictedScope,
    );

    expect(items.map((comment) => comment.authorName)).toEqual([
      'Cléo',
      'Bob',
      'Ana',
      'Cléo',
      'Bob',
    ]);
    expect(queries).toHaveLength(1);
  });

  it('pagine sans saut ni doublon des commentaires horodatés par la base', async () => {
    await insertDirectly([
      { id: 'c-a', authorId: ana.id },
      { id: 'c-b', authorId: bob.id },
      { id: 'c-c', authorId: cleo.id },
    ]);

    const firstPage = await harness.comments.page(
      first,
      { after: null, limit: 2 },
      unrestrictedScope,
    );
    assert(firstPage.next, 'une seconde page est attendue');
    const secondPage = await harness.comments.page(
      first,
      { after: firstPage.next, limit: 2 },
      unrestrictedScope,
    );

    expect([...firstPage.items, ...secondPage.items].map((comment) => comment.id)).toEqual([
      'c-c',
      'c-b',
      'c-a',
    ]);
    expect(secondPage.next).toBeNull();
  });

  it('fait disparaître les commentaires d’un compte supprimé, sans toucher à ceux des autres', async () => {
    await insertDirectly([
      { id: 'c-ana', authorId: ana.id, createdAt: atMinute(1) },
      { id: 'c-bob', authorId: bob.id, createdAt: atMinute(2) },
    ]);

    await harness.db.delete(schema.users).where(eq(schema.users.id, ana.id));

    const { items } = await harness.comments.page(first, ALL, unrestrictedScope);
    expect(items.map((comment) => comment.id)).toEqual(['c-bob']);
  });
});
