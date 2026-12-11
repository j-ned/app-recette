import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTACT_EMAIL, PRIVACY_PATH, PUBLISHER_NAME, TERMS_PATH } from '../legal-links';
import { LegalPageLayout } from './legal-page-layout';

@Component({
  selector: 'app-legal-notice-page',
  imports: [LegalPageLayout, RouterLink],
  template: `
    <app-legal-page-layout heading="Mentions légales" updatedOn="11 décembre 2026">
      <section class="space-y-3">
        <h2>Éditeur</h2>
        <p>
          {{ publisherName }}, particulier. RecetteFlix est un service gratuit, sans publicité,
          édité à titre personnel. Contact :
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a>.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Directeur de la publication</h2>
        <p>{{ publisherName }}</p>
      </section>

      <section class="space-y-3">
        <h2>Hébergement</h2>
        <p>
          Le site est hébergé par son éditeur, {{ publisherName }}, sur un serveur personnel.
          Contact : <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a>.
        </p>
        <p>
          Cloudflare, Inc. (101 Townsend Street, San Francisco, CA 94107, États-Unis) achemine le
          trafic vers ce serveur et stocke les photos et les sauvegardes chiffrées dans l’Union
          européenne.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Signaler un contenu</h2>
        <p>
          Un contenu vous semble illicite ? Écrivez à
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a> en indiquant l’adresse de la
          page, le contenu en cause et la raison du signalement.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Propriété intellectuelle</h2>
        <p>
          Les recettes, photos et commentaires appartiennent à leurs auteurs. Le nom, le logo et le
          code de RecetteFlix appartiennent à leur éditeur.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Voir aussi</h2>
        <p>
          Les <a [routerLink]="termsPath">conditions générales d’utilisation</a> et la
          <a [routerLink]="privacyPath">politique de confidentialité</a>.
        </p>
      </section>
    </app-legal-page-layout>
  `,
})
export default class LegalNoticePage {
  protected readonly publisherName = PUBLISHER_NAME;
  protected readonly contactEmail = CONTACT_EMAIL;
  protected readonly termsPath = TERMS_PATH;
  protected readonly privacyPath = PRIVACY_PATH;
}
