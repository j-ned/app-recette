import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PRIVACY_PATH, TERMS_PATH } from '../legal-links';

@Component({
  selector: 'app-legal-consent-links',
  imports: [RouterLink],
  host: { class: 'flex flex-col gap-1 text-sm' },
  template: `
    <a [routerLink]="termsPath" [class]="linkClass">Lire les conditions générales d’utilisation</a>
    <a [routerLink]="privacyPath" [class]="linkClass">Lire la politique de confidentialité</a>
  `,
})
export class LegalConsentLinks {
  protected readonly termsPath = TERMS_PATH;
  protected readonly privacyPath = PRIVACY_PATH;
  protected readonly linkClass =
    'w-fit text-zinc-200 underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
}
