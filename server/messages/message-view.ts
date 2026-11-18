import {
  type Citation,
  type ConversationListPage,
  ConversationListPageSchema,
  type ConversationSummary,
  type Message,
  MessageSchema,
  type ThreadPage,
  ThreadPageSchema,
} from '../../src/app/core/models/message.model.js';
import type { Recipe } from '../../src/app/core/models/recipe.model.js';
import type { UserId } from '../auth/auth-service.js';
import { encodeCursor, type KeysetPage } from '../pagination/keyset-cursor.js';
import type {
  StoredConversationHeader,
  StoredConversationSummary,
  StoredMessage,
} from './message-store.js';

/** Une recette que le lecteur ne peut pas lire ne laisse rien filtrer, pas même son identifiant. */
function toCitation(recipeId: string | null, readable: readonly Recipe[]): Citation {
  if (recipeId === null) return null;
  return readable.some((recipe) => recipe.id === recipeId)
    ? { kind: 'recipe', recipeId }
    : { kind: 'unavailable' };
}

/** Vue du lecteur : ni l'identifiant de l'expéditeur ni celui de la conversation dans la bulle. */
export function toMessageView(
  message: StoredMessage,
  viewer: UserId,
  readable: readonly Recipe[],
): Message {
  return MessageSchema.parse({
    id: message.id,
    body: message.body,
    sentAt: message.createdAt,
    fromViewer: message.senderId === viewer,
    citation: toCitation(message.recipeId, readable),
  });
}

/** `readable` : les recettes citées dans la page que le lecteur peut lire. */
export function toThreadPageView(
  header: StoredConversationHeader,
  page: KeysetPage<StoredMessage>,
  viewer: UserId,
  readable: readonly Recipe[],
): ThreadPage {
  return ThreadPageSchema.parse({
    conversation: {
      id: header.id,
      correspondentName: header.correspondent.name,
      canWrite: header.canWrite,
    },
    items: page.items.map((message) => toMessageView(message, viewer, readable)),
    recipes: readable,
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
