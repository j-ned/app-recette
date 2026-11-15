import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import * as z from 'zod';
import {
  type CreateGroupInput,
  type GroupDetail,
  GroupDetailSchema,
  type GroupSummary,
  GroupSummarySchema,
  type InvitationDuration,
  type InvitationPreview,
  InvitationPreviewSchema,
  type IssuedInvitation,
  IssuedInvitationSchema,
  type JoinedGroup,
  JoinedGroupSchema,
  type LeftGroup,
  LeftGroupSchema,
  type UpdateGroupInput,
} from '../../../core/models/group.model';
import { type GroupRecipePage, GroupRecipePageSchema } from '../../../core/models/recipe.model';
import { GroupsGateway } from '../domain/groups.gateway';

const GROUPS_PATH = '/api/groups';
const INVITATIONS_PATH = '/api/invitations';
const RECIPES_PAGE_SIZE = 12;

const GroupSummariesSchema = z.array(GroupSummarySchema).readonly();

const groupPath = (id: string): string => `${GROUPS_PATH}/${encodeURIComponent(id)}`;

const invitationPath = (id: string): string => `${groupPath(id)}/invitation`;

@Injectable()
export class HttpGroupsGateway implements GroupsGateway {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly GroupSummary[]> {
    return this.http
      .get<unknown>(GROUPS_PATH)
      .pipe(map((body) => GroupSummariesSchema.parse(body)));
  }

  create(input: CreateGroupInput): Observable<GroupDetail> {
    return this.http
      .post<unknown>(GROUPS_PATH, input)
      .pipe(map((body) => GroupDetailSchema.parse(body)));
  }

  get(id: string): Observable<GroupDetail> {
    return this.http.get<unknown>(groupPath(id)).pipe(map((body) => GroupDetailSchema.parse(body)));
  }

  update(id: string, patch: UpdateGroupInput): Observable<GroupDetail> {
    return this.http
      .patch<unknown>(groupPath(id), patch)
      .pipe(map((body) => GroupDetailSchema.parse(body)));
  }

  remove(id: string): Observable<void> {
    return this.http.delete(groupPath(id)).pipe(map(() => undefined));
  }

  leave(id: string): Observable<LeftGroup> {
    return this.http
      .delete<unknown>(`${groupPath(id)}/membership`)
      .pipe(map((body) => LeftGroupSchema.parse(body)));
  }

  removeMember(id: string, memberId: string): Observable<void> {
    return this.http
      .delete(`${groupPath(id)}/members/${encodeURIComponent(memberId)}`)
      .pipe(map(() => undefined));
  }

  issueInvitation(id: string, durationDays: InvitationDuration): Observable<IssuedInvitation> {
    return this.http
      .put<unknown>(invitationPath(id), { durationDays })
      .pipe(map((body) => IssuedInvitationSchema.parse(body)));
  }

  revokeInvitation(id: string): Observable<void> {
    return this.http.delete(invitationPath(id)).pipe(map(() => undefined));
  }

  // Le jeton voyage dans le corps seulement : une URL finit dans les journaux du serveur.
  preview(token: string): Observable<InvitationPreview> {
    return this.http
      .post<unknown>(`${INVITATIONS_PATH}/preview`, { token })
      .pipe(map((body) => InvitationPreviewSchema.parse(body)));
  }

  accept(token: string): Observable<JoinedGroup> {
    return this.http
      .post<unknown>(`${INVITATIONS_PATH}/accept`, { token })
      .pipe(map((body) => JoinedGroupSchema.parse(body)));
  }

  recipes(id: string, cursor: string | null): Observable<GroupRecipePage> {
    const limited = new HttpParams().set('limit', RECIPES_PAGE_SIZE);
    return this.http
      .get<unknown>(`${groupPath(id)}/recipes`, {
        params: cursor === null ? limited : limited.set('cursor', cursor),
      })
      .pipe(map((body) => GroupRecipePageSchema.parse(body)));
  }
}
