import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { type AccountId, AccountIdSchema } from '../admin/account-administration.js';
import {
  ana,
  type AuthApp,
  buildAuthApp,
  type DatabaseHarness,
  harnesses,
  signUp,
} from '../testing/auth-spec-harness.js';

const bob = { name: 'Bob', email: 'bob@famille.example', password: 'correct-horse-battery' };

describe.each(Object.entries(harnesses))('Noms des comptes — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;
  let anaId: AccountId;
  let bobId: AccountId;

  const accountIdOf = async (email: string): Promise<AccountId> => {
    const { items } = await authApp.auth.administration.list({
      search: email,
      offset: 0,
      limit: 1,
    });
    const [account] = items;
    assert(account, `compte ${email} introuvable`);
    return account.id;
  };

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
    for (const member of [ana, bob]) {
      const res = await signUp(authApp.app, { ...member, callbackURL: '/' });
      assert(res.status === 200, `inscription de ${member.email} refusée (${String(res.status)})`);
    }
    anaId = await accountIdOf(ana.email);
    bobId = await accountIdOf(bob.email);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('rend le nom de chaque compte demandé', async () => {
    expect(await authApp.auth.administration.namesOf([anaId, bobId])).toEqual(
      new Map([
        [anaId, 'Ana'],
        [bobId, 'Bob'],
      ]),
    );
  });

  it('ne rend que les comptes demandés et ignore un identifiant inconnu', async () => {
    const unknown = AccountIdSchema.parse('compte-inconnu');

    expect(await authApp.auth.administration.namesOf([anaId, unknown])).toEqual(
      new Map([[anaId, 'Ana']]),
    );
  });

  it('rend une table vide pour une liste vide', async () => {
    expect(await authApp.auth.administration.namesOf([])).toEqual(new Map());
  });
});
