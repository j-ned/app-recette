import { UNREAD_CAP, type UnreadCount } from '../../../core/models/unread-messages.model';

export type UnreadBadge = Readonly<{ text: string; label: string }>;

export function unreadBadge(unread: UnreadCount | null): UnreadBadge | null {
  if (unread === null) return null;
  if (unread.more) {
    return { text: `${UNREAD_CAP}+`, label: `, plus de ${UNREAD_CAP} messages non lus` };
  }
  if (unread.count === 0) return null;
  return {
    text: String(unread.count),
    label: unread.count === 1 ? ', 1 message non lu' : `, ${unread.count} messages non lus`,
  };
}
