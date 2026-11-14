import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import { decideCreation } from '../groups/group-rules.js';
import {
  type GroupStore,
  StoredGroupDetailSchema,
  StoredGroupSummarySchema,
} from '../groups/group-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { groupInvitations, groupMembers, groups, users } from './schema.js';
import type { Transact } from './transactions.js';

const everyMember = alias(groupMembers, 'every_member');

/** Lectures sur `db`, écritures dans `transact` : jamais `db` à l'intérieur d'une transaction. */
export function createDrizzleGroupStore(db: AppDatabase, transact: Transact): GroupStore {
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

    async getForMember(id, userId) {
      const [group] = await db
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
      const members = await db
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
    },

    create(owner, { name, description }, at) {
      return transact(async (tx) => {
        // Sérialise les créations et adhésions d'une même personne : le compte est relu après l'attente.
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended('group-quota:' || ${owner.id}, 0))`,
        );
        const groupsOfOwner = await tx.$count(groupMembers, eq(groupMembers.userId, owner.id));
        if (decideCreation(groupsOfOwner).kind === 'quota-reached') {
          return { kind: 'quota-reached' } as const;
        }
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
  };
}
