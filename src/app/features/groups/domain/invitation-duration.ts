import type { InvitationDuration } from '../../../core/models/group.model';

// Un bouton radio compare sa valeur DOM (texte) au modèle : le choix est une chaîne, la durée en dérive.
const DAYS_BY_CHOICE = {
  '1': 1,
  '7': 7,
  '30': 30,
} as const satisfies Record<string, InvitationDuration>;

export type InvitationDurationChoice = keyof typeof DAYS_BY_CHOICE;

export const INVITATION_DURATIONS = [
  { choice: '1', label: '1 jour' },
  { choice: '7', label: '7 jours' },
  { choice: '30', label: '30 jours' },
] as const satisfies readonly { choice: InvitationDurationChoice; label: string }[];

export const invitationDurationDays = (choice: InvitationDurationChoice): InvitationDuration =>
  DAYS_BY_CHOICE[choice];
