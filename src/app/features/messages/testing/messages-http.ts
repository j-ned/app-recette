import type { HttpRequest } from '@angular/common/http';
import type * as z from 'zod';
import {
  type ConversationListPage,
  ConversationListPageSchema,
  ConversationRefSchema,
  type ConversationSummary,
  ConversationSummarySchema,
  type Message,
  MessageSchema,
  SentMessageSchema,
  type ThreadPage,
  ThreadPageSchema,
} from '../../../core/models/message.model';
import type { Recipe } from '../../../core/models/recipe.model';
import { type UnreadCount, UnreadCountSchema } from '../../../core/models/unread-messages.model';
import type { ExpectedRequest } from '../../account/testing/account-app.harness';
import type { Reply } from '../../auth/testing/auth-page.harness';

const CONVERSATIONS_PATH = '/api/conversations';
const UNREAD_PATH = '/api/messages/unread';

const urlOf = (req: HttpRequest<unknown>): URL => new URL(req.urlWithParams, 'http://localhost');

const conversationPath = (id: string): string => `${CONVERSATIONS_PATH}/${encodeURIComponent(id)}`;

export const isUnreadMessagesRead = (req: HttpRequest<unknown>): boolean =>
  req.method === 'GET' && urlOf(req).pathname === UNREAD_PATH;

export interface ConversationsRead {
  readonly cursor: string | null;
  readonly limit: string | null;
}

/** Lecture d'une page de « mes conversations », paramètres tels qu'ils figurent dans l'adresse. */
export function conversationsReadOf(req: HttpRequest<unknown>): ConversationsRead | null {
  if (req.method !== 'GET') return null;
  const url = urlOf(req);
  if (url.pathname !== CONVERSATIONS_PATH) return null;
  return { cursor: url.searchParams.get('cursor'), limit: url.searchParams.get('limit') };
}

export const isConversationsRead =
  (cursor: string | null = null) =>
  (req: HttpRequest<unknown>): boolean =>
    conversationsReadOf(req)?.cursor === cursor;

export const isAnyConversationsRead = (req: HttpRequest<unknown>): boolean =>
  conversationsReadOf(req) !== null;

type SummaryOverrides = Partial<Omit<ConversationSummary, 'lastMessage'>> &
  Readonly<{ lastMessage?: Partial<ConversationSummary['lastMessage']> }>;

/** Par défaut, conversation dont le dernier message, reçu de Cléo, n'est pas encore lu. */
export const aConversationSummary = ({
  lastMessage = {},
  ...overrides
}: SummaryOverrides = {}): ConversationSummary =>
  ConversationSummarySchema.parse({
    id: '1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
    correspondentName: 'Cléo Durand',
    unread: true,
    ...overrides,
    lastMessage: {
      excerpt: 'À demain pour la tarte !',
      sentAt: '2026-11-17T08:55:30.000Z',
      fromViewer: false,
      ...lastMessage,
    },
  });

export const aConversationListPage = (
  items: readonly ConversationSummary[] = [],
  nextCursor: string | null = null,
): ConversationListPage => ConversationListPageSchema.parse({ items, nextCursor });

export const anUnreadCount = (count = 0, more = false): UnreadCount =>
  UnreadCountSchema.parse({ count, more });

const serve =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

export const conversationsPage = (
  items: readonly ConversationSummary[],
  nextCursor: string | null = null,
): Reply => serve(aConversationListPage(items, nextCursor));

export const unreadCount = (count: number, more = false): Reply =>
  serve(anUnreadCount(count, more));

export const conversationsArrival = (
  items: readonly ConversationSummary[],
  nextCursor: string | null = null,
): ExpectedRequest => ({
  request: isConversationsRead(),
  reply: conversationsPage(items, nextCursor),
});

export const unreadArrival = (count: number, more = false): ExpectedRequest => ({
  request: isUnreadMessagesRead,
  reply: unreadCount(count, more),
});

export const isConversationOpen = (req: HttpRequest<unknown>): boolean =>
  req.method === 'POST' && urlOf(req).pathname === CONVERSATIONS_PATH;

export interface ThreadRead {
  readonly id: string;
  readonly cursor: string | null;
  readonly limit: string | null;
}

const THREAD_PATH = /^\/api\/conversations\/([^/]+)\/messages$/;

/** Lecture d'une page du fil, l'identifiant de la conversation tel qu'il figure dans l'adresse. */
export function threadReadOf(req: HttpRequest<unknown>): ThreadRead | null {
  if (req.method !== 'GET') return null;
  const url = urlOf(req);
  const id = THREAD_PATH.exec(url.pathname)?.[1];
  if (id === undefined) return null;
  return {
    id: decodeURIComponent(id),
    cursor: url.searchParams.get('cursor'),
    limit: url.searchParams.get('limit'),
  };
}

export const isThreadRead =
  (id: string, cursor: string | null = null) =>
  (req: HttpRequest<unknown>): boolean => {
    const read = threadReadOf(req);
    return read?.id === id && read.cursor === cursor;
  };

export const isMessageSend =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'POST' && urlOf(req).pathname === `${conversationPath(id)}/messages`;

export const isMarkRead =
  (id: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'PUT' && urlOf(req).pathname === `${conversationPath(id)}/read`;

export const isMessageRemoval =
  (id: string, messageId: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'DELETE' &&
    urlOf(req).pathname === `${conversationPath(id)}/messages/${encodeURIComponent(messageId)}`;

export const isAnyMessageRemoval = (req: HttpRequest<unknown>): boolean =>
  req.method === 'DELETE' && urlOf(req).pathname.startsWith(`${CONVERSATIONS_PATH}/`);

export const messageRemoved: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};

/** Par défaut, message reçu de Cléo, sans recette citée. */
export const aMessage = (overrides: Partial<Message> = {}): Message =>
  MessageSchema.parse({
    id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    body: 'À demain pour la tarte !',
    sentAt: '2026-11-17T08:55:30.000Z',
    fromViewer: false,
    citation: null,
    ...overrides,
  });

type ThreadOverrides = Partial<Omit<ThreadPage, 'conversation'>> &
  Readonly<{ conversation?: Partial<ThreadPage['conversation']> }>;

/** Messages du plus récent au plus ancien, comme le serveur les sert. */
export const aThreadPage = ({
  conversation = {},
  ...overrides
}: ThreadOverrides = {}): ThreadPage =>
  ThreadPageSchema.parse({
    items: [],
    recipes: [],
    nextCursor: null,
    ...overrides,
    conversation: {
      id: '1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      correspondentName: 'Cléo Durand',
      canWrite: true,
      ...conversation,
    },
  });

export type SentMessage = z.infer<typeof SentMessageSchema>;

export const aSentMessage = (item: Message, recipes: readonly Recipe[] = []): SentMessage =>
  SentMessageSchema.parse({ item, recipes });

export const threadPage = (overrides: ThreadOverrides = {}): Reply => serve(aThreadPage(overrides));

export const conversationOpened = (id: string): Reply => serve(ConversationRefSchema.parse({ id }));

export const messageSent =
  (item: Message, recipes: readonly Recipe[] = []): Reply =>
  (req) => {
    req.flush(aSentMessage(item, recipes), { status: 201, statusText: 'Created' });
  };

export const threadArrival = (id: string, overrides: ThreadOverrides = {}): ExpectedRequest => ({
  request: isThreadRead(id),
  reply: threadPage(overrides),
});

export const markReadArrival = (id: string, count: number, more = false): ExpectedRequest => ({
  request: isMarkRead(id),
  reply: unreadCount(count, more),
});

export const isCatalogueRead = (req: HttpRequest<unknown>): boolean =>
  req.method === 'GET' && urlOf(req).pathname === '/api/recipes';

/** Catalogue du lecteur : les recettes qu'il peut lire, donc celles qu'il peut citer. */
export const catalogueArrival = (recipes: readonly Recipe[]): ExpectedRequest => ({
  request: isCatalogueRead,
  reply: serve(recipes),
});
