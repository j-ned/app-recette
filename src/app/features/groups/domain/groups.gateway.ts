import type { Observable } from 'rxjs';
import type {
  CreateGroupInput,
  GroupDetail,
  GroupSummary,
  LeftGroup,
} from '../../../core/models/group.model';

export abstract class GroupsGateway {
  abstract list(): Observable<readonly GroupSummary[]>;
  abstract create(input: CreateGroupInput): Observable<GroupDetail>;
  abstract get(id: string): Observable<GroupDetail>;
  abstract leave(id: string): Observable<LeftGroup>;
  abstract removeMember(id: string, memberId: string): Observable<void>;
}
