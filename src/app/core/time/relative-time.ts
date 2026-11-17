const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

const relative = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' });

const exact = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Paris',
});

const ago = (elapsedMs: number, unitMs: number, unit: Intl.RelativeTimeFormatUnit): string =>
  relative.format(-Math.trunc(elapsedMs / unitMs), unit);

/** Une date future (horloge décalée) se lit « à l’instant ». */
export function relativeTime(iso: string, nowMs: number): string {
  const elapsed = nowMs - Date.parse(iso);
  if (elapsed < MINUTE) return 'à l’instant';
  if (elapsed < HOUR) return ago(elapsed, MINUTE, 'minute');
  if (elapsed < DAY) return ago(elapsed, HOUR, 'hour');
  if (elapsed < WEEK) return ago(elapsed, DAY, 'day');
  if (elapsed < 35 * DAY) return ago(elapsed, WEEK, 'week');
  if (elapsed < YEAR) return ago(elapsed, MONTH, 'month');
  return ago(elapsed, YEAR, 'year');
}

export function exactDateTime(iso: string): string {
  return exact.format(new Date(iso));
}
