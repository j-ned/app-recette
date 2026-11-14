import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type CreateGroupInput,
  type GroupRole,
  GroupRoleSchema,
} from '../../src/app/core/models/group.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import {
  decideCreation,
  decideJoin,
  decideLeave,
  decideOwnerAction,
  decideRemoval,
} from './group-rules.js';

export const GroupIdSchema = z.uuid().brand<'GroupId'>();

export type GroupId = z.infer<typeof GroupIdSchema>;

export type GroupMemberIdentity = Readonly<{ id: UserId; name: string }>;

export const StoredGroupSummarySchema = z
  .object({
    id: GroupIdSchema,
    name: z.string(),
    memberCount: z.number().int().min(1),
    role: GroupRoleSchema,
  })
  .readonly();

type StoredGroupSummary = z.infer<typeof StoredGroupSummarySchema>;

export const StoredGroupDetailSchema = z
  .object({
    id: GroupIdSchema,
    name: z.string(),
    description: z.string().nullable(),
    members: z
      .array(
        z
          .object({
            id: UserIdSchema,
            name: z.string(),
            role: GroupRoleSchema,
            joinedAt: z.iso.datetime(),
          })
          .readonly(),
      )
      .readonly(),
    invitation: z.object({ expiresAt: z.iso.datetime() }).readonly().nullable(),
  })
  .readonly();

export type StoredGroupDetail = z.infer<typeof StoredGroupDetailSchema>;

type CreationOutcome =
  | { readonly kind: 'created'; readonly group: StoredGroupDetail }
  | { readonly kind: 'quota-reached' };

type OwnerActionOutcome = Readonly<{ kind: 'done' | 'not-found' | 'not-owner' }>;

type PreviewOutcome =
  | Readonly<{ kind: 'invited'; groupName: string; memberCount: number }>
  | Readonly<{ kind: 'member'; groupId: GroupId; groupName: string }>
  | Readonly<{ kind: 'invalid' }>;

type JoinOutcome =
  | Readonly<{ kind: 'joined' | 'already-member'; groupId: GroupId }>
  | Readonly<{ kind: 'invalid' | 'group-full' | 'quota-reached' }>;

/** Rend l'issue d'une adhésion décidée, écrite au préalable si la décision l'a permise. */
export function joinOutcomeOf(
  decision: ReturnType<typeof decideJoin>['kind'],
  groupId: GroupId,
): JoinOutcome {
  switch (decision) {
    case 'join':
      return { kind: 'joined', groupId };
    case 'already-member':
      return { kind: 'already-member', groupId };
    case 'invalid':
    case 'group-full':
    case 'quota-reached':
      return { kind: decision };
  }
}

type LeaveOutcome =
  | Readonly<{ kind: 'left' | 'group-deleted' | 'not-found' }>
  | Readonly<{ kind: 'transferred'; to: UserId }>;

/** Rend l'issue d'un départ décidé, dont les écritures ont déjà eu lieu. */
export function leaveOutcomeOf(decision: ReturnType<typeof decideLeave>): LeaveOutcome {
  switch (decision.kind) {
    case 'not-member':
      return { kind: 'not-found' };
    case 'delete-group':
      return { kind: 'group-deleted' };
    case 'leave':
      return { kind: 'left' };
    case 'transfer':
      return { kind: 'transferred', to: decision.heir };
  }
}

type RemovalOutcome = Readonly<{ kind: 'removed' | 'not-found' | 'not-owner' | 'owner-target' }>;

/** Rend l'issue d'un retrait décidé, écrit au préalable si la décision l'a permis. */
export function removalOutcomeOf(decision: ReturnType<typeof decideRemoval>): RemovalOutcome {
  const { kind } = decision;
  return kind === 'remove' ? { kind: 'removed' } : { kind };
}

type InvitationIssue = Readonly<{ tokenHash: string; expiresAt: Date; at: Date }>;

export interface GroupStore {
  /** Du plus récemment rejoint au plus ancien. */
  listFor(userId: UserId): Promise<readonly StoredGroupSummary[]>;
  /** Membres par ordre d'arrivée ; `null` pour un groupe inconnu ou dont `userId` n'est pas membre. */
  getForMember(id: GroupId, userId: UserId): Promise<StoredGroupDetail | null>;
  /** Refuse au-delà du quota de groupes de `owner`, décidé sous verrou. */
  create(owner: GroupMemberIdentity, input: CreateGroupInput, at: Date): Promise<CreationOutcome>;
  /** Remplace le lien actif du groupe : un seul lien à la fois. */
  issueInvitation(
    id: GroupId,
    actor: UserId,
    invitation: InvitationIssue,
  ): Promise<OwnerActionOutcome>;
  /** Idempotent : un groupe sans lien répond `done`. */
  revokeInvitation(id: GroupId, actor: UserId): Promise<OwnerActionOutcome>;
  /** Un lien est valide tant que `at` précède strictement son expiration. */
  previewInvitation(tokenHash: string, userId: UserId, at: Date): Promise<PreviewOutcome>;
  /** Plafonds de membres et de groupes décidés sous verrou. */
  join(tokenHash: string, member: GroupMemberIdentity, at: Date): Promise<JoinOutcome>;
  /** Le plus ancien des autres membres hérite de la propriété, sans le lien ; le dernier départ supprime le groupe. */
  leave(id: GroupId, userId: UserId): Promise<LeaveOutcome>;
  /** Réservé au propriétaire, qui ne se retire pas lui-même ; le lien reste actif. */
  removeMember(id: GroupId, actor: UserId, member: UserId): Promise<RemovalOutcome>;
}

type Membership = Readonly<{
  groupId: GroupId;
  member: GroupMemberIdentity;
  role: GroupRole;
  joinedAt: string;
  seq: number;
}>;

type GroupRecord = Readonly<{ id: GroupId; name: string; description: string | null }>;

type InvitationRecord = Readonly<{ groupId: GroupId; tokenHash: string; expiresAt: Date }>;

const lastJoinedFirst = (a: Membership, b: Membership): number =>
  a.joinedAt === b.joinedAt ? b.seq - a.seq : a.joinedAt < b.joinedAt ? 1 : -1;

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryGroupStore(): GroupStore {
  let groups: readonly GroupRecord[] = [];
  let memberships: readonly Membership[] = [];
  let invitations: readonly InvitationRecord[] = [];
  let nextSeq = 1;

  const membershipsOf = (userId: UserId) => memberships.filter((m) => m.member.id === userId);
  const membersOf = (groupId: GroupId) =>
    memberships.filter((m) => m.groupId === groupId).sort((a, b) => a.seq - b.seq);
  const roleOf = (groupId: GroupId, userId: UserId) =>
    membersOf(groupId).find((m) => m.member.id === userId)?.role;
  const activeInvitation = (tokenHash: string, at: Date) =>
    invitations.find((i) => i.tokenHash === tokenHash && i.expiresAt.getTime() > at.getTime());

  const addMembership = (
    groupId: GroupId,
    member: GroupMemberIdentity,
    role: GroupRole,
    at: Date,
  ) => {
    memberships = [
      ...memberships,
      { groupId, member, role, joinedAt: at.toISOString(), seq: nextSeq },
    ];
    nextSeq += 1;
  };

  const rolesByArrival = (groupId: GroupId) =>
    membersOf(groupId).map(({ member, role }) => ({ id: member.id, role }));

  const dropMembership = (groupId: GroupId, userId: UserId) => {
    memberships = memberships.filter((m) => m.groupId !== groupId || m.member.id !== userId);
  };

  const dropInvitationOf = (groupId: GroupId) => {
    invitations = invitations.filter((i) => i.groupId !== groupId);
  };

  const detailOf = (group: GroupRecord): StoredGroupDetail => {
    const invitation = invitations.find((i) => i.groupId === group.id);
    return {
      ...group,
      members: membersOf(group.id).map(({ member, role, joinedAt }) => ({
        id: member.id,
        name: member.name,
        role,
        joinedAt,
      })),
      invitation: invitation ? { expiresAt: invitation.expiresAt.toISOString() } : null,
    };
  };

  // Aucun `await` entre lecture et écriture : chaque opération est atomique dans la boucle d'événements.
  return {
    listFor(userId) {
      return Promise.resolve(
        [...membershipsOf(userId)].sort(lastJoinedFirst).flatMap(({ groupId, role }) => {
          const group = groups.find((candidate) => candidate.id === groupId);
          return group
            ? [{ id: group.id, name: group.name, memberCount: membersOf(groupId).length, role }]
            : [];
        }),
      );
    },

    getForMember(id, userId) {
      const group = groups.find((candidate) => candidate.id === id);
      const isMember = membersOf(id).some((m) => m.member.id === userId);
      return Promise.resolve(group && isMember ? detailOf(group) : null);
    },

    create(owner, { name, description }, at) {
      if (decideCreation(membershipsOf(owner.id).length).kind === 'quota-reached') {
        return Promise.resolve({ kind: 'quota-reached' });
      }
      const group: GroupRecord = { id: GroupIdSchema.parse(randomUUID()), name, description };
      groups = [...groups, group];
      addMembership(group.id, owner, 'owner', at);
      return Promise.resolve({ kind: 'created', group: detailOf(group) });
    },

    issueInvitation(id, actor, { tokenHash, expiresAt }) {
      const decision = decideOwnerAction(roleOf(id, actor));
      if (decision.kind !== 'allowed') return Promise.resolve(decision);
      invitations = [
        ...invitations.filter((i) => i.groupId !== id),
        { groupId: id, tokenHash, expiresAt },
      ];
      return Promise.resolve({ kind: 'done' });
    },

    revokeInvitation(id, actor) {
      const decision = decideOwnerAction(roleOf(id, actor));
      if (decision.kind !== 'allowed') return Promise.resolve(decision);
      dropInvitationOf(id);
      return Promise.resolve({ kind: 'done' });
    },

    previewInvitation(tokenHash, userId, at) {
      const invitation = activeInvitation(tokenHash, at);
      const group = groups.find((candidate) => candidate.id === invitation?.groupId);
      if (!group) return Promise.resolve({ kind: 'invalid' });
      return Promise.resolve(
        roleOf(group.id, userId)
          ? { kind: 'member', groupId: group.id, groupName: group.name }
          : { kind: 'invited', groupName: group.name, memberCount: membersOf(group.id).length },
      );
    },

    join(tokenHash, member, at) {
      const invitation = activeInvitation(tokenHash, at);
      if (!invitation) return Promise.resolve({ kind: 'invalid' });
      const { groupId } = invitation;
      const decision = decideJoin({
        invitationValid: true,
        alreadyMember: roleOf(groupId, member.id) !== undefined,
        memberCount: membersOf(groupId).length,
        groupsOfUser: membershipsOf(member.id).length,
      });
      if (decision.kind === 'join') addMembership(groupId, member, 'member', at);
      return Promise.resolve(joinOutcomeOf(decision.kind, groupId));
    },

    leave(id, userId) {
      const decision = decideLeave(rolesByArrival(id), userId);
      switch (decision.kind) {
        case 'delete-group':
          groups = groups.filter((group) => group.id !== id);
          memberships = memberships.filter((m) => m.groupId !== id);
          dropInvitationOf(id);
          break;
        case 'transfer':
          dropMembership(id, userId);
          memberships = memberships.map((m) =>
            m.groupId === id && m.member.id === decision.heir ? { ...m, role: 'owner' } : m,
          );
          dropInvitationOf(id);
          break;
        case 'leave':
          dropMembership(id, userId);
          break;
        case 'not-member':
          break;
      }
      return Promise.resolve(leaveOutcomeOf(decision));
    },

    removeMember(id, actor, member) {
      const decision = decideRemoval(rolesByArrival(id), actor, member);
      if (decision.kind === 'remove') dropMembership(id, member);
      return Promise.resolve(removalOutcomeOf(decision));
    },
  };
}
