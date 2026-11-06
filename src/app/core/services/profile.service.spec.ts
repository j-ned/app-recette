import { TestBed } from '@angular/core/testing';
import { ProfileService } from './profile.service';
import { DEFAULT_PROFILES } from '../models/profile.model';

describe('ProfileService', () => {
  let service: ProfileService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ProfileService);
  });

  it('devrait initialiser avec le premier profil par défaut', () => {
    expect(service.activeProfile().id).toBe(DEFAULT_PROFILES[0].id);
  });

  it('devrait permettre de changer de profil actif', () => {
    const newProfile = DEFAULT_PROFILES[1];
    service.selectProfile(newProfile);
    expect(service.activeProfile().id).toBe(newProfile.id);
  });
});
