import { Injectable, inject, signal } from '@angular/core';
import { DEFAULT_PROFILES, UserProfile } from '../models/profile.model';
import { SoundService } from './sound.service';

const ACTIVE_PROFILE_KEY = 'recetteflix_active_profile_v1';

@Injectable({
  providedIn: 'root',
})
export class ProfileService {
  private readonly sound = inject(SoundService);

  readonly profiles: readonly UserProfile[] = DEFAULT_PROFILES;
  private readonly activeProfileSignal = signal<UserProfile>(this.getStoredProfile());

  readonly activeProfile = this.activeProfileSignal.asReadonly();

  selectProfile(profile: UserProfile): void {
    this.activeProfileSignal.set(profile);
    this.sound.playPop();
    try {
      localStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }

  private getStoredProfile(): UserProfile {
    try {
      const data = localStorage.getItem(ACTIVE_PROFILE_KEY);
      if (data) {
        return JSON.parse(data) as UserProfile;
      }
    } catch {
      // ignore
    }
    return DEFAULT_PROFILES[0];
  }
}
