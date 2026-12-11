import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTACT_EMAIL, LEGAL_NOTICE_PATH, PRIVACY_PATH } from '../legal-links';
import { LegalPageLayout } from './legal-page-layout';

@Component({
  selector: 'app-terms-page',
  imports: [LegalPageLayout, RouterLink],
  template: `
    <app-legal-page-layout
      heading="Conditions générales d’utilisation"
      updatedOn="11 décembre 2026"
    >
      <section class="space-y-3">
        <h2>Le service</h2>
        <p>
          RecetteFlix permet de publier, d’importer, de noter et de partager des recettes de
          cuisine, seul, en public ou dans des groupes privés, et d’échanger des messages entre
          membres. Le service est gratuit, sans publicité, et édité à titre personnel par un
          particulier, présenté dans les <a [routerLink]="legalNoticePath">mentions légales</a>.
        </p>
        <p>
          Consulter les recettes publiques ne demande pas de compte. Publier, voter, commenter,
          rejoindre un groupe ou envoyer un message en demande un.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Votre compte</h2>
        <ul>
          <li>
            Vous créez un compte par email et mot de passe, par Google ou par lien de connexion.
          </li>
          <li>Les informations données doivent être exactes ; un compte est personnel.</li>
          <li>
            Vous gardez votre mot de passe secret et pouvez activer la vérification en deux étapes.
          </li>
          <li>
            Vous pouvez supprimer votre compte à tout moment depuis la page « Sécurité du compte ».
          </li>
        </ul>
      </section>

      <section class="space-y-3">
        <h2>Vos contenus</h2>
        <p>
          Vous restez propriétaire des recettes, photos, commentaires et messages que vous publiez.
          En les publiant, vous autorisez RecetteFlix à les afficher aux personnes que vous avez
          choisies (tout le monde, un groupe ou vous seul), le temps de leur publication.
        </p>
        <p>
          Vous ne publiez que ce que vous avez le droit de publier : une recette importée d’un autre
          site reste soumise aux droits de son auteur, et une photo doit être la vôtre ou libre de
          droits.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Règles de conduite</h2>
        <p>Sont interdits sur RecetteFlix :</p>
        <ul>
          <li>les contenus illégaux, haineux, violents, à caractère sexuel ou diffamatoires ;</li>
          <li>le harcèlement, l’usurpation d’identité et le spam ;</li>
          <li>la publication de données personnelles d’autrui sans son accord ;</li>
          <li>toute tentative de perturber le service ou d’accéder aux comptes des autres.</li>
        </ul>
      </section>

      <section class="space-y-3">
        <h2>Modération</h2>
        <p>
          Un contenu signalé ou contraire à ces règles peut être masqué, et un compte qui les
          enfreint suspendu, temporairement ou définitivement.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Disponibilité et responsabilité</h2>
        <p>
          Le service est fourni tel quel, sans garantie de disponibilité continue. Les recettes sont
          publiées par leurs auteurs : vérifiez les allergènes, les cuissons et les quantités avant
          de cuisiner. L’éditeur ne répond pas des contenus publiés par les membres, mais retire
          promptement ce qui lui est signalé comme manifestement illicite.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Données personnelles</h2>
        <p>
          Ce que RecetteFlix fait de vos données est décrit dans la
          <a [routerLink]="privacyPath">politique de confidentialité</a>.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Évolution des conditions</h2>
        <p>Ces conditions peuvent évoluer ; la date de mise à jour en tête de page l’indique.</p>
      </section>

      <section class="space-y-3">
        <h2>Contact et droit applicable</h2>
        <p>
          Pour toute question ou tout signalement :
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a>. Ces conditions sont soumises
          au droit français.
        </p>
      </section>
    </app-legal-page-layout>
  `,
})
export default class TermsPage {
  protected readonly contactEmail = CONTACT_EMAIL;
  protected readonly privacyPath = PRIVACY_PATH;
  protected readonly legalNoticePath = LEGAL_NOTICE_PATH;
}
