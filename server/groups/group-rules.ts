import {
  GROUP_MAX_MEMBERS,
  type GroupRole,
  MAX_GROUPS_PER_USER,
} from '../../src/app/core/models/group.model.js';
import type { UserId } from '../auth/auth-service.js';

/** Doit dépasser la plus longue requête : une barrière expirée pendant l'effacement ne protégerait plus rien. */
export const ACCOUNT_ERASURE_BARRIER_MS = 10 * 60_000;

export const isClosing = (startedAt: Date | null, at: Date): boolean =>
  startedAt !== null && at.getTime() - startedAt.getTime() < ACCOUNT_ERASURE_BARRIER_MS;

type CreationDecision = Readonly<{ kind: 'create' | 'quota-reached' | 'account-closing' }>;

type CreationSituation = Readonly<{ groupsOfUser: number; accountClosing: boolean }>;

/** `groupsOfUser` compte toutes les adhésions, possédées et rejointes. */
export function decideCreation(situation: CreationSituation): CreationDecision {
  if (situation.accountClosing) return { kind: 'account-closing' };
  return situation.groupsOfUser >= MAX_GROUPS_PER_USER
    ? { kind: 'quota-reached' }
    : { kind: 'create' };
}

type JoinDecision = Readonly<{
  kind: 'join' | 'invalid' | 'already-member' | 'group-full' | 'quota-reached' | 'account-closing';
}>;

type JoinSituation = Readonly<{
  invitationValid: boolean;
  alreadyMember: boolean;
  memberCount: number;
  groupsOfUser: number;
  accountClosing: boolean;
}>;

/** Un membre qui rouvre le lien n'est jamais refusé pour un plafond qu'il occupe déjà. */
export function decideJoin(situation: JoinSituation): JoinDecision {
  if (situation.accountClosing) return { kind: 'account-closing' };
  if (!situation.invitationValid) return { kind: 'invalid' };
  if (situation.alreadyMember) return { kind: 'already-member' };
  if (situation.memberCount >= GROUP_MAX_MEMBERS) return { kind: 'group-full' };
  if (situation.groupsOfUser >= MAX_GROUPS_PER_USER) return { kind: 'quota-reached' };
  return { kind: 'join' };
}

type OwnerActionDecision =
  { readonly kind: 'allowed' } | { readonly kind: 'not-found' } | { readonly kind: 'not-owner' };

/** `actorRole` absent : groupe inconnu ou acteur non membre, indiscernables (404). */
export function decideOwnerAction(actorRole: GroupRole | undefined): OwnerActionDecision {
  if (actorRole === undefined) return { kind: 'not-found' };
  return actorRole === 'owner' ? { kind: 'allowed' } : { kind: 'not-owner' };
}

type MemberRole = Readonly<{ id: UserId; role: GroupRole }>;

type LeaveDecision =
  | Readonly<{ kind: 'not-member' | 'delete-group' | 'leave' }>
  | Readonly<{ kind: 'transfer'; heir: UserId }>;

/** `membersByArrival` est rangé par ordre d'arrivée : l'héritier est le plus ancien des autres. */
export function decideLeave(
  membersByArrival: readonly MemberRole[],
  leaver: UserId,
): LeaveDecision {
  const departing = membersByArrival.find((m) => m.id === leaver);
  if (!departing) return { kind: 'not-member' };
  const heir = membersByArrival.find((m) => m.id !== leaver);
  if (!heir) return { kind: 'delete-group' };
  return departing.role === 'owner' ? { kind: 'transfer', heir: heir.id } : { kind: 'leave' };
}

type RemovalDecision = Readonly<{ kind: 'not-found' | 'not-owner' | 'owner-target' | 'remove' }>;

/** Acteur ou cible hors du groupe : `not-found` avant tout contrôle de rôle, rien ne fuit. */
export function decideRemoval(
  members: readonly MemberRole[],
  actor: UserId,
  target: UserId,
): RemovalDecision {
  const roleOf = (id: UserId) => members.find((m) => m.id === id)?.role;
  const actorRole = roleOf(actor);
  const targetRole = roleOf(target);
  if (actorRole === undefined || targetRole === undefined) return { kind: 'not-found' };
  if (actorRole !== 'owner') return { kind: 'not-owner' };
  return targetRole === 'owner' ? { kind: 'owner-target' } : { kind: 'remove' };
}
