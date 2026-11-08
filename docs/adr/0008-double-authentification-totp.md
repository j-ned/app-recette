# ADR-0008 — Double authentification TOTP

- Statut : proposé (spec 003) — décision 3 à valider par l'utilisateur
- Date : 2026-11-07

## Context

CA7 : activation TOTP par scan ou clé et saisie d'un code, codes de secours affichés une seule
fois, connexion qui demande le second facteur, codes de secours à usage unique, désactivation
après ré-authentification, limites de débit. RecetteFlix ouvre des sessions par trois méthodes :
email + mot de passe, lien magique, Google.

Vérifié dans le plugin `two-factor` de better-auth 1.7.18 :

- tables : colonne `user.twoFactorEnabled` + table `twoFactor` (secret et codes de secours
  chiffrés, compteur d'échecs, verrou) ;
- `enable` renvoie l'URI TOTP et les codes de secours, la 2FA ne devient active qu'après un
  `verify-totp` réussi ;
- 5 essais par défi, verrouillage du compte après 10 échecs consécutifs pendant 15 minutes,
  consommation atomique des codes de secours ;
- le hook qui impose le second facteur ne s'applique **qu'à `/sign-in/email`** : lien magique,
  callback OAuth, connexion sociale par jeton d'identité et vérification d'email ouvrent une
  session sans second facteur ;
- `trustDevice` (30 jours) n'est lu que sur `/sign-in/email` ;
- le limiteur intégré du plugin est inactif chez nous (ADR-0002).

## Decision

1. Plugin `twoFactor({ issuer, allowPasswordless: false })`, TOTP seul (pas d'OTP par email),
   10 codes de secours chiffrés (défauts du plugin). Schéma écrit à la main : `users.two_factor_enabled
boolean NOT NULL DEFAULT false`, table `two_factors` (`user_id` unique, `ON DELETE CASCADE`),
   migration additive `0005_two_factor` appliquée avant le code.
2. 2FA réservée aux comptes qui ont un mot de passe (cf. ADR-0007) ; délier le compte
   `credential` d'un compte 2FA est refusé (409 `TWO_FACTOR_REQUIRES_PASSWORD`) — sinon la 2FA
   deviendrait impossible à désactiver.
3. **Un compte 2FA ne se connecte que par email + mot de passe.** Un hook `hooks.after` maison
   (`server/auth/second-factor-policy.ts`) couvre `/magic-link/verify`, `/callback/:id`,
   `/sign-in/social` et `/verify-email` : si la session nouvellement ouverte appartient à un
   compte 2FA, elle est supprimée, le cookie effacé, et la réponse devient une redirection vers
   `/connexion?error=second_factor_required` (403 JSON pour `/sign-in/social`). La liste des
   chemins est une allow-list : `ctx.context.newSession` est aussi posé par les simples
   réécritures de cookie (`update-user`, `change-password`), qui ne doivent pas être bloquées.
4. Pas d'« appareil de confiance » dans l'interface : chaque connexion demande le code.
5. Débit : bucket `second-factor` 10/min/IP sur les routes de vérification, en plus des gardes
   natives (5 essais par défi, verrou 10 échecs / 15 min) ; routes qui vérifient un mot de
   passe dans le bucket `auth` existant.
6. Codes de secours : affichés une seule fois au front, gardés dans l'état du composant
   d'activation uniquement, jamais persistés côté navigateur.
7. QR code rendu côté front avec `uqr` (zéro dépendance) en SVG par le template, sans
   `innerHTML` ; la clé manuelle est affichée à côté.

## Consequences

- Le second facteur protège réellement le compte : ni l'accès à la boîte mail (lien magique,
  réinitialisation suivie d'une connexion) ni un compte Google ne suffisent.
- Les utilisateurs 2FA perdent le confort du lien magique et de Google ; l'écran de connexion
  l'explique quand la politique les renvoie.
- La politique dépend d'internes de Better Auth (`newSession`, `ctx.path`, effacement du cookie) :
  version épinglée exacte, et un test par méthode de connexion vérifie qu'aucun cookie de
  session n'est posé pour un compte 2FA. Une régression serait silencieuse sans ces tests.
- Rollback du code en deçà de cette décision après activation par des utilisateurs = 2FA non
  appliquée ; à signaler avant tout rollback.
- Authenticator et codes de secours perdus = compte inaccessible jusqu'à la spec 004
  (administration).
- Le nom de marque provisoire figure dans l'`issuer` des authenticators ; un rebranding ne
  renomme pas les entrées déjà enregistrées (sans effet fonctionnel).

## Alternatives considered

- **Rejouer le défi TOTP après lien magique / Google** (forger le cookie signé `two_factor` et
  les enregistrements de tentatives depuis notre hook) : rejeté pour un couplage plus profond
  aux internes du plugin ; ré-ouvrable si le confort du lien magique pour les comptes 2FA
  devient une demande.
- **Laisser lien magique et Google contourner la 2FA** : rejeté — la 2FA ne protégerait que du
  vol du mot de passe, pas de celui de la boîte mail.
- **2FA pour les comptes sans mot de passe** (`allowPasswordless`) : rejeté — l'activation et la
  désactivation ne demanderaient plus aucune preuve.
- **`qrcode`** pour le QR : rejeté — trois dépendances (dont `yargs`, `pngjs`) pour un besoin
  couvert par `uqr`.
