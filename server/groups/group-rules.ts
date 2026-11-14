import {
  GROUP_MAX_MEMBERS,
  type GroupRole,
  MAX_GROUPS_PER_USER,
} from '../../src/app/core/models/group.model.js';

type CreationDecision = { readonly kind: 'create' } | { readonly kind: 'quota-reached' };

/** `groupsOfUser` compte toutes les adhésions, possédées et rejointes. */
export const decideCreation = (groupsOfUser: number): CreationDecision =>
  groupsOfUser >= MAX_GROUPS_PER_USER ? { kind: 'quota-reached' } : { kind: 'create' };

type JoinDecision = Readonly<{
  kind: 'join' | 'invalid' | 'already-member' | 'group-full' | 'quota-reached';
}>;

type JoinSituation = Readonly<{
  invitationValid: boolean;
  alreadyMember: boolean;
  memberCount: number;
  groupsOfUser: number;
}>;

/** Un membre qui rouvre le lien n'est jamais refusé pour un plafond qu'il occupe déjà. */
export function decideJoin(situation: JoinSituation): JoinDecision {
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
