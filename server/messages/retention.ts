import type { Clock } from '../rate-limit.js';
import { retentionCutoffs } from './message-rules.js';
import type { MessageStore, PurgeReport } from './message-store.js';

interface RetentionDeps {
  readonly store: Pick<MessageStore, 'purge'>;
  readonly clock: Clock;
}

export function runRetention({ store, clock }: RetentionDeps): Promise<PurgeReport> {
  return store.purge(retentionCutoffs(clock.now()));
}
