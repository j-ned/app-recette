import { assert, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { AppDeps } from '../app.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';

const [first] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(first, 'au moins une recette de démonstration');

const votesPath = (recipeId: string) => `/api/recipes/${recipeId}/votes`;
const votePath = (recipeId: string) => `/api/recipes/${recipeId}/vote`;

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const castVote = (session: TestSession, recipeId: string, value: unknown) =>
  session.request(votePath(recipeId), jsonRequest('PUT', { value }));

const retractVote = (session: TestSession, recipeId: string) =>
  session.request(votePath(recipeId), { method: 'DELETE' });

const noVote = { up: 0, down: 0, mine: null };

async function buildAppWithTwoUsers(overrides: Partial<AppDeps> = {}) {
  const testApp = buildTestApp(overrides);
  const ana = await openSession(testApp);
  const bob = await openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
  return { app: testApp.app, ana, bob };
}

const ProblemSchema = z.object({ type: z.string(), status: z.number() });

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

const tallyResponse = (tally: unknown) => ({
  status: 200,
  mediaType: 'application/json',
  body: tally,
});

const problemResponse = (status: number) => ({
  status,
  mediaType: 'application/problem+json',
  body: { type: 'about:blank', status },
});

describe('Votes — lecture des compteurs', () => {
  it('rend des compteurs à zéro à un visiteur, sans réponse partageable par un cache', async () => {
    const { app } = buildTestApp();

    const res = await app.request(votesPath(first));

    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await received(res)).toEqual(tallyResponse(noVote));
  });

  it('rend à un visiteur les compteurs de tous les votes, sans vote personnel', async () => {
    const { app, ana, bob } = await buildAppWithTwoUsers();
    await castVote(ana, first, 1);
    await castVote(bob, first, -1);

    const res = await app.request(votesPath(first));

    expect(await received(res)).toEqual(tallyResponse({ up: 1, down: 1, mine: null }));
  });

  it('rend à chaque personne connectée les compteurs et son propre vote', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    await castVote(ana, first, 1);
    await castVote(bob, first, -1);

    const forAna = await ana.request(votesPath(first));
    const forBob = await bob.request(votesPath(first));

    expect(forAna.headers.get('cache-control')).toBe('no-store');
    expect(await received(forAna)).toEqual(tallyResponse({ up: 1, down: 1, mine: 1 }));
    expect(await received(forBob)).toEqual(tallyResponse({ up: 1, down: 1, mine: -1 }));
  });

  it('refuse 404 les compteurs d’une recette inconnue', async () => {
    const { app } = buildTestApp();

    const res = await app.request(votesPath('recette-inconnue'));

    expect(await receivedProblem(res)).toEqual(problemResponse(404));
  });
});

describe('Votes — voter', () => {
  it('enregistre un pouce levé et rend les compteurs à jour', async () => {
    const { ana } = await buildAppWithTwoUsers();

    const res = await castVote(ana, first, 1);

    expect(await received(res)).toEqual(tallyResponse({ up: 1, down: 0, mine: 1 }));
  });

  it('change le vote quand la personne baisse le pouce après l’avoir levé', async () => {
    const { ana } = await buildAppWithTwoUsers();
    await castVote(ana, first, 1);

    const res = await castVote(ana, first, -1);

    expect(await received(res)).toEqual(tallyResponse({ up: 0, down: 1, mine: -1 }));
  });

  it('garde un seul vote quand le même pouce est envoyé deux fois', async () => {
    const { ana } = await buildAppWithTwoUsers();
    await castVote(ana, first, 1);

    const res = await castVote(ana, first, 1);

    expect(await received(res)).toEqual(tallyResponse({ up: 1, down: 0, mine: 1 }));
  });

  it('retire le vote par DELETE et rend les compteurs à jour', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    await castVote(ana, first, 1);
    await castVote(bob, first, 1);

    const res = await retractVote(ana, first);

    expect(await received(res)).toEqual(tallyResponse({ up: 1, down: 0, mine: null }));
  });

  it('répond 200 au retrait d’un vote absent, compteurs inchangés', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    await castVote(bob, first, 1);

    const res = await retractVote(ana, first);

    expect(await received(res)).toEqual(tallyResponse({ up: 1, down: 0, mine: null }));
  });

  it.each([
    { route: 'PUT', init: jsonRequest('PUT', { value: -1 }) },
    { route: 'DELETE', init: { method: 'DELETE' } },
  ])('refuse 401 un $route sans session, sans rien changer', async ({ init }) => {
    const { app, ana } = await buildAppWithTwoUsers();
    await castVote(ana, first, 1);

    const res = await app.request(votePath(first), browserRequest(init));

    expect(await receivedProblem(res)).toEqual(problemResponse(401));
    expect(await received(await app.request(votesPath(first)))).toEqual(
      tallyResponse({ up: 1, down: 0, mine: null }),
    );
  });

  it.each([
    { route: 'PUT', send: (session: TestSession) => castVote(session, 'recette-inconnue', 1) },
    { route: 'DELETE', send: (session: TestSession) => retractVote(session, 'recette-inconnue') },
  ])('refuse 404 un $route sur une recette inconnue', async ({ send }) => {
    const { ana } = await buildAppWithTwoUsers();

    const res = await send(ana);

    expect(await receivedProblem(res)).toEqual(problemResponse(404));
  });

  it.each([
    { label: 'zéro', body: { value: 0 } },
    { label: 'deux', body: { value: 2 } },
    { label: 'un décimal', body: { value: 0.5 } },
    { label: 'une chaîne', body: { value: '1' } },
    { label: 'null', body: { value: null } },
    { label: 'aucune valeur', body: {} },
  ])('refuse 400 un vote valant $label, sans rien enregistrer', async ({ body }) => {
    const { ana } = await buildAppWithTwoUsers();

    const res = await ana.request(votePath(first), jsonRequest('PUT', body));

    expect(await receivedProblem(res)).toEqual(problemResponse(400));
    expect(await received(await ana.request(votesPath(first)))).toEqual(tallyResponse(noVote));
  });
});

describe('Votes — limitation de débit', () => {
  const fixedClock = { now: () => Date.UTC(2026, 10, 11, 12, 0, 30) };

  it('répond 429 avec Retry-After au-delà de 30 votes par minute et par IP, PUT et DELETE confondus', async () => {
    const { ana } = await buildAppWithTwoUsers({ clock: fixedClock });
    const voteFrom = (ip: string, method: 'PUT' | 'DELETE') =>
      ana.request(votePath(first), {
        method,
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        ...(method === 'PUT' ? { body: JSON.stringify({ value: 1 }) } : {}),
      });

    const statuses = [];
    for (let i = 0; i < 15; i++) {
      statuses.push((await voteFrom('203.0.113.7', 'PUT')).status);
      statuses.push((await voteFrom('203.0.113.7', 'DELETE')).status);
    }
    const blocked = await voteFrom('203.0.113.7', 'PUT');
    const otherIp = await voteFrom('198.51.100.9', 'PUT');

    expect(statuses).toEqual(Array<number>(30).fill(200));
    expect(blocked.headers.get('retry-after')).toBe('30');
    expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
    expect(otherIp.status).toBe(200);
  });

  it('ne limite pas la lecture des compteurs', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const statuses = [];
    for (let i = 0; i < 40; i++) statuses.push((await app.request(votesPath(first))).status);

    expect(new Set(statuses)).toEqual(new Set([200]));
  });
});
