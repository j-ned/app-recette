import type { Observable } from 'rxjs';
import type { ConversationListPage } from '../../../core/models/message.model';

export abstract class MessagesGateway {
  /** `cursor` : jeton opaque reçu avec la page précédente, `null` pour la première. */
  abstract list(cursor: string | null): Observable<ConversationListPage>;
}
