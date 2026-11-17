import type { Message, ThreadPage } from '../../../core/models/message.model';
import { exactDateTime, relativeTime } from '../../../core/time/relative-time';

type ThreadState = Readonly<{
  /** Du plus ancien au plus récent. */
  messages: readonly Message[];
  nextCursor: string | null;
}>;

export type MessageRow = Readonly<{
  id: string;
  author: string;
  body: string;
  fromViewer: boolean;
  sentAt: string;
  sentAgo: string;
  sentAtExact: string;
}>;

// Le serveur sert chaque page du plus récent au plus ancien : son ordre fait foi, sans retri par date.
const oldestFirst = (page: ThreadPage): readonly Message[] => [...page.items].reverse();

export function threadOf(page: ThreadPage): ThreadState {
  return { messages: oldestFirst(page), nextCursor: page.nextCursor };
}

export function withOlderPage(state: ThreadState, page: ThreadPage): ThreadState {
  const shownIds = new Set(state.messages.map(({ id }) => id));
  const older = oldestFirst(page).filter(({ id }) => !shownIds.has(id));
  return { messages: [...older, ...state.messages], nextCursor: page.nextCursor };
}

export function withSent(state: ThreadState, message: Message): ThreadState {
  return { ...state, messages: [...state.messages, message] };
}

export function chronological(state: ThreadState): readonly Message[] {
  return state.messages;
}

export function toMessageRow(
  message: Message,
  correspondentName: string,
  nowMs: number,
): MessageRow {
  const { id, body, fromViewer, sentAt } = message;
  return {
    id,
    author: fromViewer ? 'Vous' : correspondentName,
    body,
    fromViewer,
    sentAt,
    sentAgo: relativeTime(sentAt, nowMs),
    sentAtExact: exactDateTime(sentAt),
  };
}
