import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';
import {
  type ConversationListPage,
  ConversationListPageSchema,
  ConversationRefSchema,
  type SendMessageInput,
  type SentMessage,
  SentMessageSchema,
  type ThreadPage,
  ThreadPageSchema,
} from '../../../core/models/message.model';
import { type UnreadCount, UnreadCountSchema } from '../../../core/models/unread-messages.model';
import { MessagesGateway } from '../domain/messages.gateway';

const CONVERSATIONS_PATH = '/api/conversations';
const CONVERSATIONS_PAGE_SIZE = 20;
const THREAD_PAGE_SIZE = 30;

const conversationPath = (id: string): string => `${CONVERSATIONS_PATH}/${encodeURIComponent(id)}`;

const pageParams = (limit: number, cursor: string | null): HttpParams => {
  const limited = new HttpParams().set('limit', limit);
  return cursor === null ? limited : limited.set('cursor', cursor);
};

@Injectable()
export class HttpMessagesGateway implements MessagesGateway {
  private readonly http = inject(HttpClient);

  list(cursor: string | null): Observable<ConversationListPage> {
    return this.http
      .get<unknown>(CONVERSATIONS_PATH, { params: pageParams(CONVERSATIONS_PAGE_SIZE, cursor) })
      .pipe(map((body) => ConversationListPageSchema.parse(body)));
  }

  open(recipientId: string): Observable<Readonly<{ id: string }>> {
    return this.http
      .post<unknown>(CONVERSATIONS_PATH, { recipientId })
      .pipe(map((body) => ConversationRefSchema.parse(body)));
  }

  thread(id: string, cursor: string | null): Observable<ThreadPage> {
    return this.http
      .get<unknown>(`${conversationPath(id)}/messages`, {
        params: pageParams(THREAD_PAGE_SIZE, cursor),
      })
      .pipe(map((body) => ThreadPageSchema.parse(body)));
  }

  send(id: string, input: SendMessageInput): Observable<SentMessage> {
    return this.http
      .post<unknown>(`${conversationPath(id)}/messages`, input)
      .pipe(map((body) => SentMessageSchema.parse(body)));
  }

  remove(id: string, messageId: string): Observable<void> {
    return this.http
      .delete(`${conversationPath(id)}/messages/${encodeURIComponent(messageId)}`)
      .pipe(map(() => undefined));
  }

  markRead(id: string, through: string): Observable<UnreadCount> {
    return this.http
      .put<unknown>(`${conversationPath(id)}/read`, { through })
      .pipe(map((body) => UnreadCountSchema.parse(body)));
  }
}
