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
  type LeftGroup,
  LeftGroupSchema,
} from '../../../core/models/group.model';
import { GroupsGateway } from '../domain/groups.gateway';

const GROUPS_PATH = '/api/groups';

const GroupSummariesSchema = z.array(GroupSummarySchema).readonly();

const groupPath = (id: string): string => `${GROUPS_PATH}/${encodeURIComponent(id)}`;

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
}
