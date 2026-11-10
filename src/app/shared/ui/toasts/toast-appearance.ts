import type { NoticeKind } from '../../../core/notifications/notice';
import type { IconName } from '../icon/icon-sprite.generated';

interface ToastAppearance {
  readonly icon: IconName;
  readonly accent: string;
}

export const TOAST_APPEARANCE = {
  success: { icon: 'check-circle-fill', accent: 'border-emerald-400 text-emerald-400' },
  info: { icon: 'info-fill', accent: 'border-sky-400 text-sky-400' },
  warning: { icon: 'warning-fill', accent: 'border-amber-400 text-amber-400' },
  error: { icon: 'warning-octagon-fill', accent: 'border-red-400 text-red-400' },
} as const satisfies Record<NoticeKind, ToastAppearance>;
