import { Injectable, inject } from '@angular/core';
import * as z from 'zod';
import { InvitationTokenSchema } from '../../../core/models/group.model';
import { Clock } from '../../../core/time/clock';

const PENDING_INVITATION_KEY = 'recetteflix_pending_invitation_v1';
const KEPT_FOR_MS = 3_600_000;

const PendingInvitationSchema = z.object({ token: InvitationTokenSchema, savedAt: z.number() });

const parseJson = (raw: string): unknown => {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed;
  } catch {
    return null;
  }
};

// Stockage indisponible (navigation privée, quota) : aucun jeton gardé, sans erreur.
@Injectable()
export class PendingInvitationStorage {
  private readonly clock = inject(Clock);

  write(token: string): void {
    try {
      localStorage.setItem(
        PENDING_INVITATION_KEY,
        JSON.stringify({ token, savedAt: this.clock.now() }),
      );
    } catch {
      return;
    }
  }

  // Une heure d'enregistrement future est forgée : elle garderait le jeton au-delà d'une heure.
  read(): string | null {
    let raw: string | null;
    try {
      raw = localStorage.getItem(PENDING_INVITATION_KEY);
    } catch {
      return null;
    }
    if (raw === null) return null;
    const pending = PendingInvitationSchema.safeParse(parseJson(raw)).data;
    const now = this.clock.now();
    if (pending === undefined || pending.savedAt > now || now >= pending.savedAt + KEPT_FOR_MS) {
      this.clear();
      return null;
    }
    return pending.token;
  }

  clear(): void {
    try {
      localStorage.removeItem(PENDING_INVITATION_KEY);
    } catch {
      return;
    }
  }
}
