import type { BetterAuthOptions } from 'better-auth';
import { loggable } from '../error-log.js';

export const betterAuthLogger: NonNullable<BetterAuthOptions['logger']> = {
  level: 'warn',
  log(level, message: unknown, ...args: readonly unknown[]) {
    const write = level === 'error' ? console.error : console.warn;
    const textual = typeof message === 'string';
    write({
      source: 'better-auth',
      level,
      message: textual ? message : '',
      details: (textual ? args : [message, ...args]).map(loggable),
    });
  },
};
