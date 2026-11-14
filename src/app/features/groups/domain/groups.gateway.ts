import type { Observable } from 'rxjs';
import type { CreateGroupInput, GroupDetail, GroupSummary } from '../../../core/models/group.model';

export abstract class GroupsGateway {
  abstract list(): Observable<readonly GroupSummary[]>;
  abstract create(input: CreateGroupInput): Observable<GroupDetail>;
}
