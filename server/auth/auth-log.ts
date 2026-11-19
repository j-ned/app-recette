import type { BetterAuthOptions } from 'better-auth';
import { loggable } from '../error-log.js';

export const betterAuthLogger: NonNullable<BetterAuthOptions['logger']> = {
  level: 'warn',
  log(level, message, ...args: readonly unknown[]) {
    const write = level === 'error' ? console.error : console.warn;
    write({ source: 'better-auth', level, message, details: args.map(loggable) });
  },
};
