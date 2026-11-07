const LONG_DATE = new Intl.DateTimeFormat('fr-FR', {
  dateStyle: 'long',
  timeZone: 'Europe/Paris',
});

export function formatLongDate(iso: string): string {
  return LONG_DATE.format(new Date(iso));
}
