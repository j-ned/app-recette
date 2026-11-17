import type { HttpRequest } from '@angular/common/http';
import {
  type ConversationListPage,
  ConversationListPageSchema,
  type ConversationSummary,
  ConversationSummarySchema,
} from '../../../core/models/message.model';
import { type UnreadCount, UnreadCountSchema } from '../../../core/models/unread-messages.model';
import type { ExpectedRequest } from '../../account/testing/account-app.harness';
import type { Reply } from '../../auth/testing/auth-page.harness';

const CONVERSATIONS_PATH = '/api/conversations';
const UNREAD_PATH = '/api/messages/unread';

const urlOf = (req: HttpRequest<unknown>): URL => new URL(req.urlWithParams, 'http://localhost');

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
