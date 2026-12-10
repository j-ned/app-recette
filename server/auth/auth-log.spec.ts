import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { eraseAccountData } from '../account/account-erasure.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import * as schema from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import { systemClock } from '../rate-limit.js';
import { jsonRequest } from '../testing/groups.js';
import { everythingIn } from '../testing/log-text.js';
import { migratedPglite } from '../testing/pglite.js';
import { aTestUser, openSession, type TestSession, type TestUser } from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';

const SENTINEL_NAME = 'Zéphyrine Lebrun';
const NAME_CHECK = 'users_name_sentinel_check';
const NAME_CHECK_VIOLATION = `new row for relation "users" violates check constraint "${NAME_CHECK}"`;
const FAVORITE_HOLD = 'favorite_holds_favorite_fkey';

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const internalErrorResponse = {
  status: 500,
  mediaType: 'application/problem+json',
  body: { type: 'about:blank', title: 'Erreur interne', status: 500 },
};

const sessionListFailure = { status: 500, mediaType: 'application/json', body: null };

const RAW_LIBRARY_OUTPUT = [
  'params:',
  'Failed query',
  'Failing row contains',
  'is still referenced',
  '# SERVER_ERROR',
  '[Better Auth]',
];

interface PgliteAuth extends TestApp {
  readonly client: PGlite;
}

async function authOnPglite(): Promise<PgliteAuth> {
  const client = await migratedPglite();
  const db: AppDatabase = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  const transact: Parameters<typeof createDrizzleStore>[1] = (work) => db.transaction(work);
  const testApp = buildTestApp(
    {},
    {
      database: { kind: 'drizzle', db },
      eraseAccountData: eraseAccountData({
        recipes: createDrizzleStore(db, transact),
        favorites: createDrizzleFavoriteStore(db),
        comments: createDrizzleCommentStore(db),
        votes: createDrizzleVoteStore(db),
        groups: createDrizzleGroupStore(db, transact),
        messages: createDrizzleMessageStore(db),
        clock: systemClock,
      }),
    },
  );
  return { ...testApp, client };
}

const refuseSentinelName = (client: PGlite) =>
  client.exec(`ALTER TABLE users ADD CONSTRAINT ${NAME_CHECK} CHECK (name <> '${SENTINEL_NAME}')`);

/** Un favori retenu par une clé étrangère : son effacement échoue avec la clé dans `detail`. */
async function holdFavoriteOf(client: PGlite, userId: string, recipeId: string): Promise<void> {
  await client.query('INSERT INTO favorites (user_id, recipe_id) VALUES ($1, $2)', [
    userId,
    recipeId,
  ]);
  await client.exec(
    `CREATE TABLE favorite_holds (user_id text NOT NULL, recipe_id text NOT NULL,
       CONSTRAINT ${FAVORITE_HOLD} FOREIGN KEY (user_id, recipe_id) REFERENCES favorites (user_id, recipe_id))`,
  );
  await client.query('INSERT INTO favorite_holds (user_id, recipe_id) VALUES ($1, $2)', [
    userId,
    recipeId,
  ]);
}

/**
 * `sessions` devient une vue dont la date d'expiration est incalculable pour toute autre session
 * que `readable` : la session courante s'ouvre, la liste des sessions de son compte échoue.
 */
async function failReadingSessionsOtherThan(client: PGlite, readable: string): Promise<void> {
  const { rows } = await client.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sessions' ORDER BY ordinal_position`,
  );
  const columns = rows.map(({ column_name: name }) =>
    name === 'expires_at'
      ? `CASE WHEN token = '${readable}' THEN expires_at
           ELSE expires_at + interval '1 day' * (1 / (length(token) - length(token))) END AS expires_at`
      : `"${name}"`,
  );
  await client.exec(
    `ALTER TABLE sessions RENAME TO session_rows;
     CREATE VIEW sessions AS SELECT ${columns.join(', ')} FROM session_rows;`,
  );
}

async function signInOnOtherDevice({ app }: TestApp, user: TestUser): Promise<void> {
  const res = await app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: user.email, password: user.password }),
  });
  assert(res.status === 200, `connexion refusée (${String(res.status)})`);
}

function sessionTokenOf(session: TestSession): string {
  const match = /rf\.session_token=([^;]+)/.exec(session.cookie);
  assert(match?.[1], 'aucun cookie de session');
  const [token = ''] = decodeURIComponent(match[1]).split('.');
  assert(token !== '', 'jeton de session vide');
  return token;
}

/** Le corps vide d'un 500 brut reste comparable, au lieu de faire échouer la lecture JSON. */
async function responseOf(res: Response) {
  const text = await res.text();
  return {
    status: res.status,
    mediaType: res.headers.get('content-type')?.split(';')[0]?.trim() ?? null,
    body: text === '' ? null : (JSON.parse(text) as unknown),
  };
}

const signUp = ({ app }: TestApp, user: TestUser) =>
  app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...user, callbackURL: '/' }),
  });

describe('Journaux d’authentification — Postgres (Better Auth réel)', () => {
  let auth: PgliteAuth;
  let errorLog: MockInstance<typeof console.error>;
  let otherOutputs: readonly MockInstance[];

  const watchConsole = () => {
    errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    otherOutputs = (['debug', 'info', 'log', 'trace', 'warn'] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    );
  };

  const consoleText = () =>
    [errorLog, ...otherOutputs]
      .flatMap((spy) => spy.mock.calls)
      .map((args) => everythingIn(args))
      .join('\n');

  const leakedAmong = (secrets: readonly string[]) => {
    const text = consoleText();
    return secrets.filter((secret) => text.includes(secret));
  };

  beforeEach(async () => {
    auth = await authOnPglite();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await auth.client.close();
  });

  describe('inscription dont l’écriture du compte échoue en base', () => {
    const zephyrine = aTestUser({
      name: SENTINEL_NAME,
      email: 'zephyrine@famille.example',
      password: 'tournesol-violon-ardoise',
    });

    beforeEach(async () => {
      await refuseSentinelName(auth.client);
      watchConsole();
    });

    it('répond toujours 422 FAILED_TO_CREATE_USER', async () => {
      const res = await signUp(auth, zephyrine);

      expect(await responseOf(res)).toEqual({
        status: 422,
        mediaType: 'application/json',
        body: { message: 'Failed to create user', code: 'FAILED_TO_CREATE_USER' },
      });
    });

    it('ne journalise ni l’email, ni le nom, ni le mot de passe, ni les paramètres SQL', async () => {
      await signUp(auth, zephyrine);

      expect(
        leakedAmong([zephyrine.email, zephyrine.name, zephyrine.password, ...RAW_LIBRARY_OUTPUT]),
      ).toEqual([]);
    });

    it('journalise l’échec de Better Auth par la requête et la cause du pilote, sans paramètres', async () => {
      await signUp(auth, zephyrine);

      expect(errorLog.mock.calls).toEqual([
        [
          {
            source: 'better-auth',
            level: 'error',
            message: 'Failed to create user',
            details: [
              {
                name: 'DrizzleQueryError',
                query: expect.stringMatching(
                  /^insert into "users" \("id", "name", "email"/,
                ) as unknown,
                cause: { name: 'error', code: '23514', message: NAME_CHECK_VIOLATION },
              },
            ],
          },
        ],
      ]);
    });
  });

  describe('POST /api/auth/update-user dont l’écriture échoue en base', () => {
    let ana: TestSession;

    beforeEach(async () => {
      ana = await openSession(auth);
      await refuseSentinelName(auth.client);
      watchConsole();
    });

    const rename = () =>
      ana.request('/api/auth/update-user', jsonRequest('POST', { name: SENTINEL_NAME }));

    it('répond 500 problem « Erreur interne » au lieu d’un 500 au corps vide', async () => {
      const res = await rename();

      expect(await responseOf(res)).toEqual(internalErrorResponse);
    });

    it('ne journalise ni l’email, ni le nom, ni le jeton de session, ni les paramètres SQL', async () => {
      await rename();

      expect(
        leakedAmong([
          ana.email,
          SENTINEL_NAME,
          ana.userId,
          sessionTokenOf(ana),
          ...RAW_LIBRARY_OUTPUT,
        ]),
      ).toEqual([]);
    });

    it('journalise l’échec comme toute erreur non gérée de l’API : méthode, route, requête et cause', async () => {
      await rename();

      expect(errorLog.mock.calls).toEqual([
        [
          'Erreur non gérée',
          {
            method: 'POST',
            path: '/api/auth/update-user',
            requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
            error: {
              name: 'DrizzleQueryError',
              query: expect.stringMatching(
                /^update "users" set "name" = \$1, "updated_at" = \$2/,
              ) as unknown,
              cause: { name: 'error', code: '23514', message: NAME_CHECK_VIOLATION },
            },
          },
        ],
      ]);
    });
  });

  describe('POST /api/auth/delete-user dont l’effacement des données échoue en base', () => {
    const philomene = aTestUser({
      name: 'Philomène Arbogast',
      email: 'philomene@famille.example',
      password: 'girafe-piano-orage',
    });
    let session: TestSession;

    beforeEach(async () => {
      session = await openSession(auth, philomene);
      await holdFavoriteOf(auth.client, session.userId, demo);
      watchConsole();
    });

    const deleteAccount = () =>
      session.request(
        '/api/auth/delete-user',
        jsonRequest('POST', { password: philomene.password }),
      );

    it('répond 500 problem « Erreur interne » au lieu d’un 500 au corps vide', async () => {
      const res = await deleteAccount();

      expect(await responseOf(res)).toEqual(internalErrorResponse);
    });

    it('ne journalise ni l’email, ni le nom, ni le mot de passe, ni le jeton, ni les paramètres SQL', async () => {
      await deleteAccount();

      expect(
        leakedAmong([
          philomene.email,
          philomene.name,
          philomene.password,
          session.userId,
          sessionTokenOf(session),
          demo,
          ...RAW_LIBRARY_OUTPUT,
        ]),
      ).toEqual([]);
    });

    it('journalise l’échec comme toute erreur non gérée de l’API : méthode, route, requête et cause', async () => {
      await deleteAccount();

      expect(errorLog.mock.calls).toEqual([
        [
          'Erreur non gérée',
          {
            method: 'POST',
            path: '/api/auth/delete-user',
            requestId: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
            error: {
              name: 'DrizzleQueryError',
              query: 'delete from "favorites" where "favorites"."user_id" = $1',
              cause: {
                name: 'error',
                code: '23503',
                message: `update or delete on table "favorites" violates foreign key constraint "${FAVORITE_HOLD}" on table "favorite_holds"`,
              },
            },
          },
        ],
      ]);
    });
  });

  describe('GET /api/auth/list-sessions dont la lecture des sessions échoue en base', () => {
    let ana: TestSession;

    beforeEach(async () => {
      ana = await openSession(auth);
      await signInOnOtherDevice(auth, aTestUser());
      await failReadingSessionsOtherThan(auth.client, sessionTokenOf(ana));
      watchConsole();
    });

    const listSessions = () => ana.request('/api/auth/list-sessions');

    it('répond toujours le 500 de Better Auth, sans corps', async () => {
      const res = await listSessions();

      expect(await responseOf(res)).toEqual(sessionListFailure);
    });

    it('ne journalise ni identifiant, ni jeton, ni paramètres SQL quand la lecture des sessions échoue', async () => {
      await listSessions();

      expect(
        leakedAmong([ana.email, ana.userId, sessionTokenOf(ana), ...RAW_LIBRARY_OUTPUT]),
      ).toEqual([]);
    });

    it('journalise une erreur passée en message par son seul sérialiseur, le message restant textuel', async () => {
      await listSessions();

      expect(errorLog.mock.calls).toEqual([
        [
          {
            source: 'better-auth',
            level: 'error',
            message: '',
            details: [
              {
                name: 'DrizzleQueryError',
                query: expect.stringMatching(/^select .* from "sessions" where /) as unknown,
                cause: { name: 'error', code: '22012', message: 'division by zero' },
              },
            ],
          },
        ],
      ]);
    });
  });

  describe('inscription sur une adresse déjà inscrite', () => {
    it('ne journalise pas l’adresse déjà inscrite', async () => {
      const ana = aTestUser();
      await openSession(auth, ana);
      watchConsole();

      await signUp(auth, ana);

      expect(leakedAmong([ana.email])).toEqual([]);
    });
  });
});
