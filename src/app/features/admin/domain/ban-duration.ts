import type { BanDurationDays } from '../../../core/models/admin-account.model';

// Un bouton radio compare sa valeur DOM (texte) au modèle : le choix est une chaîne, la durée en dérive.
const DAYS_BY_CHOICE = {
  '1': 1,
  '7': 7,
  '30': 30,
  unlimited: null,
} as const satisfies Record<string, BanDurationDays>;

export type BanDurationChoice = keyof typeof DAYS_BY_CHOICE;

export const BAN_DURATIONS = [
  { choice: '1', label: '1 jour' },
  { choice: '7', label: '7 jours' },
  { choice: '30', label: '30 jours' },
  { choice: 'unlimited', label: 'Sans limite' },
] as const satisfies readonly { choice: BanDurationChoice; label: string }[];

export const banDurationDays = (choice: BanDurationChoice): BanDurationDays =>
  DAYS_BY_CHOICE[choice];
