import { Injectable, computed, inject } from '@angular/core';
import { DEFAULT_PROFILE, type KnownProfile } from '../../core/models/profile.model';
import type { Recipe } from '../../core/models/recipe.model';
import { ProfileService } from '../../core/services/profile.service';
import { RecipeService } from '../../core/services/recipe.service';
import { FavoritesStore } from '../favorites/favorites.store';
import {
  NO_CRITERIA,
  PROFILE_FILTERS,
  catalogPredicate,
  matchesSearch,
  matchesTab,
} from './domain/catalog-filter';

@Injectable({ providedIn: 'root' })
export class CatalogFacade {
  private readonly catalogue = inject(RecipeService);
  private readonly profiles = inject(ProfileService);
  private readonly favoriteIds = inject(FavoritesStore).ids;

  readonly profileFilter = computed<KnownProfile | null>(() => {
    const profile = this.profiles.activeProfile();
    return PROFILE_FILTERS[profile.id] === null ? null : profile;
  });

  readonly refined = computed<boolean>(
    () => this.catalogue.searchQuery() !== '' || this.catalogue.activeCategory() !== 'Tous',
  );

  readonly visibleRecipes = computed<readonly Recipe[]>(() =>
    this.catalogue
      .recipes()
      .filter(catalogPredicate(this.profiles.activeProfile().id, NO_CRITERIA)),
  );

  readonly heroRecipe = computed<Recipe | null>(() => {
    const visible = this.visibleRecipes();
    const favoriteIds = this.favoriteIds();
    return (
      visible.find((recipe) => favoriteIds.has(recipe.id) && recipe.bannerUrl) ??
      visible.find((recipe) => recipe.bannerUrl) ??
      visible.at(0) ??
      null
    );
  });

  readonly top10 = computed<readonly Recipe[]>(() =>
    [...this.visibleRecipes()].sort((a, b) => b.matchPercentage - a.matchPercentage).slice(0, 10),
  );

  readonly favorites = computed<readonly Recipe[]>(() => {
    const favoriteIds = this.favoriteIds();
    return this.visibleRecipes().filter((recipe) => favoriteIds.has(recipe.id));
  });

  readonly results = computed<readonly Recipe[]>(() =>
    this.visibleRecipes()
      .filter(matchesTab(this.catalogue.activeCategory(), this.favoriteIds()))
      .filter(matchesSearch(this.catalogue.searchQuery())),
  );

  clearProfile(): void {
    this.profiles.selectProfile(DEFAULT_PROFILE);
  }
}
