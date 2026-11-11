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
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { migratedPglite } from './testing/pglite.js';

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
    recipes: createDrizzleStore(db),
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
    );
    assert(created, `commentaire refusé sur ${recipeId}`);
    return created;
  };

  const walk = async (recipeId: string, limit: number) => {
    const pages: (readonly string[])[] = [];
    let after: CommentCursor | null = null;
    do {
      const page = await comments.page(recipeId, { after, limit });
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
    expect(await comments.page(first, ALL)).toEqual({ items: [], next: null });
  });

  it('rend le commentaire créé avec son auteur, son type, son texte et sa date', async () => {
    const created = await comments.create(
      first,
      ana,
      aCommentInput({ kind: 'suggestion', body: 'Un peu moins de sel ?' }),
      atMinute(0),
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
    });
    expect(await comments.page(first, ALL)).toEqual({ items: [created], next: null });
  });

  it('refuse un commentaire sur une recette inconnue, sans rien enregistrer', async () => {
    expect(await comments.create('recette-inconnue', ana, aCommentInput(), atMinute(0))).toBeNull();

    expect(await comments.page('recette-inconnue', ALL)).toEqual({ items: [], next: null });
  });

  it('classe les commentaires du plus récent au plus ancien', async () => {
    const early = await post(first, ana, 1);
    const late = await post(first, bob, 30);
    const middle = await post(first, cleo, 12);

    const { items } = await comments.page(first, ALL);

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

    const { items } = await comments.page(first, ALL);

    expect(items.map((comment) => comment.id)).toEqual([
      ...[...sameInstant].sort(byIdDesc).map((comment) => comment.id),
      older.id,
    ]);
  });

  it('ne rend que les commentaires de la recette demandée', async () => {
    const onFirst = await post(first, ana, 1);
    await post(second, bob, 2);

    expect((await comments.page(first, ALL)).items.map((comment) => comment.id)).toEqual([
      onFirst.id,
    ]);
  });

  it('coupe la page à la limite et désigne par le curseur le dernier commentaire rendu', async () => {
    await post(first, ana, 1);
    const newest = await post(first, bob, 3);
    const lastShown = await post(first, cleo, 2);

    const page = await comments.page(first, { after: null, limit: 2 });

    expect(page.items.map((comment) => comment.id)).toEqual([newest.id, lastShown.id]);
    expect(page.next).toEqual(positionOf(lastShown));
  });

  it('ne rend pas de curseur quand la page contient exactement les derniers commentaires', async () => {
    await post(first, ana, 1);
    await post(first, bob, 2);

    expect((await comments.page(first, { after: null, limit: 2 })).next).toBeNull();
  });

  it('reprend après le curseur, sans doublon ni trou, même à horodatage égal', async () => {
    await post(first, ana, 1);
    await post(first, bob, 2);
    await post(first, cleo, 2);
    await post(first, ana, 2);
    await post(first, bob, 3);
    await post(first, cleo, 3);
    await post(second, ana, 2);
    const everything = (await comments.page(first, ALL)).items.map((comment) => comment.id);

    const pages = await walk(first, 2);

    expect(pages.map((ids) => ids.length)).toEqual([2, 2, 2]);
    expect(pages.flat()).toEqual(everything);
    expect(everything).toHaveLength(6);
  });

  it('rend une page vide, sans curseur, après le plus ancien commentaire', async () => {
    const only = await post(first, ana, 1);

    expect(await comments.page(first, { after: positionOf(only), limit: 10 })).toEqual({
      items: [],
      next: null,
    });
  });

  it('oublie les commentaires d’une recette supprimée, sans toucher à ceux des autres', async () => {
    const created = await harness.recipes.create(aCreateRecipeInput(), bob.id);
    await post(created.id, ana, 1);
    const kept = await post(first, ana, 2);

    await harness.recipes.delete(created.id);

    expect(await comments.page(created.id, ALL)).toEqual({ items: [], next: null });
    expect((await comments.page(first, ALL)).items).toEqual([kept]);
  });

  it('relit un commentaire par son identifiant, avec le nom de son auteur', async () => {
    const created = await post(first, ana, 1);
    await post(first, bob, 2);

    expect(await comments.getById(created.id)).toEqual(created);
  });

  it('ne trouve ni un commentaire inconnu, ni un commentaire d’une recette supprimée', async () => {
    const recipe = await harness.recipes.create(aCreateRecipeInput(), bob.id);
    const orphan = await post(recipe.id, ana, 1);
    await harness.recipes.delete(recipe.id);

    expect(await comments.getById('commentaire-inconnu')).toBeNull();
    expect(await comments.getById(orphan.id)).toBeNull();
  });

  it('modifie le texte, garde le type et la date de publication, et date la modification', async () => {
    const created = await comments.create(
      first,
      ana,
      aCommentInput({ kind: 'suggestion', body: 'Un peu moins de sel ?' }),
      atMinute(0),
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
    expect((await comments.page(first, ALL)).items).toEqual([expected]);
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

    expect(await comments.getById(other.id)).toEqual(other);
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
    expect((await comments.page(first, ALL)).items).toEqual([kept]);
    expect(await comments.getById(target.id)).toBeNull();
  });

  it('refuse de supprimer un commentaire inconnu', async () => {
    const kept = await post(first, ana, 1);

    expect(await comments.remove('commentaire-inconnu')).toBe(false);
    expect((await comments.page(first, ALL)).items).toEqual([kept]);
  });

  it('efface les commentaires du seul auteur visé sur toutes les recettes, et termine sans effet une seconde fois', async () => {
    await post(first, ana, 1);
    await post(second, ana, 2);
    const kept = await post(first, bob, 3);

    await comments.clearAuthoredBy(ana.id);
    await comments.clearAuthoredBy(ana.id);
    await comments.clearAuthoredBy(cleo.id);

    expect(await comments.page(first, ALL)).toEqual({ items: [kept], next: null });
    expect(await comments.page(second, ALL)).toEqual({ items: [], next: null });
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

    const { items } = await harness.comments.page(first, ALL);
    expect(items.map((comment) => comment.authorName)).toEqual(['Ana Martin']);
  });

  it('relit par identifiant le nom courant de l’auteur après un renommage', async () => {
    await insertDirectly([{ id: 'c-1', authorId: ana.id, createdAt: atMinute(1) }]);

    await harness.db
      .update(schema.users)
      .set({ name: 'Ana Martin' })
      .where(eq(schema.users.id, ana.id));

    expect((await harness.comments.getById('c-1'))?.authorName).toBe('Ana Martin');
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

    const { items } = await harness.comments.page(first, { after: null, limit: 5 });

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

    const firstPage = await harness.comments.page(first, { after: null, limit: 2 });
    assert(firstPage.next, 'une seconde page est attendue');
    const secondPage = await harness.comments.page(first, { after: firstPage.next, limit: 2 });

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

    const { items } = await harness.comments.page(first, ALL);
    expect(items.map((comment) => comment.id)).toEqual(['c-bob']);
  });
});
