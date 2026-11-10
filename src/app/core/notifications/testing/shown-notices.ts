import type { NoticeMessage } from '../notice';
import type { NotificationStore } from '../notification-store';

export const shownNotices = (store: NotificationStore): readonly NoticeMessage[] =>
  store.notices().map(({ kind, text }) => ({ kind, text }));
