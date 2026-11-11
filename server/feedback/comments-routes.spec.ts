import { assert, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { AppDeps } from '../app.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryStore } from '../store.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';
import {
  type CommentAuthor,
  createInMemoryCommentStore,
  type StoredComment,
} from './comment-store.js';

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const commentsPath = (recipeId: string, query = '') =>
  `/api/recipes/${recipeId}/comments${query === '' ? '' : `?${query}`}`;

const atMinute = (minute: number) => new Date(Date.UTC(2026, 10, 11, 10, minute, 0, 0));

const tokenOf = (json: string) => Buffer.from(json, 'utf8').toString('base64url');

const ProblemSchema = z.object({ type: z.string(), status: z.number() });
const PageSchema = z.object({
  items: z.array(z.object({ id: z.string() }).loose()),
  nextCursor: z.string().nullable(),
});

const mediaTypeOf = (res: Response) => res.headers.get('content-type')?.split(';')[0] ?? null;

async function received(res: Response) {
  const body: unknown = await res.json();
  return { status: res.status, mediaType: mediaTypeOf(res), body };
}

async function receivedProblem(res: Response) {
  const body: unknown = await res.json();
  const problem = ProblemSchema.safeParse(body);
  return { status: res.status, mediaType: mediaTypeOf(res), body: problem.data ?? body };
}

async function pageOf(res: Response) {
  expect(res.status).toBe(200);
  return PageSchema.parse(await res.json());
}

const pageResponse = (items: readonly unknown[], nextCursor: string | null) => ({
  status: 200,
  mediaType: 'application/json',
  body: { items, nextCursor },
});

const problemResponse = (status: number) => ({
  status,
  mediaType: 'application/problem+json',
  body: { type: 'about:blank', status },
});

const authorOf = (session: TestSession, name: string): CommentAuthor => ({
  id: UserIdSchema.parse(session.userId),
  name,
});

interface Rights {
  readonly canEdit: boolean;
  readonly canDelete: boolean;
}

const publicView = (comment: StoredComment, { canEdit, canDelete }: Rights) => ({
  id: comment.id,
  kind: comment.kind,
  body: comment.body,
  authorName: comment.authorName,
  createdAt: comment.createdAt,
  editedAt: null,
  canEdit,
  canDelete,
});

const noRights: Rights = { canEdit: false, canDelete: false };

async function buildCommentsApp(overrides: Partial<AppDeps> = {}) {
  const store = createInMemoryStore();
  const comments = createInMemoryCommentStore(store);
  const testApp = buildTestApp({ store, comments, ...overrides });
  const ana = await openSession(testApp);
  const bob = await openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
  const cleo = await openSession(
    testApp,
    aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }),
  );
  const post = async (
    recipeId: string,
    session: TestSession,
    name: string,
    minute: number,
    body = `Commentaire de la minute ${String(minute)}`,
  ): Promise<StoredComment> => {
    const created = await comments.create(
      recipeId,
      authorOf(session, name),
      aCommentInput({ body }),
      atMinute(minute),
    );
    assert(created, `commentaire refusé sur ${recipeId}`);
    return created;
  };
  return { app: testApp.app, store, ana, bob, cleo, post };
}

describe('Commentaires — lecture publique', () => {
  it('rend une page vide à un visiteur, sans réponse partageable par un cache', async () => {
    const { app } = await buildCommentsApp();

    const res = await app.request(commentsPath(demo));

    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await received(res)).toEqual(pageResponse([], null));
  });

  it('rend à un visiteur chaque commentaire avec le nom de son auteur, son type, son texte et sa date, sans aucun droit', async () => {
    const { app, ana, bob, post } = await buildCommentsApp();
    const older = await post(demo, ana, 'Ana', 1, 'Parfait avec une salade verte.');
    const newer = await post(demo, bob, 'Bob', 7, 'Un peu moins de crème ?');

    const res = await app.request(commentsPath(demo));

    expect(await received(res)).toEqual(
      pageResponse([publicView(newer, noRights), publicView(older, noRights)], null),
    );
  });

  it('ne livre ni l’identifiant ni l’e-mail de l’auteur', async () => {
    const { app, ana, post } = await buildCommentsApp();
    await post(demo, ana, 'Ana', 1);

    const text = await (await app.request(commentsPath(demo))).text();

    expect(text).toContain('"authorName":"Ana"');
    expect(text).not.toContain(ana.userId);
    expect(text).not.toContain(ana.email);
    expect(text).not.toContain('authorId');
  });

  it('pose no-store sur la page lue par une personne connectée', async () => {
    const { ana } = await buildCommentsApp();

    const res = await ana.request(commentsPath(demo));

    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('refuse 404 les commentaires d’une recette inconnue', async () => {
    const { app } = await buildCommentsApp();

    const res = await app.request(commentsPath('recette-inconnue'));

    expect(await receivedProblem(res)).toEqual(problemResponse(404));
  });

  it('ne limite pas la lecture des commentaires', async () => {
    const { app } = await buildCommentsApp({
      clock: { now: () => Date.UTC(2026, 10, 11, 12, 0, 30) },
    });

    const statuses = [];
    for (let i = 0; i < 70; i++) statuses.push((await app.request(commentsPath(demo))).status);

    expect(new Set(statuses)).toEqual(new Set([200]));
  });
});

describe('Commentaires — droits annoncés au lecteur', () => {
  it.each([
    { reader: 'un visiteur', rights: noRights },
    { reader: 'l’auteur du commentaire', rights: { canEdit: true, canDelete: true } },
    { reader: 'la propriétaire de la recette', rights: { canEdit: false, canDelete: true } },
    { reader: 'une autre personne', rights: noRights },
  ] as const)('annonce à $reader ses droits sur un commentaire', async ({ reader, rights }) => {
    const { app, store, ana, bob, cleo, post } = await buildCommentsApp();
    const recipe = await store.create(aCreateRecipeInput(), UserIdSchema.parse(cleo.userId));
    const comment = await post(recipe.id, ana, 'Ana', 1);
    const readers: Record<typeof reader, (path: string) => Promise<Response>> = {
      'un visiteur': async (path) => app.request(path),
      'l’auteur du commentaire': (path) => ana.request(path),
      'la propriétaire de la recette': (path) => cleo.request(path),
      'une autre personne': (path) => bob.request(path),
    };

    const res = await readers[reader](commentsPath(recipe.id));

    expect(await received(res)).toEqual(pageResponse([publicView(comment, rights)], null));
  });

  it('ne laisse sur une recette de démonstration que l’auteur agir sur son commentaire', async () => {
    const { ana, bob, post } = await buildCommentsApp();
    const comment = await post(demo, ana, 'Ana', 1);

    const forAuthor = await ana.request(commentsPath(demo));
    const forOther = await bob.request(commentsPath(demo));

    expect(await received(forAuthor)).toEqual(
      pageResponse([publicView(comment, { canEdit: true, canDelete: true })], null),
    );
    expect(await received(forOther)).toEqual(pageResponse([publicView(comment, noRights)], null));
  });
});

describe('Commentaires — pagination', () => {
  it('rend les 10 plus récents par défaut, puis la suite au curseur, sans curseur à la fin', async () => {
    const { app, ana, post } = await buildCommentsApp();
    const posted: StoredComment[] = [];
    for (let minute = 0; minute < 12; minute++) posted.push(await post(demo, ana, 'Ana', minute));
    const newestFirst = posted.map((comment) => comment.id).reverse();

    const firstPage = await pageOf(await app.request(commentsPath(demo)));
    assert(firstPage.nextCursor, 'un curseur vers la suite est attendu');
    const secondPage = await pageOf(
      await app.request(commentsPath(demo, `cursor=${encodeURIComponent(firstPage.nextCursor)}`)),
    );

    expect(firstPage.items.map((item) => item.id)).toEqual(newestFirst.slice(0, 10));
    expect(secondPage.items.map((item) => item.id)).toEqual(newestFirst.slice(10));
    expect(secondPage.nextCursor).toBeNull();
  });

  it('parcourt toutes les pages sans doublon ni trou, même à horodatage égal', async () => {
    const { app, ana, bob, cleo, post } = await buildCommentsApp();
    const authors = [
      { session: ana, name: 'Ana' },
      { session: bob, name: 'Bob' },
      { session: cleo, name: 'Cléo' },
    ];
    for (let i = 0; i < 7; i++) {
      const author = authors[i % authors.length];
      assert(author, 'auteur attendu');
      await post(demo, author.session, author.name, Math.floor(i / 3));
    }
    const everything = (await pageOf(await app.request(commentsPath(demo, 'limit=50')))).items.map(
      (item) => item.id,
    );

    const seen: string[][] = [];
    let cursor: string | null = null;
    do {
      const query: string =
        cursor === null ? 'limit=3' : `limit=3&cursor=${encodeURIComponent(cursor)}`;
      const page = await pageOf(await app.request(commentsPath(demo, query)));
      seen.push(page.items.map((item) => item.id));
      cursor = page.nextCursor;
    } while (cursor !== null && seen.length < 10);

    expect(seen.map((ids) => ids.length)).toEqual([3, 3, 1]);
    expect(seen.flat()).toEqual(everything);
    expect(new Set(everything).size).toBe(7);
  });

  it('rend jusqu’à 50 commentaires par page', async () => {
    const { app, ana, post } = await buildCommentsApp();
    for (let i = 0; i < 52; i++) await post(demo, ana, 'Ana', i);

    const page = await pageOf(await app.request(commentsPath(demo, 'limit=50')));

    expect(page.items).toHaveLength(50);
    expect(page.nextCursor).not.toBeNull();
  });

  it('rend un seul commentaire par page à la limite basse', async () => {
    const { app, ana, post } = await buildCommentsApp();
    await post(demo, ana, 'Ana', 1);
    const newest = await post(demo, ana, 'Ana', 2);

    const page = await pageOf(await app.request(commentsPath(demo, 'limit=1')));

    expect(page.items.map((item) => item.id)).toEqual([newest.id]);
    expect(page.nextCursor).not.toBeNull();
  });

  it.each([
    { label: 'zéro', limit: '0' },
    { label: 'cinquante et un', limit: '51' },
    { label: 'négative', limit: '-1' },
    { label: 'décimale', limit: '2.5' },
    { label: 'non numérique', limit: 'dix' },
  ])('refuse 400 une limite $label', async ({ limit }) => {
    const { app } = await buildCommentsApp();

    const res = await app.request(commentsPath(demo, `limit=${limit}`));

    expect(await receivedProblem(res)).toEqual(problemResponse(400));
  });

  it.each([
    { label: 'hors base64url', cursor: '@@@!!!' },
    { label: 'qui n’est pas du JSON', cursor: tokenOf('pas du json') },
    { label: 'sans date', cursor: tokenOf('{"id":"c-1"}') },
    { label: 'à la date invalide', cursor: tokenOf('{"createdAt":"hier","id":"c-1"}') },
    {
      label: 'à l’identifiant vide',
      cursor: tokenOf('{"createdAt":"2026-11-11T10:00:00.000Z","id":""}'),
    },
    { label: 'vide', cursor: '' },
    { label: 'de plus de 200 caractères', cursor: 'A'.repeat(201) },
  ])('refuse 400 un curseur $label', async ({ cursor }) => {
    const { app } = await buildCommentsApp();

    const res = await app.request(commentsPath(demo, `cursor=${encodeURIComponent(cursor)}`));

    expect(await receivedProblem(res)).toEqual(problemResponse(400));
  });
});
