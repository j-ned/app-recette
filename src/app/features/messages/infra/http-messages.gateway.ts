import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';
import {
  type ConversationListPage,
  ConversationListPageSchema,
} from '../../../core/models/message.model';
import { MessagesGateway } from '../domain/messages.gateway';

const CONVERSATIONS_PATH = '/api/conversations';
const CONVERSATIONS_PAGE_SIZE = 20;

@Injectable()
export class HttpMessagesGateway implements MessagesGateway {
  private readonly http = inject(HttpClient);

  list(cursor: string | null): Observable<ConversationListPage> {
    const limited = new HttpParams().set('limit', CONVERSATIONS_PAGE_SIZE);
    return this.http
      .get<unknown>(CONVERSATIONS_PATH, {
        params: cursor === null ? limited : limited.set('cursor', cursor),
      })
      .pipe(map((body) => ConversationListPageSchema.parse(body)));
  }
}
