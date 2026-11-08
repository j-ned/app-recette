export interface LinkedAccountBody {
  readonly id: string;
  readonly providerId: string;
  readonly accountId: string;
  readonly userId: string;
  readonly scopes: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function aLinkedAccount(overrides: Partial<LinkedAccountBody> = {}): LinkedAccountBody {
  return {
    id: 'account-credential',
    providerId: 'credential',
    accountId: 'user-ana',
    userId: 'user-ana',
    scopes: [],
    createdAt: '2026-03-11T23:30:00.000Z',
    updatedAt: '2026-03-11T23:30:00.000Z',
    ...overrides,
  };
}

export const aPasswordAccount = (): LinkedAccountBody => aLinkedAccount();

export const aGoogleAccount = (): LinkedAccountBody =>
  aLinkedAccount({ id: 'account-google', providerId: 'google', accountId: '109876543210' });
