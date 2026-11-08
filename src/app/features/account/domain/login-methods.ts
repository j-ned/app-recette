import type { LinkedAccount } from '../../../core/models/account.model';

export const hasPassword = (accounts: readonly LinkedAccount[]): boolean =>
  accounts.some((account) => account.providerId === 'credential');

export const isLinkedToGoogle = (accounts: readonly LinkedAccount[]): boolean =>
  accounts.some((account) => account.providerId === 'google');
