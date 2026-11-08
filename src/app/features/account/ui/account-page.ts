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
import { initialsOf } from '../domain/initials';

@Component({
  selector: 'app-account-page',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="account-title" class="mx-auto max-w-6xl">
      <div class="flex items-center gap-4 border-b border-white/10 pb-8 sm:gap-6">
        @if (member(); as user) {
          <p
            aria-hidden="true"
            class="grid size-16 shrink-0 place-items-center rounded-full bg-linear-to-br from-red-600 to-red-900 text-2xl font-black text-white shadow-lg shadow-red-950/50 ring-1 ring-white/15 sm:size-20 sm:text-3xl"
          >
            {{ user.initials }}
          </p>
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
            @for (section of sections; track section.path) {
              <li class="shrink-0">
                <a
                  [routerLink]="section.path"
                  #tab
                  routerLinkActive="text-white"
                  ariaCurrentWhenActive="page"
                  (isActiveChange)="$event && revealTab(tab)"
                  class="relative flex items-center gap-3 rounded-t-lg px-3 py-3 text-sm font-semibold whitespace-nowrap text-zinc-300 transition-colors after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white motion-reduce:transition-none aria-[current=page]:after:bg-red-600 lg:rounded-lg lg:after:inset-x-auto lg:after:inset-y-2 lg:after:left-0 lg:after:h-auto lg:after:w-1 lg:aria-[current=page]:bg-zinc-800/60"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    class="size-5 shrink-0"
                  >
                    <path [attr.d]="section.icon" />
                  </svg>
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
  protected readonly sections = [
    {
      path: '/compte/informations',
      label: 'Informations',
      icon: 'M15.75 7.5a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.5 20.25a7.5 7.5 0 0 1 15 0',
    },
    {
      path: '/compte/securite',
      label: 'Sécurité',
      icon: 'M12 3 4.5 6v5.25c0 4.6 3.2 8.5 7.5 9.75 4.3-1.25 7.5-5.15 7.5-9.75V6L12 3Zm-3 9 2.25 2.25L15.75 9.75',
    },
    {
      path: '/compte/recettes',
      label: 'Mes recettes',
      icon: 'M12 6.75C10.5 5.5 8.25 4.5 4.5 4.5v13.5c3.75 0 6 1 7.5 2.25m0-13.5c1.5-1.25 3.75-2.25 7.5-2.25v13.5c-3.75 0-6 1-7.5 2.25m0-13.5v13.5',
    },
    {
      path: '/compte/favoris',
      label: 'Mes favoris',
      icon: 'M21 8.25c0-2.49-2.1-4.5-4.69-4.5-1.93 0-3.6 1.12-4.31 2.73-.72-1.61-2.38-2.73-4.31-2.73C5.1 3.75 3 5.76 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12Z',
    },
  ] as const;

  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly tabs = viewChild.required<ElementRef<HTMLElement>>('tabs');

  protected readonly member = computed(() => {
    const user = this.session.user();
    if (user === null) return null;
    return {
      name: user.name,
      initials: initialsOf(user.name),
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
