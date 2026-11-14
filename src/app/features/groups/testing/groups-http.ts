import type { HttpRequest } from '@angular/common/http';
import type * as z from 'zod';
import {
  type CreateGroupInput,
  CreateGroupSchema,
  type GroupDetail,
  GroupDetailSchema,
  type GroupRole,
  GroupSummarySchema,
} from '../../../core/models/group.model';
import type { ExpectedRequest } from '../../account/testing/account-app.harness';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';

const GROUPS_PATH = '/api/groups';

const urlOf = (req: HttpRequest<unknown>): URL => new URL(req.urlWithParams, 'http://localhost');

export const isGroupsRead = (req: HttpRequest<unknown>): boolean =>
  req.method === 'GET' && urlOf(req).pathname === GROUPS_PATH;

export const isGroupCreation = (req: HttpRequest<unknown>): boolean =>
  req.method === 'POST' && urlOf(req).pathname === GROUPS_PATH;

const groupPath = (id: string): string => `${GROUPS_PATH}/${encodeURIComponent(id)}`;

export const isGroupRead =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'GET' && urlOf(req).pathname === groupPath(id);

export const isGroupLeave =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'DELETE' && urlOf(req).pathname === `${groupPath(id)}/membership`;

export const isMemberRemoval =
  (id: string, memberId: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'DELETE' &&
    urlOf(req).pathname === `${groupPath(id)}/members/${encodeURIComponent(memberId)}`;

export type GroupSummaryBody = z.infer<typeof GroupSummarySchema>;
export type GroupMemberBody = GroupDetail['members'][number];
type GroupFields = Readonly<{
  id: string;
  name: string;
  description: string | null;
  members: readonly GroupMemberBody[];
}>;

export const aGroupSummary = (overrides: Partial<GroupSummaryBody> = {}): GroupSummaryBody =>
  GroupSummarySchema.parse({
    id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
    name: 'Famille Martin',
    memberCount: 3,
    role: 'owner',
    ...overrides,
  });

export const aGroupMember = (overrides: Partial<GroupMemberBody> = {}): GroupMemberBody => ({
  id: 'user-ana',
  name: 'Ana Lefèvre',
  role: 'owner',
  joinedAt: '2026-11-14T09:30:00.000Z',
  isViewer: true,
  ...overrides,
});

type GroupDetailOverrides = Partial<GroupFields> & Readonly<{ viewerRole?: GroupRole }>;

/** Par défaut, détail tel que la propriétaire le reçoit, sans lien d'invitation actif. */
export const aGroupDetail = ({
  viewerRole = 'owner',
  ...overrides
}: GroupDetailOverrides = {}): GroupDetail =>
  GroupDetailSchema.parse({
    id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
    name: 'Famille Martin',
    description: null,
    members: [aGroupMember()],
    ...overrides,
    ...(viewerRole === 'owner' ? { viewerRole, invitation: null } : { viewerRole }),
  });

export const aCreateGroupInput = (overrides: Partial<CreateGroupInput> = {}): CreateGroupInput =>
  CreateGroupSchema.parse({
    name: 'Famille Martin',
    description: 'Les recettes du dimanche',
    ...overrides,
  });

export const serveJson =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

export const groupsList = (groups: readonly GroupSummaryBody[]): ExpectedRequest => ({
  request: isGroupsRead,
  reply: serveJson(groups),
});

export const groupCreated = (detail: GroupDetail): Reply => serveJson(detail);

export const groupLeft = (outcome: 'left' | 'group-deleted'): Reply => serveJson({ outcome });

export const noContent: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};

export const groupProblem = (status: number, code: string, title = 'Refus'): Reply =>
  refuse(status, { type: 'about:blank', title, status, code });
