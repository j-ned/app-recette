import type { UserId } from '../auth/auth-service.js';
import type { ReadScope } from '../moderation/read-scope.js';

export const publicScope: ReadScope = { kind: 'public' };

export const unrestrictedScope: ReadScope = { kind: 'unrestricted' };

export const memberScope = (userId: UserId): ReadScope => ({ kind: 'member', userId });
