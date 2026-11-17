import type { Observable } from 'rxjs';
import type {
  ConversationListPage,
  SendMessageInput,
  SentMessage,
  ThreadPage,
} from '../../../core/models/message.model';
import type { UnreadCount } from '../../../core/models/unread-messages.model';

export abstract class MessagesGateway {
  /** `cursor` : jeton opaque reçu avec la page précédente, `null` pour la première. */
  abstract list(cursor: string | null): Observable<ConversationListPage>;

  abstract open(recipientId: string): Observable<Readonly<{ id: string }>>;

  /** Messages du plus récent au plus ancien ; `cursor` comme pour `list`. */
  abstract thread(id: string, cursor: string | null): Observable<ThreadPage>;

  abstract send(id: string, input: SendMessageInput): Observable<SentMessage>;

  abstract remove(id: string, messageId: string): Observable<void>;

  /** `through` : instant ISO du plus récent message lu ; rend le nouveau compte des non-lus. */
  abstract markRead(id: string, through: string): Observable<UnreadCount>;
}
