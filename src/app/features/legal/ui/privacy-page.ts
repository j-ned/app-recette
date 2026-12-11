import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CONTACT_EMAIL, LEGAL_NOTICE_PATH, PUBLISHER_NAME } from '../legal-links';
import { LegalPageLayout } from './legal-page-layout';

@Component({
  selector: 'app-privacy-page',
  imports: [LegalPageLayout, RouterLink],
  template: `
    <app-legal-page-layout heading="Politique de confidentialité" updatedOn="11 décembre 2026">
      <section class="space-y-3">
        <h2>Qui traite vos données</h2>
        <p>
          RecetteFlix est un service gratuit, sans publicité, édité à titre personnel par
          {{ publisherName }}, responsable du traitement des données décrites ici (voir les
          <a [routerLink]="legalNoticePath">mentions légales</a>). Contact :
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a>.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Ce qui est collecté, et pourquoi</h2>
        <ul>
          <li>
            <strong>Votre compte</strong> : nom, adresse email, mot de passe (enregistré haché,
            jamais en clair), photo de profil si vous en ajoutez une. Pour vous identifier et vous
            écrire au sujet de votre compte.
          </li>
          <li>
            <strong>Ce que vous publiez</strong> : recettes, photos, commentaires, votes, favoris,
            groupes et messages. Pour rendre le service que vous utilisez.
          </li>
          <li>
            <strong>Vos sessions</strong> : adresse IP et navigateur de chaque appareil connecté.
            Pour vous montrer vos sessions et protéger votre compte.
          </li>
          <li>
            <strong>Des journaux techniques</strong> et des compteurs de tentatives. Pour
            diagnostiquer les pannes et limiter les abus.
          </li>
        </ul>
        <p>
          Ces traitements reposent sur l’exécution du service que vous demandez en créant un compte,
          et, pour la sécurité et la lutte contre les abus, sur l’intérêt légitime de l’éditeur.
          Aucune donnée n’est vendue, ni utilisée pour de la publicité ou du profilage.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Cookies</h2>
        <p>
          RecetteFlix ne dépose que les cookies de connexion nécessaires pour rester connecté. Il
          n’y a ni cookie publicitaire ni mesure d’audience tierce. Votre profil de cuisine, les
          favoris d’un visiteur sans compte et une invitation en attente restent dans le stockage de
          votre navigateur, sans être envoyés à personne d’autre que RecetteFlix.
        </p>
      </section>

      <section class="space-y-3">
        <h2>Qui y a accès</h2>
        <ul>
          <li>
            <strong>Les personnes que vous choisissez</strong> : une recette est visible de tous,
            d’un groupe ou de vous seul ; un message n’est lu que par vous et votre correspondant.
          </li>
          <li>
            <strong>Cloudflare</strong> : acheminement du trafic vers le site, stockage des photos
            et des sauvegardes chiffrées dans l’Union européenne.
          </li>
          <li>
            <strong>Resend</strong> : envoi des emails du compte (activation, lien de connexion).
          </li>
          <li>
            <strong>Google</strong> : seulement si vous choisissez « Continuer avec Google », pour
            vous identifier.
          </li>
        </ul>
      </section>

      <section class="space-y-3">
        <h2>Combien de temps</h2>
        <ul>
          <li>Messages : un an, puis effacés automatiquement.</li>
          <li>Sessions et liens de connexion : effacés le lendemain de leur expiration.</li>
          <li>Compteurs de tentatives : deux heures.</li>
          <li>
            Compte et contenus : tant que le compte existe ; ils sont effacés avec lui. Les
            sauvegardes chiffrées de la base, gardées pour une durée limitée, disparaissent ensuite
            à leur tour.
          </li>
        </ul>
      </section>

      <section class="space-y-3">
        <h2>Vos droits</h2>
        <p>
          Vous pouvez accéder à vos données, les rectifier, les effacer, vous opposer à un
          traitement, en demander la limitation ou la portabilité. Vous modifiez vos informations
          depuis
          <a routerLink="/compte">Mon compte</a> et supprimez votre compte vous-même depuis
          <a routerLink="/compte/securite">Sécurité du compte</a> ; pour le reste, écrivez à
          <a [href]="'mailto:' + contactEmail">{{ contactEmail }}</a>. Si la réponse ne vous
          satisfait pas, vous pouvez saisir la CNIL (cnil.fr).
        </p>
      </section>
    </app-legal-page-layout>
  `,
})
export default class PrivacyPage {
  protected readonly contactEmail = CONTACT_EMAIL;
  protected readonly publisherName = PUBLISHER_NAME;
  protected readonly legalNoticePath = LEGAL_NOTICE_PATH;
}
