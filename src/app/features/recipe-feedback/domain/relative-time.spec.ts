import { exactDateTime, relativeTime } from './relative-time';

const NOW = Date.UTC(2026, 10, 11, 12, 0, 0);
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const before = (elapsedMs: number) => new Date(NOW - elapsedMs).toISOString();

describe('relativeTime', () => {
  it.each([
    { elapsed: 'une date future', ms: -5 * MINUTE, expected: 'à l’instant' },
    { elapsed: '0 s', ms: 0, expected: 'à l’instant' },
    { elapsed: '59 s', ms: 59 * SECOND, expected: 'à l’instant' },
    { elapsed: '60 s', ms: MINUTE, expected: 'il y a 1 minute' },
    { elapsed: '59 min 59 s', ms: HOUR - SECOND, expected: 'il y a 59 minutes' },
    { elapsed: '1 h', ms: HOUR, expected: 'il y a 1 heure' },
    { elapsed: '23 h 59 min', ms: DAY - MINUTE, expected: 'il y a 23 heures' },
    { elapsed: '24 h', ms: DAY, expected: 'hier' },
    { elapsed: '47 h', ms: 47 * HOUR, expected: 'hier' },
    { elapsed: '6 j 23 h', ms: 7 * DAY - HOUR, expected: 'il y a 6 jours' },
    { elapsed: '7 j', ms: 7 * DAY, expected: 'la semaine dernière' },
    { elapsed: '34 j', ms: 34 * DAY, expected: 'il y a 4 semaines' },
    { elapsed: '35 j', ms: 35 * DAY, expected: 'le mois dernier' },
    { elapsed: '100 j', ms: 100 * DAY, expected: 'il y a 3 mois' },
    { elapsed: '365 j', ms: 365 * DAY, expected: 'l’année dernière' },
    { elapsed: '800 j', ms: 800 * DAY, expected: 'il y a 2 ans' },
  ])('dit « $expected » pour $elapsed écoulées', ({ ms, expected }) => {
    expect(relativeTime(before(ms), NOW)).toBe(expected);
  });
});

describe('exactDateTime', () => {
  it.each([
    { iso: '2026-11-11T10:00:00.000Z', expected: '11 novembre 2026 à 11:00' },
    { iso: '2026-07-14T10:05:00.000Z', expected: '14 juillet 2026 à 12:05' },
    { iso: '2026-12-31T23:30:00.000Z', expected: '1 janvier 2027 à 00:30' },
  ])('donne la date et l’heure de Paris de $iso', ({ iso, expected }) => {
    expect(exactDateTime(iso)).toBe(expected);
  });
});
