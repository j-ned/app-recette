import { Component, ElementRef, type Signal, computed, inject, viewChild } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { RecipeService } from '../../../core/services/recipe.service';
import type { Recipe, RecipeCategory } from '../../../core/models/recipe.model';
import { HeroBannerComponent } from '../../../components/hero-banner/hero-banner';
import { RowSliderComponent } from '../../../components/row-slider/row-slider';
import { SessionStore } from '../../auth/session.store';
import { CatalogFacade } from '../catalog.facade';
import { totalMinutes } from '../domain/catalog-filter';
import { type CatalogView, catalogView, resultsAnnouncement } from '../domain/catalog-view';
import { CatalogResults } from './catalog-results';
import { CatalogueSkeleton } from './catalogue-skeleton';
import { EmptyCatalogue } from './empty-catalogue';
import { ProfileFilterChip } from './profile-filter-chip';
import { VisitorHero } from './visitor-hero';

@Component({
  selector: 'app-catalog-page',
  imports: [
    RouterOutlet,
    HeroBannerComponent,
    RowSliderComponent,
    CatalogueSkeleton,
    EmptyCatalogue,
    CatalogResults,
    ProfileFilterChip,
    VisitorHero,
  ],
  template: `
    @let current = view();
    @switch (current.kind) {
      @case ('unavailable') {
        <section class="pt-28 px-4 md:px-12 max-w-3xl mx-auto pb-20 space-y-4 text-center">
          <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-white">
            Catalogue indisponible
          </h1>
          <p class="text-zinc-300">
            Les recettes n’ont pas pu être chargées. Réessayez dans quelques instants.
          </p>
          <button
            type="button"
            (click)="recipeService.reloadCatalogue()"
            [attr.aria-busy]="recipeService.catalogueRetrying()"
            class="inline-flex items-center bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Réessayer
          </button>
        </section>
      }
      @case ('results') {
        <app-catalog-results>
          @if (catalog.profileFilter(); as profile) {
            <app-profile-filter-chip [name]="profile.name" (remove)="catalog.clearProfile()" />
          }
        </app-catalog-results>
      }
      @case ('loading') {
        <app-catalogue-skeleton />
      }
      @case ('empty-catalogue') {
        <app-empty-catalogue [session]="session.state().status" />
      }
      @case ('home') {
        @if (catalog.profileFilter(); as profile) {
          <div class="pt-20 px-4 md:px-12">
            <app-profile-filter-chip [name]="profile.name" (remove)="catalog.clearProfile()" />
          </div>
        }
        @if (current.audience === 'visitor') {
          <app-visitor-hero (explore)="focusCatalogue()" />
        } @else {
          <app-hero-banner [recipe]="catalog.heroRecipe()" />
        }

        <div class="relative z-20 -mt-8 sm:-mt-16 md:-mt-24 space-y-4 sm:space-y-6 pb-20">
          @if (current.audience === 'visitor') {
            <h2 #catalogueStart id="catalogue" tabindex="-1" class="sr-only scroll-mt-24">
              Recettes du catalogue
            </h2>
          }
          <app-row-slider
            title="Tendances actuelles sur RecetteFlix"
            [recipes]="trendingRecipes()"
          />

          <app-row-slider
            [title]="'Top ' + catalog.top10().length + ' des recettes'"
            [recipes]="catalog.top10()"
            [isTop10]="true"
          />

          <app-row-slider title="Prêt en 20 minutes (Express)" [recipes]="expressRecipes()" />

          @if (catalog.favorites().length > 0) {
            <app-row-slider
              title="Ma Liste (Vos Recettes Favorites)"
              [recipes]="catalog.favorites()"
            />
          }

          <app-row-slider
            title="Les Classiques & Terroir Réconfortant"
            [recipes]="terroirRecipes()"
          />

          <app-row-slider title="Saveurs du Monde & Escale Gourmande" [recipes]="worldRecipes()" />

          <app-row-slider title="Desserts, Pâtisseries & Douceurs" [recipes]="dessertRecipes()" />

          <app-row-slider
            title="Inspirations Végétariennes & Fraîcheur"
            [recipes]="veggieRecipes()"
          />
        </div>
      }
    }
    <p role="status" class="sr-only">{{ announcement() }}</p>
    <router-outlet />
  `,
})
export default class CatalogPage {
  protected readonly recipeService = inject(RecipeService);
  protected readonly catalog = inject(CatalogFacade);
  protected readonly session = inject(SessionStore);

  protected readonly view = computed<CatalogView>(() =>
    catalogView({
      catalogue: this.recipeService.catalogueState().status,
      refined: this.catalog.refined(),
      visibleCount: this.catalog.visibleRecipes().length,
      session: this.session.state().status,
    }),
  );
  protected readonly announcement = computed<string>(() =>
    resultsAnnouncement({
      view: this.view(),
      filtering: this.catalog.refined() || this.catalog.profileFilter() !== null,
      resultCount: this.catalog.results().length,
      visibleCount: this.catalog.visibleRecipes().length,
    }),
  );

  private readonly catalogueStart = viewChild<ElementRef<HTMLElement>>('catalogueStart');

  protected readonly trendingRecipes = this.visibleIn('Tendances');
  protected readonly expressRecipes = computed<readonly Recipe[]>(() =>
    this.catalog
      .visibleRecipes()
      .filter((r) => r.category === 'Express (<20m)' || totalMinutes(r) <= 20),
  );
  protected readonly terroirRecipes = this.visibleIn('Classiques & Terroir');
  protected readonly worldRecipes = this.visibleIn('Saveurs du Monde');
  protected readonly dessertRecipes = this.visibleIn('Desserts & Douceurs');
  protected readonly veggieRecipes = this.visibleIn('Végétarien');

  protected focusCatalogue(): void {
    const target = this.catalogueStart()?.nativeElement;
    if (target === undefined) return;
    // Saut immédiat, sans animation : respecte d'office prefers-reduced-motion.
    target.scrollIntoView({ block: 'start' });
    target.focus({ preventScroll: true });
  }

  private visibleIn(category: RecipeCategory): Signal<readonly Recipe[]> {
    return computed(() => this.catalog.visibleRecipes().filter((r) => r.category === category));
  }
}
