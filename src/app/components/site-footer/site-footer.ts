import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../features/auth/session.store';
import { LEGAL_NOTICE_PATH, PRIVACY_PATH, TERMS_PATH } from '../../features/legal/legal-links';

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <footer class="border-t border-zinc-900 bg-black/60 py-12 px-4 md:px-12 text-zinc-400 text-xs">
      <div class="max-w-6xl mx-auto space-y-8">
        <p class="flex items-center gap-2">
          <span class="text-red-500 font-black">RECETTEFLIX</span>
          <span aria-hidden="true">•</span>
          <span>L'art de cuisiner comme sur grand écran</span>
        </p>

        <nav aria-label="Plan du site" class="grid grid-cols-2 sm:grid-cols-3 gap-8">
          <div class="space-y-3">
            <h2 class="text-zinc-300 font-semibold uppercase tracking-wider">Recettes</h2>
            <ul class="space-y-2">
              <li><a routerLink="/" [class]="linkClass">Toutes les recettes</a></li>
              <li>
                <a routerLink="/recettes/nouvelle" [class]="linkClass">Proposer une recette</a>
              </li>
            </ul>
          </div>

          @switch (session.state().status) {
            @case ('authenticated') {
              <div class="space-y-3">
                <h2 class="text-zinc-300 font-semibold uppercase tracking-wider">Mon espace</h2>
                <ul class="space-y-2">
                  <li><a routerLink="/compte/recettes" [class]="linkClass">Mes recettes</a></li>
                  <li><a routerLink="/compte/favoris" [class]="linkClass">Mes favoris</a></li>
                  <li><a routerLink="/groupes" [class]="linkClass">Mes groupes</a></li>
                  <li><a routerLink="/messages" [class]="linkClass">Messages</a></li>
                </ul>
              </div>
            }
            @case ('anonymous') {
              <div class="space-y-3">
                <h2 class="text-zinc-300 font-semibold uppercase tracking-wider">Rejoindre</h2>
                <ul class="space-y-2">
                  <li><a routerLink="/connexion" [class]="linkClass">Se connecter</a></li>
                  <li><a routerLink="/inscription" [class]="linkClass">Créer un compte</a></li>
                </ul>
              </div>
            }
          }

          <div class="space-y-3">
            <h2 class="text-zinc-300 font-semibold uppercase tracking-wider">Informations</h2>
            <ul class="space-y-2">
              <li>
                <a [routerLink]="termsPath" [class]="linkClass"
                  >Conditions générales d’utilisation</a
                >
              </li>
              <li>
                <a [routerLink]="privacyPath" [class]="linkClass">Politique de confidentialité</a>
              </li>
              <li>
                <a [routerLink]="legalNoticePath" [class]="linkClass">Mentions légales</a>
              </li>
            </ul>
          </div>
        </nav>

        <p class="pt-4 border-t border-zinc-900">
          © {{ year }} RecetteFlix. Conçu pour les passionnés de cuisine.
        </p>
      </div>
    </footer>
  `,
})
export class SiteFooter {
  protected readonly session = inject(SessionStore);
  protected readonly linkClass =
    'rounded-sm transition-colors hover:text-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500';
  protected readonly year = new Date().getFullYear();
  protected readonly termsPath = TERMS_PATH;
  protected readonly privacyPath = PRIVACY_PATH;
  protected readonly legalNoticePath = LEGAL_NOTICE_PATH;
}
