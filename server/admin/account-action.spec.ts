import { describe, expect, it } from 'vitest';
import { anAdminActor, anAdministeredAccount } from '../testing/admin.js';
import { decideAccountAction } from './account-action.js';

const actor = anAdminActor({ id: 'user-admin', name: 'Admin' });

describe('decideAccountAction', () => {
  it('rend not-found sans compte visé', () => {
    expect(decideAccountAction(actor, null)).toEqual({ kind: 'not-found' });
  });

  it('rend self pour le compte de l’acteur, bien qu’il soit admin', () => {
    const own = anAdministeredAccount({ id: 'user-admin', role: 'admin' });

    expect(decideAccountAction(actor, own)).toEqual({ kind: 'self' });
  });

  it('rend admin-target pour le compte d’un autre admin', () => {
    const eve = anAdministeredAccount({ id: 'user-eve', name: 'Eve', role: 'admin' });

    expect(decideAccountAction(actor, eve)).toEqual({ kind: 'admin-target' });
  });

  it.each([
    ['actif', anAdministeredAccount({ id: 'user-bob', name: 'Bob' })],
    [
      'banni',
      anAdministeredAccount({ id: 'user-bob', name: 'Bob', banned: true, banReason: 'Spam' }),
    ],
  ])('autorise l’action sur un compte user %s et rend la cible', (_label, bob) => {
    expect(decideAccountAction(actor, bob)).toMatchObject({ kind: 'allowed', target: bob });
  });
});
