import { and, asc, count, desc, eq, gt, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import {
  decideCreation,
  decideJoin,
  decideLeave,
  decideOwnerAction,
  decideRemoval,
  isClosing,
} from '../groups/group-rules.js';
import {
  type GroupId,
  GroupIdSchema,
  type GroupStore,
  joinOutcomeOf,
  leaveOutcomeOf,
  removalOutcomeOf,
  StoredGroupDetailSchema,
  StoredGroupSummarySchema,
} from '../groups/group-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { accountErasures, groupInvitations, groupMembers, groups, users } from './schema.js';
import type { Transact } from './transactions.js';
import { privatizeGroupRecipes } from './visibility.js';

const everyMember = alias(groupMembers, 'every_member');

/** Sérialise les créations et adhésions d'une même personne : son compte est relu après l'attente. */
async function lockQuotaOf(tx: AppDatabase, userId: UserId): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended('group-quota:' || ${userId}, 0))`,
  );
}

/** À lire après `lockQuotaOf` : une barrière posée pendant l'attente du verrou est alors visible. */
async function accountClosingOf(tx: AppDatabase, userId: UserId, at: Date): Promise<boolean> {
  const [erasure] = await tx
    .select({ startedAt: accountErasures.startedAt })
    .from(accountErasures)
    .where(eq(accountErasures.userId, userId));
  return isClosing(erasure?.startedAt ?? null, at);
}

/** Sous le verrou de quota : toute création ou adhésion qui le tenait est validée avant la barrière. */
async function closeMembershipsOf(tx: AppDatabase, userId: UserId, at: Date): Promise<void> {
  await lockQuotaOf(tx, userId);
  await tx
    .insert(accountErasures)
    .values({ userId, startedAt: at })
    .onConflictDoUpdate({ target: accountErasures.userId, set: { startedAt: at } });
}

const membershipOf = (id: GroupId, userId: UserId) =>
  and(eq(groupMembers.groupId, id), eq(groupMembers.userId, userId));

async function lockGroup(tx: AppDatabase, id: GroupId): Promise<void> {
  await tx.select({ id: groups.id }).from(groups).where(eq(groups.id, id)).for('update');
}

/** Verrouille le groupe puis lit le rôle de `userId` : `undefined` pour un groupe inconnu ou un non-membre. */
async function lockGroupForRoleOf(tx: AppDatabase, id: GroupId, userId: UserId) {
  await lockGroup(tx, id);
  const [membership] = await tx
    .select({ role: groupMembers.role })
    .from(groupMembers)
    .where(membershipOf(id, userId));
  return membership?.role;
}

/** Verrouille le groupe puis lit ses membres par ordre d'arrivée : vide pour un groupe inconnu. */
async function lockGroupForMembersOf(tx: AppDatabase, id: GroupId) {
  await lockGroup(tx, id);
  const rows = await tx
    .select({ id: groupMembers.userId, role: groupMembers.role })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, id))
    .orderBy(asc(groupMembers.seq));
  return rows.map(({ id: userId, role }) => ({ id: UserIdSchema.parse(userId), role }));
}

/** Membres par ordre d'arrivée ; `null` pour un groupe inconnu ou dont `userId` n'est pas membre. */
async function detailFor(executor: AppDatabase, id: GroupId, userId: UserId) {
  const [group] = await executor
    .select({
      id: groups.id,
      name: groups.name,
      description: groups.description,
      invitationExpiresAt: groupInvitations.expiresAt,
    })
    .from(groups)
    .innerJoin(
      groupMembers,
      and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, userId)),
    )
    .leftJoin(groupInvitations, eq(groupInvitations.groupId, groups.id))
    .where(eq(groups.id, id));
  if (!group) return null;
  const members = await executor
    .select({
      id: groupMembers.userId,
      name: users.name,
      role: groupMembers.role,
      joinedAt: groupMembers.joinedAt,
    })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(eq(groupMembers.groupId, id))
    .orderBy(asc(groupMembers.seq));
  const { invitationExpiresAt, ...fields } = group;
  return StoredGroupDetailSchema.parse({
    ...fields,
    members: members.map((member) => ({
      ...member,
      joinedAt: member.joinedAt.toISOString(),
    })),
    invitation: invitationExpiresAt ? { expiresAt: invitationExpiresAt.toISOString() } : null,
  });
}

const isActiveInvitation = (tokenHash: string, at: Date) =>
  and(eq(groupInvitations.tokenHash, tokenHash), gt(groupInvitations.expiresAt, at));

/** Lectures sur `db`, écritures dans `transact` : jamais `db` à l'intérieur d'une transaction. */
export function createDrizzleGroupStore(db: AppDatabase, transact: Transact): GroupStore {
  const leave: GroupStore['leave'] = (id, userId) =>
    transact(async (tx) => {
      const decision = decideLeave(await lockGroupForMembersOf(tx, id), userId);
      switch (decision.kind) {
        case 'delete-group':
          await privatizeGroupRecipes(tx, id, 'every-author');
          await tx.delete(groups).where(eq(groups.id, id));
          break;
        case 'transfer':
          await privatizeGroupRecipes(tx, id, userId);
          // Le partant d'abord : l'index unique partiel n'admet jamais deux propriétaires.
          await tx.delete(groupMembers).where(membershipOf(id, userId));
          await tx
            .update(groupMembers)
            .set({ role: 'owner' })
            .where(membershipOf(id, decision.heir));
          await tx.delete(groupInvitations).where(eq(groupInvitations.groupId, id));
          break;
        case 'leave':
          await privatizeGroupRecipes(tx, id, userId);
          await tx.delete(groupMembers).where(membershipOf(id, userId));
          break;
        case 'not-member':
          break;
      }
      return leaveOutcomeOf(decision);
    });

  return {
    async listFor(userId) {
      const rows = await db
        .select({
          id: groups.id,
          name: groups.name,
          memberCount: count(everyMember.userId),
          role: groupMembers.role,
        })
        .from(groupMembers)
        .innerJoin(groups, eq(groups.id, groupMembers.groupId))
        .innerJoin(everyMember, eq(everyMember.groupId, groupMembers.groupId))
        .where(eq(groupMembers.userId, userId))
        .groupBy(groups.id, groupMembers.groupId, groupMembers.userId)
        .orderBy(desc(groupMembers.joinedAt), desc(groupMembers.seq));
      return rows.map((row) => StoredGroupSummarySchema.parse(row));
    },

    getForMember(id, userId) {
      return detailFor(db, id, userId);
    },

    create(owner, { name, description }, at) {
      return transact(async (tx) => {
        await lockQuotaOf(tx, owner.id);
        const accountClosing = await accountClosingOf(tx, owner.id, at);
        const groupsOfUser = await tx.$count(groupMembers, eq(groupMembers.userId, owner.id));
        const decision = decideCreation({ groupsOfUser, accountClosing });
        if (decision.kind !== 'create') return { kind: decision.kind };
        const id = randomUUID();
        await tx.insert(groups).values({ id, name, description, createdAt: at });
        await tx
          .insert(groupMembers)
          .values({ groupId: id, userId: owner.id, role: 'owner', joinedAt: at });
        return {
          kind: 'created',
          group: StoredGroupDetailSchema.parse({
            id,
            name,
            description,
            members: [
              { id: owner.id, name: owner.name, role: 'owner', joinedAt: at.toISOString() },
            ],
            invitation: null,
          }),
        } as const;
      });
    },

    issueInvitation(id, actor, { tokenHash, expiresAt, at }) {
      return transact(async (tx) => {
        const decision = decideOwnerAction(await lockGroupForRoleOf(tx, id, actor));
        if (decision.kind !== 'allowed') return decision;
        await tx
          .insert(groupInvitations)
          .values({ groupId: id, tokenHash, expiresAt, createdAt: at })
          .onConflictDoUpdate({
            target: groupInvitations.groupId,
            set: { tokenHash, expiresAt, createdAt: at },
          });
        return { kind: 'done' } as const;
      });
    },

    revokeInvitation(id, actor) {
      return transact(async (tx) => {
        const decision = decideOwnerAction(await lockGroupForRoleOf(tx, id, actor));
        if (decision.kind !== 'allowed') return decision;
        await tx.delete(groupInvitations).where(eq(groupInvitations.groupId, id));
        return { kind: 'done' } as const;
      });
    },

    async previewInvitation(tokenHash, userId, at) {
      const [invitation] = await db
        .select({ groupId: groupInvitations.groupId, groupName: groups.name })
        .from(groupInvitations)
        .innerJoin(groups, eq(groups.id, groupInvitations.groupId))
        .where(isActiveInvitation(tokenHash, at));
      if (!invitation) return { kind: 'invalid' };
      const members = await db
        .select({ userId: groupMembers.userId })
        .from(groupMembers)
        .where(eq(groupMembers.groupId, invitation.groupId));
      const { groupName } = invitation;
      return members.some((member) => member.userId === userId)
        ? { kind: 'member', groupId: GroupIdSchema.parse(invitation.groupId), groupName }
        : { kind: 'invited', groupName, memberCount: members.length };
    },

    join(tokenHash, member, at) {
      return transact(async (tx) => {
        const [link] = await tx
          .select({ groupId: groupInvitations.groupId })
          .from(groupInvitations)
          .where(eq(groupInvitations.tokenHash, tokenHash));
        if (!link) return { kind: 'invalid' } as const;
        const groupId = GroupIdSchema.parse(link.groupId);
        await lockQuotaOf(tx, member.id);
        const accountClosing = await accountClosingOf(tx, member.id, at);
        await lockGroup(tx, groupId);
        // Relu sous verrou : un lien révoqué ou remplacé entre-temps ne fait plus adhérer.
        const [stillActive] = await tx
          .select({ groupId: groupInvitations.groupId })
          .from(groupInvitations)
          .where(and(isActiveInvitation(tokenHash, at), eq(groupInvitations.groupId, groupId)));
        const members = await tx
          .select({ userId: groupMembers.userId })
          .from(groupMembers)
          .where(eq(groupMembers.groupId, groupId));
        const decision = decideJoin({
          invitationValid: stillActive !== undefined,
          alreadyMember: members.some(({ userId }) => userId === member.id),
          memberCount: members.length,
          groupsOfUser: await tx.$count(groupMembers, eq(groupMembers.userId, member.id)),
          accountClosing,
        });
        if (decision.kind === 'join') {
          await tx
            .insert(groupMembers)
            .values({ groupId, userId: member.id, role: 'member', joinedAt: at });
        }
        return joinOutcomeOf(decision.kind, groupId);
      });
    },

    update(id, actor, { name, description }) {
      return transact(async (tx) => {
        const decision = decideOwnerAction(await lockGroupForRoleOf(tx, id, actor));
        if (decision.kind !== 'allowed') return decision;
        await tx
          .update(groups)
          .set({
            ...(name === undefined ? {} : { name }),
            ...(description === undefined ? {} : { description }),
          })
          .where(eq(groups.id, id));
        const value = await detailFor(tx, id, actor);
        return value ? ({ kind: 'done', value } as const) : ({ kind: 'not-found' } as const);
      });
    },

    remove(id, actor) {
      return transact(async (tx) => {
        const decision = decideOwnerAction(await lockGroupForRoleOf(tx, id, actor));
        if (decision.kind !== 'allowed') return decision;
        await privatizeGroupRecipes(tx, id, 'every-author');
        // Adhésions et lien partent par cascade.
        await tx.delete(groups).where(eq(groups.id, id));
        return { kind: 'done' } as const;
      });
    },

    leave,

    async leaveAll(userId, at) {
      // Validée avant la lecture : toute adhésion antérieure y figure, toute adhésion ultérieure est refusée.
      await transact((tx) => closeMembershipsOf(tx, userId, at));
      const memberships = await db
        .select({ groupId: groupMembers.groupId })
        .from(groupMembers)
        .where(eq(groupMembers.userId, userId))
        .orderBy(asc(groupMembers.groupId));
      // Une transaction par groupe : un effacement interrompu reprend où il s'est arrêté.
      for (const { groupId } of memberships) {
        await leave(GroupIdSchema.parse(groupId), userId);
      }
    },

    removeMember(id, actor, member) {
      return transact(async (tx) => {
        const decision = decideRemoval(await lockGroupForMembersOf(tx, id), actor, member);
        if (decision.kind === 'remove') {
          await privatizeGroupRecipes(tx, id, member);
          await tx.delete(groupMembers).where(membershipOf(id, member));
        }
        return removalOutcomeOf(decision);
      });
    },
  };
}
