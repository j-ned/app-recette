import { describe, expect, it } from 'vitest';
import { UserIdSchema, type Viewer } from '../auth/auth-service.js';
import { anAdminActor } from '../testing/admin.js';
import { memberScope, publicScope, unrestrictedScope } from '../testing/read-scopes.js';
import { isVisibleTo, readScopeOf, type ReadScope } from './read-scope.js';

const anaId = UserIdSchema.parse('user-ana');
const bobId = UserIdSchema.parse('user-bob');
const ana = { kind: 'user', id: anaId, name: 'Ana', role: 'user' } as const satisfies Viewer;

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
