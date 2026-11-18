import {
  GROUP_MAX_MEMBERS,
  type GroupDetail,
  type GroupRole,
} from '../../../core/models/group.model';
import { formatLongDate } from '../../account/domain/format-date';
import { ROLE_LABELS } from './group-card';

type GroupMember = GroupDetail['members'][number];

export type MemberRow = Readonly<{
  id: string;
  name: string;
  isViewer: boolean;
  roleLabel: string;
  joinedLabel: string;
  removable: boolean;
  canWrite: boolean;
}>;

export type GroupView = Readonly<{
  id: string;
  name: string;
  description: string | null;
  membersHeading: string;
  isOwner: boolean;
  members: readonly MemberRow[];
}>;

export function toMemberRow(member: GroupMember, viewerRole: GroupRole): MemberRow {
  return {
    id: member.id,
    name: member.name,
    isViewer: member.isViewer,
    roleLabel: ROLE_LABELS[member.role],
    joinedLabel: `Membre depuis le ${formatLongDate(member.joinedAt)}`,
    removable: viewerRole === 'owner' && member.role === 'member' && !member.isViewer,
    canWrite: !member.isViewer,
  };
}

export function toGroupView({
  id,
  name,
  description,
  viewerRole,
  members,
}: GroupDetail): GroupView {
  return {
    id,
    name,
    description,
    membersHeading: `Membres (${String(members.length)} sur ${String(GROUP_MAX_MEMBERS)})`,
    isOwner: viewerRole === 'owner',
    members: members.map((member) => toMemberRow(member, viewerRole)),
  };
}

export function successorOf(members: readonly GroupMember[], viewerId: string): GroupMember | null {
  return members.find((member) => member.id !== viewerId) ?? null;
}

export function invitationStatus(
  invitation: Readonly<{ expiresAt: string }> | null,
): string | null {
  return invitation === null
    ? null
    : `Un lien est actif jusqu’au ${formatLongDate(invitation.expiresAt)}.`;
}
