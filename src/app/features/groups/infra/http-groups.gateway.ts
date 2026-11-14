import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import * as z from 'zod';
import {
  type CreateGroupInput,
  type GroupDetail,
  GroupDetailSchema,
  type GroupSummary,
  GroupSummarySchema,
  type InvitationDuration,
  type IssuedInvitation,
  IssuedInvitationSchema,
  type LeftGroup,
  LeftGroupSchema,
  type UpdateGroupInput,
} from '../../../core/models/group.model';
import { GroupsGateway } from '../domain/groups.gateway';

const GROUPS_PATH = '/api/groups';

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
}
