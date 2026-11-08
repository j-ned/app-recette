import type { DeviceSession } from '../../../core/models/account.model';

const lastActivity = (session: DeviceSession): number => Date.parse(session.updatedAt);

export function orderSessions(sessions: readonly DeviceSession[]): readonly DeviceSession[] {
  return [...sessions].sort(
    (a, b) => Number(b.current) - Number(a.current) || lastActivity(b) - lastActivity(a),
  );
}
