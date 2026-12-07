import { z } from 'zod';
import type { DeviceSession } from '../../src/app/core/models/account.model.js';
import type { UserRole } from '../../src/app/core/models/user-role.model.js';
import type { AccountAdministration } from '../admin/account-administration.js';

/** Seule fabrique d'un `UserId` : un identifiant lu dans une session, jamais dans un corps. */
export const UserIdSchema = z.string().min(1).brand<'UserId'>();

export type UserId = z.infer<typeof UserIdSchema>;

export type Viewer =
  | { readonly kind: 'anonymous' }
  | {
      readonly kind: 'user';
      readonly id: UserId;
      readonly name: string;
      readonly role: UserRole;
      readonly twoFactorEnabled: boolean;
    };

/** Acteur d'une route admin : son rôle et son second facteur ont été relus en base à cette requête. */
export type AdminViewer = Extract<Viewer, { kind: 'user' }> & {
  readonly role: 'admin';
  readonly twoFactorEnabled: true;
};

/** Le rôle admin n'ouvre aucun privilège sans second facteur : un mot de passe volé n'administre pas. */
export const actsAsAdmin = (viewer: Viewer): viewer is AdminViewer =>
  viewer.kind === 'user' && viewer.role === 'admin' && viewer.twoFactorEnabled;

export type SetPasswordOutcome = 'set' | 'already-set' | 'reauth-required';

export type RevokeOutcome = 'revoked' | 'not-found' | 'current';

export interface CredentialGuard {
  readonly twoFactorEnabled: boolean;
  readonly credentialAccountId: string | null;
}

export interface AuthService {
  /** `requester` : adresse du client établie par le serveur, `null` si elle ne l'est pas. */
  readonly handler: (request: Request, requester: string | null) => Promise<Response>;
  readonly getViewer: (headers: Headers) => Promise<Viewer>;
  readonly setPassword: (headers: Headers, newPassword: string) => Promise<SetPasswordOutcome>;
  readonly listSessions: (headers: Headers) => Promise<readonly DeviceSession[]>;
  readonly revokeSession: (headers: Headers, sessionId: string) => Promise<RevokeOutcome>;
  readonly credentialGuard: (headers: Headers) => Promise<CredentialGuard>;
  /** Écrit l'image de profil hors de `update-user`, qui la refuse ; rend celle qu'elle remplace. */
  readonly setImage: (
    headers: Headers,
    image: string | null,
  ) => Promise<{ readonly previous: string | null }>;
  readonly administration: AccountAdministration;
}
