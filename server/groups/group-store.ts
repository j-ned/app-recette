import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type CreateGroupInput,
  type GroupRole,
  GroupRoleSchema,
  type UpdateGroupInput,
} from '../../src/app/core/models/group.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
// Import de type seul : `recipe-audience` lit `GroupIdSchema` ici, une valeur importée en retour ferait un cycle.
import type { GroupDirectory, GroupRecipeRelease } from '../recipes/recipe-audience.js';
import type { CoMembership } from '../messages/message-store.js';
import {
  decideCreation,
  decideJoin,
  decideLeave,
  decideOwnerAction,
  decideRemoval,
  isClosing,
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
  | { readonly kind: 'quota-reached' | 'account-closing' };

/** Sans `T`, l'action ne rend rien : `done` n'a pas de `value`. */
type OwnerActionOutcome<T = never> =
  | Readonly<[T] extends [never] ? { kind: 'done' } : { kind: 'done'; value: T }>
  | Readonly<{ kind: 'not-found' | 'not-owner' }>;

type PreviewOutcome =
  | Readonly<{ kind: 'invited'; groupName: string; memberCount: number }>
  | Readonly<{ kind: 'member'; groupId: GroupId; groupName: string }>
  | Readonly<{ kind: 'invalid' }>;

type JoinOutcome =
  | Readonly<{ kind: 'joined' | 'already-member'; groupId: GroupId }>
  | Readonly<{ kind: 'invalid' | 'group-full' | 'quota-reached' | 'account-closing' }>;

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
    case 'account-closing':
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
  /** Refuse au-delà du quota de groupes de `owner`, ou pendant l'effacement de son compte, décidé sous verrou. */
  create(owner: GroupMemberIdentity, input: CreateGroupInput, at: Date): Promise<CreationOutcome>;
  /** Réservé au propriétaire ; ne touche qu'aux champs présents dans `patch`. */
  update(
    id: GroupId,
    actor: UserId,
    patch: UpdateGroupInput,
  ): Promise<OwnerActionOutcome<StoredGroupDetail>>;
  /** Réservé au propriétaire ; emporte adhésions et lien. */
  remove(id: GroupId, actor: UserId): Promise<OwnerActionOutcome>;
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
  /** Plafonds de membres et de groupes, et effacement du compte en cours, décidés sous verrou. */
  join(tokenHash: string, member: GroupMemberIdentity, at: Date): Promise<JoinOutcome>;
  /** Le plus ancien des autres membres hérite de la propriété, sans le lien ; le dernier départ supprime le groupe. */
  leave(id: GroupId, userId: UserId): Promise<LeaveOutcome>;
  /** Réservé au propriétaire, qui ne se retire pas lui-même ; le lien reste actif. */
  removeMember(id: GroupId, actor: UserId, member: UserId): Promise<RemovalOutcome>;
  /**
   * Retient d'abord le compte de toute création ou adhésion à partir de `at`, puis quitte chaque
   * groupe comme `leave` ; idempotent, relançable après une interruption.
   */
  leaveAll(userId: UserId, at: Date): Promise<void>;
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

const NO_GROUP_RECIPES: GroupRecipeRelease = { privatize: () => undefined };

/** Store de développement et de test ; la prod utilise le store Drizzle. Sans `release`, aucune recette à rendre privée. */
export function createInMemoryGroupStore(
  release: GroupRecipeRelease = NO_GROUP_RECIPES,
): GroupStore & GroupDirectory & CoMembership {
  let groups: readonly GroupRecord[] = [];
  // Jamais oubliés : le nom d'un ancien co-membre reste celui de la conversation.
  let knownNames: ReadonlyMap<UserId, string> = new Map();
  let memberships: readonly Membership[] = [];
  let invitations: readonly InvitationRecord[] = [];
  let erasuresStartedAt: ReadonlyMap<UserId, Date> = new Map();
  let nextSeq = 1;

  const accountClosing = (userId: UserId, at: Date) =>
    isClosing(erasuresStartedAt.get(userId) ?? null, at);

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
    knownNames = new Map([...knownNames, [member.id, member.name]]);
  };

  const rolesByArrival = (groupId: GroupId) =>
    membersOf(groupId).map(({ member, role }) => ({ id: member.id, role }));

  const dropMembership = (groupId: GroupId, userId: UserId) => {
    release.privatize(groupId, userId);
    memberships = memberships.filter((m) => m.groupId !== groupId || m.member.id !== userId);
  };

  const dropInvitationOf = (groupId: GroupId) => {
    invitations = invitations.filter((i) => i.groupId !== groupId);
  };

  const dropGroup = (groupId: GroupId) => {
    release.privatize(groupId, 'every-author');
    groups = groups.filter((group) => group.id !== groupId);
    memberships = memberships.filter((m) => m.groupId !== groupId);
    dropInvitationOf(groupId);
  };

  /** Le groupe si `actor` en est le propriétaire, sinon le refus décidé. */
  const ownerActionOn = (groupId: GroupId, actor: UserId) => {
    const group = groups.find((candidate) => candidate.id === groupId);
    if (!group) return { kind: 'not-found' } as const;
    const decision = decideOwnerAction(roleOf(groupId, actor));
    return decision.kind === 'allowed' ? ({ kind: 'allowed', group } as const) : decision;
  };

  const leaveGroup = (groupId: GroupId, userId: UserId) => {
    const decision = decideLeave(rolesByArrival(groupId), userId);
    switch (decision.kind) {
      case 'delete-group':
        dropGroup(groupId);
        break;
      case 'transfer':
        dropMembership(groupId, userId);
        memberships = memberships.map((m) =>
          m.groupId === groupId && m.member.id === decision.heir ? { ...m, role: 'owner' } : m,
        );
        dropInvitationOf(groupId);
        break;
      case 'leave':
        dropMembership(groupId, userId);
        break;
      case 'not-member':
        break;
    }
    return leaveOutcomeOf(decision);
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
    isMember(groupId, userId) {
      return roleOf(groupId, userId) !== undefined;
    },

    shareGroup(a, b) {
      return membershipsOf(a).some(({ groupId }) => roleOf(groupId, b) !== undefined);
    },

    knownName(id) {
      return knownNames.get(id) ?? null;
    },

    nameOf(groupId) {
      return groups.find((group) => group.id === groupId)?.name ?? null;
    },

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
      const decision = decideCreation({
        groupsOfUser: membershipsOf(owner.id).length,
        accountClosing: accountClosing(owner.id, at),
      });
      if (decision.kind !== 'create') return Promise.resolve({ kind: decision.kind });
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
        accountClosing: accountClosing(member.id, at),
      });
      if (decision.kind === 'join') addMembership(groupId, member, 'member', at);
      return Promise.resolve(joinOutcomeOf(decision.kind, groupId));
    },

    update(id, actor, { name, description }) {
      const action = ownerActionOn(id, actor);
      if (action.kind !== 'allowed') return Promise.resolve(action);
      const updated: GroupRecord = {
        ...action.group,
        ...(name === undefined ? {} : { name }),
        ...(description === undefined ? {} : { description }),
      };
      groups = groups.map((group) => (group.id === id ? updated : group));
      return Promise.resolve({ kind: 'done', value: detailOf(updated) });
    },

    remove(id, actor) {
      const action = ownerActionOn(id, actor);
      if (action.kind !== 'allowed') return Promise.resolve(action);
      dropGroup(id);
      return Promise.resolve({ kind: 'done' });
    },

    leave(id, userId) {
      return Promise.resolve(leaveGroup(id, userId));
    },

    leaveAll(userId, at) {
      erasuresStartedAt = new Map([...erasuresStartedAt, [userId, at]]);
      for (const { groupId } of membershipsOf(userId)) leaveGroup(groupId, userId);
      return Promise.resolve();
    },

    removeMember(id, actor, member) {
      const decision = decideRemoval(rolesByArrival(id), actor, member);
      if (decision.kind === 'remove') dropMembership(id, member);
      return Promise.resolve(removalOutcomeOf(decision));
    },
  };
}
