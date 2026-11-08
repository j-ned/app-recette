import type { ExpectedRequest } from './account-app.harness';
import type { DeviceSessionBody } from './device-session.builder';
import type { LinkedAccountBody } from './linked-account.builder';

export const LIST_ACCOUNTS = { method: 'GET', url: '/api/auth/list-accounts' };
export const CHANGE_PASSWORD = { method: 'POST', url: '/api/auth/change-password' };
export const SET_PASSWORD = { method: 'POST', url: '/api/me/password' };
export const MAGIC_LINK = { method: 'POST', url: '/api/auth/sign-in/magic-link' };
export const SOCIAL_SIGN_IN = { method: 'POST', url: '/api/auth/sign-in/social' };
export const LINK_SOCIAL = { method: 'POST', url: '/api/auth/link-social' };
export const UNLINK_ACCOUNT = { method: 'POST', url: '/api/auth/unlink-account' };

export const linkedAccounts = (accounts: readonly LinkedAccountBody[]): ExpectedRequest => ({
  request: LIST_ACCOUNTS,
  reply: (req) => {
    req.flush(accounts);
  },
});

export const DEVICE_SESSIONS = { method: 'GET', url: '/api/me/sessions' };
export const REVOKE_OTHER_SESSIONS = { method: 'POST', url: '/api/auth/revoke-other-sessions' };
export const revokeSession = (id: string) => ({ method: 'DELETE', url: `/api/me/sessions/${id}` });

export const deviceSessions = (sessions: readonly DeviceSessionBody[]): ExpectedRequest => ({
  request: DEVICE_SESSIONS,
  reply: (req) => {
    req.flush(sessions);
  },
});

export const TWO_FACTOR_ENABLE = { method: 'POST', url: '/api/auth/two-factor/enable' };
export const TWO_FACTOR_VERIFY = { method: 'POST', url: '/api/auth/two-factor/verify-totp' };
export const TWO_FACTOR_DISABLE = { method: 'POST', url: '/api/auth/two-factor/disable' };
export const TWO_FACTOR_BACKUP_CODES = {
  method: 'POST',
  url: '/api/auth/two-factor/generate-backup-codes',
};

export const MY_RECIPES = { method: 'GET', url: '/api/me/recipes' };
export const DELETE_USER = { method: 'POST', url: '/api/auth/delete-user' };
