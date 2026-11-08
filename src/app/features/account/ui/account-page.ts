import { Component, effect, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { SessionStore } from '../../auth/session.store';

@Component({
  selector: 'app-account-page',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  host: { class: 'block px-4 pt-28 pb-20' },
  template: `
    <section aria-labelledby="account-title" class="mx-auto max-w-3xl space-y-8">
      <h1 id="account-title" class="text-3xl font-black tracking-tight text-white">Mon compte</h1>
      <nav aria-label="Rubriques du compte">
        <ul class="flex flex-wrap gap-2">
          @for (section of sections; track section.path) {
            <li>
              <a
                [routerLink]="section.path"
                routerLinkActive="bg-zinc-800 text-white"
                ariaCurrentWhenActive="page"
                class="block rounded-md px-3 py-2 text-sm font-semibold text-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                {{ section.label }}
              </a>
            </li>
          }
        </ul>
      </nav>
      <router-outlet />
    </section>
  `,
})
export default class AccountPage {
  protected readonly sections = [
    { path: '/compte/informations', label: 'Informations' },
    { path: '/compte/securite', label: 'Sécurité' },
    { path: '/compte/recettes', label: 'Mes recettes' },
    { path: '/compte/favoris', label: 'Mes favoris' },
  ] as const;

  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  private readonly leaveWhenSignedOut = effect(() => {
    if (this.session.state().status === 'anonymous') {
      void this.router.navigate(['/connexion'], { queryParams: { returnUrl: '/compte' } });
    }
  });
}
