import { type GroupDetail, GroupDetailSchema } from '../../src/app/core/models/group.model.js';
import type { UserId } from '../auth/auth-service.js';
import type { StoredGroupDetail } from './group-store.js';

/** Le lecteur est membre (le store ne rend le détail qu'à un membre) ; seul le propriétaire voit le lien, s'il est actif à `now`. */
export function toGroupDetailView(
  group: StoredGroupDetail,
  viewerId: UserId,
  now: Date,
): GroupDetail {
  const viewer = group.members.find((member) => member.id === viewerId);
  if (!viewer) throw new Error('Détail de groupe demandé pour un non-membre');
  const { invitation, ...fields } = group;
  const common = {
    ...fields,
    members: group.members.map((member) => ({ ...member, isViewer: member.id === viewerId })),
  };
  return GroupDetailSchema.parse(
    viewer.role === 'owner'
      ? {
          viewerRole: 'owner',
          ...common,
          invitation:
            invitation && Date.parse(invitation.expiresAt) > now.getTime() ? invitation : null,
        }
      : { viewerRole: 'member', ...common },
  );
}
