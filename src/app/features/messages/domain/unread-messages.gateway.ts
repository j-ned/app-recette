import type { Observable } from 'rxjs';
import type { UnreadCount } from '../../../core/models/unread-messages.model';

export abstract class UnreadMessagesGateway {
  abstract count(): Observable<UnreadCount>;
}
