import type { ConversationSummary } from '../../../core/models/message.model';
import { exactDateTime, relativeTime } from '../../../core/time/relative-time';

export type ConversationRow = Readonly<{
  id: string;
  correspondentName: string;
  excerpt: string;
  sentAt: string;
  sentAgo: string;
  sentAtExact: string;
  unreadLabel: 'Non lu' | null;
}>;

export function toConversationRow(summary: ConversationSummary, nowMs: number): ConversationRow {
  const { excerpt, sentAt, fromViewer } = summary.lastMessage;
  return {
    id: summary.id,
    correspondentName: summary.correspondentName,
    excerpt: fromViewer ? `Vous : ${excerpt}` : excerpt,
    sentAt,
    sentAgo: relativeTime(sentAt, nowMs),
    sentAtExact: exactDateTime(sentAt),
    unreadLabel: summary.unread ? 'Non lu' : null,
  };
}

/** Une conversation remontée en tête pendant la pagination garde la place où elle est affichée. */
export function mergeConversationPages(
  shown: readonly ConversationSummary[],
  page: readonly ConversationSummary[],
): readonly ConversationSummary[] {
  const shownIds = new Set(shown.map(({ id }) => id));
  return [...shown, ...page.filter(({ id }) => !shownIds.has(id))];
}
