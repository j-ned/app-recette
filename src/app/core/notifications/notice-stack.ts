import {
  MAX_NOTICES,
  NOTICE_DURATION_MS,
  NOTICE_LABEL,
  POLITENESS,
  type HoldReason,
  type Notice,
  type NoticeMessage,
  type Politeness,
} from './notice';

export interface NoticeStack {
  readonly notices: readonly Notice[];
  readonly announced: Readonly<Record<Politeness, number | null>>;
}

export const EMPTY_STACK: NoticeStack = {
  notices: [],
  announced: { polite: null, assertive: null },
};

const created = ({ kind, text }: NoticeMessage, id: number, now: number): Notice =>
  kind === 'error'
    ? { id, kind, text }
    : { id, kind, text, timing: { mode: 'running', deadline: now + NOTICE_DURATION_MS[kind] } };

const restarted = (notice: Notice, now: number): Notice => {
  if (notice.kind === 'error') return notice;
  const duration = NOTICE_DURATION_MS[notice.kind];
  const { timing } = notice;
  return {
    ...notice,
    timing:
      timing.mode === 'running'
        ? { mode: 'running', deadline: now + duration }
        : { ...timing, remaining: duration },
  };
};

const withChanged = (
  stack: NoticeStack,
  id: number,
  change: (notice: Notice) => Notice,
): NoticeStack => ({
  ...stack,
  notices: stack.notices.map((notice) => (notice.id === id ? change(notice) : notice)),
});

const withRemoved = (stack: NoticeStack, removed: (notice: Notice) => boolean): NoticeStack => {
  const notices = stack.notices.filter((notice) => !removed(notice));
  const kept = (id: number | null) => (notices.some((notice) => notice.id === id) ? id : null);
  return {
    notices,
    announced: { polite: kept(stack.announced.polite), assertive: kept(stack.announced.assertive) },
  };
};

const evictionVictim = (notices: readonly Notice[]): Notice | undefined =>
  notices.find(({ kind }) => kind !== 'error') ?? notices[0];

export const push = (
  stack: NoticeStack,
  message: NoticeMessage,
  id: number,
  now: number,
): NoticeStack => {
  const duplicate = stack.notices.find(
    ({ kind, text }) => kind === message.kind && text === message.text,
  );
  if (duplicate !== undefined) {
    return withChanged(stack, duplicate.id, (notice) => restarted(notice, now));
  }
  const victim = stack.notices.length >= MAX_NOTICES ? evictionVictim(stack.notices) : undefined;
  const kept = withRemoved(stack, (notice) => notice === victim);
  return {
    notices: [...kept.notices, created(message, id, now)],
    announced: { ...kept.announced, [POLITENESS[message.kind]]: id },
  };
};

export const dismiss = (stack: NoticeStack, id: number): NoticeStack =>
  withRemoved(stack, (notice) => notice.id === id);

export const hold = (
  stack: NoticeStack,
  id: number,
  reason: HoldReason,
  now: number,
): NoticeStack =>
  withChanged(stack, id, (notice) => {
    if (notice.kind === 'error') return notice;
    const { timing } = notice;
    return {
      ...notice,
      timing:
        timing.mode === 'running'
          ? {
              mode: 'held',
              remaining: Math.max(0, timing.deadline - now),
              holds: new Set([reason]),
            }
          : { ...timing, holds: new Set([...timing.holds, reason]) },
    };
  });

export const release = (
  stack: NoticeStack,
  id: number,
  reason: HoldReason,
  now: number,
): NoticeStack =>
  withChanged(stack, id, (notice) => {
    if (notice.kind === 'error') return notice;
    const { timing } = notice;
    if (timing.mode === 'running' || !timing.holds.has(reason)) return notice;
    const holds = new Set([...timing.holds].filter((held) => held !== reason));
    return {
      ...notice,
      timing:
        holds.size === 0
          ? { mode: 'running', deadline: now + timing.remaining }
          : { ...timing, holds },
    };
  });

export const expire = (stack: NoticeStack, now: number): NoticeStack =>
  withRemoved(
    stack,
    (notice) =>
      notice.kind !== 'error' && notice.timing.mode === 'running' && notice.timing.deadline <= now,
  );

export const announcement = (stack: NoticeStack, politeness: Politeness): string => {
  const announced = stack.notices.find(({ id }) => id === stack.announced[politeness]);
  return announced === undefined ? '' : `${NOTICE_LABEL[announced.kind]} : ${announced.text}`;
};
