const LONG_DATE = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'long',
  timeZone: 'Europe/Paris',
});

const MONTH_YEAR = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Paris',
});

export function formatLongDate(iso: string): string {
  return LONG_DATE.format(new Date(iso));
}

export function formatMonthYear(iso: string): string {
  return MONTH_YEAR.format(new Date(iso));
}
