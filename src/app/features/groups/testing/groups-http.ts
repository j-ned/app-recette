import type { HttpRequest } from '@angular/common/http';
import type * as z from 'zod';
import {
  type CreateGroupInput,
  CreateGroupSchema,
  type GroupDetail,
  GroupDetailSchema,
  type GroupRole,
  GroupSummarySchema,
  InvitationPreviewSchema,
  IssuedInvitationSchema,
  JoinedGroupSchema,
} from '../../../core/models/group.model';
import { GroupRecipePageSchema, type Recipe } from '../../../core/models/recipe.model';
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

export const isGroupUpdate =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'PATCH' && urlOf(req).pathname === groupPath(id);

export const isGroupDeletion =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'DELETE' && urlOf(req).pathname === groupPath(id);

export const isInvitationIssue =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'PUT' && urlOf(req).pathname === `${groupPath(id)}/invitation`;

export const isInvitationRevocation =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'DELETE' && urlOf(req).pathname === `${groupPath(id)}/invitation`;

export interface GroupRecipesRead {
  readonly groupId: string;
  readonly cursor: string | null;
  readonly limit: string | null;
}

const GROUP_RECIPES_PATH = /^\/api\/groups\/([^/]+)\/recipes$/;

/** Lecture d'une page de recettes de groupe, l'identifiant du groupe tel qu'il figure dans l'adresse. */
export function groupRecipesReadOf(req: HttpRequest<unknown>): GroupRecipesRead | null {
  if (req.method !== 'GET') return null;
  const url = urlOf(req);
  const groupId = GROUP_RECIPES_PATH.exec(url.pathname)?.[1];
  if (groupId === undefined) return null;
  return {
    groupId,
    cursor: url.searchParams.get('cursor'),
    limit: url.searchParams.get('limit'),
  };
}

export const isAnyGroupRecipesRead = (req: HttpRequest<unknown>): boolean =>
  groupRecipesReadOf(req) !== null;

export const isGroupRecipesRead =
  (id: string, cursor: string | null = null) =>
  (req: HttpRequest<unknown>): boolean => {
    const read = groupRecipesReadOf(req);
    return read?.groupId === encodeURIComponent(id) && read.cursor === cursor;
  };

const INVITATIONS_PATH = '/api/invitations';

export const isInvitationPreview = (req: HttpRequest<unknown>): boolean =>
  req.method === 'POST' && urlOf(req).pathname === `${INVITATIONS_PATH}/preview`;

export const isInvitationAccept = (req: HttpRequest<unknown>): boolean =>
  req.method === 'POST' && urlOf(req).pathname === `${INVITATIONS_PATH}/accept`;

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

export type ActiveInvitationBody = Readonly<{ expiresAt: string }>;

type GroupDetailOverrides = Partial<GroupFields> &
  Readonly<{ viewerRole?: GroupRole; invitation?: ActiveInvitationBody | null }>;

/** Par défaut, détail tel que la propriétaire le reçoit, sans lien d'invitation actif ; un membre n'en reçoit jamais. */
export const aGroupDetail = ({
  viewerRole = 'owner',
  invitation = null,
  ...overrides
}: GroupDetailOverrides = {}): GroupDetail =>
  GroupDetailSchema.parse({
    id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
    name: 'Famille Martin',
    description: null,
    members: [aGroupMember()],
    ...overrides,
    ...(viewerRole === 'owner' ? { viewerRole, invitation } : { viewerRole }),
  });

export type IssuedInvitationBody = z.infer<typeof IssuedInvitationSchema>;

export const anIssuedInvitation = (
  overrides: Partial<IssuedInvitationBody> = {},
): IssuedInvitationBody =>
  IssuedInvitationSchema.parse({
    token: 'q39HkT2vX8pLm4Rz7Wc1Nb6Ys0Df5Gh3Jk9Qe_A-Ckc',
    expiresAt: '2026-11-21T10:16:22.896Z',
    ...overrides,
  });

const DEFAULT_GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';

export type InvitationPreviewBody = z.infer<typeof InvitationPreviewSchema>;
type InvitedPreview = Extract<InvitationPreviewBody, { status: 'invited' }>;
type MemberPreview = Extract<InvitationPreviewBody, { status: 'member' }>;

export const anInvitationPreview = (
  overrides: Partial<Omit<InvitedPreview, 'status'>> = {},
): InvitationPreviewBody =>
  InvitationPreviewSchema.parse({
    status: 'invited',
    groupName: 'Famille Martin',
    memberCount: 3,
    ...overrides,
  });

export const aMembershipPreview = (
  overrides: Partial<Omit<MemberPreview, 'status'>> = {},
): InvitationPreviewBody =>
  InvitationPreviewSchema.parse({
    status: 'member',
    groupId: DEFAULT_GROUP_ID,
    groupName: 'Famille Martin',
    ...overrides,
  });

export type JoinedGroupBody = z.infer<typeof JoinedGroupSchema>;

export const aJoinedGroup = (groupId: string = DEFAULT_GROUP_ID): JoinedGroupBody =>
  JoinedGroupSchema.parse({ groupId });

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

export type GroupRecipePageBody = z.infer<typeof GroupRecipePageSchema>;

export const aGroupRecipePage = (
  items: readonly Recipe[] = [],
  nextCursor: string | null = null,
): GroupRecipePageBody => GroupRecipePageSchema.parse({ items, nextCursor });
