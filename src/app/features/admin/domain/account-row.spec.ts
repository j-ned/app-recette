import { aBannedStatus, anAdminAccount } from '../testing/admin-http';
import { toAccountRow } from './account-row';

describe('toAccountRow', () => {
  it('présente un membre actif sans 2FA ni session', () => {
    const row = toAccountRow(
      anAdminAccount({
        id: 'account-bob',
        name: 'Bob Martin',
        email: 'bob@example.com',
        createdAt: '2026-03-11T10:00:00.000Z',
      }),
    );

    expect(row).toEqual({
      id: 'account-bob',
      name: 'Bob Martin',
      email: 'bob@example.com',
      joinedOn: '11 mars 2026',
      roleLabel: 'Membre',
      self: false,
      manageable: true,
      banned: false,
      statusLabel: 'Actif',
      banDetail: null,
      twoFactorLabel: 'Désactivée',
      twoFactorEnabled: false,
      sessionsLabel: 'Aucune session',
      activeSessions: 0,
    });
  });

  it('date l’inscription à l’heure de Paris', () => {
    const row = toAccountRow(anAdminAccount({ createdAt: '2026-03-11T23:30:00.000Z' }));

    expect(row.joinedOn).toBe('12 mars 2026');
  });

  it('présente le compte de l’admin lui-même comme administrateur non gérable', () => {
    const row = toAccountRow(anAdminAccount({ role: 'admin', self: true, manageable: false }));

    expect([row.roleLabel, row.self, row.manageable]).toEqual(['Administrateur', true, false]);
  });

  it('présente un compte banni avec son motif et son échéance à l’heure de Paris', () => {
    const row = toAccountRow(
      anAdminAccount({ status: aBannedStatus('Spam répété', '2026-11-18T23:30:00.000Z') }),
    );

    expect([row.banned, row.statusLabel, row.banDetail]).toEqual([
      true,
      'Banni',
      'Motif : Spam répété · jusqu’au 19 novembre 2026',
    ]);
  });

  it('présente un compte banni sans limite', () => {
    const row = toAccountRow(anAdminAccount({ status: aBannedStatus('Insultes', null) }));

    expect([row.banned, row.statusLabel, row.banDetail]).toEqual([
      true,
      'Banni',
      'Motif : Insultes · sans limite',
    ]);
  });

  it('présente une double authentification active', () => {
    const row = toAccountRow(anAdminAccount({ twoFactorEnabled: true }));

    expect([row.twoFactorLabel, row.twoFactorEnabled]).toEqual(['Activée', true]);
  });

  it.each([
    [0, 'Aucune session'],
    [1, '1 session active'],
    [2, '2 sessions actives'],
    [12, '12 sessions actives'],
  ])('compte %i session(s) : « %s »', (activeSessions, label) => {
    const row = toAccountRow(anAdminAccount({ activeSessions }));

    expect([row.sessionsLabel, row.activeSessions]).toEqual([label, activeSessions]);
  });
});
