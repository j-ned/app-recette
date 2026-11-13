import { assert, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { AppDeps } from '../app.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryStore } from '../store.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { unrestrictedScope } from '../testing/read-scopes.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp, TEST_ORIGIN } from '../testing/test-app.js';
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
  hiddenAt: null,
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
      unrestrictedScope,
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

const commentPath = (commentId: string) => `/api/comments/${commentId}`;

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const NOW = Date.UTC(2026, 10, 11, 12, 0, 30);
const fixedClock = { now: () => NOW };
const NOW_ISO = '2026-11-11T12:00:30.000Z';

const publish = (session: TestSession, recipeId: string, body: unknown) =>
  session.request(commentsPath(recipeId), jsonRequest('POST', body));

const edit = (session: TestSession, commentId: string, body: unknown) =>
  session.request(commentPath(commentId), jsonRequest('PATCH', body));

const erase = (session: TestSession, commentId: string) =>
  session.request(commentPath(commentId), { method: 'DELETE' });

const createdResponse = (body: unknown) => ({
  status: 201,
  mediaType: 'application/json',
  body,
});

const okResponse = (body: unknown) => ({ status: 200, mediaType: 'application/json', body });

const anyId = expect.stringMatching(/.+/) as unknown;

async function idsOn(
  app: { request: (path: string) => Response | Promise<Response> },
  recipeId: string,
) {
  return (await pageOf(await app.request(commentsPath(recipeId, 'limit=50')))).items.map(
    (item) => item.id,
  );
}

describe('Commentaires — publier', () => {
  it('publie le commentaire d’une personne connectée et rend sa vue, horodatée par l’horloge', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });

    const res = await publish(
      ana,
      demo,
      aCommentInput({ kind: 'suggestion', body: 'Un peu moins de crème ?' }),
    );

    expect(await received(res)).toEqual(
      createdResponse({
        id: anyId,
        kind: 'suggestion',
        body: 'Un peu moins de crème ?',
        authorName: 'Ana',
        createdAt: NOW_ISO,
        editedAt: null,
        canEdit: true,
        canDelete: true,
        hiddenAt: null,
      }),
    );
  });

  it('signe le commentaire du nom de la personne connectée', async () => {
    const { cleo } = await buildCommentsApp({ clock: fixedClock });

    const res = await publish(cleo, demo, aCommentInput());

    expect(await received(res)).toMatchObject({ status: 201, body: { authorName: 'Cléo' } });
  });

  it('place le commentaire publié en tête de la liste lue par tous', async () => {
    const { app, ana, bob, post } = await buildCommentsApp({ clock: fixedClock });
    const older = await post(demo, bob, 'Bob', 1);

    const res = await publish(ana, demo, aCommentInput());
    const created = z.object({ id: z.string() }).safeParse(await res.json()).data;

    expect(res.status).toBe(201);
    expect(await idsOn(app, demo)).toEqual([created?.id, older.id]);
  });

  it('enregistre le texte sans les espaces qui l’entourent', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });

    const res = await publish(ana, demo, { ...aCommentInput(), body: '   Délicieux.   ' });

    expect(await received(res)).toMatchObject({ status: 201, body: { body: 'Délicieux.' } });
  });

  it('accepte un texte de 500 caractères exactement', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });

    const res = await publish(ana, demo, aCommentInput({ body: 'é'.repeat(500) }));

    expect(res.status).toBe(201);
  });

  it('ne livre ni l’identifiant ni l’e-mail de l’auteur dans la réponse', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });

    const text = await (await publish(ana, demo, aCommentInput())).text();

    expect(text).toContain('"authorName":"Ana"');
    expect(text).not.toContain(ana.userId);
    expect(text).not.toContain(ana.email);
    expect(text).not.toContain('authorId');
  });

  it('refuse 401 un commentaire sans session, sans rien enregistrer', async () => {
    const { app } = await buildCommentsApp({ clock: fixedClock });

    const res = await app.request(
      commentsPath(demo),
      browserRequest(jsonRequest('POST', aCommentInput())),
    );

    expect(await receivedProblem(res)).toEqual(problemResponse(401));
    expect(await idsOn(app, demo)).toEqual([]);
  });

  it('refuse 404 un commentaire sur une recette inconnue', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });

    const res = await publish(ana, 'recette-inconnue', aCommentInput());

    expect(await receivedProblem(res)).toEqual(problemResponse(404));
  });

  it.each([
    { label: 'un type inconnu', body: { kind: 'autre', body: 'Parfait.' } },
    { label: 'sans type', body: { body: 'Parfait.' } },
    { label: 'un texte vide', body: { kind: 'avis', body: '' } },
    { label: 'un texte fait d’espaces', body: { kind: 'avis', body: '   ' } },
    { label: 'un texte de 501 caractères', body: { kind: 'avis', body: 'a'.repeat(501) } },
    { label: 'sans texte', body: { kind: 'avis' } },
    {
      label: 'un texte contenant un caractère NUL',
      body: { kind: 'avis', body: 'Bon\u0000appétit' },
    },
  ])('refuse 400 $label, sans rien enregistrer', async ({ body }) => {
    const { app, ana } = await buildCommentsApp({ clock: fixedClock });

    const res = await publish(ana, demo, body);

    expect(await receivedProblem(res)).toEqual(problemResponse(400));
    expect(await idsOn(app, demo)).toEqual([]);
  });

  it('répond 429 avec Retry-After au-delà de 5 commentaires par minute et par IP', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });
    const publishFrom = (ip: string) =>
      ana.request(commentsPath(demo), {
        ...jsonRequest('POST', aCommentInput()),
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      });

    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await publishFrom('203.0.113.7')).status);
    const blocked = await publishFrom('203.0.113.7');
    const otherIp = await publishFrom('198.51.100.9');

    expect(statuses).toEqual(Array<number>(5).fill(201));
    expect(blocked.headers.get('retry-after')).toBe('30');
    expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
    expect(otherIp.status).toBe(201);
  });
});

describe('Commentaires — modifier', () => {
  it('laisse l’auteur modifier son texte, garde le type et date la modification', async () => {
    const { ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1, 'Un peu moins de sel ?');

    const res = await edit(ana, comment.id, { body: 'Un peu moins de poivre ?' });

    expect(await received(res)).toEqual(
      okResponse({
        ...publicView(comment, { canEdit: true, canDelete: true }),
        body: 'Un peu moins de poivre ?',
        editedAt: NOW_ISO,
      }),
    );
  });

  it('laisse l’auteur changer le type sans toucher au texte', async () => {
    const { ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);

    const res = await edit(ana, comment.id, { kind: 'suggestion' });

    expect(await received(res)).toEqual(
      okResponse({
        ...publicView(comment, { canEdit: true, canDelete: true }),
        kind: 'suggestion',
        editedAt: NOW_ISO,
      }),
    );
  });

  it('montre la modification à tous les lecteurs', async () => {
    const { app, ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);

    await edit(ana, comment.id, { kind: 'suggestion', body: 'Texte corrigé' });

    expect(await received(await app.request(commentsPath(demo)))).toEqual(
      pageResponse(
        [
          {
            ...publicView(comment, noRights),
            kind: 'suggestion',
            body: 'Texte corrigé',
            editedAt: NOW_ISO,
          },
        ],
        null,
      ),
    );
  });

  it.each([
    { who: 'la propriétaire de la recette', editor: 'cleo' },
    { who: 'une autre personne', editor: 'bob' },
  ] as const)('refuse 403 la modification par $who, sans rien changer', async ({ editor }) => {
    const testApp = await buildCommentsApp({ clock: fixedClock });
    const { app, store, ana, post } = testApp;
    const recipe = await store.create(
      aCreateRecipeInput(),
      UserIdSchema.parse(testApp.cleo.userId),
    );
    const comment = await post(recipe.id, ana, 'Ana', 1, 'Texte d’origine');

    const res = await edit(testApp[editor], comment.id, { body: 'Texte réécrit' });

    expect(await receivedProblem(res)).toEqual(problemResponse(403));
    expect(await received(await app.request(commentsPath(recipe.id)))).toEqual(
      pageResponse([publicView(comment, noRights)], null),
    );
  });

  it('refuse 404 la modification d’un commentaire inconnu', async () => {
    const { ana } = await buildCommentsApp({ clock: fixedClock });

    const res = await edit(ana, 'commentaire-inconnu', { body: 'Texte' });

    expect(await receivedProblem(res)).toEqual(problemResponse(404));
  });

  it('refuse 401 une modification sans session, sans rien changer', async () => {
    const { app, ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);

    const res = await app.request(
      commentPath(comment.id),
      browserRequest(jsonRequest('PATCH', { body: 'Texte réécrit' })),
    );

    expect(await receivedProblem(res)).toEqual(problemResponse(401));
    expect(await received(await app.request(commentsPath(demo)))).toEqual(
      pageResponse([publicView(comment, noRights)], null),
    );
  });

  it.each([
    { label: 'rien à modifier', body: {} },
    { label: 'un texte vide', body: { body: '' } },
    { label: 'un texte de 501 caractères', body: { body: 'a'.repeat(501) } },
    { label: 'un type inconnu', body: { kind: 'autre' } },
    { label: 'un texte contenant un caractère NUL', body: { body: 'Bon\u0000appétit' } },
  ])('refuse 400 $label, sans rien changer', async ({ body }) => {
    const { app, ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);

    const res = await edit(ana, comment.id, body);

    expect(await receivedProblem(res)).toEqual(problemResponse(400));
    expect(await received(await app.request(commentsPath(demo)))).toEqual(
      pageResponse([publicView(comment, noRights)], null),
    );
  });
});

describe('Commentaires — supprimer', () => {
  it('laisse l’auteur supprimer son commentaire', async () => {
    const { app, ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);
    const kept = await post(demo, ana, 'Ana', 2);

    const res = await erase(ana, comment.id);

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await idsOn(app, demo)).toEqual([kept.id]);
  });

  it('laisse la propriétaire de la recette supprimer le commentaire d’une autre personne', async () => {
    const { app, store, ana, cleo, post } = await buildCommentsApp({ clock: fixedClock });
    const recipe = await store.create(aCreateRecipeInput(), UserIdSchema.parse(cleo.userId));
    const comment = await post(recipe.id, ana, 'Ana', 1);

    const res = await erase(cleo, comment.id);

    expect(res.status).toBe(204);
    expect(await idsOn(app, recipe.id)).toEqual([]);
  });

  it('refuse 403 la suppression par une personne sans lien, sans rien supprimer', async () => {
    const { app, store, ana, bob, cleo, post } = await buildCommentsApp({ clock: fixedClock });
    const recipe = await store.create(aCreateRecipeInput(), UserIdSchema.parse(cleo.userId));
    const comment = await post(recipe.id, ana, 'Ana', 1);

    const res = await erase(bob, comment.id);

    expect(await receivedProblem(res)).toEqual(problemResponse(403));
    expect(await idsOn(app, recipe.id)).toEqual([comment.id]);
  });

  it('ne laisse sur une recette de démonstration que l’auteur supprimer son commentaire', async () => {
    const { app, ana, bob, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);

    const byOther = await erase(bob, comment.id);
    const remaining = await idsOn(app, demo);
    const byAuthor = await erase(ana, comment.id);

    expect(await receivedProblem(byOther)).toEqual(problemResponse(403));
    expect(remaining).toEqual([comment.id]);
    expect(byAuthor.status).toBe(204);
    expect(await idsOn(app, demo)).toEqual([]);
  });

  it('refuse 404 la suppression d’un commentaire inconnu, ou déjà supprimé', async () => {
    const { ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);
    await erase(ana, comment.id);

    const unknown = await erase(ana, 'commentaire-inconnu');
    const again = await erase(ana, comment.id);

    expect(await receivedProblem(unknown)).toEqual(problemResponse(404));
    expect(await receivedProblem(again)).toEqual(problemResponse(404));
  });

  it('refuse 401 une suppression sans session, sans rien supprimer', async () => {
    const { app, ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);

    const res = await app.request(commentPath(comment.id), browserRequest({ method: 'DELETE' }));

    expect(await receivedProblem(res)).toEqual(problemResponse(401));
    expect(await idsOn(app, demo)).toEqual([comment.id]);
  });
});

describe('Commentaires — modération du débit et CORS', () => {
  it('répond 429 au-delà de 60 modifications et suppressions par minute et par IP', async () => {
    const { ana, post } = await buildCommentsApp({ clock: fixedClock });
    const comment = await post(demo, ana, 'Ana', 1);
    const editFrom = (ip: string) =>
      ana.request(commentPath(comment.id), {
        ...jsonRequest('PATCH', { body: 'Texte corrigé' }),
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      });

    const statuses = [];
    for (let i = 0; i < 60; i++) statuses.push((await editFrom('203.0.113.7')).status);
    const blocked = await editFrom('203.0.113.7');
    const otherIp = await editFrom('198.51.100.9');

    expect(statuses).toEqual(Array<number>(60).fill(200));
    expect(blocked.headers.get('retry-after')).toBe('30');
    expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
    expect(otherIp.status).toBe(200);
  });

  it('accepte le préflight CORS d’une modification depuis une origine déclarée', async () => {
    const { app } = await buildCommentsApp();

    const res = await app.request(commentPath('c-1'), {
      method: 'OPTIONS',
      headers: {
        origin: TEST_ORIGIN,
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'content-type',
      },
    });

    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(TEST_ORIGIN);
    expect(res.headers.get('access-control-allow-methods')?.split(',')).toContain('PATCH');
  });
});
