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
import { UserProfile } from '../../core/models/profile.model';
import { SessionStore } from '../../features/auth/session.store';

@Component({
  selector: 'app-navbar',
  imports: [RouterLink],
  template: `
    <header
      class="fixed top-0 left-0 right-0 z-40 transition-colors duration-500 px-3 sm:px-4 md:px-12 py-3 md:py-4 flex items-center justify-between"
      [class]="
        isScrolled()
          ? 'bg-zinc-950/95 backdrop-blur-md shadow-2xl'
          : 'bg-gradient-to-b from-black/90 via-black/50 to-transparent'
      "
    >
      <!-- Logo et Liens -->
      <div class="flex min-w-0 items-center gap-6 lg:gap-10">
        <!-- Logo Netflix-style RecetteFlix -->
        <button
          type="button"
          (click)="selectCategory('Tous')"
          class="flex shrink-0 items-center gap-2 group text-left cursor-pointer transition-transform duration-300 hover:scale-105"
        >
          <div
            class="w-8 h-8 md:w-9 md:h-9 bg-red-600 rounded flex items-center justify-center font-black text-xl text-white shadow-lg shadow-red-600/40 tracking-tighter"
          >
            R
          </div>
          <span
            class="text-xl md:text-2xl font-black tracking-wider text-red-600 uppercase drop-shadow"
          >
            RECETTE<span class="text-white font-extrabold">FLIX</span>
          </span>
        </button>

        <!-- Navigation Menu -->
        <nav
          class="hidden md:flex min-w-0 overflow-x-auto [scrollbar-width:thin] items-center gap-5 text-sm font-medium"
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
      <div class="flex items-center gap-2 sm:gap-3 md:gap-5">
        <!-- Barre de recherche dépliable -->
        <div class="relative flex items-center">
          <div
            class="flex items-center transition-all duration-300 rounded-full border"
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
              <svg
                class="w-5 h-5"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
                />
              </svg>
            </button>

            @if (isSearchOpen() || recipeService.searchQuery()) {
              <input
                #searchInput
                type="text"
                placeholder="Titres, ingrédients, saveurs..."
                [value]="recipeService.searchQuery()"
                (input)="onSearchInput($event)"
                class="w-full bg-transparent border-none outline-none text-white text-xs sm:text-sm pl-2 placeholder-zinc-500"
              />
              @if (recipeService.searchQuery()) {
                <button
                  type="button"
                  (click)="clearSearch()"
                  class="text-zinc-400 hover:text-white text-xs ml-1"
                >
                  ✕
                </button>
              }
            }
          </div>
        </div>

        <a
          routerLink="/recettes/nouvelle"
          class="flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-semibold text-xs sm:text-sm px-3.5 py-2 rounded-md shadow-md shadow-red-600/30 transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <svg
            class="w-4 h-4"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            viewBox="0 0 24 24"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          <span class="sr-only sm:not-sr-only sm:whitespace-nowrap">Créer Recette</span>
        </a>

        @if (session.user(); as user) {
          <a
            routerLink="/compte"
            class="flex items-center p-1 text-sm text-zinc-200 hover:text-white rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <svg
              class="w-5 h-5 xl:hidden"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z"
              />
            </svg>
            <span class="sr-only">Mon compte, {{ user.name }}</span>
            <span aria-hidden="true" class="hidden xl:inline max-w-32 truncate">{{
              user.name
            }}</span>
          </a>
          <button
            type="button"
            (click)="signOut()"
            class="flex items-center whitespace-nowrap p-1 text-sm font-medium text-zinc-300 hover:text-white cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <svg
              class="w-5 h-5 sm:hidden"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9"
              />
            </svg>
            <span class="sr-only sm:not-sr-only sm:whitespace-nowrap">Se déconnecter</span>
          </button>
        } @else if (session.state().status === 'anonymous') {
          <a
            #signInLink
            routerLink="/connexion"
            class="flex items-center whitespace-nowrap p-1 text-sm font-semibold text-white hover:text-zinc-300 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <svg
              class="w-5 h-5 sm:hidden"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z"
              />
            </svg>
            <span class="sr-only sm:not-sr-only sm:whitespace-nowrap">Se connecter</span>
          </a>
        }

        <!-- Profil Netflix avec Dropdown interactif -->
        <div class="relative group">
          <button
            type="button"
            (click)="toggleProfileMenu()"
            class="flex items-center gap-2 cursor-pointer focus:outline-none"
          >
            <div
              class="w-8 h-8 rounded bg-gradient-to-tr border border-white/20 flex items-center justify-center text-white font-bold text-sm shadow transition-transform group-hover:scale-105"
              [class]="profileService.activeProfile().avatarBg"
            >
              {{ profileService.activeProfile().avatarEmoji }}
            </div>
            <svg
              class="hidden sm:block w-3 h-3 text-zinc-400 group-hover:text-white transition-transform duration-200"
              [class.rotate-180]="isProfileMenuOpen()"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
            </svg>
          </button>

          <!-- Menu déroulant profil -->
          @if (isProfileMenuOpen()) {
            <div
              class="absolute right-0 mt-3 w-56 bg-zinc-950/95 border border-zinc-800 rounded-xl shadow-2xl py-2 px-1 z-50 animate-fadeIn backdrop-blur-md"
            >
              <div class="px-3 py-2 border-b border-zinc-800/80">
                <p class="text-[11px] font-bold text-zinc-400 uppercase tracking-wider">
                  Qui cuisine ce soir ?
                </p>
              </div>

              <div class="py-1">
                @for (p of profileService.profiles; track p.id) {
                  <button
                    type="button"
                    (click)="selectProfile(p)"
                    class="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left transition-colors cursor-pointer"
                    [class]="
                      profileService.activeProfile().id === p.id
                        ? 'bg-zinc-800/90 text-white font-bold'
                        : 'hover:bg-zinc-900 text-zinc-300'
                    "
                  >
                    <div
                      class="w-7 h-7 rounded bg-gradient-to-tr flex items-center justify-center text-xs shadow-sm"
                      [class]="p.avatarBg"
                    >
                      {{ p.avatarEmoji }}
                    </div>
                    <div class="flex-1 min-w-0">
                      <p class="text-xs truncate">{{ p.name }}</p>
                      <p class="text-[10px] text-zinc-500 truncate">{{ p.role }}</p>
                    </div>
                    @if (profileService.activeProfile().id === p.id) {
                      <span class="w-1.5 h-1.5 rounded-full bg-red-500"></span>
                    }
                  </button>
                }
              </div>
            </div>
          }
        </div>
      </div>

      @if (session.error() === 'sign-out-failed') {
        <p
          role="alert"
          class="absolute right-4 md:right-12 top-full mt-2 rounded-md bg-red-700 px-3 py-2 text-sm text-white shadow-lg"
        >
          La déconnexion a échoué. Réessayez.
        </p>
      }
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

  protected selectProfile(profile: UserProfile): void {
    this.profileService.selectProfile(profile);
    this.isProfileMenuOpen.set(false);
  }

  protected selectCategory(category: string): void {
    this.recipeService.setActiveCategory(category);
    this.recipeService.setSearchQuery('');
    this.showCatalogue();
  }

  /** Filtres et recherche s'appliquent au catalogue : depuis une autre page, on y retourne. */
  private showCatalogue(): void {
    if (this.router.url.split(/[?#]/)[0] !== '/') void this.router.navigateByUrl('/');
  }
}
