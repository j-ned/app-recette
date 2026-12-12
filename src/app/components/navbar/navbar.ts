import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { RecipeService } from '../../core/services/recipe.service';
import { ProfileService } from '../../core/services/profile.service';
import type { KnownProfile } from '../../core/models/profile.model';
import { SessionStore } from '../../features/auth/session.store';
import { isCatalogueUrl } from '../../features/recipes/domain/catalog-query';
import { CatalogFilters } from '../../features/recipes/ui/catalog-filters';
import { MessagesLink } from '../../features/messages/ui/messages-link';
import { Avatar } from '../../shared/ui/avatar';
import { Icon } from '../../shared/ui/icon/icon';
import { opensElsewhere } from '../../shared/ui/opens-elsewhere';

@Component({
  selector: 'app-navbar',
  imports: [RouterLink, Icon, Avatar, CatalogFilters, MessagesLink],
  host: {
    '(document:keydown.escape)': 'closeProfileMenu()',
    '(document:click)': 'closeProfileMenuFrom($event)',
  },
  template: `
    <header
      class="fixed top-0 left-0 right-0 z-40 transition-colors duration-500 px-3 sm:px-4 md:px-12 py-3 md:py-4 flex flex-wrap md:flex-nowrap items-center justify-between"
      [class]="
        isScrolled()
          ? 'bg-zinc-950/95 backdrop-blur-md shadow-2xl'
          : 'bg-gradient-to-b from-black/90 via-black/50 to-transparent'
      "
    >
      <!-- Logo et Liens. Sous md, ce bloc s'efface (contents) : la navigation passe sur une
           seconde ligne sans changer l'ordre du DOM, donc l'ordre du focus. -->
      <div class="max-md:contents flex min-w-0 items-center gap-6">
        <a
          href="/"
          (click)="goHome($event)"
          class="flex shrink-0 items-center gap-2 group text-left cursor-pointer transition-transform duration-300 hover:scale-105"
        >
          <img
            src="logo-cocotte.svg"
            alt=""
            width="36"
            height="36"
            class="w-8 h-8 md:w-9 md:h-9 shadow-lg shadow-red-600/40 rounded-[20%]"
          />
          <span
            class="sr-only sm:not-sr-only text-xl md:text-2xl font-black tracking-wider text-red-600 uppercase drop-shadow"
          >
            RECETTE<span class="text-white font-extrabold">FLIX</span>
          </span>
        </a>

        <!-- Navigation Menu -->
        <nav
          aria-label="Principale"
          class="flex max-md:order-last max-md:basis-full max-md:pt-2 min-w-0 overflow-x-auto [scrollbar-width:thin] items-center gap-4 text-sm font-medium"
        >
          @for (tab of navTabs; track tab.name) {
            <button
              type="button"
              (click)="selectCategory(tab.filter)"
              class="shrink-0 whitespace-nowrap transition-colors duration-200 cursor-pointer"
              [class]="
                recipeService.activeCategory() === tab.filter && !recipeService.searchQuery()
                  ? 'text-white font-bold'
                  : 'text-zinc-400 hover:text-zinc-200'
              "
            >
              {{ tab.name }}
            </button>
          }
        </nav>
      </div>

      <!-- Actions Droite : Recherche, Bouton Ajouter, Profil -->
      <div class="flex items-center gap-1 sm:gap-3">
        <!-- Barre de recherche dépliable -->
        <div class="relative flex items-center">
          <div
            class="flex items-center transition-all duration-300 rounded-full border has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-white has-[input:focus-visible]:outline-offset-2"
            [class]="
              isSearchOpen() || recipeService.searchQuery()
                ? 'w-48 sm:w-64 bg-zinc-900/90 border-zinc-700 px-3 py-1.5'
                : 'w-10 h-10 border-transparent justify-center'
            "
          >
            <button
              type="button"
              (click)="toggleSearch()"
              aria-label="Rechercher"
              class="text-zinc-300 hover:text-white transition-colors cursor-pointer"
            >
              <app-icon name="search" class="w-5 h-5" />
            </button>

            @if (isSearchOpen() || recipeService.searchQuery()) {
              <input
                #searchInput
                type="text"
                aria-label="Rechercher une recette"
                placeholder="Titres, ingrédients, saveurs..."
                [value]="recipeService.searchQuery()"
                (input)="onSearchInput($event)"
                class="w-full bg-transparent border-none outline-none text-white text-xs sm:text-sm pl-2 placeholder-zinc-500"
              />
              @if (recipeService.searchQuery()) {
                <button
                  type="button"
                  (click)="clearSearch()"
                  aria-label="Effacer la recherche"
                  class="text-zinc-400 hover:text-white text-xs ml-1"
                >
                  ✕
                </button>
              }
            }
          </div>
        </div>

        <!-- Sous sm, la recherche dépliée a besoin de cette place pour garder l'avatar à l'écran. -->
        <app-catalog-filters
          [class.max-sm:hidden]="isSearchOpen() || recipeService.searchQuery()"
        />

        <a
          routerLink="/recettes/nouvelle"
          class="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-semibold text-xs sm:text-sm px-3.5 py-2 rounded-md shadow-md shadow-red-600/30 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <app-icon name="plus" class="w-4 h-4" />
          <span class="sr-only sm:not-sr-only sm:whitespace-nowrap md:sr-only 2xl:not-sr-only"
            >Créer Recette</span
          >
        </a>

        @if (session.user(); as user) {
          <app-messages-link />
          <a
            routerLink="/compte"
            class="flex items-center gap-2 p-1 text-sm text-zinc-200 hover:text-white rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            @if (user.image !== null) {
              <app-avatar [image]="user.image" [name]="user.name" alt="" class="size-7 text-xs" />
            } @else {
              <app-icon name="user" class="w-5 h-5 2xl:hidden" />
            }
            <span class="sr-only">Mon compte, {{ user.name }}</span>
            <span aria-hidden="true" class="hidden 2xl:inline max-w-32 truncate">{{
              user.name
            }}</span>
          </a>
          <button
            type="button"
            (click)="signOut()"
            class="flex items-center whitespace-nowrap p-1 text-sm font-medium text-zinc-300 hover:text-white cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <app-icon name="sign-out" class="w-5 h-5 sm:hidden md:block 2xl:hidden" />
            <span class="sr-only sm:not-sr-only sm:whitespace-nowrap md:sr-only 2xl:not-sr-only"
              >Se déconnecter</span
            >
          </button>
        } @else if (session.state().status === 'anonymous') {
          <a
            #signInLink
            routerLink="/connexion"
            class="flex items-center whitespace-nowrap p-1 text-sm font-semibold text-white hover:text-zinc-300 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <app-icon name="user" class="w-5 h-5 sm:hidden" />
            <span class="sr-only sm:not-sr-only sm:whitespace-nowrap">Se connecter</span>
          </a>
        }

        <!-- Profil Netflix avec Dropdown interactif -->
        <div #profileMenu class="relative group">
          <button
            #profileButton
            type="button"
            (click)="toggleProfileMenu()"
            aria-controls="menu-profils"
            [attr.aria-label]="'Profil de cuisine : ' + profileService.activeProfile().name"
            [attr.aria-expanded]="isProfileMenuOpen()"
            class="flex items-center gap-2 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
          >
            <div
              class="w-8 h-8 rounded bg-gradient-to-tr border border-white/20 flex items-center justify-center text-white font-bold text-sm shadow transition-transform group-hover:scale-105"
              [class]="profileService.activeProfile().avatarBg"
            >
              {{ profileService.activeProfile().avatarEmoji }}
            </div>
            <app-icon
              name="caret-down"
              class="hidden sm:block w-3 h-3 text-zinc-400 group-hover:text-white transition-transform duration-200"
              [class.rotate-180]="isProfileMenuOpen()"
            />
          </button>

          <!-- Menu déroulant profil -->
          @if (isProfileMenuOpen()) {
            <div
              id="menu-profils"
              role="group"
              aria-labelledby="menu-profils-titre"
              class="absolute right-0 mt-3 w-56 bg-zinc-950/95 border border-zinc-800 rounded-xl shadow-2xl py-2 px-1 z-50 animate-fadeIn backdrop-blur-md"
            >
              <div class="px-3 py-2 border-b border-zinc-800/80">
                <p
                  id="menu-profils-titre"
                  class="text-[11px] font-bold text-zinc-400 uppercase tracking-wider"
                >
                  Qui cuisine ce soir ?
                </p>
              </div>

              <div class="py-1">
                @for (p of profileService.profiles; track p.id) {
                  <button
                    type="button"
                    (click)="selectProfile(p)"
                    [attr.aria-pressed]="profileService.activeProfile().id === p.id"
                    class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer"
                    [class]="
                      profileService.activeProfile().id === p.id
                        ? 'bg-zinc-800/90 text-white font-bold'
                        : 'hover:bg-zinc-900 text-zinc-300'
                    "
                  >
                    <div
                      aria-hidden="true"
                      class="w-7 h-7 rounded bg-gradient-to-tr flex items-center justify-center text-xs shadow-sm"
                      [class]="p.avatarBg"
                    >
                      {{ p.avatarEmoji }}
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="text-xs truncate">{{ p.name }}</p>
                      <p class="text-[10px] text-zinc-400 truncate">{{ p.role }}</p>
                    </div>
                    @if (profileService.activeProfile().id === p.id) {
                      <span aria-hidden="true" class="w-1.5 h-1.5 rounded-full bg-red-500"></span>
                    }
                  </button>
                }
              </div>
            </div>
          }
        </div>
      </div>
    </header>
  `,
})
export class NavbarComponent {
  protected readonly recipeService = inject(RecipeService);
  protected readonly profileService = inject(ProfileService);
  protected readonly session = inject(SessionStore);
  protected readonly isScrolled = signal<boolean>(false);
  protected readonly isSearchOpen = signal<boolean>(false);
  protected readonly isProfileMenuOpen = signal<boolean>(false);
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);
  private readonly signInLink = viewChild<ElementRef<HTMLAnchorElement>>('signInLink');
  private readonly profileMenu = viewChild.required<ElementRef<HTMLElement>>('profileMenu');
  private readonly profileButton =
    viewChild.required<ElementRef<HTMLButtonElement>>('profileButton');

  protected readonly navTabs = [
    { name: 'Accueil', filter: 'Tous' },
    { name: 'Tendances', filter: 'Tendances' },
    { name: 'Express (<20m)', filter: 'Express (<20m)' },
    { name: 'Terroir', filter: 'Classiques & Terroir' },
    { name: 'Monde', filter: 'Saveurs du Monde' },
    { name: 'Desserts', filter: 'Desserts & Douceurs' },
    { name: 'Ma Liste', filter: 'Ma Liste' },
  ];

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('scroll', () => {
        this.isScrolled.set(window.scrollY > 40);
      });
    }
  }

  protected async signOut(): Promise<void> {
    await this.session.signOut();
    if (this.session.isAuthenticated()) return;
    afterNextRender(
      () => {
        this.signInLink()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  protected toggleSearch(): void {
    this.isSearchOpen.update((open) => !open);
  }

  protected onSearchInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.recipeService.setSearchQuery(input.value);
    this.showCatalogue();
  }

  protected clearSearch(): void {
    this.recipeService.setSearchQuery('');
    this.isSearchOpen.set(false);
  }

  protected toggleProfileMenu(): void {
    this.isProfileMenuOpen.update((open) => !open);
  }

  protected closeProfileMenu(): void {
    if (!this.isProfileMenuOpen()) return;
    this.isProfileMenuOpen.set(false);
    this.profileButton().nativeElement.focus();
  }

  /** Un clic hors du bouton et du menu ferme le menu, sans déplacer le focus déjà parti ailleurs. */
  protected closeProfileMenuFrom(event: MouseEvent): void {
    if (!this.isProfileMenuOpen()) return;
    if (event.target instanceof Node && this.profileMenu().nativeElement.contains(event.target)) {
      return;
    }
    this.isProfileMenuOpen.set(false);
  }

  protected selectProfile(profile: KnownProfile): void {
    this.profileService.selectProfile(profile);
    this.isProfileMenuOpen.set(false);
  }

  /** Clic simple : l'accueil du catalogue, critères de l'adresse gardés ; sinon, un vrai lien. */
  protected goHome(event: MouseEvent): void {
    if (opensElsewhere(event)) return;
    event.preventDefault();
    this.selectCategory('Tous');
  }

  protected selectCategory(category: string): void {
    this.recipeService.setActiveCategory(category);
    this.recipeService.setSearchQuery('');
    this.showCatalogue();
  }

  /** Filtres et recherche s'appliquent au catalogue : depuis une autre page, on y retourne. */
  private showCatalogue(): void {
    if (!isCatalogueUrl(this.router.url)) void this.router.navigateByUrl('/');
  }
}
