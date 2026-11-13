import * as z from 'zod';
import { GetSessionResponseSchema } from '../../../core/models/session.model';
import type { UserRole } from '../../../core/models/user-role.model';

type SessionBody = NonNullable<z.infer<typeof GetSessionResponseSchema>>;
type SessionBodyUser = SessionBody['user'] & {
  readonly twoFactorEnabled: boolean;
  readonly role: UserRole;
};

export function aSessionUser(overrides: Partial<SessionBodyUser> = {}): SessionBodyUser {
  return {
    id: 'user-ana',
    name: 'Ana Lefèvre',
    email: 'ana@example.com',
    emailVerified: true,
    image: null,
    createdAt: '2026-03-11T23:30:00.000Z',
    twoFactorEnabled: false,
    role: 'user',
    ...overrides,
  };
}

export function aSignInResponse(user: Partial<SessionBodyUser> = {}) {
  return { redirect: false, token: null, user: aSessionUser(user) };
}

export function aSessionBody(user: Partial<SessionBodyUser> = {}): SessionBody {
  return {
    user: aSessionUser(user),
    session: { expiresAt: '2026-12-01T10:00:00.000Z' },
  };
}

export function aSignUpResponse(user: Partial<SessionBodyUser> = {}) {
  return { token: null, user: aSessionUser({ emailVerified: false, ...user }) };
}

export function aTwoFactorChallenge() {
  return { twoFactorRedirect: true, twoFactorMethods: ['totp'] };
}

export function aSecondFactorResponse(user: Partial<SessionBodyUser> = {}) {
  return { user: aSessionUser({ twoFactorEnabled: true, ...user }) };
}
