import type { Observable } from 'rxjs';
import type {
  CreateGroupInput,
  GroupDetail,
  GroupSummary,
  InvitationDuration,
  InvitationPreview,
  IssuedInvitation,
  JoinedGroup,
  LeftGroup,
  UpdateGroupInput,
} from '../../../core/models/group.model';
import type { GroupRecipePage } from '../../../core/models/recipe.model';

export abstract class GroupsGateway {
  abstract list(): Observable<readonly GroupSummary[]>;
  abstract create(input: CreateGroupInput): Observable<GroupDetail>;
  abstract get(id: string): Observable<GroupDetail>;
  abstract update(id: string, patch: UpdateGroupInput): Observable<GroupDetail>;
  abstract remove(id: string): Observable<void>;
  abstract leave(id: string): Observable<LeftGroup>;
  abstract removeMember(id: string, memberId: string): Observable<void>;
  abstract issueInvitation(
    id: string,
    durationDays: InvitationDuration,
  ): Observable<IssuedInvitation>;
  abstract revokeInvitation(id: string): Observable<void>;
  abstract preview(token: string): Observable<InvitationPreview>;
  abstract accept(token: string): Observable<JoinedGroup>;
  /** `cursor` : jeton opaque reçu avec la page précédente, `null` pour la première. */
  abstract recipes(id: string, cursor: string | null): Observable<GroupRecipePage>;
}
