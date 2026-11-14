import type { GroupRole, GroupSummary } from '../../../core/models/group.model';

export type GroupCard = Readonly<{
  id: string;
  name: string;
  membersLabel: string;
  roleLabel: string;
  link: string;
}>;

export const ROLE_LABELS = {
  owner: 'Propriétaire',
  member: 'Membre',
} as const satisfies Record<GroupRole, string>;

export function toGroupCard({ id, name, memberCount, role }: GroupSummary): GroupCard {
  return {
    id,
    name,
    membersLabel: memberCount > 1 ? `${String(memberCount)} membres` : '1 membre',
    roleLabel: ROLE_LABELS[role],
    link: `/groupes/${id}`,
  };
}
