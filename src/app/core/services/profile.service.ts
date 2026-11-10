import { Injectable, inject, signal } from '@angular/core';
import { DEFAULT_PROFILE, DEFAULT_PROFILES, type KnownProfile } from '../models/profile.model';
import { SoundService } from './sound.service';

const ACTIVE_PROFILE_KEY = 'recetteflix_active_profile_v1';

@Injectable({
  providedIn: 'root',
})
export class ProfileService {
  private readonly sound = inject(SoundService);

  readonly profiles: readonly KnownProfile[] = DEFAULT_PROFILES;
  private readonly activeProfileSignal = signal<KnownProfile>(this.getStoredProfile());

  readonly activeProfile = this.activeProfileSignal.asReadonly();

  selectProfile(profile: KnownProfile): void {
    this.activeProfileSignal.set(profile);
    this.sound.playPop();
    try {
      localStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }

  /** Le localStorage est une frontière non fiable : seul un id de profil connu est accepté. */
  private getStoredProfile(): KnownProfile {
    const storedId = readStoredProfileId();
    return this.profiles.find((p) => p.id === storedId) ?? DEFAULT_PROFILE;
  }
}

function readStoredProfileId(): string | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(ACTIVE_PROFILE_KEY);
  } catch {
    // Stockage indisponible (navigation privée, quota) : on retombe sur le profil par défaut.
    return null;
  }
  if (raw === null) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && 'id' in parsed) {
      return typeof parsed.id === 'string' ? parsed.id : null;
    }
    return null;
  } catch {
    // JSON corrompu : traité comme absence de profil persisté.
    return null;
  }
}
