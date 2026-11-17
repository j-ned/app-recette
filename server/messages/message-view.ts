import {
  type Message,
  MessageSchema,
  type ThreadPage,
  ThreadPageSchema,
} from '../../src/app/core/models/message.model.js';
import type { UserId } from '../auth/auth-service.js';
import { encodeCursor, type KeysetPage } from '../pagination/keyset-cursor.js';
import type { StoredConversationHeader, StoredMessage } from './message-store.js';

/** Vue du lecteur : ni l'identifiant de l'expéditeur ni celui de la conversation dans la bulle. */
export function toMessageView(message: StoredMessage, viewer: UserId): Message {
  return MessageSchema.parse({
    id: message.id,
    body: message.body,
    sentAt: message.createdAt,
    fromViewer: message.senderId === viewer,
  });
}

export function toThreadPageView(
  header: StoredConversationHeader,
  page: KeysetPage<StoredMessage>,
  viewer: UserId,
): ThreadPage {
  return ThreadPageSchema.parse({
    conversation: {
      id: header.id,
      correspondentName: header.correspondent.name,
      canWrite: header.canWrite,
    },
    items: page.items.map((message) => toMessageView(message, viewer)),
    nextCursor: page.next === null ? null : encodeCursor(page.next),
  });
}
