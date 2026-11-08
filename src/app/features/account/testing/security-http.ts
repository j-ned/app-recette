import type { ExpectedRequest } from './account-app.harness';
import type { LinkedAccountBody } from './linked-account.builder';

export const LIST_ACCOUNTS = { method: 'GET', url: '/api/auth/list-accounts' };
export const CHANGE_PASSWORD = { method: 'POST', url: '/api/auth/change-password' };
export const SET_PASSWORD = { method: 'POST', url: '/api/me/password' };
export const MAGIC_LINK = { method: 'POST', url: '/api/auth/sign-in/magic-link' };
export const SOCIAL_SIGN_IN = { method: 'POST', url: '/api/auth/sign-in/social' };

export const linkedAccounts = (accounts: readonly LinkedAccountBody[]): ExpectedRequest => ({
  request: LIST_ACCOUNTS,
  reply: (req) => {
    req.flush(accounts);
  },
});
