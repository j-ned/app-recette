import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  type CreateGroupInput,
  type GroupRole,
  GroupRoleSchema,
} from '../../src/app/core/models/group.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import { decideCreation } from './group-rules.js';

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

export interface GroupStore {
  /** Du plus récemment rejoint au plus ancien. */
  listFor(userId: UserId): Promise<readonly StoredGroupSummary[]>;
  /** Membres par ordre d'arrivée ; `null` pour un groupe inconnu ou dont `userId` n'est pas membre. */
  getForMember(id: GroupId, userId: UserId): Promise<StoredGroupDetail | null>;
  /** Refuse au-delà du quota de groupes de `owner`, décidé sous verrou. */
  create(owner: GroupMemberIdentity, input: CreateGroupInput, at: Date): Promise<CreationOutcome>;
}

type Membership = Readonly<{
  groupId: GroupId;
  member: GroupMemberIdentity;
  role: GroupRole;
  joinedAt: string;
  seq: number;
}>;

type GroupRecord = Readonly<{ id: GroupId; name: string; description: string | null }>;

const lastJoinedFirst = (a: Membership, b: Membership): number =>
  a.joinedAt === b.joinedAt ? b.seq - a.seq : a.joinedAt < b.joinedAt ? 1 : -1;

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryGroupStore(): GroupStore {
  let groups: readonly GroupRecord[] = [];
  let memberships: readonly Membership[] = [];
  let nextSeq = 1;

  const membershipsOf = (userId: UserId) => memberships.filter((m) => m.member.id === userId);
  const membersOf = (groupId: GroupId) => memberships.filter((m) => m.groupId === groupId);

  const detailOf = (group: GroupRecord): StoredGroupDetail => ({
    ...group,
    members: [...membersOf(group.id)]
      .sort((a, b) => a.seq - b.seq)
      .map(({ member, role, joinedAt }) => ({ id: member.id, name: member.name, role, joinedAt })),
    invitation: null,
  });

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
      memberships = [
        ...memberships,
        {
          groupId: group.id,
          member: owner,
          role: 'owner',
          joinedAt: at.toISOString(),
          seq: nextSeq,
        },
      ];
      nextSeq += 1;
      return Promise.resolve({ kind: 'created', group: detailOf(group) });
    },
  };
}
