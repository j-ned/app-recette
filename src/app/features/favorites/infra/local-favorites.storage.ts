import { Injectable } from '@angular/core';
import { parseFavoriteIds } from '../domain/favorite-ids';

const LOCAL_FAVORITES_KEY = 'recetteflix_favorites_v1';

// Stockage indisponible (navigation privée, quota) : favoris gardés en mémoire seulement, sans erreur.
@Injectable({ providedIn: 'root' })
export class LocalFavoritesStorage {
  read(): ReadonlySet<string> {
    try {
      return parseFavoriteIds(localStorage.getItem(LOCAL_FAVORITES_KEY));
    } catch {
      return new Set();
    }
  }

  write(ids: ReadonlySet<string>): void {
    try {
      localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify([...ids]));
    } catch {
      return;
    }
  }

  clear(): void {
    try {
      localStorage.removeItem(LOCAL_FAVORITES_KEY);
    } catch {
      return;
    }
  }
}
