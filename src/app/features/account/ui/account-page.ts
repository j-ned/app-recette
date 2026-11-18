import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SessionStore } from '../../auth/session.store';
import { formatMonthYear } from '../domain/format-date';
import { Avatar } from '../../../shared/ui/avatar';
import { Icon } from '../../../shared/ui/icon/icon';
import type { IconName } from '../../../shared/ui/icon/icon-sprite.generated';

type AccountSection = Readonly<{
  path: string;
  label: string;
  icon: IconName;
  activeIcon: IconName;
}>;

const MEMBER_SECTIONS: readonly AccountSection[] = [
  {
    path: '/compte/informations',
    label: 'Informations',
    icon: 'user',
    activeIcon: 'user-fill',
  },
  {
    path: '/compte/securite',
    label: 'Sécurité',
    icon: 'shield-check',
    activeIcon: 'shield-check-fill',
  },
  {
    path: '/compte/recettes',
    label: 'Mes recettes',
    icon: 'book-open',
    activeIcon: 'book-open-fill',
  },
  {
    path: '/compte/favoris',
    label: 'Mes favoris',
    icon: 'heart',
    activeIcon: 'heart-fill',
  },
  {
    path: '/groupes',
    label: 'Mes groupes',
    icon: 'users-three',
    activeIcon: 'users-three-fill',
  },
  {
    path: '/messages',
    label: 'Messages',
    icon: 'chat-circle',
    activeIcon: 'chat-circle-fill',
  },
];

const ADMIN_SECTION: AccountSection = {
  path: '/admin',
  label: 'Administration',
  icon: 'user-gear',
  activeIcon: 'user-gear-fill',
};

@Component({
  selector: 'app-account-page',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, Icon, Avatar],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="account-title" class="mx-auto max-w-6xl">
      <div class="flex items-center gap-4 border-b border-white/10 pb-8 sm:gap-6">
        @if (member(); as user) {
          <app-avatar
            [image]="user.image"
            [name]="user.name"
            [alt]="user.photoAlt"
            class="size-16 text-2xl shadow-lg shadow-red-950/50 ring-1 ring-white/15 sm:size-20 sm:text-3xl"
          />
        }
        <div class="min-w-0">
          <h1
            id="account-title"
            class="text-xs font-bold tracking-[0.2em] text-red-400 uppercase sm:text-sm"
          >
            Mon compte
          </h1>
          @if (member(); as user) {
            <p class="mt-1 truncate text-3xl font-black tracking-tight text-white sm:text-4xl">
              {{ user.name }}
            </p>
            <p class="mt-1 text-sm text-zinc-400">{{ user.since }}</p>
          }
        </div>
      </div>

      <div
        class="mt-6 lg:mt-10 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-start lg:gap-10"
      >
        <nav aria-label="Rubriques du compte" class="-mx-4 sm:-mx-8 lg:sticky lg:top-28 lg:mx-0">
          <ul
            #tabs
            class="flex gap-1 overflow-x-auto border-b border-white/10 px-4 sm:px-8 lg:flex-col lg:overflow-visible lg:border-b-0 lg:px-0"
          >
            @for (section of sections(); track section.path) {
              <li class="shrink-0">
                <a
                  [routerLink]="section.path"
                  #tab
                  #activeLink="routerLinkActive"
                  routerLinkActive="text-white"
                  ariaCurrentWhenActive="page"
                  (isActiveChange)="$event && revealTab(tab)"
                  class="relative flex items-center gap-3 rounded-t-lg px-3 py-3 text-sm font-semibold whitespace-nowrap text-zinc-300 transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white motion-reduce:transition-none aria-[current=page]:after:bg-red-600 lg:rounded-lg lg:after:inset-x-auto lg:after:inset-y-2 lg:after:left-0 lg:after:h-auto lg:after:w-1 lg:aria-[current=page]:bg-zinc-800/60"
                >
                  <app-icon
                    [name]="activeLink.isActive ? section.activeIcon : section.icon"
                    class="size-5"
                  />
                  {{ section.label }}
                </a>
              </li>
            }
          </ul>
        </nav>
        <div class="mt-8 min-w-0 lg:mt-0">
          <router-outlet />
        </div>
      </div>
    </section>
  `,
})
export default class AccountPage {
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly tabs = viewChild.required<ElementRef<HTMLElement>>('tabs');

  protected readonly sections = computed(() =>
    this.session.isAdmin() ? [...MEMBER_SECTIONS, ADMIN_SECTION] : MEMBER_SECTIONS,
  );

  protected readonly member = computed(() => {
    const user = this.session.user();
    if (user === null) return null;
    return {
      name: user.name,
      image: user.image,
      photoAlt: `Photo de profil de ${user.name}`,
      since: `Membre depuis ${formatMonthYear(user.createdAt)}`,
    };
  });

  private readonly leaveWhenSignedOut = effect(() => {
    if (this.session.state().status === 'anonymous') {
      void this.router.navigate(['/connexion'], { queryParams: { returnUrl: '/compte' } });
    }
  });

  /** Sous 1024 px la rubrique active peut être hors de la rangée défilante : on la recentre. */
  protected revealTab(tab: HTMLElement): void {
    afterNextRender(
      () => {
        const row = this.tabs().nativeElement;
        if (row.scrollWidth <= row.clientWidth) return;
        const rowBox = row.getBoundingClientRect();
        const tabBox = tab.getBoundingClientRect();
        row.scrollLeft += tabBox.left + tabBox.width / 2 - (rowBox.left + rowBox.width / 2);
      },
      { injector: this.injector },
    );
  }
}
