import {
  type ConversationListPage,
  ConversationListPageSchema,
  type ConversationSummary,
  type Message,
  MessageSchema,
  type ThreadPage,
  ThreadPageSchema,
} from '../../src/app/core/models/message.model.js';
import type { UserId } from '../auth/auth-service.js';
import { encodeCursor, type KeysetPage } from '../pagination/keyset-cursor.js';
import type {
  StoredConversationHeader,
  StoredConversationSummary,
  StoredMessage,
} from './message-store.js';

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

/** L'extrait tient sur une ligne : espaces et retours à la ligne repliés. */
function toConversationSummaryView(
  summary: StoredConversationSummary,
  viewer: UserId,
): ConversationSummary {
  return {
    id: summary.id,
    correspondentName: summary.correspondent.name,
    lastMessage: {
      excerpt: summary.lastMessage.excerpt.replace(/\s+/gu, ' '),
      sentAt: summary.lastMessage.sentAt,
      fromViewer: summary.lastMessage.senderId === viewer,
    },
    unread: summary.unread,
  };
}

export function toConversationListPageView(
  page: KeysetPage<StoredConversationSummary>,
  viewer: UserId,
): ConversationListPage {
  return ConversationListPageSchema.parse({
    items: page.items.map((summary) => toConversationSummaryView(summary, viewer)),
    nextCursor: page.next === null ? null : encodeCursor(page.next),
  });
}
