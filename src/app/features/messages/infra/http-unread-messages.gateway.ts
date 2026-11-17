import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';
import { type UnreadCount, UnreadCountSchema } from '../../../core/models/unread-messages.model';
import { UnreadMessagesGateway } from '../domain/unread-messages.gateway';

@Injectable()
export class HttpUnreadMessagesGateway implements UnreadMessagesGateway {
  private readonly http = inject(HttpClient);

  count(): Observable<UnreadCount> {
    return this.http
      .get<unknown>('/api/messages/unread')
      .pipe(map((body) => UnreadCountSchema.parse(body)));
  }
}
