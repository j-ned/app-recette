import { Injectable, computed, inject } from '@angular/core';
import { Router, type UrlTree } from '@angular/router';
import { DEFAULT_PROFILE, type KnownProfile } from '../../core/models/profile.model';
import type { Recipe, RecipeDifficulty } from '../../core/models/recipe.model';
import { ProfileService } from '../../core/services/profile.service';
import { RecipeService } from '../../core/services/recipe.service';
import { FavoritesStore } from '../favorites/favorites.store';
import {
  NO_CRITERIA,
  PROFILE_FILTERS,
  activeCriteriaCount,
  catalogPredicate,
  matchesSearch,
  matchesTab,
  type CatalogCriteria,
  type TimeLimit,
} from './domain/catalog-filter';
import { isCatalogueUrl, parseCatalogQuery, serializeCatalogQuery } from './domain/catalog-query';
import { topRecipes } from './domain/top-recipes';

const TOP_SIZE = 10;

interface CriteriaPatch {
  readonly maxTotalMinutes?: TimeLimit | null;
  readonly difficulties?: Readonly<Partial<Record<RecipeDifficulty, boolean>>>;
  readonly vegetarianOnly?: boolean;
}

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
    const showcased = this.visibleRecipes().filter((recipe) => recipe.hiddenAt === null);
    const favoriteIds = this.favoriteIds();
    return (
      showcased.find((recipe) => favoriteIds.has(recipe.id) && recipe.bannerUrl) ??
      showcased.find((recipe) => recipe.bannerUrl) ??
      showcased.at(0) ??
      null
    );
  });

  readonly top10 = computed<readonly Recipe[]>(() => topRecipes(this.visibleRecipes(), TOP_SIZE));

  readonly favorites = computed<readonly Recipe[]>(() => {
    const favoriteIds = this.favoriteIds();
    return this.visibleRecipes().filter((recipe) => favoriteIds.has(recipe.id));
  });

  readonly results = computed<readonly Recipe[]>(() =>
    this.visibleRecipes()
      .filter(matchesTab(this.catalogue.activeCategory(), this.favoriteIds()))
      .filter(matchesSearch(this.catalogue.searchQuery())),
  );

  updateCriteria(patch: CriteriaPatch): void {
    const base = this.commandBase();
    const current = parseCatalogQuery(base?.queryParams);
    this.writeCriteria({
      ...current,
      ...patch,
      difficulties: { ...current.difficulties, ...patch.difficulties },
    });
  }

  resetCriteria(): void {
    this.writeCriteria(NO_CRITERIA);
  }

  resetFilters(): void {
    this.catalogue.setActiveCategory('Tous');
    this.catalogue.setSearchQuery('');
    this.resetCriteria();
  }

  clearProfile(): void {
    this.profiles.selectProfile(DEFAULT_PROFILE);
  }

  // Une navigation en cours n'a pas encore réussi : partir de sa cible évite d'écraser le clic précédent.
  private commandBase(): UrlTree | undefined {
    return (
      this.router.currentNavigation()?.extractedUrl ??
      this.router.lastSuccessfulNavigation()?.finalUrl
    );
  }

  // Remplacer ou empiler dépend de la page réellement affichée, pas de la cible d'une navigation encore en cours.
  private writeCriteria(next: CatalogCriteria): void {
    const shown = this.router.lastSuccessfulNavigation()?.finalUrl;
    void this.router.navigate(['/'], {
      queryParams: serializeCatalogQuery(next),
      replaceUrl: shown !== undefined && isCatalogueUrl(this.router.serializeUrl(shown)),
    });
  }
}
