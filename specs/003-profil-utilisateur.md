# 003 — Espace personnel : profil, sécurité, mes recettes, mes favoris

## Description

### Contexte

RecetteFlix est en production avec l'authentification de la spec 001 (Better Auth : email + mot de
passe vérifié, lien magique, Google ; session en cookie `HttpOnly`), la propriété des recettes
(`owner_id`, `canEdit`) et les favoris par compte (`/api/me/favorites`). Un utilisateur connecté n'a
aujourd'hui **aucun endroit** pour gérer son compte : il ne peut ni changer son mot de passe, ni voir
ses sessions, ni retrouver d'un coup d'œil les recettes qu'il a publiées, ni supprimer son compte.

### Décisions de l'utilisateur (2026-11-07)

- Un **espace personnel** par utilisateur connecté, avec : ses informations, la **sécurité complète**,
  **ses recettes** publiées et **ses favoris**.
- Sécurité : **mot de passe et sessions**, **comptes liés**, **changement d'email et suppression du
  compte (RGPD)**, **double authentification TOTP** (avec codes de secours).
- Trois specs séparées : 003 (ce document), 004 (admin), 005 (analytics). Rien ici ne concerne
  l'administration ni les statistiques.

### Parcours utilisateur

1. Connecté, il ouvre son espace depuis la navbar (son nom / avatar).
2. Il voit ses informations (nom, email, date d'inscription) et peut modifier son nom.
3. Onglet **Sécurité** : il change son mot de passe, voit ses sessions (appareil, dernière activité,
   session courante signalée) et déconnecte les autres, lie ou délie Google, change son email,
   active ou désactive la double authentification, supprime son compte.
4. Onglet **Mes recettes** : la liste de ce qu'il a publié, avec accès au détail, à la modification
   et à la suppression.
5. Onglet **Mes favoris** : « Ma Liste », avec retrait direct.
6. Un visiteur qui ouvre l'espace est envoyé vers la connexion, puis revient à son espace.

### Critères d'acceptation

- **CA1** — Route d'espace personnel réservée aux sessions (garde existante `requireSession`,
  `returnUrl` conservé) ; lien depuis la navbar.
- **CA2** — Informations : nom modifiable (mêmes règles que l'inscription : 1–60 caractères, sans
  caractère de contrôle ni URL, validées au serveur), email et date d'inscription en lecture.
- **CA3** — Mot de passe : changement exigeant le mot de passe actuel, nouveau ≥ 12 caractères ;
  option de déconnecter les autres sessions ; un compte créé uniquement par Google ou lien magique
  peut **définir** un mot de passe (pas le changer sans en avoir un).
- **CA4** — Sessions : liste des sessions actives du compte (type d'appareil/navigateur, dernière
  activité, session courante marquée) ; révoquer une session précise ou toutes les autres ; **jamais**
  d'exposition du jeton de session (contrat de la spec 001).
- **CA5** — Comptes liés : voir les méthodes de connexion (mot de passe, Google) ; lier Google ;
  délier une méthode **refusé s'il n'en reste aucune autre** (pas de compte inaccessible).
- **CA6** — Changement d'email : la nouvelle adresse doit être vérifiée par un lien envoyé à la
  **nouvelle** adresse ; l'ancienne reçoit une notification ; tant que ce n'est pas vérifié,
  l'ancienne reste active ; pas d'oracle d'existence de compte ; limites d'envoi existantes appliquées.
- **CA7** — Double authentification (TOTP) : activation par scan/clé + saisie d'un code valide,
  affichage **une seule fois** des codes de secours, connexion qui demande le second facteur, usage
  d'un code de secours (à usage unique), désactivation exigeant une ré-authentification ; limites de
  débit sur la vérification des codes.
- **CA8** — Suppression du compte : confirmation explicite (ré-authentification ou lien par email),
  effacement des données personnelles (compte, sessions, comptes liés, favoris) ; sort des **recettes
  publiées** décidé explicitement (voir points ouverts) ; déconnexion immédiate ; action
  irréversible annoncée comme telle.
- **CA9** — Mes recettes : uniquement les recettes dont l'utilisateur est l'auteur, paginées ou
  bornées ; liens modifier/supprimer conformes à `canEdit` ; état vide avec action « Créer ma
  première recette ».
- **CA10** — Mes favoris : la liste du compte (`FavoritesStore`), retrait direct, état vide.
- **CA11** — Toute action sensible (mot de passe, email, 2FA, suppression, révocation de sessions) :
  CSRF/origine, limite de débit, journalisation serveur sans donnée personnelle, messages d'erreur
  accessibles ; aucune donnée d'un autre utilisateur n'est lisible (autorisation par ressource).
- **CA12** — Accessibilité WCAG 2.2 AA (onglets accessibles, focus géré, `autocomplete` corrects,
  axe sans violation), 375 et 1024 px.

### Hors périmètre

- Administration des comptes et statistiques (specs 004 et 005).
- Photo de profil téléversée (pas de stockage de fichiers à ce jour).
- Clés d'accès (passkeys / WebAuthn).

### Points ouverts (l'architecte propose, l'utilisateur tranche)

- **Recettes d'un compte supprimé** : la clé `recipes.owner_id` est aujourd'hui en
  `ON DELETE CASCADE` (supprimer un compte supprime ses recettes). Garder ce comportement, ou
  conserver les recettes en les rendant « sans auteur » (lecture seule, comme les démos) ?
- **Ré-authentification** pour les actions sensibles : mot de passe actuel, code 2FA, ou lien par
  email (comptes sans mot de passe) — quelle règle ?
- **Emplacement** : une route `/profil` avec sous-routes par onglet, ou une page unique à onglets ?

## Plan technique

> Décisions structurantes : cf. ADR-0007 (ré-authentification des actions sensibles), ADR-0008
> (double authentification TOTP), ADR-0009 (suppression de compte et sort des recettes). Les
> ADR-0001 à 0006 s'appliquent sans changement, sauf ADR-0002 (liste des chemins limités étendue,
> § 5) et, si l'utilisateur retient la variante « recettes conservées », la décision 5 d'ADR-0004
> (remplacée par ADR-0009).
> Traces : pas de `CLAUDE.md` à la racine du dépôt (doctrine globale + profil appliqués seuls).
> Chaque décision marquée **[à valider]** est une proposition de l'architecte ; le plan est écrit
> pour la proposition, la variante est chiffrée à côté.

### 0. Ce qui a été vérifié (et où)

Lu dans `node_modules/better-auth` **1.7.18** (version épinglée du dépôt). Chemins relatifs à
`node_modules/better-auth/dist/` sauf mention.

| Point                       | Constat                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Source                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `update-user`               | `POST /update-user`, `sessionMiddleware`, corps `z.record(string, any)` ; refuse `email` (400 `EMAIL_CAN_NOT_BE_UPDATED`) ; accepte `name` **et `image` sans aucune validation** (+ champs additionnels) ; réécrit le cookie de session                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `api/routes/update-user.mjs` l. 13-73                                                                                                        |
| `change-password`           | `POST /change-password { newPassword, currentPassword, revokeOtherSessions? }`, `sensitiveSessionMiddleware` ; longueur min/max contrôlée ; sans compte `credential` à mot de passe → 400 `CREDENTIAL_ACCOUNT_NOT_FOUND` ; mauvais mot de passe → 400 `INVALID_PASSWORD` ; `revokeOtherSessions` supprime **toutes** les sessions puis en recrée une (cookie reposé) et renvoie `{ token, user }`                                                                                                                                                                                                                                                                                                      | `update-user.mjs` l. 74-200                                                                                                                  |
| `set-password`              | **`createAuthEndpoint.serverOnly`** : **aucune route HTTP**, appelable seulement par `auth.api.setPassword({ headers, body: { newPassword } })` ; `sensitiveSessionMiddleware` (pas de contrôle de fraîcheur) ; crée le compte `credential` s'il manque ; 400 `PASSWORD_ALREADY_SET` si un mot de passe existe                                                                                                                                                                                                                                                                                                                                                                                         | `update-user.mjs` l. 201-224                                                                                                                 |
| `list-sessions`             | `GET /list-sessions`, **`freshSessionMiddleware`** (403 `SESSION_NOT_FRESH` si la session a plus de `freshAge`) ; renvoie les sessions actives **avec leur `token`** (déjà retiré par `stripSessionToken`, spec 001)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `api/routes/session.mjs` l. 331-368                                                                                                          |
| `revoke-session`            | `POST /revoke-session { token }` : exige le **jeton** de la session visée (que le front n'a jamais, par contrat) ; supprime seulement si elle appartient à l'appelant, renvoie `{ status: true }` dans tous les cas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `session.mjs` l. 372-400                                                                                                                     |
| `revoke-other-sessions`     | `POST /revoke-other-sessions`, sans corps, `sensitiveSessionMiddleware`, garde la session courante                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `session.mjs` l. 445-478                                                                                                                     |
| `freshAge`                  | `session.freshAge` (s), défaut **86 400** ; « fraîche » = `now − session.createdAt < freshAge` (la création, pas la dernière activité) ; `0` désactive le contrôle. Consommé par `list-sessions`, `unlink-account` (403 `SESSION_NOT_FRESH`) et `delete-user` sans mot de passe (400 `SESSION_EXPIRED`) — nulle part ailleurs                                                                                                                                                                                                                                                                                                                                                                          | `context/create-context.mjs` l. 149 ; `session.mjs` l. 331-343 ; `update-user.mjs` (delete-user)                                             |
| `list-accounts`             | `GET /list-accounts`, `sessionMiddleware` → `[{ id, providerId, accountId, userId, scopes, createdAt, updatedAt }]` ; un compte `credential` porte le mot de passe ; **un compte créé par lien magique n'a aucune ligne `account`**                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `api/routes/account.mjs` l. 24-77 ; `plugins/magic-link/index.mjs` l. 174-185                                                                |
| `link-social`               | `POST /link-social { provider, callbackURL?, errorCallbackURL?, disableRedirect? }`, `sensitiveSessionMiddleware`, renvoie `{ url, redirect }` ; au retour (`/callback/:id`), refus si l'email Google ≠ email du compte (`email_does_not_match`, sauf `allowDifferentEmails`) ou si le compte Google est lié ailleurs (`account_already_linked_to_different_user`) ; erreurs renvoyées en `?error=` sur `errorCallbackURL`                                                                                                                                                                                                                                                                             | `account.mjs` l. 78-267 ; `api/routes/callback.mjs` l. 116-124 ; `oauth2/link-account.mjs` l. 69-73 ; `oauth2/errors.mjs`                    |
| `unlink-account`            | `POST /unlink-account { accountId }` (id de **ligne** `account`), **`freshSessionMiddleware`** ; refus 400 `FAILED_TO_UNLINK_LAST_ACCOUNT` **seulement si le compte n'a qu'une ligne `account`** (sauf `allowUnlinkingAll`) ; id inconnu ou d'un autre utilisateur → 400 `ACCOUNT_NOT_FOUND`                                                                                                                                                                                                                                                                                                                                                                                                           | `account.mjs` l. 268-283                                                                                                                     |
| `change-email`              | `POST /change-email { newEmail, callbackURL? }`, `sensitiveSessionMiddleware`, désactivé par défaut (`user.changeEmail.enabled`) ; adresse déjà prise → **200 `{ status: true }` sans envoi** (pas d'oracle) ; même adresse → 400. Utilisateur vérifié **avec** `sendChangeEmailConfirmation` : lien de **confirmation à l'ancienne adresse** (`requestType: change-email-confirmation`), dont l'ouverture envoie la **vérification à la nouvelle** (`sendVerificationEmail`), dont l'ouverture change l'email (`emailVerified` conservé). **Sans** ce callback : vérification directe à la nouvelle adresse, l'ancienne n'est **jamais** prévenue. L'email ne change qu'à l'ouverture du dernier lien | `update-user.mjs` l. 378-520 ; `api/routes/email-verification.mjs` l. 183-238 ; `@better-auth/core/dist/types/init-options.d.mts` l. 887-909 |
| `delete-user`               | `POST /delete-user { password?, token?, callbackURL? }`, `sensitiveSessionMiddleware`, désactivé par défaut (404) ; `password` fourni → vérifié (400 `INVALID_PASSWORD` / `CREDENTIAL_ACCOUNT_NOT_FOUND`) ; **si `sendDeleteAccountVerification` est configuré, un email est envoyé dans tous les cas** (même mot de passe fourni) et la suppression se fait sur `GET /delete-user/callback`, **qui exige une session du même utilisateur dans le navigateur qui ouvre le lien** ; sinon, sans mot de passe → contrôle `freshAge` (400 `SESSION_EXPIRED`) ; puis `beforeDelete(user)` → `internalAdapter.deleteUser` (sessions, **comptes liés**, utilisateur) → cookie effacé → `afterDelete`         | `update-user.mjs` l. 225-376 ; `db/internal-adapter.mjs` l. 257-270                                                                          |
| Plugin `twoFactor`          | `better-auth/plugins/two-factor` ; schéma : `user.twoFactorEnabled` (boolean, défaut `false`) + table `twoFactor { secret, backupCodes, userId → user, verified (défaut true), failedVerificationCount (défaut 0), lockedUntil }`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `plugins/two-factor/schema.mjs`                                                                                                              |
| 2FA — activation            | `POST /two-factor/enable { password, issuer? }` (mot de passe **obligatoire** sauf `allowPasswordless`) → `{ totpURI, backupCodes }` **avant** vérification, ligne `verified: false` ; `POST /two-factor/verify-totp { code }` avec session → passe `verified`, `twoFactorEnabled: true`, **remplace la session** (nouveau cookie) ; secret et codes de secours **chiffrés** (`storeBackupCodes: 'encrypted'` par défaut)                                                                                                                                                                                                                                                                              | `two-factor/index.mjs` l. 104-224 ; `totp/index.mjs` l. 137-192                                                                              |
| 2FA — désactivation / codes | `POST /two-factor/disable { password }` (`sensitiveSessionMiddleware`) → efface la ligne, remplace la session, révoque l'appareil de confiance ; `POST /two-factor/generate-backup-codes { password }` → nouveaux codes ; `view-backup-codes` et `totp/generate` sont **serverOnly**                                                                                                                                                                                                                                                                                                                                                                                                                   | `two-factor/index.mjs` l. 226-286 ; `backup-codes/index.mjs` l. 256-347                                                                      |
| 2FA — connexion             | hook _after_ du plugin **limité à `/sign-in/email`** (et username / phone-number, absents ici) : session supprimée, cookie signé `two_factor` (10 min) posé, réponse 200 `{ twoFactorRedirect: true, twoFactorMethods: ['totp'] }`. **`/magic-link/verify`, `/callback/:id`, `/sign-in/social` (jeton d'identité) et `/verify-email` créent une session sans second facteur**                                                                                                                                                                                                                                                                                                                          | `two-factor/index.mjs` l. 21, 99-104, 290-357                                                                                                |
| 2FA — vérification          | `POST /two-factor/verify-totp { code, trustDevice? }` et `/verify-backup-code { code, trustDevice? }` : 5 essais par défi (puis défi brûlé, 400 `TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE`), verrouillage du compte après **10 échecs consécutifs pendant 15 min** (429 `ACCOUNT_TEMPORARILY_LOCKED`, atomique via `incrementOne`) ; code de secours consommé atomiquement (usage unique) ; succès → session + réponse `{ token, user }` (jeton retiré par `stripSessionToken`) ; `trustDevice` pose un cookie de 30 jours **lu uniquement sur `/sign-in/email`**                                                                                                                                            | `two-factor/verify-two-factor.mjs` ; `totp/index.mjs` ; `backup-codes/index.mjs` l. 193-247                                                  |
| 2FA — limiteur intégré      | règle `/two-factor/*` 3 / 10 s, **inactive** chez nous (`rateLimit.enabled: false`, ADR-0002)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `two-factor/index.mjs` l. 382-389                                                                                                            |
| Hooks                       | `hooks.after` de la config s'exécute **aussi quand l'endpoint lève** (redirection comprise) ; `ctx.context.newSession` est posé par tout `setSessionCookie` (connexion **et** simple réécriture de cookie : `update-user`, `change-password`…)                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `api/dispatch.mjs` l. 116-171, 237-249 ; `cookies/index.mjs` l. 182                                                                          |
| Exports utiles              | `createAuthMiddleware`, `APIError` (`better-auth/api`) ; `deleteSessionCookie` (`better-auth/cookies`) ; `auth.$context` (contexte avec `internalAdapter.listSessions`, `deleteSession`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `api/index.mjs` l. 226 ; `cookies/index.mjs` l. 355 ; `auth/base.mjs` l. 55-60                                                               |
| Codes d'erreur cœur         | `INVALID_PASSWORD`, `CREDENTIAL_ACCOUNT_NOT_FOUND`, `SESSION_EXPIRED`, `SESSION_NOT_FRESH`, `FAILED_TO_UNLINK_LAST_ACCOUNT`, `PASSWORD_ALREADY_SET`, `EMAIL_CAN_NOT_BE_UPDATED`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `@better-auth/core/dist/error/codes.mjs`                                                                                                     |
| QR code                     | `uqr@0.1.3` (MIT, **zéro dépendance**, ESM, `sideEffects: false`) : `encode(text, { ecc?, border? })` → `{ size, data: boolean[][] }` — rendu fait par nous en SVG Angular, sans `innerHTML`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | tarball `uqr@0.1.3`, `dist/index.d.mts` l. 60-83, 127                                                                                        |
| Signal Forms                | `validateStandardSchema` exporté par `@angular/forms/signals` (Zod 4 est un Standard Schema) → le même schéma Zod valide le nom côté front et côté API                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `@angular/forms/types/_structure-chunk.d.ts`                                                                                                 |

**Non vérifié** (premiers tests rouges de `qa`, tranche indiquée) : valeur exacte de `ctx.path`
pour le callback OAuth dans un hook (`/callback/:id` attendu, T8) ; acceptation par le contrôle
de schéma de l'adaptateur Drizzle d'une colonne `NOT NULL DEFAULT` pour un champ
`required: false` (T8) ; support de `incrementOne` par `memoryAdapter` (T8) ; `user.createdAt`
présent dans `GET /get-session` (T1).

### 1. Architecture

```mermaid
flowchart LR
  subgraph Front
    NAV[navbar : lien Mon compte] --> AP["/compte (AccountPage, requireSession)"]
    AP --> INF["informations"] & SEC["securite"] & MR["recettes"] & MF["favoris"]
    SEC --> FAC[AccountSecurityFacade] --> SG[SecurityGateway] & TG[TwoFactorGateway]
    INF & SEC & MR --> AG[AccountGateway]
    MF --> FS[FavoritesStore] & RS[RecipeService]
    SFP["/connexion/second-facteur"] --> AUG[AuthGateway]
  end
  subgraph API
    AR["/api/auth/* (authRoutes : limites, validation, gardes, journal)"] --> BA[Better Auth + twoFactor + hook secondFactorPolicy]
    ME["/api/me/sessions · /api/me/password · /api/me/recipes"] --> PORT[AuthService · RecipeStore]
  end
  AG & SG & TG & AUG --> AR
  AG & SG --> ME
  BA -- beforeDelete --> ER[eraseAccountData : RecipeStore · FavoriteStore]
```

- **Serveur — Better Auth là où il suffit, routes maison là où son contrat ne tient pas.**
  Restent des routes Better Auth (montées par `authRoutes`, protégées en amont) : `update-user`,
  `change-password`, `revoke-other-sessions`, `list-accounts`, `link-social`, `unlink-account`,
  `change-email`, `delete-user`, `two-factor/*`. Deviennent des routes maison sous `/api/me`
  (`server/account/account-routes.ts`) : **sessions** (Better Auth exige le jeton pour révoquer
  une session précise et une session « fraîche » pour lister — incompatible avec CA4),
  **définition du mot de passe** (`set-password` n'est pas exposé en HTTP) et **mes recettes**.
  Toutes passent par le port `AuthService` étendu (aucun import `better-auth` hors
  `server/auth/**`).
- **Politique du second facteur** (ADR-0008) : un hook `hooks.after` maison
  (`server/auth/second-factor-policy.ts`) refuse toute session ouverte **sans mot de passe**
  (`/magic-link/verify`, `/callback/:id`, `/sign-in/social`, `/verify-email`) pour un compte dont
  la 2FA est active : session supprimée, cookie effacé, redirection
  `/connexion?error=second_factor_required` (JSON 403 pour `/sign-in/social`). Seul
  `/sign-in/email` ouvre alors une session, et le plugin y impose le TOTP.
- **Gardes en amont de Better Auth** (`auth-routes.ts`, même style que `validSignUpName`) :
  `/update-user` n'admet que `application/json` strict `{ name }` (schéma partagé) ;
  `/unlink-account` refuse de délier le compte `credential` tant que la 2FA est active (sinon
  2FA indésactivable) ; journal de sécurité sur les chemins sensibles (§ 5).
- **Suppression** (ADR-0009) : `user.deleteUser.beforeDelete` appelle `eraseAccountData(userId)`
  (ports `RecipeStore` + `FavoriteStore`), puis Better Auth supprime sessions, comptes liés,
  utilisateur ; les clés étrangères `ON DELETE CASCADE` restent la défense en profondeur en
  Postgres.
- **Front — `features/account/**`** (nom distinct du `ProfileService` décoratif existant).
  `AccountPage` (route `/compte`, garde `requireSession`) porte `h1` + navigation par liens
  (`<nav aria-label="Rubriques du compte">`, `aria-current="page"`) + `<router-outlet>` ; une
  sous-route par rubrique (point ouvert 3).
- **Landmarks (ownership unique, inchangé)** : le shell `App` possède `banner`/`main`/
  `contentinfo`. `AccountPage` : racine `<section aria-labelledby>` + `h1` + `<nav>` ; pages
  enfants : `<section aria-labelledby>` + `h2`, **aucun** `<main>`/`<header>`/`<footer>`.
- **Frontière presenter / view-model et décomposition (écran Sécurité, view-heavy)** : la page
  `SecurityPage` ne fait qu'assembler des **sous-composants** listés au § 2 (`PasswordSection`,
  `SessionsSection`, `LinkedAccountsSection`, `EmailSection`, `TwoFactorSection` +
  `TwoFactorWizard` / `TotpQrCode` / `BackupCodes`, `DeleteAccountSection`, `ReauthPanel`). Toute
  dérivation non triviale sort en **fonctions pures** de `features/account/domain/**` (pattern
  établi en 001 : `sign-in-failure.ts`, `return-url.ts`) : libellé d'appareil, ordre des
  sessions, méthodes de connexion et droit de délier, machine d'états d'activation 2FA, matrice
  QR, correspondance erreur → message/ré-auth, format de date. Pas de presenter de classe : chaque
  section n'a qu'une dérivation, consommée en `computed`.

### 2. Fichiers à créer / modifier

**Partagé (`src/app/core/models`)**

| Fichier                        | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user-name.model.ts` (nouveau) | `UserNameSchema` (1–60, trim, sans `\p{Cc}`, sans URL) — **déplacé** depuis `SignUpNameSchema` de `server/auth/auth-routes.ts` ; consommé par l'inscription, `update-user` et le formulaire Informations                                                                                                                                                                                                                                                                                                        |
| `account.model.ts` (nouveau)   | `UpdateUserSchema = z.strictObject({ name: UserNameSchema })` ; `SetPasswordSchema` (`newPassword` 12–128) ; `DeviceSessionSchema` (`id`, `current`, `userAgent` nullable, `createdAt`, `updatedAt`, `expiresAt`) + liste ; `LinkedAccountSchema` (`id`, `providerId`, `createdAt` — clés BA en trop éliminées) ; `MyRecipesResponseSchema` (`{ recipes: RecipeSchema[], hasMore }`) ; `TwoFactorEnableResponseSchema` (`totpURI` préfixé `otpauth://totp/`, `backupCodes` 1..20) ; `BackupCodesResponseSchema` |
| `session.model.ts` (mod.)      | `SessionUserSchema` + `createdAt` (ISO), `twoFactorEnabled` (boolean) ; `SignInResponseSchema` = union `{ twoFactorRedirect: true }` \| réponse de connexion                                                                                                                                                                                                                                                                                                                                                    |

**Serveur**

| Fichier                                                                            | Rôle                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/auth/auth-service.ts` (mod.)                                               | port étendu : `listSessions(headers)`, `revokeSession(headers, sessionId)` → `'revoked' \| 'not-found' \| 'current'`, `setPassword(headers, newPassword)` → `'set' \| 'already-set' \| 'reauth-required'`, `credentialGuard(headers)` → `{ twoFactorEnabled, credentialAccountId }` ; types `DeviceSession`                                                                            |
| `server/auth/auth.ts` (mod.)                                                       | `session.freshAge: 600` ; `user.changeEmail { enabled, sendChangeEmailConfirmation }` ; `user.deleteUser { enabled, beforeDelete }` ; plugin `twoFactor({ issuer, allowPasswordless: false })` ; `hooks.after: secondFactorPolicy` ; schéma Drizzle/mémoire + `twoFactor` ; option `eraseAccountData` ; implémentation des nouvelles méthodes du port via `auth.api` / `auth.$context` |
| `server/auth/second-factor-policy.ts` (nouveau)                                    | hook `after` (ADR-0008) + liste exportée des chemins couverts                                                                                                                                                                                                                                                                                                                          |
| `server/auth/auth-routes.ts` (mod.)                                                | `validSignUpName` généralisé en `jsonBodyMatching(schema)` (415/400) réutilisé par `/sign-up/email` et `/update-user` ; nouvelles limites (§ 5) ; garde `/unlink-account` ; journal                                                                                                                                                                                                    |
| `server/auth/email-templates.ts` (mod.)                                            | `emailChangeConfirmationEmail({ url })` (ancienne adresse, **sans** la nouvelle adresse en clair — texte choisi par un tiers potentiel) ; `verificationEmail` reformulé neutre (sert aussi à la nouvelle adresse)                                                                                                                                                                      |
| `server/account/account-routes.ts` (nouveau)                                       | `GET /api/me/sessions`, `DELETE /api/me/sessions/:id` (204 / 404 / 409 `CURRENT_SESSION`), `POST /api/me/password` (204 / 400 `PASSWORD_ALREADY_SET` / 403 `REAUTH_REQUIRED`), `GET /api/me/recipes`                                                                                                                                                                                   |
| `server/account/account-erasure.ts` (nouveau)                                      | `eraseAccountData({ recipes, favorites })` → `(userId) => Promise<void>` (idempotent)                                                                                                                                                                                                                                                                                                  |
| `server/security-log.ts` (nouveau)                                                 | port `SecurityLog { record(event) }`, `SecurityEvent` (union : `action`, `outcome`, `userId?`) ; impl `console.info` JSON ; impl enregistreur pour les tests                                                                                                                                                                                                                           |
| `server/problem.ts` (mod.)                                                         | `Problem.code?` (lu par `toAppError`, déjà prévu côté front)                                                                                                                                                                                                                                                                                                                           |
| `server/store.ts`, `server/db/drizzle-store.ts` (mod.)                             | `listOwnedBy(ownerId: UserId, limit)` (tri `created_at desc`, borne +1 pour `hasMore`) ; `deleteAllOwnedBy(ownerId)` (ou `releaseAllOwnedBy` — variante ADR-0009)                                                                                                                                                                                                                      |
| `server/favorites/favorite-store.ts`, `server/db/drizzle-favorite-store.ts` (mod.) | `clear(userId)`                                                                                                                                                                                                                                                                                                                                                                        |
| `server/db/schema.ts` (mod.)                                                       | `users.twoFactorEnabled` ; table `twoFactors`                                                                                                                                                                                                                                                                                                                                          |
| `server/db/migrations/0005_two_factor.sql` (généré, relu)                          | expand pur (§ 3)                                                                                                                                                                                                                                                                                                                                                                       |
| `server/app.ts`, `server/compose.ts` (mod.)                                        | `AppDeps.securityLog` ; montage `app.route('/api/me', accountRoutes(...))` ; `createAuth({ eraseAccountData })`                                                                                                                                                                                                                                                                        |
| `server/testing/totp.ts` (nouveau, tests)                                          | code TOTP RFC 6238 par `node:crypto` (base32 + HMAC-SHA1) — oracle **indépendant** de Better Auth, validé sur les vecteurs de la RFC                                                                                                                                                                                                                                                   |
| specs                                                                              | `auth.spec.ts`, `auth-routes.spec.ts`, `app.spec.ts`, `store.spec.ts`, `favorite-store.spec.ts`, `migrations.spec.ts`, `email-templates.spec.ts` (mod.) ; `account/*.spec.ts`, `second-factor-policy.spec.ts`, `security-log.spec.ts` (nouveaux)                                                                                                                                       |

**Front**

| Fichier                                                                                                                                                                                                                                                   | Rôle                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/app.routes.ts` (mod.)                                                                                                                                                                                                                            | `compte` (lazy, `requireSession`, enfants lazy `informations` / `securite` / `recettes` / `favoris`, `''` → `informations`) ; `connexion/second-facteur` (lazy, `requireAnonymous`)                        |
| `src/app/components/navbar/navbar.ts` (mod.)                                                                                                                                                                                                              | le nom affiché devient un lien `routerLink="/compte"` (nom accessible « Mon compte, <nom> »)                                                                                                               |
| `features/account/domain/account.gateway.ts`                                                                                                                                                                                                              | port `AccountGateway` : `updateName`, `changeEmail`, `deleteAccount`, `myRecipes`                                                                                                                          |
| `features/account/domain/security.gateway.ts`                                                                                                                                                                                                             | port `SecurityGateway` : `changePassword`, `setPassword`, `linkedAccounts`, `googleLinkUrl`, `unlink`, `deviceSessions`, `revokeSession`, `revokeOtherSessions`                                            |
| `features/account/domain/two-factor.gateway.ts`                                                                                                                                                                                                           | port `TwoFactorGateway` : `enable(password)`, `confirm(code)`, `disable(password)`, `regenerateBackupCodes(password)`                                                                                      |
| `features/account/infra/http-account.gateway.ts`, `http-security.gateway.ts`, `http-two-factor.gateway.ts`                                                                                                                                                | implémentations `HttpClient` + Zod en sortie                                                                                                                                                               |
| `features/account/domain/security-failure.ts`                                                                                                                                                                                                             | `securityFailure(AppError, action)` → `{ message, needsReauth }` (codes du § 0 + `REAUTH_REQUIRED`, `CURRENT_SESSION`, `TWO_FACTOR_REQUIRES_PASSWORD`, `?error=` de liaison Google)                        |
| `features/account/domain/device-label.ts`                                                                                                                                                                                                                 | `describeDevice(userAgent \| null)` → `{ device: 'mobile' \| 'tablette' \| 'ordinateur' \| 'inconnu', browser, os }`                                                                                       |
| `features/account/domain/device-sessions.ts`                                                                                                                                                                                                              | `orderSessions(sessions)` : courante d'abord puis `updatedAt` décroissant                                                                                                                                  |
| `features/account/domain/login-methods.ts`                                                                                                                                                                                                                | `loginMethods(accounts, { twoFactorEnabled })` → lignes (mot de passe, Google, lien magique toujours présent) avec `canUnlink` + raison                                                                    |
| `features/account/domain/two-factor-setup.ts`                                                                                                                                                                                                             | machine d'états d'activation (union discriminée `idle → awaiting-password → scanning(uri, codes) → confirming → showing-codes(codes) → done`) + transitions pures                                          |
| `features/account/domain/totp-uri.ts`                                                                                                                                                                                                                     | `manualKeyOf(totpURI)` (paramètre `secret`, groupé par 4) ; `qrModules(totpURI)` (via `uqr.encode`, `ecc: 'M'`)                                                                                            |
| `features/account/domain/format-date.ts`                                                                                                                                                                                                                  | `formatLongDate(iso)` (`Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' })`) — aucun précédent de formatage de date dans le dépôt                                               |
| `features/account/account-security.facade.ts`                                                                                                                                                                                                             | `AccountSecurityFacade` (§ 5)                                                                                                                                                                              |
| `features/account/ui/account-page.ts`                                                                                                                                                                                                                     | `/compte` : `h1`, navigation, outlet, sortie si la session devient anonyme                                                                                                                                 |
| `features/account/ui/profile-info-page.ts`                                                                                                                                                                                                                | `/compte/informations` : nom (Signal Forms + `validateStandardSchema(UserNameSchema)`), email, date d'inscription                                                                                          |
| `features/account/ui/security-page.ts`                                                                                                                                                                                                                    | `/compte/securite` : assemble les sections, fournit la facade                                                                                                                                              |
| `features/account/ui/password-section.ts`, `sessions-section.ts`, `linked-accounts-section.ts`, `email-section.ts`, `two-factor-section.ts`, `two-factor-wizard.ts`, `totp-qr-code.ts`, `backup-codes.ts`, `delete-account-section.ts`, `reauth-panel.ts` | sous-composants (un par rubrique ; `totp-qr-code` et `backup-codes` purement présentationnels)                                                                                                             |
| `features/account/ui/my-recipes-page.ts`                                                                                                                                                                                                                  | `/compte/recettes`                                                                                                                                                                                         |
| `features/account/ui/my-favorites-page.ts`                                                                                                                                                                                                                | `/compte/favoris`                                                                                                                                                                                          |
| `features/auth/domain/auth.gateway.ts`, `infra/http-auth.gateway.ts` (mod.)                                                                                                                                                                               | `signInWithEmail` → `Observable<SignInOutcome>` (`signed-in` \| `second-factor`) ; `verifyTotp(code)`, `verifyBackupCode(code)` ; `GoogleAuthorizationSchema` exporté (réutilisé par `googleLinkUrl`)      |
| `features/auth/ui/sign-in-page.ts` (mod.)                                                                                                                                                                                                                 | issue `second-factor` → `/connexion/second-facteur?returnUrl=…`                                                                                                                                            |
| `features/auth/ui/second-factor-page.ts` (nouveau)                                                                                                                                                                                                        | saisie TOTP / code de secours, sur `AuthCard`                                                                                                                                                              |
| `features/auth/domain/sign-in-failure.ts` (mod.)                                                                                                                                                                                                          | code de retour `second_factor_required`                                                                                                                                                                    |
| `features/auth/testing/session-body.builder.ts` (mod.)                                                                                                                                                                                                    | `createdAt`, `twoFactorEnabled`                                                                                                                                                                            |
| `src/app/core/http/app-error.ts`, `http-problem.ts` (mod.)                                                                                                                                                                                                | `AppError` + `{ kind: 'conflict'; code? }`, 409 mappé (aujourd'hui `server`) ; les `switch` exhaustifs existants (`authErrorMessage`, `failure-message.ts`) cassent au compilateur et reçoivent la branche |
| `src/app/core/services/recipe.service.ts`                                                                                                                                                                                                                 | **inchangé** : `favoriteRecipes`, `deleteRecipe`, `openRecipeDetail` réutilisés                                                                                                                            |
| `package.json`                                                                                                                                                                                                                                            | `uqr` **0.1.3** exacte (dépendance)                                                                                                                                                                        |

### 3. Modèles de données

**Migration `0005_two_factor`** (expand pur, aucune réécriture de ligne) :

- `ALTER TABLE users ADD COLUMN two_factor_enabled boolean NOT NULL DEFAULT false` (défaut
  constant : métadonnée seule en Postgres ≥ 11, pas de réécriture). Repli `NULL`-able si le
  contrôle de schéma de l'adaptateur le refuse (tracé).
- `CREATE TABLE two_factors (id text pk, secret text NOT NULL, backup_codes text NOT NULL,
user_id text NOT NULL → users(id) ON DELETE CASCADE, verified boolean NOT NULL DEFAULT true,
failed_verification_count integer NOT NULL DEFAULT 0, locked_until timestamptz)` + index
  **unique** `two_factors_user_id_idx` (le plugin lit/écrit par `userId`, une ligne par compte).
  Pas d'index sur `secret` (déclaré `index: true` par le plugin, mais jamais lu par cette
  colonne : secret chiffré aléatoire).
- `schema.ts` : `users.twoFactorEnabled`, `twoFactors` ; `drizzleAdapter(..., { schema: { …,
twoFactor: twoFactors } })` ; `memoryAdapter({ …, twoFactor: [] })`.
- Compatibilité : l'ancien code ignore colonne et table → la migration part **avant** le code de
  T8 (workflow manuel), testée sur une branche Neon jetable. Aucune phase _contract_.
- Numérotation : `drizzle-kit` numérote à la génération ; la tranche 14 de la spec 001
  (`DROP COLUMN is_favorite`, encore non livrée) prendra le numéro suivant celui-ci.
- Variante ADR-0009 « recettes conservées » seulement : `000N_recipes_owner_set_null` — `DROP
CONSTRAINT recipes_owner_id_users_id_fk` puis `ADD CONSTRAINT … ON DELETE SET NULL` (compatible
  avec l'ancien code, qui ne supprime jamais d'utilisateur).
- Tests de migration (`migrations.spec.ts`, PGlite) : depuis zéro ; depuis `0004_favorites`
  avec un utilisateur, une session, une recette possédée et un favori → `two_factor_enabled =
false`, données intactes ; suppression de l'utilisateur → lignes `two_factors` et `favorites`
  disparues (cascade).

**Modèles partagés (Zod source unique, `type` + `z.infer`, immuables)** : cf. § 2. `UpdateUserSchema`
est **strict** (`image`, `email`, toute autre clé → 400) : Better Auth accepterait une `image`
arbitraire affichable plus tard. `DeviceSession` n'expose **ni** jeton **ni** IP (minimisation ;
CA4 ne demande que l'appareil et l'activité).

**Serveur (types)** : `SetPasswordOutcome`, `RevokeOutcome` en unions littérales consommées par
`switch` exhaustif (`assertNever`) ; `SecurityEvent = { action: SecurityAction; outcome:
'succeeded' | 'refused'; userId?: UserId }` avec `SecurityAction` union fermée (aucun champ libre
→ aucune donnée personnelle loggable par construction : contrainte structurelle encodée dans le
type, pas filtrée au runtime). `eraseAccountData` ne reçoit qu'un `UserId` brandé (issu de
l'utilisateur de session que Better Auth passe à `beforeDelete`, reparsé par `UserIdSchema`).

**Front** : `SignInOutcome = { kind: 'signed-in' } | { kind: 'second-factor' }` ;
`TwoFactorSetupState` (union, § 2) ; `LoginMethod = { kind: 'password' | 'google' |
'magic-link'; accountId: string | null; canUnlink: boolean; reason?: … }`. Les codes de secours
ne vivent que dans l'état du composant d'activation : jamais en `localStorage`, jamais dans un
store, effacés au passage à `done`.

**Immutabilité (`strict`)** : champs `readonly`, `readonly T[]`, transitions de la machine 2FA
renvoient un nouvel état ; seule mutation : `set`/`update` de signals privés. La facade expose
des `Signal<T>` (`computed` / `.asReadonly()`), jamais de `WritableSignal`.

### 4. Réactivité

- `AccountPage` : `effect` unique — session passée `anonymous` (déconnexion ailleurs, 401
  intercepté, suppression) → navigation `/connexion?returnUrl=/compte`.
- Pages : `rxResource` paramétrés par `SessionStore.viewerKey()` (`myRecipes`, `deviceSessions`,
  `linkedAccounts`) ; rechargement explicite après commande (`reload()`), pas d'optimisme (même
  choix pessimiste que T11 de la spec 001).
- Formulaires : Signal Forms, `[formRoot]` + action async ; erreurs serveur rattachées au champ
  (mot de passe actuel, code TOTP) ; `autocomplete` : `name`, `email` (nouvelle adresse),
  `current-password`, `new-password`, `one-time-code` (+ `inputmode="numeric"`,
  `pattern="[0-9]*"` pour le TOTP ; le code de secours reste texte).
- Après `update-user`, `verify-totp`, `two-factor/disable`, `change-password` : `SessionStore.refresh()`
  (nom, `twoFactorEnabled`, nouveau cookie).
- Focus : arrivée sur une sous-route → `h2` de la rubrique (même mécanisme que `AuthCard`) ;
  fin d'activation 2FA → titre de la liste des codes ; erreurs en `role="alert"`, succès via
  `NotificationStore` (région live existante).

### 5. État partagé & coordination

| Construction                                                                    | Type                                                     | Justification                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `SessionStore`, `FavoritesStore`, `NotificationStore`                           | **Store** (existants, réutilisés)                        | rien de neuf ; `SessionStore` reste la source du nom, de l'email et de `twoFactorEnabled`                                                                                                                                                                                                                                                                                                              |
| `AccountSecurityFacade`                                                         | **Facade**, fournie par `SecurityPage` (instance-scopée) | ré-expose la ressource `linkedAccounts` (`hasPassword`, `loginMethods`), lue par 4 sections sœurs (mot de passe : changer vs définir ; 2FA : exige un mot de passe ; suppression : mot de passe vs ré-auth ; comptes liés) ; tient le statut transitoire `reauthRequired` ; commandes qui rendent leur résultat à l'appelant → ni store (ne possède pas d'état partagé hors écran), ni suffixe `Store` |
| `AccountGateway`, `SecurityGateway`, `TwoFactorGateway` (+ `Http…`)             | **Gateway**                                              | traversées HTTP, Zod au bord, aucun état                                                                                                                                                                                                                                                                                                                                                               |
| Sections, pages                                                                 | signals locaux                                           | état de formulaire et de soumission propre à l'écran                                                                                                                                                                                                                                                                                                                                                   |
| Serveur : `AuthService` (étendu), `RecipeStore`, `FavoriteStore`, `SecurityLog` | ports injectés (`createApp(deps)` / `createAuth`)        | pattern serveur du profil ; `SecurityLog` doublable par un enregistreur                                                                                                                                                                                                                                                                                                                                |

**Limites de débit (extension d'ADR-0002, même limiteur Postgres, même `clientIp`)** :

| Bucket          | Budget                                                                                                                                                                    | Chemins ajoutés                                                                                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `auth`          | 10/min/IP (existant)                                                                                                                                                      | `/change-password`, `/delete-user`, `/unlink-account`, `/link-social`, `/two-factor/enable`, `/two-factor/disable`, `/two-factor/generate-backup-codes`, `/two-factor/get-totp-uri`, `POST /api/me/password` |
| `second-factor` | **10/min/IP** (nouveau)                                                                                                                                                   | `/two-factor/verify-totp`, `/two-factor/verify-backup-code`, `/two-factor/verify-otp`, `/two-factor/send-otp` — s'ajoute aux 5 essais par défi et au verrouillage 10 échecs / 15 min du plugin               |
| `auth-email`    | 5/min/IP (existant) + 3/h par adresse (`limitedPerAddress`, inchangé, couvre ancienne **et** nouvelle adresse puisque tous les envois passent par l'`EmailSender` limité) | `/change-email`                                                                                                                                                                                              |
| `write`         | 60/min/IP (existant)                                                                                                                                                      | `/update-user`, `/revoke-other-sessions`, `/revoke-session`, `/revoke-sessions`, `DELETE /api/me/sessions/:id`                                                                                               |

`GET /get-session`, `/list-accounts`, `GET /api/me/*` : non limités (lectures). Le test qui
énumère les chemins limités (ADR-0002) est étendu.

**CSRF / origine** : rien de neuf à construire — routes Better Auth sous `originCheckMiddleware`
(forcé, `disableOriginCheck: false`), `/api/me/*` sous `csrf()` Hono ; `/update-user` passe en
JSON strict (415 sinon) pour que la validation du nom ne soit pas contournable par un formulaire
(même faille qu'en 001, même correctif). Tests : `Origin` étrangère → 403 sur chaque nouvelle
route d'écriture.

**Journal** : middleware `audit(action)` sur les chemins sensibles (mot de passe, email, 2FA,
suppression, révocations, liaison) → `SecurityLog.record({ action, outcome, userId })` après la
réponse ; `userId` lu par `getViewer` **avant** l'appel (le compte supprimé reste identifiable).
Jamais d'email, d'IP, d'user-agent, de nom ni de corps.

### 6. Cross-platform

Aucune cible native. Redirection Google (liaison) et lien de ré-auth : `BrowserLocation`
existant (frontière navigateur).

### 7. Bibliothèques

- **`uqr` 0.1.3 exacte** (front, chunk lazy de `/compte` uniquement) : seul ajout. Zéro dépendance,
  MIT, ~79 Ko non compressé dont seul `encode` est importé (`sideEffects: false`). Rendu SVG par
  le template Angular (`@for` sur la matrice) : pas d'`innerHTML`, pas de
  `bypassSecurityTrust*`. Alternative rejetée : `qrcode` 1.5.4 (3 dépendances dont `yargs`,
  `pngjs`). Sans QR, CA7 (« scan ») n'est pas tenu ; la clé manuelle est affichée en plus.
- Better Auth : plugin `two-factor` déjà dans le paquet épinglé (aucune dépendance).
- **Aucune** lib de parsing d'user-agent : `describeDevice` couvre les familles utiles (≈ 10
  motifs) ; un libellé « Appareil inconnu » est un résultat acceptable.
- Tests serveur : TOTP calculé par `node:crypto` (pas d'import de `@better-auth/utils`,
  dépendance transitive non déclarée, et l'oracle doit rester indépendant du code testé).

### 8. Risques & inconnues

- **Couplage au cœur de Better Auth** : la politique du second facteur repose sur
  `ctx.context.newSession`, `ctx.path` et `deleteSessionCookie` ; une montée de version peut la
  rendre inopérante **en silence** (contournement de la 2FA). Garde : un test par méthode de
  connexion (lien magique, Google simulé, jeton d'identité, `verify-email`) qui doit voir **aucun**
  cookie de session ; version toujours épinglée exacte. Rollback du code sous T8 après activation
  de 2FA par des utilisateurs = 2FA plus appliquée (avertir avant tout rollback).
- **Calibrations parient sur des hypothèses domaine** : `freshAge` 10 min (suppose qu'un
  passage par le lien magique ou Google en moins de 10 min est acceptable pour délier un compte
  ou supprimer un compte sans mot de passe — s'applique à **tous** les comptes pour `unlink`) ;
  bucket `second-factor` 10/min/IP (suppose les mêmes foyers derrière une IP qu'ADR-0002) ;
  « Mes recettes » bornée à 100 (suppose qu'un auteur familial n'en publie pas plus — au-delà,
  `hasMore` affiche « 100 plus récentes » et la pagination devient une spec) ; « dernière
  activité » = `sessions.updated_at`, rafraîchi par Better Auth au mieux toutes les 24 h
  (`updateAge`) : granularité au jour, à libeller comme telle.
- **Perte du second facteur sans recours** : authenticator **et** codes de secours perdus → compte
  inaccessible tant que l'administration (spec 004) n'existe pas ; la réinitialisation du mot de
  passe ne lève pas la 2FA (voulu). À annoncer dans l'écran d'activation.

### Tranches

> Tranches **verticales par capacité** (serveur + front). Toutes sont déployables dans l'ordre :
> aucune ne laisse la production dans un état incohérent. Seule contrainte : migration
> `0005_two_factor` appliquée (branche Neon jetable puis prod) **avant** le déploiement du code
> de T8. Chaque tranche ajoute `axe` sans violation sur les écrans touchés (jsdom,
> `color-contrast` désactivée comme en 001 ; contraste et 375 / 1024 px vérifiés au navigateur
> dans `## Verify`).

- **Tranche 1 — l'espace personnel existe ; je vois mes informations et je change mon nom.**
  Fichiers : `user-name.model.ts`, `account.model.ts` (`UpdateUserSchema`), `session.model.ts`
  (`createdAt`), `auth-routes.ts` (`jsonBodyMatching`, `/update-user`, bucket `write`),
  `app.routes.ts`, `navbar.ts`, `account-page.ts`, `profile-info-page.ts`, `account.gateway.ts`
  (`updateName`), `http-account.gateway.ts`, `format-date.ts`, `session-body.builder.ts`.
  Tests serveur : nom valide → 200 puis `get-session` le renvoie ; nom vide / > 60 / avec `\n` /
  avec `https://` → 400 problem+json, nom inchangé ; clé `image` ou `email` → 400 ; content-type
  formulaire → 415 ; sans cookie → 401 ; `Origin` étrangère → 403 ; `get-session` conforme au
  schéma partagé (avec `createdAt`) ; inscription toujours validée par le même schéma (non-
  régression). Tests front : visiteur sur `/compte/securite` → `/connexion?returnUrl=%2Fcompte%2Fsecurite`
  puis retour après connexion ; `/compte` → `/compte/informations` ; navbar : lien « Mon compte »
  vers `/compte` ; nom, email, date d'inscription affichés ; validation au bord (mêmes messages
  que l'API) sans appel HTTP ; succès → nom de la navbar mis à jour ; erreur 400 → message dans
  `role="alert"` ; nav : `aria-current="page"` sur la rubrique active ; un seul `main` / `banner` /
  `contentinfo` ; focus sur le `h2` à chaque rubrique ; déconnexion depuis la navbar → sortie de
  `/compte`.
- **Tranche 2 — je retrouve les recettes que j'ai publiées.** Fichiers : `store.ts`,
  `drizzle-store.ts` (`listOwnedBy`), `account-routes.ts` (`GET /api/me/recipes`), `app.ts`,
  `account.model.ts` (`MyRecipesResponseSchema`), `account.gateway.ts` (`myRecipes`),
  `my-recipes-page.ts`. Tests : contrat `RecipeStore` (mémoire + PGlite) — seulement les recettes
  de l'auteur, ordre récent d'abord, borne respectée, recettes de démo exclues ; route : 401 sans
  session, `hasMore` vrai à 101 recettes, réponse sans `ownerId`, B ne voit pas les recettes de A ;
  page : liste, ouverture du détail (`openRecipeDetail`), « Supprimer » présent si `canEdit`,
  suppression confirmée → disparaît de la liste (rechargement) ; état vide avec lien « Créer ma
  première recette » vers `/recettes/nouvelle` ; erreur de chargement → message + réessayer.
- **Tranche 3 — je retrouve et je retire mes favoris.** Fichiers : `my-favorites-page.ts`
  (réutilise `RecipeService.favoriteRecipes` et la directive `FavoriteToggle`). Tests : liste =
  favoris du compte ; retrait → disparaît sans rechargement de page, `DELETE
/api/me/favorites/:id` émis ; échec → favori rétabli + message (comportement existant du store) ;
  état vide avec lien vers le catalogue.
- **Tranche 4 — je change ou je définis mon mot de passe.** Fichiers : `auth.ts`
  (`freshAge: 600`), `auth-service.ts` / `auth.ts` (`setPassword`), `account-routes.ts`
  (`POST /api/me/password`), `problem.ts` (`code`), `auth-routes.ts` (limites `auth`),
  `security.gateway.ts` (`changePassword`, `setPassword`, `linkedAccounts`), `http-security.gateway.ts`,
  `account-security.facade.ts`, `security-page.ts`, `password-section.ts`, `reauth-panel.ts`,
  `login-methods.ts` (`hasPassword`), `security-failure.ts`, `app-error.ts` / `http-problem.ts`
  (409 → `conflict`, utilisé dès T5). Tests serveur : `change-password` bon
  mot de passe → ancien refusé à la connexion, nouveau accepté ; mauvais actuel → 400
  `INVALID_PASSWORD` ; nouveau < 12 → 400 ; `revokeOtherSessions` → une autre session (second
  cookie) devient anonyme, la courante reste valide, **aucun `token`** dans la réponse ; compte
  lien magique : `POST /api/me/password` session fraîche → 204 puis connexion email + mot de passe
  possible ; session de plus de 10 min (`Date` simulée, ADR-0001) → 403 `REAUTH_REQUIRED` ; compte
  qui a déjà un mot de passe → 400 `PASSWORD_ALREADY_SET` ; 11ᵉ tentative / min → 429. Tests front :
  compte à mot de passe → formulaire « changer » (`current-password`, `new-password`, case
  « déconnecter mes autres appareils ») ; compte sans mot de passe → formulaire « définir » ;
  `REAUTH_REQUIRED` → `ReauthPanel` (lien magique vers son propre email avec `callbackURL` =
  `/compte/securite`, ou Google si lié) ; erreurs rattachées au champ.
- **Tranche 5 — je vois mes sessions et je déconnecte les autres.** Fichiers : `auth-service.ts` /
  `auth.ts` (`listSessions`, `revokeSession`), `account-routes.ts` (`GET`/`DELETE
/api/me/sessions`), `device-label.ts`, `device-sessions.ts`, `sessions-section.ts`,
  `security.gateway.ts` (`deviceSessions`, `revokeSession`, `revokeOtherSessions`). Tests
  serveur : deux connexions → deux sessions, la courante `current: true`, `userAgent` restitué,
  **aucune valeur de jeton** (comparée au `Set-Cookie`) ni IP dans le corps, même pour une session
  vieille de plus de `freshAge` ; `DELETE` d'une autre de mes sessions → 204 et cookie
  correspondant anonyme ; `DELETE` de la session d'un autre utilisateur → 404 et sa session
  intacte ; `DELETE` de la courante → 409 `CURRENT_SESSION` ; `revoke-other-sessions` → seule la
  courante survit ; 401 sans session ; `/list-sessions` Better Auth toujours sans jeton
  (non-régression). Tests front : `describeDevice` (iPhone Safari, Android Chrome, Windows Edge,
  macOS Firefox, Linux, `null`, chaîne inconnue) ; liste ordonnée, courante signalée en texte (pas
  seulement par la couleur), sans bouton de révocation ; révocation → retrait après réponse ;
  « Déconnecter tous les autres appareils » → liste réduite à la courante.
- **Tranche 6 — je lie ou délie Google sans jamais perdre l'accès.** Fichiers : `auth-routes.ts`
  (limites), `security.gateway.ts` (`googleLinkUrl`, `unlink`), `http-auth.gateway.ts`
  (`GoogleAuthorizationSchema` exporté), `linked-accounts-section.ts`, `login-methods.ts`,
  `security-failure.ts` (codes `?error=`). Tests serveur (Google configuré, aucun appel réseau) :
  `link-social` → 200 `{ url }` vers `accounts.google.com` ; `list-accounts` d'un compte mot de
  passe → une ligne `credential` ; `unlink-account` de la dernière ligne → 400
  `FAILED_TO_UNLINK_LAST_ACCOUNT` ; id d'un compte d'un autre utilisateur → 400 `ACCOUNT_NOT_FOUND`
  et rien supprimé ; session non fraîche → 403 `SESSION_NOT_FRESH`. Tests front : méthodes listées
  (mot de passe, Google, lien magique — ce dernier toujours présent, jamais déliable) ; « Lier
  Google » → `BrowserLocation.assign(url)` avec `callbackURL` / `errorCallbackURL` internes ;
  retour `?error=email_does_not_match` → message explicite ; « Délier » absent sur la dernière
  méthode déliable ; `SESSION_NOT_FRESH` → `ReauthPanel`.
- **Tranche 7 — je change mon adresse email.** Fichiers : `auth.ts` (`changeEmail`,
  `sendChangeEmailConfirmation`), `email-templates.ts`, `auth-routes.ts` (`/change-email` en
  `auth-email`), `account.gateway.ts` (`changeEmail`), `email-section.ts`. Tests serveur : demande →
  **un** email à l'**ancienne** adresse, aucun à la nouvelle, email du compte inchangé ; ouverture
  du lien → email de vérification à la **nouvelle**, email toujours inchangé ; ouverture → email
  changé, connexion par la nouvelle adresse, l'ancienne n'ouvre plus de session ; nouvelle adresse
  déjà prise → **même** réponse 200, aucun email ; 4ᵉ demande en une heure → aucun 4ᵉ email,
  réponse identique ; gabarit : URL échappée, nouvelle adresse **absente** du message à
  l'ancienne. Tests front : `autocomplete="email"`, validation au bord ; succès → message « un lien
  de confirmation a été envoyé à votre adresse actuelle » (`role="status"`), adresse affichée
  inchangée ; retour sur `/compte/securite` → `SessionStore.refresh()`.
- **Tranche 8 — un compte protégé par la 2FA ne se connecte qu'avec son second facteur.**
  Fichiers : `schema.ts`, migration `0005_two_factor`, `migrations.spec.ts`, `auth.ts` (plugin,
  schéma, `hooks.after`), `second-factor-policy.ts`, `auth-routes.ts` (bucket `second-factor`),
  `server/testing/totp.ts`, `session.model.ts` (`twoFactorEnabled`, `SignInResponseSchema`),
  `auth.gateway.ts` / `http-auth.gateway.ts` (`SignInOutcome`, `verifyTotp`, `verifyBackupCode`),
  `sign-in-page.ts`, `second-factor-page.ts`, `sign-in-failure.ts`, `app.routes.ts`. La 2FA des
  tests est activée par l'API (enable + verify-totp avec le code calculé). Tests serveur :
  `sign-in/email` → 200 `{ twoFactorRedirect }`, **aucun** cookie de session, cookie `two_factor`
  posé ; bon TOTP → session ; code de secours → session, **réutilisé** → refusé ; 5 mauvais codes
  → défi brûlé ; 10 échecs → 429 `ACCOUNT_TEMPORARILY_LOCKED` ; 11ᵉ vérification / min / IP → 429
  problem+json ; réponses de vérification sans `token` ; **lien magique, callback Google simulé,
  `sign-in/social` à jeton d'identité, `verify-email`** pour ce compte → aucune session, redirection
  `/connexion?error=second_factor_required` (403 JSON pour `sign-in/social`) ; mêmes parcours pour
  un compte **sans** 2FA → inchangés ; `update-user` / `change-password` d'un compte 2FA connecté
  → **non** bloqués (le hook ne vise que les ouvertures de session) ; migration depuis zéro et
  depuis `0004`. Tests front : réponse `twoFactorRedirect` → navigation
  `/connexion/second-facteur?returnUrl=<validé>` (jamais la valeur brute) ; saisie TOTP
  (`one-time-code`) → `SessionStore` authentifié + retour à l'intention ; bascule « code de
  secours » ; `INVALID_CODE` → message sur le champ ; défi expiré / brûlé → lien « recommencer la
  connexion » ; `?error=second_factor_required` sur `/connexion` → message « connectez-vous avec
  votre mot de passe ».
- **Tranche 9 — j'active et je désactive la 2FA depuis mon espace.** Fichiers : `two-factor.gateway.ts`,
  `http-two-factor.gateway.ts`, `two-factor-setup.ts` (domaine), `totp-uri.ts`, `two-factor-section.ts`, `two-factor-wizard.ts`,
  `totp-qr-code.ts`, `backup-codes.ts`, `auth-routes.ts` (garde
  `/unlink-account`, `credentialGuard`), `package.json` (`uqr`). Tests serveur : `enable` sans
  mot de passe ou mauvais → 400 `INVALID_PASSWORD` ; compte sans mot de passe → 400 (le front
  propose d'abord d'en définir un) ; `disable` exige le mot de passe ; `generate-backup-codes` →
  anciens codes invalides ; délier le compte `credential` d'un compte 2FA → 409
  `TWO_FACTOR_REQUIRES_PASSWORD`, rien supprimé. Tests front : machine d'états (transitions pures,
  états impossibles non représentables) ; `manualKeyOf` / `qrModules` (matrice carrée non vide pour
  une URI réelle) ; parcours : mot de passe → QR (SVG `role="img"` + nom accessible) + clé manuelle
  → code valide → codes de secours affichés **une fois** → « J'ai noté mes codes » → ils ne sont
  plus dans le DOM et aucune écriture `localStorage` ; code invalide → reste sur l'étape, message ;
  abandon avant confirmation → 2FA toujours inactive ; désactivation → mot de passe demandé, puis
  `twoFactorEnabled` faux ; compte sans mot de passe → bouton remplacé par « Définissez d'abord un
  mot de passe ».
- **Tranche 10 — je supprime mon compte.** Fichiers : `auth.ts` (`deleteUser`, `beforeDelete`),
  `account-erasure.ts`, `store.ts` / `drizzle-store.ts` (`deleteAllOwnedBy`), `favorite-store.ts`
  / `drizzle-favorite-store.ts` (`clear`), `compose.ts`, `account.gateway.ts` (`deleteAccount`),
  `delete-account-section.ts`. Tests serveur : contrats `RecipeStore.deleteAllOwnedBy` et
  `FavoriteStore.clear` (mémoire + PGlite, idempotents, n'affectent pas un autre utilisateur) ;
  mot de passe correct → 200, cookie effacé, `get-session` → `null`, utilisateur / sessions /
  comptes liés / `two_factors` / favoris / recettes de l'auteur disparus (PGlite **et** mémoire),
  favoris d'un tiers sur ces recettes disparus, recettes de démo et d'autrui intactes ; mauvais mot
  de passe → 400, rien supprimé ; compte sans mot de passe, session fraîche → 200 ; session non
  fraîche → 400 `SESSION_EXPIRED`, rien supprimé ; ré-inscription avec la même adresse possible
  ensuite. Tests front : action irréversible annoncée (texte + nombre de recettes qui seront
  supprimées), confirmation explicite (saisie du mot de passe ou case « je comprends » + session
  fraîche) ; succès → `SessionStore` anonyme, navigation `/`, message ; favoris locaux non
  recréés ; `SESSION_EXPIRED` → `ReauthPanel`. _(Variante ADR-0009 retenue : migration
  `SET NULL`, `releaseAllOwnedBy`, recettes conservées sans auteur et `canEdit: false` pour tous.)_
- **Tranche 11 — chaque action sensible laisse une trace sans donnée personnelle.** Fichiers :
  `security-log.ts`, `auth-routes.ts`, `account-routes.ts`, `app.ts`, `compose.ts`. Tests :
  chaque action (changement / définition de mot de passe, demande de changement d'email,
  activation / désactivation 2FA, échec de second facteur, révocations, liaison / déliaison,
  suppression) produit **un** événement `{ action, outcome, userId? }` ; refus (400/403/429) →
  `outcome: 'refused'` ; aucun événement ne contient l'email, le nom, l'IP, l'user-agent ou un
  corps (sérialisation inspectée) ; le journal d'un compte supprimé garde son `userId` opaque.

### Décisions de l'utilisateur sur les points ouverts (2026-11-07)

1. **Recettes d'un compte supprimé : supprimées avec le compte** (`ON DELETE CASCADE` conservé,
   aucune migration de FK) — ADR-0009.
2. **Ré-authentification** : mot de passe actuel si le compte en a un, sinon connexion de moins de
   10 minutes (`freshAge = 600`) — ADR-0007.
3. **2FA** : un compte avec la double authentification active ne se connecte que par email et mot de
   passe (lien magique et Google refusés) ; activer la 2FA exige d'avoir un mot de passe — ADR-0008.
4. **Changement d'email en deux étapes** : confirmation depuis l'ancienne adresse, puis vérification
   de la nouvelle.
5. Acceptés tels que proposés : espace sous `/compte` avec une sous-route par section (liens avec
   `aria-current`, pas d'onglets ARIA) ; écran « Modifier » d'une recette hors périmètre (spec à
   venir) ; journal de sécurité avec l'identifiant opaque du compte.

### Points ouverts — propositions de l'architecte

1. **Recettes d'un compte supprimé — proposition : garder `ON DELETE CASCADE` (les recettes
   partent avec le compte).** [à valider] Raisons : effacement complet sans tri (une recette est
   un texte libre qui peut contenir des données personnelles ; RGPD art. 17 sans exception à
   argumenter), aucune migration, cohérent avec ADR-0004 (pas de contenu orphelin que personne ne
   peut plus modifier ni retirer, l'administration n'existant pas avant la spec 004). Coût :
   les favoris d'autres membres sur ces recettes disparaissent ; l'écran annonce le nombre de
   recettes supprimées. Variante « sans auteur » : chiffrée (migration `SET NULL`, port
   `releaseAllOwnedBy`, mention au moment de la suppression) — à préférer si le catalogue
   familial doit survivre au départ d'un membre. Cf. ADR-0009.
2. **Ré-authentification — proposition : mot de passe actuel si le compte en a un ; sinon
   session fraîche (ouverte depuis moins de 10 min) obtenue en se reconnectant par lien magique
   ou Google ; la 2FA exige un mot de passe ; le changement d'email est confirmé par l'ancienne
   adresse.** [à valider] Le code TOTP n'est pas retenu comme preuve : aucun endpoint Better Auth
   sensible ne l'accepte, il faudrait réécrire leurs gardes. Le lien de suppression par email
   n'est pas retenu : Better Auth exige d'ouvrir le lien dans le navigateur de la session, et
   l'envoi devient systématique dès qu'il est configuré. Cf. ADR-0007.
3. **Emplacement — proposition : route `/compte` avec une sous-route par rubrique**
   (`/compte/informations`, `/securite`, `/recettes`, `/favoris`). [à valider] Raisons : liens
   profonds nécessaires (retours d'email, de Google et de ré-auth arrivent sur
   `/compte/securite`), historique navigateur, chargement paresseux par rubrique, et une
   navigation par liens (`aria-current`) au lieu d'un widget d'onglets ARIA (`@angular/aria`
   n'est pas installé ; des onglets qui changent d'URL ne sont pas des `tablist`). `/compte` plutôt
   que `/profil` : « profil » désigne déjà le profil décoratif (`ProfileService`, avatar emoji).

Propositions supplémentaires nées du plan, **[à valider]** :

4. **2FA ⇒ connexion par mot de passe uniquement** (lien magique et Google refusés pour un compte
   2FA). Alternative : rejouer le défi TOTP après lien magique / Google — rejetée pour son
   couplage plus profond aux internes du plugin (cookie signé `two_factor`, enregistrements de
   tentatives). Cf. ADR-0008.
5. **Changement d'email en deux temps** (confirmation par l'ancienne adresse, puis vérification de
   la nouvelle) plutôt qu'une simple notification : bloque la chaîne classique session volée →
   changement d'email → réinitialisation du mot de passe. Coût : un utilisateur qui a perdu
   l'accès à son ancienne adresse ne peut pas en changer (recours : spec 004).
6. **« Modifier » une recette depuis « Mes recettes » : reporté à une spec dédiée.** Aucun écran
   d'édition n'existe aujourd'hui (le `PUT` serveur existe, aucun consommateur front) ; le créer
   doublerait le périmètre. CA9 est tenu ici par « voir » et « supprimer ».
7. **Journal de sécurité avec l'identifiant opaque du compte** (ni email, ni IP) : nécessaire pour
   instruire un incident ; c'est une donnée pseudonyme, à mentionner dans le registre RGPD.

## Plan de test

### Tranche 1 — l'espace personnel existe ; je vois mes informations et je change mon nom

**Serveur — `server/auth/auth.spec.ts`** (`describe.each` mémoire + Postgres PGlite, sauf mention)

| Test                                                                                   | Scénario                                                      | Assertions clés                                                                                                                                                          |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| enregistre un nom valide, que get-session renvoie ensuite                              | session ouverte, `update-user { name: 'Ana Dupont-Lefèvre' }` | 200 ; `get-session` → `user.name` exact                                                                                                                                  |
| accepte un nom de 60 caractères exactement                                             | borne haute                                                   | 200 ; nom relu identique                                                                                                                                                 |
| refuse 400 problem+json %s et garde le nom inchangé (×4)                               | vide (`'   '`), 61 caractères, `\n`, `https://`               | 400, `application/problem+json`, `errors: [{ path: 'name', message }]` avec le message exact de l'inscription ; nom relu = `Ana`                                         |
| refuse 400 problem+json un corps contenant %s (×3)                                     | `name` + `image`, `name` + `email`, `image` seule             | 400 problem+json ; `name`, `email`, `image: null` inchangés                                                                                                              |
| refuse 415 une modification envoyée en formulaire                                      | `application/x-www-form-urlencoded`, même origine             | 415 problem+json ; nom inchangé                                                                                                                                          |
| refuse 401 une modification sans cookie de session                                     | aucun cookie                                                  | 401 ; nom inchangé — **vert par construction** (garde-fou de non-régression, déjà tenu par Better Auth)                                                                  |
| refuse 403 une modification … origine étrangère                                        | cookie valide, `Origin: https://evil.example`                 | 403 ; nom inchangé — **vert par construction** (`originCheck` Better Auth)                                                                                               |
| renvoie la date d'inscription dans une session conforme au schéma partagé              | `get-session`                                                 | `user.createdAt` brut ISO instant (**point « non vérifié » du § 0 levé : Better Auth le renvoie déjà**) ; `GetSessionResponseSchema.parse` le conserve, valeur identique |
| Même règle de nom … : refuse %s avec les mêmes erreurs aux deux endroits (×4, mémoire) | même nom invalide à `sign-up/email` et à `update-user`        | 400 des deux côtés ; tableaux `errors` strictement égaux (preuve d'un schéma unique)                                                                                     |

**Serveur — `server/auth/auth-routes.spec.ts`**

| Test                                                             | Scénario                                                  | Assertions clés                                                                   |
| ---------------------------------------------------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------- |
| répond 429 à la 61ᵉ modification du nom de la minute pour une IP | 60 `update-user` puis un 61ᵉ, même IP ; puis une autre IP | 60 × 200 ; 429 + `Retry-After: 30` + problem+json ; autre IP 200 (bucket `write`) |

**Front — `src/app/features/account/ui/account-page.spec.ts`** (App complète montée sur `appConfig.providers` + `provideHttpClientTesting()`, harnais `features/account/testing/account-app.harness.ts`)

| Test                                                              | Scénario                                            | Assertions clés                                                                                                               |
| ----------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| envoie un visiteur se connecter en gardant l'adresse demandée     | anonyme sur `/compte/securite`                      | `router.url === '/connexion?returnUrl=%2Fcompte%2Fsecurite'`                                                                  |
| ramène le visiteur à l'adresse demandée une fois connecté         | même départ, connexion email + mot de passe         | `router.url === '/compte/securite'`                                                                                           |
| ouvre la rubrique Informations à l'arrivée sur /compte            | connecté sur `/compte`                              | URL `/compte/informations` ; un seul `h1` « Mon compte » dans `main`                                                          |
| marque la rubrique active … et elle seule                         | `/compte/informations`                              | dans `nav` « Rubriques du compte », seuls les liens `aria-current="page"` = `['Informations']`, `href` `/compte/informations` |
| expose une seule région main, banner et contentinfo               | `/compte/informations`                              | URL atteinte ; 1 × `main` / `banner` / `contentinfo`                                                                          |
| place le focus sur le titre de la rubrique (×2)                   | arrivée par `/compte` et par `/compte/informations` | `document.activeElement` = `h2` « Informations »                                                                              |
| quitte l'espace personnel … après une déconnexion depuis la barre | « Se déconnecter » dans la navbar                   | URL `/connexion?returnUrl=%2Fcompte` ; `h1` « Connexion »                                                                     |
| aucune violation axe sur /compte/informations                     | WCAG 2.2 AA, `color-contrast` coupée                | URL atteinte ; violations `[]`                                                                                                |

**Front — `src/app/features/account/ui/profile-info-page.spec.ts`** (même harnais, section `region` nommée « Informations »)

| Test                                                          | Scénario                                                              | Assertions clés                                                                                                                                                               |
| ------------------------------------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| affiche le nom modifiable, l'email et la date d'inscription   | `createdAt: '2026-03-11T23:30:00.000Z'`                               | champ « Nom » = `Ana Lefèvre`, `autocomplete="name"` ; texte `ana@example.com` ; texte `12 mars 2026` (fuseau Europe/Paris : discrimine un formatage UTC qui donnerait le 11) |
| refuse %s sans appeler le serveur et le dit sur le champ (×5) | vide, espaces, 61 caractères, `https://`, `www.` puis « Enregistrer » | aucun `POST /api/auth/update-user` ; `aria-invalid="true"` ; `aria-describedby` = message **identique à l'API** ; focus sur le champ                                          |
| envoie le seul nom au serveur                                 | `Ana Dupont`                                                          | corps `toEqual({ name: 'Ana Dupont' })`                                                                                                                                       |
| accepte un nom de 60 caractères exactement                    | borne                                                                 | corps `{ name: 'B' × 60 }`                                                                                                                                                    |
| n'envoie qu'une demande quand on clique deux fois de suite    | double clic pendant l'envoi                                           | 1 seule requête `update-user`                                                                                                                                                 |
| met à jour le nom affiché dans la barre et annonce le succès  | 200 puis `get-session` rafraîchi                                      | lien de la `banner` « Mon compte, Ana Dupont » ; `role="status"` = « Votre nom a été mis à jour. »                                                                            |
| affiche dans une alerte le motif d'un refus 400 du serveur    | 400 problem+json avec `errors[0].message`                             | `role="alert"` dans `main` = message du serveur ; aucun `get-session` relancé ; saisie conservée ; navbar inchangée                                                           |
| annonce l'échec de la modification après %s (×2)              | 500, panne réseau                                                     | `role="alert"` = « La modification a échoué. Réessayez plus tard. »                                                                                                           |
| aucune violation axe avec une erreur de saisie affichée       | nom vide soumis                                                       | champ invalide ; violations `[]`                                                                                                                                              |

**Front — `src/app/components/navbar/navbar.spec.ts`** (route `compte` ajoutée au routeur de test)

| Test                                                                | Scénario         | Assertions clés                                                                          |
| ------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------- |
| mène l'utilisateur connecté à son espace par le lien « Mon compte » | clic sur le lien | nom accessible « Mon compte, Ana Lefèvre », `href="/compte"`, `router.url === '/compte'` |
| ne propose pas « Mon compte » à un visiteur anonyme                 | session `null`   | aucun lien `/^Mon compte/` — **vert par construction** (invariant d'autorisation)        |

**Sweep états seedés — `src/app/features/auth/testing/session-body.builder.ts`** : `createdAt: '2026-03-11T23:30:00.000Z'` ajouté au défaut de `aSessionUser` (le schéma partagé le portera ; sans défaut, chaque `aSessionBody()` deviendrait invalide au GREEN). Type du builder : `SessionBody['user'] & { readonly createdAt: string }` — l'intersection devient redondante quand `SessionUserSchema` porte `createdAt` et se simplifie au REFACTOR. Effet en RED : **16 tests existants** comparant l'utilisateur du `SessionStore` à `aSessionUser()` tombent sur la seule clé `createdAt` (rouge de contrat, aucune valeur attendue modifiée) : `session.store.spec.ts` (3), `session-expired.interceptor.spec.ts` (11), `sign-in-page.spec.ts` (1), `http-auth.gateway.spec.ts` (1). Ils repassent au vert dès que `SessionUserSchema` inclut `createdAt`.

**Contrat posé par ce RED (choix de libellés non fixés au plan)** : `h1` « Mon compte » ; `nav` « Rubriques du compte » avec lien « Informations » ; `section` nommée par un `h2` « Informations » ; champ « Nom » ; bouton « Enregistrer » ; succès « Votre nom a été mis à jour. » via la région de statut ; 400 → message du serveur (`errors[0].message`) dans un `role="alert"` de la page ; 500/réseau → `authErrorMessage(…, 'update')` existant ; libellé navbar « Mon compte, <nom> ». **La route enfant `securite` doit exister dès T1** (le retour après connexion vise `/compte/securite`) : rubrique minimale à compléter en T4.

**Sweep schéma de nom** : `grep` de `SignUpNameSchema` / messages de nom sur `server/**` et `src/**` — seuls consommateurs : `auth-routes.ts` (app) et les tests de phishing d'inscription (`auth.spec.ts`), qui restent verts et servent de non-régression.

RED confirmé via la commande test du profil le 2026-11-07 21:14 : `pnpm format:check` vert, `pnpm typecheck` vert, `pnpm lint` vert ; `pnpm test` (front) **40 failed / 601 total** (24 nouveaux + 16 existants rouges sur la seule clé `createdAt` du builder) ; `pnpm test:server` **23 failed / 397 total** (tous nouveaux). Total tranche : 63 failed / 998 total. Nature des échecs : uniquement des assertions comportementales — `expected '/' to be '/compte/…'` (route absente, repli `**`), `Unable to find … role "region" name "Informations"` / `navigation` / `link "Mon compte, …"` (écran absent), `expected 200 to be 400` / `'application/json' to contain 'application/problem+json'` (garde `/update-user` absente), `expected 200 to be 429` (bucket absent), égalité profonde sur `createdAt` (schéma partagé) ; aucune erreur de harnais, de module ni de typage. Verts par construction (garde-fous) : 401 et 403 serveur (×2 harnais), nom valide / 60 caractères serveur, navbar anonyme.

#### Compléments après GREEN (tranche 1)

| Fichier                                                         | Test                                                                                | Scénario                                                                | Assertions clés                                                                                                                      | Preuve d'utilité                                                                                      |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `server/auth/auth.spec.ts` (inscription, mémoire)               | refuse un nom %s à l'inscription : 400 problem+json, sans envoyer d'email (×3)      | `'Ana\n'`, `'Ana\t'`, `'\nAna'`                                         | 400, `application/problem+json`, `errors: [{ path: 'name', message: 'Le nom ne peut pas contenir de saut de ligne.' }]`, aucun email | **RED — bug reproduit** : `expected 200 to be 400`                                                    |
| `server/auth/auth.spec.ts` (`describe.each` mémoire + Postgres) | refuse un nom %s à la modification : 400 problem+json, nom inchangé (×3 ×2)         | mêmes noms sur `update-user`                                            | idem + nom relu = `Ana`                                                                                                              | **RED — bug reproduit** : `expected 200 to be 400`                                                    |
| `server/auth/auth.spec.ts` (`describe.each`)                    | refuse 400 problem+json une modification au corps JSON illisible, nom inchangé (×2) | corps `'{"name": "Ana Dupont", '`                                       | 400, problem+json, `title: 'Requête invalide'`, nom inchangé                                                                         | mutants tués : garde retirée de `/update-user` (2 rouges) ; `catch` SyntaxError → `next()` (3 rouges) |
| `src/app/features/account/ui/account-page.spec.ts`              | place le focus sur le titre de la section Sécurité à l'arrivée par /compte/securite | connecté sur `/compte/securite`                                         | `region` « Sécurité » contient le `h2` « Sécurité » ; `document.activeElement` = ce `h2`                                             | mutants tués : `appFocusOnArrival` retiré ; `aria-labelledby` retiré                                  |
| `src/app/features/account/ui/account-page.spec.ts`              | donne le focus d'arrivée sans faire défiler la page sous la barre fixe              | espion traversant `HTMLElement.prototype.focus`, `/compte/informations` | appels dont `this` = `h2` « Informations » : `[[{ preventScroll: true }]]`                                                           | mutant tué : `focus()` sans option (`expected [ [] ]`)                                                |
| `src/app/core/models/session.model.spec.ts` (neuf)              | normalise à null une image absente de la réponse                                    | `aSessionBody()` sérialisé sans `image`                                 | `user.image` `toBeNull()`                                                                                                            | mutant tué : `.nullable().default(null)` → `.nullish()` (`expected undefined to be null`)             |

- **Nom navbar lu une seule fois** : déjà couvert — le mutant « `aria-hidden` retiré du nom visible » est tué par 3 tests existants (`navbar.spec.ts` « mène l'utilisateur connecté… », `profile-info-page.spec.ts` « met à jour le nom affiché… » et « affiche dans une alerte… ») ; aucun test ajouté.
- **Builder** : `session-body.builder.ts` — intersection `& { readonly createdAt: string }` retirée (`createdAt` porté par `SessionUserSchema`), aucune valeur attendue modifiée.
- Chaque mutant appliqué sur une copie sauvegardée puis restauré ; md5 identiques avant/après pour `auth-routes.ts`, `security-page.ts`, `focus-on-arrival.ts`, `session.model.ts`, `navbar.ts`.

RED confirmé via la commande test du profil le 2026-11-07 21:48 : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) 604 passed / 604 total ; `pnpm test:server` **9 failed / 408 total** — uniquement les 9 tests du bug de nom bordé de caractère de contrôle (assertion `expected 200 to be 400`), aucune erreur de harnais. Les 2 tests JSON illisible et les 3 tests front sont verts (comportement déjà livré, utilité prouvée par mutation).

### Tranche 2 — je retrouve les recettes que j'ai publiées

**Serveur — `server/store.spec.ts`** (contrat `RecipeStore`, `describe.each` mémoire + Postgres PGlite ; second auteur `user-bob` inséré dans le harnais PGlite ; dates de création figées par `vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`)

| Test                                                             | Scénario                                                                | Assertions clés                                                               |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| ne renvoie que les recettes de l'auteur, la plus récente d'abord | 3 recettes d'Ana créées dans le désordre des dates + 1 de Bob, borne 10 | `listOwnedBy(ana, 10)` `toEqual([3e, 2e, 1re])` (recettes stockées complètes) |
| s'arrête à la borne demandée en gardant les plus récentes        | 3 recettes, borne 2                                                     | `toEqual([3e, 2e])`                                                           |
| exclut les recettes de démonstration, sans auteur                | démos semées + 1 recette d'Ana, borne > nombre de démos                 | `toEqual([recette d'Ana])`                                                    |
| renvoie une liste vide à un auteur qui n'a rien publié           | seule Bob a publié                                                      | `toEqual([])`                                                                 |

**Serveur — `server/account/account-routes.spec.ts`** (neuf ; `app.request()` via `buildTestApp`/`createApp`, store mémoire ; corps lu par un schéma strict jusqu'à la recette : `{ recipes: RecipeSchema strict[], hasMore }`)

| Test                                                                            | Scénario                                      | Assertions clés                                                                                            |
| ------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| refuse 401 problem+json sans session                                            | aucun cookie                                  | 401, `application/problem+json`, `title: 'Authentification requise'`                                       |
| renvoie les recettes publiées par le compte, la plus récente d'abord, éditables | Ana publie 2 recettes par `POST /api/recipes` | titres `['Soupe au pistou', 'Tarte aux pommes']` ; `canEdit` `[true, true]` ; `hasMore: false`             |
| n'expose ni l'auteur ni son email dans la réponse                               | Ana publie 1 recette                          | texte sans `userId` ni email ; pas de `recipes.0.ownerId` (et le schéma strict rejette tout champ en trop) |
| ne montre à Bob ni les recettes d'Ana ni les recettes de démonstration          | Ana publie, Bob lit                           | `toEqual({ recipes: [], hasMore: false })`                                                                 |
| borne la liste aux 100 plus récentes et signale hasMore … (×2)                  | 100 puis 101 recettes créées via le store     | `hasMore` `false` / `true` ; titres = les 100 plus récentes, dans l'ordre (`Recette N` … `Recette N-99`)   |

**Front — `src/app/features/account/ui/my-recipes-page.spec.ts`** (neuf ; App complète via `openAccountApp`, `GET /api/me/recipes` répondu par `HttpTestingController`, recettes construites par `aRecipe`, `DELETE` via `deletion(id)` de `recipes/testing/write-failures.ts`)

| Test                                                                                | Scénario                                            | Assertions clés                                                                                                                              |
| ----------------------------------------------------------------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| mène à la rubrique depuis la navigation du compte, marquée active et titre focalisé | clic « Mes recettes » depuis `/compte/informations` | URL `/compte/recettes` ; seuls liens `aria-current="page"` = `['Mes recettes']`, `href` `/compte/recettes` ; focus sur `h2` « Mes recettes » |
| liste les recettes publiées dans l'ordre servi par l'API                            | réponse `[soupe, tarte]`                            | `h3` des `listitem` de la `region` « Mes recettes » = `['Soupe au pistou', 'Tarte aux pommes']`                                              |
| ouvre le détail d'une recette depuis la liste                                       | clic sur le bouton « Tarte aux pommes »             | bouton « Fermer » de la fiche présent ; un `h2` « Tarte aux pommes » (fiche globale ouverte par `openRecipeDetail`)                          |
| ne propose « Supprimer » que sur les recettes que le compte peut modifier           | soupe `canEdit: false`, tarte `canEdit: true`       | boutons `/^Supprimer/` = exactement le bouton « Supprimer Tarte aux pommes »                                                                 |
| supprime une recette après confirmation puis recharge la liste sans elle            | `window.confirm` → `true`                           | `DELETE /api/recipes/tarte` émis ; nouveau `GET /api/me/recipes` ; liste `['Soupe au pistou']` ; `confirm` appelé 1 fois                     |
| ne supprime rien quand la confirmation est refusée                                  | `window.confirm` → `false`                          | aucun `DELETE` ; liste inchangée                                                                                                             |
| invite à créer une première recette quand le compte n'en a publié aucune            | réponse vide                                        | lien « Créer ma première recette » `href="/recettes/nouvelle"` ; clic → `router.url === '/recettes/nouvelle'`                                |
| signale que seules les 100 recettes les plus récentes sont affichées                | `hasMore: true`                                     | texte « Seules vos 100 recettes les plus récentes sont affichées. »                                                                          |
| annonce l'échec du chargement et réessaie à la demande                              | 500 problem+json, puis « Réessayer » → 200          | `role="alert"` = « Impossible de charger vos recettes. » ; nouveau `GET` ; liste `['Tarte aux pommes']` ; plus d'alerte                      |
| aucune violation axe sur /compte/recettes                                           | WCAG 2.2 AA, `color-contrast` coupée                | URL atteinte ; violations `[]`                                                                                                               |

**Vérifications préalables** : la route `/recettes/nouvelle` existe (`app.routes.ts`, enfant de `''`, `requireSession`, `AddRecipeModalComponent`) ; la fiche détail (`RecipeDetailModalComponent`) est montée dans `App`, donc ouvrable depuis `/compte/recettes` par `RecipeService.openRecipeDetail` ; la suppression de la fiche utilise `window.confirm`, repris ici.

**Contrat posé par ce RED (libellés non fixés au plan)** : lien de nav « Mes recettes » → `/compte/recettes` ; `section` nommée par un `h2` « Mes recettes » (focus d'arrivée) ; une liste (`ul`/`li`) dont chaque item porte un `h3` = titre ; ouverture du détail par un `button` dont le nom accessible est exactement le titre ; bouton « Supprimer <titre> » (nom accessible ; seulement si `canEdit`) confirmé par `window.confirm` ; après suppression, rechargement de la ressource (pas de retrait optimiste) ; état vide : lien « Créer ma première recette » ; `hasMore` : « Seules vos 100 recettes les plus récentes sont affichées. » ; erreur : `role="alert"` « Impossible de charger vos recettes. » + bouton « Réessayer ». Côté API : `GET /api/me/recipes` → `{ recipes, hasMore }`, borne 100.

**Sweeps** : aucun contrat existant modifié (méthode de port et route ajoutées) ; `grep` de `RecipeStore` dans `server/**` : seules implémentations `store.ts` et `drizzle-store.ts`, couvertes par le contrat partagé ; `account-page.spec.ts` (nav « Rubriques du compte ») reste vert, ses assertions filtrant sur `aria-current`.

**Scaffold dû au GREEN (exception typecheck)** : `RecipeStore.listOwnedBy(ownerId: UserId, limit: number): Promise<StoredRecipe[]>` dans `server/store.ts` (acté au § 2 du Plan technique). Tant qu'il manque, `pnpm typecheck` échoue sur les 4 appels de `server/store.spec.ts` (TS2339) et `pnpm lint` sur 7 erreurs `no-unsafe-*` qui en découlent, au même endroit ; à l'exécution, les 8 tests de contrat tombent en `TypeError: store.listOwnedBy is not a function`. Aucune autre erreur de type ni de lint. Le contrôle de la route ne dépend pas de `MyRecipesResponseSchema` (schéma de test strict local, comme `FavoriteIdsResponseSchema` dans `app.spec.ts`) ; le schéma partagé sera exercé côté front par la gateway.

RED confirmé via la commande test du profil le 2026-11-07 22:01 : `pnpm format:check` vert ; `pnpm typecheck` rouge sur le seul scaffold ci-dessus ; `pnpm lint` 7 erreurs, toutes sur ce scaffold ; `pnpm test` (front) **10 failed / 614 total** (tous nouveaux ; 604 existants verts) ; `pnpm test:server` **14 failed / 422 total** (tous nouveaux ; 408 existants verts). Total tranche : 24 failed / 1036 total. Nature des échecs : front — `expected '/' to be '/compte/recettes'` (route absente, repli `**`) ×9 et `Unable to find … role "link" and name "Mes recettes"` ×1 ; serveur — `expected 404 to be 200` ×5, `expected 404 to be 401` ×1 (route absente), `TypeError: store.listOwnedBy is not a function` ×8 (scaffold). Aucune erreur de harnais ni de module.

Adaptation du harnais après GREEN (2026-11-07) : `features/account/testing/account-app.harness.ts` — `openAccountApp(url, session, onArrival)` répond aux requêtes d'arrivée de la page avant `whenStable()` (une requête `HttpClient` ou un `resource` en vol retient la stabilité) ; `respond(...requêtes)` attend l'émission de chaque requête (`vi.waitFor` + `expectOne`), y répond dans l'ordre puis stabilise. `my-recipes-page.spec.ts` : 4 sites `expectOne(…).flush(…)` + `settle()` repointés vers `onArrival`/`respond` — aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée (chaque `expectOne` reste exigé, via `respond`). Résultat : `pnpm test` 614 passed / 614 total, `pnpm test:server` 422 passed / 422 total, `pnpm typecheck` et `pnpm lint` verts.

#### Compléments après GREEN (tranche 2)

| Fichier                                                     | Test                                                                              | Scénario                                                                                                                                      | Assertions clés                                                     | Preuve                                                                                                                                                          |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/store.spec.ts` (`describe.each` mémoire + Postgres) | départage deux recettes publiées au même instant par id décroissant               | 3 recettes au même `createdAt`, ids `…001`, `…003`, `…002` (dans cet ordre d'insertion) fixés par `crypto.randomUUID` doublé (frontière UUID) | ids lus = `[…003, …002, …001]`                                      | **RED — bug reproduit** sur les deux implémentations : mémoire `[…002, …003, …001]` (ordre d'insertion inversé), Postgres `[…001, …003, …002]` (ordre physique) |
| `my-recipes-page.spec.ts`                                   | garde la recette dans la liste sans la recharger quand la suppression échoue      | confirmation acceptée, `DELETE` 500                                                                                                           | aucun `GET /api/me/recipes` en plus ; titres inchangés              | mutant F6 tué                                                                                                                                                   |
| `my-recipes-page.spec.ts`                                   | ne redemande pas mes recettes au serveur après une déconnexion depuis la rubrique | « Se déconnecter » depuis `/compte/recettes`                                                                                                  | URL `/connexion?returnUrl=%2Fcompte` ; aucun `GET /api/me/recipes`  | mutant F7 tué                                                                                                                                                   |
| `my-recipes-page.spec.ts` (test existant complété)          | invite à créer une première recette…                                              | `recipes: []`                                                                                                                                 | texte « Vous n’avez encore publié aucune recette. » en plus du lien | mutant F8 tué                                                                                                                                                   |

**Mutants** (copie sauvegardée, mutation, test ciblé, restauration `command cp -f`, md5 identique à l'origine) :

| #   | Fichier              | Mutation                                 | md5 avant → mutant → restauré        | Tué par                                                                                              |
| --- | -------------------- | ---------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| S1  | `account-routes.ts`  | `hasMore` `>` → `>=`                     | `883e825d` → `2c6d01d2` → `883e825d` | existant « … hasMore false pour 100 recettes »                                                       |
| S2  | `account-routes.ts`  | `slice(0, LIMIT)` retiré                 | `883e825d` → `61c11170` → `883e825d` | existant « … hasMore true pour 101 recettes »                                                        |
| S3  | `account-routes.ts`  | `requireUser` retiré                     | `883e825d` → `0b2e6d15` → `883e825d` | 6 tests existants (`expected 500 to be 401/200`)                                                     |
| S4  | `drizzle-store.ts`   | `where owner_id` retiré                  | `6bab93a3` → `6443f2d9` → `6bab93a3` | 4 tests existants `listOwnedBy` (Postgres)                                                           |
| F1  | `my-recipes-page.ts` | `@if (recipe.canEdit)` → `@if (true)`    | `a1ce029d` → `37da02ac` → `a1ce029d` | existant « ne propose « Supprimer » que… »                                                           |
| F2  | `my-recipes-page.ts` | `reload()` après suppression retiré      | `a1ce029d` → `ee972aae` → `a1ce029d` | existant « supprime … puis recharge »                                                                |
| F3  | `my-recipes-page.ts` | retour de `confirm` ignoré               | `a1ce029d` → `fbd61aec` → `a1ce029d` | existant « ne supprime rien quand la confirmation est refusée »                                      |
| F4  | `my-recipes-page.ts` | « Réessayer » sans `reload()`            | `a1ce029d` → `892c9dbe` → `a1ce029d` | existant « annonce l’échec du chargement et réessaie »                                               |
| F5  | `my-recipes-page.ts` | `appFocusOnArrival` retiré du `h2`       | `a1ce029d` → `5f6c80ef` → `a1ce029d` | existant « mène à la rubrique … titre focalisé »                                                     |
| F6  | `my-recipes-page.ts` | `reload()` même si la suppression échoue | `a1ce029d` → `db7d20b7` → `a1ce029d` | nouveau (point 3) — tué par **timeout 5 s** : le `GET` en vol bloque `whenStable` avant `expectNone` |
| F7  | `my-recipes-page.ts` | `params` toujours défini (`{ user: … }`) | `a1ce029d` → `e18e33d1` → `a1ce029d` | nouveau (point 4) — `found 1` sur `expectNone`                                                       |
| F8  | `my-recipes-page.ts` | texte de l'état vide modifié             | `a1ce029d` → `b99a53db` → `a1ce029d` | test existant complété (point 5)                                                                     |

Aucun mutant survivant parmi ceux demandés : les tests T2 existants tuent S1–S4 et F1–F5 sans ajout.

RED confirmé via la commande test du profil le 2026-11-07 22:34 : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) 616 passed / 616 total ; `pnpm test:server` **2 failed / 424 total** — uniquement « départage … par id décroissant » (mémoire + Postgres), échec d'égalité profonde sur l'ordre des ids, aucune erreur de harnais.

### Tranche 3 — je retrouve et je retire mes favoris

**Front — `src/app/features/account/ui/my-favorites-page.spec.ts`** (neuf ; App complète via `openAccountApp`, catalogue `GET /api/recipes` et `GET /api/me/favorites` répondus à l'arrivée, recettes construites par `aRecipe`, requêtes favoris via `features/favorites/testing/favorites-http.ts`). Catalogue servi : `[soupe, gratin, tarte]`.

| Test                                                                                | Scénario                                                    | Assertions clés                                                                                                                                                    |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| mène à la rubrique depuis la navigation du compte, marquée active et titre focalisé | clic « Mes favoris » depuis `/compte/informations`          | URL `/compte/favoris` ; seuls liens `aria-current="page"` = `['Mes favoris']`, `href` `/compte/favoris` ; focus sur `h2` « Mes favoris »                           |
| liste les seuls favoris du compte, dans l'ordre du catalogue                        | favoris `['tarte', 'recette-disparue', 'soupe']`            | `h3` des `listitem` de la `region` « Mes favoris » = `['Soupe au pistou', 'Tarte aux pommes']` (ordre de `RecipeService.favoriteRecipes`, id inconnu ignoré)       |
| présente sur chaque favori un bouton de retrait enfoncé, nommé d'après la recette   | favoris `['tarte', 'soupe']`                                | boutons `/^Ma liste : /` = `['Ma liste : Soupe au pistou', 'Ma liste : Tarte aux pommes']`, `aria-pressed` `['true', 'true']` (directive `FavoriteToggle`)         |
| retire un favori de la liste sans recharger la page et le retire du compte          | clic « Ma liste : Tarte aux pommes », puis `DELETE` → 204   | liste `['Soupe au pistou']` **avant** la réponse (optimiste) et après ; `DELETE /api/me/favorites/tarte` émis ; URL inchangée ; même nœud `h2` (page non remontée) |
| rétablit le favori et annonce l'échec quand le serveur refuse le retrait            | même clic, `DELETE` → 500 problem+json                      | liste `['Soupe au pistou', 'Tarte aux pommes']` ; alertes non vides de l'app = `['Le service est indisponible. Réessayez plus tard.']` (store + `LiveRegion`)      |
| invite à parcourir le catalogue quand le compte n'a aucun favori                    | favoris `[]`                                                | aucun `listitem` ; texte « Vous n’avez encore aucun favori. » ; lien « Parcourir le catalogue » `href="/"` ; clic → `router.url === '/'`                           |
| aucune violation axe sur /compte/favoris                                            | WCAG 2.2 AA, `color-contrast` coupée, deux favoris affichés | URL atteinte ; violations `[]`                                                                                                                                     |

**Vérifications préalables** : aucune route serveur nouvelle au plan pour T3 (`GET`/`PUT`/`DELETE /api/me/favorites` existent) → pas de test serveur. `RecipeService.favoriteRecipes` = catalogue filtré par `FavoritesStore.ids()`, donc ordre du catalogue. Échec d'écriture : `FavoritesStore.toggle` rétablit l'état et notifie `failureMessage(cause)` (500 → « Le service est indisponible. Réessayez plus tard. »), affiché par le `role="alert"` de `LiveRegion` monté dans `App`. Ouverture du détail : non prévue par le plan pour T3, non testée.

**Contrat posé par ce RED (libellés non fixés au plan)** : lien de nav « Mes favoris » → `/compte/favoris` (route enfant `favoris` à ajouter) ; `section` nommée par un `h2` « Mes favoris » (focus d'arrivée) ; une liste (`ul`/`li`) dont chaque item porte un `h3` = titre ; retrait par un `button[appFavoriteToggle]` (nom « Ma liste : <titre> ») ; état vide : texte « Vous n’avez encore aucun favori. » + lien « Parcourir le catalogue » vers `/`.

**Sweeps** : aucun contrat existant modifié ; `account-page.spec.ts` et `my-recipes-page.spec.ts` filtrent la nav sur `aria-current`, restent verts avec un lien de plus ; aucune occurrence préalable de `/compte/favoris` ni « Mes favoris » dans `src/**` ou `server/**`.

RED confirmé via la commande test du profil le 2026-11-08 10:02 (après `pnpm ng cache clean`) : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) **7 failed / 623 total** (les 7 nouveaux ; 616 existants verts) ; `pnpm test:server` 424 passed / 424 total. Nature des échecs : assertions comportementales uniquement — `expected '/' to be '/compte/favoris'` ×6 (route absente, repli `**`) et `Unable to find … role "link" and name "Mes favoris"` ×1 ; aucune erreur de harnais, de module ni de typage (les requêtes d'arrivée catalogue et favoris sont émises et répondues sans timeout).

#### Compléments après GREEN (tranche 3)

**Harnais** : `account-app.harness.ts` expose `startAccountApp(url, session)` (navigue sans attendre la stabilité, requêtes d'arrivée laissées en vol) et `answer` ; `openAccountApp` = `startAccountApp` + réponses d'arrivée + `settle`, comportement inchangé pour les suites existantes.

| Fichier                     | Test                                                                                      | Scénario                                                                                                                     | Assertions clés                                                                                                                                                         | Preuve                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `my-favorites-page.spec.ts` | n’annonce pas l’absence de favoris tant que le catalogue charge                           | favoris `['soupe']` répondus, `GET /api/recipes` en vol (`catalogueState` = `loading`), puis catalogue servi                 | pendant le chargement : ni « Vous n’avez encore aucun favori. » ni lien « Parcourir le catalogue » ; après : titres `['Soupe au pistou']`                               | **RED — bug reproduit** : `expected [ <p …>, …(1) ] to deeply equal [ null, null ]` |
| `my-favorites-page.spec.ts` | annonce l’échec du chargement au lieu d’un faux « aucun favori », puis réessaie           | `GET /api/recipes` → 500 (`catalogueState` = `unavailable`), clic « Réessayer », catalogue servi                             | alertes = `['Impossible de charger vos favoris.']`, pas de message vide ; « Réessayer » émet un nouveau `GET /api/recipes` ; titres `['Soupe au pistou']`, alertes `[]` | **RED — bug reproduit** : `expected [] to deeply equal [ Array(1) ]`                |
| `my-favorites-page.spec.ts` | ne perd pas le focus au retrait de « $title » : il passe au favori $side (`it.each`)      | favoris `[soupe, gratin, tarte]` ; retrait de Gratin (suivant → Tarte) / de Tarte (dernier → précédent Gratin), `DELETE` 204 | `document.activeElement` = bouton « Ma liste : Tarte aux pommes » / « Ma liste : Gratin dauphinois »                                                                    | **RED ×2** : `expected <body> to be <button …>`                                     |
| `my-favorites-page.spec.ts` | ne perd pas le focus quand le retrait vide la liste : il revient au titre « Mes favoris » | favoris `['soupe']`, retrait, `DELETE` 204                                                                                   | `document.activeElement` = `h2` « Mes favoris »                                                                                                                         | **RED** : `expected <body> to be <h2 tabindex="-1" …>`                              |

**Contrat posé (libellés fixés)** : alerte `role="alert"` « Impossible de charger vos favoris. » + bouton « Réessayer » dans la `region` « Mes favoris », branché sur la méthode existante `RecipeService.reloadCatalogue()` (pas de nouveau contrat de service) ; pendant `catalogueState` = `loading`, aucun état vide (contenu de chargement libre, non asserté) ; état vide seulement catalogue prêt (`ready`/`empty`) sans favori. Focus au retrait : bouton de retrait de l’élément suivant, sinon du précédent, sinon `h2` « Mes favoris ». À aligner sur `catalog-page.ts`, qui pilote déjà son écran d’erreur par `catalogueUnavailable()` / `reloadCatalogue()` / `catalogueRetrying()`.

**Mutants** (copie sauvegardée dans le scratchpad, mutation, `my-favorites-page.spec.ts` ciblé, restauration `command cp -f`, md5 restauré identique, `git diff --stat` applicatif identique avant/après) :

| #   | Fichier                | Mutation                                       | md5 avant → mutant → restauré        | Tué par (tests T3 existants)                                               |
| --- | ---------------------- | ---------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------- |
| F1  | `my-favorites-page.ts` | `appFocusOnArrival` retiré du `h2`             | `1d70ea53` → `18a01d38` → `1d70ea53` | « mène à la rubrique … titre focalisé »                                    |
| F2  | `my-favorites-page.ts` | `@if (favorites.length === 0)` → `!== 0`       | `1d70ea53` → `9c322a3a` → `1d70ea53` | 5 existants (liste, boutons, retrait, rétablissement, état vide)           |
| F3  | `my-favorites-page.ts` | `routerLink="/"` → `"/compte"`                 | `1d70ea53` → `4cb4d588` → `1d70ea53` | « invite à parcourir le catalogue … »                                      |
| F4  | `account-page.ts`      | entrée `/compte/favoris` retirée de `sections` | `dd1a169d` → `bb1e059d` → `dd1a169d` | « mène à la rubrique depuis la navigation du compte … »                    |
| F5  | `my-favorites-page.ts` | `[appFavoriteToggle]` retiré (bouton inerte)   | `1d70ea53` → `d6decedb` → `1d70ea53` | 4 existants (boutons enfoncés, retrait, rétablissement, axe `button-name`) |

Aucun mutant survivant : pas de test ajouté au titre des mutations.

RED confirmé via la commande test du profil le 2026-11-08 10:17 (après `pnpm ng cache clean`) : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) **5 failed / 628 total** (les 5 nouveaux ; 623 existants verts) ; `pnpm test:server` 424 passed / 424 total. Nature des échecs : assertions comportementales uniquement (égalité profonde, `Object.is` sur `document.activeElement`) ; aucune erreur de harnais, de module ni de typage.

### Tranche 4 — je change ou je définis mon mot de passe

**Serveur — `server/auth/auth.spec.ts`** (`describe.each` mémoire + Postgres PGlite ; compte « sans mot de passe » = compte créé par l'ouverture d'un lien magique, aucune ligne `account` ; horloge : `vi.useFakeTimers({ toFake: ['Date'] })` + `vi.setSystemTime`, ADR-0001)

| Test                                                                                       | Scénario                                                                 | Assertions clés                                                                                                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ |
| remplace le mot de passe : l'ancien est refusé à la connexion, le nouveau accepté          | `change-password` avec le bon mot de passe actuel                        | 200 ; `sign-in/email` ancien → 401, nouveau → 200 + cookie — **vert par construction** (Better Auth), garde-fou de non-régression          |
| refuse 400 INVALID_PASSWORD un mot de passe actuel erroné, mot de passe inchangé           | mauvais actuel                                                           | 400 `{ code: 'INVALID_PASSWORD' }` ; ancien → 200, nouveau → 401 — **vert par construction**                                               |
| refuse 400 PASSWORD_TOO_SHORT un nouveau mot de passe de 11 caractères                     | `pistou-1234`                                                            | 400 `{ code: 'PASSWORD_TOO_SHORT' }` ; ancien → 200, `pistou-1234` → 401 — **vert par construction**                                       |
| déconnecte les autres appareils sur demande, garde la session courante, sans jeton         | 2ᵉ session ouverte par `sign-in/email`, puis `revokeOtherSessions: true` | 200 ; champ `token` absent/nul ; `get-session` cookie courant (réécrit) → email d'Ana ; second cookie → `null` — **vert par construction** |
| définit le mot de passe sur une session fraîche : 204, puis connexion email + mot de passe | lien magique ouvert, `POST /api/me/password { newPassword }`             | 204, corps vide ; `sign-in/email` avec le nouveau → 200 + cookie                                                                           |
| accepte encore une session ouverte il y a 9 min 59 s                                       | session ouverte à t0, requête à t0 + 599 s                               | 204 ; connexion avec le nouveau → 200                                                                                                      |
| refuse 403 REAUTH_REQUIRED une session ouverte il y a 10 min 1 s                           | session ouverte à t0, requête à t0 + 601 s                               | 403 problem+json `{ status: 403, code: 'REAUTH_REQUIRED' }` ; connexion avec ce mot de passe → 401 (rien défini)                           |
| refuse 400 PASSWORD_ALREADY_SET à un compte qui a déjà un mot de passe                     | compte inscrit par email + mot de passe                                  | 400 problem+json `{ status: 400, code: 'PASSWORD_ALREADY_SET' }` ; ancien → 200, nouveau → 401                                             |

**Serveur — `server/account/account-routes.spec.ts`** (`buildTestApp`, mémoire ; nouvelle aide partagée `openMagicLinkSession` dans `server/testing/session.ts`)

| Test                                                             | Scénario                                            | Assertions clés                                                                          |
| ---------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| refuse 401 problem+json sans session                             | aucun cookie                                        | 401, problem+json, `title: 'Authentification requise'`                                   |
| refuse 400 problem+json un mot de passe %s, sans le définir (×2) | 11 caractères, 129 caractères (compte lien magique) | 400 problem+json `errors: [{ path: 'newPassword' }]` ; connexion avec cette valeur → 401 |
| refuse 400 problem+json un corps JSON illisible                  | `'{"newPassword": '`                                | 400, problem+json                                                                        |
| refuse 415 problem+json un mot de passe envoyé en formulaire     | `application/x-www-form-urlencoded`, même origine   | 415, problem+json ; connexion avec ce mot de passe → 401                                 |
| refuse 403 une demande avec cookie venue d'une origine étrangère | `Origin: https://evil.example`, `text/plain`        | 403 ; connexion → 401 — **vert par construction** (`csrf()` Hono sur `/api/*`)           |

**Serveur — `server/auth/auth-routes.spec.ts`** (bucket `auth`, horloge figée)

| Test                                                                    | Scénario                                                                  | Assertions clés                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| répond 429 au 11ᵉ changement de mot de passe de la minute pour une IP   | 10 `change-password` (actuel erroné) puis un 11ᵉ ; autre IP               | 10 × 400 ; 429 + `Retry-After: 30` + problem+json ; autre IP 400 |
| compte le changement de mot de passe dans le budget de connexion        | 10 `sign-in/email` puis `change-password`                                 | 10 × 401 ; 429                                                   |
| répond 429 à la 11ᵉ définition de mot de passe de la minute pour une IP | 10 `POST /api/me/password` (compte à mot de passe) puis un 11ᵉ ; autre IP | 10 × 400 (`PASSWORD_ALREADY_SET`) ; 429 ; autre IP 400           |
| compte la définition de mot de passe dans le budget de connexion        | 10 `sign-in/email` puis `POST /api/me/password`                           | 10 × 401 ; 429                                                   |

**Front — `src/app/features/account/ui/security-page.spec.ts`** (neuf ; App complète via `openAccountApp`, arrivée sur `/compte/securite` = `GET /api/auth/list-accounts` répondu par `linkedAccounts(...)` ; lignes construites par `aLinkedAccount` / `aPasswordAccount` / `aGoogleAccount` (`features/account/testing/linked-account.builder.ts`, forme brute Better Auth) ; `BrowserLocation` doublé ; requêtes en vol lues par `pending(...)` avant réponse)

| Test                                                                                           | Scénario                                                                 | Assertions clés                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| mène à la rubrique depuis la navigation du compte, marquée active et titre focalisé            | clic « Sécurité » depuis `/compte/informations`                          | URL `/compte/securite` ; seuls liens `aria-current="page"` = `['Sécurité']`, `href` `/compte/securite` ; focus sur `h2` « Sécurité »                                                                                                |
| propose de changer le mot de passe avec les champs du gestionnaire de mots de passe            | ligne `credential`                                                       | `region` « Changer mon mot de passe » : « Mot de passe actuel » `autocomplete="current-password"`, « Nouveau mot de passe » `new-password`, case « Déconnecter mes autres appareils » décochée ; pas de « Définir un mot de passe » |
| envoie le mot de passe actuel, le nouveau et le choix de déconnecter les autres appareils (×2) | case décochée / cochée, « Changer le mot de passe »                      | corps `toEqual({ currentPassword, newPassword, revokeOtherSessions: false / true })`                                                                                                                                                |
| annonce le changement, rafraîchit la session et vide les champs                                | 200 puis `get-session`                                                   | `get-session` émis (`SessionStore.refresh()`) ; `role="status"` = « Votre mot de passe a été changé. » ; les deux champs vides                                                                                                      |
| rattache au champ du mot de passe actuel le refus d'un mot de passe erroné                     | 400 `{ code: 'INVALID_PASSWORD' }`                                       | « Mot de passe actuel » `aria-invalid="true"`, `aria-describedby` = « Le mot de passe actuel est incorrect. » ; aucun `get-session`                                                                                                 |
| refuse un nouveau mot de passe de 11 caractères sans appeler le serveur                        | `pistou-1234`                                                            | aucun `change-password` ; « Nouveau mot de passe » invalide, message « Le mot de passe doit contenir au moins 12 caractères. »                                                                                                      |
| ne présente aucune violation axe avec une erreur affichée sur le mot de passe actuel           | même refus                                                               | champ invalide ; violations `[]`                                                                                                                                                                                                    |
| propose de définir un mot de passe à un compte %s (×2)                                         | `[]` (lien magique), `[google]`                                          | `region` « Définir un mot de passe » : « Nouveau mot de passe » `new-password`, pas de « Mot de passe actuel » ; pas de « Changer mon mot de passe »                                                                                |
| définit le mot de passe puis propose de le changer                                             | « Définir le mot de passe » → 204, puis `list-accounts` → `[credential]` | corps `toEqual({ newPassword })` ; `list-accounts` rechargé ; statut « Votre mot de passe a été défini. » ; « Changer mon mot de passe » présent, « Définir… » absent                                                               |
| refuse un mot de passe de 11 caractères sans appeler le serveur                                | `pistou-1234` sur « Définir »                                            | aucun `POST /api/me/password` ; champ invalide, même message                                                                                                                                                                        |
| propose de se reconnecter par lien magique, sans Google pour un compte qui n'y est pas lié     | 403 `{ code: 'REAUTH_REQUIRED' }`, comptes `[]`                          | `region` « Confirmez votre identité » ; focus sur son titre ; bouton « Recevoir un lien de connexion » ; aucun « Continuer avec Google »                                                                                            |
| envoie le lien de reconnexion à l'adresse du compte, avec retour sur la rubrique Sécurité      | clic « Recevoir un lien de connexion »                                   | corps `toEqual({ email: 'ana@example.com', callbackURL: '/compte/securite', errorCallbackURL: '/compte/securite' })` ; statut « Un lien de connexion a été envoyé à ana@example.com. »                                              |
| propose Google à un compte qui y est lié et y emmène le navigateur                             | comptes `[google]`, `REAUTH_REQUIRED`, « Continuer avec Google »         | corps `sign-in/social` `toEqual({ provider: 'google', callbackURL: '/compte/securite', errorCallbackURL: '/compte/securite', disableRedirect: true })` ; `assign` appelé une fois avec l'URL Google                                 |
| ne présente aucune violation axe avec le panneau de reconnexion affiché                        | panneau ouvert, Google lié                                               | violations `[]`                                                                                                                                                                                                                     |
| lit les méthodes de connexion du compte une seule fois à l'arrivée                             | arrivée                                                                  | après l'unique `list-accounts` d'arrivée, aucun autre                                                                                                                                                                               |

**Contrat posé par ce RED (libellés et choix non fixés au plan)** : lien de nav « Sécurité » → `/compte/securite` (à ajouter à `sections`) ; méthodes lues par `GET /api/auth/list-accounts` (route Better Auth du § 0 ; `hasPassword` = une ligne `providerId: 'credential'`, Google lié = une ligne `google`) ; sous-sections `<section aria-labelledby>` + `h3` : « Changer mon mot de passe » (champs « Mot de passe actuel » / « Nouveau mot de passe », case « Déconnecter mes autres appareils », bouton « Changer le mot de passe ») ou « Définir un mot de passe » (champ « Nouveau mot de passe », bouton « Définir le mot de passe ») ; messages : « Votre mot de passe a été changé. », « Votre mot de passe a été défini. » (région de statut existante), « Le mot de passe actuel est incorrect. » (sur le champ), « Le mot de passe doit contenir au moins 12 caractères. » (règle existante de `auth-form-rules.ts`) ; `ReauthPanel` = `region` « Confirmez votre identité » focalisée à l'ouverture, bouton « Recevoir un lien de connexion » (lien magique vers l'email de la session, `callbackURL` **et** `errorCallbackURL` = `/compte/securite` : un échec renvoyé vers `/connexion` serait rebondi par `requireAnonymous`), bouton « Continuer avec Google » seulement si Google est lié (`sign-in/social`, mêmes retours, `BrowserLocation.assign`), statut « Un lien de connexion a été envoyé à <email>. ». Serveur : `POST /api/me/password` → 204 sans corps ; erreurs problem+json avec `code` (`REAUTH_REQUIRED` 403, `PASSWORD_ALREADY_SET` 400) ; corps validé `newPassword` 12–128 (400 `errors[].path = 'newPassword'`), JSON illisible 400, formulaire 415 ; `/change-password` et `POST /api/me/password` dans le bucket `auth`.

**Sweep états seedés** : l'arrivée sur `/compte/securite` émet désormais `list-accounts`, et une requête en vol retient `whenStable()`. `grep` de `/compte/securite` sur `src/**` : deux tests existants y arrivent connectés — `account-page.spec.ts` « ramène le visiteur… une fois connecté » et « place le focus sur le titre de la section Sécurité… ». Le troisième (« envoie un visiteur se connecter… ») arrive anonyme, sans requête, inchangé. Côté serveur, `freshAge: 600` : seul consommateur testé de la fraîcheur, `list-sessions` dans « n'expose aucun jeton dans la liste des sessions » (session neuve, reste verte).

Adaptation mécanique : `account-app.harness.ts` (paramètre `providers` de `openAccountApp`/`startAccountApp`, `pending(requête)` exposé, `signInAs(body, onArrival)`), `account-page.spec.ts` — 2 sites repointés (arrivée répondue par `linkedAccounts([aPasswordAccount()])`), aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée. Ces 2 tests sont rouges en RED (`list-accounts` attendue, non émise) et repassent au vert avec la page.

RED confirmé via la commande test du profil le 2026-11-08 10:41 (après `pnpm ng cache clean`) : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) **19 failed / 645 total** (17 nouveaux + 2 existants adaptés ; 626 verts) ; `pnpm test:server` **17 failed / 450 total** (tous nouveaux ; 9 nouveaux verts par construction, 424 existants verts). Total tranche : 36 failed / 1095 total. Nature des échecs : front — `Expected one matching request for criteria "GET /api/auth/list-accounts", found none` ×18 (la page n'émet pas encore la lecture des méthodes) et `Unable to find … role "link" and name "Sécurité"` ×1 ; serveur — `expected 404 to be 204/400/401/403/415` ×13 (route absente), `expected [404 ×10] to deeply equal [400 ×10]` ×1, `expected 400 to be 429` ×2 et `expected 404 to be 429` ×1 (bucket absent). Aucune erreur de harnais, de module ni de typage.

#### Compléments après GREEN (tranche 4)

**Oracle corrigé (coordination)** : `account-routes.spec.ts`, « refuse 400 problem+json un mot de passe de 11 / 129 caractères » — la connexion avec la valeur refusée ne prouvait rien à 129 caractères (Better Auth répond `PASSWORD_TOO_LONG` avant de chercher le compte). Preuve retenue : un `POST /api/me/password` valide juste après répond 204 (un mot de passe défini aurait donné `PASSWORD_ALREADY_SET`). Assertion conservée, non relâchée ; commentaire ramené à une ligne.

| Fichier                                                         | Test                                                                                         | Scénario                                                                                                  | Assertions clés                                                                                                                                                                        | Preuve                                                                              |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `server/auth/auth.spec.ts` (`describe.each` mémoire + Postgres) | refuse 403 REAUTH_REQUIRED une session ouverte il y a 10 min exactement (×2)                 | session ouverte à t0, requête à t0 + 600 s                                                                | 403 `{ status: 403, code: 'REAUTH_REQUIRED' }` ; connexion avec ce mot de passe → 401                                                                                                  | mutant S1 tué (seuls ces 2 tests le tuent)                                          |
| `security-page.spec.ts`                                         | refuse un mot de passe actuel vide sans appeler le serveur et le dit sur le champ            | « Mot de passe actuel » vide, nouveau valide                                                              | aucun `change-password` ; `aria-invalid="true"` ; `aria-describedby` = « Saisissez votre mot de passe actuel. » ; focus sur le champ                                                   | mutant C3 tué                                                                       |
| `security-page.spec.ts`                                         | place le focus sur le mot de passe actuel quand le serveur le refuse                         | 400 `INVALID_PASSWORD`                                                                                    | `document.activeElement` = « Mot de passe actuel »                                                                                                                                     | **RED — comportement absent** : `expected <button type="submit" …> to be <input …>` |
| `security-page.spec.ts`                                         | annonce dans la section le refus du changement après %s, sans rafraîchir la session (×2)     | 429 `Retry-After: 30`, 500                                                                                | alertes de la région « Changer mon mot de passe » = `['Trop de tentatives. Réessayez dans 30 secondes.']` / `['La modification a échoué. Réessayez plus tard.']` ; aucun `get-session` | mutant C4a tué                                                                      |
| `security-page.spec.ts`                                         | annonce dans la section le refus de la définition après %s, sans recharger les méthodes (×2) | 429, 500 sur `POST /api/me/password`                                                                      | mêmes messages dans la région « Définir un mot de passe » ; aucun `list-accounts` relancé                                                                                              | mutant C4b tué                                                                      |
| `security-page.spec.ts`                                         | annonce l'échec de l'envoi du lien de reconnexion après %s (×2)                              | `ReauthPanel`, lien magique → 500 / 429                                                                   | alertes du panneau = `['L’envoi a échoué. Réessayez plus tard.']` / `['Trop de tentatives. Réessayez dans 30 secondes.']` (`signInFailureMessage`)                                     | mutant C2a tué                                                                      |
| `security-page.spec.ts`                                         | annonce l'échec de la reconnexion Google (%s) sans quitter la page (×3)                      | `sign-in/social` → 404 `PROVIDER_NOT_FOUND`, 500, URL hors de Google (`accounts.google.com.evil.example`) | alertes du panneau = `['La connexion Google est indisponible pour le moment.']` / `['La connexion a échoué. Réessayez plus tard.']` ×2 ; `assign` jamais appelé                        | mutant C2b tué                                                                      |
| `security-page.spec.ts`                                         | annonce l'échec de la lecture des méthodes de connexion et la relance à la demande           | `list-accounts` → 500, clic « Réessayer », puis `[credential]`                                            | alertes de la région « Sécurité » = `['Impossible de charger vos méthodes de connexion.']` ; nouveau `list-accounts` ; « Changer mon mot de passe » présent ; alertes `[]`             | **RED — comportement absent** : `expected [] to deeply equal [ Array(1) ]`          |

**Contrat posé (libellés fixés)** : échec de lecture des méthodes → `role="alert"` « Impossible de charger vos méthodes de connexion. » + bouton « Réessayer » dans la `region` « Sécurité », qui relance `list-accounts` ; après un refus serveur rattaché à un champ (`INVALID_PASSWORD`), le focus va sur ce champ.

**Mutants** (copie dans le scratchpad `t4/`, mutation par remplacement exact unique, spec ciblée, restauration `command cp -f`, md5 restauré identique ; `md5sum -c` des 20 fichiers applicatifs du diff et `git diff --stat` applicatif identiques avant/après) :

| #   | Fichier                    | Mutation                                                   | md5 avant → mutant → restauré        | Tué par                                                                                       |
| --- | -------------------------- | ---------------------------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------- |
| S1  | `auth.ts`                  | fraîcheur `>=` → `>`                                       | `30308051` → `1ea838ff` → `30308051` | nouveau « … 10 min exactement » (×2)                                                          |
| S2  | `auth.ts`                  | contrôle de fraîcheur déplacé après `auth.api.setPassword` | `30308051` → `4cf3a982` → `30308051` | existant « … 10 min 1 s » (×2) + nouveau « … 10 min exactement » (×2)                         |
| S3  | `auth-routes.ts`           | `authLimit` retiré de `/change-password`                   | `4b2def7e` → `031f1530` → `4b2def7e` | existants « 429 au 11ᵉ changement… » et « compte le changement… dans le budget de connexion » |
| S4  | `account-routes.ts`        | `requireUser` retiré de `POST /password`                   | `93fa76aa` → `f81fd432` → `93fa76aa` | existant « refuse 401 problem+json sans session »                                             |
| S5  | `account-routes.ts`        | `code: 'REAUTH_REQUIRED'` retiré du 403                    | `93fa76aa` → `2b9014d4` → `93fa76aa` | existant « … 10 min 1 s » (×2) + nouveau « … 10 min exactement » (×2)                         |
| F1  | `login-methods.ts`         | `hasPassword` lit `google` au lieu de `credential`         | `189a8e51` → `a8031774` → `189a8e51` | 17 tests (formulaire inversé), dont « … lié à Google seulement »                              |
| F2  | `reauth-panel.ts`          | `callbackURL` du lien magique → `/`                        | `4a2da8b3` → `8a8ac86b` → `4a2da8b3` | existant « envoie le lien de reconnexion … rubrique Sécurité »                                |
| F3  | `reauth-panel.ts`          | `@if (security.isLinkedToGoogle())` → `@if (true)`         | `4a2da8b3` → `36e8b1c3` → `4a2da8b3` | existant « … sans Google pour un compte qui n’y est pas lié »                                 |
| F4  | `http-security.gateway.ts` | `revokeOtherSessions` toujours `false`                     | `db79cdfc` → `2d3c6a5b` → `db79cdfc` | existant « envoie … (true) »                                                                  |
| C2a | `reauth-panel.ts`          | message d'échec du lien magique non posé                   | `4a2da8b3` → `33d16170` → `4a2da8b3` | nouveaux « échec de l’envoi du lien … » (×2)                                                  |
| C2b | `reauth-panel.ts`          | message d'échec Google non posé                            | `4a2da8b3` → `a90841ff` → `4a2da8b3` | nouveaux « échec de la reconnexion Google … » (×3)                                            |
| C3  | `password-section.ts`      | `required` retiré du mot de passe actuel                   | `f610eba8` → `7d15491b` → `f610eba8` | nouveau « refuse un mot de passe actuel vide … »                                              |
| C4a | `password-section.ts`      | refus générique du changement non affiché                  | `f610eba8` → `18e42cbf` → `f610eba8` | nouveaux « refus du changement après … » (×2)                                                 |
| C4b | `password-section.ts`      | refus générique de la définition non affiché               | `f610eba8` → `e4e0c114` → `f610eba8` | nouveaux « refus de la définition après … » (×2)                                              |

Aucun mutant survivant. Les mutants S2–S5 et F1–F4 étaient déjà tués par les tests de la tranche ; seul S1 a demandé un test (borne exacte de 600 s).

RED confirmé via la commande test du profil le 2026-11-08 11:11 (après `pnpm ng cache clean`) : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) **2 failed / 657 total** — uniquement « place le focus sur le mot de passe actuel quand le serveur le refuse » (`Object.is` sur `document.activeElement`) et « annonce l’échec de la lecture des méthodes de connexion… » (égalité profonde des alertes) ; `pnpm test:server` 452 passed / 452 total. Aucune erreur de harnais, de module ni de typage.

### Tranche 5 — je vois mes sessions et je déconnecte les autres

**Serveur — `server/auth/auth.spec.ts`** (`describe.each` mémoire + Postgres PGlite ; « Appareils connectés » ; appareils ouverts par `sign-in/email` avec `user-agent` et `x-forwarded-for: 203.0.113.42` ; la session ouverte par le lien de vérification n'a pas de `user-agent` ; corps lu par un schéma **strict** local `{ id, current, userAgent (string non vide | null), createdAt, updatedAt, expiresAt }` : toute clé en trop — `token`, `ipAddress`, `userId` — fait échouer la lecture)

| Test                                                                                             | Scénario                                                                    | Assertions clés                                                                                                                                     |
| ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| liste les sessions actives du compte avec leur appareil, la courante marquée (×2)                | session de vérification + iPhone Safari + Windows Edge, lecture depuis Edge | 200 JSON ; 3 lignes = `{ current: false, userAgent: null }`, `{ false, IPHONE_SAFARI }`, `{ true, WINDOWS_EDGE }` (user-agent vide restitué `null`) |
| n'expose ni jeton ni adresse IP, même pour des sessions ouvertes il y a plus de dix minutes (×2) | 3 sessions à t0, lecture à t0 + 60 min (`Date` simulée)                     | 200 ; corps brut sans aucune des 3 valeurs de jeton (lues dans `Set-Cookie`) ni `203.0.113.42` ; schéma strict, 3 lignes                            |
| déconnecte une autre de mes sessions : 204, son cookie n'ouvre plus rien (×2)                    | `DELETE /api/me/sessions/<id iPhone>` depuis Edge                           | 204 corps vide ; `get-session` cookie iPhone → `null`, cookie Edge → Ana ; l'id absent de la liste                                                  |
| répond 404 à la révocation de la session d'un autre compte, qui reste ouverte (×2)               | Ana révoque l'id de la session de Bob                                       | 404 problem+json ; `get-session` de Bob → Bob                                                                                                       |
| répond 404 à la révocation d'une session inconnue (×2)                                           | id `session-inconnue`                                                       | 404 problem+json ; les 2 sessions d'Ana toujours listées                                                                                            |
| refuse 409 CURRENT_SESSION la révocation de la session courante, qui reste ouverte (×2)          | id de la session courante                                                   | 409 problem+json `{ status: 409, code: 'CURRENT_SESSION' }` ; `get-session` → Ana                                                                   |
| ne garde que la session courante après la déconnexion des autres appareils (×2)                  | `POST /api/auth/revoke-other-sessions` depuis Edge                          | 200 ; liste = `[{ current: true, userAgent: WINDOWS_EDGE }]` ; cookies iPhone et vérification → `null`                                              |

Non-régression `/api/auth/list-sessions` sans jeton : test existant « n'expose aucun jeton de session dans la liste des sessions de l'utilisateur » (×2), inchangé et vert.

**Serveur — `server/account/account-routes.spec.ts`** (`buildTestApp`, mémoire)

| Test                                                                                    | Scénario                                                                                      | Assertions clés                                                                                             |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| refuse 401 problem+json %s sans session (×2)                                            | `GET /api/me/sessions`, `DELETE /api/me/sessions/session-quelconque`                          | 401, problem+json, `title: 'Authentification requise'`                                                      |
| refuse 403 une révocation avec cookie venue d'une origine étrangère, sans rien révoquer | 2ᵉ session ouverte, `DELETE` de son id avec `Origin: https://evil.example`, sans content-type | 403 ; `get-session` de la 2ᵉ session → Ana (`csrf()` Hono : vert par construction une fois la liste servie) |

**Serveur — `server/auth/auth-routes.spec.ts`** (bucket `write` 60/min/IP, d'après le § 5 du plan : `DELETE /api/me/sessions/:id` et `/revoke-other-sessions` y sont listés ; horloge figée)

| Test                                                                          | Scénario                                                             | Assertions clés                                                  |
| ----------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| répond 429 à la 61ᵉ révocation d'un appareil de la minute pour une IP         | 60 `DELETE /api/me/sessions/session-inconnue` puis un 61ᵉ ; autre IP | 60 × 404 ; 429 + `Retry-After: 30` + problem+json ; autre IP 404 |
| répond 429 à la 61ᵉ déconnexion des autres appareils de la minute pour une IP | 60 `revoke-other-sessions` puis un 61ᵉ ; autre IP                    | 60 × 200 ; 429 ; autre IP 200                                    |
| compte la révocation d'un appareil dans le budget d'écriture                  | 60 `revoke-other-sessions` puis un `DELETE`                          | 60 × 200 ; 429 (budget `write` partagé)                          |

**Front — `src/app/features/account/domain/device-label.spec.ts`** (neuf, domaine pur)

| Test                         | Scénario                                                                                                                      | Assertions clés                                                                                                                                                                             |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| reconnaît %s (×6)            | iPhone Safari, iPad Safari, Android Chrome (`Mobile`), Windows Edge (porte `Chrome` et `Safari`), macOS Firefox, Linux Chrome | `toEqual` `{ device: 'mobile' \| 'tablette' \| 'ordinateur', browser: 'Safari' \| 'Chrome' \| 'Edge' \| 'Firefox', os: 'iOS' \| 'iPadOS' \| 'Android' \| 'Windows' \| 'macOS' \| 'Linux' }` |
| décrit %s comme inconnu (×3) | `null`, `''`, `curl/8.4.0`                                                                                                    | `{ device: 'inconnu', browser: null, os: null }`                                                                                                                                            |

**Front — `src/app/features/account/ui/security-page.spec.ts`** (describe « appareils connectés » ; arrivée = `list-accounts` **et** `GET /api/me/sessions`, répondu par `deviceSessions(...)` ; lignes construites par `aDeviceSession` (`features/account/testing/device-session.builder.ts`) ; réponse serveur dans le désordre `[ancienne (user-agent null, 1ᵉʳ nov.), courante (Edge Windows, 5 nov.), téléphone (Android Chrome, 7 nov. 18:30Z)]`)

| Test                                                                              | Scénario                                                                             | Assertions clés                                                                                                                                                                                  |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| liste les appareils, celui-ci d'abord puis du plus récemment actif au plus ancien | arrivée                                                                              | `region` « Appareils connectés », 3 `listitem` dans l'ordre « Edge sur Windows » / « Chrome sur Android » / « Appareil inconnu », chacun avec « Dernière activité : 5 / 7 / 1 novembre 2026 »    |
| signale en texte l'appareil utilisé et ne propose de déconnecter que les autres   | arrivée                                                                              | ligne courante = seule à contenir le texte « Cet appareil », aucun bouton ; autres lignes : bouton « Déconnecter » décrit (`aria-describedby`) par « Chrome sur Android » / « Appareil inconnu » |
| déconnecte un autre appareil et ne le retire de la liste qu'après la réponse      | « Déconnecter » sur Chrome sur Android → `DELETE /api/me/sessions/session-telephone` | ligne encore présente tant que la requête est en vol ; 204 puis liste relue → 2 lignes sans « Chrome sur Android » ; statut « L’appareil a été déconnecté. »                                     |
| déconnecte tous les autres appareils et ne garde que celui-ci                     | « Déconnecter tous les autres appareils » → `POST /api/auth/revoke-other-sessions`   | `{ status: true }` puis liste relue → 1 ligne « Cet appareil » ; bouton « Déconnecter tous les autres appareils » absent ; statut « Vos autres appareils ont été déconnectés. »                  |
| explique le refus de déconnecter l'appareil utilisé                               | `DELETE` → 409 problem+json `code: 'CURRENT_SESSION'`                                | alertes de la région = `['Vous ne pouvez pas déconnecter ici l’appareil que vous utilisez.']` (409 → `conflict`, couvert par le comportement)                                                    |
| annonce l'échec de la lecture des appareils et la relance à la demande            | `GET /api/me/sessions` → 500, « Réessayer » de la région, puis 2 sessions            | alertes = `['Impossible de charger vos appareils connectés.']` ; après relance 2 lignes, alertes `[]`                                                                                            |
| lit les appareils du compte une seule fois à l'arrivée                            | arrivée                                                                              | aucun autre `GET /api/me/sessions` après celui de l'arrivée                                                                                                                                      |
| ne présente aucune violation axe avec la liste des appareils affichée             | 3 lignes                                                                             | violations `[]`                                                                                                                                                                                  |

**Contrat posé par ce RED (libellés et choix non fixés au plan)** : `GET /api/me/sessions` → **tableau** JSON de `{ id, current, userAgent, createdAt, updatedAt, expiresAt }` (dates ISO), rien d'autre ; user-agent vide → `null` ; ordre serveur libre (l'ordre affiché est celui d'`orderSessions`) ; `DELETE /api/me/sessions/:id` → 204 sans corps / 404 problem+json (inconnue **ou** d'un autre compte, indiscernables) / 409 problem+json `code: 'CURRENT_SESSION'` ; `DELETE /api/me/sessions/:id` et `/revoke-other-sessions` dans le bucket `write` ; la déconnexion des autres passe par `POST /api/auth/revoke-other-sessions` (Better Auth). `describeDevice(ua | null)` → `{ device, browser, os }` avec `browser`/`os` `null` quand non reconnus, `'inconnu'` pour `null`, `''` et un client non navigateur. Écran : sous-section `<section aria-labelledby>` + `h3` « Appareils connectés » dans la région « Sécurité », une `listitem` par session ; libellé d'appareil « <navigateur> sur <système> », « Appareil inconnu » sinon ; « Dernière activité : <formatLongDate(updatedAt)> » ; texte « Cet appareil » sur la courante ; bouton « Déconnecter » par autre session, décrit par le libellé de son appareil ; bouton « Déconnecter tous les autres appareils », absent quand il n'y a pas d'autre session ; après chaque commande réussie, la liste est relue (pas d'optimisme) ; succès via la région de statut : « L’appareil a été déconnecté. », « Vos autres appareils ont été déconnectés. » ; 409 : « Vous ne pouvez pas déconnecter ici l’appareil que vous utilisez. » ; échec de lecture : « Impossible de charger vos appareils connectés. » + « Réessayer » dans la sous-section.

**Sweep états seedés** : l'arrivée sur `/compte/securite` émet désormais `GET /api/me/sessions`, et une requête en vol retient `whenStable()`. `grep` de `/compte/securite` sur `src/**` : `account-page.spec.ts` (2 arrivées connectées ; la 3ᵉ, anonyme, sans requête, inchangée) et `security-page.spec.ts` (`openSecurity` + 2 arrivées directes). Côté serveur : `freshAge` inchangé ; aucune suite existante ne touche `/api/me/sessions` ni `/revoke-other-sessions` (grep) ; « n'expose aucun jeton dans la liste des sessions » reste la non-régression de `list-sessions`.

Adaptation mécanique : `security-http.ts` (`DEVICE_SESSIONS`, `REVOKE_OTHER_SESSIONS`, `revokeSession(id)`, `deviceSessions(...)`), `device-session.builder.ts` (neuf), `security-page.spec.ts` — `openSecurity(accounts, sessions = [aDeviceSession()])` + 2 sites repointés (arrivée par la navigation, échec de lecture des méthodes) ; `account-page.spec.ts` — 2 sites repointés ; arrivée complétée par `deviceSessions([aDeviceSession()])`, aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée. Ces 31 tests existants sont rouges en RED (`GET /api/me/sessions` attendue, non émise) et repassent au vert avec la section.

**Scaffold dû au GREEN** : `describeDevice` (`src/app/features/account/domain/device-label.ts`, absent) — seul échec de `pnpm typecheck` (`TS2307 Cannot find module './device-label'`) et de `pnpm lint` (2 × `no-unsafe-call` sur ce symbole non résolu). Le builder Angular refusant de compiler la suite entière tant que le module manque, la preuve front est prise avec `pnpm test --exclude app/features/account/domain/device-label.spec.ts` ; les 9 tests de `describeDevice` entrent au GREEN.

RED confirmé via la commande test du profil le 2026-11-08 11:35 (après `pnpm ng cache clean`) : `pnpm format:check` vert ; `pnpm typecheck` et `pnpm lint` rouges **uniquement** sur `describeDevice` (scaffold dû au GREEN) ; `pnpm test` (front, hors `device-label.spec.ts`) **39 failed / 665 total** (8 nouveaux + 31 existants adaptés ; 626 verts) ; `pnpm test:server` **20 failed / 472 total** (tous nouveaux ; 452 existants verts). Total tranche : 59 failed / 1137 total, + 9 tests `describeDevice` non compilables. Nature des échecs : front — `Expected one matching request for criteria "Match method: GET, URL: /api/me/sessions", found none` ×39 (la page n'émet pas la lecture des appareils) ; serveur — `expected 404 to be 200` ×8 et `expected 404 to be 401` ×1 (route absente ; 404 de repli), `expected 404 to be 429` ×2 et `expected 200 to be 429` ×1 (bucket absent). Aucune erreur de harnais ni de typage hors `describeDevice`.

#### Compléments après GREEN (tranche 5)

| Fichier                                             | Test                                                                                                    | Scénario                                                                                                                         | Assertions clés                                                                                                                                         | Preuve                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `server/auth/auth-routes.spec.ts`                   | répond 429 à la 61ᵉ révocation par jeton de la minute pour une IP                                       | 60 `POST /api/auth/revoke-session { token: 'jeton-inconnu' }` puis un 61ᵉ ; autre IP                                             | 60 × 200 ; 429 + `Retry-After: 30` + problem+json ; autre IP 200                                                                                        | **RED — 1a** : `expected 200 to be 429`                                    |
| `server/auth/auth-routes.spec.ts`                   | compte la révocation par jeton dans le budget d'écriture des appareils                                  | 60 `DELETE /api/me/sessions/session-inconnue` puis `revoke-session`                                                              | 60 × 404 ; 429                                                                                                                                          | **RED — 1a** : `expected 200 to be 429`                                    |
| `server/auth/auth-routes.spec.ts`                   | compte la révocation de toutes les sessions dans le budget d'écriture des appareils, sans rien révoquer | 60 `DELETE` puis `POST /api/auth/revoke-sessions`                                                                                | 60 × 404 ; 429 ; `GET /api/me/sessions` → 200 (session intacte)                                                                                         | **RED — 1a** : `expected 200 to be 429`                                    |
| `src/app/features/account/ui/security-page.spec.ts` | n'émet qu'une révocation sur un double clic et signale le bouton occupé                                 | double clic « Déconnecter » (Chrome sur Android)                                                                                 | une seule `DELETE /api/me/sessions/session-telephone` ; bouton `aria-busy="true"` pendant la requête ; après 204 + relecture, alertes de la région `[]` | **RED — 1b** : `expected [ TestRequest… ] to have a length of 1 but got 2` |
| `src/app/features/account/ui/security-page.spec.ts` | n'émet qu'une déconnexion des autres appareils sur un double clic et signale le bouton occupé           | double clic « Déconnecter tous les autres appareils »                                                                            | un seul `revoke-other-sessions` ; `aria-busy="true"` ; alertes `[]`                                                                                     | **RED — 1b** : même message                                                |
| `server/auth/auth.spec.ts` (×2 mémoire + Postgres)  | ne liste pas une session expirée et répond 404 à sa révocation                                          | iPhone ouvert à t0, Edge à t0 + 6 j, lecture à t0 + 7 j + 1 min (`Date` simulée)                                                 | liste = `[{ current: true, userAgent: WINDOWS_EDGE }]` ; `DELETE` de l'id iPhone → 404                                                                  | mutant S6 tué                                                              |
| `server/account/account-routes.spec.ts`             | refuse 400 problem+json un identifiant de plus de 128 caractères                                        | `DELETE /api/me/sessions/<129 × s>`                                                                                              | 400 problem+json `errors: [{ path: 'id' }]`                                                                                                             | mutant S9 tué                                                              |
| `device-label.spec.ts`                              | reconnaît %s (+5)                                                                                       | Edge Android (`EdgA`), Edge iPhone (`EdgiOS`), Firefox iPhone (`FxiOS`), Chrome iPhone (`CriOS`), tablette Android sans `Mobile` | `{ mobile, Edge, Android }`, `{ mobile, Edge, iOS }`, `{ mobile, Firefox, iOS }`, `{ mobile, Chrome, iOS }`, `{ tablette, Chrome, Android }`            | mutants F3–F6 tués                                                         |
| `device-label.spec.ts`                              | garde le navigateur reconnu quand le système ne l'est pas                                               | ChromeOS (`CrOS`, sans `Linux`)                                                                                                  | `{ device: 'inconnu', browser: 'Chrome', os: null }`                                                                                                    | mutant F2 tué                                                              |
| `device-label.spec.ts`                              | `deviceLabel` — nomme %s (×3)                                                                           | tablette Android, ChromeOS, `null`                                                                                               | « Chrome sur Android », « Appareil inconnu », « Appareil inconnu »                                                                                      | mutant F1 tué                                                              |

**Contrat posé (RED 1a/1b)** : `POST /api/auth/revoke-session` et `POST /api/auth/revoke-sessions` dans le bucket `write` (budget partagé avec `DELETE /api/me/sessions/:id` et `/revoke-other-sessions`) ; un bouton de révocation en vol ignore les clics suivants et porte `aria-busy="true"`.

**Mutants** (copie dans le scratchpad `t5/`, remplacement exact unique, suites ciblées — serveur : `auth.spec.ts` + `auth-routes.spec.ts` + `account-routes.spec.ts` ; front : `--include app/features/account[/domain]` —, restauration `command cp -f`, md5 restauré identique ; `md5sum -c` des 20 fichiers applicatifs du diff et `git diff --stat` applicatif identiques avant/après). Les 3 RED 1a (serveur) et les 2 RED 1b (front) échouent sous chaque mutant de leur périmètre et ne comptent pas comme preuve.

| #   | Fichier               | Mutation                                                                 | md5 avant → mutant → restauré        | Tué par                                                                                                     |
| --- | --------------------- | ------------------------------------------------------------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| S1  | `auth.ts`             | `token: session.token` ajouté au mapping de `listSessions`               | `3a449b37` → `0b513722` → `3a449b37` | schéma strict : tous les tests « Appareils connectés » qui lisent la liste (×2)                             |
| S2  | `auth.ts`             | `ipAddress: session.ipAddress` ajouté au mapping                         | `3a449b37` → `12401fe2` → `3a449b37` | idem S1, dont « n'expose ni jeton ni adresse IP… »                                                          |
| S3  | `account-routes.ts`   | `requireUser` retiré du `GET /sessions`                                  | `d3f7be7b` → `b9580092` → `d3f7be7b` | « refuse 401 problem+json la liste sans session »                                                           |
| S4  | `account-routes.ts`   | `writeLimit` retiré du `DELETE`                                          | `d3f7be7b` → `9cc2c93c` → `d3f7be7b` | « 429 à la 61ᵉ révocation d'un appareil », « compte la révocation d'un appareil dans le budget d'écriture » |
| S5  | `auth.ts`             | contrôle `'current'` déplacé **après** la suppression                    | `3a449b37` → `6934ab0b` → `3a449b37` | « refuse 409 CURRENT_SESSION… » (×2)                                                                        |
| S6  | `auth.ts`             | `onlyActiveSessions: false`                                              | `3a449b37` → `4b1fc747` → `3a449b37` | nouveau « ne liste pas une session expirée… » (×2)                                                          |
| S7  | `auth.ts`             | cible cherchée par `id` dans **toutes** les sessions (`adapter.findOne`) | `3a449b37` → `1d97e206` → `3a449b37` | « 404 à la révocation de la session d'un autre compte » (×2) + « session expirée » (×2)                     |
| S8  | `auth.ts`             | `userAgent: ''` non converti en `null`                                   | `3a449b37` → `69f90f1f` → `3a449b37` | schéma strict (`min(1).nullable()`) : 8 tests × 2                                                           |
| S9  | `account-routes.ts`   | `validate('param', IdParamSchema)` retiré du `DELETE`                    | `d3f7be7b` → `4cc00ac0` → `d3f7be7b` | nouveau « refuse 400 … plus de 128 caractères » + tous les `DELETE` (paramètre non validé illisible)        |
| F1  | `device-label.ts`     | `deviceLabel` : `browser === null` seul                                  | `8bf2785f` → `eeaf9a28` → `8bf2785f` | nouveau « nomme un navigateur reconnu sur un système inconnu »                                              |
| F2  | `device-label.ts`     | système inconnu → `UNKNOWN` (navigateur perdu)                           | `8bf2785f` → `c49d5ae3` → `8bf2785f` | nouveau « garde le navigateur reconnu… »                                                                    |
| F3  | `device-label.ts`     | `Edg(e\|A\|iOS)?` → `Edg(e)?`                                            | `8bf2785f` → `593cd2dc` → `8bf2785f` | nouveaux « Edge sur Android », « Edge sur iPhone »                                                          |
| F4  | `device-label.ts`     | `(Firefox\|FxiOS)` → `(Firefox)`                                         | `8bf2785f` → `ad2d3d2a` → `8bf2785f` | nouveau « Firefox sur iPhone »                                                                              |
| F5  | `device-label.ts`     | `(Chrome\|CriOS)` → `(Chrome)`                                           | `8bf2785f` → `6b4fec75` → `8bf2785f` | nouveau « Chrome sur iPhone »                                                                               |
| F6  | `device-label.ts`     | Android toujours `mobile`                                                | `8bf2785f` → `517b09f9` → `8bf2785f` | nouveau « Chrome sur une tablette Android »                                                                 |
| F7  | `device-sessions.ts`  | `createdAt` au lieu de `updatedAt`                                       | `a3fea444` → `708c85d4` → `a3fea444` | « liste les appareils, celui-ci d'abord… », « signale en texte… »                                           |
| F8  | `device-sessions.ts`  | tri inversé (`a − b`)                                                    | `a3fea444` → `804b7243` → `a3fea444` | mêmes tests                                                                                                 |
| F9  | `security-failure.ts` | branche `CURRENT_SESSION` neutralisée                                    | `29764e74` → `2800fe42` → `29764e74` | « explique le refus de déconnecter l'appareil utilisé »                                                     |
| F10 | `sessions-section.ts` | message d'échec jamais posé                                              | `02913e12` → `df38975c` → `02913e12` | idem                                                                                                        |
| F11 | `http-problem.ts`     | `case 409` retiré (409 → `server`)                                       | `ca1d1166` → `e350cc6d` → `ca1d1166` | idem                                                                                                        |

Aucun mutant survivant. S6 et F1–F6 ne sont tués que par les tests ajoutés ici (aucun test antérieur parmi leurs tueurs) ; S9 l'était déjà par les `DELETE` existants, le test « plus de 128 caractères » épingle en plus la borne ; les autres étaient déjà tués par les tests de la tranche. Mutant équivalent écarté : le contrôle `'current'` placé après la recherche mais **avant** la suppression ne change rien (la session courante est active, donc trouvée, puis refusée) — d'où S5 placé après la suppression. F7 n'est tué que parce que les deux sessions non courantes du jeu ont la même `createdAt` (tri stable sur l'ordre de réponse) : déterministe, mais une égalité, pas un écart.

RED confirmé via la commande test du profil le 2026-11-08 12:23 (après `pnpm ng cache clean`) : `pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` (front) **2 failed / 685 total** — uniquement les deux RED 1b (`expected [ TestRequest… ] to have a length of 1 but got 2`) ; `pnpm test:server` **3 failed / 478 total** — uniquement les trois RED 1a (`expected 200 to be 429`). Aucune erreur de harnais, de module ni de typage.

## Journal des tranches

- **Tranche 1 — l'espace personnel existe ; je vois mes informations et je change mon nom** : GREEN front 601 passed / 601 total, serveur 397 passed / 397 total · refactor : `validSignUpName` généralisé en `jsonBodyMatching(schema)` (inscription + `update-user`), bucket `write` passé à `authRoutes` au lieu d'une constante dupliquée ; focus d'arrivée sans défilement (`preventScroll`) après verify. Intersection de type de `session-body.builder.ts` laissée en l'état (fichier de test, hors périmètre GREEN).
- **Tranche 2 — je retrouve les recettes que j'ai publiées** : GREEN front 614 passed / 614 total, serveur 422 passed / 422 total · refactor : liens de la navigation du compte générés par un `@for` sur la liste des rubriques (deux liens identiques au balisage près).
- **Tranche 3 — je retrouve et je retire mes favoris** : GREEN front 623 passed / 623 total, serveur 424 passed / 424 total · refactor : la page n’expose plus `RecipeService` au template, seulement le signal `favoriteRecipes`.
- **Tranche 4 — je change ou je définis mon mot de passe** : GREEN front 645 passed / 645 total, serveur 449 passed / 450 total — **1 test serveur contradictoire avec Better Auth 1.7.18, laissé rouge et remonté** (« refuse 400 … de 129 caractères » : `sign-in/email` répond 400 `PASSWORD_TOO_LONG` au-delà de 128 caractères avant toute recherche de compte, donc l'assertion finale « connexion → 401 » ne peut pas tenir) · refactor : `jsonBodyMatching` sorti dans `server/json-body.ts` et typé (corps validé exposé en `c.var.jsonBody`, réutilisé par `/update-user`, `/sign-up/email` et `POST /api/me/password`) ; bucket `auth` construit une fois dans `app.ts` et passé à `authRoutes` et `accountRoutes` ; règle de longueur `strongPassword` extraite de `newPassword` (`auth-form-rules.ts`) ; `refusalMessage` (domaine) partagé par `ProfileInfoPage` et `securityFailure`.
- **Tranche 5 — je vois mes sessions et je déconnecte les autres** : GREEN front 674 passed / 674 total, serveur 472 passed / 472 total · refactor : `validate`/`IdParamSchema` sortis de `app.ts` dans `server/validate.ts` (réutilisés par `DELETE /api/me/sessions/:id`) ; révocations de la facade factorisées (`revokeThenReload`) ; hôtes `app-password-section` / `app-sessions-section` en `block` (l'espacement `space-y-8` de la page ne s'appliquait pas à un hôte inline, vu au verify).

## Verify

**Tranche 1 — PASS** (2026-11-07, `ng serve` + API locale mémoire `pnpm server`, port dédié 3001/4201).

1. Compte de test créé par `POST /api/auth/sign-up/email` (`callbackURL: /compte`), lien de vérification lu dans la sortie du serveur, ouvert dans le navigateur → arrivée sur `/compte/informations` : `h1` « Mon compte », nav « Informations » `aria-current="page"`, focus sur `h2` « Informations », email et date d'inscription (« 7 novembre 2026 ») affichés.
2. Nom remplacé par « Ana Renommée » puis Entrée → région de statut « Votre nom a été mis à jour. » ; lien navbar `/compte` « Mon compte, Ana Renommée ».
3. 375 × 812 : `/compte` → `/compte/informations`, `scrollY = 0` (titre visible sous la barre fixe), focus sur le `h2`.
4. Console : aucune erreur (lecture `onlyErrors` vide aux étapes 2 et 3).

Captures : rendu 800 px après renommage et rendu 375 px (session de l'agent, dossier `tool-results`). Contraste non mesuré ici (règle `color-contrast` coupée en jsdom ; à confirmer par la revue).

**Tranche 2 — PASS** (2026-11-07, `ng serve --port 4201` + API mémoire `tsx server/index.ts` sur 3001, proxy dédié ; processus arrêtés après vérification).

1. Compte de test créé par `POST /api/auth/sign-up/email` (`callbackURL: /compte/recettes`), lien de vérification ouvert → `/compte/recettes` : état vide « Vous n’avez encore publié aucune recette. » + lien « Créer ma première recette ».
2. Deux recettes publiées par `POST /api/recipes` (« Tarte aux pommes » puis « Soupe au pistou »). Depuis `/compte/informations`, clic « Mes recettes » dans la nav (navigation désormais générée par `@for`) → URL `/compte/recettes`, seul lien `aria-current="page"` = « Mes recettes », focus sur le `h2` « Mes recettes », liste `['Soupe au pistou', 'Tarte aux pommes']` avec un bouton « Supprimer » par ligne.
3. Clic « Tarte aux pommes » → fiche détail globale ouverte (titre, « Fermer ») ; fermeture.
4. « Supprimer Soupe au pistou », confirmation acceptée → liste rechargée `['Tarte aux pommes']`.
5. 375 × 812 : rendu sans défilement horizontal (`scrollWidth` 375).
6. Console : aucune erreur (lecture `onlyErrors` vide après les étapes 4 et 5).

Captures : rendu 800 px de la liste avant et après suppression, fiche détail, rendu 375 px (session de l'agent, dossier `tool-results`). Non vérifié au navigateur : état d'erreur + « Réessayer » et message `hasMore` (couverts par les tests front) ; contraste non mesuré.

**Tranche 3 — PASS** (2026-11-08, `ng serve --port 4201` + API mémoire `tsx server/index.ts` sur 3001, proxy dédié ; processus arrêtés après vérification, `ss -ltnp` sans écouteur 3001/4201).

1. Compte de test créé par `POST /api/auth/sign-up/email` (`callbackURL: /compte/favoris`), lien de vérification ouvert → `/compte/favoris` : focus sur le `h2` « Mes favoris », état vide « Vous n’avez encore aucun favori. » + lien « Parcourir le catalogue ».
2. Clic « Parcourir le catalogue » → `/` ; ajout de « Tiramisu Vénitien… » puis « Bœuf Bourguignon… » par leurs boutons « Ma liste : … » du catalogue → `GET /api/me/favorites` = `['recette-5', 'recette-2']`.
3. Navbar « Mon compte » → `/compte/informations`, puis nav « Mes favoris » → URL `/compte/favoris`, seul lien `aria-current="page"` = « Mes favoris », focus sur le `h2`, liste `['Bœuf Bourguignon Traditionnel', 'Tiramisu Vénitien au Mascarpone & Espresso']` (ordre du catalogue), boutons `aria-pressed="true"`.
4. Clic sur le bouton « Ma liste : Tiramisu… » → liste `['Bœuf Bourguignon Traditionnel']`, URL inchangée ; `GET /api/me/favorites` = `['recette-2']`.
5. 375 × 812 : rendu sans défilement horizontal (`scrollWidth` 375).
6. Console : aucune erreur (lecture `onlyErrors` vide après les étapes 4 et 5).

Captures : rendu 800 px de l’état vide et de la liste avant retrait, rendu 375 px après retrait (session de l'agent, dossier `tool-results`). Non vérifié au navigateur : rollback sur échec serveur (couvert par les tests front) ; contraste non mesuré.

**Tranche 4 — PASS** (2026-11-08, `ng serve --port 4201` + API mémoire `tsx server/index.ts` sur 3001 (`DATABASE_URL` vide), proxy dédié ; processus arrêtés par groupe après vérification, `ss -ltnp` sans écouteur 3000/3001/4200/4201).

1. Compte de test créé par `POST /api/auth/sign-in/magic-link` (`callbackURL: /compte/securite`), lien lu dans la sortie du serveur, ouvert dans le navigateur → `/compte/securite` : nav « Sécurité » `aria-current="page"`, région « Définir un mot de passe » (champ « Nouveau mot de passe » seul, pas de « Mot de passe actuel »).
2. Mot de passe de test saisi puis Entrée → région de statut « Votre mot de passe a été défini. », la section bascule sur « Changer mon mot de passe » (« Mot de passe actuel », « Nouveau mot de passe », case « Déconnecter mes autres appareils » décochée).
3. Mot de passe actuel erroné → champ « Mot de passe actuel » `aria-invalid="true"`, `aria-describedby` = « Le mot de passe actuel est incorrect. ».
4. Mot de passe actuel corrigé → statut « Votre mot de passe a été changé. », deux champs vidés, plus d'erreur affichée ; `sign-in/email` avec le nouveau → 200, avec l'ancien → 401.
5. 375 × 812 : `scrollWidth` 375, focus sur le `h2` « Sécurité » à l'arrivée.
6. Console : seule entrée d'erreur = la ressource HTTP 400 du refus volontaire de l'étape 3 (journal réseau du navigateur) ; aucune erreur applicative.

Captures : rendu 800 px des formulaires « Définir » puis « Changer » (erreur rattachée, succès) et rendu 375 px (session de l'agent, dossier `tool-results`). Non vérifié au navigateur : panneau « Confirmez votre identité » (exige une session de plus de 10 minutes ; couvert par les tests front et serveur) et redirection Google (aucun client Google en local) ; contraste non mesuré.

**Tranche 5 — PASS** (2026-11-08, `ng serve --port 4201` + API mémoire `tsx server/index.ts` sur 3001 (`DATABASE_URL` vide), proxy dédié ; processus arrêtés par groupe après vérification, `ss -ltnp` sans écouteur 3000/3001/4200/4201).

1. Compte de test créé par `POST /api/auth/sign-up/email` (`callbackURL: /compte/securite`), lien de vérification ouvert dans le navigateur ; deux autres appareils ouverts par `sign-in/email` (curl, user-agents iPhone Safari et Android Chrome).
2. `/compte/securite` : sous-section « Appareils connectés », 3 lignes « Chrome sur Linux … Cet appareil » (navigateur du verify, en tête, sans bouton), « Chrome sur Android … Déconnecter », « Safari sur iOS … Déconnecter », chacune « Dernière activité : 8 novembre 2026 ».
3. « Déconnecter » sur Chrome sur Android → `DELETE /api/me/sessions/<id>` 204 puis `GET /api/me/sessions` relu → 2 lignes ; statut « L’appareil a été déconnecté. ».
4. « Déconnecter tous les autres appareils » → `POST /api/auth/revoke-other-sessions` 200 puis relecture → 1 ligne « Cet appareil », plus aucun bouton ; statut « Vos autres appareils ont été déconnectés. ».
5. `GET /api/me/sessions` depuis la page : clés `id, current, userAgent, createdAt, updatedAt, expiresAt` seulement.
6. 375 × 812 : `scrollWidth` 375 ; espacement entre « Changer le mot de passe » et « Appareils connectés » corrigé (hôtes en `block`) puis revérifié.
7. Console : aucune erreur émise par ce parcours (seule entrée d'erreur du panneau : le 400 volontaire du verify de T4, antérieur).

Captures : rendu 800 px après la première déconnexion et rendu 375 px avant/après correction de l'espacement (session de l'agent, dossier `tool-results`). Non vérifié au navigateur : 409 `CURRENT_SESSION` (inatteignable par l'UI, qui n'offre pas de bouton sur la courante ; couvert par les tests) et alerte de lecture + « Réessayer » (couverte par les tests) ; contraste non mesuré.
