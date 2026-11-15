import type { UserId } from '../auth/auth-service.js';
import type { AudienceScope, ListScope, ReadScope } from '../moderation/read-scope.js';

export const publicScope: AudienceScope = { kind: 'public' };

export const unrestrictedScope: ReadScope = { kind: 'unrestricted' };

export const memberScope = (userId: UserId): AudienceScope => ({ kind: 'member', userId });

export const moderatorScope = (userId: UserId): ListScope => ({ kind: 'moderator', userId });
