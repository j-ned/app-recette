export type NoticeKind = 'success' | 'info' | 'warning' | 'error';
type TimedKind = Exclude<NoticeKind, 'error'>;
export interface NoticeMessage {
  readonly kind: NoticeKind;
  readonly text: string;
}
export type HoldReason = 'pointer' | 'focus';
export type Politeness = 'polite' | 'assertive';

interface Running {
  readonly mode: 'running';
  readonly deadline: number;
}
interface Held {
  readonly mode: 'held';
  readonly remaining: number;
  readonly holds: ReadonlySet<HoldReason>;
}

export type Notice =
  | { readonly id: number; readonly kind: 'error'; readonly text: string }
  | {
      readonly id: number;
      readonly kind: TimedKind;
      readonly text: string;
      readonly timing: Running | Held;
    };

export const NOTICE_DURATION_MS = {
  success: 5000,
  info: 5000,
  warning: 8000,
} as const satisfies Record<TimedKind, number>;

export const POLITENESS = {
  success: 'polite',
  info: 'polite',
  warning: 'polite',
  error: 'assertive',
} as const satisfies Record<NoticeKind, Politeness>;

export const NOTICE_LABEL = {
  success: 'Succès',
  info: 'Information',
  warning: 'Avertissement',
  error: 'Erreur',
} as const satisfies Record<NoticeKind, string>;

export const MAX_NOTICES = 3;
