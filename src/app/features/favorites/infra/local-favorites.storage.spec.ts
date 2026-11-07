import { TestBed } from '@angular/core/testing';
import { LocalFavoritesStorage } from './local-favorites.storage';
import { LOCAL_FAVORITES_KEY, storedFavoriteIds } from '../testing/favorites-http';

describe('LocalFavoritesStorage', () => {
  let storage: LocalFavoritesStorage;

  beforeEach(() => {
    localStorage.clear();
    storage = TestBed.inject(LocalFavoritesStorage);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('relit les recettes qu’il a enregistrées', () => {
    storage.write(new Set(['tatin', 'curry']));

    expect(storedFavoriteIds()).toEqual(['tatin', 'curry']);
    expect([...storage.read()]).toEqual(['tatin', 'curry']);
  });

  it('ne retient aucune recette quand la valeur enregistrée est corrompue', () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, '["tatin",42]');

    expect([...storage.read()]).toEqual([]);
  });

  it('efface la clé des favoris sans toucher aux autres données de l’appareil', () => {
    localStorage.setItem('recetteflix_active_profile_v1', 'profil-1');
    storage.write(new Set(['tatin']));

    storage.clear();

    expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
    expect(localStorage.getItem('recetteflix_active_profile_v1')).toBe('profil-1');
  });

  it('ne retient aucune recette quand le stockage est inaccessible', () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, '["tatin"]');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Accès refusé', 'SecurityError');
    });

    expect([...storage.read()]).toEqual([]);
  });

  it('n’interrompt pas l’application quand le stockage refuse l’écriture', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota atteint', 'QuotaExceededError');
    });

    expect(() => {
      storage.write(new Set(['tatin']));
    }).not.toThrow();
  });
});
