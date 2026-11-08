import type { SecurityEvent, SecurityLog } from '../security-log.js';

export class RecordingSecurityLog implements SecurityLog {
  readonly #events: SecurityEvent[] = [];

  get events(): readonly SecurityEvent[] {
    return this.#events;
  }

  record(event: SecurityEvent): void {
    this.#events.push(structuredClone(event));
  }
}
