import { NeonDbError } from '@neondatabase/serverless';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { createInMemoryCommentStore } from './feedback/comment-store.js';
import { createInMemoryRecipesAndGroups } from './groups/in-memory-recipes-and-groups.js';
import { createInMemoryMessageStore } from './messages/message-store.js';
import type { Clock } from './rate-limit.js';
import { aCommentInput } from './testing/comment-builder.js';
import { aCreateGroupInput } from './testing/group-builder.js';
import { createGroup, issueLink, joinWith, jsonRequest, received } from './testing/groups.js';
import { conversationMessagesPath, openConversation } from './testing/messages.js';
import { aTestUser, openSession, type TestSession } from './testing/session.js';
import { buildTestApp } from './testing/test-app.js';

const T0 = Date.UTC(2026, 10, 17, 9, 0, 0);
const clock: Clock = { now: () => T0 };
const SENT_AT = new Date(T0).toISOString();
const FAILED_ROW_ID = '0b7c1e52-9a4d-4c3e-8f21-6d5a4b3c2e1f';

const INSERT_MESSAGE_SQL =
  'insert into "messages" ("id", "conversation_id", "sender_id", "body", "recipe_id", "created_at") values ($1, $2, $3, $4, $5, $6)';
const INSERT_COMMENT_SQL =
  'insert into "recipe_comments" ("id", "recipe_id", "author_id", "author_name", "kind", "body", "created_at") values ($1, $2, $3, $4, $5, $6, $7)';

const MESSAGE_SECRET = 'code du portail : 4471';
const COMMENT_SECRET = 'allergie sévère aux arachides';

const internalErrorResponse = {
  status: 500,
  mediaType: 'application/problem+json',
  body: { type: 'about:blank', title: 'Erreur interne', status: 500 },
};

function checkViolation(table: string, row: readonly unknown[]): NeonDbError {
  const constraint = `${table}_body_check`;
  const cause = new NeonDbError(
    `new row for relation "${table}" violates check constraint "${constraint}"`,
  );
  cause.code = '23514';
  cause.constraint = constraint;
  cause.detail = `Failing row contains (${row.map(String).join(', ')}).`;
  return cause;
}

const violatedMessageCheck = (row: readonly unknown[]) => checkViolation('messages', row);

function lostConnection(): NeonDbError {
  const cause = new NeonDbError('Error connecting to database: TypeError: fetch failed');
  cause.sourceError = new TypeError('fetch failed');
  return cause;
}

/** Tout ce qu'un collecteur de journaux pourrait sérialiser : propriétés non énumérables et `cause` comprises. */
function everythingIn(value: unknown, seen = new WeakSet()): string {
  if (typeof value !== 'object' || value === null) return String(value);
  if (seen.has(value)) return '';
  seen.add(value);
  return Object.getOwnPropertyNames(value)
    .map((key) => `${key}=${everythingIn(Reflect.get(value, key), seen)}`)
    .join('\n');
}

describe('Journal des erreurs non gérées', () => {
  let errorLog: MockInstance<typeof console.error>;

  const logged = () => errorLog.mock.calls.map((args) => everythingIn(args)).join('\n');

  afterEach(() => {
    errorLog.mockRestore();
  });

  describe('POST /api/conversations/:id/messages', () => {
    let ana: TestSession;
    let conversation: string;
    let failure: (row: readonly unknown[]) => NeonDbError;
    let thrownFrom: (query: DrizzleQueryError) => Error;

    beforeEach(async () => {
      thrownFrom = (query) => query;
      const memory = createInMemoryRecipesAndGroups();
      const messages = createInMemoryMessageStore(memory.groups);
      const testApp = buildTestApp({
        clock,
        store: memory.store,
        groups: memory.groups,
        messages: {
          ...messages,
          send: (id, sender, input, at) => {
            const params = [
              FAILED_ROW_ID,
              id,
              sender,
              input.body,
              input.recipeId,
              at.toISOString(),
            ];
            return Promise.reject(
              thrownFrom(new DrizzleQueryError(INSERT_MESSAGE_SQL, params, failure(params))),
            );
          },
        },
      });
      ana = await openSession(testApp);
      const cleo = await openSession(
        testApp,
        aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }),
      );
      const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      await joinWith(cleo, await issueLink(ana, martin));
      conversation = await openConversation(ana, cleo.userId);
      errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    const send = () =>
      ana.request(
        conversationMessagesPath(conversation),
        jsonRequest('POST', { body: `Pour entrer, ${MESSAGE_SECRET}.`, recipeId: null }),
      );

    it.each([
      { panne: 'une contrainte violée', cause: violatedMessageCheck },
      { panne: 'une connexion Neon perdue', cause: lostConnection },
    ])(
      'ne journalise pas les paramètres d’une requête SQL en échec sur $panne',
      async ({ cause }) => {
        failure = cause;

        const res = await send();

        expect(await received(res)).toEqual(internalErrorResponse);
        expect(errorLog).toHaveBeenCalledTimes(1);
        const text = logged();
        for (const secret of [MESSAGE_SECRET, FAILED_ROW_ID, ana.userId, SENT_AT]) {
          expect(text).not.toContain(secret);
        }
      },
    );

    it('journalise le nom de l’erreur, la requête sans ses paramètres et la cause du pilote sans son détail', async () => {
      failure = violatedMessageCheck;

      await send();

      expect(errorLog.mock.calls).toEqual([
        [
          'Erreur non gérée',
          {
            method: 'POST',
            path: conversationMessagesPath(conversation),
            error: {
              name: 'DrizzleQueryError',
              query: INSERT_MESSAGE_SQL,
              cause: {
                name: 'NeonDbError',
                code: '23514',
                message:
                  'new row for relation "messages" violates check constraint "messages_body_check"',
              },
            },
          },
        ],
      ]);
    });

    it('journalise une connexion perdue par le message du pilote, sans code', async () => {
      failure = lostConnection;

      await send();

      expect(errorLog.mock.calls).toEqual([
        [
          'Erreur non gérée',
          {
            method: 'POST',
            path: conversationMessagesPath(conversation),
            error: {
              name: 'DrizzleQueryError',
              query: INSERT_MESSAGE_SQL,
              cause: {
                name: 'NeonDbError',
                message: 'Error connecting to database: TypeError: fetch failed',
              },
            },
          },
        ],
      ]);
    });

    describe('requête en échec imbriquée dans une autre erreur', () => {
      const releaseFailure = new Error('Photo non libérée : stockage indisponible');
      const queryLog = {
        name: 'DrizzleQueryError',
        query: INSERT_MESSAGE_SQL,
        cause: {
          name: 'NeonDbError',
          code: '23514',
          message:
            'new row for relation "messages" violates check constraint "messages_body_check"',
        },
      };
      const nestings = [
        {
          enveloppe: 'un AggregateError',
          wrap: (query: DrizzleQueryError) =>
            new AggregateError([query, releaseFailure], 'Usage non enregistré, photo non libérée', {
              cause: releaseFailure,
            }),
          expected: {
            name: 'AggregateError',
            message: 'Usage non enregistré, photo non libérée',
            errors: [queryLog, releaseFailure],
            cause: releaseFailure,
          },
        },
        {
          enveloppe: 'la cause d’une autre erreur',
          wrap: (query: DrizzleQueryError) =>
            new Error('Enregistrement impossible', { cause: query }),
          expected: { name: 'Error', message: 'Enregistrement impossible', cause: queryLog },
        },
      ];

      it.each(nestings)(
        'ne journalise ni paramètres, ni détail du pilote, ni stack porteuse depuis $enveloppe',
        async ({ wrap }) => {
          failure = violatedMessageCheck;
          thrownFrom = wrap;

          const res = await send();

          expect(await received(res)).toEqual(internalErrorResponse);
          expect(errorLog).toHaveBeenCalledTimes(1);
          const text = logged();
          for (const secret of [
            MESSAGE_SECRET,
            FAILED_ROW_ID,
            ana.userId,
            SENT_AT,
            'Failed query',
            'Failing row contains',
          ]) {
            expect(text).not.toContain(secret);
          }
        },
      );

      it.each(nestings)(
        'journalise la requête par ses seuls champs choisis depuis $enveloppe',
        async ({ wrap, expected }) => {
          failure = violatedMessageCheck;
          thrownFrom = wrap;

          await send();

          expect(errorLog.mock.calls).toEqual([
            [
              'Erreur non gérée',
              {
                method: 'POST',
                path: conversationMessagesPath(conversation),
                error: expected,
              },
            ],
          ]);
        },
      );
    });
  });

  describe('POST /api/recipes/:id/comments', () => {
    const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
    assert(demo, 'au moins une recette de démonstration');
    const AUTHOR_NAME = 'Philomène Arbogast';
    let author: TestSession;

    beforeEach(async () => {
      const memory = createInMemoryRecipesAndGroups();
      const comments = createInMemoryCommentStore(memory.store);
      const testApp = buildTestApp({
        clock,
        store: memory.store,
        groups: memory.groups,
        comments: {
          ...comments,
          create: (recipeId, viewer, input, at) => {
            const row = [
              FAILED_ROW_ID,
              recipeId,
              viewer.id,
              viewer.name,
              input.kind,
              input.body,
              at.toISOString(),
            ];
            return Promise.reject(
              new DrizzleQueryError(
                INSERT_COMMENT_SQL,
                row,
                checkViolation('recipe_comments', row),
              ),
            );
          },
        },
      });
      author = await openSession(
        testApp,
        aTestUser({ name: AUTHOR_NAME, email: 'philomene@famille.example' }),
      );
      errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    it('ne journalise ni le texte ni l’auteur d’un commentaire dont l’enregistrement échoue', async () => {
      const res = await author.request(
        `/api/recipes/${demo}/comments`,
        jsonRequest('POST', aCommentInput({ body: `Attention : ${COMMENT_SECRET}.` })),
      );

      expect(await received(res)).toEqual(internalErrorResponse);
      expect(errorLog).toHaveBeenCalledTimes(1);
      const text = logged();
      for (const secret of [COMMENT_SECRET, AUTHOR_NAME, author.userId, FAILED_ROW_ID, SENT_AT]) {
        expect(text).not.toContain(secret);
      }
    });
  });
});
