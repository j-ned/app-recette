import { describe, expect, expectTypeOf, it } from 'vitest';
import { UserIdSchema, type Viewer } from '../auth/auth-service.js';
import type { FavoriteStore } from '../favorites/favorite-store.js';
import type { CommentStore } from '../feedback/comment-store.js';
import type { VoteStore } from '../feedback/vote-store.js';
import type { RecipeStore } from '../store.js';
import { anAdminActor } from '../testing/admin.js';
import { memberScope, publicScope, unrestrictedScope } from '../testing/read-scopes.js';
import {
  isVisibleTo,
  type ListScope,
  listScopeOf,
  readScopeOf,
  type ReadScope,
  UNRESTRICTED_SCOPE,
} from './read-scope.js';

const anaId = UserIdSchema.parse('user-ana');
const bobId = UserIdSchema.parse('user-bob');
const ana = {
  kind: 'user',
  id: anaId,
  name: 'Ana',
  role: 'user',
  twoFactorEnabled: false,
} as const satisfies Viewer;

const HIDDEN_AT = '2026-11-12T09:30:00.000Z';

const READERS: readonly (readonly [string, ReadScope])[] = [
  ['le visiteur', publicScope],
  ['l’autrice', memberScope(anaId)],
  ['un autre membre', memberScope(bobId)],
  ['sans restriction', unrestrictedScope],
];

describe('readScopeOf', () => {
  it('rend la portée publique au visiteur', () => {
    expect(readScopeOf({ kind: 'anonymous' })).toEqual({ kind: 'public' });
  });

  it('rend la portée membre avec son identifiant à un compte user', () => {
    expect(readScopeOf(ana)).toEqual({ kind: 'member', userId: anaId });
  });

  it('rend la portée sans restriction à un admin', () => {
    expect(readScopeOf(anAdminActor())).toEqual({ kind: 'unrestricted' });
  });

  it('rend la portée membre à un admin sans double authentification', () => {
    const admin = { ...anAdminActor(), twoFactorEnabled: false };

    expect(readScopeOf(admin)).toEqual({ kind: 'member', userId: admin.id });
    expect(listScopeOf(admin)).toEqual({ kind: 'member', userId: admin.id });
  });
});

describe('listScopeOf', () => {
  it('rend la portée publique au visiteur', () => {
    expect(listScopeOf({ kind: 'anonymous' })).toEqual({ kind: 'public' });
  });

  it('rend la portée membre avec son identifiant à un compte user', () => {
    expect(listScopeOf(ana)).toEqual({ kind: 'member', userId: anaId });
  });

  it('rend à un admin la portée de modération, à son identifiant, jamais sans restriction', () => {
    const admin = anAdminActor({ id: 'admin-7' });

    expect(listScopeOf(admin)).toEqual({ kind: 'moderator', userId: admin.id });
  });
});

describe('isVisibleTo', () => {
  it.each(READERS)('montre un contenu non masqué à %s', (_reader, scope) => {
    expect(isVisibleTo(scope, { hiddenAt: null, authorId: anaId })).toBe(true);
    expect(isVisibleTo(scope, { hiddenAt: null, authorId: null })).toBe(true);
  });

  it.each([
    ['le visiteur', publicScope],
    ['un autre membre', memberScope(bobId)],
  ] as const)('cache un contenu masqué à %s', (_reader, scope) => {
    expect(isVisibleTo(scope, { hiddenAt: HIDDEN_AT, authorId: anaId })).toBe(false);
  });

  it.each([
    ['son autrice', memberScope(anaId)],
    ['un lecteur sans restriction', unrestrictedScope],
  ] as const)('montre un contenu masqué à %s', (_reader, scope) => {
    expect(isVisibleTo(scope, { hiddenAt: HIDDEN_AT, authorId: anaId })).toBe(true);
  });

  it('cache une démonstration masquée à tout membre, pas sans restriction', () => {
    const demo = { hiddenAt: HIDDEN_AT, authorId: null };

    expect(isVisibleTo(memberScope(anaId), demo)).toBe(false);
    expect(isVisibleTo(memberScope(bobId), demo)).toBe(false);
    expect(isVisibleTo(publicScope, demo)).toBe(false);
    expect(isVisibleTo(unrestrictedScope, demo)).toBe(true);
  });
});

expectTypeOf<RecipeStore['getAll']>().parameter(0).toEqualTypeOf<ListScope>();
expectTypeOf<RecipeStore['pageInGroup']>().parameter(2).toEqualTypeOf<ListScope>();
expectTypeOf<RecipeStore['listVisibleAmong']>().parameter(1).toEqualTypeOf<ListScope>();
expectTypeOf<RecipeStore['getById']>().parameter(1).toEqualTypeOf<ReadScope>();
expectTypeOf<CommentStore['page']>().parameter(2).toEqualTypeOf<ReadScope>();
expectTypeOf<CommentStore['getById']>().parameter(1).toEqualTypeOf<ReadScope>();
expectTypeOf<CommentStore['create']>().parameter(4).toEqualTypeOf<ReadScope>();
expectTypeOf<VoteStore['tally']>().parameter(2).toEqualTypeOf<ReadScope>();
expectTypeOf<VoteStore['cast']>().parameter(3).toEqualTypeOf<ReadScope>();
expectTypeOf<FavoriteStore['list']>().parameter(1).toEqualTypeOf<ListScope>();
expectTypeOf<FavoriteStore['add']>().parameter(2).toEqualTypeOf<ReadScope>();
expectTypeOf<FavoriteStore['merge']>().parameter(2).toEqualTypeOf<ListScope>();
expectTypeOf(readScopeOf).returns.toEqualTypeOf<ReadScope>();
expectTypeOf(listScopeOf).returns.toEqualTypeOf<ListScope>();
expectTypeOf(UNRESTRICTED_SCOPE).not.toExtend<ListScope>();
expectTypeOf<ReadScope>().not.toExtend<ListScope>();
