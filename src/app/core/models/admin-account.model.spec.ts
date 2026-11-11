import {
  aBannedStatus,
  anAccountPage,
  anAdminAccount,
} from '../../features/admin/testing/admin-http';
import { AdminAccountPageSchema } from './admin-account.model';

describe('AdminAccountPageSchema (page de comptes servie à l’administration)', () => {
  it('accepte une page valide', () => {
    const page = anAccountPage(
      [anAdminAccount(), anAdminAccount({ id: 'account-chloe', status: aBannedStatus() })],
      { total: 23, page: 2 },
    );

    expect(AdminAccountPageSchema.parse(page)).toEqual(page);
  });

  it('refuse une page dont un compte a un état inconnu', () => {
    const page = anAccountPage();
    const unknownStatus = {
      ...page,
      items: [{ ...anAdminAccount(), status: { kind: 'suspended' } }],
    };

    expect(AdminAccountPageSchema.safeParse(unknownStatus).success).toBe(false);
  });

  it.each([
    ['une page nulle', { page: 0 }],
    ['un total négatif', { total: -1 }],
  ])('refuse %s', (_case, overrides) => {
    expect(AdminAccountPageSchema.safeParse({ ...anAccountPage(), ...overrides }).success).toBe(
      false,
    );
  });
});
