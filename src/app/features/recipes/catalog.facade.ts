import { Injectable, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { DEFAULT_PROFILE, type KnownProfile } from '../../core/models/profile.model';
import type { Recipe } from '../../core/models/recipe.model';
import { ProfileService } from '../../core/services/profile.service';
import { RecipeService } from '../../core/services/recipe.service';
import { FavoritesStore } from '../favorites/favorites.store';
import {
  PROFILE_FILTERS,
  activeCriteriaCount,
  catalogPredicate,
  matchesSearch,
  matchesTab,
  type CatalogCriteria,
} from './domain/catalog-filter';
import { parseCatalogQuery } from './domain/catalog-query';

@Injectable({ providedIn: 'root' })
export class CatalogFacade {
  private readonly catalogue = inject(RecipeService);
  private readonly profiles = inject(ProfileService);
  private readonly favoriteIds = inject(FavoritesStore).ids;
  private readonly router = inject(Router);

  readonly criteria = computed<CatalogCriteria>(() =>
    parseCatalogQuery(this.router.lastSuccessfulNavigation()?.finalUrl?.queryParams),
  );

  readonly activeCriteriaCount = computed<number>(() => activeCriteriaCount(this.criteria()));

  readonly profileFilter = computed<KnownProfile | null>(() => {
    const profile = this.profiles.activeProfile();
    return PROFILE_FILTERS[profile.id] === null ? null : profile;
  });

  readonly refined = computed<boolean>(
    () =>
      this.catalogue.searchQuery() !== '' ||
      this.catalogue.activeCategory() !== 'Tous' ||
      this.activeCriteriaCount() > 0,
  );

  readonly visibleRecipes = computed<readonly Recipe[]>(() =>
    this.catalogue
      .recipes()
      .filter(catalogPredicate(this.profiles.activeProfile().id, this.criteria())),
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

  resetFilters(): void {
    this.catalogue.setActiveCategory('Tous');
    this.catalogue.setSearchQuery('');
    void this.router.navigate(['/']);
  }

  clearProfile(): void {
    this.profiles.selectProfile(DEFAULT_PROFILE);
  }
}
