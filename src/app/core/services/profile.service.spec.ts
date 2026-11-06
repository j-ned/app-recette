import { TestBed } from '@angular/core/testing';
import { ProfileService } from './profile.service';
import { DEFAULT_PROFILES } from '../models/profile.model';

const ACTIVE_PROFILE_KEY = 'recetteflix_active_profile_v1';

describe('ProfileService', () => {
  const createService = (): ProfileService => {
    TestBed.configureTestingModule({});
    return TestBed.inject(ProfileService);
  };

  beforeEach(() => {
    localStorage.clear();
  });

  it('devrait initialiser avec le premier profil par défaut', () => {
    expect(createService().activeProfile().id).toBe(DEFAULT_PROFILES[0].id);
  });

  it('devrait permettre de changer de profil actif', () => {
    const service = createService();
    const newProfile = DEFAULT_PROFILES[1];
    service.selectProfile(newProfile);
    expect(service.activeProfile().id).toBe(newProfile.id);
  });

  it('devrait restaurer le profil actif persisté', () => {
    localStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify(DEFAULT_PROFILES[2]));
    expect(createService().activeProfile()).toEqual(DEFAULT_PROFILES[2]);
  });

  it('devrait ignorer un profil persisté corrompu et revenir au profil par défaut', () => {
    localStorage.setItem(ACTIVE_PROFILE_KEY, JSON.stringify({ name: 'pirate', role: 42 }));
    expect(createService().activeProfile()).toEqual(DEFAULT_PROFILES[0]);
  });
});
