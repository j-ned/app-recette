# 001 — Authentification, propriété des recettes et favoris par utilisateur

## Description

### Contexte

RecetteFlix sera une application **publique**. Aujourd'hui, l'API Hono accepte toute écriture
sans identification : n'importe quel visiteur peut créer, modifier ou supprimer n'importe quelle
recette. Les favoris (« Ma Liste ») sont une colonne globale `recipes.is_favorite` : un clic d'un
visiteur change le favori **pour tout le monde**. Le front, lui, se replie silencieusement sur le
`localStorage` à la moindre erreur HTTP (`HttpRecipeGateway`), ce qui masquerait une future 401.

Le socle est en place : API testable (`createApp(deps)`), erreurs RFC 9457, Drizzle + migrations
versionnées, limitation de débit en table Postgres, anti-SSRF.

### Décisions déjà prises (ne pas rouvrir)

- **Bibliothèque** : Better Auth, sessions en cookie `HttpOnly`, tables dans la base Neon via
  Drizzle.
- **Méthodes de connexion au lancement** : email + mot de passe, Google OAuth, lien magique par
  email.
- **Autorisation** : seul l'**auteur** d'une recette peut la modifier ou la supprimer. Les recettes
  de démonstration existantes n'ont pas d'auteur et sont en lecture seule pour tous. La lecture du
  catalogue reste publique, sans compte.
- **Favoris par utilisateur** : chaque compte a sa propre liste. Un visiteur non connecté garde ses
  favoris dans le `localStorage`.
- **Rate limiting** : réutiliser le limiteur Postgres existant (`server/rate-limit.ts`).

### Parcours utilisateur

1. Un visiteur parcourt et recherche le catalogue sans compte (inchangé).
2. Un visiteur crée un compte par email + mot de passe, ou se connecte avec Google, ou reçoit un
   lien magique par email.
3. Un utilisateur connecté crée une recette (saisie ou import d'URL) : il en devient l'auteur.
4. Il modifie ou supprime **ses** recettes ; les boutons correspondants n'apparaissent pas sur les
   recettes des autres ni sur les recettes de démonstration.
5. Il ajoute ou retire une recette de « Ma Liste » ; la liste le suit d'un appareil à l'autre.
6. Il se déconnecte ; la page revient à l'état visiteur.
7. Un visiteur qui tente une action réservée (créer, importer) est invité à se connecter, puis
   revient à son action.

### Critères d'acceptation

- **CA1** — `POST /api/recipes`, `POST /api/recipes/import-url`, `PUT`/`DELETE /api/recipes/:id`
  répondent **401** (problem+json) sans session valide.
- **CA2** — `PUT`/`DELETE` sur une recette dont l'utilisateur n'est pas l'auteur répondent **403** ;
  sur une recette de démonstration (sans auteur) : **403** pour tous.
- **CA3** — Une recette créée porte l'identifiant de son auteur, fixé **côté serveur** depuis la
  session ; toute valeur d'auteur envoyée par le client est ignorée.
- **CA4** — Les lectures (`GET /api/recipes`, `GET /api/recipes/:id`) restent publiques et exposent
  si la recette est modifiable par l'appelant, sans exposer d'email ni de donnée personnelle de
  l'auteur.
- **CA5** — Les favoris sont stockés par utilisateur ; basculer un favori n'affecte que l'appelant.
  La colonne globale `recipes.is_favorite` n'est plus la source de vérité, via une migration
  compatible en avant (expand → migrate → contract).
- **CA6** — Un visiteur non connecté garde ses favoris en `localStorage`. À la connexion, ses favoris
  locaux sont fusionnés dans son compte (pas de perte).
- **CA7** — Les trois méthodes de connexion fonctionnent ; les routes d'auth sensibles (connexion,
  inscription, demande de lien magique) sont limitées en débit par IP.
- **CA8** — Sessions en cookie `HttpOnly`, `Secure` en production, `SameSite` adapté ; protection
  CSRF sur les écritures authentifiées par cookie ; CORS avec credentials uniquement pour
  `ALLOWED_ORIGINS`.
- **CA9** — Les secrets (secret de session, client Google, clé du service d'envoi d'emails) sont
  lus et validés par `parseEnv` au démarrage, et exigés en production.
- **CA10** — Front : écrans de connexion et d'inscription accessibles (WCAG 2.2 AA), état de
  session exposé en signal, actions réservées masquées ou redirigées vers la connexion avec retour
  à l'intention initiale (`returnUrl` validé, sans redirection ouverte).
- **CA11** — Front : le gateway ne se replie plus sur le `localStorage` pour les écritures ; une 401,
  une 403 ou une 429 est remontée à l'utilisateur, jamais enregistrée en local en silence.
- **CA12** — Toutes les nouvelles routes sont testées en process (`app.request()`) sur le succès et
  chaque code d'erreur ; les tables d'auth et de favoris passent les migrations depuis zéro et
  depuis le schéma actuel (PGlite).

### Hors périmètre

- Rôle administrateur et modération.
- Profils multiples par compte (le sélecteur de profils façon Netflix reste local et décoratif).
- Rebranding RecetteFlix.
- Pagination du catalogue.

### Points ouverts (à trancher par l'utilisateur, l'architecte propose)

- **Service d'envoi d'emails** pour le lien magique (Resend, Brevo, autre) et comportement en dev
  sans clé.
- **Vérification d'adresse email** et **mot de passe oublié** dès le lancement, ou plus tard.
- **Client OAuth Google** : à créer par l'utilisateur (identifiants non fournis à ce jour) ;
  comportement en dev et en preview Vercel (URL de callback).

## Plan technique

> Décisions structurantes : cf. ADR-0001 (intégration Better Auth), ADR-0002 (débit des routes
> d'auth), ADR-0003 (CSRF & cookies), ADR-0004 (autorisation par auteur), ADR-0005 (favoris par
> utilisateur, expand → migrate → contract), ADR-0006 (session côté front, fin du repli local).
> Traces : pas de `CLAUDE.md` à la racine du dépôt (workflow AAK et doctrine globale appliqués
> seuls) ; `docs/adr/` n'existait pas, créé par ce plan.

### 0. Ce qui a été vérifié (et où)

Vérifié sur **better-auth 1.7.18** (`latest` le 2026-11-06, publiée le 2026-11-05, MIT), installée
hors dépôt dans un répertoire jetable, lecture de `node_modules` :

| Point                 | Constat                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Source                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Montage Hono          | `auth.handler: (request: Request) => Promise<Response>` → `app.on(['GET','POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))` ; `basePath` par défaut `/api/auth`                                                                                                                                                                                                                                                                                              | `better-auth/dist/types/auth.d.mts` ; `@better-auth/core/dist/types/init-options.d.mts` (`basePath`)                      |
| Session côté serveur  | `auth.api.getSession({ headers })` ; options `disableCookieCache`, `disableRefresh` ; `GET /get-session` renvoie `null` sans session                                                                                                                                                                                                                                                                                                                               | `better-auth/dist/api/routes/session.{d.mts,mjs}` (l. 164 `ctx.json(null)`)                                               |
| Peers                 | `drizzle-orm ^0.45.2` (dépôt : 0.45.4), `drizzle-kit >=0.31.4` (dépôt : 0.31.11), `zod ^4.5.4` (dépôt : 4.6.7) — compatibles                                                                                                                                                                                                                                                                                                                                       | `pnpm view better-auth@1.7 peerDependencies dependencies`                                                                 |
| Adaptateur Drizzle    | `drizzleAdapter(db, { provider: 'pg', schema, usePlural?, transaction? })` ; `transaction` vaut `false` par défaut et les seuls `db.transaction()` internes sont sur les chemins **MySQL** → compatible `drizzle-orm/neon-http` (qui lève « No transactions support ») et `drizzle-orm/pglite`                                                                                                                                                                     | `@better-auth/drizzle-adapter/dist/index.{d.mts,mjs}` (l. 116, 493, 534, 565) ; `drizzle-orm/neon-http/session.js` l. 152 |
| Contrôle de schéma    | l'adaptateur enregistre un contrôle (`findDrizzleSchemaProblems`) exécuté au contexte (`ctx.checkSchema = runtimeSchemaCheckFor(adapter)`) → un schéma Drizzle écrit à la main qui dévie est détecté                                                                                                                                                                                                                                                               | `@better-auth/drizzle-adapter/dist/index.mjs` l. 581 ; `better-auth/dist/context/create-context.mjs` l. 231               |
| Tables attendues      | `user` (name, email, emailVerified, image, createdAt, updatedAt), `session` (expiresAt, token, createdAt, updatedAt, ipAddress, userAgent, userId), `account` (accountId, providerId, userId, accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt, scope, password, createdAt, updatedAt), `verification` (identifier, value, expiresAt, createdAt, updatedAt) ; table `rateLimit` **seulement** si `rateLimit.storage === 'database'` | `@better-auth/core/dist/db/get-tables.mjs`                                                                                |
| CLI                   | paquet npm `auth@1.7.18` ; `auth migrate` **refuse** les adaptateurs Drizzle (« only works with the built-in Kysely adapter … For Drizzle, run `npx auth generate` … then use Drizzle's migrate »)                                                                                                                                                                                                                                                                 | tarball `auth@1.7.18`, `package/dist/index.mjs` l. 7703                                                                   |
| Lien magique          | `magicLink({ sendMagicLink, expiresIn = 300, disableSignUp, storeToken: 'plain'\|'hashed', rateLimit })` ; endpoints `POST /sign-in/magic-link`, `GET /magic-link/verify` ; jeton consommé atomiquement (usage unique) ; `formCsrfMiddleware` sur la demande                                                                                                                                                                                                       | `better-auth/dist/plugins/magic-link/index.{d.mts,mjs}`                                                                   |
| Endpoints cœur        | `/sign-up/email`, `/sign-in/email`, `/sign-in/social` (`provider`, `callbackURL`, `disableRedirect`, réponse `{ url, redirect }`), `/sign-out`, `/get-session`, `/request-password-reset` (`email`, `redirectTo`), `/reset-password` (`newPassword`, `token`), `/send-verification-email`, `/verify-email`, `/callback/:id`                                                                                                                                        | `better-auth/dist/api/routes/*.mjs`                                                                                       |
| Anti-énumération      | avec `requireEmailVerification: true`, une inscription sur email existant renvoie une **réponse générique** (hash factice) au lieu d'un 422 `USER_ALREADY_EXISTS` ; connexion non vérifiée → 403 `EMAIL_NOT_VERIFIED`                                                                                                                                                                                                                                              | `better-auth/dist/api/routes/sign-up.mjs` l. 191-204 ; `sign-in.mjs` l. 338-350                                           |
| Liaison de comptes    | `account.accountLinking.requireLocalEmailVerified` défaut `true` (empêche le rattachement d'une identité Google à un compte local non vérifié)                                                                                                                                                                                                                                                                                                                     | `init-options.d.mts` l. 1091+                                                                                             |
| Rate limiting intégré | activé par défaut **en production seulement**, stockage `memory` par défaut ; `customStorage` exige `consume(key, { window, max })` atomique ; réponses d'erreur au format Better Auth (pas RFC 9457)                                                                                                                                                                                                                                                              | `init-options.d.mts` l. 149-233 ; `better-auth/dist/api/rate-limiter/index.mjs`                                           |
| CSRF / origines       | `originCheckMiddleware` (méthodes non sûres) : si un cookie est présent, `Origin`/`Referer` doit matcher `trustedOrigins`, sinon 403 `INVALID_ORIGIN` ; `callbackURL`/`redirectTo`/`errorCallbackURL` validés contre `trustedOrigins` (chemins relatifs admis) ; Fetch Metadata (`Sec-Fetch-*`) sur les routes de connexion                                                                                                                                        | `better-auth/dist/api/middlewares/origin-check.mjs`                                                                       |
| Cookies               | `httpOnly: true`, `sameSite: 'lax'`, `path: '/'`, `Secure` + préfixe `__Secure-` si `advanced.useSecureCookies` (sinon déduit de `baseURL` https / `NODE_ENV`) ; préfixe de nom `better-auth` sauf `advanced.cookiePrefix`                                                                                                                                                                                                                                         | `better-auth/dist/cookies/index.mjs` l. 20-40                                                                             |
| Secret                | `validateSecret` : lève en production si secret par défaut ; avertit < 32 caractères ou entropie < 120 bits                                                                                                                                                                                                                                                                                                                                                        | `create-context.mjs` l. 30-50                                                                                             |
| Télémétrie            | désactivée par défaut (`telemetry.enabled ?? false`), on la fige à `false` explicitement                                                                                                                                                                                                                                                                                                                                                                           | `@better-auth/telemetry/dist/index.mjs` l. 360                                                                            |
| Previews              | `baseURL` dynamique `{ allowedHosts, fallback }` ; plugin `oauth-proxy` disponible (`better-auth/plugins/oauth-proxy`)                                                                                                                                                                                                                                                                                                                                             | `init-options.d.mts` l. 105-140 ; `package.json#exports`                                                                  |
| Adaptateur mémoire    | `memoryAdapter(db: MemoryDB)` exporté par `better-auth/adapters/memory`                                                                                                                                                                                                                                                                                                                                                                                            | `@better-auth/memory-adapter/dist/index.d.mts`                                                                            |
| CSRF Hono             | `hono/csrf` ne contrôle que les content-types « simples » (`x-www-form-urlencoded`, `multipart/form-data`, `text/plain`, **absent = text/plain**) ; `application/json` force un preflight CORS. `zValidator('json')` sur content-type non JSON → corps `{}` → 400                                                                                                                                                                                                  | `node_modules/hono/dist/middleware/csrf/index.js` ; `hono/dist/validator/validator.js` l. 5-15                            |

**Non vérifié** (à confirmer par `qa` au premier test rouge) : le comportement exact de Better Auth
quand un compte créé par mot de passe **non vérifié** est ensuite repris par lien magique (le mot
de passe du créateur initial reste-t-il valide ? cf. Risques) ; le rendu exact des erreurs Better
Auth (`{ code, message }`) dans la version épinglée au moment de l'implémentation.
**Épinglage** : `better-auth` en version **exacte** (`1.7.18`, ou la 1.7.x courante revérifiée
contre ce tableau si elle a changé), pas de `^`.

### 1. Architecture

```mermaid
flowchart LR
  subgraph Front[Angular — même origine, proxy /api en dev]
    UI[pages auth / catalogue / navbar] --> SS[SessionStore]
    UI --> FS[FavoritesStore]
    SS --> AG[AuthGateway → HttpAuthGateway]
    FS --> FG[FavoritesGateway → HttpFavoritesGateway]
    FS --> LS[LocalFavoritesStorage]
    UI --> RS[RecipeService] --> RG[RecipeGateway → HttpRecipeGateway]
  end
  subgraph API[Hono createApp deps]
    MW[secureHeaders · cors credentials · csrf · bodyLimit · loadSession] --> AH["/api/auth/* → AuthService.handler (Better Auth)"]
    MW --> RR["/api/recipes* (requireUser + decideWrite)"]
    MW --> FR["/api/me/favorites* (requireUser)"]
    RL[rateLimit Postgres] -.-> AH
  end
  AG --> AH
  RG --> RR
  FG --> FR
  AH --> DB[(Neon : user/session/account/verification)]
  RR --> DB2[(recipes.owner_id)]
  FR --> DB3[(favorites)]
```

- **Serveur** : Better Auth est enfermé derrière un **port** `AuthService` injecté dans
  `createApp(deps)` (`handler`, `getViewer`) — aucun singleton de module, `app.ts` n'importe pas
  `better-auth`. Une seule fabrique `createAuth(...)` (`server/auth/auth.ts`) connaît la lib.
  Le middleware `loadSession` pose `c.var.viewer: Viewer` (union `anonymous | user`) sur toute
  `/api/*` hors `/api/auth/*` ; `requireUser` répond 401 et **rétrécit le type** de `c.var.viewer`
  pour les handlers suivants (Hono fusionne l'`Env` du middleware dans la chaîne).
- **Autorisation** (ADR-0004) : fonction pure `decideWrite(recipe, viewer)` → union
  `allowed | not-found | forbidden`, consommée par `PUT`/`DELETE` ; vue publique
  `toRecipeView(stored, viewer)` → ajoute `canEdit`, **retire** `ownerId`.
- **Front** : `SessionStore` possède l'état de session (ADR-0006) ; `FavoritesStore` possède la
  liste d'ids favoris et bascule de source (local ↔ compte) selon la session ; `RecipeService`
  (hérité) recharge le catalogue quand l'identité du lecteur change (`canEdit` dépend de lui).
- **Landmarks (ownership unique)** : le **shell** `App` possède `banner` (header de
  `app-navbar`), `main` (enveloppe `<router-outlet>`) et `contentinfo` (footer actuel). Les pages
  routées (`CatalogPage`, `SignInPage`, …) **n'émettent ni `<main>`, ni `<header>`/`<footer>`
  de niveau page** : racine `<section aria-labelledby>` + un `h1`. Les modales gardent
  `role="dialog"`.
- **Presenter** : non prescrit. Les écrans d'auth sont des formulaires (Signal Forms, dérivation
  triviale) ; la seule dérivation non triviale (fusion d'ids, validation de `returnUrl`,
  mapping d'erreurs) sort en **fonctions pures** de `domain/`, pas en presenter.

### 2. Fichiers à créer / modifier

**Serveur**

| Fichier                                             | Rôle                                                                                                                                                                                                |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/env.ts` (mod.)                              | + `BETTER_AUTH_SECRET` (≥ 32), `BETTER_AUTH_URL` (url), `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (les deux ou aucun), `RESEND_API_KEY`, `EMAIL_FROM`, `VERCEL_ENV` ; exigences par étage (cf. § 3) |
| `server/env.spec.ts` (mod.)                         | cas d'env (requis en prod, paire Google, étage preview)                                                                                                                                             |
| `server/auth/auth-service.ts`                       | port `AuthService` + types `Viewer`, `UserViewer`, `UserId` (brandé)                                                                                                                                |
| `server/auth/auth.ts`                               | `createAuth(options)` : `betterAuth({...})` + `drizzleAdapter`/`memoryAdapter`, plugins `magicLink`, emails, Google conditionnel → `AuthService`                                                    |
| `server/auth/session.ts`                            | middlewares `loadSession(auth)`, `requireUser` (401 problem+json)                                                                                                                                   |
| `server/auth/auth-routes.ts`                        | montage `/api/auth/*` + `rateLimit` par groupe de chemins (ADR-0002)                                                                                                                                |
| `server/auth/email.ts`                              | port `EmailSender`, `createResendEmailSender({ apiKey, from, fetch })`, `createDevLogEmailSender()`, erreur typée `EmailDeliveryError`                                                              |
| `server/auth/email-templates.ts`                    | gabarits purs (texte + HTML échappé) : vérification, lien magique, réinitialisation                                                                                                                 |
| `server/auth/*.spec.ts`                             | `auth.spec.ts` (parcours en process, PGlite + mémoire), `email.spec.ts`, `email-templates.spec.ts`, `session.spec.ts`                                                                               |
| `server/recipes/authorization.ts`                   | `decideWrite` (pur)                                                                                                                                                                                 |
| `server/recipes/recipe-view.ts`                     | `toRecipeView` (pur)                                                                                                                                                                                |
| `server/favorites/favorite-store.ts`                | port `FavoriteStore` + implémentation mémoire                                                                                                                                                       |
| `server/db/drizzle-favorite-store.ts`               | implémentation Drizzle                                                                                                                                                                              |
| `server/favorite-store.spec.ts`                     | suite de contrat partagée mémoire / PGlite                                                                                                                                                          |
| `server/store.ts` (mod.)                            | `StoredRecipe` (avec `ownerId`), `create(data, ownerId)`, suppression de `toggleFavorite`                                                                                                           |
| `server/db/drizzle-store.ts` (mod.)                 | idem côté Drizzle ; `toStoredRecipe` revalide `ownerId`                                                                                                                                             |
| `server/db/schema.ts` (mod.)                        | tables `users`, `sessions`, `accounts`, `verifications`, `favorites` ; `recipes.ownerId` ; (contract : retrait de `isFavorite`)                                                                     |
| `server/db/migrations/0002_*.sql` … `0005_*.sql`    | générées par `pnpm db:generate`, relues (cf. Tranches)                                                                                                                                              |
| `server/db/migrations.spec.ts` (mod.)               | depuis zéro / depuis le schéma actuel (0000+0001 + données)                                                                                                                                         |
| `server/db/seed-data.ts` (mod.)                     | seed sans `isFavorite`, `ownerId: null`                                                                                                                                                             |
| `server/app.ts` (mod.)                              | `AppDeps` + `auth`, `favorites` ; `Hono<AppEnv>` ; `csrf` ; CORS `credentials` ; routes favoris ; retrait `PATCH /favorite`                                                                         |
| `server/app.spec.ts`, `server/store.spec.ts` (mod.) | contrats 401/403/CSRF/CORS/`canEdit` ; builder `buildApp` étendu                                                                                                                                    |
| `server/index.ts` (mod.)                            | câblage : `createAuth` (Drizzle si `DATABASE_URL`, sinon mémoire), `EmailSender` par étage                                                                                                          |
| `.env.example` (mod.)                               | nouvelles variables, commentées                                                                                                                                                                     |

**Partagé (`src/app/core/models`)**

| Fichier                                       | Rôle                                                                                                                                                                                                                              |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `recipe.model.ts` (mod.)                      | `RecipeContentSchema` (contenu stocké, sans `isFavorite`) ; `RecipeSchema = RecipeContentSchema.extend({ canEdit })` (vue API) ; `Create`/`Update` dérivés de `RecipeContentSchema` (ni `isFavorite`, ni `ownerId`, ni `canEdit`) |
| `favorite.model.ts`                           | `FavoriteIdsSchema` (≤ 500 ids, 1..128 car.), `MergeFavoritesSchema`                                                                                                                                                              |
| `session.model.ts`                            | `SessionUserSchema` (`id`, `name`, `email`, `emailVerified`, `image` nullable), `GetSessionResponseSchema` (`{ user, session: { expiresAt } } \| null`), `AuthErrorSchema` (`{ code?, message? }`)                                |
| `src/app/core/data/initial-recipes.ts` (mod.) | typé `RecipeContent`, sans `isFavorite`                                                                                                                                                                                           |

**Front**

| Fichier                                                                                                   | Rôle                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/http/http-problem.ts`                                                                       | `toAppError(err: unknown): AppError` pur (union `unauthenticated \| forbidden \| rate-limited(retryAfterSeconds) \| invalid(errors) \| not-found \| network \| server`), lit problem+json **et** erreurs Better Auth ; reprend `serverErrorMessage` de `http-recipe.gateway.ts` |
| `src/app/core/http/session-expired.interceptor.ts`                                                        | 401 sur `/api/**` hors `/api/auth/**` → `SessionStore.markSignedOut()`                                                                                                                                                                                                          |
| `src/app/core/notifications/notification-store.ts`                                                        | message courant (signal lecture seule) : `notify(kind, text)`, `dismiss()`                                                                                                                                                                                                      |
| `src/app/shared/ui/live-region.ts`                                                                        | `role="status"` (info) / `role="alert"` (erreur), aucun accès HTTP/storage                                                                                                                                                                                                      |
| `src/app/features/auth/domain/return-url.ts`                                                              | `safeReturnUrl(raw: unknown): AppPath` (pur, brandé)                                                                                                                                                                                                                            |
| `src/app/features/auth/domain/auth-error-message.ts`                                                      | `authErrorMessage(AppError \| code): string` (pur, messages FR)                                                                                                                                                                                                                 |
| `src/app/features/auth/domain/auth.gateway.ts`                                                            | port abstrait `AuthGateway`                                                                                                                                                                                                                                                     |
| `src/app/features/auth/infra/http-auth.gateway.ts`                                                        | `HttpAuthGateway` (HttpClient → `/api/auth/*`, Zod en sortie)                                                                                                                                                                                                                   |
| `src/app/features/auth/infra/browser-location.ts`                                                         | `InjectionToken<BrowserLocation>` (`assign(url)`) pour la redirection Google (frontière navigateur)                                                                                                                                                                             |
| `src/app/features/auth/session.store.ts`                                                                  | `SessionStore` (ADR-0006)                                                                                                                                                                                                                                                       |
| `src/app/features/auth/require-session.guard.ts`                                                          | `requireSession: CanActivateFn` → `UrlTree /connexion?returnUrl=…`                                                                                                                                                                                                              |
| `src/app/features/auth/ui/sign-in-page.ts`                                                                | `/connexion` : email+mot de passe, lien magique, Google                                                                                                                                                                                                                         |
| `src/app/features/auth/ui/sign-up-page.ts`                                                                | `/inscription`                                                                                                                                                                                                                                                                  |
| `src/app/features/auth/ui/forgot-password-page.ts`, `reset-password-page.ts`                              | `/mot-de-passe-oublie`, `/reinitialiser-mot-de-passe` (si point ouvert 2 validé)                                                                                                                                                                                                |
| `src/app/features/auth/ui/auth-card.ts`                                                                   | gabarit présentationnel commun (titre, slot, liens)                                                                                                                                                                                                                             |
| `src/app/features/favorites/domain/favorite-ids.ts`                                                       | `mergeIds`, `toggleId` purs (sur `ReadonlySet`)                                                                                                                                                                                                                                 |
| `src/app/features/favorites/domain/favorites.gateway.ts`                                                  | port `FavoritesGateway` (`list`, `add`, `remove`, `merge`)                                                                                                                                                                                                                      |
| `src/app/features/favorites/infra/http-favorites.gateway.ts`                                              | `HttpFavoritesGateway`                                                                                                                                                                                                                                                          |
| `src/app/features/favorites/infra/local-favorites.storage.ts`                                             | `LocalFavoritesStorage` (clé `recetteflix_favorites_v1`, Zod à la lecture)                                                                                                                                                                                                      |
| `src/app/features/favorites/favorites.store.ts`                                                           | `FavoritesStore`                                                                                                                                                                                                                                                                |
| `src/app/features/recipes/ui/catalog-page.ts`                                                             | contenu actuel de `<main>` de `app.html`, déplacé tel quel + `<router-outlet>` enfant                                                                                                                                                                                           |
| `src/app/app.routes.ts` (mod.)                                                                            | `''` → `CatalogPage` **eager** (enfant `recettes/nouvelle` gardé) ; pages auth **lazy** (`loadComponent`) ; `**` → `''`                                                                                                                                                         |
| `src/app/app.ts`, `app.html` (mod.)                                                                       | shell : navbar, `<main><router-outlet/></main>`, modales détail/cuisine, footer, `app-live-region`                                                                                                                                                                              |
| `src/app/app.config.ts` (mod.)                                                                            | providers `AuthGateway`, `FavoritesGateway`, `BrowserLocation`, `withInterceptors([sessionExpired])`                                                                                                                                                                            |
| `src/app/features/recipes/infra/http-recipe.gateway.ts` (mod.)                                            | **tous** les replis supprimés (lecture, écriture, import démo Marmiton) ; `toggleFavorite` retiré ; `update` ajouté seulement si consommé (non)                                                                                                                                 |
| `src/app/features/recipes/domain/gateways/recipe.gateway.ts` (mod.)                                       | retrait `toggleFavorite`                                                                                                                                                                                                                                                        |
| `src/app/core/services/recipe.service.ts` (mod.)                                                          | plus de `isFavorite`/localStorage ; chargement réactif à `SessionStore.viewerKey` ; création/suppression **pessimistes** (cf. T11) ; `openAddModal`/`closeAddModal` retirés (route)                                                                                             |
| `src/app/components/navbar/navbar.ts` (mod.)                                                              | lien « Se connecter » / menu compte + « Se déconnecter » ; « Ajouter » → `routerLink="/recettes/nouvelle"` ; « Ma Liste » lit `FavoritesStore`                                                                                                                                  |
| `src/app/components/add-recipe-modal/add-recipe-modal.ts` (mod.)                                          | composant de la route enfant ; fermeture → `navigateByUrl('/')`                                                                                                                                                                                                                 |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts`, `hero-banner.ts`, `row-slider.ts` (mod.) | favori via `FavoritesStore.has(id)`/`toggle(id)` ; suppression affichée si `recipe.canEdit`                                                                                                                                                                                     |

Specs front attendues par `qa` à côté de chaque fichier (`*.spec.ts`), non listées une à une.

### 3. Modèles de données

**Base (Drizzle, `server/db/schema.ts`, colonnes snake_case, clés JS camelCase)** — écrit à la
main, passé à `drizzleAdapter(db, { provider: 'pg', schema: { user: users, session: sessions,
account: accounts, verification: verifications } })` (ADR-0001) :

- `users` : `id text pk`, `name text not null`, `email text not null unique`,
  `email_verified boolean not null default false`, `image text`, `created_at`/`updated_at
timestamptz not null default now()`.
- `sessions` : `id text pk`, `token text not null unique`, `expires_at timestamptz not null`,
  `ip_address text`, `user_agent text`, `user_id text not null → users(id) on delete cascade`,
  timestamps ; index `sessions_user_id_idx`.
- `accounts` : `id text pk`, `account_id`, `provider_id`, `user_id → users on delete cascade`,
  jetons/expirations nullable, `password text` (hash), `scope`, timestamps ; index
  `accounts_user_id_idx`.
- `verifications` : `id`, `identifier`, `value`, `expires_at`, timestamps ; index
  `verifications_identifier_idx`.
- `recipes.owner_id text null → users(id) on delete cascade` + index `recipes_owner_id_idx`.
  `null` ⇔ recette de démonstration (lecture seule). Cascade : supprimer un compte supprime ses
  recettes (pas d'orphelins promus « démo »).
- `favorites` : `user_id → users on delete cascade`, `recipe_id → recipes on delete cascade`,
  `created_at`, **PK composite `(user_id, recipe_id)`** (idempotence par construction) ; index
  `favorites_recipe_id_idx` (cascade côté recette).

**Partagé (Zod source unique, `type` + `z.infer`, immuables)** :

```ts
export const RecipeContentSchema = z.object({ id, title, …, steps, createdAt }); // sans isFavorite
export const RecipeSchema = RecipeContentSchema.extend({ canEdit: z.boolean() }); // vue API
export const CreateRecipeSchema = RecipeContentSchema.omit({ id: true, createdAt: true, matchPercentage: true })
  .extend({ matchPercentage: … .optional() });
export const UpdateRecipeSchema = RecipeContentSchema.omit({ id: true, createdAt: true }).partial();
```

Les objets Zod non stricts **éliminent** les clés inconnues : un `ownerId`/`canEdit`/`isFavorite`
envoyé par le client disparaît à la validation (CA3) — à couvrir par un test, pas à supposer.

**Serveur** : `StoredRecipe = RecipeContent & { readonly ownerId: UserId | null }` (schéma dans
`server/store.ts`, jamais exposé). `UserId` est un **type brandé** fabriqué uniquement par
`server/auth/session.ts` à partir de la session : `RecipeStore.create(data, ownerId: UserId)`
refuse au **compilateur** une chaîne venue du corps de requête (contrainte structurelle →
type system ; l'appartenance d'une recette donnée reste un guard runtime, donnée variable).
`Viewer = { readonly kind: 'anonymous' } | { readonly kind: 'user'; readonly id: UserId }` ;
`WriteDecision = { kind: 'allowed'; recipe } | { kind: 'not-found' } | { kind: 'forbidden' }`,
`switch` exhaustif avec `assertNever`.

**Env (`parseEnv`)** — étage dérivé : `stage = VERCEL_ENV === 'preview' ? 'preview' :
NODE_ENV === 'production' ? 'production' : 'local'`.

| Variable                         | local                                                                                                       | preview           | production   |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- | ----------------- | ------------ |
| `BETTER_AUTH_SECRET` (≥ 32 car.) | optionnelle (absente ⇒ `index.ts` tire un secret aléatoire par processus : sessions perdues au redémarrage) | requise           | requise      |
| `BETTER_AUTH_URL`                | défaut `http://localhost:4200` (origine du front, qui proxifie `/api`)                                      | requise           | requise      |
| `GOOGLE_CLIENT_ID` + `_SECRET`   | les deux ou aucun                                                                                           | les deux ou aucun | **requises** |
| `RESEND_API_KEY` + `EMAIL_FROM`  | optionnelles (absentes ⇒ `DevLogEmailSender`)                                                               | requises          | requises     |

`ServerEnv` reste `readonly`, le message d'erreur ne cite que les noms de variables (existant).

**Front** : `SessionState = { status: 'loading' } | { status: 'anonymous' } | { status:
'authenticated'; user: SessionUser }` ; `AppPath = string & { __brand: 'AppPath' }` (sortie de
`safeReturnUrl` uniquement, seule entrée acceptée par la navigation post-connexion) ; favoris en
`ReadonlySet<string>`.

**Immutabilité (profil `strict`)** : champs `readonly`, collections `readonly T[]`/`ReadonlySet`,
toute évolution produit une nouvelle valeur ; seule mutation sanctionnée : `set`/`update` d'un
signal privé. `SessionStore`, `FavoritesStore`, `NotificationStore` exposent des `Signal<T>`
(`.asReadonly()` / `computed`), jamais de `WritableSignal`. Aucune escape hatch prévue.

### 4. Réactivité

- `SessionStore` : signal privé `SessionState`, `computed` `user`, `isAuthenticated`,
  `viewerKey` (`'anon'` ou id utilisateur) ; chargement initial `GET /api/auth/get-session` à la
  construction (non bloquant : pas d'`provideAppInitializer`, le guard attend `status !== 'loading'`
  via `toObservable(...).pipe(filter, take(1))`).
- `RecipeService` : chargement via `rxResource({ params: () => session.viewerKey(), stream:
() => gateway.getAll() })` → le catalogue (et `canEdit`) se recharge à la connexion/déconnexion ;
  `isLoading`/`error` dérivés du resource (plus de `subscribe()` nu).
- `FavoritesStore` : `effect` unique sur la transition de `viewerKey` (seul effet légitime :
  synchroniser une source externe) ; commandes `toggle(id)` async internes.
- Formulaires : **Signal Forms** (`@angular/forms/signals`, stable v22) avec `[formRoot]` +
  action de soumission async ; erreurs serveur rattachées au formulaire (skill
  `angular-signal-forms`). Pas de RxJS hors `HttpClient`.

### 5. État partagé & coordination

| Construction                                                                        | Type                                            | Justification                                                                                                                                                                                                                                                                                           |
| ----------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SessionStore`                                                                      | **Store** (signals natifs, pas `@ngrx/signals`) | possède l'état, partagé navbar/guard/pages/favoris/catalogue, commandes internes (`refresh`, `markSignedOut`, `signOut`). Écart au profil (lib `@ngrx/signals` non installée) assumé en ADR-0006 : 3 champs, pas de sélecteurs complexes ; promotion à `@ngrx/signals` au premier store qui en a besoin |
| `FavoritesStore`                                                                    | **Store** (idem)                                | possède les ids favoris, partagé hero/row-slider/détail/navbar                                                                                                                                                                                                                                          |
| `NotificationStore`                                                                 | **Store** (idem)                                | message courant partagé, commandes internes                                                                                                                                                                                                                                                             |
| `AuthGateway`/`HttpAuthGateway`                                                     | **Gateway**                                     | traversée HTTP vers `/api/auth/*`, validation Zod au bord, renvoie `Observable`/`Promise` de résultats ; aucun état                                                                                                                                                                                     |
| `FavoritesGateway`/`HttpFavoritesGateway`                                           | **Gateway**                                     | idem `/api/me/favorites*`                                                                                                                                                                                                                                                                               |
| `LocalFavoritesStorage`                                                             | **Gateway** (storage)                           | seule lecture/écriture de `localStorage` des favoris, Zod à la lecture, erreurs de stockage → valeur vide **explicite** (pas de `catch {}` muet : décision « stockage indisponible ⇒ visiteur sans favoris persistés », commentée en une ligne de WHY)                                                  |
| Pages auth                                                                          | signals locaux                                  | état de soumission propre à l'écran                                                                                                                                                                                                                                                                     |
| Serveur `AuthService`, `FavoriteStore`, `RecipeStore`, `EmailSender`, `RateLimiter` | ports injectés dans `createApp(deps)`           | pattern serveur du profil                                                                                                                                                                                                                                                                               |

Pas de facade : aucune coordination multi-use-case instance-scopée ne le justifie.

### 6. Cross-platform

Aucune cible native (profil). Seule abstraction navigateur : `BrowserLocation` (`InjectionToken`,
impl `window.location.assign`) pour la redirection Google, doublée en test (frontière navigateur).

### 7. Bibliothèques

- **`better-auth` 1.7.18 exacte** (décision utilisateur) — serveur uniquement. **Pas** de
  `better-auth/client` côté Angular (ADR-0006) : `HttpClient` + Zod suffisent, évite un second
  client HTTP (`better-fetch`) et un second système réactif (`nanostores`) dans le bundle.
- **Aucun SDK d'email** : Resend appelé par `fetch` (une requête `POST https://api.resend.com/emails`),
  derrière le port `EmailSender` (≈ 30 lignes, testable par un `fetch` doublé — frontière réseau
  sortant). Changer de fournisseur = un adapter.
- `hono/csrf`, `hono/cors` : déjà dans `hono`.
- `auth@1.7.18` (CLI) : **non** ajouté en dépendance ; `pnpm dlx auth@1.7.18 generate` peut servir
  une fois de **contre-vérification** du schéma écrit à la main (le contrôle runtime de
  l'adaptateur fait foi en test).

### 8. Risques & inconnues

- **Pré-détournement de compte** (non vérifié) : un tiers inscrit `victime@x` par mot de passe ;
  la victime se connecte ensuite par lien magique ⇒ le compte est vérifié **avec le mot de passe
  du tiers**. `qa` écrit le test en T5 ; s'il est rouge sur une config Better Auth standard, le
  correctif (hook `databaseHooks`/révocation du mot de passe à la 1ʳᵉ vérification par lien) est
  un **renvoi de tranche** à l'architecte, pas un contournement.
- **Topologie de déploiement inconnue** (aucun `vercel.json`/fonction API dans le dépôt) : le
  plan suppose front et `/api` **sur la même origine** (cookies `SameSite=Lax`, CSRF par
  `Origin`). Une API sur un autre domaine invaliderait ADR-0003 (cookies `SameSite=None`,
  `crossSubDomainCookies`).
- **Calibrage des budgets d'auth** (10/min/IP connexion-inscription, 5/min/IP envois d'email) :
  parie que les foyers derrière une même IP (NAT familial, réseau d'école) restent sous ces seuils
  et qu'un limiteur **par IP** suffit au lancement — il ne protège ni du credential stuffing
  distribué, ni du bombardement d'emails d'une victime depuis plusieurs IP (limite par adresse
  email désormais couverte en T5 ; le credential stuffing distribué reste hors périmètre).

### Tranches

> **Coupure de déploiement** : les tranches sont autonomes **en test**, pas en production. T2
> rend les écritures authentifiées alors que le front ne sait pas se connecter avant T8 :
> **aucune mise en prod de l'API entre T2 et T13**. Les migrations 0002–0004 sont additives et
> peuvent partir avant ; **T14 (contract) part dans un déploiement ultérieur**, après une release
> stable de T1–T13 (fenêtre de rollback du code écoulée). Chaque migration : relue, testée depuis
> zéro **et** depuis le schéma actuel (PGlite), puis sur une branche Neon jetable avant prod.

**Backend**

- **Tranche 1 — un visiteur crée un compte email + mot de passe et obtient une session**
  (hypothèse : point ouvert 2 validé « vérification au lancement »).
  Fichiers : `env.ts`, `schema.ts` (4 tables d'auth), migration `0002_auth_tables`,
  `auth/auth-service.ts`, `auth/auth.ts` (`emailAndPassword: { enabled, requireEmailVerification:
true, minPasswordLength: 12 }`, `emailVerification: { sendOnSignUp: true,
autoSignInAfterVerification: true }`, `rateLimit: { enabled: false }`, `telemetry: { enabled:
false }`, `advanced: { useSecureCookies: stage !== 'local', cookiePrefix: 'rf', ipAddress }`),
  `auth/email.ts` (port + `DevLogEmailSender`), `auth/email-templates.ts`, `auth/session.ts`
  (`loadSession`), `auth/auth-routes.ts` (montage sans limiteur), `app.ts`, `index.ts`.
  Tests (`app.request()`, Better Auth réel sur **PGlite** migré depuis zéro, et sur
  `memoryAdapter`, `EmailSender` = enregistreur — frontière email) :
  `POST /api/auth/sign-up/email` → 200 + email de vérification capturé ; **même réponse** pour un
  email déjà inscrit (anti-énumération) ; `POST /sign-in/email` avant vérification → 403
  `EMAIL_NOT_VERIFIED` ; `GET` du lien capturé (inscription faite avec `callbackURL: '/'`) →
  302 vers `/` + `Set-Cookie` `HttpOnly; SameSite=Lax; Path=/` (et `Secure` en config `production`) ; `GET /api/auth/get-session` avec le cookie →
  corps conforme à `GetSessionResponseSchema` (schéma partagé : garde le front honnête), sans
  cookie → `null` ; `POST /sign-out` → session `null` ensuite ; `parseEnv` : secret/URL absents en
  production → lève en ne citant que les noms ; migrations depuis zéro et depuis 0000+0001 avec
  données (recettes intactes). Gabarits : URL échappée dans le HTML.
  Si le point ouvert 2 est refusé : `requireEmailVerification: false`, l'inscription pose
  directement le cookie, et le test d'anti-énumération devient un **risque accepté** tracé.
- **Tranche 2 — les écritures exigent une session, sont protégées CSRF, et l'auth est limitée
  en débit.** Fichiers : `auth/session.ts` (`requireUser`), `app.ts` (`requireUser` sur `POST
/api/recipes`, `POST /import-url`, `PUT`/`DELETE /:id`, `PATCH /:id/favorite` tant qu'il
  existe ; `csrf({ origin: allowedOrigins })` sur `/api/*` ; `cors({ credentials: true })`),
  `auth/auth-routes.ts` (buckets `auth` 10/min : `/sign-in/email`, `/sign-up/email`,
  `/sign-in/social`, `/reset-password` ; `auth-email` 5/min : `/sign-in/magic-link`,
  `/request-password-reset`, `/send-verification-email`).
  Tests : CA1 — chaque route d'écriture sans cookie → **401** problem+json, cookie de session
  révoquée → 401, avec session → 201/200 ; `POST` `text/plain` ou `DELETE` sans content-type avec
  `Origin: https://evil.example` → **403** problem+json, même requête depuis une origine autorisée
  → passe ; `Origin` autorisée → `Access-Control-Allow-Credentials: true`, origine inconnue → pas
  d'en-têtes CORS ; 11ᵉ `sign-in/email` dans la minute pour une IP → **429** problem+json +
  `Retry-After`, autre IP → passe ; 6ᵉ demande de lien magique → 429 ; `GET /get-session` jamais
  limité ; lectures `GET /api/recipes*` toujours publiques (200 sans cookie).
- **Tranche 3 — seul l'auteur modifie ou supprime sa recette ; le catalogue dit qui peut
  éditer.** Fichiers : `schema.ts` + migration `0003_recipes_owner`, `store.ts`,
  `drizzle-store.ts`, `seed-data.ts`, `recipes/authorization.ts`, `recipes/recipe-view.ts`,
  `core/models/recipe.model.ts` (`RecipeContentSchema`, `canEdit`), `initial-recipes.ts`,
  `app.ts`.
  Tests : CA3 — `POST` avec `ownerId` forgé dans le corps → la recette appartient à l'appelant ;
  CA2 — `PUT`/`DELETE` par un autre utilisateur → **403** ; sur recette de démo → **403** pour
  tous ; par l'auteur → 200 ; id inconnu → 404 (avant 403) ; CA4 — `GET /api/recipes` et `/:id` :
  `canEdit` vrai pour l'auteur, faux pour un autre et pour un visiteur, **aucune** clé `ownerId`
  ni `email` dans le JSON ; contrat `RecipeStore` (mémoire + PGlite) : `create` conserve
  l'auteur, recettes initiales sans auteur ; `decideWrite` (pur) : 3 issues ; migration depuis
  le schéma actuel → recettes existantes `owner_id IS NULL`.
- **Tranche 4 — chaque compte a ses favoris (expand).** Fichiers : `schema.ts` + migration
  `0004_favorites`, `favorites/favorite-store.ts`, `db/drizzle-favorite-store.ts`,
  `core/models/favorite.model.ts`, `app.ts` (`GET /api/me/favorites` → `{ recipeIds }`, `PUT
/api/me/favorites/:recipeId` → 204, `DELETE …/:recipeId` → 204, `POST /api/me/favorites/merge`
  `{ recipeIds }` → 200 `{ recipeIds }` ; **retrait** de `PATCH /api/recipes/:id/favorite` ;
  `isFavorite` retiré des schémas partagés, colonne SQL **conservée**).
  Tests : CA5 — A ajoute R, B ne voit pas R ; `PUT` deux fois → une seule entrée ; `DELETE` d'un
  favori absent → 204 ; recette inconnue → 404 ; merge : ignore les ids inconnus, dédoublonne,
  renvoie l'union, > 500 ids → 400 ; 401 sans session sur les 4 routes ; suppression d'une recette
  → favori disparu (cascade, PGlite) ; contrat `FavoriteStore` mémoire + PGlite ; migration :
  `recipes.is_favorite` toujours présente et intacte.
- **Tranche 5 — connexion par lien magique et mot de passe oublié** (point ouvert 2).
  Fichiers : `auth/auth.ts` (`magicLink({ sendMagicLink, storeToken: 'hashed', expiresIn: 600 })`,
  `emailAndPassword.sendResetPassword`), `auth/email-templates.ts`.
  Tests : demande → email capturé dont l'URL pointe `BETTER_AUTH_URL/api/auth/magic-link/verify` ;
  ouverture → cookie de session ; **seconde** ouverture du même lien → pas de session (usage
  unique) ; `callbackURL: 'https://evil.example'` → 403 (`INVALID_CALLBACK_URL`) ; jeton stocké
  ≠ jeton envoyé (haché) ; reset : demande → email, `POST /reset-password` → ancien mot de passe
  refusé, nouveau accepté ; demande de reset sur email inconnu → **même** réponse 200 ;
  pré-détournement (cf. Risques) : documenter le comportement observé.
  **Limite par adresse cible** (décision utilisateur) : en plus de la limite par IP, chaque envoi
  d'email (lien magique, vérification, reset) consomme un budget de **3/heure par adresse**,
  clé `auth-email:<sha256(email normalisé)>` dans le limiteur Postgres existant (jamais l'email
  en clair dans `rate_limits`). Au-delà : **même réponse 200 générique** que le cas nominal (pas
  d'oracle d'existence de compte) et aucun email envoyé. Tests : 4ᵉ demande en une heure pour la
  même adresse depuis 4 IP différentes → aucun 4ᵉ email capturé, réponse identique ; adresse
  normalisée (casse, espaces) → même budget ; la clé stockée ne contient pas l'email.
- **Tranche 6 — Google et envoi réel des emails en environnement déployé.** Fichiers :
  `auth/auth.ts` (`socialProviders.google` **seulement** si les deux identifiants sont présents),
  `auth/email.ts` (`createResendEmailSender`), `env.ts` (exigences par étage), `index.ts`,
  `.env.example`.
  Tests : config Google présente → `POST /api/auth/sign-in/social { provider: 'google',
callbackURL: '/' }` → 200 `{ url }` vers `accounts.google.com` avec `redirect_uri =
BETTER_AUTH_URL/api/auth/callback/google` (aucun appel réseau) ; absente → erreur Better Auth
  (provider introuvable), pas de 500 ; Resend : `fetch` doublé reçoit `POST` + `Authorization:
Bearer` + payload attendu ; réponse non-2xx → `EmailDeliveryError` (sans la clé dans le
  message) ; `parseEnv` : Google requis en `production`, optionnel en `preview`, paire incomplète
  → lève ; Resend requis hors `local`.

**Front**

- **Tranche 7 — l'application connaît la session et la navbar l'affiche.** Fichiers :
  `core/models/session.model.ts`, `features/auth/domain/auth.gateway.ts`,
  `infra/http-auth.gateway.ts` (`getSession`, `signOut`), `session.store.ts`, `navbar.ts`,
  `app.config.ts`.
  Tests (`HttpTestingController`) : démarrage `loading` → `authenticated` (réponse valide) /
  `anonymous` (`null`) ; réponse non conforme au schéma → `anonymous` + erreur signalée (pas de
  session fantôme) ; navbar : lien « Se connecter » vers `/connexion` en anonyme, nom + bouton
  « Se déconnecter » en connecté ; déconnexion → `POST /api/auth/sign-out` puis `anonymous`.
- **Tranche 8 — un visiteur se connecte par email et revient à son intention.** Fichiers :
  `app.routes.ts`, `app.ts`/`app.html` (shell + landmarks), `features/recipes/ui/catalog-page.ts`
  (déplacement du `<main>` actuel), `features/auth/domain/return-url.ts`,
  `domain/auth-error-message.ts`, `core/http/http-problem.ts`, `ui/auth-card.ts`,
  `ui/sign-in-page.ts` (formulaire email + mot de passe), `http-auth.gateway.ts`
  (`signInWithEmail`).
  Tests : `safeReturnUrl` (pur) — `/recettes/nouvelle` gardé, `//evil.example`, `/\evil`,
  `https://evil.example`, `javascript:…`, `%2F%2Fevil`, non-string, vide → `/` ; connexion
  réussie → `SessionStore` `authenticated` + navigation vers `returnUrl` validé ; erreurs : 401
  identifiants → message générique (« Email ou mot de passe incorrect »), 403
  `EMAIL_NOT_VERIFIED` → message + action « renvoyer l'email », 429 → message avec délai ; message
  d'erreur dans `role="alert"`, focus déplacé sur le `h1` à l'arrivée sur la page ; une seule
  région `main`/`banner`/`contentinfo` sur `/` et `/connexion` ; axe sans violation.
- **Tranche 9 — inscription, vérification et réinitialisation côté écran.** Fichiers :
  `ui/sign-up-page.ts`, `ui/forgot-password-page.ts`, `ui/reset-password-page.ts`,
  `http-auth.gateway.ts` (`signUp`, `requestPasswordReset`, `resetPassword`,
  `sendVerificationEmail`), `app.routes.ts`.
  Tests : inscription → écran « vérifiez votre boîte mail » quel que soit l'email (pas
  d'énumération côté UI) ; validation au bord (email, mot de passe ≥ 12, confirmation) avant tout
  appel HTTP ; reset : jeton lu en query (`?token=`), `?error=INVALID_TOKEN` → message + lien de
  nouvelle demande ; succès → `/connexion`.
- **Tranche 10 — lien magique et Google depuis l'écran de connexion.** Fichiers :
  `ui/sign-in-page.ts`, `http-auth.gateway.ts` (`requestMagicLink`, `googleSignInUrl` avec
  `disableRedirect: true`), `infra/browser-location.ts`.
  Tests : lien magique → `POST /sign-in/magic-link { email, callbackURL: returnUrl validé }` puis
  état « lien envoyé » (`role="status"`) ; Google → `BrowserLocation.assign(url reçue)` avec
  `callbackURL` = `returnUrl` validé, jamais la valeur brute de la query ; erreur provider → message.
- **Tranche 11 — plus aucune écriture silencieuse en local ; les refus sont montrés.** Fichiers :
  `http-recipe.gateway.ts` (suppression de tous les `catchError` de repli, du stockage
  `recetteflix_custom_recipes_v1` et de l'échantillon Marmiton), `recipe.gateway.ts`,
  `recipe.service.ts` (`rxResource` ; création : ajout **après** 201, suppression : retrait
  **après** 200, plus d'id local `recette-…`), `core/http/session-expired.interceptor.ts`,
  `core/notifications/notification-store.ts`, `shared/ui/live-region.ts`, `app.html`.
  Tests : CA11 — `POST` répond 401 / 403 / 429 → aucune écriture `localStorage` (espion sur le
  stockage, frontière doublable), liste inchangée, message dans la région live (429 : délai issu de
  `Retry-After`) ; 401 → `SessionStore` passe `anonymous` ; panne réseau en lecture → état
  d'erreur affiché (plus de catalogue de démo substitué en silence) ; import en 401 → erreur, plus
  d'échantillon Marmiton.
- **Tranche 12 — les actions réservées suivent la session.** Fichiers :
  `require-session.guard.ts`, `app.routes.ts` (enfant `recettes/nouvelle` de `''`,
  `canActivate: [requireSession]`), `navbar.ts` (« Ajouter » = `routerLink`),
  `add-recipe-modal.ts` (route), `recipe-detail-modal.ts` (bouton Supprimer `@if
(recipe.canEdit)`), `recipe.service.ts` (rechargement sur `viewerKey`).
  Tests : guard en `anonymous` → `UrlTree` `/connexion?returnUrl=%2Frecettes%2Fnouvelle` ;
  `authenticated` → `true` ; `loading` → attend la résolution (pas de redirection prématurée) ;
  parcours : visiteur clique « Ajouter » → connexion → revient sur la modale d'ajout ; Supprimer
  absent si `canEdit: false`, présent si `true` ; après connexion, `GET /api/recipes` est
  rappelé. (Pas d'exemple Router-en-test stable dans le dépôt : `qa` pose le premier avec
  `provideRouter` + `RouterTestingHarness`.)
- **Tranche 13 — « Ma Liste » suit le compte, sans perte à la connexion.** Fichiers :
  `features/favorites/**`, `hero-banner.ts`, `row-slider.ts`, `recipe-detail-modal.ts`,
  `navbar.ts`, `recipe.service.ts` (`favoriteRecipes`/« Ma Liste » lisent `FavoritesStore` ;
  `heroRecipe` = favori avec bannière, sinon première recette avec bannière, sinon première).
  Tests : visiteur bascule R → `localStorage` mis à jour, aucun appel HTTP ; connexion avec local
  `[a, b]` → **un** `POST /merge { recipeIds: [a, b] }`, store = réponse serveur, clé locale vidée
  **après** succès seulement ; merge en échec → clé locale intacte + message ; local vide → pas de
  `merge`, simple `GET` ; connecté bascule → `PUT`/`DELETE`, rollback + message si erreur ;
  déconnexion → liste vide (les favoris du compte ne sont pas copiés en local) ; `mergeIds`/
  `toggleId` purs ; lecture locale corrompue → liste vide.

**Contract (déploiement séparé)**

- **Tranche 14 — `recipes.is_favorite` disparaît.** Fichiers : `schema.ts`, migration
  `0005_drop_recipes_is_favorite`, `drizzle-store.ts` (si référence résiduelle).
  Tests : migrations depuis zéro et depuis le schéma post-T13 (avec favoris et recettes) → aucune
  perte ; contrat `RecipeStore` et `FavoriteStore` verts. Prérequis de livraison : T1–T13 en
  production et stables ; rollback du code au-delà de ce point impossible sans recréer la colonne
  (acceptable : plus aucun code ne la lit depuis T4).

### Décisions de l'utilisateur sur les points ouverts (2026-11-06)

1. **Service d'email : Resend** (transfert hors UE à mentionner dans la politique de
   confidentialité).
2. **Vérification d'email et mot de passe oublié : dès le lancement.**
3. **Déploiement : un seul projet Vercel, front et API sur la même origine** (`/api`) — ADR-0003
   s'applique tel quel.
4. **Budgets de débit : validés, plus une limite par adresse email cible** (3 envois/heure, cf.
   Tranche 5).
5. Client Google et domaine de production : **à fournir par l'utilisateur** avant T6.

### Points ouverts — propositions de l'architecte (historique de la proposition)

1. **Service d'email — proposition : Resend**, appelé par `fetch` derrière le port `EmailSender`.
   Raisons : API REST minimale (une requête), domaine d'envoi vérifié (SPF/DKIM) simple, offre
   gratuite suffisante au lancement. Alternative sérieuse : **Brevo** si la résidence des données
   dans l'UE est exigée (Resend est un sous-traitant US : adresses email = données personnelles,
   transfert à encadrer au RGPD). Le port rend le changement local (un adapter). **En dev sans
   clé** : `DevLogEmailSender` écrit le lien sur la sortie du serveur (`console.info`, étage
   `local` uniquement ; `parseEnv` refuse l'absence de clé hors `local`, donc jamais en
   preview/prod). Prérequis utilisateur : domaine d'expédition et `EMAIL_FROM`.
2. **Vérification d'email et mot de passe oublié — proposition : les deux dès le lancement.**
   Vérification (`requireEmailVerification: true`) : c'est elle qui active la réponse
   d'inscription **générique** (sinon 422 `USER_ALREADY_EXISTS` = énumération des comptes), qui
   empêche de squatter l'adresse d'autrui, et qui conditionne la liaison sûre avec Google
   (`requireLocalEmailVerified`). Mot de passe oublié : sans lui, un compte par mot de passe est
   perdu à l'oubli (le lien magique le contourne, mais seulement si l'utilisateur y pense). Coût
   marginal une fois l'envoi d'email en place : 2 gabarits, 2 écrans (T5, T9). Si refusé :
   T1/T5/T9 se réduisent comme indiqué en T1.
3. **Client OAuth Google — proposition** : l'utilisateur crée un client OAuth « Application Web »
   (Google Cloud Console, écran de consentement en mode test puis publication). URI de
   redirection autorisées : `http://localhost:4200/api/auth/callback/google` (dev : le front
   proxifie `/api`, `BETTER_AUTH_URL=http://localhost:4200`) et
   `https://<domaine-prod>/api/auth/callback/google`. **Preview Vercel** : Google n'accepte pas
   de joker dans les URI de redirection → Google **désactivé en preview** (identifiants absents,
   `parseEnv` l'autorise à l'étage `preview`), email/mot de passe et lien magique y restent
   testables ; si Google en preview devient nécessaire, ajouter le plugin `oauth-proxy` (vérifié
   présent) dans une spec dédiée. En dev sans identifiants : bouton Google affiché, erreur
   « indisponible sur cet environnement » à l'usage. Prérequis : domaine de production connu.
4. **Budgets de débit** (cf. Risques) : 10/min/IP connexion-inscription, 5/min/IP envois d'email.
5. **Recettes créées localement par des visiteurs** (`recetteflix_custom_recipes_v1`) : elles ne
   sont plus lues après T11 (la création exige un compte). Proposition : clé laissée en place, non
   migrée (pas d'import automatique vers un compte — contenu non validé, auteur inconnu).

## Plan de test

### Tranche 1 — un visiteur crée un compte email + mot de passe et obtient une session

Harnais : `createApp(deps)` + `app.request()`, Better Auth réel via `createAuth`, sur deux bases
(`describe.each`) : `memoryAdapter` et PGlite migré depuis zéro. Seule doublure : `EmailSender`
(`server/testing/recording-email-sender.ts`, frontière email). Cookies rejoués par
`server/testing/cookies.ts` (`CookieJar`, `setCookies`).

**`server/auth/auth.spec.ts`** (15 tests × 2 bases + 3)

- `inscrit un visiteur sans ouvrir de session et lui envoie un lien de vérification` — 200,
  `user: { email, emailVerified: false }`, champ `token` absent ou nul, aucun cookie
  `*.session_token`, un email à l'adresse.
- `pointe le lien de vérification sur l'origine publique du front, retour vers /` — lien extrait du
  `text` : origine = `baseURL`, chemin `/api/auth/verify-email`, `callbackURL=/`.
- `répond comme à une inscription neuve quand l'email est déjà inscrit` — même statut, mêmes clés
  de premier niveau, `token: null`, aucun cookie.
- `ne remplace pas le mot de passe du compte existant lors d'une inscription en double` — après
  vérification, le mot de passe du doublon est refusé (401, sans cookie), celui du titulaire ouvre
  une session (200 + cookie).
- `refuse 400 un mot de passe de moins de 12 caractères, sans envoyer d'email` — code
  `PASSWORD_TOO_SHORT`, aucun email.
- `refuse 403 EMAIL_NOT_VERIFIED la connexion avant vérification, sans cookie`.
- `ouvre une session par le lien de vérification : 302 vers / et cookie HttpOnly SameSite=Lax` —
  `Location: /`, cookie `rf.session_token` avec `HttpOnly`, `SameSite=Lax`, `Path=/`, sans `Secure`
  en local.
- `renvoie avec le cookie une session conforme au schéma partagé avec le front` —
  `GetSessionResponseSchema.parse` réussit ; `user` = `{ name, email, emailVerified: true }`.
- `n'expose pas le jeton de session dans le corps de get-session` — la valeur du jeton (partie du
  cookie `rf.session_token` avant le point de signature) n'apparaît nulle part dans le corps brut ;
  pas de `session.token` ; la session reste reconnue (`user.email`).
- `n'expose pas le jeton de session dans le corps de la connexion par mot de passe` — après
  vérification, 200 + cookie ; jeton absent du corps brut, champ `token` absent ou nul.
- `renvoie null à get-session sans cookie` — 200, corps `null`.
- `ferme la session à la déconnexion : get-session renvoie ensuite null` — à la fois avec le jar
  mis à jour et avec l'ancien cookie rejoué (session révoquée côté serveur).
- `refuse 403 INVALID_ORIGIN une déconnexion avec cookie venue d'une origine étrangère` — et la
  session reste valide.
- `identifie le lecteur à partir du cookie de session` — `getViewer` → `{ kind: 'user', id }`, id =
  `user.id` de get-session.
- `identifie un lecteur anonyme sans cookie ou avec un cookie inconnu` — `{ kind: 'anonymous' }`.
- (Postgres seul) `renvoie un utilisateur de même forme que pour une inscription neuve` — mêmes
  clés `user` pour le doublon.
- (schéma partagé) `ne transmet pas de jeton au front même si la réponse en contient un` —
  `GetSessionResponseSchema.parse` d'un corps réel enrichi de `session.token` : sortie sans
  `session.token`, utilisateur intact (le schéma ne déclare pas `token` et l'élimine).
- (production) `pose un cookie Secure préfixé __Secure-` — `__Secure-rf.session_token` avec
  `Secure`, `HttpOnly`, `SameSite=Lax` ; lien vers l'origine de production.

**`server/auth/email-templates.spec.ts`** (3 tests)

- `échappe l'URL dans le HTML pour qu'elle ne puisse pas sortir de l'attribut` — `&amp;`, `&quot;`,
  `&lt;script&gt;` présents ; ni `<script>` ni `"><` bruts.
- `échappe le nom saisi à l'inscription, qui est contrôlé par l'inscrivant` — pas de `<a href=…>`
  injecté.
- `porte le lien tel quel dans la version texte`.

**`server/env.spec.ts`** (8 nouveaux tests + golden adapté)

- golden `applique des valeurs par défaut sûres en développement` : ajout de `stage: 'local'`,
  `betterAuthSecret: undefined`, `betterAuthUrl: 'http://localhost:4200'` (champs nouveaux du
  contrat `ServerEnv`, aucune valeur existante modifiée).
- `dérive l'étage local | production | preview` (`it.each`).
- `transmet le secret et l'URL publique d'auth fournis`.
- `en production | en preview` × `exige BETTER_AUTH_SECRET | BETTER_AUTH_URL` — message cite le nom.
- `refuse un secret de moins de 32 caractères sans le citer`.
- `refuse une URL d'auth invalide`.

**`server/db/migrations.spec.ts`** (2 nouveaux tests)

- `créent les tables d'authentification et leurs index depuis zéro` — `users`, `sessions`,
  `accounts`, `verifications` ; index `sessions_user_id_idx`, `accounts_user_id_idx`,
  `verifications_identifier_idx`.
- `s'appliquent sur le schéma déployé (0000 + 0001) sans toucher aux données` — journal tronqué à
  `0001_rate_limits`, recette + ligne `rate_limits` insérées, puis migration complète : données
  identiques, tables d'auth présentes.

Sweep : `buildApp` de `server/app.spec.ts` n'est **pas** adapté dans ce RED (l'importer vers
`createAuth` aujourd'hui casserait 21 tests verts à l'import). Si `AppDeps.auth` devient requis,
c'est une adaptation mécanique (construction d'entrée seule) à faire au GREEN.

Scaffold dû au GREEN (seuls échecs du typecheck, tous symboles applicatifs) :
`src/app/core/models/session.model.ts` (`GetSessionResponseSchema`), `server/auth/auth.ts`
(`createAuth`, `CreateAuthOptions`), `server/auth/email.ts` (`EmailMessage`, `EmailSender`),
`server/auth/email-templates.ts` (`verificationEmail`), `AppDeps.auth` (`server/app.ts`),
`ServerEnv.stage | betterAuthSecret | betterAuthUrl` (`server/env.ts`). Contrat ajouté par la
session principale : aucune réponse `/api/auth/*` ne porte la valeur du jeton de session dans son
corps (Better Auth 1.7.18 la renvoie par défaut dans `get-session` et `sign-in/email`).

RED confirmé via la commande test du profil le 2026-11-06 21:42 : `pnpm test` front 13/13 verts ;
`DATABASE_URL= pnpm test:server` → **13 failed / 105 total** (92 passed = baseline 93 moins le
golden adapté), tous des `AssertionError` (env, migrations), plus 2 fichiers en échec d'import
(module absent : `auth.spec.ts`, `email-templates.spec.ts`, 36 tests). Ces 36 tests ont été
contrôlés sur une implémentation jetable (supprimée ensuite) : avec jeton retiré des corps, 35
passent (le cas Postgres-seul tombe sur la mémoire, comme prévu) ; sans retrait du jeton, les 4
tests « n'expose pas le jeton » tombent ; retirer `disableOriginCheck: false` ou
`useSecureCookies` fait tomber les tests visés. Format vert ; lint vert une fois les modules
présents.

### Tranche 2 — les écritures exigent une session, sont protégées CSRF, et l'auth est limitée en débit

Harnais partagé (nouveau, `server/testing/`) : `buildTestApp(overrides)` (`test-app.ts` : app
complète, store et limiteur mémoire, Better Auth réel sur `memoryAdapter`, `RecordingEmailSender`,
`TEST_ORIGIN`) ; `openSession(testApp, user?)` (`session.ts` : inscription → lien de vérification
capturé → cookie ; `request` rejoue le cookie + `Origin` autorisée ; `signOut`) ;
`browserRequest(init, { cookie?, origin? })` (un navigateur envoie `Origin` sur tout non-`GET`) ;
builder `aCreateRecipeInput(overrides)` (`recipe-builder.ts`). Horloge fixe injectée
(`12:00:30` ⇒ `Retry-After: 30`), aucune attente réelle. Seule doublure : `EmailSender`.

**`server/app.spec.ts` — `Écritures réservées aux sessions`** (14 tests)

- `refuse 401 $route sans session, sans rien modifier` (`it.each` × 5 : `POST /api/recipes`,
  `POST /import-url`, `PUT /:id`, `DELETE /:id`, `PATCH /:id/favorite`, cible = recette seedée,
  `Origin` autorisée pour isoler l'absence de session) — 401, `application/problem+json`,
  `{ type: 'about:blank', status: 401 }`, `store.getAll()` identique avant/après.
- `refuse 401 $route avec le cookie d'une session fermée, sans rien modifier` (`it.each` × 5) —
  session ouverte puis `sign-out`, ancien cookie rejoué : mêmes assertions.
- `met à jour une recette avec une session valide` — recette créée par la session, `PUT` → 200,
  titre changé dans la réponse et dans un `GET` ultérieur.
- `supprime une recette avec une session valide` — `DELETE` → 200 `{ id }`, `GET` ensuite → 404.
- `sert $read du catalogue sans session` (`it.each` × 2 : liste, détail) — 200 sans cookie.

**`server/app.spec.ts` — `Protection CSRF des écritures authentifiées`** (4 tests)

- `refuse 403 une création en text/plain venue d'une origine étrangère, sans rien créer` — cookie
  valide + `Origin: https://evil.example` → 403 problem+json, catalogue inchangé.
- `refuse 403 une suppression sans content-type venue d'une origine étrangère, sans rien supprimer`
  — 403 problem+json, la recette répond toujours 200.
- `laisse une création en text/plain de l'origine déclarée atteindre la validation JSON` — 400
  problem+json (CSRF franchi, corps non JSON refusé), catalogue inchangé.
- `laisse une suppression sans content-type de l'origine déclarée aboutir` — 200, puis 404.

**`server/app.spec.ts` — `Durcissement HTTP`, CORS** (4 tests, remplacent
`n'autorise en CORS que les origines déclarées`)

- `accorde à une origine déclarée l'accès avec credentials (requête simple | preflight)` —
  `Access-Control-Allow-Origin` = origine, `Access-Control-Allow-Credentials: true`.
- `n'envoie aucun en-tête CORS à une origine inconnue (requête simple | preflight)` — aucun en-tête
  `access-control-*` (la variante simple est verte aujourd'hui et tombe si `credentials: true` est
  posé sans filtrer l'origine : le `cors` de Hono émet `Allow-Credentials` inconditionnellement).

**`server/auth/auth-routes.spec.ts` — `Limitation de débit des routes d'authentification`** (5 tests)

- `répond 429 avec Retry-After à la 11ᵉ connexion par mot de passe de la minute pour une IP` — 10
  × 401 (handler atteint), 11ᵉ → 429 problem+json + `Retry-After: 30`, autre IP → 401.
- `répond 429 à la 11ᵉ inscription de la minute pour une IP` — 10 × 200, 11ᵉ → 429, autre IP → 200.
- `partage un seul budget de 10 par minute entre connexion et inscription` — 5 × 401 + 5 × 200,
  puis connexion → 429 (bucket `auth` commun).
- `répond 429 au 6ᵉ renvoi d'email de vérification de la minute pour une IP` — 5 × 200, 6ᵉ → 429,
  autre IP → 200.
- `ne limite jamais la lecture de session, même budget de connexion épuisé` — 11 connexions puis
  30 `get-session` depuis la même IP → 30 × 200.

Non testés en T2 (endpoints absents ou inertes avant leur tranche) : `/sign-in/magic-link` et
`/request-password-reset` (bucket `auth-email`) et `/reset-password` (bucket `auth`) → T5 ;
`/sign-in/social` → T6. À ajouter à l'énumération des chemins limités dans ces tranches.

**Tests existants adaptés (changement de contrat CA1 voulu : écrire exige une session)** — entrée
seule changée (requête portée par `openSession`), aucune valeur attendue ni assertion modifiée :

- `refuse 400 une création invalide en listant les champs fautifs` — `POST` sans session ⇒ 401.
- `refuse 400 un corps JSON malformé` — idem.
- `crée une recette valide et la renvoie en 201` — idem.
- `répond 404 à la mise à jour d'une recette inexistante` — `PUT` ⇒ 401 avant le 404.
- `renvoie 422 avec un message lisible quand l'import échoue de façon attendue` — `POST /import-url`.
- `refuse 400 un import dont l'URL n'est pas en http(s)` — idem.
- `bascule le favori d'une recette existante` — `PATCH /:id/favorite`.
- `refuse 413 un corps de requête trop volumineux` — sans `content-length`, `bodyLimit` ne coupe
  qu'à la lecture du corps par le validateur, donc après `requireUser` ⇒ 401 sans session.
- `répond 429 avec Retry-After au-delà de 10 imports par minute et par IP` — même session pour les
  12 imports ; le sens (budget `import` par IP, autre IP servie) est inchangé.
- `n'autorise en CORS que les origines déclarées` — **remplacé** par les 4 tests CORS ci-dessus :
  contrat renforcé (credentials + aucun en-tête pour l'inconnue), assertions d'origine conservées.
- Littéral `validRecipe` remplacé par le builder `aCreateRecipeInput()` (mêmes valeurs).

Sweep : `createApp`/`/api/recipes` n'apparaissent que dans `server/app.spec.ts` et
`server/auth/auth.spec.ts` ; ce dernier n'écrit que sur `/api/auth/*` en `application/json` (non
concerné par `csrf` ni `requireUser`, et une seule inscription par app sous le budget `auth`).
Aucun spec front ne traverse le serveur.

RED confirmé via la commande test du profil le 2026-11-07 08:21 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert, `pnpm typecheck` vert, `pnpm lint` vert, `pnpm test` 13 / 13 verts,
`DATABASE_URL= pnpm test:server` → **19 failed / 169 total** (150 passed : tranche 1 et tests existants
adaptés toujours verts, plus 8 témoins verts de T2 — `PUT`/`DELETE` avec session, 2 lectures
publiques, 2 CSRF origine autorisée, `get-session` non limité, CORS simple origine inconnue). Les 19 échecs sont tous des
`AssertionError` comportementales : `expected 201|200 to be 401` (10, CA1), `expected 400|200 to be
403` (2, CSRF), `expected null to be 'true'` (2, credentials), `expected [Array(2)] to deeply equal
[]` (1, preflight origine inconnue), `expected 401|200 to be 429` (4, débit — les statuts des
requêtes sous le budget sont déjà vérifiés verts avant l'assertion 429). Aucune erreur de harnais.

### Tranche 3 — seul l'auteur modifie ou supprime sa recette ; le catalogue dit qui peut éditer

Harnais étendu : `openSession` expose `userId` et `email` (lus via `get-session`, schéma partagé
`GetSessionResponseSchema`) ; `buildAppWithTwoUsers()` (Ana + Bob sur la même app) ; builder
`aStoredRecipe(overrides)` (`recipe-builder.ts`, défauts = ceux de `aCreateRecipeInput` + champs
serveur, `ownerId: null`). Aucune doublure nouvelle : Better Auth réel, store mémoire / PGlite réels.

**`server/recipes/authorization.spec.ts` — `decideWrite`** (4 tests, carve-out domaine pur)

- `autorise l'auteur et lui rend la recette visée` — `{ kind: 'allowed', recipe }`.
- `interdit l'écriture à un autre utilisateur que l'auteur` — `{ kind: 'forbidden' }`.
- `interdit l'écriture sur une recette de démonstration, sans auteur` — `ownerId: null` →
  `{ kind: 'forbidden' }`.
- `signale une recette introuvable` — `decideWrite(null, viewer)` → `{ kind: 'not-found' }`.

**`server/app.spec.ts` — `Écritures réservées à l'auteur`** (9 tests)

- `ignore un auteur forgé dans le corps de la création : la recette appartient à l'appelant` (CA3)
  — Ana crée avec `ownerId`/`owner_id`/`userId` = id de Bob ; `PUT` de Bob → 403 problem+json ;
  `PUT` d'Ana → 200.
- `ignore un auteur forgé dans le corps d'une mise à jour : l'auteur reste inchangé` (CA3) — Ana
  `PUT { title, ownerId: bob }` → 200 ; `DELETE` de Bob → 403 ; la recette répond toujours 200.
- `refuse 403 $route sur la recette d'un autre utilisateur, sans rien modifier` (`it.each` × 2 :
  `PUT`, `DELETE`) — 403 problem+json ; `GET` ensuite → 200, titre d'origine.
- `refuse 403 $route sur une recette de démonstration à tout utilisateur connecté, sans rien
modifier` (`it.each` × 2) — 403 problem+json, `store.getAll()` identique avant/après.
- `laisse un non-auteur basculer un favori, sans lui révéler l'auteur` — Bob `PATCH` la recette
  d'Ana → 200, corps sans l'id d'Ana ni clé `ownerId` (le favori reste hors autorisation par
  auteur jusqu'à T4 ; le cas « démo » est déjà couvert par `bascule le favori d'une recette
existante`).

**`server/app.spec.ts` — `Le catalogue dit qui peut éditer`** (11 tests, CA4)

- `describe.each` × 2 (`la liste`, `le détail`) :
  - `expose canEdit vrai à l'auteur` / `… faux à un autre utilisateur` / `… faux à un visiteur` —
    valeur exacte de `canEdit` sur la recette d'Ana.
  - `n'expose ni l'identifiant ni l'email de l'auteur, même à l'auteur` — le texte JSON ne contient
    ni l'id ni l'email d'Ana, aucune recette n'a de clé `ownerId` (invariant métier réel : couvre
    tout champ d'auteur, quel que soit son nom).
- `expose canEdit faux sur chaque recette de démonstration, même à un utilisateur connecté` —
  `[false × 9]`.
- `répond à $write par la vue publique : canEdit vrai, auteur absent` (`it.each` × 2 : création,
  mise à jour) — `canEdit: true`, pas de clé `ownerId`, pas d'id d'appelant dans le corps.

**`server/store.spec.ts` — contrat `RecipeStore` (mémoire + PGlite)** (2 tests nouveaux × 2)

- `sert les recettes initiales sans auteur` — `ownerId` de chaque recette = `null`.
- `conserve l'auteur d'une recette créée` — `create(input, owner)` → `ownerId` dans le retour,
  `getById` et `getAll`. Harnais PGlite : un `users` inséré (`user-ana`, contrainte de clé
  étrangère).

**`server/db/migrations.spec.ts`** (2 tests)

- `relient chaque recette à un auteur facultatif, supprimé avec son compte, depuis zéro` —
  `owner_id` nullable, clé étrangère `owner_id → users(id)` `ON DELETE CASCADE`, index
  `recipes_owner_id_idx`.
- `laissent sans auteur les recettes du schéma déployé (0000 → 0002), données intactes` — journal
  coupé à `0002_auth_tables`, une recette (`is_favorite = true`) et un utilisateur insérés, puis
  migration complète : `owner_id = null`, titre/portions/favori intacts, utilisateur intact.

**`src/app/core/models/recipe.model.spec.ts` — `RecipeSchema` (vue publique servie par l'API)**
(2 tests, front)

- `lit canEdit et écarte tout identifiant d'auteur` — `{ ...contenu, canEdit: true, ownerId }` →
  `{ ...contenu, canEdit: true }`.
- `refuse une recette qui ne dit pas si le lecteur peut l'éditer` — contenu sans `canEdit` →
  `success: false`.

**Tests existants adaptés**

- `store.spec.ts` — `récupère une recette par id, à l'identique` : valeur attendue
  `{ ...expected, ownerId: null }` (changement de contrat voulu : le store rend `StoredRecipe`,
  recettes initiales sans auteur ; rouge d'assertion, pas une adaptation mécanique).
- `app.spec.ts` — `répond 404 à la mise à jour d'une recette inexistante` devient
  `répond 404 à $route d'une recette inexistante` (`it.each` : `PUT`, `DELETE`), même assertion
  `404` : garde l'ordre 404 avant 403 sur les deux écritures.
- Aucun test existant n'écrivait sur une recette de démo avec une session valide (T2 utilise déjà
  `createOwnRecipe`) ; les 401 sur recette seedée restent valides (401 avant 404/403).

Adaptation mécanique : `server/store.spec.ts` — 7 sites `store.create(pizza)` →
`store.create(pizza, owner)` ; `src/app/core/services/recipe.service.spec.ts` — la doublure
`InMemoryRecipeGateway` construit ses `Recipe` avec `canEdit` (`false` pour la démo, `true` pour une
création ; forme valide avant et après le changement de `RecipeSchema`) — aucune valeur attendue
modifiée.

Sweep : `/api/recipes`, `RecipeStore`, `createInMemoryStore`, `INITIAL_RECIPES` dans les specs →
`server/app.spec.ts`, `server/store.spec.ts`, `server/auth/auth.spec.ts` (store en dépendance
seulement, non concerné), `src/app/core/services/recipe.service.spec.ts` (adapté ci-dessus).

Scaffold dû au GREEN (typecheck et lint serveur rouges **uniquement** sur ces symboles) :
`server/recipes/authorization.ts` → `decideWrite` (module absent : la suite
`authorization.spec.ts` échoue au chargement, ses 4 tests ne sont pas collectés) ;
`server/store.ts` → export `StoredRecipe`, `RecipeStore.create(data, ownerId: UserId)` et `ownerId`
sur les retours du store. Les 7 erreurs ESLint (`no-unsafe-*`) découlent de ces types non résolus.

RED confirmé via la commande test du profil le 2026-11-07 08:46 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.spec.json` verts ;
`tsc -p tsconfig.server.json` rouge sur le seul scaffold ci-dessus ; `pnpm test` → **2 failed / 15
total** (13 existants verts) ; `DATABASE_URL= pnpm test:server` → **23 failed / 194 total** (171
passed : tranches 1-2 et tests adaptés verts, plus 4 témoins verts de T3 — 404 sur `DELETE`
inconnu, favori par un non-auteur, 2 absences d'auteur en lecture) + 1 suite en échec de chargement
(`authorization.spec.ts`, module à créer). Les 23 + 2 échecs sont des `AssertionError`
comportementales : `expected 200 to be 403` (6), `expected undefined to be true|false` (6, `canEdit`),
`expected [undefined…] to deeply equal [false…]` (1), `toMatchObject { canEdit: true }` (2),
`ownerId` absent/`undefined` côté store (6), colonne `owner_id` absente (2), schéma front
(`canEdit` éliminé, `success` vrai) (2).

### Tranche 4 — chaque compte a ses favoris (expand)

Hypothèses d'API posées par les tests (le plan ne fixait pas les signatures) :
`server/favorites/favorite-store.ts` exporte `FavoriteStore` et
`createInMemoryFavoriteStore(recipes: RecipeStore)` ; `server/db/drizzle-favorite-store.ts` exporte
`createDrizzleFavoriteStore(db: AppDatabase)`. Contrat : `list(userId): Promise<readonly string[]>`,
`add(userId, recipeId): Promise<boolean>` (`false` si la recette n'existe pas : vérification et
écriture atomiques, sans course entre lecture et insertion), `remove(userId, recipeId): Promise<void>`,
`merge(userId, recipeIds): Promise<readonly string[]>` (union rendue). Aucun ordre n'est promis :
les tests comparent des listes triées. Réponses HTTP : `GET` et `merge` → `{ recipeIds }` strict,
`PUT`/`DELETE` → 204 sans corps. Aucune doublure nouvelle : store mémoire / PGlite et Better Auth
réels.

**`server/app.spec.ts` — `Favoris par compte`** (18 tests, CA5)

- `ne liste aucun favori pour un compte neuf` — `GET` → 200 `{ recipeIds: [] }`.
- `ajoute un favori par PUT, répond 204 sans corps et le liste ensuite` — 204, corps `''`, liste `[R]`.
- `isole les favoris : la recette ajoutée par Ana n'apparaît pas chez Bob` — Ana `[R]`, Bob `[]`.
- `garde une seule entrée quand le même favori est ajouté deux fois` — `[204, 204]`, liste `[R]`.
- `laisse un compte mettre en favori la recette d'un autre, sans lui révéler l'auteur` — Bob `PUT`
  la recette d'Ana → 204 ; sa liste vaut `{ recipeIds: [id] }` et ne contient pas l'id d'Ana.
- `refuse 404 un favori sur une recette inconnue, sans rien ajouter` — 404 problem+json, liste `[]`.
- `retire un favori par DELETE, répond 204 et garde les autres` — `[R1, R2]` → `[R2]`.
- `répond 204 au retrait d'un favori absent, sans rien changer` — liste inchangée.
- `fusionne une liste et renvoie l'union avec les favoris existants` — `[R1]` + merge `[R2, R3]` →
  200, réponse et liste = `[R1, R2, R3]`.
- `dédoublonne une fusion qui répète des ids ou reprend un favori existant` — `[R1, R2, R2]` sur
  `[R1]` → `[R1, R2]`.
- `ignore les ids inconnus d'une fusion` — `['recette-inconnue', R2]` → `{ recipeIds: [R2] }`.
- `accepte une fusion de 500 ids` (borne) — 200 `{ recipeIds: [R1] }`.
- `refuse 400 une fusion de plus de 500 ids, sans rien ajouter` — 501 ids → 400 problem+json, liste `[]`.
- `refuse 400 une fusion dont la liste n'est pas un tableau d'ids` — `recipeIds: 'R1'` → 400.
- `refuse 401 $route sans session` (`it.each` × 4 : `GET`, `PUT`, `DELETE`, `POST …/merge`, origine
  autorisée pour ne pas tester le CSRF) — 401 problem+json.

**`server/app.spec.ts` — `Le favori n'est plus une propriété de la recette`** (5 tests)

- `sert $read sans favori global` (`it.each` × 2 : liste, détail) — aucune recette n'a de clé
  `isFavorite`.
- `ignore un isFavorite envoyé à $write : ni stocké, ni ajouté aux favoris` (`it.each` × 2 :
  création 201, mise à jour 200) — la recette relue n'a pas de clé `isFavorite`, la liste de
  favoris de l'auteur reste `[]`.
- `refuse 404 toute bascule de favori sur la recette elle-même, partagée par tous` — `PATCH
/api/recipes/:id/favorite` avec session → 404 problem+json, `store.getAll()` inchangé
  (invariant : aucun compte ne modifie un favori vu par les autres).

**`server/favorite-store.spec.ts` — contrat `FavoriteStore`** (12 tests × 2 harnais : mémoire +
PGlite migré depuis zéro, recettes initiales seedées, comptes Ana et Bob insérés)

- `ne liste aucun favori pour un compte neuf` ; `ajoute un favori au seul compte qui l'ajoute`
  (`add` → `true`) ; `garde une seule entrée quand le même favori est ajouté deux fois` ;
  `refuse un favori sur une recette inconnue, sans rien ajouter` (`add` → `false`) ;
  `retire un favori sans toucher aux autres` ; `accepte le retrait d'un favori absent, sans effet` ;
  `ne retire que le favori du compte qui le retire` ; `fusionne une liste et renvoie l'union avec
les favoris existants` ; `dédoublonne une fusion…` ; `ignore les ids inconnus d'une fusion` ;
  `rend les favoris existants pour une fusion vide` ; `ne fusionne que dans le compte visé`.

**`server/favorite-store.spec.ts` — Postgres : cycle de vie** (2 tests, PGlite)

- `fait disparaître le favori d'une recette supprimée` — Ana et Bob mettent en favori une recette
  d'Ana ; `recipes.delete` → Ana garde ses autres favoris, Bob `[]`.
- `fait disparaître les favoris d'un compte supprimé` — `DELETE FROM users` Ana → Ana `[]`, Bob
  intact.

**`server/db/migrations.spec.ts`** (2 tests)

- `créent la table des favoris par compte, liée aux comptes et aux recettes, depuis zéro` —
  colonnes `created_at`/`recipe_id`/`user_id` non nullables, PK `(user_id, recipe_id)`, FK
  `recipe_id → recipes(id)` et `user_id → users(id)` `ON DELETE CASCADE`, index
  `favorites_recipe_id_idx`.
- `gardent la colonne de favori global et ses valeurs sur le schéma déployé (0000 → 0003)` —
  journal coupé à `0003_recipes_owner`, un compte et deux recettes (`is_favorite` vrai / faux,
  avec et sans auteur), puis migration complète : `is_favorite`, titres et auteurs intacts, table
  `favorites` présente et vide (aucune copie des valeurs globales).

**`server/store.spec.ts` — contrat `RecipeStore`** (1 test × 2)

- `ne porte aucun favori sur les recettes lues : le favori appartient au compte` — `getAll` et
  `getById` : aucune clé `isFavorite`, alors que la colonne existe toujours en base (PGlite).

**`src/app/core/models/recipe.model.spec.ts` — `Le favori n'appartient pas à la recette`**
(3 tests, front, schémas partagés)

- `écarte un favori servi avec la recette` (`RecipeSchema`) ; `écarte un favori envoyé à la
création` (`CreateRecipeSchema`) ; `écarte un favori envoyé dans une mise à jour`
  (`UpdateRecipeSchema`).

**Tests existants adaptés (contrat changé, invariant caduc ou retiré)**

- `app.spec.ts` — `crée une recette valide et la renvoie en 201` : `isFavorite: false` retiré de
  l'objet attendu (seul le champ retiré ; `title` toujours vérifié).
- `app.spec.ts` — `bascule le favori d'une recette existante` : **supprimé** (route retirée,
  ADR-0005) ; remplacé par `refuse 404 toute bascule…` et les tests `Favoris par compte`.
- `app.spec.ts` — `Écritures réservées aux sessions` : entrée `PATCH /api/recipes/:id/favorite`
  retirée de `writeRoutes` (2 cas : 401 sans session, 401 session fermée) — la route n'existe plus ;
  le 401 des routes de favoris est couvert par `refuse 401 $route sans session`.
- `app.spec.ts` — `laisse un non-auteur basculer un favori, sans lui révéler l'auteur` : **déplacé**
  et réécrit en `laisse un compte mettre en favori la recette d'un autre, sans lui révéler
l'auteur` (même invariant, nouvelle route).
- `store.spec.ts` — `bascule le statut favori` : **supprimé** (`toggleFavorite` sort du port
  `RecipeStore`) ; `crée une recette avec id, date et valeurs par défaut` : `isFavorite: false`
  retiré de l'objet attendu.
- `src/app/core/services/recipe.service.spec.ts` — `devrait basculer le statut favori d'une
recette` : **supprimé** (`isFavorite` sort de `Recipe` ; le favori front est refait en T13).
  Doublure `InMemoryRecipeGateway.create` : construit la recette par `RecipeSchema.parse` au lieu
  d'un littéral portant `isFavorite` (même valeur produite : défaut `matchPercentage` 98,
  `canEdit: true`) ; import `assert` devenu inutile retiré.

Adaptation mécanique : `server/testing/recipe-builder.ts` — `aStoredRecipe` passe par
`StoredRecipeSchema.parse` (défaut `isFavorite` aujourd'hui, champ éliminé après) au lieu d'un
littéral ; `server/db/migrations.spec.ts` — `recipesOwnerForeignKey` généralisé en
`foreignKeysOf(client, table)` (1 site repointé, `ORDER BY` ajouté) — aucune valeur attendue
modifiée.

Sweep : `isFavorite`, `is_favorite`, `toggleFavorite`, `/favorite`, `aStoredRecipe`,
`createApp`/`buildTestApp` dans `server/**/*.spec.ts`, `server/testing/**`, `src/**/*.spec.ts` →
`server/app.spec.ts`, `server/store.spec.ts`, `server/db/migrations.spec.ts` (le `LEGACY_DDL` et
le test 0000 → 0002 gardent `is_favorite` : la colonne est conservée, ils restent vrais),
`server/testing/recipe-builder.ts`, `server/recipes/authorization.spec.ts` (via le builder, non
modifié), `src/app/core/services/recipe.service.spec.ts`,
`src/app/features/recipes/domain/use-cases/import-recipe.use-case.spec.ts` (doublure avec
`toggleFavorite: vi.fn()` laissée : le retrait de `RecipeGateway.toggleFavorite` est planifié en
T11 ; si le GREEN le retire dès T4, cette ligne devient une adaptation mécanique à me renvoyer).

Scaffold dû au GREEN : `server/favorites/favorite-store.ts` (`FavoriteStore`,
`createInMemoryFavoriteStore`) et `server/db/drizzle-favorite-store.ts`
(`createDrizzleFavoriteStore`) — la suite `favorite-store.spec.ts` échoue au chargement, ses 26 tests
ne sont pas collectés ; typecheck serveur rouge **uniquement** sur ces deux modules, et les 102
erreurs ESLint (`no-unsafe-*`) de ce seul fichier en découlent.
**Câblage de harnais dû au GREEN** (aucune assertion) : quand `AppDeps` gagnera `favorites`,
`server/testing/test-app.ts` doit passer `favorites: createInMemoryFavoriteStore(store)` avec le
**même** `store` que l'app (celui des `overrides` s'il est fourni), et `buildAuthApp` de
`server/auth/auth.spec.ts` idem — les tests HTTP ci-dessus passent par le `buildTestApp` par défaut.
Ces deux lignes ne peuvent pas précéder le module (import manquant ⇒ toutes les suites serveur en
échec de chargement).

RED confirmé via la commande test du profil le 2026-11-07 09:14 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.spec.json` verts ;
`tsc -p tsconfig.server.json` rouge sur le seul scaffold ci-dessus ; `pnpm test` → **3 failed / 17
total** (14 passed : les 15 de T1-T3 moins le test front retiré) ; `DATABASE_URL= pnpm test:server`
→ **27 failed / 219 total** (192 passed : les 198 de T1-T3 moins les 6 retirés ci-dessus, tous
verts) + 1 suite en échec de chargement (`favorite-store.spec.ts`, modules à créer). Les 27 + 3
échecs sont tous des `AssertionError` comportementales : `expected 404 to be 200|204|400|401` et
`expected [404, 404] to deeply equal [204, 204]` (routes `/api/me/favorites*` absentes, 18),
`expected 200 to be 404` (bascule globale encore servie, 1), `isFavorite` encore présent dans les
vues, le store et les schémas (`to not have property "isFavorite"`, `[…(10)] to deeply equal []`,
6 serveur + 3 front), table `favorites` absente (`[] to deeply equal [{…}]`, `to include
'favorites'`, 2). Aucune erreur de harnais.

### Tranche 5 — connexion par lien magique et mot de passe oublié

Harnais : `buildAuthApp` (`auth.spec.ts`, `describe.each` mémoire + PGlite) et `buildTestApp`
(`auth-routes.spec.ts`), Better Auth réel. Doublures : `RecordingEmailSender` (frontière email) et
l'horloge — `Clock` injectée pour nos limiteurs, `vi.useFakeTimers({ toFake: ['Date'] })` +
`vi.setSystemTime` pour l'expiration du lien magique (Better Auth lit `Date.now()` en interne ;
seule `Date` est simulée, les timers restent réels : aucune attente, aucun `sleep`). IP client par
`x-forwarded-for`. Limiteur Postgres réel (`createDrizzleRateLimiter` sur PGlite) pour la clé
stockée.

**Hypothèses d'API (scaffold dû au GREEN)** :

- `CreateAuthOptions` gagne `rateLimiter: RateLimiter` et `clock: Clock` : la limite par adresse
  vit dans `createAuth` (seul endroit qui voit les trois envois), partage le limiteur et l'horloge
  de l'app. `buildTestApp` et `buildAuthApp` passent la **même** instance à `createApp` et
  `createAuth`.
- `email-templates.ts` exporte `magicLinkEmail({ url })` et `passwordResetEmail({ name, url })`.
  Pas de `name` pour le lien magique : `sendMagicLink` de Better Auth 1.7.18 ne reçoit que
  `{ email, url, token, metadata }` (le `name` du corps n'est pas transmis, et l'adresse peut ne
  correspondre à aucun compte).
- Clé par adresse : `auth-email:<sha256(email normalisé)>`, encodage hex (64) ou base64url (43)
  accepté.

**`server/auth/email-templates.spec.ts`** (5 tests)

- `magicLinkEmail` | `passwordResetEmail` (`describe.each`) × `échappe l'URL dans le HTML pour
qu'elle ne puisse pas sortir de l'attribut` — `&amp;`, `&quot;`, `&lt;script&gt;` présents, ni
  `<script>` ni `"><` bruts ; `porte le lien tel quel dans la version texte`.
- `passwordResetEmail` — `échappe le nom du compte, saisi par l'inscrivant`.

**`server/auth/auth.spec.ts`** (11 tests × 2 bases + 1 Postgres seul)

- Lien magique : `envoie un lien qui pointe sur l'origine publique du front, retour vers /` — 200
  `{ status: true }`, un email à l'adresse, lien `BETTER_AUTH_URL/api/auth/magic-link/verify`,
  `callbackURL=/`.
- `ouvre une session HttpOnly à l'ouverture du lien et redirige vers /` — 302 vers l'origine + `/`,
  cookie `rf.session_token` `HttpOnly`, `get-session` → l'adresse.
- `n'ouvre aucune session à la seconde ouverture du même lien` — 302 sans cookie de session,
  `error=INVALID_TOKEN`.
- `refuse 403 INVALID_CALLBACK_URL un retour vers une origine étrangère, sans envoyer d'email` —
  `callbackURL: 'https://evil.example'` ; passe par `createAuth` réel (vitest pose `NODE_ENV=test`,
  sous lequel Better Auth saute ce contrôle par défaut) : retirer `disableOriginCheck: false` fait
  tomber ce test (contrôlé, cf. plus bas).
- `accepte encore le lien neuf minutes après la demande` (discrimine `expiresIn: 600` du défaut 300)
  / `refuse le lien plus de dix minutes après la demande` — sans cookie, `error=INVALID_TOKEN`.
- (Postgres seul) `ne stocke que l'empreinte du jeton envoyé par email` — une ligne `magic-link:*`
  dans `verifications`, le jeton du lien n'apparaît dans aucune ligne.
- Mot de passe oublié : `envoie un lien qui ramène sur l'écran de réinitialisation du front, jeton
en query` — 200, lien sur l'origine publique, `GET` → 302 vers
  `/reinitialiser-mot-de-passe?token=…`.
- `remplace le mot de passe : l'ancien est refusé, le nouveau ouvre une session` — 200 ; ancien →
  401 sans cookie ; nouveau → 200 + cookie.
- `répond pareil à une demande pour un email inconnu, sans envoyer d'email` — même statut 200,
  corps identiques, aucun email à l'inconnu.
- `refuse une seconde réinitialisation avec le même jeton` — 400 `INVALID_TOKEN`, le mot de passe
  du rejeu est refusé, le premier nouveau mot de passe reste valide.
- Pré-détournement : `retire le mot de passe posé par un tiers quand la victime prouve son adresse
par lien magique` — tiers inscrit l'adresse avec son mot de passe ; la victime ouvre un lien
  magique ; connexion avec le mot de passe du tiers → **401** sans cookie, session de la victime
  valide. **Comportement observé** (implémentation jetable, cf. plus bas) : Better Auth 1.7.18
  exécute `revokeUnprovenAccountAccess` quand un lien magique aboutit sur un compte non vérifié
  (`db/revoke-unproven-account-access.mjs` : suppression des comptes liés — dont le mot de passe —
  et des sessions, puis `emailVerified: true`). Le risque du § 8 est donc couvert par la lib, sans
  `databaseHooks` ; pas de renvoi à l'architecte.

**`server/auth/auth-routes.spec.ts`** (10 tests)

- Débit par IP : `répond 429 à la 6ᵉ demande de lien magique de la minute pour une IP` ;
  `répond 429 à la 6ᵉ demande de réinitialisation de mot de passe de la minute pour une IP` (5 ×
  200, 6ᵉ → 429 problem+json + `Retry-After: 30`, autre IP → 200) ; `partage un seul budget de 5
par minute entre les routes qui envoient un email` (2 liens + 2 resets + 1 renvoi de
  vérification, 6ᵉ → 429) ; `répond 429 à la 11ᵉ réinitialisation de mot de passe de la minute
pour une IP` (10 × 400 jeton inventé, 11ᵉ → 429, autre IP → 400) ; `compte la réinitialisation
de mot de passe dans le budget de connexion` (10 connexions puis reset → 429). Chaque requête
  vise une adresse distincte : la limite par adresse ne s'en mêle pas.
- Limite par adresse cible : `n'envoie pas de 4ᵉ lien magique dans l'heure à une adresse, même
depuis 4 IP, et répond pareil` — 3 emails ; 4ᵉ réponse = 1ʳᵉ (statut, `content-type`, corps brut
  `{"status":true}`).
- `partage le budget de l'adresse entre vérification, réinitialisation et lien magique` —
  inscription + reset + lien, puis `send-verification-email` : 3 emails, 4ᵉ réponse 200
  `{"status":true}`.
- `compte une adresse écrite avec une autre casse dans le même budget` — 4 casses → 3 emails.
  Espaces : non testables par HTTP — Better Auth (`z.email()`) refuse 400 une adresse entourée
  d'espaces avant tout envoi, aucun budget n'est consommé.
- `rouvre le budget de l'adresse à l'heure suivante, pas avant` — 3 envois à 12:00:30, 4ᵉ à
  12:59:30 → rien, 5ᵉ à 13:00:30 → envoyé.
- (Postgres) `compte l'adresse normalisée sous une empreinte, jamais en clair` — deux casses depuis
  une IP : une seule ligne d'adresse, `count = 2`, clé `auth-email:<empreinte sha256>`, aucune
  ligne de `rate_limits` ne contient la partie locale de l'adresse.

**Adaptation mécanique** : `server/testing/test-app.ts` (`buildTestApp`) et `buildAuthApp`
(`server/auth/auth.spec.ts`) — 2 sites : le limiteur et l'horloge sont créés une fois et passés à
`createApp` et à `createAuth` (`rateLimiter`, `clock`) ; aucune valeur attendue ni assertion
modifiée, aucun test existant ne change de comportement (les inscriptions et renvois existants
restent sous 3 envois par adresse).

Sweep : routes d'envoi et buckets (`sign-in/magic-link`, `request-password-reset`,
`reset-password`, `send-verification-email`, `createAuth(`) cherchés dans `server/**/*.spec.ts`,
`server/testing/**` et `src/**` : seuls `auth.spec.ts`, `auth-routes.spec.ts`, `test-app.ts`
construisent `createAuth` ; aucun spec n'envoie plus de 3 emails à une même adresse dans une heure
(`openSession` : un email par utilisateur ; `auth-routes.spec.ts` : adresses distinctes, ou
`inconnu@…` qui ne déclenche aucun envoi). Aucun spec front ne traverse le serveur.

Contrôle sur implémentation jetable (puis restaurée : `git status` ne montre que les 4 fichiers
de test) : avec `magicLink({ storeToken: 'hashed', expiresIn: 600 })`, `sendResetPassword`, les 3
chemins limités et un `EmailSender` limité par adresse dans `createAuth` → `284 passed / 284`.
Mutants tués : `expiresIn` par défaut (2), `storeToken` en clair (1), sans normalisation de casse
(2), fenêtre d'une minute (1), `disableOriginCheck` retiré (4), adresse en clair dans la clé (1),
budget de 4 (4).

Scaffold dû au GREEN (seuls échecs du typecheck, tous symboles applicatifs) :
`CreateAuthOptions.rateLimiter | clock` (`server/auth/auth.ts`), `magicLinkEmail` /
`passwordResetEmail` (`server/auth/email-templates.ts`). Les 8 erreurs de `pnpm lint`
(`no-unsafe-*` dans `email-templates.spec.ts`) découlent des seuls exports manquants et
disparaissent avec eux.

RED confirmé via la commande test du profil le 2026-11-07 10:03 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.spec.json` verts ;
`tsc -p tsconfig.server.json` rouge sur le seul scaffold ci-dessus ; `pnpm test` → 18 / 18 verts ;
`DATABASE_URL= pnpm test:server` → **38 failed / 284 total** (246 passed = baseline T1-T4
inchangée). Nature des échecs : 33 `AssertionError` comportementales — routes absentes (`expected
404 to be 200|403`, `[404 × 5] to deeply equal [200 × 5]`), reset non configuré (`expected 400 to
be 200`, `[400 × 5] …`), buckets manquants (`expected 400 to be 429`), aucun email envoyé (`aucun
lien /api/auth/magic-link/verify | reset-password/ envoyé à …`), limite par adresse absente
(`expected [] to have a length of 1|3`, `expected +0 to be 3`, `[…] to have a length of 3 but got
2`) ; 5 `TypeError: magicLinkEmail | passwordResetEmail is not a function` (scaffold : exports
prévus au plan, absents). Aucune erreur de harnais.

### Tranche 6 — Google et envoi réel des emails en environnement déployé

Harnais : `buildAuthApp` (`auth.spec.ts`, Better Auth réel sur `memoryAdapter`), `buildTestApp`
(`auth-routes.spec.ts`), `parseEnv` en direct (carve-out unitaire). Seule frontière doublée : le
réseau sortant. Pour Resend, un `fetch` injecté qui enregistre chaque appel comme `Request` et
répond une valeur fixe. Pour Google, le `fetch` global est espionné et **refuse** tout appel :
seule la construction de l'URL d'autorisation est testée, jamais le callback. Aucun identifiant
réel : clé `re_cle_factice_…`, client `client-factice.apps.googleusercontent.com`.

**Ce que fait Better Auth 1.7.18** (observé sur une config jetable puis supprimée,
`server/zz-probe`, hors `git status`) :

- `sign-in/social` avec Google configuré → 200 `{ url, redirect: true }`, URL
  `https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=…&state=…&redirect_uri=<baseURL>/api/auth/callback/google&code_challenge=…`
  (PKCE S256), cookie d'état `HttpOnly`, **0 appel `fetch`**. Sans Google → 404
  `{ code: 'PROVIDER_NOT_FOUND' }`. `callbackURL` étranger → 403 `INVALID_CALLBACK_URL`, que
  Google soit configuré ou non.
- `sendMagicLink` qui lève → **500, corps vide, aucun en-tête** ; l'erreur (message + stack)
  n'atteint que le journal serveur de Better Auth.
- `sendResetPassword` / `sendVerificationEmail` qui lèvent → exécutés par
  `runInBackgroundOrAwait`, l'erreur est **journalisée et avalée** : 200 identique au cas nominal
  (l'anti-énumération tient même quand Resend est en panne, mais aucun signal côté client).

**Hypothèses d'API (scaffold dû au GREEN)** :

- `ServerEnv` gagne `google: { clientId, clientSecret } | undefined` et
  `resend: { apiKey, from } | undefined` : une paire est complète ou absente, jamais à moitié.
- `CreateAuthOptions` gagne `google?: { clientId, clientSecret }` (optionnel : les harnais
  existants ne changent pas) ; `socialProviders.google` n'est posé que s'il est fourni.
- `email.ts` exporte `EmailDeliveryError` (`Error` avec `cause`),
  `createResendEmailSender({ apiKey, from, fetch })` (corps envoyé à Resend :
  `{ from, to: <adresse en chaîne>, subject, html, text }`) et
  **`emailSenderFor(env: Pick<ServerEnv, 'stage' | 'resend'>, fetch)`**.
- **Extraction proposée pour le démarrage** : `server/index.ts` n'est pas testable en process
  (`dotenv.config`, `parseEnv(process.env)` et `serve()` au chargement du module). Le choix de
  l'expéditeur et le refus de démarrer sans fournisseur hors `local` sortent dans
  `emailSenderFor` (fichier `auth/email.ts`, déjà au plan). `index.ts` se réduit à
  `emailSender: emailSenderFor(env, fetch)` et perd son `throw` d'étage. **Proposition `qa`, pas
  décision d'`architect`** : à valider par la session principale.

**`server/auth/email.spec.ts`** (nouveau, 12 tests)

- `createResendEmailSender` — `envoie l'email par l'API Resend, clé en Bearer, avec l'expéditeur
configuré` : une requête, `POST https://api.resend.com/emails`, `authorization: Bearer <clé>`,
  `content-type` JSON, corps `toEqual { from, to, subject, html, text }`.
- `résout sans erreur quand Resend accepte l'email` : 200 → `undefined`.
- `lève EmailDeliveryError sans citer la clé quand Resend répond %i` (`it.each` 401, 403, 422, 429, 500) : instance d'`EmailDeliveryError`, message sans la clé, une seule tentative.
- `lève EmailDeliveryError en gardant l'erreur réseau pour cause, sans citer la clé` :
  `cause` est le `TypeError` d'origine (`toBe`).
- `emailSenderFor` — `envoie par Resend en %s dès que la clé est configurée` (local, preview,
  production) : une requête vers l'API Resend ; `n'appelle aucun réseau en local sans clé`
  (`DevLogEmailSender`) ; `refuse en %s un expéditeur sans fournisseur…` (preview, production) →
  lève en citant `RESEND_API_KEY`.

**`server/env.spec.ts`** (+29 tests)

- Google : `transmet la paire d'identifiants Google fournie` (`toEqual`) ; `exige %s en
production` (les deux absents) ; `se passe de Google en preview | local` ; `traite une paire
Google déclarée vide comme absente en preview` ; `en local | preview | production, paire
incomplète` × `lève en citant <manquant>, sans citer la valeur fournie` (6).
- Resend : `transmet la clé et l'expéditeur fournis` ; `en production | preview` × `exige
RESEND_API_KEY | EMAIL_FROM` (4) ; `accepte en local une configuration Resend complète` ;
  `refuse en local une clé Resend sans expéditeur, qui n'enverrait rien` (choix `qa` : le plan
  dit « optionnelles » en local, pas « l'une sans l'autre ») ; `ne cite pas la clé Resend quand la
configuration est refusée` ; `accepte l'expéditeur` `noreply@…` | `RecetteFlix <noreply@…>` ;
  `refuse l'expéditeur` `pas-une-adresse`, `Nom <pas-une-adresse>`, chevron non fermé, nom sans
  chevrons, `\r\nBcc:` (injection d'en-tête) → lève en citant `EMAIL_FROM`.
- `.env.example` : `documente %s` (`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM` ; les deux premiers manquent déjà depuis
  T1) ; `démarre tel quel en local, sans Google ni Resend` (`dotenv.parse` du fichier puis
  `parseEnv`). **Défaut préexistant révélé** : il échoue aujourd'hui sur
  `TRUST_PROXY: Invalid option` — `.env.example` déclare `TRUST_PROXY=` vide, que `parseEnv`
  refuse : copier `.env.example` en `.env` empêche l'API de démarrer. Correctif attendu au GREEN
  (traiter `TRUST_PROXY` vide comme absent, comme les autres variables, ou retirer la ligne).

**`server/auth/auth.spec.ts`** (+5 tests)

- `Connexion Google` (config `PRODUCTION`, `fetch` global refusant) : `renvoie l'URL d'autorisation
Google avec le retour sur l'origine publique, sans appel réseau` — 200, `accounts.google.com/o/
oauth2/v2/auth`, `client_id` factice, `redirect_uri = https://recette.example/api/auth/callback/google`,
  `response_type=code`, `state` ≥ 16 caractères, secret absent de l'URL, `fetch` jamais appelé ;
  `refuse 403 INVALID_CALLBACK_URL un retour Google vers une origine étrangère` ; `répond 404
PROVIDER_NOT_FOUND, jamais 500, quand Google n'est pas configuré`.
- `Fournisseur d'email en panne` (vrai `createResendEmailSender`, `fetch` doublé → 500) :
  `signale l'échec d'une demande de lien magique sans détail interne ni clé` — Resend appelé une
  fois, réponse non 2xx et ≥ 500, corps sans la clé, sans le message amont, sans ligne de stack,
  pas de cookie de session ; `répond pareil à une demande de réinitialisation, compte existant ou
non` — 2 appels à Resend (vérification + reset), statut et corps identiques pour l'adresse
  inscrite et l'inconnue.
- **Plan muet** sur la réponse au client quand l'envoi échoue. Le test épingle seulement ce qui
  vaut pour toute réponse acceptable (pas de succès simulé, pas de fuite) ; le 500 vide de Better
  Auth y satisfait. À trancher par `architect` : garder ce 500 brut (le front n'a que son message
  générique), ou le traduire en problem+json 502/503. Le reset et la vérification, eux, échouent
  **en silence** (200) — risque produit (aucun email, aucun retour) à acter. Autre effet de bord
  non testé : `limitedPerAddress` consomme le budget de l'adresse **avant** l'envoi, un échec
  Resend use donc un des 3 envois de l'heure.

**`server/auth/auth-routes.spec.ts`** (+2 tests)

- `répond 429 à la 11ᵉ connexion Google de la minute pour une IP` (10 × 404 sans Google, 11ᵉ → 429
  problem+json + `Retry-After: 30`, autre IP → 404) ; `compte la connexion Google dans le budget
de connexion` (10 `sign-in/email` puis `sign-in/social` → 429). La route est au bucket `auth`
  depuis le plan T2, reportée à T6 par l'implémentation T2.

**Adaptation mécanique** : `server/env.spec.ts` — fixture `deployed` complétée par les paires
Google et Resend (sans elles, `production`/`preview` lèveraient désormais) ; 5 sites (`dérive
l'étage` × 2, `transmet le secret…`, `exige BETTER_AUTH_*` × 4 via `deployed`) ; aucune valeur
attendue ni assertion modifiée. `server/auth/auth.spec.ts` — `buildAuthApp` reçoit un 3ᵉ
paramètre optionnel `extras` (`emailSender`, `google`) étalé dans `createAuth` ; appels existants
inchangés.
**Changement de contrat** (pas mécanique) : `applique des valeurs par défaut sûres en
développement` — valeur attendue enrichie de `google: undefined, resend: undefined` (champs neufs
de `ServerEnv`). Il reste vert (`toEqual` ignore les clés `undefined`) : il ne pilote rien, il
documente la forme.

Sweep : `parseEnv(`, `NODE_ENV: 'production'`, `VERCEL_ENV`, `createAuth(`, `emailSender`,
`DevLogEmailSender`, `sign-in/social`, `RESEND`, `GOOGLE` cherchés dans `server/**/*.spec.ts`,
`server/testing/**` et `src/**` : seul `env.spec.ts` construit un env déployé (`deployed`) ;
`test-app.ts` et `buildAuthApp` construisent `createAuth` (champ optionnel : rien à changer) ;
aucun spec n'exerce `index.ts` ni `DevLogEmailSender` ; aucun spec front ne traverse le serveur.

**Verts dès le RED (gardes, pas des pilotes)** : `PROVIDER_NOT_FOUND` sans Google,
`INVALID_CALLBACK_URL` Google (Better Auth valide le retour avant de chercher le fournisseur),
`se passe de Google en preview | local`, `paire Google déclarée vide` (`env.google` encore absent).
Ils tombent si le GREEN pose Google sans identifiants ou l'exige hors production.

Contrôle sur implémentation jetable (puis restaurée : `git status` ne montre que les 4 fichiers
de test) : paires dans `parseEnv`, `EMAIL_FROM` par regex, `TRUST_PROXY` vide = absent,
`socialProviders.google` conditionnel, `sign-in/social` au bucket `auth`, `createResendEmailSender`
et `emailSenderFor`, `.env.example` complété → `339 passed / 339`, `eslint` vert sur les 4 specs.

Scaffold dû au GREEN (seuls échecs du typecheck, 16 erreurs, toutes des symboles applicatifs) :
`ServerEnv.google | resend` (`server/env.ts`), `CreateAuthOptions.google` (`server/auth/auth.ts`),
`createResendEmailSender`, `EmailDeliveryError`, `emailSenderFor` (`server/auth/email.ts`) ; les
3 `TS18046 'error' is of type 'unknown'` de `email.spec.ts` découlent du seul
`EmailDeliveryError` manquant (`instanceof` sur un symbole inconnu).

RED confirmé via la commande test du profil le 2026-11-07 10:29 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.spec.json` verts ;
`tsc -p tsconfig.server.json` rouge sur le seul scaffold ci-dessus ; `pnpm test` → 18 / 18 verts ;
`DATABASE_URL= pnpm test:server` → **50 failed / 339 total** (289 passed = baseline T1-T5 de 284
inchangée + les 5 gardes). Nature des échecs : 33 `AssertionError` comportementales — paires
et exigences d'env absentes (`expected [Function] to throw an error` × 19), champs `google` /
`resend` absents (`expected undefined to deeply equal { …(2) }` × 3, `expected undefined to be
'<expéditeur>'` × 2), Google non configuré (`expected 404 to be 200`), `sign-in/social` hors
bucket (`expected 404 to be 429` × 2), `.env.example` incomplet (`expected [ 'NODE_ENV', … ] to
include '<NOM>'` × 6) ; 1 `Error: Configuration invalide — TRUST_PROXY` levée par `parseEnv` sur
`.env.example` (défaut préexistant ci-dessus) ; 16 `TypeError: createResendEmailSender |
emailSenderFor is not a function` (scaffold, dont 2 relayés par `toThrow(/RESEND_API_KEY/)`).
Aucune erreur de harnais. `pnpm lint` : 33 `no-unsafe-*` dans `auth.spec.ts`, `email.spec.ts`,
`env.spec.ts`, tous issus des seuls symboles manquants (0 avec l'implémentation jetable).

### Tranche 7 — l'application connaît la session et la navbar l'affiche

Harnais : `TestBed` + `provideHttpClient()` + `provideHttpClientTesting()` ; seule frontière
doublée : le HTTP (`HttpTestingController`), vrai `HttpAuthGateway` derrière le vrai
`SessionStore`. Composant rendu par `@testing-library/angular` (requêtes par rôle/nom, `userEvent`),
vrai `Router` (`provideRouter([{ path: 'connexion', children: [] }])`). Zoneless : attente par
`whenStable()` (`ApplicationRef` ou fixture) ou `findByRole` quand l'état change dans la
continuation d'une promesse ; aucun timer. Données : builder `aSessionBody` / `aSessionUser`
(`src/app/features/auth/testing/session-body.builder.ts`, corps `get-session` valide par défaut).

**Hypothèses d'API (scaffold dû au GREEN)** :

- `features/auth/domain/auth.gateway.ts` : `abstract class AuthGateway { getSession():
Observable<GetSessionResponse>; signOut(): Observable<void> }` (`GetSessionResponse` =
  `z.infer<typeof GetSessionResponseSchema>`).
- `features/auth/infra/http-auth.gateway.ts` : `HttpAuthGateway` (`@Injectable()`), `GET
/api/auth/get-session` validé par `GetSessionResponseSchema.parse` (rejet `ZodError`, clés
  inconnues dont un éventuel jeton éliminées), `POST /api/auth/sign-out` corps `{}` (contrat
  prouvé côté serveur), erreurs HTTP propagées.
- `features/auth/session.store.ts` : `SessionStore` (`providedIn: 'root'`, charge à la
  construction) — `state: Signal<SessionState>`, `user: Signal<SessionUser | null>`,
  `isAuthenticated`, `viewerKey` (`'anon'` ou id), **`error: Signal<SessionError | null>`** avec
  `SessionError = 'invalid-response' | 'unavailable' | 'sign-out-failed'`, **`signOut():
Promise<void>`** qui résout aussi en cas d'échec (l'échec vit dans `error`).
- Navbar : `<a routerLink="/connexion">Se connecter</a>` en anonyme ; nom de l'utilisateur +
  `<button>Se déconnecter</button>` en connecté ; rien des deux pendant `loading` ; échec de
  déconnexion → `role="alert"` au texte exact « La déconnexion a échoué. Réessayez. ».
- `withCredentials` **non asserté** : même origine (décision 3, ADR-0003), le navigateur envoie
  le cookie sans lui ; le plan ne l'impose pas.

**Plan muet — proposition `qa` à valider** : `get-session` en 5xx ou panne réseau au démarrage →
`anonymous` + `error: 'unavailable'` (le guard de T12 attend la sortie de `loading` : rester en
`loading` le bloquerait indéfiniment ; un 4ᵉ état sortirait de l'union `SessionState` du plan).
Réponse non conforme → `anonymous` + `error: 'invalid-response'`. Le canal « erreur signalée »
est un signal public du store (pas d'`ErrorHandler` doublé : hors frontières du profil).

**`src/app/features/auth/infra/http-auth.gateway.spec.ts`** (nouveau, 5 tests)

- `lit la session par GET /api/auth/get-session et ne garde aucun jeton` : réponse avec
  `session.token` → résultat `toEqual` le corps sans jeton.
- `renvoie null sans session` : `null` → `null`.
- `rejette une réponse non conforme au schéma de session` : rejet `ZodError`.
- `ferme la session par POST /api/auth/sign-out avec un corps JSON vide` : méthode, URL, corps
  `{}`, résout `undefined`.
- `propage le refus du serveur` : 500 → rejet `{ status: 500 }`.

**`src/app/features/auth/session.store.spec.ts`** (nouveau, 13 tests)

- Démarrage : `est en chargement tant que get-session n'a pas répondu` (`{ status: 'loading' }`,
  `isAuthenticated` faux, `user` null) ; `devient authentifié avec l'utilisateur d'une session
valide` (`state`, `user`, `isAuthenticated`, `viewerKey = 'user-ana'`, `error` null) ; `devient
anonyme quand le serveur répond sans session` (`viewerKey = 'anon'`) ; `reste anonyme et signale
une réponse invalide pour %s` (`it.each` : utilisateur sans email, expiration non datée, corps
  chaîne → `anonymous` + `'invalid-response'`) ; `sort du chargement en anonyme et signale la
session indisponible après %s` (500, panne réseau → `'unavailable'`) ; `ne copie ni la session ni
l'utilisateur dans le stockage du navigateur` (`localStorage`/`sessionStorage` vides une fois
  authentifié).
- `signOut` : `ferme la session côté serveur puis devient anonyme` ; `reste connecté et signale
l'échec de déconnexion après %s` (500, réseau → même utilisateur, `'sign-out-failed'`) ; `efface
l'erreur quand une nouvelle tentative de déconnexion réussit`.

**`src/app/components/navbar/navbar.spec.ts`** (nouveau, 7 tests)

- `n'affiche ni connexion ni déconnexion tant que la session est inconnue` ; `propose « Se
connecter » vers /connexion à un visiteur anonyme` (`href` exact) ; `mène à la page de connexion
quand le visiteur clique « Se connecter »` (`Router.url` = `/connexion`) ; `montre le nom de
l'utilisateur connecté et « Se déconnecter »` ; `déconnecte côté serveur puis repasse en visiteur
anonyme` (POST sign-out, lien revenu, nom et bouton partis) ; `reste connecté et annonce l'échec
de la déconnexion après %s` (500, réseau → `role="alert"` au texte exact, nom et bouton toujours
  là).

**Adaptation mécanique** : `src/app/app.spec.ts` — 2 providers ajoutés (`provideRouter([])`,
`{ provide: AuthGateway, useClass: HttpAuthGateway }`) : la navbar rendue par `App` injecte
désormais le store et un `routerLink` ; 1 site repointé, aucune valeur attendue ni assertion
modifiée.

Sweep : `NavbarComponent`, `app-navbar`, `App`, `get-session`, `sign-out`, `localStorage` dans
`src/**/*.spec.ts` : seul `app.spec.ts` rend la navbar ; aucun autre spec front ne touche la
session ; aucun spec serveur concerné (341 verts inchangés).

**Garde plutôt que pilote** : `n'affiche ni connexion ni déconnexion tant que la session est
inconnue` n'échoue au RED que par l'absence de requête `get-session` ; ses assertions d'absence
tiennent sur la navbar actuelle. Il tombe si le GREEN affiche le lien pendant `loading` (mutant
vérifié : `@default` au lieu de `@case ('anonymous')` → rouge).

Contrôle sur implémentation jetable (puis supprimée : `git status` ne montre que les specs, le
builder et `app.spec.ts`) : gateway + store + navbar minimaux → `43 passed / 43`, `tsc -p
tsconfig.spec.json` et `eslint` verts sur les 5 fichiers. Mutants tués : gateway sans
`parse` (5 rouges), erreurs de démarrage non signalées (2), déconnexion optimiste en échec (4),
lien affiché pendant `loading` (1), erreur non effacée après succès (1).

RED confirmé via la commande test du profil le 2026-11-07 11:33 (`pnpm ng cache clean`
préalable) : `pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.server.json`
verts ; `tsc -p tsconfig.spec.json` rouge sur le seul scaffold (8 `TS2307` : modules
`session.store`, `domain/auth.gateway`, `infra/http-auth.gateway` absents) ; `DATABASE_URL= pnpm
test:server` → 341 / 341 verts. `pnpm test` : le builder `@angular/build:unit-test` compile tous
les specs ensemble, les 8 `TS2307` empêchent donc tout run (0 test exécuté, baseline 18 comprise)
— erreur de scaffold, pas une preuve. **Preuve comportementale** sur un squelette de types seul
(classes aux signatures ci-dessus, aucun comportement : gateway `NEVER`, store figé en
`loading`, navbar inchangée), retiré ensuite : **25 failed / 43 total** — 18 passed = baseline
inchangée ; les 25 échecs sont des assertions comportementales, en tête `HttpTestingController.expectOne`
(« Expected one matching request … found none » sur `get-session` puis `sign-out` : la requête
attendue n'est pas émise) — aucune erreur de harnais. `pnpm lint` : 95 erreurs `no-unsafe-*` sur les specs,
toutes issues des modules manquants (0 avec l'implémentation jetable).

### Tranche 8 — un visiteur se connecte par email et revient à son intention

Harnais : seule frontière doublée, le HTTP (`HttpTestingController`) ; vrais `HttpAuthGateway`,
`SessionStore`, `Router` avec les **vraies** `routes` (`app.routes.ts`). Page : `RouterTestingHarness`
sur `[{ path: 'recettes/nouvelle', children: [] }, ...routes]` (cible de retour existante avant T12) ;
shell : `TestBed.createComponent(App)` + `router.navigateByUrl`. Zoneless : `whenStable()`, `findByRole`,
et `vi.waitFor` sur `Router.url` (la navigation post-connexion part dans la continuation de deux
promesses) ; aucun timer. Une navigation qui échoue est **capturée et assertée**
(`expect(navigation).toBe('arrivé')`), pas laissée en rejet. Données : builders `aSessionBody`,
`aSessionUser`, **`aSignInResponse`** (ajouté à `features/auth/testing/session-body.builder.ts`) ;
catalogue du shell = `INITIAL_RECIPES` (comme `recipe.service.spec.ts`).

**Dépendance de test ajoutée** : `axe-core` **4.14.0** exacte (devDependency, version lue dans
`node_modules/axe-core/package.json`). Moteur de Deque, licence MPL-2.0, aucune dépendance,
types fournis (`axe.d.ts`), publié le 2026-10-05 (> 2 semaines). Appel direct
`axe.run(racine, { runOnly: tags WCAG 2.2 AA })` + `expect(violations).toEqual([])` : un adaptateur
n'apporterait qu'un matcher. Écartés : `@axe-core/vitest` (inexistant sur npm, 404), `vitest-axe`
0.1.0 (non maintenu depuis 2025-01), `jest-axe` (matchers Jest). En jsdom, la règle `color-contrast`
ne peut pas calculer (journal « HTMLCanvasElement getContext not implemented », sans échec) : le
contraste reste à vérifier au navigateur.

**Hypothèses d'API (scaffold dû au GREEN)** :

- `features/auth/domain/return-url.ts` : `safeReturnUrl(raw: unknown): AppPath`, `AppPath = string &
{ readonly __brand: 'AppPath' }` ; rend le chemin tel quel s'il est interne, sinon `'/'`.
- `core/http/http-problem.ts` : `toAppError(err: unknown): AppError` ; union attendue
  `{ kind: 'unauthenticated'; code? } | { kind: 'forbidden'; code? } | { kind: 'rate-limited';
retryAfterSeconds: number | null } | { kind: 'invalid'; errors: readonly { path; message }[] } |
{ kind: 'not-found' } | { kind: 'network' } | { kind: 'server' }` (`code` = code Better Auth s'il
  est une chaîne ; `detail` non exigé dans cette tranche).
- `app.routes.ts` : `''` → `component` importé statiquement (eager), `'connexion'` →
  `loadComponent`, `'**'` → `''`. Sous `/` : catalogue (h1 = titre du héros) ; sous `/connexion` :
  page de connexion, un seul `h1` « Connexion » dans `main`.
- Page : `h1` « Connexion » qui reçoit le focus à l'arrivée ; champs étiquetés « Email »
  (`type="email"`) et « Mot de passe » (`type="password"`) ; bouton « Se connecter » ; aucun envoi si
  un champ est vide ; corps `POST /api/auth/sign-in/email` = `{ email, password }` exactement ; succès
  ⇒ **relecture** `GET /api/auth/get-session` (le store reste alimenté par le seul schéma
  `GetSessionResponseSchema`, le corps de `sign-in/email` n'est pas lu) puis navigation vers
  `safeReturnUrl(query returnUrl)`.
- Messages exacts, dans `role="alert"` (texte seul, sans le bouton) : 401 « Email ou mot de passe
  incorrect. » ; 403 `EMAIL_NOT_VERIFIED` « Confirmez votre adresse email avant de vous connecter. » ;
  429 « Trop de tentatives. Réessayez dans 30 secondes. » (`Retry-After: 30`) ; 5xx / réseau « La
  connexion a échoué. Réessayez plus tard. ».
- « Renvoyer l'email » (nom `/renvoyer l[’']email/i`) : `POST /api/auth/send-verification-email`
  `{ email, callbackURL: safeReturnUrl(returnUrl) }`, puis `role="status"` « Email de vérification
  renvoyé. Consultez votre boîte de réception. ».
- Navbar : après une déconnexion **réussie**, focus sur le lien « Se connecter ».

**`src/app/features/auth/domain/return-url.spec.ts`** (nouveau, 24 tests, carve-out domaine pur)

- `garde %s` (`it.each`, 4) : `/`, `/recettes/nouvelle`, avec `?source=navbar`, avec `#etape-2` →
  identique.
- `ramène à / pour %s` (`it.each`, 15) : `//evil.example`, `//evil.example/recettes`, `/\evil.example`,
  `\\evil.example`, `https://evil.example`, `https:evil.example`, `javascript:alert(1)`,
  `%2Fjavascript:alert(1)`, `%2F%2Fevil.example`, `%5C%5Cevil.example`, `/\t/evil.example` et
  `/\r\n/evil.example` (caractères que le navigateur retire d'une URL : `//` reconstitué), ` //evil.example`,
  chemin relatif, chaîne vide.
- `ramène à / pour une valeur non textuelle : %s` (`it.each`, 5) : `undefined`, `null`, nombre,
  tableau, objet.

**`src/app/core/http/http-problem.spec.ts`** (nouveau, 19 tests)

- `%s` (`it.each`, 16, `toEqual` exact) : 401 Better Auth → `unauthenticated` + code ; 401
  problem+json → `unauthenticated` ; 403 `EMAIL_NOT_VERIFIED` → `forbidden` + code ; 403 problem →
  `forbidden` ; code non textuel ignoré ; 429 `Retry-After: 30` → `30` ; 429 sans en-tête, illisible
  (`demain`), négatif → `null` ; 400 problem → `errors` conservées ; 400 aux erreurs malformées et
  sans corps → `errors: []` ; 404 → `not-found` ; statut 0 → `network` ; 500, 503 texte → `server`.
- `traite %s comme une erreur serveur` (`it.each`, 3) : `Error`, chaîne, `undefined`.

**`src/app/features/auth/ui/sign-in-page.spec.ts`** (nouveau, 17 tests)

- `déplace le focus sur le titre de la page à l'arrivée` (`document.activeElement` = h1) ; `associe
un libellé à chaque champ du formulaire` (types `email`/`password`) ; `n'appelle pas le serveur tant
que l'email et le mot de passe ne sont pas saisis`.
- Succès : `envoie l'email et le mot de passe, ouvre la session puis revient à l'intention initiale`
  (corps exact, relecture de session, `state` authentifié, `Router.url = /recettes/nouvelle`) ;
  `revient au catalogue %s` (`it.each`, 4 : sans `returnUrl`, `https://evil.example`,
  `//evil.example`, `/\evil.example` → `/`).
- Refus : `annonce des identifiants incorrects sans ouvrir de session ni quitter la page` (alerte
  exacte, aucun `get-session`, `anonymous`, URL inchangée) ; `annonce le délai d'attente quand les
tentatives sont limitées` ; `annonce un échec générique après %s` (500, réseau).
- Adresse non vérifiée : `le dit et propose de renvoyer l'email de vérification` ; `renvoie l'email
vers l'intention initiale validée et confirme l'envoi` (corps exact, `role="status"`, URL inchangée) ;
  `ne transmet jamais un returnUrl externe comme destination du lien de vérification`
  (`//evil.example` → `callbackURL: '/'`).
- Pendant l'envoi : `n'envoie qu'une requête malgré une seconde soumission` ; `permet une nouvelle
tentative une fois la réponse reçue`.

**`src/app/app.spec.ts`** (8 tests ajoutés, `describe('App — shell routé')`)

- `expose une seule région main, banner et contentinfo sur %s` (`/`, `/connexion` ; comptage scopé
  `within(fixture.nativeElement)`) ; `affiche le catalogue dans la région principale sur /` ;
  `affiche la page de connexion à la place du catalogue sur /connexion` (seul h1 de `main` =
  « Connexion ») ; `ramène une adresse inconnue au catalogue` ; `charge le catalogue sans import
différé et la connexion à la demande` (config de routes : `component` sans `loadComponent` sur `''`,
  `loadComponent` sur `connexion`) ; `ne présente aucune violation WCAG 2.2 AA détectable par axe sur
%s` (`/`, `/connexion`).

**`src/app/components/navbar/navbar.spec.ts`** (1 test ajouté) : `rend le focus au lien « Se
connecter » après une déconnexion réussie` (point ouvert de T7).

**Sweep / adaptations** : `src/**/*.spec.ts` balayés pour `app.html`, `<main`, `App`, `routes`,
`provideRouter`, `serverErrorMessage`, `detail`, `get-session`, `sign-in`. `app.spec.ts` : le
`describe('App')` existant est inchangé (rend toujours le shell sous `provideRouter([])`, qui reste
valide avec un `<router-outlet>`) ; `navbar.spec.ts`, `session.store.spec.ts`,
`http-auth.gateway.spec.ts`, `recipe.service.spec.ts`, `import-recipe.use-case.spec.ts` : aucun site
cassé (aucun ne touche le shell, les routes ni le décodage d'erreurs ; `serverErrorMessage` n'est
asserté nulle part côté front). Aucune adaptation mécanique. Serveur non concerné.

**Points pour le GREEN** :

- `axe` sur `/` remonte **une violation préexistante** : `nested-interactive` sur les cartes de
  `app-row-slider` (`div role="button" tabindex="0"` contenant le bouton favori). « Axe sans
  violation sur `/` » impose de la corriger (fichier hors de la liste du plan pour T8 :
  `row-slider.ts`).
- **Gardes plutôt que pilotes** (verts sur le squelette ou par construction, tombent sur un mutant) :
  les 15 + 5 rejets de `safeReturnUrl` et les 5 cas `server` de `toAppError` (squelette constant) ;
  le comptage de landmarks et le catalogue sur `/` (déjà vrais aujourd'hui, tombent si `main` est
  dupliqué dans `CatalogPage`). Les 4 retours au catalogue de la page ne détectent **pas** une
  navigation sur le `returnUrl` brut (`navigateByUrl` reste interne, `**` ramène à `/`, mutant
  vérifié vivant) : le risque d'open redirect réel est sur `callbackURL`, tenu par le test du renvoi
  d'email (mutant tué).

Contrôle sur implémentation jetable (puis supprimée, originaux restaurés par `git checkout`) :
`return-url`, `http-problem`, `CatalogPage` (contenu de `<main>` déplacé), shell `<router-outlet>`,
routes, `SignInPage` Signal Forms (`[formRoot]`, `submitting()`), `SessionStore.signIn` + relecture,
focus navbar par `afterNextRender`, carte du row-slider sans `role="button"` → **112 passed / 112**.

RED confirmé via la commande test du profil le 2026-11-07 12:16 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.server.json` verts ;
`tsc -p tsconfig.spec.json` rouge sur le seul scaffold (2 `TS2307` : `./http-problem`,
`./return-url`), qui empêche tout run de `pnpm test` (builder unitaire : 0 test exécuté) ;
`DATABASE_URL= pnpm test:server` → 341 / 341 verts. **Preuve comportementale** sur un squelette de
types seul (`safeReturnUrl` → `'/'` constant, `toAppError` → `{ kind: 'server' }` constant, aucune
route ni page), retiré ensuite : **41 failed / 112 total** — 71 passed = 43 de base inchangés + 28
gardes ; les 41 échecs sont tous des `AssertionError` : 21 navigations refusées (17 page + 4 shell,
`expected Error: NG04002: Cannot match any routes … to be 'arrivé'`), 14 `expected { kind: 'server'
} to deeply equal …`, 3 `expected '/' to be '/recettes/nouvelle…'`, 1 config de route (`expected undefined to
be defined`), 1 axe sur `/` (`nested-interactive`), 1 focus navbar (`expected <body> to be <a
routerlink="/connexion">`) — aucune erreur de harnais. `eslint` sur les specs touchées : vert avec le
squelette.

**Compléments après GREEN (revue de la session principale)** — trois comportements livrés sans
test par l'implémenteur, couverts ensuite dans `sign-in-page.spec.ts` et prouvés par mutation
(chaque mutant tue au moins un test) : échec du renvoi d'email (500 et réseau) → message d'échec
exact ; 429 sans `Retry-After` → « Réessayez dans quelques instants » ; connexion acceptée mais
`get-session` vide → message générique, aucune navigation, session `anonymous`. `AppError`
déplacé dans `core/http/app-error.ts` pour que le domaine ne dépende pas d'Angular, même en type.

### Tranche 9 — inscription, vérification et réinitialisation côté écran

Harnais : celui de T8, extrait dans `features/auth/testing/auth-page.harness.ts` (`openAuthPage(url)` :
`RouterTestingHarness` sur les vraies `routes`, `HttpTestingController` seule frontière doublée, vrais
`HttpAuthGateway`/`SessionStore`/`Router` ; helpers `refuse`, `networkFailure`, `tooManyAttempts`,
`describedBy` (texte des éléments pointés par `aria-describedby`), `pathOf`). Zoneless : `whenStable`,
`findByRole`, `vi.waitFor` sur `Router.url` ; aucun timer. Builder ajouté : `aSignUpResponse`
(`session-body.builder.ts`, corps `{ token: null, user }` de `sign-up/email`).

**Chemins serveur vérifiés** (`server/auth/auth.ts`, `auth-routes.ts`, `auth.spec.ts`) :
`POST /api/auth/sign-up/email { name, email, password, callbackURL }` (mot de passe ≥ 12, réponse
générique sur adresse existante) ; `POST /api/auth/request-password-reset { email, redirectTo:
'/reinitialiser-mot-de-passe' }` (200 identique, compte ou non) ; lien email → 302 vers
`/reinitialiser-mot-de-passe?token=…`, jeton invalide → `?error=INVALID_TOKEN` ; `POST
/api/auth/reset-password { newPassword, token }`, jeton rejoué → 400 `{ code: 'INVALID_TOKEN' }`.

**API attendue (scaffold dû au GREEN)** :

- Routes `inscription`, `mot-de-passe-oublie`, `reinitialiser-mot-de-passe` en `loadComponent` (aucune
  en `component`), un seul `h1` dans `main`.
- `/inscription` : `h1` « Créer un compte » focalisé à l'arrivée ; champs « Nom » (`text`), « Email »
  (`email`), « Mot de passe » (`password`), « Confirmer le mot de passe » (`password`) ; bouton
  « Créer mon compte » ; lien « Se connecter » → `/connexion`. Corps exact `{ name, email, password,
callbackURL: safeReturnUrl(returnUrl) }`. Succès (200 neuf, 200 générique, **et 422
  `USER_ALREADY_EXISTS`**) → `h1` « Vérifiez votre boîte mail » focalisé + texte exact « Si cette
  adresse peut être utilisée, un lien pour activer votre compte vient d’y être envoyé. », formulaire
  retiré, aucune alerte, aucune relecture de session, URL inchangée.
- `/mot-de-passe-oublie` : `h1` « Mot de passe oublié » ; champ « Email » ; bouton « Envoyer le
  lien » ; lien « Retour à la connexion ». Corps exact `{ email, redirectTo:
'/reinitialiser-mot-de-passe' }`. Succès (200 quel que soit le corps, **et 404 `USER_NOT_FOUND`**) →
  `h1` « Vérifiez votre boîte mail » focalisé + « Si un compte existe pour cette adresse, un lien pour
  choisir un nouveau mot de passe vient d’y être envoyé. ».
- `/reinitialiser-mot-de-passe` : `h1` « Nouveau mot de passe » ; champs « Nouveau mot de passe »,
  « Confirmer le mot de passe » ; bouton « Enregistrer le mot de passe ». Corps exact `{ newPassword,
token }` (jeton de la query). Succès → navigation vers `/connexion` (sans le jeton dans l'URL), où
  `role="status"` = « Votre mot de passe a été modifié. Vous pouvez vous connecter. ». `?error=
INVALID_TOKEN`, jeton absent ou vide, ou 400 `INVALID_TOKEN` à l'envoi → `role="alert"` « Ce lien de
  réinitialisation n’est plus valide. Demandez-en un nouveau. » + lien « Demander un nouveau lien »
  (`href="/mot-de-passe-oublie"`) ; sans jeton utilisable, pas de formulaire. Jeton jamais en
  `localStorage`/`sessionStorage`.
- `/connexion` : liens « Créer un compte » → `/inscription`, « Mot de passe oublié ? » →
  `/mot-de-passe-oublie`.
- Validation au bord, avant tout HTTP, message relié par `aria-describedby` + `aria-invalid="true"`,
  **focus sur le premier champ en erreur** (les 4 pages) : « Saisissez votre nom. », « Saisissez une
  adresse email valide. », « Le mot de passe doit contenir au moins 12 caractères. » (11 refusé, 12
  accepté), « Les deux mots de passe ne correspondent pas. » (sur la confirmation) ; connexion : email
  puis « Saisissez votre mot de passe. ».
- Erreurs (`role="alert"`, formulaire conservé) : 429 `Retry-After: 30` → « Trop de tentatives.
  Réessayez dans 30 secondes. » (3 pages) ; 5xx / réseau → « L’inscription a échoué. Réessayez plus
  tard. », « L’envoi a échoué. Réessayez plus tard. », « La modification a échoué. Réessayez plus
  tard. ». Une seule requête malgré une seconde soumission ; nouvelle tentative possible après échec
  (inscription).

**Proposition `qa` à valider** : 422 `USER_ALREADY_EXISTS` (inscription) et 404 `USER_NOT_FOUND`
(mot de passe oublié) affichent la confirmation nominale. Le serveur ne les émet pas
(`requireEmailVerification`, réponses génériques) ; l'UI ne doit pas devenir l'oracle d'existence si
la config serveur change. Ce sont ces cas qui rendent discriminants les tests « même écran quel que
soit l'email ».

**`src/app/features/auth/ui/sign-up-page.spec.ts`** (nouveau, 22 tests) : `déplace le focus sur le
titre de la page à l’arrivée` ; `associe un libellé à chaque champ du formulaire` ; `refuse %s sans
appeler le serveur et le dit sur le champ` (`it.each`, 4 : nom vide, `ana@`, 11 caractères,
confirmation différente → aucun POST, `aria-invalid`, description exacte, focus) ; `accepte un mot de
passe de 12 caractères exactement` ; `place le focus sur le premier champ en erreur quand tout est
vide` (Nom) ; `transmet nom, email, mot de passe et l’intention initiale validée comme retour` (corps
`toEqual`) ; `renvoie vers le catalogue %s` (`it.each`, 3 : sans, `//evil.example`,
`https://evil.example` → `callbackURL: '/'`) ; `affiche la même invitation à consulter sa boîte mail
pour %s` (`it.each`, 3) ; `n’ouvre aucune session à l’inscription` ; `annonce le délai d’attente quand
les tentatives sont limitées` ; `annonce un échec générique après %s` (500, réseau) ; `n’envoie qu’une
requête malgré une seconde soumission` ; `permet une nouvelle tentative une fois l’échec annoncé` ;
`mène à la connexion pour qui a déjà un compte`.

**`src/app/features/auth/ui/forgot-password-page.spec.ts`** (nouveau, 12 tests) : focus du titre et
type `email` ; `refuse un email %s sans appeler le serveur et le dit sur le champ` (vide, mal formé) ;
`demande un lien qui ramène sur l’écran de réinitialisation` (corps exact) ; `affiche la même
confirmation pour %s` (compte existant, adresse inconnue, 404) ; 429 ; `annonce un échec générique
après %s` (500, réseau) ; `n’envoie qu’une demande malgré une seconde soumission` ; `ramène à la
connexion`.

**`src/app/features/auth/ui/reset-password-page.spec.ts`** (nouveau, 16 tests) : focus du titre et
types ; `refuse %s sans appeler le serveur et le dit sur le champ` (11 caractères, confirmation
différente) ; focus sur le premier champ quand tout est vide ; `envoie le jeton lu dans l’adresse avec
le nouveau mot de passe` ; `mène à la connexion et y annonce le changement` ; `n’écrit jamais le jeton
dans le stockage du navigateur` (invariant de sécurité, garde) ; `le dit et propose une nouvelle
demande quand %s` (`?error=INVALID_TOKEN`, sans jeton, jeton vide) ; `le dit quand le serveur refuse le
jeton à l’envoi` ; `mène à la demande d’un nouveau lien` ; 429 ; `annonce un échec générique après %s`
(500, réseau) ; une seule requête malgré une seconde soumission.

**`src/app/features/auth/ui/sign-in-page.spec.ts`** (4 tests ajoutés) : `place le focus sur le premier
champ en erreur et y relie le message` ; `place le focus sur le mot de passe quand seul lui manque` ;
`le lien « %s » mène à %s` (`it.each`, 2).

**`src/app/app.spec.ts`** (11 tests ajoutés) : listes `it.each` des landmarks et d'axe étendues à
`/inscription`, `/mot-de-passe-oublie`, `/reinitialiser-mot-de-passe?token=…` et `?error=INVALID_TOKEN`
(+ 8) ; `charge l’écran /%s à la demande et l’affiche seul dans la région principale` (`it.each`, 3 :
`loadComponent` défini, `component` absent, seul `h1` de `main`).

**Adaptations** : `sign-in-page.spec.ts` — harnais local (`openSignIn`, `refuse`, `Reply`,
`GET_SESSION`) remplacé par l'import du harnais partagé, 1 site repointé ; aucune valeur attendue ni
assertion modifiée. `app.spec.ts` — assertion **ajoutée** `pathOf(router.url) === pathOf(url)` dans les
deux `it.each` landmarks/axe (renforcement : sans elle, une route absente passait par la redirection
`**` vers le catalogue) ; aucune assertion relâchée. Sweep (`inscription`, `mot-de-passe`, `reset`,
`sign-up`, `focus`, `openSignIn`, `routes`) sur `src/**/*.spec.ts` : rien d'autre ne casse ;
serveur non concerné.

**Gardes plutôt que pilotes** : le stockage sans jeton, l'absence de session après inscription et
l'absence de requête sans jeton ne tombent au RED que parce que la page manque.

RED confirmé via la commande test du profil le 2026-11-07 12:48 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert, `pnpm typecheck` vert (les specs n'importent aucun module à créer : les pages
ne sont atteintes que par les routes), `pnpm lint` vert, `DATABASE_URL= pnpm test:server` 341 / 341
verts. `pnpm test` : **65 failed / 181 total** — 116 passed = baseline inchangée ; les 65 échecs sont
tous comportementaux : 52 `TestingLibraryElementError` (champ, titre, bouton, lien ou alerte introuvable :
la route retombe sur le catalogue), 8 `expected '/' to be '/inscription' | '/mot-de-passe-oublie' |
'/reinitialiser-mot-de-passe'`, 3 `expected undefined to be defined` (`loadComponent`), 2 focus
(`expected <button type="submit"> to be <input …>` sur `/connexion`) — aucune erreur de harnais.

**Compléments après GREEN** (2026-11-07) : 28 tests ajoutés pour des comportements livrés au GREEN que
rien ne fixait, verts d'emblée — leur pouvoir de détection est prouvé par 13 mutants temporaires du code
applicatif, tous tués puis restaurés à l'identique (md5). `autocomplete` (WCAG 1.3.5) sur les 4 pages :
`name`, `email`, `new-password` (inscription et réinitialisation, champ et confirmation),
`current-password` (connexion). `toAppError` : 422 traitée comme `invalid`, `code` Better Auth conservé
sur `invalid` (400/422) et `not-found`, absent s'il n'est pas textuel (`toStrictEqual`).
`authErrorMessage` testée directement (`domain/auth-error-message.spec.ts`) : échec générique propre à
chaque action après erreur serveur ou réseau ; 401/403 hors connexion → échec générique de l'action.
Écrans « Vérifiez votre boîte mail » : « Se connecter » (inscription) et « Retour à la connexion » (mot
de passe oublié) restent présents et pointent vers `/connexion`. Aucun test existant modifié ;
`pnpm test` 209 / 209.

### Tranche 10 — lien magique et Google depuis l'écran de connexion

Harnais : celui de T8–T9 (`openAuthPage`), étendu d'un paramètre optionnel `providers` (ajoutés après
les providers par défaut). Frontières doublées : HTTP (`HttpTestingController`) et `BrowserLocation`
(`{ assign: vi.fn() }`, fourni par `openSignIn` à **tous** les tests de la page). Zoneless : `whenStable`,
`findByRole`, `vi.waitFor` ; aucun timer.

**Paramètres Better Auth 1.7.18 vérifiés** (`node_modules/better-auth`) :
`sign-in/magic-link` accepte `email`, `name?`, `callbackURL?`, `newUserCallbackURL?`, `errorCallbackURL?`,
`metadata?` et répond toujours 200 `{ status: true }` (`plugins/magic-link/index.mjs` l. 12-18, 87-113) ;
à la vérification, un jeton inconnu, rejoué ou expiré redirige vers `errorCallbackURL` **ou, à défaut,
vers `callbackURL`** avec `?error=INVALID_TOKEN` (l. 156-169). `sign-in/social` accepte `provider`,
`callbackURL?`, `newUserCallbackURL?`, `errorCallbackURL?`, `disableRedirect?` ; avec `disableRedirect:
true`, réponse `{ url, redirect: false }` (`api/routes/sign-in.mjs` l. 24-48, 234-237). Un échec au retour
Google (consentement refusé, état perdu…) redirige vers `errorCallbackURL?error=<code>&error_description=…`,
sinon vers la page d'erreur de Better Auth `/api/auth/error` (`api/routes/callback.mjs` l. 34, 78-85).
D'où `errorCallbackURL: '/connexion'` sur les deux demandes : sans lui, un lien rejoué atterrit sur
`returnUrl?error=…` (route gardée en T12 → l'erreur se perd) et un refus Google sur la page brute de
Better Auth. `newUserCallbackURL` non transmis (défaut = `callbackURL`).

**API attendue (scaffold dû au GREEN)** :

- `features/auth/infra/browser-location.ts` : `interface BrowserLocation { assign(url: string): void }` et
  `InjectionToken<BrowserLocation>` de même nom, `providedIn: 'root'` avec une fabrique par défaut sur
  `window.location.assign` (le shell de `app.spec.ts` ne le fournit pas). Seul symbole manquant à la
  compilation (`TS2307` dans `sign-in-page.spec.ts`).
- `/connexion`, lien magique : bouton « Recevoir un lien de connexion » (`type="button"`) qui réutilise le
  champ « Email » du formulaire ; seul l'email est validé (mot de passe ni exigé, ni marqué invalide :
  `aria-invalid="false"`) ; email vide ou mal formé → aucun POST, focus sur « Email », `aria-invalid="true"`,
  description « Saisissez une adresse email valide. ». Corps exact `POST /api/auth/sign-in/magic-link`
  `{ email, callbackURL: safeReturnUrl(returnUrl), errorCallbackURL: '/connexion' }`. Succès → `role="status"`
  « Si cette adresse peut être utilisée, un lien de connexion vient d’y être envoyé. », aucune alerte,
  aucune relecture de session, URL inchangée. 429 `Retry-After: 30` → `role="alert"` « Trop de tentatives.
  Réessayez dans 30 secondes. » ; 500 à corps vide / réseau → « L’envoi a échoué. Réessayez plus tard. »
  (sans `role="status"`). Une seule requête pendant l'envoi ; nouvelle demande possible après échec.
- `/connexion`, Google : bouton « Continuer avec Google » (`type="button"`). Corps exact `POST
/api/auth/sign-in/social` `{ provider: 'google', callbackURL: safeReturnUrl(returnUrl), errorCallbackURL:
'/connexion', disableRedirect: true }` ; réponse `{ url }` validée (Zod) : `https:` et hôte exactement
  `accounts.google.com`, sinon refus → `BrowserLocation.assign(url)` **une** fois. 404 `PROVIDER_NOT_FOUND`
  → `role="alert"` « La connexion Google est indisponible pour le moment. », aucune navigation ; 429 → délai ;
  500 / réseau / URL `http:`, hors Google, domaine imitant Google, `javascript:`, sans `url` → « La connexion
  a échoué. Réessayez plus tard. », aucun `assign`. Une seule requête pendant l'envoi.
- Retour d'erreur : `?error=INVALID_TOKEN` → `role="alert"` « Ce lien de connexion n’est plus valide.
  Demandez-en un nouveau. » ; tout autre code → « La connexion a échoué. Réessayez plus tard. » ; ni `error`
  ni `error_description` ne sont affichés (ni texte, ni HTML) ; sans `error`, aucune alerte.

**Garde d'URL Google — jugée nécessaire** : la réponse est notre propre serveur, mais `location.assign`
d'une valeur non validée est un puits XSS (`javascript:`) et une redirection ouverte. Le profil impose Zod
sur toute réponse HTTP ; l'allowlist d'hôte est le coût marginal. À élargir explicitement si un second
fournisseur arrive.

**`src/app/features/auth/ui/sign-in-page.spec.ts`** (35 tests ajoutés)

- `lien de connexion par email` (13) : `demande un lien qui ramène à l’intention initiale validée, et à la
connexion en cas d’échec` (corps `toEqual`) ; `ramène au catalogue après le lien %s` (`it.each`, 3 : sans,
  `//evil.example`, `https://evil.example` → `callbackURL: '/'`) ; `confirme l’envoi sans dire si un compte
existe, sans ouvrir de session ni quitter la page` (status exact, pas d'alerte, `expectNone(GET_SESSION)`,
  `anonymous`, URL) ; `n’exige pas le mot de passe pour demander un lien` ; `refuse un email %s sans appeler
le serveur, le dit sur le champ et y place le focus` (`it.each`, 2 : vide, `ana@`) ; `annonce le délai
d’attente quand les demandes sont limitées` ; `annonce un échec d’envoi après %s` (`it.each`, 2 : 500 à corps
  vide, réseau) ; `n’envoie qu’une demande malgré un second clic pendant l’envoi` ; `permet une nouvelle
demande une fois l’échec annoncé`.
- `connexion avec Google` (16) : `demande l’adresse d’autorisation puis y emmène le navigateur, retour vers
l’intention initiale validée` (corps `toEqual`, `assign` appelé avec l'URL reçue, une fois) ; `revient au
catalogue après Google %s` (`it.each`, 4 : sans, `//evil.example`, `https://evil.example`, `/\evil.example`) ;
  `annonce que Google est indisponible quand le fournisseur n’est pas configuré, sans quitter la page` ;
  `annonce le délai d’attente quand les tentatives sont limitées` ; `annonce un échec générique sans naviguer
après %s` (`it.each`, 7 : 500, réseau, `http:`, hors Google, `accounts.google.com.evil.example`,
  `javascript:`, sans `url`) ; `n’envoie qu’une demande malgré un second clic pendant l’envoi`.
- `au retour d’un lien ou d’un fournisseur en échec` (7) : `dit qu’un lien de connexion rejoué ou expiré
n’est plus valide` ; `annonce un échec générique pour le code %s` (`it.each`, 4 : `access_denied`,
  `state_not_found`, `oauth_provider_not_found`, `inconnu`) ; `n’interprète jamais le code ni la description
d’erreur reçus comme du HTML` (`<img …onerror…>` / `<b>pirate</b>` → texte générique, aucun `img`, aucun
  `b`) ; `n’affiche aucune alerte sans code d’erreur` (garde).

**`src/app/app.spec.ts`** (2 tests ajoutés) : `/connexion?error=INVALID_TOKEN` ajouté à `SCREENS` → une
seule région `main`/`banner`/`contentinfo` et axe WCAG 2.2 AA sans violation avec l'alerte rendue (gardes :
vertes aujourd'hui, l'alerte n'existe pas encore). L'axe et le `h1` unique sur `/connexion` avec les
nouveaux boutons sont tenus par les tests existants, qui les verront au GREEN.

**Adaptations mécaniques** : `auth-page.harness.ts` — `openAuthPage(url, providers = [])`, paramètre
optionnel, aucun appelant existant modifié. `sign-in-page.spec.ts` — `openSignIn` fournit le double
`BrowserLocation` et le renvoie (`assign`) ; imports `networkFailure`, `tooManyAttempts` du harnais ; aucune
valeur attendue ni assertion modifiée. Sweep (`sign-in/social`, `magic-link`, `BrowserLocation`,
`location`, `error=`, `role="status"`, `queryByRole('alert')`, `openSignIn`, `openAuthPage`) sur
`src/**/*.spec.ts` : aucun test existant ne devient faux (aucun n'asserte l'absence des nouveaux boutons
ni un nombre de boutons de la page ; les autres pages n'importent pas `browser-location`). Serveur non
concerné.

**Points pour le GREEN / à arbitrer** : `errorCallbackURL` ne transporte pas le `returnUrl` (après un
lien expiré, l'intention initiale est perdue) — accepté par simplicité, à revoir si besoin. Messages en
apostrophe typographique (`’`) comme ceux de T8–T9.

RED confirmé via la commande test du profil le 2026-11-07 13:22 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `pnpm typecheck` rouge sur le seul scaffold (1 `TS2307` :
`'../infra/browser-location'`, symbole applicatif dû au GREEN), qui empêche le run de `pnpm test` ;
`DATABASE_URL= pnpm test:server` → 341 / 341 verts. **Preuve comportementale** sur un squelette jetable
(`browser-location.ts` = token seul, aucune page modifiée), retiré ensuite : `pnpm typecheck` vert,
`pnpm lint` vert sur les specs (seule erreur dans le squelette jetable).
`pnpm test` : **34 failed / 246 total** — 212 passed = 209 de base inchangés + 3 gardes ; les 34 échecs sont tous comportementaux :
28 `TestingLibraryElementError` (bouton « Recevoir un lien de connexion » / « Continuer avec Google »
introuvable), 6 `TestingLibraryElementError` (`role="alert"` introuvable au retour `?error=`) — aucune
erreur de harnais.

**Compléments après GREEN** (2026-11-07) : 30 tests ajoutés (246 → 276 front) pour des comportements
livrés au GREEN que rien ne fixait, verts d'emblée — leur pouvoir de détection est prouvé par 18 mutants
temporaires du code applicatif, tous tués puis restaurés à l'identique (md5). `sign-in-page.spec.ts` (11) :
`aria-busy="true"` sur « Recevoir un lien de connexion » et « Continuer avec Google » pendant l'envoi,
`"false"` après la réponse ; nouvelle tentative Google après un échec ; la confirmation « lien envoyé »
disparaît pendant un nouvel envoi ; toute action (mot de passe, lien, Google) efface l'alerte du retour
`?error=`, et la demande de lien efface celle d'un échec Google ; `?error=` vide → message générique, la
description reçue n'est pas affichée ; 404 Google sans code ou d'un autre code → message générique.
`domain/sign-in-failure.spec.ts` (17, carve-out domaine pur) : chaque branche de `signInFailureMessage`
(retour `INVALID_TOKEN` / autres codes dont vide, vocabulaire « connexion » pour mot de passe et Google,
« envoi » pour le lien, `PROVIDER_NOT_FOUND` seulement sur `not-found`). `infra/browser-location.spec.ts`
(2) : la fabrique par défaut appelle `location.assign(url)` du `DOCUMENT` injecté (double par provider) ;
le module se recharge (`vi.resetModules` + import dynamique) avec `window` indéfini. Non couverts
(accepté) : bouton Google bloqué après lancement de la navigation ; verrous de double clic indépendants
entre actions.

### Tranche 11 — plus aucune écriture silencieuse en local ; les refus sont montrés

Harnais : `TestBed` + `provideHttpClient()` + `provideHttpClientTesting()` ; frontières doublées :
HTTP (`HttpTestingController`) et stockage navigateur (espions `Storage.prototype.getItem/setItem/
removeItem` + instantané `localStorage`/`sessionStorage`). Vrais `HttpRecipeGateway`, `RecipeService`,
`SessionStore`/`HttpAuthGateway`, `NotificationStore`. Zoneless : `TestBed.tick()` pour déclencher les
effets (chargement `rxResource`) **avant** de répondre aux requêtes, `whenStable()` seulement une fois
toutes les requêtes de chargement répondues (un `resource` en cours tient une tâche en attente : un
`whenStable()` avant la réponse ne rendrait jamais la main). Données : nouveau builder
`features/recipes/testing/recipe.builder.ts` (`aRecipe` validé par `RecipeSchema`, `aCreateRecipeInput`) ;
réponses d'échec partagées `features/recipes/testing/write-failures.ts` (`WRITE_FAILURES` : libellé,
réponse, statut, message attendu ; s'appuie sur `refuse`/`networkFailure` de `auth-page.harness.ts`) ;
`features/recipes/testing/browser-storage.ts` (clé historique, instantané).

**Hypothèses d'API (scaffold dû au GREEN)** :

- `core/notifications/notification-store.ts` : `NotificationStore` (`providedIn: 'root'`) —
  `current: Signal<{ kind: 'info' | 'error'; text: string } | null>`, `notify(kind, text)` (remplace),
  `dismiss()`.
- `features/auth/infra/session-expired.interceptor.ts` : `sessionExpiredInterceptor: HttpInterceptorFn` — 401 sur
  `/api/**` hors `/api/auth/**` → `SessionStore.markSignedOut()` (état `anonymous`, **aucune** requête
  émise), l'erreur est repropagée ; branché dans `app.config.ts` (`withInterceptors`).
- `RecipeGateway` : `toggleFavorite` retiré. `HttpRecipeGateway` : réponses validées par Zod
  (`RecipeSchema` / `.array()` / `CreateRecipeSchema`, clés inconnues éliminées, rejet `ZodError`) ;
  erreurs HTTP propagées telles quelles (`HttpErrorResponse`) ; plus aucun accès au stockage.
- `RecipeService` : `createRecipe(input): Promise<Recipe | null>` (recette du serveur, `null` en échec),
  `deleteRecipe(id): Promise<boolean>`, `importRecipeFromUrl(url): Promise<CreateRecipeInput | null>` ;
  ne rejettent jamais : l'échec part dans `NotificationStore.notify('error', …)`.
- Messages exacts (écritures et import, indépendants de l'action) : 401 « Votre session a expiré.
  Connectez-vous pour continuer. » ; 403 « Cette action ne vous est pas autorisée. » ; 429 + `Retry-After:
30` « Trop de requêtes. Réessayez dans 30 secondes. » ; 429 sans en-tête « Trop de requêtes. Réessayez
  dans quelques instants. » ; 5xx « Le service est indisponible. Réessayez plus tard. » ; réseau
  « Connexion au serveur impossible. Vérifiez votre réseau. » ; 422 d'import → son `detail`.
- Régions live (décision session principale, 2026-11-07) : dans le shell (`app-live-region` dans
  `app.html`), **deux** régions présentes et vides au repos, `aria-atomic="true"` — une `role="status"`
  (`aria-live="polite"`) pour `info`, une `role="alert"` (`aria-live="assertive"`) pour `error` ; une
  seule de chaque, aucun autre `[aria-live]` sur `/` ; une erreur n'apparaît que dans l'alerte, une info
  que dans le statut (pas de bascule de politesse sur un même nœud, mal restituée par les lecteurs
  d'écran).
- Catalogue en échec (5xx, réseau, réponse non conforme) : `h1` « Catalogue indisponible », texte « Les
  recettes n’ont pas pu être chargées. Réessayez dans quelques instants. », bouton « Réessayer » qui
  relance `GET /api/recipes`.
- Fenêtre d'ajout : se ferme seulement après le 201 ; en échec elle reste ouverte avec la saisie.

**Validé par la session principale** : messages ci-dessus ; bouton « Réessayer » ; promesses qui
résolvent en échec (motif de `SessionStore.signOut`) ; suppression testée au niveau service.

**`src/app/features/recipes/infra/http-recipe.gateway.spec.ts`** (nouveau, 32 tests)

- Lecture : `renvoie les recettes du serveur validées, sans champ inconnu` (`ownerId` éliminé) ;
  `rejette un catalogue dont une recette ne respecte pas le schéma` (`ZodError`) ; `propage l’échec
($label) sans lire ni substituer de catalogue local` (500, réseau : `HttpErrorResponse` au bon statut,
  `getItem` jamais appelé alors que `recetteflix_custom_recipes_v1` est peuplée, stockage inchangé) ;
  `propage l’échec de lecture d’une recette sans repli local` ; `renvoie une recette du serveur validée`.
- Création : `envoie la saisie et renvoie la recette créée par le serveur` (garde) ; `propage le refus
($label) sans rien écrire dans le stockage du navigateur` (×7 : 401, 403, 429 ±`Retry-After`, 500, 503,
  réseau — statut, ni `setItem` ni `removeItem`, instantané identique).
- Suppression : `supprime la recette côté serveur` (garde) ; même `it.each` ×7.
- Import : `envoie le lien et renvoie la saisie extraite, validée` ; `rejette une extraction qui ne
respecte pas le schéma` ; `propage le refus ($label) sans substituer l’échantillon Marmiton` (×7, URL
  Marmiton poireaux) ; `propage une extraction refusée par le serveur avec son détail` (422).

**`src/app/core/services/recipe.service.spec.ts`** (réécrit, 28 tests dont 25 nouveaux)

- 3 tests existants conservés, assertions inchangées (catalogue de démo, hero, filtre « Burger ») ; seul
  le harnais change (voir adaptations).
- Création : `n’ajoute la recette qu’après la réponse 201, avec l’identifiant du serveur` (catalogue
  inchangé pendant la requête, corps = saisie, `[saved, ...avant]` après, résout `saved`) ; `laisse le
catalogue et le stockage intacts et annonce le refus ($label)` (×7 : liste `toEqual` avant, instantané
  identique, `current()` = `{ kind: 'error', text }` exact, résout `null`).
- Suppression : `ne retire la recette qu’après la réponse 200 et ferme son détail` ; `garde la recette,
son détail et le stockage et annonce le refus ($label)` (×7, résout `false`).
- Import : `renvoie la saisie extraite par le serveur` (garde) ; `n’invente aucune recette et annonce le
refus ($label)` (×7, résout `null`) ; `annonce le motif d’une extraction refusée par le serveur` (422 →
  `detail`).

**`src/app/features/auth/infra/session-expired.interceptor.spec.ts`** (nouveau, 11 tests)

- `repasse la session en anonyme quand %s %s répond 401, sans autre requête` (×4 : `POST /api/recipes`,
  `DELETE /api/recipes/r-1`, `POST /api/recipes/import-url`, `PUT /api/me/favorites/r-1` — erreur 401
  repropagée, `anonymous`, `viewerKey = 'anon'`, `httpMock.verify()`) ; `est branché sur le client HTTP
de l’application` (`appConfig.providers` + backend de test).
- Gardes anti-boucle / portée (vertes avant GREEN, tombent si l'intercepteur déborde) : `garde la session
quand une écriture répond %i` (403, 429, 500) ; `garde la session quand une route d’authentification
répond 401` (`POST /api/auth/sign-out` 401 → toujours connecté, `sign-out-failed`) ; `ne relance pas la
lecture de session quand elle répond 401` (une seule `get-session`, `verify()`) ; `ignore une 401 hors
de l’API`.

**`src/app/core/notifications/notification-store.spec.ts`** (nouveau, 5 tests) : aucun message au
démarrage ; message `info` / `error` exposé ; le plus récent remplace ; `dismiss()` vide.

**`src/app/features/recipes/ui/catalog-page.spec.ts`** (nouveau, 5 tests) : `affiche l’état d’erreur
sans catalogue de démonstration après $label` (500, 503, réseau : `h1` et texte exacts, aucun titre de
`INITIAL_RECIPES` ni la recette de la clé historique) ; `affiche l’état d’erreur, sans données
partielles, pour une réponse non conforme` ; `recharge le catalogue quand le visiteur clique
« Réessayer »` (nouvelle `GET`, `h1` = recette servie, état d'erreur parti).

**`src/app/app.spec.ts`** (+7 tests)

- `App — régions live partagées` : `expose une région de statut et une région d’alerte, vides, dans le
shell sur /` (une `status` `polite`, une `alert` `assertive`, `aria-atomic="true"` sur les deux,
  exactement 2 `[aria-live]`) ; `annonce une erreur dans la seule région d’alerte, sans toucher au
statut` et `annonce une information dans la seule région de statut, sans toucher à l’alerte` (mêmes
  nœuds avant/après, texte exact dans la cible, l'autre vide) ; `ne présente aucune violation axe sur /
avec un message affiché` (garde).
- `App — écritures refusées depuis la fenêtre d’ajout` : `annonce le refus d’un import et ne remplit pas
le formulaire avec un échantillon` (bouton « Tarte aux poireaux & lardons (Marmiton) », 401 → message
  dans l'alerte, « Titre de la recette * » vide) ; `garde la fenêtre ouverte et la saisie quand la
publication est refusée` (import réussi puis « Publier sur RecetteFlix » → 429 : message avec 30 s,
  « RECETTEFLIX STUDIO » toujours là, titre conservé, catalogue inchangé) ; `ferme la fenêtre et montre
la recette une fois créée par le serveur` (fenêtre ouverte pendant la requête, fermée après 201,
  `r-serveur-7` en tête).

**Adaptations de tests existants (même RED)** :

- `src/app/core/services/recipe.service.spec.ts` : `InMemoryRecipeGateway` (doublure hors frontière,
  avec `toggleFavorite`) remplacé par le vrai `HttpRecipeGateway` + `HttpTestingController` ; le test
  `devrait créer une nouvelle recette et l’ajouter au signal` est **retiré** : il épinglait l'ajout
  optimiste synchrone (`created.id` défini, `+1` immédiat), comportement supprimé par CA11 — remplacé par
  le test « n’ajoute la recette qu’après la réponse 201 ». Les 3 autres : assertions inchangées.
- `src/app/features/recipes/domain/use-cases/import-recipe.use-case.spec.ts` : ligne `toggleFavorite:
vi.fn()` retirée du double (méthode retirée du port) — adaptation mécanique, aucune assertion touchée.
- `src/app/app.spec.ts` (`startAppAt`) : le `whenStable()` avant les réponses `get-session` /
  `GET /api/recipes` devient `TestBed.tick()` (un `rxResource` en cours bloquerait `whenStable()`) ; le
  harnais renvoie aussi `fixture` et `httpMock`. Aucune valeur attendue modifiée.

Adaptation mécanique : `import-recipe.use-case.spec.ts`, `app.spec.ts` — 2 sites repointés, aucune
valeur attendue modifiée.

Sweep (`recetteflix_custom_recipes_v1`, `toggleFavorite`, `createRecipe`, `deleteRecipe`,
`importRecipeFromUrl`, `RecipeGateway`, `HttpRecipeGateway`, `/api/recipes`, `localStorage`,
`isLoading` dans `src/**/*.spec.ts`) : seuls les fichiers ci-dessus encodaient l'ancien contrat ;
`navbar.spec.ts` et `auth-page.harness.ts` fournissent `HttpRecipeGateway` sans exercer de recette —
**risque GREEN** : la navbar injecte `RecipeService` ; avec `rxResource`, la `GET /api/recipes` jamais
répondue de `navbar.spec.ts` tiendra une tâche en attente et ses `whenStable()` ne rendront plus la main
(et une session authentifiée relance le chargement). Si c'est observé, l'adaptation du harnais revient à
`qa` (répondre aux `GET /api/recipes` avant `whenStable()`), pas au specialist. Serveur : non concerné
(341 / 341 verts).

**Emplacement de l'intercepteur** (décision session principale) : `features/auth/infra/` et non
`core/http/` (frontière du profil « `src/app/core/**` ne dépend pas de `src/app/features/**` ») ; même
export, câblage par `appConfig` inchangé.

RED confirmé via la commande test du profil le 2026-11-07 14:40 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.server.json` verts ;
`tsc -p tsconfig.spec.json` rouge sur le seul scaffold dû au GREEN (`TS2307` sur
`core/notifications/notification-store` ×3 et `features/auth/infra/session-expired.interceptor` ×1, `TS2571`/
`TS18046` qui en découlent, `TS2741` `toggleFavorite` encore requis par `RecipeGateway` dans
`import-recipe.use-case.spec.ts`) ; `DATABASE_URL= pnpm test:server` → 341 / 341 verts. Le builder
compile tous les specs ensemble : preuve comportementale sur un squelette jetable (notification store
inerte, intercepteur passe-plat, ligne `abstract toggleFavorite` ôtée), retiré ensuite (`git status` : specs
et `testing/` seulement) : `pnpm typecheck` vert, **73 failed / 360 total** — 287 passed = 275 de base
inchangés (276 − le test optimiste retiré) + 12 gardes ; les 73 échecs sont tous des assertions
comportementales (`AssertionError` : promesse résolue au lieu de rejetée par les replis, `toEqual` sur la
liste/le stockage/la notification/l'état de session ; `toEqual` `[]` au lieu de `['']` sur les régions
`status`/`alert` absentes ; `TestingLibraryElementError` : « Catalogue indisponible », « Réessayer »,
« RECETTEFLIX STUDIO » introuvables) — aucune erreur de harnais, aucun
timeout. `pnpm lint` (squelette en place) : 2 `no-confusing-void-expression` sur `deleteRecipe` (retour
`void` actuel, levés par le `Promise<boolean>` du GREEN).

#### Reprise après GREEN partiel — harnais, deux défauts, couverture des comportements livrés

Décision session principale : `rxResource` conservé.

**A. Correctif de harnais (adaptation mécanique)** — une ressource en chargement tient une tâche en
attente, `whenStable()` ne rend pas la main tant que `GET /api/recipes` n'a pas répondu :

- `src/app/components/navbar/navbar.spec.ts` (`renderNavbar`) : après le `render`, `TestBed.tick()`
  puis `expectOne(GET /api/recipes).flush([])` (constante locale `LIST`). Débloque les 7 tests
  « NavbarComponent — session ».
- `src/app/app.spec.ts` (« devrait contenir le logo ou marque RECETTEFLIX ») : après
  `detectChanges()`, `TestBed.tick()` puis `expectOne(GET /api/recipes).flush([])` avant `whenStable()`.
- Sweep des consommateurs de `RecipeService` (`navbar`, `catalog-page`, `hero-banner`, `row-slider`,
  `cooking-mode`, `add-recipe-modal`, `recipe-detail-modal`) côté specs : seuls `navbar.spec.ts` et le
  test du logo montaient un consommateur sans répondre au catalogue ; `startAppAt` (app.spec),
  `openCatalog` (catalog-page.spec) et `startService` (recipe.service.spec) y répondent déjà ;
  `openAuthPage` (`auth-page.harness.ts`) ne monte que les écrans d'authentification, aucun n'injecte
  `RecipeService`.

Adaptation mécanique : `navbar.spec.ts`, `app.spec.ts` — 2 sites repointés, aucune valeur attendue
modifiée.

**B. Défauts passés en RED**

`src/app/core/services/recipe.service.spec.ts` — `motif annoncé d’un refus` :

- `accorde le délai d’attente au nombre de secondes (Retry-After: $retryAfter)` (×2) : création
  refusée 429 ; `Retry-After: 1` → `current()` = « Trop de requêtes. Réessayez dans 1 seconde. »
  (**RED**) ; `Retry-After: 2` → « … 2 secondes. » (garde du pluriel ; `30` déjà couvert par
  `WRITE_FAILURES`). Résout `null`.

`src/app/features/recipes/ui/catalog-page.spec.ts` (+3, tous **RED**) :

- `garde le focus sur « Réessayer », occupé et sans double requête, pendant le rechargement` : deux
  clics puis `TestBed.tick()` ; le même nœud bouton est toujours présent, `aria-busy="true"`,
  `document.activeElement` = ce bouton ; une seule `GET /api/recipes` (le `expectOne` de la réponse
  échoue s'il y en a deux).
- `affiche le catalogue quand le rechargement réussit après « Réessayer »` : bouton présent pendant
  le chargement ; après 200, `h1` = recette servie, plus de bouton « Réessayer ».
- `reste sur l’état d’erreur avec le focus sur « Réessayer » quand le rechargement échoue` : `h1`
  « Catalogue indisponible », focus sur le bouton, `aria-busy` différent de `true`, pas de
  `disabled`.

**C. Comportements livrés couverts (verts d'emblée, prouvés par mutation)**

`recipe.service.spec.ts` :

- `annonce un refus générique quand un $status ne donne aucun détail` (400 problem+json sans
  `detail`, 422 corps vide) → « La demande a été refusée par le serveur. », résout `null`.
- `annonce une recette introuvable quand la suppression répond 404` → « La recette demandée est
  introuvable. », résout `false`.
- `écriture réussie sans catalogue chargé` (×4, harnais `startWithoutCatalogue`) : création /
  suppression réussie pendant le chargement → résout la recette / `true`, aucune notification, et le
  catalogue servi ensuite est exactement celui du serveur ; même chose catalogue en erreur → aucune
  notification, `catalogueUnavailable()` toujours vrai (et `recipes()` = `[]` pour la création).

`src/app/features/auth/session.store.spec.ts` : `markSignedOut — repasse en anonyme sans aucune
requête` (depuis une session authentifiée : `state()` = `{ status: 'anonymous' }`, `user()` nul,
`viewerKey()` = `anon`, `expectNone` get-session et sign-out, `verify()` du `afterEach`).

Mutants (runner ciblé `recipe.service.spec.ts` + `session.store.spec.ts`, restauration par copie
`command cp -f`, md5 d'origine `recipe.service.ts` = `60825cbb5620ff4a9c810394a0e1fc74`,
`session.store.ts` = `cb8709dfdffcb92904cfbe7838a6ed47`, identiques après chaque mutant ; l'échec
`Retry-After: 1` est le RED de B, présent dans chaque run) :

| Mutant | Fichier             | Mutation                                                    | Tués par                                                        | md5 après restauration             |
| ------ | ------------------- | ----------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------- |
| M1     | `recipe.service.ts` | repli `invalid` → message 5xx                               | 400 et 422 sans détail                                          | `60825cbb5620ff4a9c810394a0e1fc74` |
| M2     | `recipe.service.ts` | `not-found` → message 5xx                                   | 404 suppression                                                 | `60825cbb5620ff4a9c810394a0e1fc74` |
| M3     | `recipe.service.ts` | garde `hasValue()` de la création ôtée (`current ?? []`)    | création pendant chargement, création catalogue en erreur       | `60825cbb5620ff4a9c810394a0e1fc74` |
| M4     | `recipe.service.ts` | garde `hasValue()` de la suppression ôtée (`current ?? []`) | suppression pendant chargement, suppression catalogue en erreur | `60825cbb5620ff4a9c810394a0e1fc74` |
| M5     | `session.store.ts`  | `markSignedOut` relance `refresh()`                         | `markSignedOut`                                                 | `cb8709dfdffcb92904cfbe7838a6ed47` |
| M6     | `session.store.ts`  | `markSignedOut` vide                                        | `markSignedOut`                                                 | `cb8709dfdffcb92904cfbe7838a6ed47` |

RED confirmé via la commande test du profil le 2026-11-07 14:28 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `pnpm typecheck` vert ; `pnpm lint` vert ; `pnpm test` → **4 failed / 373
total** (369 passed : les 352 d'avant + les 8 timeouts résolus par A + 9 tests de C) ;
`DATABASE_URL= pnpm test:server` → 341 / 341. Les 4 échecs sont des assertions comportementales de B
(`AssertionError` : texte « 1 secondes » au lieu de « 1 seconde » ; `null` au lieu du bouton
« Réessayer » ×2 ; focus sur `<body>` au lieu du bouton) — aucun timeout, aucune erreur de harnais.

### Tranche 12 — les actions réservées suivent la session

Harnais : vrais `SessionStore`/`HttpAuthGateway`, `RecipeService`/`HttpRecipeGateway`, vrai `Router`
(`provideRouter` + routes de l'application, ou routes minimales pour les gardes) ; seule frontière
doublée : le HTTP (`HttpTestingController`). Zoneless : `vi.waitFor` sur l'URL ou l'état quand
l'issue dépend d'une continuation de promesse, `whenStable()` seulement une fois le catalogue
répondu. Nouveau helper partagé `answerSession(httpMock, body)` (`auth-page.harness.ts`) : répond
à `get-session` puis attend que la session sorte de `loading` (l'état est posé dans une
continuation, un `TestBed.tick()` immédiat ne le verrait pas). Builders : `aSessionBody`,
`aSignInResponse`, `aRecipe`.

**Hypothèses d'API (scaffold dû au GREEN)** :

- `features/auth/require-session.guard.ts` : `requireSession: CanActivateFn` — attend la sortie de
  `loading` ; `authenticated` → `true` ; sinon `UrlTree` `/connexion?returnUrl=<URL demandée
complète>` (`state.url`, query comprise, jamais une valeur lue dans la query).
- `features/auth/require-anonymous.guard.ts` (**proposition `qa`**, nom à valider) :
  `requireAnonymous: CanActivateFn` sur `connexion`, `inscription`, `mot-de-passe-oublie` —
  attend la sortie de `loading` ; `authenticated` → `UrlTree` de `safeReturnUrl(returnUrl)`
  (donc `/` par défaut ou si refusé) ; anonyme → `true`. **Pas** sur
  `reinitialiser-mot-de-passe` : un lien de réinitialisation peut être ouvert connecté (choix du
  brief conservé).
- `app.routes.ts` : `''` → `CatalogPage` avec enfant `recettes/nouvelle`
  (`canActivate: [requireSession]`) rendu dans un `<router-outlet>` de `CatalogPage` (le catalogue
  reste derrière la fenêtre).
- Fenêtre d'ajout : `role="dialog"`, `aria-modal="true"`, nom accessible = titre
  « RECETTEFLIX STUDIO » ; focus placé **dans** la fenêtre à l'ouverture ; « Fermer » (nom
  accessible du bouton ✕), « Annuler », Échap et publication réussie → `navigateByUrl('/')` ;
  ouverte depuis « Créer Recette », la fermeture rend le focus à ce lien. `openAddModal` /
  `closeAddModal` / `isAddModalOpen` retirés de `RecipeService`.
- Navbar : « Créer Recette » devient `<a routerLink="/recettes/nouvelle">` (libellé existant
  gardé ; le brief l'appelle « Ajouter »). État vide de recherche du catalogue : « + Enregistrer
  cette recette » devient un lien vers la même route.
- Détail : bouton « Supprimer cette recette » rendu seulement si `recipe.canEdit`.
- `RecipeService` : `rxResource` dont les `params` valent `undefined` tant que la session est en
  `loading` (aucune requête), puis `viewerKey` → un seul `GET /api/recipes` au démarrage, un
  rechargement à chaque changement de lecteur (connexion, déconnexion, `markSignedOut`), aucun si
  la session relue désigne le même lecteur. Coût assumé : le catalogue part après `get-session`
  (deux allers-retours en série au démarrage) au lieu d'une requête perdue.
- Liens croisés : `/connexion` → « Créer un compte » et `/inscription` → « Se connecter »
  reprennent `?returnUrl=<safeReturnUrl>` ; paramètre **omis** quand la valeur validée est `/`.

**`src/app/features/auth/require-session.guard.spec.ts`** (nouveau, 7 tests) — routes minimales
(`''`, `connexion`, `recettes/nouvelle` gardée) :

- `envoie un visiteur anonyme se connecter avec l’adresse demandée en retour` : `router.url` =
  `/connexion?returnUrl=%2Frecettes%2Fnouvelle`.
- `garde la query de l’adresse demandée dans le retour` : `returnUrl` lu = `/recettes/nouvelle?source=navbar&etape=2`.
- `construit le retour depuis l’adresse interne demandée, jamais depuis une valeur reçue` :
  `/recettes/nouvelle?returnUrl=https%3A%2F%2Fevil.example` → `returnUrl` = sérialisation de
  l'URL demandée, pas `https://evil.example`.
- `laisse passer un utilisateur connecté` (garde) : une seule arrivée, `/recettes/nouvelle`.
- `tant que la session est inconnue` : `attend sa résolution puis laisse passer un utilisateur
connecté` (pendant les gardes : `router.url` = `/`, aucune arrivée ; après : une seule arrivée
  `/recettes/nouvelle` — tue la redirection prématurée) ; `attend sa résolution puis envoie un
visiteur anonyme se connecter` (aucune arrivée avant, une seule ensuite) ; `envoie se connecter
quand la session ne peut pas être lue` (503).

**`src/app/features/auth/require-anonymous.guard.spec.ts`** (nouveau, 8 tests) :
`laisse un visiteur anonyme ouvrir l’écran avec son retour` (garde) ; `renvoie un utilisateur
connecté vers son intention validée %s` (×5 : sans retour → `/`, retour interne →
`/recettes/nouvelle`, `https://evil.example`, `//evil.example`, `/\evil.example` → `/` ; une seule
arrivée) ; `attend la session inconnue avant de renvoyer un utilisateur connecté` ; `attend la
session inconnue avant d’ouvrir l’écran à un visiteur anonyme`.

**`src/app/core/services/recipe.service.spec.ts`** (+7, « le catalogue suit le lecteur ») :
`attend de connaître le lecteur avant de charger le catalogue` (aucune `GET` avant `get-session`,
puis le catalogue servi) ; `ne charge le catalogue qu’une fois au démarrage pour un lecteur %s`
(×2, garde : anonyme, connecté) ; `recharge le catalogue pour l’utilisateur qui vient de se
connecter` (`refresh()` → `GET` → `[['recette-ana', true]]`) ; `recharge le catalogue en visiteur
après la déconnexion` et `… quand la session se révèle expirée` (`markSignedOut`) → démo en
`canEdit: false` ; `ne recharge pas le catalogue quand la session relue est celle du même lecteur`
(garde).

**`src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts`** (nouveau, 2 tests) :
`ne propose pas de supprimer une recette que le lecteur ne peut pas modifier` ; `propose de
supprimer une recette que le lecteur peut modifier` (garde).

**`src/app/components/navbar/navbar.spec.ts`** (+3) : `propose « Créer Recette » comme lien vers la
fenêtre d’ajout %s` (anonyme, connecté : rôle `link`, `href` = `/recettes/nouvelle`).
`garde le nom accessible « Créer Recette » quand les utilitaires sans préfixe s’appliquent` :
jsdom ne charge pas Tailwind ; le test injecte dans `document.head` les deux utilitaires de base
(sans préfixe, donc actifs sous `sm` en mobile-first) qui décident du nom accessible —
`.hidden { display: none }` et `.sr-only` (masquage visuel, pas `display: none`) — puis exige
`getByRole('link', { name: 'Créer Recette' })` avec `href` = `/recettes/nouvelle`. Le calcul du
nom (dom-accessibility-api) exclut un descendant `display: none` : `hidden sm:inline` donne un nom
vide, `sr-only sm:not-sr-only` (ou un `aria-label`) le garde. Les règles `@media` ne sont pas
injectées (jsdom ne les évalue pas). Discrimination vérifiée sur navbar jetable (restaurée, md5
`609ac1adcb1d5648cf529b1fc8c5952c` identique) : lien + `hidden sm:inline` → rouge « Unable to find
… name "Créer Recette" » ; lien + `sr-only sm:not-sr-only` → 11 / 11 verts.

**`src/app/features/recipes/ui/catalog-page.spec.ts`** (+1) : `propose d’enregistrer une recette
par un lien vers la fenêtre d’ajout` (recherche sans résultat → lien, `href` exact).

**`src/app/features/auth/ui/sign-in-page.spec.ts`** (+5) et **`sign-up-page.spec.ts`** (+5) :
`le lien « Créer un compte » / « Se connecter » reprend %s validé` (×4 : retour interne → avec
`returnUrl`, aucun / externe / protocol-relative → `href` sans paramètre) ; `mène à l’inscription
/ à la connexion en gardant l’intention initiale` (clic → `router.url` exact).

**`src/app/app.spec.ts`** (+17, routes réelles) :

- `fenêtre d’ajout pilotée par la route` : `envoie un visiteur anonyme se connecter avant d’ouvrir
la fenêtre d’ajout` (URL de connexion, `h1` « Connexion », pas de dialogue) ; `ouvre la fenêtre
d’ajout par-dessus le catalogue pour un utilisateur connecté` (`aria-modal="true"`, `h1` du
  catalogue toujours dans `main`) ; `place le focus dans la fenêtre d’ajout à son ouverture` ;
  `revient au catalogue quand on ferme la fenêtre d’ajout par %s` (×3 : « Fermer », « Annuler »,
  Échap → `/`, dialogue parti, catalogue présent) ; `rend le focus à « Créer Recette » quand la
fenêtre ouverte depuis la barre se ferme` ; `ne présente aucune violation WCAG 2.2 AA détectable
par axe sur /recettes/nouvelle`.
- `un visiteur qui veut ajouter une recette` : `se connecte puis arrive sur la fenêtre d’ajout,
catalogue rechargé pour lui` (clic « Créer Recette » → `/connexion?returnUrl=…` → email + mot de
  passe → `get-session` authentifiée → `/recettes/nouvelle`, **une** `GET /api/recipes` de
  rechargement, dialogue ouvert, focus dedans).
- `écrans d’authentification pour un utilisateur connecté` : `ramène un utilisateur connecté de %s
au catalogue` (×3) ; `renvoie un utilisateur connecté de %s vers l’intention validée %s` (×4) ;
  `laisse un utilisateur connecté ouvrir un lien de réinitialisation` (garde).

**Adaptations de tests existants (même RED)** :

- `app.spec.ts` « écritures refusées depuis la fenêtre d’ajout » (3 tests) : l'ouverture passe de
  `RecipeService.openAddModal()` (retiré) à `startAppAt('/recettes/nouvelle', aSessionBody())` ;
  dans le test d'import refusé en 401, le `whenStable()` devient `settle()` (répond au rechargement
  du catalogue déclenché par `markSignedOut`). Assertions inchangées. Ces 3 tests sont **rouges
  jusqu'au GREEN** (route absente → « Tarte aux poireaux & lardons (Marmiton) » introuvable) :
  changement de contrat d'ouverture, pas régression.
- `app.spec.ts` `startAppAt(url, sessionBody = null)` : la session est répondue (`answerSession`)
  **avant** la navigation (les gardes l'attendent : naviguer d'abord bloquerait) ; renvoie aussi
  `settle()` (répond aux `GET /api/recipes` en attente puis `whenStable`). Test du logo : session
  répondue avant le catalogue.
- `navbar.spec.ts` `renderNavbar` : plus de réponse au catalogue avant la session ;
  `answerSession` répond à la session, puis au catalogue, puis `whenStable` ; `answerCatalogue()`
  ajouté avant le `whenStable()` de `rend le focus au lien « Se connecter »…` (rechargement après
  déconnexion).
- `recipe.service.spec.ts` (`startService`, `startWithoutCatalogue`) et `catalog-page.spec.ts`
  (`openCatalog`) : `tick` + `match(GET_SESSION)` remplacés par `answerSession(httpMock, null)`.

Adaptation mécanique : `app.spec.ts`, `navbar.spec.ts`, `recipe.service.spec.ts`,
`catalog-page.spec.ts` — 9 sites repointés, aucune valeur attendue modifiée.

Sweep (`openAddModal`, `closeAddModal`, `isAddModalOpen`, `Créer Recette`, `recettes/nouvelle`,
`/api/recipes`, `GET_SESSION`, `RecipeService` dans `src/**/*.spec.ts` + harnais `testing/`) :
seuls les fichiers ci-dessus encodaient l'ancien contrat ou un chargement du catalogue avant la
session ; `auth-page.harness.ts` (`openAuthPage`) répond déjà à la session avant de naviguer et
garde sa route `recettes/nouvelle` de remplacement ; `session-expired.interceptor.spec.ts`
n'instancie pas `RecipeService`. Serveur non concerné (341 / 341).

**Contrôle sur implémentation jetable** (retirée ensuite ; copies dans un répertoire neuf du
scratchpad, restauration `command cp -f`, md5 `recipe.service.ts` =
`43291c5128e05b9048ce7ec252410eaa`, `app.routes.ts` = `324dd41d4c4c7a18d60dbd66f96f0007`
identiques après restauration) : gardes réels (`toObservable(state)` filtré hors `loading`) →
**15 / 15** verts ; `RecipeService` avec `params` sur la session → `recipe.service.spec`,
`navbar.spec`, `catalog-page.spec`, `session-expired.interceptor.spec` verts hormis les tests
d'UI non implémentés ; routes gardées → tous les tests « écrans d’authentification pour un
utilisateur connecté » et les 7 écrans du shell (landmarks, axe) verts, aucun timeout.

RED confirmé via la commande test du profil le 2026-11-07 14:57 (`pnpm ng cache clean`
préalable) : `pnpm format:check` vert ; `tsc -p tsconfig.app.json` et `-p tsconfig.server.json`
verts ; `tsc -p tsconfig.spec.json` rouge sur le seul scaffold dû au GREEN (2 `TS2307` :
`./require-session.guard`, `./require-anonymous.guard`) ; `DATABASE_URL= pnpm test:server` →
341 / 341. Le builder compile tous les specs ensemble : preuve comportementale sur un squelette
jetable (deux gardes `() => true`), retiré ensuite (`git status` : specs et harnais seulement) :
`pnpm typecheck` vert, `pnpm lint` vert, **45 failed / 428 total** — 383 passed = 370 de base
(373 − les 3 tests de la fenêtre d'ajout ouverts par la route) + 13 gardes ; les 45 échecs sont
tous des assertions comportementales (`AssertionError` sur `router.url`, les arrivées, le focus,
la liste servie ; `TestingLibraryElementError` : lien « Créer Recette » (dont sous `sm`), lien « + Enregistrer
cette recette », dialogue « RECETTEFLIX STUDIO », bouton Marmiton introuvables ; « Supprimer
cette recette » présent ; `HttpTestingController` : `GET /api/recipes` absente au rechargement
×3, présente avant la session ×1) — aucune erreur de harnais, aucun timeout.

#### Compléments après GREEN

Deux comportements livrés au GREEN sans test qui les fixe. Ajouts seuls dans `app.spec.ts`
(`App — fenêtre d’ajout pilotée par la route`, harnais `startAppAt`/`settle`) ; aucun test
existant modifié.

- `rend le focus au lien de l’état vide quand la fenêtre ouverte depuis ce lien se ferme` —
  `/` connecté, recherche `introuvable`, clic « + Enregistrer cette recette », Échap ;
  `router.url` `/`, fenêtre absente, `document.activeElement` = ce lien.
- `revient au catalogue quand on clique sur le fond de la fenêtre d’ajout` — clic sur le parent
  du dialogue ; `router.url` `/`, fenêtre absente.
- `garde la fenêtre d’ajout ouverte quand on clique dans son contenu` — clic sur le titre du
  dialogue ; `router.url` reste `/recettes/nouvelle`, même dialogue présent.

Hors couverture (accepté par la session principale) : piège à focus (remplacé par `<dialog>`
natif en phase UI), catalogue vide pendant le rechargement dû au changement de lecteur,
focus/Échap de la fenêtre de détail.

Verts d'emblée (comportement déjà livré) : discriminance prouvée par mutation temporaire de
`add-recipe-modal.ts` (copie dans un répertoire neuf du scratchpad, restauration
`command cp -f`, md5 `bd066402855857d92f26a958245cd3bf` avant et après chaque mutant),
`ng test --include src/app/app.spec.ts` :

| Mutant                                                    | Rouge                                                                                                                    | Nature                                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| M1 — `(click)="onBackdropClick($event)"` retiré           | 1 failed / 50 total : clic sur le fond                                                                                   | `AssertionError` `'/recettes/nouvelle'` ≠ `'/'`                                   |
| M2 — garde `event.target !== event.currentTarget` retirée | 4 failed / 50 total : clic dans le contenu + 3 tests « écritures refusées » (le clic sur l'échantillon ferme la fenêtre) | `AssertionError` `'/'` ≠ `'/recettes/nouvelle'` ; `TestingLibraryElementError` ×3 |
| M3 — focus toujours rendu au lien « Créer Recette »       | 1 failed / 50 total : focus de l'état vide                                                                               | `AssertionError` lien « Créer Recette » ≠ lien de l'état vide                     |

### Tranche 13 — « Ma Liste » suit le compte, sans perte à la connexion

Harnais : vrais `SessionStore`/`HttpAuthGateway`, `RecipeService`/`HttpRecipeGateway`,
`NotificationStore`, `sessionExpiredInterceptor` (branché par `withInterceptors` dans les specs du
store et du catalogue) ; frontières doublées : HTTP (`HttpTestingController`) et stockage navigateur
(`localStorage` réel de jsdom, semé **avant** le démarrage ; espions `Storage.prototype` seulement
pour le stockage inaccessible). Zoneless : `vi.waitFor` sur la requête attendue
(`expectOne`) ou sur l'état quand l'issue dépend d'une continuation de promesse ; `whenStable()`
seulement quand aucune requête n'est en attente. Nouveau fichier partagé
`features/favorites/testing/favorites-http.ts` : clé locale, correspondances HTTP
(`ACCOUNT_FAVORITES`, `MERGE_FAVORITES`, `addFavorite(id)`, `removeFavorite(id)`),
`FAVORITE_WRITE_FAILURES` (`WRITE_FAILURES` hors 401, + 404), `MERGE_FAILED_MESSAGE`,
`favoriteButtonName(title)`, `storedFavoriteIds()`, `answerAccountFavorites(httpMock, ids)` (répond à
toute `GET /api/me/favorites` en attente ; sans effet quand il n'y en a pas). Builders : `aRecipe`,
`aSessionBody`.

**Hypothèses d'API (scaffold dû au GREEN)** :

- `features/favorites/domain/favorite-ids.ts` (pur) : `mergeIds(first, second): ReadonlySet<string>`
  (union, ordre de première apparition), `toggleId(ids, id): ReadonlySet<string>` (ajout en fin /
  retrait, nouvelle instance), `parseFavoriteIds(raw: string | null): ReadonlySet<string>` (JSON +
  schéma d'ids 1..128 car. ; tout ou rien : un seul élément invalide ⇒ liste vide).
- `features/favorites/domain/favorites.gateway.ts` : port abstrait `FavoritesGateway` — `list():
Observable<readonly string[]>`, `add(id): Observable<void>`, `remove(id): Observable<void>`,
  `merge(ids: readonly string[]): Observable<readonly string[]>`.
- `features/favorites/infra/http-favorites.gateway.ts` : `HttpFavoritesGateway` (`GET
/api/me/favorites`, `PUT`/`DELETE /api/me/favorites/<encodeURIComponent(id)>`, `POST
/api/me/favorites/merge { recipeIds }`) ; `{ recipeIds }` validé par Zod (rejet `ZodError`).
- `features/favorites/infra/local-favorites.storage.ts` : `LocalFavoritesStorage` (`providedIn:
'root'`) — `read()`, `write(ids)`, `clear()` sur `recetteflix_favorites_v1` ; stockage inaccessible
  ⇒ lecture vide, écriture sans exception.
- `features/favorites/favorites.store.ts` : `FavoritesStore` (`providedIn: 'root'`) — `ids:
Signal<ReadonlySet<string>>`, `has(id)`, `toggle(id): Promise<void>` (ne rejette jamais). Lecteur
  inconnu (`loading`) : aucune requête. Visiteur : liste locale, bascule écrite en local, aucune
  requête. Lecteur connecté (au démarrage ou à la transition) : local non vide ⇒ **un** `merge`
  (clé vidée **après** succès, liste = réponse) ; local vide/corrompu ⇒ **une** `GET` ; échec du
  merge ⇒ clé intacte, `notify('error', MERGE_FAILED_MESSAGE)`, aucune relance. Connecté : bascule
  optimiste puis `PUT`/`DELETE` ; échec ⇒ annulation **de cette seule recette** + message d'écriture
  (mêmes textes que T11, 404 « La recette demandée est introuvable. ») ; 401 ⇒ l'intercepteur repasse
  en visiteur, liste = favoris locaux (les favoris du compte ne sont jamais écrits en local).
  Déconnexion ⇒ liste locale (vide après une fusion réussie).
- **Double clic (choix `qa`, à valider)** : tant qu'une écriture sur une recette est en cours, une
  nouvelle bascule de **cette** recette est ignorée (aucune requête, affichage inchangé) ; les autres
  recettes restent basculables en parallèle. Raison : un `PUT` et un `DELETE` concurrents sur la même
  ressource peuvent être traités dans le désordre par le serveur (affichage ≠ compte), et
  l'annulation n'a de cible bien définie que s'il n'y a qu'une écriture en vol par recette.
- `app.config.ts` : `{ provide: FavoritesGateway, useClass: HttpFavoritesGateway }`.
- `RecipeService` : `favoriteRecipes`, catégorie « Ma Liste » et `heroRecipe` lisent
  `FavoritesStore.ids()` ; `heroRecipe` = favori avec bannière, sinon première recette avec bannière,
  sinon première, sinon `null`. `isFavorite`/`toggleFavorite` et la lecture locale du service
  disparaissent.
- Boutons favori du héros, des rangées et du détail : `FavoritesStore.has`/`toggle` ; nom accessible
  **stable** `Ma liste : <titre>` (**proposition `qa`**, libellé à valider ; distingue les cartes
  d'une rangée) et `aria-pressed` `true`/`false` lié au même état.
- `MERGE_FAILED_MESSAGE` (proposition `qa`) : « Vos favoris de cet appareil n’ont pas pu être ajoutés
  à votre compte. Ils restent enregistrés sur cet appareil. »

**`src/app/features/favorites/domain/favorite-ids.spec.ts`** (nouveau, 23 tests)

- `mergeIds` : `réunit $first et $second sans doublon, dans l’ordre de première apparition` (×5) ;
  `laisse intactes les deux listes reçues`.
- `toggleId` : `ajoute en fin de liste une recette absente` ; `retire une recette présente` ;
  `revient à $ids après deux bascules de $id` (×4) ; `laisse intacte la liste reçue` (nouvelle
  instance).
- `parseFavoriteIds` : `lit les recettes enregistrées, sans doublon` ; `ne retient aucune recette
pour $label` (×9 : `null`, vide, JSON illisible, objet, chaîne, `null` JSON, élément numérique,
  élément objet, identifiant vide).

**`src/app/features/favorites/infra/local-favorites.storage.spec.ts`** (nouveau, 5 tests) :
`relit les recettes qu’il a enregistrées` ; `ne retient aucune recette quand la valeur enregistrée
est corrompue` ; `efface la clé des favoris sans toucher aux autres données de l’appareil` ; `ne
retient aucune recette quand le stockage est inaccessible` ; `n’interrompt pas l’application quand le
stockage refuse l’écriture`.

**`src/app/features/favorites/infra/http-favorites.gateway.spec.ts`** (nouveau, 7 tests) : liste
servie ; liste non conforme → `ZodError` ; ajout `PUT` ; retrait `DELETE` ; `encode l’identifiant de
la recette dans l’adresse` (`../recipes/r 1` → `..%2Frecipes%2Fr%201`) ; merge (corps `{ recipeIds:
['tatin', 'curry'] }`, renvoie l'union servie) ; union non conforme → `ZodError`.

**`src/app/features/favorites/favorites.store.spec.ts`** (nouveau, 43 tests)

- Visiteur : `ne demande pas les favoris du compte tant que le lecteur est inconnu` (garde) ;
  `retrouve les favoris enregistrés sur l’appareil, sans appel au serveur` ; `enregistre sur
l’appareil la recette ajoutée, sans appel au serveur` (clé = `["tatin"]`, `verify()`) ; `retire de
l’appareil une recette déjà favorite…` ; `part d’une liste vide quand l’appareil contient $label`
  (×3).
- Connexion avec local `["tatin","curry"]` : `fusionne une seule fois les favoris de l’appareil et
adopte la liste du compte` (corps exact, clé **intacte pendant** la requête, liste = réponse, clé
  supprimée après, aucune seconde `merge` ni `GET`) ; `garde les favoris de l’appareil et annonce
l’échec de la fusion ($label)` (×7 `WRITE_FAILURES` : message exact, clé intacte, aucune relance) ;
  `lit les favoris du compte sans fusion quand l’appareil contient $label` (×3 : aucune clé, `[]`,
  valeur corrompue).
- Démarrage avec une session ouverte : `lit une seule fois les favoris du compte quand l’appareil
n’en a pas` ; `fusionne une seule fois, sans autre lecture, quand l’appareil a des favoris`
  (`verify()` après stabilité).
- Connecté : `ajoute la recette au compte et l’affiche sans attendre la réponse` ; `retire la recette
du compte et l’efface sans attendre la réponse` ; `annule l’ajout affiché et annonce le refus
($label)` et `annule le retrait affiché…` (×7 chacun : 403, 429 ±`Retry-After`, 500, 503, réseau, 404) ; `repasse en visiteur sans recopier les favoris du compte quand la session a expiré` (401 →
  message de session expirée, `anonymous`, liste vide, clé absente) ; `n’envoie qu’une écriture quand
la même recette est basculée deux fois avant la réponse` ; `accepte une nouvelle bascule de la recette
une fois l’écriture terminée` ; `n’annule que la recette refusée quand deux bascules se croisent`.
- Déconnexion : `vide la liste sans recopier les favoris du compte sur l’appareil` ; `garde sur
l’appareil, sans appel au serveur, les bascules faites après la déconnexion`.
- `est branché dans la configuration de l’application` (`appConfig.providers`).

**`src/app/core/services/recipe.service.spec.ts`** (+8, « « Ma Liste » et recette mise en avant ») :
`met en avant $cas` (×4 : favori avec bannière même s'il vient après ; première avec bannière quand
aucun favori n'en a ; première avec bannière sans favori ; première quand aucune n'a de bannière) ;
`ne met rien en avant quand le catalogue est vide` ; `montre dans « Ma Liste » la recette que le
visiteur vient d’ajouter` et `retire de « Ma Liste » la recette que le visiteur enlève`
(`favoriteRecipes()` et `filteredRecipes()` sous « Ma Liste ») ; `remplit « Ma Liste » avec les
favoris du compte après la connexion`.

**`src/app/features/recipes/ui/catalog-page.spec.ts`** (+4, « boutons « Ma liste » ») : `ajoute la
recette du héros à « Ma Liste » et toutes ses cartes l’indiquent` (`aria-pressed` de chaque bouton
`Ma liste : Tarte Tatin`, rangée « Ma Liste » apparue, clé locale, aucune requête) ; `retire la
recette de « Ma Liste » depuis une carte…` ; `montre les favoris du compte et annule l’ajout que le
serveur refuse` (pressé pendant la requête, dépressé après 500 partout, message, clé absente) ; `ne
présente aucune violation axe avec des favoris affichés` (garde).

**`src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts`** (+2) : `indique que la
recette est dans les favoris du compte` ; `retire la recette des favoris du compte, sous le même nom
accessible` (`DELETE`, `aria-pressed="false"`, `FavoritesStore.has` faux).

**Adaptations de tests existants (même RED)** — une session connectée déclenche désormais
`GET /api/me/favorites` (état seedé dont la sémantique change), et `FavoritesStore` exige le port :

- Fournisseur `{ provide: FavoritesGateway, useClass: HttpFavoritesGateway }` ajouté :
  `app.spec.ts` (2), `navbar.spec.ts`, `recipe-detail-modal.spec.ts`, `catalog-page.spec.ts`,
  `recipe.service.spec.ts` (4), `auth-page.harness.ts`.
- Réponse aux favoris du compte (`answerAccountFavorites`) avant `whenStable()` : `app.spec.ts`
  (`answerCatalogue` de `startAppAt`, devenu `async`), `navbar.spec.ts` (`answerCatalogue`, devenu
  `async`, 2 appels), `recipe-detail-modal.spec.ts` (`openDetailOf`, qui prend la liste du compte en
  option et renvoie `{ view, httpMock, fixture }`), `recipe.service.spec.ts` (`startAs`, `attend de
connaître le lecteur…`, `recharge le catalogue pour l’utilisateur qui vient de se connecter`),
  `catalog-page.spec.ts` (`openCatalog` : session et liste du compte en option, intercepteur branché,
  renvoie aussi `httpMock`).
- Remplacés, sans test existant à adapter : `RecipeService.isFavorite`/`toggleFavorite` et la
  lecture locale du service n'étaient exercés par aucun spec ; l'ancienne règle du héros (favori avec
  bannière, sinon **première** recette) n'était épinglée par aucun test (« devrait calculer le hero
  recipe » n'asserte que la non-nullité, inchangé).

Adaptation mécanique : `app.spec.ts`, `navbar.spec.ts`, `recipe-detail-modal.spec.ts`,
`recipe.service.spec.ts`, `catalog-page.spec.ts`, `auth-page.harness.ts` — sites listés ci-dessus repointés, aucune
valeur attendue modifiée.

Sweep (`recetteflix_favorites_v1`, `isFavorite`, `toggleFavorite`, `favoriteRecipes`, `heroRecipe`,
`Ma Liste`, `/api/me/favorites`, `aSessionBody`/`aSignInResponse`, `RecipeService`,
`configureTestingModule`/`render(` dans `src/**/*.spec.ts` + `testing/`) : `recipe.model.spec.ts`
(`isFavorite` éliminé par le schéma) et `session-expired.interceptor.spec.ts` (`PUT
/api/me/favorites/r-1` par `HttpClient` brut) restent valides sans changement ; les specs de gardes,
de session, de gateways et de profil n'instancient ni `RecipeService` ni les composants favoris.
Serveur non concerné (341 / 341).

**Contrôle sur implémentation jetable** (copies des 6 fichiers applicatifs touchés dans un répertoire
neuf du scratchpad, restauration `command cp -f`, md5 identiques après restauration :
`recipe.service.ts` `99c9ca9ab52a1a2044faa0c008bb3809`, `hero-banner.ts`
`596175e5ff650b4a5daab46dfa1b364a`, `row-slider.ts` `8cb700a181062a4d6f3d6b03fcbea993`,
`recipe-detail-modal.ts` `7c3da4d2bbccee31940f42a55a45d9e1`, `app.config.ts`
`4560cb5bac8ddf782d64b9c1ecc90a5b`, `favorite.model.ts` `b9a4fbae96b0341f1579872dd79f949b`) :
store, gateway, stockage et fonctions pures réels, service et boutons branchés → `pnpm test`
**523 / 523** verts, aucun timeout (harnais adaptés valides). Mutants sur ce store jetable, runner
ciblé : verrou par recette retiré → `n’envoie qu’une écriture…` rouge (`AssertionError` : `DELETE`
concurrent présent) ; annulation par restauration de l'instantané → `n’annule que la recette
refusée…` rouge ; md5 du store jetable identique après chaque restauration.

Non couvert (à arbitrer) : l'affichage pendant et après un échec de fusion (liste du compte inconnue)
n'est pas fixé ; bascule pendant le chargement initial des favoris du compte ; nom accessible et
`aria-pressed` contrôlés par requête, pas par lecteur d'écran réel.

RED confirmé via la commande test du profil le 2026-11-07 15:39 (`pnpm ng cache clean` préalable) :
`pnpm format:check` vert ; `tsc -p tsconfig.server.json` vert ; `tsc -p tsconfig.app.json` et
`-p tsconfig.spec.json` rouges sur le seul scaffold dû au GREEN (`TS2307` sur
`features/favorites/{favorites.store, domain/favorite-ids, domain/favorites.gateway,
infra/http-favorites.gateway, infra/local-favorites.storage}` — dont 2 dans
`auth-page.harness.ts`, compilé par l'app-tsconfig —, `TS18046`/`TS2571` qui en découlent) ;
`DATABASE_URL= pnpm test:server` → 341 / 341. Le builder compile tous les specs ensemble : preuve
comportementale sur un squelette jetable (port et classes inertes : gateway `NEVER`, stockage vide,
store sans effet, fonctions pures fausses), retiré ensuite (`git status` : specs et `testing/`
seulement) : `pnpm typecheck` vert, `pnpm lint` sans erreur hors squelette,
**74 failed / 523 total** — 449 passed = les 431 de base + 18 gardes ; les 74 échecs sont tous dans les tests neufs et
tous des assertions comportementales (`AssertionError` sur les ids, la clé locale, la notification,
le héros ; `TestingLibraryElementError` : boutons « Ma liste : … » introuvables ;
`HttpTestingController` : `GET /api/me/favorites`, `POST /merge`, `PUT`/`DELETE` attendues absentes)
— aucune erreur de harnais, aucun rejet non géré, aucun timeout.

#### Compléments après GREEN

Comportements livrés au GREEN sans test qui les fixe, puis deux défauts arbitrés par la session
principale et repassés en RED. Tout se passe dans `favorites.store.spec.ts` (harnais
`startStore`/`signInLater`/`settle` existant, 44 → 61 tests) ; aucun test antérieur aux compléments
modifié.

**Verts d'emblée (comportement livré, fixé)**

- `réponse arrivée après un changement de lecteur` :
  `n’affiche pas les favoris du compte reçus après la déconnexion` (`GET` en attente, déconnexion,
  réponse `['risotto']` ensuite → liste `[]`, clé absente) ; `n’affiche pas les favoris d’un compte
précédent reçus après ceux du compte courant` (`GET` de `user-ana` en attente, session rafraîchie
  en `user-bob`, `GET` de Bob servi `['curry']`, puis celui d'Ana `['risotto']` → liste `['curry']`) ;
  `n’affiche pas l’union reçue après la déconnexion mais vide la clé de l’appareil fusionnée`
  (appareil `["tatin"]`, `merge` en attente, déconnexion, union servie → clé absente, liste
  `['tatin']`).
- `lecture des favoris du compte` : `annonce l’échec de la lecture sans la relancer ($label)` (×5 :
  429 ±`Retry-After`, 500, 503, réseau — message exact dans `NotificationStore.current()`, liste
  `[]`, clé absente, aucune seconde `GET`) ; `garde la recette basculée pendant la lecture quand
celle-ci échoue` (liste `['tatin']`, message 5xx).
- `favoris de l’appareil pendant la fusion` : `montre les favoris de l’appareil pendant puis après
la fusion refusée à la connexion` (transition visiteur → connecté : `['curry', 'tatin']` pendant
  la requête et après le 500, message de fusion).
- `lecteur encore inconnu` : `ignore une bascule tant que la session n’est pas connue` (liste `[]`,
  aucune `PUT`, clé absente, seule `GET /api/auth/get-session` ouverte).

Discriminance prouvée par mutation temporaire de `favorites.store.ts` (copie dans un répertoire neuf
du scratchpad, restauration `command cp -f`, md5 `1fc980c8ca5561f62706133d593e6503` avant et après
chaque mutant), `ng test --include favorites.store.spec.ts` sur la suite à 56 tests ; tous les
échecs sont des assertions :

| Mutant                                                  | Rouge                                                                      | Nature                                               |
| ------------------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------- |
| M1 — réponse `GET` appliquée sans vérifier le lecteur   | 2 failed / 56 total : déconnexion, compte précédent                        | `AssertionError` `['risotto']` ≠ `[]` / `['curry']`  |
| M2 — union `merge` appliquée sans vérifier le lecteur   | 1 failed / 56 total : union après déconnexion                              | `AssertionError` `['risotto','tatin']` ≠ `['tatin']` |
| M3 — clé vidée seulement si le lecteur n'a pas changé   | 1 failed / 56 total : union après déconnexion                              | `AssertionError` `'["tatin"]'` ≠ `null`              |
| M4 — échec du `GET` avalé sans message                  | 6 failed / 56 total : échec de lecture ×5, bascule pendant lecture échouée | `AssertionError` `null` ≠ notification               |
| M5 — échec du `GET` vide la liste                       | 1 failed / 56 total : bascule pendant lecture échouée                      | `AssertionError` `[]` ≠ `['tatin']`                  |
| M6 — garde `viewer === null` retirée de `toggle`        | 1 failed / 56 total : bascule en `loading`                                 | `AssertionError` `['tatin']` ≠ `[]`                  |
| M11 — `loading` traité comme visiteur (écriture locale) | 1 failed / 56 total : bascule en `loading`                                 | `AssertionError` `['tatin']` ≠ `[]`                  |
| M9 — échec de fusion vide la liste                      | 1 failed / 56 total : fusion refusée à la connexion                        | `AssertionError` `[]` ≠ `['curry','tatin']`          |
| M10 — liste vidée avant la fusion                       | 1 failed / 56 total : fusion refusée à la connexion                        | `AssertionError` `[]` ≠ `['curry','tatin']`          |

Les mutants M7/M8 (réponse fusionnée à l'affichage au lieu de le remplacer) visaient les deux tests
« remplace la liste » ; ces tests ont été révisés sous le nouveau contrat ci-dessous et M7/M8 n'ont
plus d'objet.

**RED — défauts arbitrés (contrat décidé par la session principale)**

- Bascules faites pendant la lecture ou la fusion initiale : la liste finale est la réponse du
  serveur **sur laquelle on rejoue** les bascules en vol ou acquittées après le départ de la
  requête. Changement de contrat (pas un relâchement) : les deux tests qui fixaient le remplacement
  pur sont réécrits, trois cas ajoutés.
  - `rejoue sur la liste servie l’ajout acquitté pendant la lecture` (révisé : `PUT curry` 204,
    `GET` → `['risotto']` ⇒ `['curry', 'risotto']`, `['curry']` pendant, `verify()`).
  - `rejoue sur la liste servie l’ajout encore en cours quand la lecture répond` (nouveau : `GET`
    servi pendant la `PUT` ⇒ `['curry', 'risotto']`, inchangé après le 204).
  - `rejoue sur la liste servie le retrait acquitté pendant la lecture` (nouveau : ajout puis
    retrait de `curry` acquittés, `GET` → `['curry', 'risotto']` ⇒ `['risotto']`).
  - `rejoue sur l’union servie l’ajout acquitté pendant la fusion` (révisé : démarrage, appareil
    `["tatin"]`, `PUT curry` 204, union `['risotto', 'tatin']` ⇒ `['curry', 'risotto', 'tatin']`).
  - `rejoue sur l’union servie le retrait acquitté pendant la fusion` (nouveau : connexion avec
    appareil `["tatin","curry"]`, `DELETE tatin` 204, union `['curry', 'risotto', 'tatin']` ⇒
    `['curry', 'risotto']`).
- Démarrage avec une session ouverte et des favoris sur l'appareil : la liste de l'appareil est
  affichée pendant la fusion, remplacée par l'union au succès, et reste affichée après un échec.
  - `montre au démarrage les favoris de l’appareil pendant la fusion puis l’union servie`
    (`['curry', 'tatin']` pendant, `['curry', 'risotto', 'tatin']` après).
  - `garde affichés au démarrage les favoris de l’appareil quand la fusion est refusée` (500 :
    message de fusion, liste `['curry', 'tatin']`, clé `['tatin', 'curry']`).

Retirés — fonction supprimée, pas un relâchement : `favorite-ids.spec.ts` perd le `describe
('mergeIds')` (6 tests : `réunit … sans doublon` ×5, `laisse intactes les deux listes reçues`) et
son import. Aucune référence dans `testing/`. `mergeIds` reste dans le code à ce stade (décision de
la session principale : il peut servir au rejeu) ; s'il est conservé, ses tests sont à rétablir.

Acceptés sans test :

- le son « pop » à la bascule ;
- après une déconnexion pendant une fusion qui réussit ensuite, la clé de l'appareil est vidée mais
  l'affichage garde la liste de l'appareil (`['tatin']`) — comportement marginal accepté tel que
  livré, fixé par le test `n’affiche pas l’union reçue après la déconnexion…` ;
- passage direct d'un compte A à un compte B dont la lecture échoue (A resterait affiché) :
  impossible dans l'application, `requireAnonymous` interdit la connexion sans déconnexion
  préalable.

RED confirmé via la commande test du profil le 2026-11-07 16:04 (`pnpm ng cache clean` préalable,
`favorites.store.ts` md5 `1fc980c8ca5561f62706133d593e6503`, `mergeIds` présent) :
`pnpm format:check`, `pnpm typecheck`, `pnpm lint` verts ; `pnpm test` → **7 failed / 535 total**
(528 passed, dont les 9 compléments verts ci-dessus) ; `DATABASE_URL= pnpm test:server` → 341 / 341.
Les 7 échecs sont les 7 tests RED listés, tous des `AssertionError` sur la liste affichée
(`['risotto']` ≠ `['curry','risotto']` ×2 ; `['curry','risotto']` ≠ `['risotto']` ;
`['risotto','tatin']` ≠ `['curry','risotto','tatin']` ; `['curry','risotto','tatin']` ≠
`['curry','risotto']` ; `[]` ≠ `['curry','tatin']` ×2, au démarrage pendant la fusion et après son
refus) — aucune erreur
de harnais, aucun timeout.

**Annulation après la réponse du compte** (2026-11-07, contrat posé par la session principale,
livré à la reprise sans test) : une bascule encore en vol qui échoue **après** l'application de la
réponse (`GET` ou fusion) ramène la recette à l'état du serveur — liste servie + journal rejoué —,
jamais à la valeur d'avant la réponse. `describe('bascule refusée après la réponse du compte')`,
5 tests ajoutés (61 → 66 dans le fichier), verts d'emblée ; aucun test existant modifié. Chaque
cas : réponse appliquée (attendue par `vi.waitFor`), puis écriture en 500 → message `Le service est
indisponible. Réessayez plus tard.` dans `NotificationStore.current()`, liste exacte, `verify()`.

- `garde l’ajout refusé que la lecture a montré déjà présent sur le compte` : `PUT curry` en vol,
  `GET` → `['curry', 'risotto']`, `PUT` 500 ⇒ `['curry', 'risotto']`.
- `retire l’ajout refusé que la lecture a montré absent du compte` : `PUT curry` en vol, `GET` →
  `['risotto']`, `PUT` 500 ⇒ `['risotto']`.
- `rétablit le retrait refusé que l’union servie a montré présent sur le compte` : connexion,
  appareil `["tatin","curry"]`, `DELETE tatin` en vol, union `['curry', 'risotto', 'tatin']`,
  `DELETE` 500 ⇒ `['curry', 'risotto', 'tatin']`.
- `laisse retiré le retrait refusé que l’union servie a montré absent du compte` : même départ,
  union `['curry', 'risotto']`, `DELETE` 500 ⇒ `['curry', 'risotto']`. Union qui omet un id de
  l'appareil : impossible avec le serveur actuel (la fusion insère les ids envoyés), gardée comme
  cas de contrat — c'est le seul retrait qui distingue la valeur recalée de celle capturée au clic.
- `rétablit le retrait refusé d’une recette ajoutée pendant la lecture` : `PUT curry` 204 puis
  `DELETE curry` en vol, `GET` → `['risotto']` (affiché `['risotto']`), `DELETE` 500 ⇒
  `['curry', 'risotto']` (l'ajout acquitté fait partie de l'état serveur).

Discriminance prouvée par mutation temporaire de `favorites.store.ts` (copie dans le répertoire neuf
`scratchpad/t13-rollback-mutants`, restauration `command cp -f`, md5
`0183ccc5c57360858dc36a79bde81bb6` avant et après chaque mutant), `ng test --include
favorites.store.spec.ts` sur la suite à 66 tests ; tous les échecs sont des `AssertionError` :

| Mutant                                                        | Rouge                                                                             | Nature                                                                                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| M12 — `rollbackTo` non recalé (valeur capturée au clic)       | 2 failed / 66 total : ajout présent sur le compte, retrait absent                 | `['risotto']` ≠ `['curry','risotto']` ; `['curry','risotto','tatin']` ≠ `['curry','risotto']`                                         |
| M13 — `rollbackTo` recalé sur la valeur optimiste             | 3 failed / 66 total : ajout absent, retrait présent, retrait après ajout acquitté | `['curry','risotto']` ≠ `['risotto']` ; `['curry','risotto']` ≠ `['curry','risotto','tatin']` ; `['risotto']` ≠ `['curry','risotto']` |
| M14 — `rollbackTo` recalé sur la liste servie sans le journal | 1 failed / 66 total : retrait après ajout acquitté                                | `['risotto']` ≠ `['curry','risotto']`                                                                                                 |

## Implémentation

### Tranche 1

- Écarts au plan : montage `/api/auth/*` posé directement dans `app.ts` (une ligne) — `auth/auth-routes.ts`
  naîtra en T2 avec les limiteurs ; `auth/session.ts` (`loadSession`) non créé (aucun test T1 ne
  l'exerce, consommé à partir de T2) ; `advanced.ipAddress` non posé (aucun test, Better Auth
  ne sert l'IP qu'au suivi de session tant que son limiteur est coupé).
- Retrait du jeton : appliqué à **toute** réponse JSON 2xx de `/api/auth/*` (`token` de premier
  niveau et `session.token`), pas seulement `get-session` / `sign-in/email`. Non couvert :
  `list-sessions` (tableau de sessions avec jetons), à traiter quand le front l'utilisera.
- Exigences d'env par **étage** (`stage !== 'local'`), plus seulement `NODE_ENV=production`.
- `index.ts` refuse de démarrer hors étage `local` tant que l'envoi réel d'emails (T6) n'existe
  pas : `DevLogEmailSender` écrirait des liens porteurs de jetons dans les journaux d'un étage
  déployé. Conséquence : l'API ne peut pas être déployée à partir de T1 avant T6.

### Tranche 2

- Écarts au plan : `requireUser(auth)` interroge `auth.getViewer` lui-même et ne pose pas encore
  `c.var.viewer` ; `loadSession` et le rétrécissement de type de `c.var.viewer` naîtront en T3,
  premier consommateur de l'identité (`decideWrite`, `ownerId`). Ordre sur chaque écriture :
  limiteur `write`/`import` → `requireUser` → validateurs.
- Buckets limités : seulement les trois chemins testés en T2 (`sign-in/email`, `sign-up/email` →
  `auth` 10/min partagé ; `send-verification-email` → `auth-email` 5/min). `sign-in/social`,
  `reset-password`, `sign-in/magic-link`, `request-password-reset` s'ajoutent avec leurs tranches
  (T5/T6), comme le prévoit le plan de test.
- CORS : le middleware `cors({ credentials: true })` n'est appelé que si `Origin` figure dans
  `allowedOrigins` ; une origine inconnue ne reçoit aucun en-tête `access-control-*` (un preflight
  inconnu tombe donc sur le 404 problem+json, sans en-tête CORS : le navigateur bloque).
- CSRF : `csrf({ origin: allowedOrigins })` sur `/api/*`, y compris `/api/auth/*` (Better Auth y
  garde sa propre vérification d'origine) ; le 403 passe par l'`onError` existant
  (`HTTPException` → problem+json `Requête refusée`).
- `server/index.ts` inchangé : `createApp` reçoit déjà `auth`, `clock`, `clientIp`.

### Tranche 3

- Écarts au plan : `requireUser(auth)` pose désormais `c.var.viewer` (typé utilisateur connecté,
  sans cast, via l'environnement Hono du middleware) ; `loadViewer(auth)` (nom retenu à la place de
  `loadSession`) le pose pour les lectures publiques, où le lecteur peut être anonyme. Pas de
  `assertNever` : le `switch` de `writeAsAuthor` (`app.ts`) est exhaustif au compilateur (type de
  retour `Promise<Response>` sans branche par défaut).
- `isFavorite` reste dans `RecipeContentSchema` jusqu'à T4 (retrait prévu avec les favoris par
  utilisateur) ; `PATCH /favorite` reste hors `decideWrite` et répond par la vue publique.
- `decideWrite` accepte un `Viewer` (anonyme → `forbidden`) et partage `isAuthor` avec
  `toRecipeView` : une seule définition de « est l'auteur ».
- `toRecipeView` passe par `RecipeSchema.parse` : le schéma public élimine `ownerId` et tout champ
  serveur à venir, au lieu d'un retrait de clé à la main.
- Ordre effectif sur `PUT` : limiteur → 401 → 400 (corps invalide) → 404 → 403. Un corps invalide
  sur la recette d'autrui répond 400, pas 403 (validateurs avant la lecture du store, ordre T2).
- Migration `0003_recipes_owner` (générée puis renommée, `_journal.json` aligné), relue :
  `ADD COLUMN owner_id text` nullable, FK `recipes_owner_id_users_id_fk` `ON DELETE cascade`,
  `CREATE INDEX recipes_owner_id_idx`. Additive ; l'index est créé sans `CONCURRENTLY` (verrou
  d'écriture bref sur `recipes`, table petite) — à rejouer sur une branche Neon jetable avant prod.
- Front : `RecipeContentSchema` + `RecipeSchema` (avec `canEdit`) ; `INITIAL_RECIPES` typé
  `RecipeContent`. Le repli localStorage du gateway (supprimé en T11) marque les recettes de démo
  `canEdit: false` et les recettes créées hors ligne `canEdit: true`, relues via
  `RecipeContentSchema` pour ne pas perdre celles stockées avant cette tranche.

### Tranche 4

- Écarts au plan : la route favoris utilise le paramètre `:id` (et `IdParamSchema` existant, 1..128
  car.) au lieu de `:recipeId` — même URL publique. `favorite.model.ts` n'exporte que
  `MergeFavoritesSchema` (seul consommateur aujourd'hui) ; `FavoriteIdsSchema` y reste privé et
  s'exportera avec le `LocalFavoritesStorage` / `HttpFavoritesGateway` de T13. `PATCH` retiré de
  `allowMethods` du CORS (plus aucune route ne l'emploie).
- `add` Drizzle : `INSERT … SELECT … FROM recipes WHERE id = $1 ON CONFLICT DO NOTHING`, puis
  lecture de la ligne : l'existence de la recette est vérifiée par l'insertion elle-même (pas de
  lecture préalable). `merge` : même insertion sur `id IN (…)` (dédoublonnage et ids inconnus
  traités par le `SELECT`), puis relecture de la liste. Aucune transaction (driver Neon HTTP).
- Store mémoire : ne reproduit **pas** la cascade à la suppression d'une recette (un id de recette
  supprimée reste listé en dev sans `DATABASE_URL`) ; aucun test ne l'exige, la cascade est couverte
  en PGlite. `index.ts` partage le même `RecipeStore` entre l'app et le store de favoris mémoire.
- Migration `0004_favorites` (générée par `pnpm db:generate --name favorites`, journal et
  snapshot formatés par Prettier), relue : `CREATE TABLE favorites` (PK
  `favorites_user_id_recipe_id_pk`), deux FK `ON DELETE cascade`, `CREATE INDEX
favorites_recipe_id_idx`. Purement additive : `recipes.is_favorite` intacte (colonne toujours
  déclarée dans `schema.ts`, plus lue ni écrite par le code ; contract en T14).
- Front, compilation seulement : `isFavorite` retiré de `RecipeContentSchema`/`Create`
  (`Update` en dérive) et des recettes de démonstration. `RecipeService` garde les favoris dans un
  signal privé `ReadonlySet` alimenté par `localStorage` (`recetteflix_favorites_v1`), exposé par
  `isFavorite(id)` aux trois composants ; il n'appelle plus `RecipeGateway.toggleFavorite` (route
  retirée). Conséquence assumée jusqu'à T13 : le favori front est local à l'appareil, plus
  synchronisé avec l'API. `RecipeGateway.toggleFavorite` et son implémentation HTTP restent
  (non appelés) pour que `import-recipe.use-case.spec.ts` compile sans modification — retrait en T11.
- Câblage de harnais (exception autorisée) : `server/testing/test-app.ts` et `buildAuthApp` de
  `server/auth/auth.spec.ts` passent `favorites: createInMemoryFavoriteStore(store)` sur le même
  `store` que l'app ; aucune assertion touchée.
- Hors périmètre, non corrigé : `UpdateRecipeSchema.partial()` applique encore les valeurs par
  défaut (`matchPercentage`, `tags`).

### Tranche 5

- Écarts au plan : aucun sur les fichiers ; `server/index.ts` crée un seul limiteur, partagé par
  `createApp` et `createAuth` (comme les harnais de test). La limite par adresse enveloppe
  l'`EmailSender` dans `createAuth` (`limitedPerAddress`) : les trois envois (vérification,
  réinitialisation, lien magique) passent par lui. Fenêtre fixe d'une heure alignée sur l'heure
  pleine (`windowStartOf`), clé `auth-email:<sha256 hex de l'adresse en minuscules, sans espaces>`.
  Au-delà du budget, l'envoi est ignoré sans erreur : Better Auth répond comme au cas nominal.
- `reset-password` rejoint le bucket `auth` (10/min/IP) ; `sign-in/magic-link` et
  `request-password-reset` rejoignent `auth-email` (5/min/IP). Constante de budget renommée
  `PASSWORD_ATTEMPTS_PER_MINUTE` (elle couvre désormais la réinitialisation).
- Pré-détournement : couvert par Better Auth (`revokeUnprovenAccountAccess`), aucun hook ajouté ;
  le test est vert sur la config standard.
- Réinitialisation : `sendResetPassword` envoie le lien Better Auth (`/api/auth/reset-password/<jeton>`),
  qui redirige vers `redirectTo?token=…` ; durée de vie par défaut (1 h) conservée. Le gabarit du
  lien magique annonce « 10 minutes » en dur : à aligner si `expiresIn` change.
- ADR-0001 amendé : l'expiration du lien magique est testée en simulant `Date` seule.

### Tranche 6

- Décision (session principale) : lien magique dont l'envoi échoue → 500 brut à corps vide de Better Auth, gardé tel quel (aucune fuite ; le front traite tout 5xx comme erreur générique).
- Décision (session principale) : réinitialisation/vérification dont l'envoi échoue → 200 nominal de Better Auth, risque accepté (pas d'oracle d'existence, erreur dans les journaux serveur) ; un envoi raté consomme un des 3 envois/heure de l'adresse.
- Décision (session principale) : extraction validée — `emailSenderFor(env, fetch)` (`server/auth/email.ts`) choisit l'expéditeur et refuse de démarrer sans fournisseur hors `local` ; `server/index.ts` a perdu sa garde d'étage.
- Décision (session principale) : clé Resend sans `EMAIL_FROM` en local → `parseEnv` lève.
- Décision (session principale) : `TRUST_PROXY=` vide vaut absence ; `.env.example` documente `BETTER_AUTH_*`, `GOOGLE_*`, `RESEND_API_KEY`, `EMAIL_FROM` (vides) et se charge tel quel en local.
- Écarts au plan : aucun sur les fichiers. Les deux paires (Google, Resend) suivent une même règle « complète ou absente » à tout étage : `EMAIL_FROM` seul en local lève aussi (symétrique du cas testé, non épinglé par un test). `DevLogEmailSender` n'est plus exporté (seul `emailSenderFor` le construit). `EMAIL_FROM` : regex `adresse | Nom <adresse>` sans caractère de contrôle, adresse validée par `z.email()`. `CreateAuthOptions.google` est typé `ServerEnv['google']` (aucun type exporté de plus).
- Hors périmètre, à suivre : l'appel Resend n'a pas de délai d'expiration (`AbortSignal.timeout`) — un Resend qui ne répond pas fait pendre la requête d'auth jusqu'au délai de la fonction Vercel ; non couvert par un test, donc non ajouté.

### Tranche 7

- Décision (session principale) : `get-session` en 5xx ou panne réseau au démarrage → `anonymous` + `error: 'unavailable'`.
- Décision (session principale) : l'erreur de session est exposée par le signal public `error` du store (pas d'`ErrorHandler`).
- Décision (session principale) : pas de `withCredentials` sur `HttpAuthGateway` (front et `/api` sur la même origine).
- Écarts au plan : aucun sur les fichiers. `GetSessionResponse` (`z.infer`) exporté par `session.model.ts` ; `SessionUser`, `SessionState`, `SessionError` restent privés au store (aucun consommateur hors du fichier). `HttpAuthGateway` en `@Injectable()` + `implements AuthGateway`, comme `HttpRecipeGateway` ; fourni par `useClass` dans `app.config.ts`. Chargement initial lancé au constructeur du store par une promesse (`firstValueFrom`) dont les deux issues sont traitées : aucune souscription conservée.
- Navbar, mise en page : l'ajout du contrôle de session dépassait la largeur disponible (bouton hors écran à 375 px et entre 768 et ~1 200 px). Corrections limitées à la navbar : sous `sm`, « Se connecter » / « Se déconnecter » deviennent des icônes dont le libellé reste le nom accessible (`sr-only sm:not-sr-only`), chevron décoratif du profil masqué, marge latérale `px-3`, écart `gap-2` ; à partir de `md`, la liste des catégories peut défiler horizontalement (`min-w-0 overflow-x-auto`) au lieu de pousser les actions hors écran ; le nom de l'utilisateur ne s'affiche qu'à partir de `xl`. Cibles de 28 × 28 px, anneau `:focus-visible` blanc de 2 px.
- À arbitrer (design) : la barre est saturée sur tablette (catégories tronquées et défilantes entre 768 et ~1 200 px). Le plan prévoit un « menu compte » ; les tests de la tranche exigent le bouton « Se déconnecter » directement dans la barre. Un menu compte regroupant nom, déconnexion et profil libérerait la place.
- Non couvert, non ajouté : après une déconnexion réussie, le bouton disparaît et le focus clavier retombe sur `body` (aucun test ne fixe sa destination ; candidat : le lien « Se connecter »).

### Tranche 8

- Décision (session principale) : après `sign-in/email`, la session est relue par `GET /api/auth/get-session` (`SessionStore.refresh()`) ; le corps de `sign-in` n'est pas lu.
- Décision (session principale) : le `callbackURL` du renvoi d'email est le `returnUrl` passé par `safeReturnUrl`.
- Décision (session principale) : libellés exacts du plan de test.
- Décision (session principale) : `row-slider.ts` corrigé hors liste de fichiers (violation axe `nested-interactive`).
- Carte du row-slider : plus de `div role="button"`. Le contrôle principal est un `<button>` portant le titre (nom accessible = titre visible), étendu à toute la carte par un `::after` absolu ; favori et « Cuisiner » sont des boutons frères au-dessus (`z-10`). Clic, Entrée et Espace ouvrent le détail nativement ; les `stopPropagation` (et les méthodes `onFavoriteClick`/`onCookClick` qui ne servaient qu'à eux) sont retirés : plus aucun ancêtre cliquable.
- Erreur d'authentification dans un signal local `failure` plutôt que comme erreur de soumission Signal Forms : une erreur de soumission rend le formulaire invalide jusqu'à la prochaine saisie (`submissionErrors` lié à la valeur) et bloquerait la nouvelle tentative sans modification exigée par le test « permet une nouvelle tentative ». Le refus n'est d'ailleurs rattaché à aucun champ.
- Double soumission : garde native de `submit()` (refuse tant que `submitting()`). Le bouton n'est pas désactivé (un bouton focalisé qui devient `disabled` perd le focus) ; `aria-busy` pendant l'envoi.
- `role="status"` du renvoi rendu seulement quand il a un contenu (le test lit la première région trouvée) ; un échec du renvoi l'annonce aussi (« L’email n’a pas pu être renvoyé. Réessayez plus tard. », non couvert par un test).
- Connexion acceptée mais relecture de session sans utilisateur : message générique, pas de navigation (non couvert par un test).
- 429 sans `Retry-After` : « Trop de tentatives. Réessayez dans quelques instants. » (non couvert par un test).
- `auth-card.ts` non créé : un seul écran d'auth à ce stade, la page porte sa propre carte (à extraire en T9 au 2ᵉ écran).
- `serverErrorMessage` de `http-recipe.gateway.ts` non repris par `toAppError` : `detail` non exigé dans cette tranche.
- `toAppError` : code Better Auth et erreurs de champ lus par Zod (`safeParse`) ; `Retry-After` accepté seulement en entier positif (format date HTTP → `null`).
- `AuthGateway` : `signInWithEmail`, `sendVerificationEmail` (corps reconstruits champ par champ, aucune clé en trop transmise). `EmailCredentials`/`VerificationEmailRequest` en `interface` : le lint (`consistent-type-definitions`) l'impose malgré la forme `type` du profil.
- `domain/auth-error-message.ts` importe `AppError` en `import type` depuis `core/http` : aucune dépendance Angular à l'exécution, mais le type vit dans un fichier qui importe `@angular/common/http`.
- Navbar : focus sur « Se connecter » après une déconnexion réussie par `afterNextRender` (le lien n'existe qu'au rendu suivant).
- Shell : `App` réduit à navbar, `<main><router-outlet/></main>`, modales, footer ; le contenu de `<main>` déplacé dans `CatalogPage` (`export default`, import statique), commentaires HTML descriptifs retirés au passage.
- À arbitrer (non couvert, hors tranche) : sur `/connexion`, les onglets de catégorie et le logo de la navbar changent le filtre du catalogue sans naviguer vers `/` : ils ne font rien de visible. Une soumission vide ne déplace pas le focus vers le premier champ en erreur (erreurs reliées par `aria-describedby`, `aria-invalid`).

### Tranche 9

- Décision (session principale) : 422 `USER_ALREADY_EXISTS` (inscription) et 404 `USER_NOT_FOUND` (mot de passe oublié) affichent la confirmation normale — défense en profondeur contre l'énumération.
- Décision (session principale) : le message de succès sur `/connexion` après réinitialisation passe par l'état de navigation du router (`navigateByUrl('/connexion', { state: { passwordChanged: true } })`, lu par `Router.currentNavigation()` et validé par Zod) ; rien dans l'URL ni dans le stockage. Aucun test ne s'y opposait.
- Écarts au plan : `auth-card.ts` extrait (4 écrans), plus deux fichiers hors liste : `ui/auth-field.ts` (libellé + champ `[formField]` + message relié par `aria-describedby`, 9 champs sur 4 pages) et `ui/auth-form-rules.ts` (`emailAddress`, `newPassword`, `focusFirstInvalidField`, partagés par 2 à 4 pages). Les messages de validation sont portés par les validateurs (`{ message }`) et affichés par `AuthField` (première erreur du champ touché).
- `AuthCard` focalise son `h1` par `afterRenderEffect` à l'arrivée **et** à chaque changement de titre (« Créer un compte » → « Vérifiez votre boîte mail »). La `section` de la carte n'est plus nommée par `aria-labelledby` : son nom « Nouveau mot de passe » rendait `getByLabelText('Nouveau mot de passe')` ambigu (le champ porte le même libellé), et une région nommée en double du `h1` n'apportait rien sous un `main` unique.
- Focus sur le premier champ en erreur : `submission.onInvalid` de Signal Forms → `errorSummary()[0].fieldTree().focusBoundControl()` (ordre du modèle = ordre du DOM sur les 4 pages). Point ouvert de T8 sur `/connexion` fermé.
- `toAppError` : 422 rejoint 400 (`invalid`), et `invalid` / `not-found` gardent le `code` Better Auth (`app-error.ts`). Couvert par les tests des pages (422, 404 `USER_NOT_FOUND`, 400 `INVALID_TOKEN`) ; `http-problem.spec.ts` n'a pas de cas dédié.
- `authErrorMessage(error, action)` : `action` ∈ `sign-in | sign-up | send | update` choisit le message générique ; les messages 401 et 403 `EMAIL_NOT_VERIFIED` restent propres à la connexion (ailleurs : générique, non couvert par un test).
- Réinitialisation : jeton lu une fois dans `snapshot.queryParamMap` ; absent ou vide ⇒ écran « lien plus valide » (couvre `?error=INVALID_TOKEN`, que Better Auth envoie sans jeton). Jeton jamais stocké, jamais renvoyé dans l'URL de `/connexion`.
- Erreurs d'envoi dans un signal local `failure`, comme en T8 (nouvelle tentative possible sans modification).
- Non couvert, non ajouté : liens « Se connecter » / « Retour à la connexion » laissés visibles sur l'écran de confirmation ; attributs `autocomplete` (`name`, `email`, `new-password`, `current-password`) ; `returnUrl` non propagé par les liens entre `/connexion` et `/inscription` (l'inscription le lit si présent) ; un visiteur déjà connecté peut ouvrir ces écrans (aucune garde, hors tranche).

### Tranche 10

- Décision (session principale) : URL Google reçue validée par Zod dans `HttpAuthGateway.googleSignInUrl` (`https:` et hôte exactement `accounts.google.com`), sinon rejet et aucune navigation ; allowlist à élargir avec un futur fournisseur.
- Décision (session principale) : `errorCallbackURL: '/connexion'` pour le lien magique et Google ; il ne transporte pas le `returnUrl` (intention perdue après un lien expiré, accepté).
- Décision (session principale) : apostrophe typographique `’` dans les libellés, comme T8–T9.
- Écarts au plan : un fichier hors liste, `domain/sign-in-failure.ts` (type `SignInFailure` et `signInFailureMessage`, pur, sans Angular) : la page passait 250 lignes avec la correspondance échec → message. Pas de test unitaire dédié : couvert par les tests de la page.
- `BrowserLocation` : interface et `InjectionToken` de même nom ; la fabrique par défaut lit `DOCUMENT` à l'injection (pas de `window` au chargement du module) et appelle `document.location.assign`.
- `AuthGateway` : `requestMagicLink(MagicLinkRequest)` et `googleSignInUrl(SocialSignInRequest)` ; `errorCallbackURL` est passé par la page, `provider: 'google'` et `disableRedirect: true` sont fixés par la passerelle. Corps reconstruits champ par champ.
- Un seul emplacement d'erreur (`failure`, union `password | magic-link | google | return`) : chaque action vide l'alerte précédente, y compris celle du `?error=` ; jamais deux `role="alert"` à la fois. `?error=` lu une fois dans `snapshot.queryParamMap` ; seul `INVALID_TOKEN` choisit un message, la valeur reçue n'est jamais affichée, `error_description` jamais lu.
- Lien magique : le bouton marque « Email » touché et le valide seul (`markAsTouched`, `invalid`, `focusBoundControl`) ; le mot de passe n'est pas touché, donc pas marqué invalide. Garde de double clic par l'état `sending`.
- Google : garde de double clic par `redirectingToGoogle`, remis à `false` seulement après un échec (après `assign`, la page est quittée).
- Non couvert (comportements livrés sans test) : voir la liste ci-dessous.
  - `aria-busy` sur « Recevoir un lien de connexion » et « Continuer avec Google » pendant l'envoi.
  - Google : nouvelle tentative possible après un échec (remise à `false` de la garde).
  - Google : bouton bloqué après une navigation déclenchée (si la navigation n'aboutit pas, plus de clic possible sans recharger).
  - Une action (connexion, lien, Google) efface l'alerte affichée, dont celle de `?error=`.
  - `?error=` vide → message générique (seule l'absence du paramètre ne montre rien).
  - 404 Google sans code `PROVIDER_NOT_FOUND` → message générique.
  - Le statut « lien envoyé » n'est pas effacé par une connexion par mot de passe ; il disparaît pendant un nouvel envoi.
  - Gardes de double soumission indépendantes : un clic sur Google pendant l'envoi d'un lien (ou l'inverse) part quand même.
  - Fabrique par défaut de `BrowserLocation` (vérifiée au navigateur seulement).
- À arbitrer (UX, constaté au navigateur) : à 800 × 600, après un clic sur « Continuer avec Google », la page reste défilée sur le bouton et l'alerte en haut de carte est hors champ visuel (annoncée par `role="alert"`, mais un voyant ne la voit pas sans remonter).

### Tranche 11

- Décision (session principale) : messages exacts du plan de test (401, 403, 429 ±`Retry-After`, 5xx, réseau, 422 → `detail`), indépendants de l'action.
- Décision (session principale) : bouton « Réessayer » sur l'état « Catalogue indisponible ».
- Décision (session principale) : `createRecipe` / `deleteRecipe` / `importRecipeFromUrl` résolvent en échec (`null` / `false`) et notifient l'erreur ; jamais de rejet.
- Décision (session principale) : deux régions live persistantes, vides au repos, dans `app-live-region` (`role="status"` polite pour `info`, `role="alert"` assertive pour `error`, `aria-atomic="true"`).
- Décision (session principale) : intercepteur dans `features/auth/infra/` (frontière `core` → `features`), câblé par `withInterceptors` dans `app.config.ts`.
- Écarts au plan : `RecipeService` charge par `rxResource({ stream })` **sans** `params: viewerKey` (rechargement sur la session prévu en T12). `isLoading` retiré (aucun consommateur) ; exposés : `recipes` (vide hors valeur), `catalogueUnavailable`, `catalogueRetrying`, `reloadCatalogue()`. `SessionStore.markSignedOut()` ajouté (état `anonymous`, `error` inchangé).
- Rechargement après échec : `linkedSignal` sur le statut de la ressource qui retient la dernière issue (`failed` / `loaded`) ; l'état d'erreur reste affiché pendant le rechargement, le même bouton « Réessayer » porte `aria-busy` (jamais `disabled`) et garde le focus. Le double clic ne relance rien : `reload()` est sans effet pendant un chargement.
- Effets d'écriture appliqués dans le flux (`tap`) au moment de la réponse, avant la reprise de l'appelant : la notification et la mise à jour du catalogue planifient le rendu avant que l'appelant n'attende la stabilité.
- Intercepteur : les URL hors `/api/` ou sous `/api/auth/` passent sans injecter `SessionStore` (évite le cycle DI : `SessionStore` émet `get-session` depuis son constructeur).
- Correspondance erreur → message : fonction privée de `recipe.service.ts` (un seul site), lecture du `detail` RFC 9457 par Zod ; « seconde » au singulier pour `Retry-After` ≤ 1.
- `HttpRecipeGateway` : plus aucun accès au stockage, plus d'échantillon Marmiton, plus de `catchError` ; `RecipeSchema` / `.array()` / `CreateRecipeSchema` au bord. `RecipeGateway.toggleFavorite` retiré. Favori local à l'appareil (T4) inchangé.
- Fenêtre d'ajout : fermeture et remise à zéro seulement si `createRecipe` renvoie la recette ; import refusé → aucun champ rempli. Son message d'erreur local ne reprend plus les refus serveur (portés par la région d'alerte).
- Non couvert (comportements livrés sans test) :
  - Aspect visuel des messages (bas d'écran, fond rouge / gris) ; aucun bouton pour fermer : un message reste jusqu'au suivant (`dismiss()` sans appelant UI).
  - `Retry-After: 0` → « 0 seconde ».
  - Intercepteur limité aux URL relatives commençant par `/api/`.
- À arbitrer (UX, constaté au navigateur) : à 375 px, le message d'alerte en bas d'écran recouvre le bas de la fenêtre d'ajout ouverte (champs sous-jacents masqués) et ne peut pas être fermé.

### Tranche 12

- Décision (session principale) : libellé « Créer Recette » conservé (le plan dit « Ajouter »).
- Décision (session principale) : le bouton ✕ de la fenêtre d'ajout est nommé « Fermer » (`aria-label`).
- Décision (session principale) : fenêtre d'ajout `role="dialog"`, `aria-modal="true"`, nommée par son titre (`aria-labelledby`), focus placé à l'ouverture et rendu à « Créer Recette » à la fermeture.
- Décision (session principale) : `requireAnonymous` sur `connexion`, `inscription`, `mot-de-passe-oublie` ; pas sur `reinitialiser-mot-de-passe`.
- Décision (session principale) : catalogue chargé après la session (deux allers-retours en série au démarrage, accepté).
- Décision (session principale) : nom accessible du lien d'ajout conservé sous `sm` par `sr-only sm:not-sr-only`.
- Attente de la session dans les gardes : `SessionStore.whenKnown()` renvoie la promesse de la première lecture (`refresh()` lancé à la construction, qui ne rejette jamais). Pas de `toObservable(state)` dans la garde : chaque appel créerait un effet attaché à l'injecteur racine, jamais détruit.
- `requireSession` : `createUrlTree(['/connexion'], { queryParams: { returnUrl: state.url } })` ; `requireAnonymous` : `parseUrl(safeReturnUrl(returnUrl))`.
- Fenêtre d'ajout : enfant `recettes/nouvelle` de `''`, chargé sans import différé (comme avant, le composant était dans le shell) ; `<router-outlet />` en fin de `CatalogPage`, hors des branches (la fenêtre s'ouvre aussi sur « Catalogue indisponible »). `resetForm` retiré : le composant est recréé à chaque ouverture.
- Focus à l'ouverture sur le conteneur `role="dialog"` (`tabindex="-1"`) par `afterNextRender`, avec `preventScroll` : sans lui, le navigateur faisait défiler le fond de 84 px et coupait le titre (constaté au navigateur, corrigé sous vert). Restitution : l'élément actif à la construction est refocalisé à la destruction s'il est encore dans le document (la barre ; pas le bouton de connexion, déjà retiré).
- Liens croisés : `returnUrlQuery(url)` (pur, `domain/return-url.ts`, 2 sites) → `{}` pour `/`, sinon `{ returnUrl }` ; lié par `[queryParams]`.
- Écart au plan (signalé) : `RecipeService` (`core/`) injecte `SessionStore` (`features/auth`) comme le prescrit le plan, contre la frontière du profil « `core/**` ne dépend pas de `features/**` » — déjà franchie par l'import de `RecipeGateway`. À trancher lors de la migration de `RecipeService` vers `features/recipes`.
- Non couvert (comportements livrés sans test) :
  - Clic sur le fond de la fenêtre d'ajout → retour à `/` (comportement existant, re-ciblé sur la route).
  - Restitution du focus à un autre déclencheur que « Créer Recette » (« + Enregistrer cette recette ») : même mécanisme, non testé.
  - Pas de piège à focus : `aria-modal="true"` sans confinement de Tab, comme la fenêtre de détail.
  - Pendant un rechargement sur changement de lecteur, `recipes()` est vide jusqu'à la réponse (la ressource perd sa valeur au changement de `params`).
- À arbitrer (constaté au navigateur, hors tranche) : la fenêtre de détail ne déplace pas le focus à l'ouverture ; Échap ne la ferme que si le focus est dedans.

### Tranche 13

- Décision (session principale) : double clic sur la même recette pendant une écriture → la seconde bascule est ignorée (aucune requête) ; les autres recettes restent basculables (ordre serveur non garanti entre `PUT` et `DELETE` concurrents, annulation ciblée).
- Décision (session principale) : nom accessible stable des boutons favoris « Ma liste : <titre> » + `aria-pressed`.
- Décision (session principale) : message d’échec de fusion « Vos favoris de cet appareil n’ont pas pu être ajoutés à votre compte. Ils restent enregistrés sur cet appareil. »
- Décision (session principale) : `FavoritesStore` en signals natifs (`@ngrx/signals` non installé, cohérent avec `SessionStore`) — aucune dépendance ajoutée.
- `FavoritesStore` : `computed` `viewer` (`null` tant que la session est inconnue, sinon `viewerKey`) suivi par un `effect` unique (`followViewerEffect`) ; un lecteur inchangé ne relance rien (égalité du `computed`). Visiteur → liste de l’appareil ; connecté → `merge` si l’appareil a des favoris, sinon `GET`. Une réponse arrivée après un changement de lecteur n’est pas appliquée ; la clé locale est vidée dès que la fusion réussit, même dans ce cas (les ids sont dans le compte).
- Bascule connectée : verrou par recette (`writing`, `ReadonlySet` réaffecté), affichage optimiste, annulation de la seule recette par `toggleId` ; pas d’annulation si le lecteur a changé entre-temps (401 : l’intercepteur a déjà repassé en visiteur, la liste devient celle de l’appareil). Message par `failureMessage`, sortie de `recipe.service.ts` vers `core/http/failure-message.ts` (2 consommateurs : `RecipeService`, `FavoritesStore`).
- Boutons : directive `FavoriteToggle` (`features/favorites/ui/favorite-toggle.ts`, `button[appFavoriteToggle]`, `exportAs: 'favoriteToggle'`) posée sur les trois boutons existants (héros, carte du row-slider, détail) : `aria-label`, `aria-pressed` et clic sur l’hôte ; chaque site garde son icône, lue par `favorite.pressed()`.
- Schémas : `favorite.model.ts` exporte `FavoriteIdListSchema` (ids 1..128 car., sans borne de taille, pour le stockage local) et `FavoriteIdsResponseSchema` (`{ recipeIds }`, réponses `GET` et `merge`) ; `MergeFavoritesSchema` (≤ 500) inchangé côté serveur. Plus de 500 favoris locaux → la fusion est refusée (400, `validate('json', MergeFavoritesSchema)`), clé intacte, message d’échec de fusion.
- `RecipeService` : `favoriteRecipes`, « Ma Liste » et `heroRecipe` lisent `FavoritesStore.ids()` ; `isFavorite`/`toggleFavorite`, la lecture et l’écriture locales et le `console.error` d’écriture disparaissent.
- Écart au plan (signalé, dette connue) : `RecipeService` (`core/`) injecte `FavoritesStore` (`features/favorites`), contre la frontière « `core/**` ne dépend pas de `features/**` » — même franchissement que `SessionStore`/`RecipeGateway`, à résoudre avec la migration de `RecipeService` vers `features/recipes`. `FavoritesStore` dépend de `core/` (`NotificationStore`, `failureMessage`, `SoundService`), sens autorisé.
- RED réel sur signatures seules (fonctions pures neutres, gateway `NEVER`, stockage vide, store inerte, service et boutons inchangés) : **67 failed / 523** — 7 de moins que le squelette de `qa` (74), car l’ancien `RecipeService` (lecture locale, héros « favori avec bannière sinon première ») satisfait encore 7 tests du service/catalogue (« met en avant » ×3, « ne met rien en avant », stockage, axe, garde).
- Reprise après revue (deux défauts, tests RED de `qa`) :
  - **Rejeu des bascules** : pendant une lecture du compte (`GET` ou `merge`), les bascules acquittées sont journalisées (`acknowledged`, propre au lecteur courant) ; à la réponse, la liste affichée = liste servie + bascules acquittées rejouées dans l’ordre (ajouts et retraits), puis bascules encore en vol de ce lecteur. Une lecture en échec vide le journal sans toucher à l’affichage.
  - **Liste de l’appareil pendant la fusion** : à chaque changement de lecteur connu, l’affichage part de la liste de l’appareil (vide pour un compte sans favoris locaux) ; elle reste affichée pendant la fusion et après un échec de fusion, remplacée par l’union au succès.
  - **Annulation après la réponse** (contrat posé par la session principale ; couvert par 5 tests, mutants M12–M14 tués) : chaque écriture en vol garde sa valeur d’annulation (`rollbackTo`), recalée sur la liste servie (avec les bascules acquittées rejouées) quand la réponse est appliquée ; un échec ultérieur ramène la recette à cet état serveur, jamais à une valeur antérieure à la réponse.
  - Lecture courante identifiée par un `symbol` (`pendingRead`) : une réponse obsolète (autre lecteur, ou lecture remplacée) n’est ni appliquée ni rejouée ; le journal est remis à zéro à chaque changement de lecteur. Verrou par recette désormais `ReadonlyMap<id, PendingWrite>` (`viewer`, `favorite`, `rollbackTo`), réaffectée.
  - `mergeIds` **supprimé** de `domain/favorite-ids.ts` : le rejeu applique des choix (ajout/retrait) sur la liste servie, ce qu’une union ne sait pas faire ; il n’avait aucun autre consommateur. `toggleId` reste le seul helper pur (via `withChoice`, privé au store).
- Non couvert (comportements livrés sans test) :
  - Annulation d’une écriture en vol qui échoue après l’application de la réponse du compte → état serveur (contrat ci-dessus, test annoncé par la session principale).
  - Échec de la lecture `GET /api/me/favorites` : message `failureMessage` (mêmes textes que les écritures).
  - Bascule pendant que la session est inconnue (`loading`) : ignorée.
  - Changement de compte A → B avec favoris locaux vides : l’affichage est vidé au départ de la lecture de B (pas de liste de A visible pendant la lecture).
  - Bascule acquittée d’un lecteur précédent pendant la lecture du lecteur courant : non journalisée.
  - Son « pop » à chaque bascule acceptée (comportement existant de `toggleFavorite`, déplacé dans le store).

### Corrections après revue de code (gate finale)

- **Nom d’inscription** (bloquant sécurité) : les gabarits de vérification et de réinitialisation
  n’insèrent plus le nom saisi (texte libre envoyé vers une adresse choisie par un tiers =
  relais d’hameçonnage) ; `/api/auth/sign-up/email` borne le nom avant Better Auth (1–60
  caractères, sans caractère de contrôle ni URL) → 400 problem+json, aucun email. Régression :
  7 tests dans `auth.spec.ts` vus rouges ; les 2 tests d’échappement du nom des gabarits sont
  retirés (capacité supprimée). Limite connue : le formulaire d’inscription front ne borne pas
  encore la longueur (un nom > 60 reçoit le message générique de refus).
- **axe et contraste** : `color-contrast` désactivée explicitement dans les `axe.run` (jsdom ne
  calcule pas le contraste ; la règle finissait en `incomplete`) ; le contraste est vérifié au
  navigateur (`## Verify`).
- `parseSetCookie` (`server/testing/cookies.ts`) n’est plus exporté.
- Écart tracé : `server/auth/session.spec.ts` (prévu au plan § 2) n’a pas été créé ;
  `requireUser`/`loadViewer` sont couverts par `server/app.spec.ts`.

## Journal des tranches

- **Tranche 1 — inscription email + mot de passe et session** : GREEN 141 passed / 141 total (serveur) + 13 / 13 (front) · refactor : passe qualité manuelle sur le diff, aucun changement retenu (pas de helper existant à réutiliser, pas de duplication)
- **Tranche 2 — écritures authentifiées, CSRF, CORS credentials, débit de l'auth** : GREEN 169 passed / 169 total (serveur) + 13 / 13 (front) · refactor : liste d'origines copiée une fois et partagée par CORS et CSRF ; passe qualité manuelle sur le reste du diff, rien d'autre retenu
- **Tranche 3 — seul l'auteur écrit, le catalogue dit qui peut éditer** : GREEN 198 passed / 198 total (serveur) + 15 / 15 (front) · refactor : le rappel d'écriture de `writeAsAuthor` ne reçoit plus la recette (aucun appelant ne la lisait) ; types d'environnement Hono de `session.ts` rendus privés ; passe qualité manuelle sur le reste du diff
- **Tranche 4 — chaque compte a ses favoris (expand)** : GREEN 245 passed / 245 total (serveur) + 17 / 17 (front) · refactor : helper Drizzle `isFavorite` renommé `favoriteOf` (collision de nom avec l'ancien champ) ; passe qualité manuelle sur le reste du diff, rien d'autre retenu
- **Tranche 5 — lien magique et mot de passe oublié** : GREEN 284 passed / 284 total (serveur) + 18 / 18 (front) · refactor : constante de budget `SIGN_IN_OR_UP_PER_MINUTE` renommée `PASSWORD_ATTEMPTS_PER_MINUTE` (couvre la réinitialisation) ; passe qualité manuelle sur le reste du diff, rien d'autre retenu
- **Tranche 6 — Google et envoi réel des emails** : GREEN 339 passed / 339 total (serveur) + 18 / 18 (front) · refactor : constante de budget `PASSWORD_ATTEMPTS_PER_MINUTE` renommée `AUTH_ATTEMPTS_PER_MINUTE` (couvre désormais la connexion Google) ; contrôle des paires d'env factorisé en `requirePair` (Google et Resend) ; passe qualité manuelle sur le reste du diff, rien d'autre retenu
- **Tranche 7 — l'application connaît la session et la navbar l'affiche** : GREEN 43 passed / 43 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle sur le diff (`simplify` non lancé en sous-agent), rien retenu ; ajustements de mise en page de la navbar faits sous vert pendant la vérification (aucun test modifié)
- **Tranche 8 — un visiteur se connecte par email et revient à son intention** : GREEN 112 passed / 112 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — dérivations de la page en `computed` (`canResendVerification`, `emailInvalid`, `passwordInvalid`) au lieu de méthodes appelées du template, erreurs de champ par champ touché plutôt que par formulaire touché, action de soumission en `Promise<void>` ; titre de carte du row-slider ramené sur une ligne (`line-clamp-1` déplacé sur le bouton) après constat au navigateur ; aucun test modifié
- **Tranche 9 — inscription, vérification et réinitialisation côté écran** : GREEN 181 passed / 181 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — `SignInPage` réécrite sur `AuthCard`/`AuthField` (carte, champs et messages communs aux 4 écrans), lecture du jeton ramenée à `token || null` (le test de `?error=` était redondant : Better Auth n'envoie jamais les deux) ; aucun test modifié
- **Tranche 10 — lien magique et Google depuis l’écran de connexion** : GREEN 246 passed / 246 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — correspondance échec → message sortie de la page vers `domain/sign-in-failure.ts` (fonction pure ; page ramenée de 275 à 255 lignes) ; aucun test modifié
- **Tranche 11 — plus aucune écriture silencieuse en local ; les refus sont montrés** : GREEN 373 passed / 373 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — écritures du service ramenées sur un seul chemin `send` (effet au succès, notification à l'échec), source du `linkedSignal` typée `ResourceStatus` ; aucun test modifié
- **Tranche 12 — les actions réservées suivent la session** : GREEN 428 passed / 428 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — `onBackdropClick` typé `MouseEvent` (l'Échap passe directement par `close()`), `resetForm` mort retiré, `focus({ preventScroll: true })` après constat au navigateur ; aucun test modifié
- **Tranche 13 — « Ma Liste » suit le compte, sans perte à la connexion** : GREEN 523 passed / 523 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — correspondance erreur → message sortie vers `core/http/failure-message.ts` (2 consommateurs), boutons favoris des trois composants ramenés sur une directive `FavoriteToggle`, fusion et lecture du compte séparées en deux méthodes ; aucun test modifié
- **Tranche 13 (reprise) — rejeu des bascules et favoris de l’appareil pendant la fusion** : GREEN 535 passed / 535 total (front) + 341 / 341 (serveur, inchangé) · refactor : passe qualité manuelle (`simplify` non lancé en sous-agent) — journal porté par un champ distinct de l’identifiant de lecture (`symbol`) pour garder l’égalité d’identité, garde de lecteur sur l’acquittement, `mergeIds` supprimé (sans consommateur) ; aucun test modifié

## Verify

Tranche 1 — API seule (aucune surface front touchée). Verdict : **PASS**.

Steps (API locale, store mémoire, étage `local`) : `DATABASE_URL= PORT=3999 pnpm exec tsx server/index.ts`, puis curl :

| Étape | Requête                                                            | Observé                                                                                                                                                 |
| ----- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `POST /api/auth/sign-up/email` (Ana, 21 car., `callbackURL: '/'`)  | 200, `user.emailVerified: false`, aucun `token` dans le corps, aucun `Set-Cookie` ; email « Confirmez votre adresse email » écrit sur la sortie serveur |
| 2     | `POST /api/auth/sign-in/email` avant vérification                  | `{"code":"EMAIL_NOT_VERIFIED"}`                                                                                                                         |
| 3     | `GET` du lien journalisé                                           | 302 `location: /`, `set-cookie: rf.session_token=…; Path=/; HttpOnly; SameSite=Lax` (sans `Secure` en local)                                            |
| 4     | `GET /api/auth/get-session` avec cookie                            | 200, `user` + `session.expiresAt`, **aucun** `session.token`                                                                                            |
| 5     | `GET /api/auth/get-session` sans cookie                            | `null`                                                                                                                                                  |
| 6     | `POST /api/auth/sign-out` cookie + `Origin: https://evil.example`  | `{"code":"INVALID_ORIGIN"}`                                                                                                                             |
| 7     | `POST /api/auth/sign-out` cookie + `Origin: http://localhost:4200` | `{"success":true}` ; `get-session` ensuite → `null`                                                                                                     |
| 8     | `GET /api/recipes`                                                 | 200 (catalogue inchangé)                                                                                                                                |
| 9     | démarrage en `NODE_ENV=production` (env complète)                  | refus : `Envoi d'emails non configuré pour l'étage production`                                                                                          |

Capture (sortie serveur) : `Store : mémoire` · `Auth : secret éphémère (aucun BETTER_AUTH_SECRET)…` ·
`API démarrée sur http://localhost:3999` · email de vérification journalisé · une ligne
`ERROR [Better Auth]: Invalid origin: https://evil.example`, attendue à l'étape 6. Console propre
sinon : aucune erreur non gérée, aucun 500. Pas de capture navigateur : aucune surface
front n'est atteignable dans cette tranche.

Tranche 2 — API seule (surface déjà atteignable : `/api/recipes*` et `/api/auth/*` restructurés).
Verdict : **PASS**.

Steps (API locale, store mémoire) : `DATABASE_URL= PORT=3999 ALLOWED_ORIGINS=http://localhost:4200 pnpm exec tsx server/index.ts`, puis curl :

| Étape | Requête                                                                                            | Observé                                                                                                       |
| ----- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| 1     | `POST /api/recipes` sans cookie, `Origin` autorisée                                                | 401 `{"type":"about:blank","title":"Authentification requise","status":401}`                                  |
| 2     | `DELETE /api/recipes/x` sans content-type, `Origin: https://evil.example`                          | 403 `{"type":"about:blank","title":"Requête refusée","status":403}`                                           |
| 3     | `GET /api/recipes` sans cookie                                                                     | 200                                                                                                           |
| 4     | preflight `OPTIONS /api/recipes`, `Origin: https://evil.example`                                   | aucun en-tête `access-control-*`                                                                              |
| 5     | preflight `OPTIONS /api/recipes`, `Origin: http://localhost:4200`                                  | 204, `access-control-allow-origin: http://localhost:4200`, `access-control-allow-credentials: true`           |
| 6     | 12 × `POST /api/auth/sign-in/email` (mauvais identifiants), même IP                                | `401` × 10, puis `429` × 2 ; `content-type: application/problem+json`, `retry-after: 17`, corps `status: 429` |
| 7     | `GET /api/auth/get-session` après épuisement                                                       | 200 `null` (jamais limité)                                                                                    |
| 8     | (redémarrage) inscription → lien journalisé → cookie `rf.session_token` → `POST /api/recipes` JSON | 201                                                                                                           |
| 9     | même cookie, `POST /api/recipes` `text/plain` avec `Origin: https://evil.example`                  | 403 problem+json, recette non créée                                                                           |

Capture (sortie serveur) : `Store : mémoire` · `Auth : secret éphémère…` · `API démarrée sur
http://localhost:3999` · journal Hono des statuts ci-dessus · `WARN [Better Auth]: User not found`
sur chaque connexion refusée (attendu, identifiants inconnus). Console propre sinon : aucune
erreur, aucun 500. Pas de capture navigateur : aucune surface front touchée.

Tranche 3 — API seule (surface déjà atteignable : `GET`/`POST`/`PUT`/`DELETE /api/recipes*`
restructurés). Verdict : **PASS**.

Steps (API locale, store mémoire) : `DATABASE_URL= PORT=3999 ALLOWED_ORIGINS=http://localhost:4200 pnpm exec tsx server/index.ts`,
inscription + lien de vérification journalisé pour Ana et Bob (cookies `rf.session_token`), puis curl
(`Origin: http://localhost:4200` sur les écritures) :

| Étape | Requête                                                        | Observé                                                                                             |
| ----- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1     | Ana `POST /api/recipes` avec `"ownerId":"forge"` dans le corps | 201, `canEdit: true`, aucune clé `ownerId`                                                          |
| 2     | Bob `PUT /api/recipes/:id` (recette d'Ana)                     | 403 `application/problem+json`, `{"title":"Action réservée à l’auteur de la recette","status":403}` |
| 3     | Bob `DELETE /api/recipes/recette-1` (démo)                     | 403 problem+json                                                                                    |
| 4     | Ana `PUT /api/recipes/recette-1` (démo)                        | 403 problem+json ; `GET` ensuite : titre d'origine, `canEdit: false`                                |
| 5     | Ana `PUT /api/recipes/:id` (sa recette)                        | 200, `canEdit: true`                                                                                |
| 6     | Ana `PUT /api/recipes/absente`                                 | 404 problem+json                                                                                    |
| 7     | `GET /api/recipes/:id` par Ana / Bob / visiteur                | `canEdit` `true` / `false` / `false`, jamais de clé `ownerId`                                       |
| 8     | Ana `GET /api/recipes`                                         | 10 recettes, `canEdit` vrai sur 1 seule (la sienne), aucune `ownerId`, aucun email dans le corps    |
| 9     | Ana `DELETE /api/recipes/:id`                                  | 200 `{"id":…}`                                                                                      |

Capture (sortie serveur) : `Store : mémoire (aucune DATABASE_URL)` · `Auth : secret éphémère…` ·
`API démarrée sur http://localhost:3999` · journal Hono des statuts ci-dessus (403, 403, 403, 200,
404, 200…). Console propre : aucune ligne `error`, aucun 500. Pas de capture navigateur : aucune
surface front modifiée dans son comportement (le front ne lit pas encore `canEdit`).

Tranche 4 — API + catalogue front (surfaces déjà atteignables : `/api/recipes*` restructuré,
boutons favoris du héros, de la modale et des rangées). Verdict : **PASS**.

Steps API (store mémoire) : `DATABASE_URL= PORT=3999 ALLOWED_ORIGINS=http://localhost:4200 pnpm exec tsx server/index.ts`,
inscription + lien de vérification journalisé pour Ana et Bob (cookies), puis curl
(`Origin: http://localhost:4200` sur les mutations) :

| Étape | Requête                                                          | Observé                                                          |
| ----- | ---------------------------------------------------------------- | ---------------------------------------------------------------- |
| 1     | Ana `GET /api/me/favorites`                                      | 200 `{"recipeIds":[]}`                                           |
| 2     | Ana `PUT /api/me/favorites/recette-1` × 2                        | 204, 204 (corps vide)                                            |
| 3     | Ana / Bob `GET /api/me/favorites`                                | `["recette-1"]` / `[]` (isolation)                               |
| 4     | Ana `PUT /api/me/favorites/recette-inconnue`                     | 404 `application/problem+json`, `Ressource introuvable`          |
| 5     | Ana `POST …/merge` `[recette-1, recette-2, recette-2, inconnue]` | 200 `{"recipeIds":["recette-1","recette-2"]}`                    |
| 6     | Ana `POST …/merge` 501 ids                                       | 400 problem+json `Requête invalide`, `errors[0].path: recipeIds` |
| 7     | Ana `DELETE …/recette-1` puis à nouveau (absent)                 | 204, 204 ; liste ensuite `["recette-2"]`                         |
| 8     | sans cookie : `GET`, `PUT`, `DELETE`, `POST …/merge`             | 401 × 4, problem+json `Authentification requise`                 |
| 9     | Ana `PATCH /api/recipes/recette-1/favorite`                      | 404 problem+json (bascule globale retirée)                       |
| 10    | `GET /api/recipes`                                               | aucune occurrence de `isFavorite`                                |

Steps front : API sur `:3000` (mémoire) + `pnpm start`, `http://localhost:4200/` dans le navigateur
intégré : clic sur « Ajouter à ma liste » du héros → le bouton devient « Retirer de ma liste », la
rangée « Ma Liste (Vos Recettes Favorites) » apparaît, `localStorage.recetteflix_favorites_v1 =
["recette-1"]` ; rechargement → état conservé. Réseau : seulement `GET /api/recipes` (aucun
`PATCH`). Capture : catalogue rendu (héros « Smash Burger Signature & Frites Maison », rangées).
Console propre : aucune erreur (journaux Vite/Angular de développement seulement) ; sortie serveur
sans `error` ni 500.

Tranche 5 — API seule (surface déjà atteignable : `/api/auth/*`, dont l'envoi de vérification
désormais limité par adresse). Verdict : **PASS**.

Steps (API locale, store mémoire) : `DATABASE_URL= PORT=3999 ALLOWED_ORIGINS=http://localhost:4200 pnpm exec tsx server/index.ts`
(étapes 1–9), puis redémarrage avec `TRUST_PROXY=true` (étape 10, pour que `x-forwarded-for`
distingue les IP), curl avec `Origin: http://localhost:4200` :

| Étape | Requête                                                                        | Observé                                                                                                |
| ----- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| 1     | `POST /api/auth/sign-in/magic-link` (ana, `callbackURL: '/'`)                  | 200 `{"status":true}` ; lien `…/api/auth/magic-link/verify?token=…&callbackURL=%2F` journalisé         |
| 2     | `GET` du lien journalisé                                                       | 302 `location: http://localhost:4200/`, `set-cookie: rf.session_token=…; HttpOnly; SameSite=Lax`       |
| 3     | `GET /api/auth/get-session` avec ce cookie                                     | 200, session d'ana, aucun `session.token`                                                              |
| 4     | seconde ouverture du même lien                                                 | 302 `location: …/?error=INVALID_TOKEN`, aucun `set-cookie`                                             |
| 5     | inscription de Bob + lien de vérification                                      | 200 puis 302                                                                                           |
| 6     | `POST /request-password-reset` pour Bob, puis pour `inconnu@…`                 | 200 corps identiques (`{"status":true,"message":"If this email exists…"}`) ; aucun email à l'inconnu   |
| 7     | `GET` du lien de réinitialisation journalisé                                   | 302 `location: http://localhost:4200/reinitialiser-mot-de-passe?token=…`                               |
| 8     | `POST /reset-password` avec ce jeton, puis rejeu du même jeton                 | 200 `{"status":true}` ; rejeu 400 `{"code":"INVALID_TOKEN"}`                                           |
| 9     | connexion de Bob avec l'ancien, puis le nouveau mot de passe                   | 401 `INVALID_EMAIL_OR_PASSWORD` ; 200 + cookie                                                         |
| 10    | 4 × lien magique pour carol depuis 4 IP, puis un 5ᵉ en `CAROL@Famille.example` | 5 × 200 `{"status":true}` `application/json`, réponses identiques ; **3** emails journalisés seulement |

Capture (sortie serveur, 2ᵉ démarrage) : `Store : mémoire` · `Auth : secret éphémère…` · `API
démarrée sur http://localhost:3999` · trois `Email (non envoyé) à carol@famille.example — Votre
lien de connexion`, puis deux `POST /api/auth/sign-in/magic-link 200` sans email. Au 1ᵉʳ démarrage
(sans `TRUST_PROXY`, toutes les requêtes vues depuis la même IP), le 4ᵉ envoi à carol avait reçu
429 du budget par IP (6ᵉ envoi de la minute) : comportement attendu. Console propre : aucune ligne
`error`, aucun 500. Pas de capture navigateur : aucune surface front touchée.

Tranche 6 — API seule (surfaces déjà atteignables restructurées : démarrage du serveur, choix de
l'expéditeur, `/api/auth/sign-in/social` désormais limité). Verdict : **PASS**.

Steps (API locale, store mémoire sauf étapes 4–5) : `DATABASE_URL= PORT=3999 pnpm exec tsx server/index.ts`,
variables ajoutées par étape, curl avec `Origin` autorisée :

| Étape | Démarrage / requête                                                                                                                                       | Observé                                                                                                                                                                                                                                                                                        |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | local + `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` factices ; `POST /api/auth/sign-in/social {provider:'google', callbackURL:'/'}`                         | 200 `{"url":"https://accounts.google.com/o/oauth2/v2/auth?response_type=code&client_id=client-factice…&state=…&redirect_uri=http%3A%2F%2Flocalhost%3A4200%2Fapi%2Fauth%2Fcallback%2Fgoogle&code_challenge_method=S256…","redirect":true}`, cookie `rf.state` HttpOnly ; secret absent de l'URL |
| 2     | local sans Google ; même requête                                                                                                                          | 404 `{"code":"PROVIDER_NOT_FOUND"}`                                                                                                                                                                                                                                                            |
| 3     | local sans Google ; `GET /api/recipes`                                                                                                                    | 200                                                                                                                                                                                                                                                                                            |
| 4     | `NODE_ENV=production`, env complète factice (Neon factice, Google, `RESEND_API_KEY=re_cle_factice`, `EMAIL_FROM='RecetteFlix <noreply@recette.example>'`) | `API démarrée sur http://localhost:3999` (avant T6 : refus d'étage) ; aucun appel Resend au démarrage                                                                                                                                                                                          |
| 5     | même env sans `RESEND_API_KEY` ni `EMAIL_FROM`                                                                                                            | exit 1 : `Configuration invalide — RESEND_API_KEY: requis en production ; EMAIL_FROM: requis en production` (noms seuls, aucune valeur)                                                                                                                                                        |

Capture (sortie serveur) : étapes 1–3 `Store : mémoire` · `Auth : secret éphémère…` · `API démarrée
sur http://localhost:3999` · `POST /api/auth/sign-in/social 200` puis `404` avec la ligne attendue
`ERROR [Better Auth]: Provider not found…` · `GET /api/recipes 200`. Étape 4 : `Store : PostgreSQL
Neon (Drizzle)` · `API démarrée…` ; une requête de contrôle y renvoie 500 problem+json
(`Erreur interne`, sans détail) parce que la base factice est injoignable depuis le limiteur — attendu,
hors sujet. Console propre sinon : aucune erreur non gérée. Pas de capture navigateur : aucune
surface front touchée.

Tranche 7 — front (surface déjà atteignable restructurée : navbar de toutes les pages ; nouvelle
requête `get-session` au démarrage). Verdict : **PASS**.

Steps : `DATABASE_URL= pnpm server` (API `:3000`, store mémoire) + `pnpm start` (`:4200`, proxy
`/api`), navigateur intégré :

| Étape | Action                                                                     | Observé                                                                                                               |
| ----- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1     | `http://localhost:4200/` sans cookie                                       | lien « Se connecter » (`href="/connexion"`), aucun bouton « Se déconnecter » ; `GET /api/auth/get-session` 200        |
| 2     | curl `POST /api/auth/sign-up/email` (Ana, `Origin: http://localhost:4200`) | 200, `emailVerified: false` ; lien de vérification écrit sur la sortie serveur                                        |
| 3     | ouverture du lien journalisé dans le navigateur                            | redirection vers `/` ; navbar : « Ana Lefèvre » (visible à partir de `xl`) + bouton « Se déconnecter »                |
| 4     | `localStorage`/`sessionStorage` vidés, rechargement                        | toujours connecté ; `localStorage` et `sessionStorage` vides ; `document.cookie` vide (cookie `HttpOnly`)             |
| 5     | 375 × 812                                                                  | aucun débordement (`scrollWidth` 375) ; contrôle de session en icône 28 × 28, nom accessible « Se déconnecter »       |
| 6     | 1 024 px, `Tab` depuis « Créer Recette »                                   | focus sur « Se déconnecter », `:focus-visible`, contour blanc 2 px ; en-tête sans débordement (catégories défilantes) |
| 7     | clic « Se déconnecter »                                                    | `POST /api/auth/sign-out` 200 ; « Se connecter » revient, nom et bouton disparus                                      |
| 8     | rechargement ; curl `GET /api/auth/get-session`                            | « Se connecter » ; `null`                                                                                             |

Captures (navigateur intégré) : catalogue anonyme avec « Se connecter », catalogue connecté avec
« Se déconnecter » (1 024 px et 375 px), catalogue revenu anonyme après déconnexion. Console
navigateur propre : seulement les journaux de développement Vite/Angular (`[vite] connected`,
`Angular is running in development mode`), aucune erreur ni avertissement. Sortie serveur sans
`error` ni 500. Le navigateur intégré contenait au départ deux clés `localStorage` étrangères à ce
dépôt (`auth:session`, `auth_user`, laissées par une autre application servie sur la même
origine) : aucune occurrence dans `src/` ni `server/`, effacées avant l'étape 4.

Tranche 8 — surfaces restructurées et atteignables : shell (`/`), cartes du row-slider, navbar ; nouvelle
page `/connexion`. Verdict : **PASS**.

Steps (`DATABASE_URL= pnpm server` + `pnpm start`, navigateur intégré sur `http://localhost:4200`) :
deux comptes de test créés par `POST /api/auth/sign-up/email` (`verifie@example.test` vérifié par le
lien journalisé, `nonverifie@example.test` laissé non vérifié).

| Étape | Action                                                  | Observé                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | ouvrir `/connexion?returnUrl=%2F%3Fsource%3Dverify`     | `document.activeElement` = `h1#sign-in-title` « Connexion » ; 1 `main`, 1 `header`, 1 `footer` ; seul `h1` : « Connexion »                                                                                  |
| 2     | soumission vide                                         | aucun appel réseau ; `aria-invalid="true"` sur les deux champs, messages reliés par `aria-describedby` ; `form` en `novalidate`                                                                             |
| 3     | `verifie@…` + mauvais mot de passe, Entrée              | `POST sign-in/email` 401 ; alerte « Email ou mot de passe incorrect. » ; URL inchangée                                                                                                                      |
| 4     | `nonverifie@…` + bon mot de passe                       | 403 ; alerte « Confirmez votre adresse email avant de vous connecter. » + bouton « Renvoyer l’email de vérification »                                                                                       |
| 5     | clic « Renvoyer l’email… »                              | `POST send-verification-email` 200 ; statut « Email de vérification renvoyé… » ; lien journalisé avec `callbackURL=%2F%3Fsource%3Dverify`                                                                   |
| 6     | `verifie@…` + bon mot de passe                          | `sign-in/email` 200 puis `get-session` 200 ; URL `/?source=verify` ; navbar « Se déconnecter » ; h1 = titre du héros                                                                                        |
| 7     | carte du row-slider : focus sur le bouton-titre, Espace | détail ouvert ; clic sur l'image → détail ouvert ; clic cœur → favori basculé (« Retirer »), détail fermé ; clic « Cuisiner » → mode cuisine, pas de détail ; plus aucun `[role=button]` dans le row-slider |
| 8     | Entrée sur « Se déconnecter »                           | `sign-out` 200 ; focus sur le lien « Se connecter », anneau blanc visible                                                                                                                                   |
| 9     | `/connexion` à 375 × 812 puis 1 024 × 768               | aucun débordement (`scrollWidth` 375) ; carte centrée, champs pleine largeur                                                                                                                                |

Captures (navigateur intégré) : alerte 401 (800 px), alerte 403 + bouton de renvoi + statut,
`/connexion` à 375 px et 1 024 px, détail ouvert depuis une carte, focus sur « Se connecter » après
déconnexion. Contraste vérifié à l'œil (jsdom ne le calcule pas) : textes blancs/zinc-200 sur fond
zinc-950, alerte red-100 sur red-950, statut green-300 sur zinc-950, bouton blanc sur red-600 —
aucun texte pâle sur fond moyen. Console navigateur : aucune erreur ni warning hors les deux réponses 401 et 403 provoquées aux étapes 3 et 4 (« Failed to load resource », attendues) ; aucune exception Angular.
Gate : `DATABASE_URL= pnpm check` vert (format, typecheck, lint, 112/112 front, 341/341 serveur, build).

Tranche 9 — nouveaux écrans `/inscription`, `/mot-de-passe-oublie`, `/reinitialiser-mot-de-passe` ;
surface déjà atteignable restructurée : `/connexion` (carte et champs extraits, liens, focus).
Verdict : **PASS**.

Steps (`DATABASE_URL= PORT=3999 ALLOWED_ORIGINS=http://localhost:4300 BETTER_AUTH_URL=http://localhost:4300 pnpm exec tsx server/index.ts`

- `pnpm exec ng serve --port 4300 --proxy-config <proxy vers 3999>`, navigateur intégré ; compte de test
  `ana.t9@example.test`) :

| Étape | Action                                                                             | Observé                                                                                                                                            |
| ----- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | ouvrir `/inscription?returnUrl=%2F%3Fsource%3Dverify`                              | focus sur `h1` « Créer un compte » ; 1 `main`, 1 seul `h1` ; champs `text`/`email`/`password`/`password` ; `form` en `novalidate`                  |
| 2     | soumission vide                                                                    | aucun appel ; focus sur « Nom » ; `aria-invalid="true"` + messages reliés sur Nom, Email, Mot de passe                                             |
| 3     | saisie valide, Entrée                                                              | `sign-up/email` 200 ; focus sur `h1` « Vérifiez votre boîte mail » + texte exact ; formulaire retiré ; URL inchangée                               |
| 4     | lien de vérification journalisé                                                    | redirection `/?source=verify`, `get-session` → `ana.t9@…`, navbar « Se déconnecter »                                                               |
| 5     | déconnexion, `/connexion`, soumission vide                                         | focus sur « Email » ; liens « Mot de passe oublié ? » → `/mot-de-passe-oublie`, « Créer un compte » → `/inscription`                               |
| 6     | « Mot de passe oublié ? », email, Entrée                                           | focus `h1` « Mot de passe oublié » à l'arrivée ; `request-password-reset` 200 ; focus `h1` « Vérifiez votre boîte mail » + texte exact             |
| 7     | lien de réinitialisation journalisé                                                | 302 vers `/reinitialiser-mot-de-passe?token=…` ; focus `h1` « Nouveau mot de passe »                                                               |
| 8     | nouveau mot de passe + confirmation, Entrée                                        | `reset-password` 200 ; URL `/connexion` sans jeton ; `role="status"` « Votre mot de passe a été modifié. Vous pouvez vous connecter. »             |
| 9     | stockage navigateur                                                                | jeton absent de `localStorage` et `sessionStorage` (valeurs inspectées)                                                                            |
| 10    | lien de réinitialisation rejoué                                                    | `?error=INVALID_TOKEN` : alerte « Ce lien de réinitialisation n’est plus valide… » + lien `/mot-de-passe-oublie`, pas de formulaire                |
| 11    | `?token=<jeton consommé>`, confirmation différente puis corrigée                   | 1ᵉʳ envoi bloqué, focus sur la confirmation, « Les deux mots de passe ne correspondent pas. » ; 2ᵉ envoi → 400, alerte « lien plus valide » + lien |
| 12    | connexion avec le nouveau mot de passe                                             | `sign-in/email` 200 → `/`, session `ana.t9@…`                                                                                                      |
| 13    | `/inscription` (soumission vide) à 375 × 812, `/mot-de-passe-oublie` à 1 024 × 768 | aucun débordement (`scrollWidth` = largeur) ; carte centrée, champs pleine largeur, messages lisibles                                              |

Captures (navigateur intégré) : erreurs de validation de `/inscription` (800 px et 375 px), écran
« Vérifiez votre boîte mail », `/connexion` avec le statut de mot de passe modifié, écran « lien plus
valide », `/mot-de-passe-oublie` à 1 024 px. Console navigateur : aucune erreur hors la réponse 400
provoquée à l'étape 11 (« Failed to load resource », attendue) ; aucune exception Angular. Sortie
serveur : aucune ligne d'erreur.
Gate : `DATABASE_URL= pnpm check` vert (format, typecheck, lint, 181/181 front, 341/341 serveur, build).

Tranche 10 — surface déjà atteignable modifiée : `/connexion` (deux boutons, statut et alertes).
Verdict : **PASS**.

Steps (`DATABASE_URL= PORT=3999 ALLOWED_ORIGINS=http://localhost:4300 BETTER_AUTH_URL=http://localhost:4300 pnpm exec tsx server/index.ts`

- `pnpm exec ng serve --port 4300 --proxy-config <proxy vers 3999>`, navigateur intégré ; compte de test
  `ana.t10@example.test`) :

| Étape | Action                                                                                                                      | Observé                                                                                                                                                           |
| ----- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `/connexion?returnUrl=%2F%3Fsource%3Dverify`, email saisi, « Recevoir un lien de connexion »                                | `sign-in/magic-link` 200 ; `role="status"` « Si cette adresse peut être utilisée, un lien de connexion vient d’y être envoyé. » ; URL inchangée                   |
| 2     | lien journalisé par le serveur                                                                                              | lien porte `callbackURL=%2F%3Fsource%3Dverify&errorCallbackURL=%2Fconnexion` ; 302 vers `/?source=verify`, `get-session` → `ana.t10@…`, navbar « Se déconnecter » |
| 3     | déconnexion, même lien rejoué                                                                                               | 302 vers `/connexion?error=INVALID_TOKEN` ; `role="alert"` « Ce lien de connexion n’est plus valide. Demandez-en un nouveau. »                                    |
| 4     | serveur sans `GOOGLE_CLIENT_ID`, `/connexion`, « Continuer avec Google »                                                    | `sign-in/social` 404 ; `role="alert"` « La connexion Google est indisponible pour le moment. » ; URL inchangée                                                    |
| 5     | serveur relancé avec identifiants Google factices, `/connexion?returnUrl=%2Frecettes%2Fnouvelle`, « Continuer avec Google » | `sign-in/social` 200 ; l'onglet navigue vers `https://accounts.google.com/…` (page d'erreur Google pour un client factice, consentement non poursuivi)            |
| 6     | `/connexion?error=INVALID_TOKEN` à 375 × 812 puis 1 024 × 768                                                               | aucun débordement (`scrollWidth` 375 ; 1 009 = largeur hors barre de défilement) ; 1 `main`, 1 `h1` ; trois boutons pleine largeur, alerte lisible                |

Captures (navigateur intégré) : `/connexion` avec les deux boutons, statut « lien envoyé », alerte « lien
plus valide », alerte « Google indisponible », `/connexion?error=INVALID_TOKEN` à 375 px et 1 024 px.
Console navigateur : aucune exception Angular ; seules erreurs, « Failed to load resource » 404 (étape 4,
provoquée) et 400 émis par la page d'erreur de `accounts.google.com` (étape 5, client factice). Sortie
serveur : seule ligne d'erreur, « Provider not found » de Better Auth à l'étape 4 (attendue).

Tranche 11 — surfaces déjà atteignables modifiées : catalogue `/`, fenêtre d'ajout, suppression, shell
(régions live), client HTTP (intercepteur). Verdict : **PASS**.

Steps (`pnpm exec ng serve --port 4300 --proxy-config <proxy vers 3999>`, navigateur intégré,
`localStorage`/`sessionStorage` vidés au départ ; API `DATABASE_URL= PORT=3999
ALLOWED_ORIGINS=http://localhost:4300 BETTER_AUTH_URL=http://localhost:4300 pnpm exec tsx server/index.ts`
quand elle est démarrée ; compte de test `verif-t11@example.test`, créé et vérifié par curl) :

| Étape | Action                                                                                                                                 | Observé                                                                                                                                                                        |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | API arrêtée, `/`                                                                                                                       | `h1` « Catalogue indisponible », texte et bouton « Réessayer » ; aucune recette de démonstration                                                                               |
| 2     | API toujours arrêtée, focus puis clic sur « Réessayer »                                                                                | pendant la requête : même bouton, `aria-busy="true"`, focus conservé ; après le 502 : même bouton, focus conservé, `aria-busy="false"`, pas de `disabled`, état d'erreur gardé |
| 3     | API démarrée, clic sur « Réessayer »                                                                                                   | catalogue affiché (`h1` « Smash Burger Signature & Frites Maison »), bouton parti                                                                                              |
| 4     | connexion par `/connexion`, « Créer Recette », « Tarte aux poireaux & lardons (Marmiton) »                                             | `import-url` 200 (extraction serveur réelle), champs remplis                                                                                                                   |
| 5     | « Publier sur RecetteFlix »                                                                                                            | `POST /api/recipes` 201 ; fenêtre fermée ; « Tarte aux poireaux et aux lardons » en tête du catalogue                                                                          |
| 6     | API relancée (store mémoire : la session du cookie n'existe plus), page non rechargée ; fenêtre d'ajout remplie à la main, « Publier » | `POST /api/recipes` 401 ; alerte « Votre session a expiré. Connectez-vous pour continuer. » ; fenêtre ouverte, titre conservé ; navbar passée en visiteur (« Se connecter »)   |
| 7     | « Tarte aux poireaux & lardons (Marmiton) » en visiteur                                                                                | `import-url` 401 ; même alerte ; aucun champ remplacé, pas de message « extraite avec succès » ; 2 `[aria-live]` sur la page                                                   |
| 8     | après chaque étape                                                                                                                     | `Object.keys(localStorage)` et `Object.keys(sessionStorage)` vides : aucune clé `recetteflix_*`                                                                                |
| 9     | 375 × 812 puis 1 024 × 768 (fenêtre d'ajout + alerte ; « Catalogue indisponible » à 375)                                               | aucun débordement (`scrollWidth` 375) ; alerte entre 16 et 359 px à 375 px, en bas à droite à 1 024 px ; voir « À arbitrer » en Implémentation T11                             |

Captures (navigateur intégré) : « Catalogue indisponible » à 800 px et 375 px, catalogue rechargé, recette
créée en tête du catalogue, fenêtre d'ajout avec l'alerte 401 à 375 px et 1 024 px. Console navigateur :
aucune exception Angular ; seules erreurs, « Failed to load resource » 502 (API arrêtée, provoqué),
401 (étapes 6 et 7, provoqué) et un `ERR_BLOCKED_BY_CLIENT` (ressource tierce bloquée par le navigateur).
Gate : `DATABASE_URL= pnpm check` vert (format, typecheck, lint, 373/373 front, 341/341 serveur, build).

Tranche 12 — surfaces déjà atteignables modifiées : navbar (« Créer Recette »), catalogue `/` (rechargement par lecteur, lien de l'état vide), fenêtre d'ajout (désormais une route), détail (Supprimer), écrans d'authentification (gardes, liens croisés). Verdict : **PASS**.

Steps (`pnpm exec ng serve --port 4300 --proxy-config <proxy vers 3999>`, API `DATABASE_URL= PORT=3999
ALLOWED_ORIGINS=http://localhost:4300 BETTER_AUTH_URL=http://localhost:4300 pnpm exec tsx server/index.ts`,
navigateur intégré, stockage vidé ; compte `verif-t12@example.test` créé, vérifié et auteur d'une recette « Gratin de Verif » par curl) :

| Étape | Action                                                                                                                        | Observé                                                                                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | visiteur sur `/`, clic « Créer Recette »                                                                                      | `/connexion?returnUrl=%2Frecettes%2Fnouvelle`, écran « Connexion »                                                                                        |
| 2     | email + mot de passe, « Se connecter »                                                                                        | `/recettes/nouvelle`, dialogue `aria-modal="true"` nommé « RECETTEFLIX STUDIO », focus sur le dialogue                                                    |
| 3     | rechargement complet de `/recettes/nouvelle` connecté                                                                         | la garde attend la session : dialogue ouvert, focus dedans, fond non défilé (`scrollTop` 0 après correctif ; 84 avant)                                    |
| 4     | depuis `/`, clic « Créer Recette » puis Échap                                                                                 | `/`, dialogue parti, focus sur « Créer Recette » (anneau visible)                                                                                         |
| 5     | détail de « Gratin de Verif » puis d'une recette de démonstration                                                             | bouton « Supprimer cette recette » présent sur la première, absent sur la seconde                                                                         |
| 6     | « Se déconnecter »                                                                                                            | requêtes : `sign-out` puis **une** `GET /api/recipes` ; navbar « Se connecter »                                                                           |
| 7     | connecté : `/connexion` ; `/inscription?returnUrl=%2Frecettes%2Fnouvelle` ; `/connexion?returnUrl=https%3A%2F%2Fevil.example` | `/` ; `/recettes/nouvelle` (dialogue ouvert) ; `/`                                                                                                        |
| 8     | 375 × 812                                                                                                                     | lien « Créer Recette » icône seule (44 × 32 px), nom accessible conservé (trouvé par nom) ; `scrollWidth` 375 ; dialogue entre 14 et 361 px, focus dedans |
| 9     | 1 024 × 768, `/recettes/nouvelle`                                                                                             | `scrollWidth` 1 009 (hors barre de défilement), dialogue centré, focus dedans                                                                             |

Captures (navigateur intégré) : connexion avec `returnUrl`, dialogue ouvert après connexion (avant et après `preventScroll`),
catalogue avec focus rendu à « Créer Recette », détail avec et sans Supprimer, `/` et dialogue à 375 px, dialogue à 1 024 px.
Console navigateur : aucune exception Angular ; seule erreur, un 415 provoqué par l'outillage de vérification (`fetch` de
déconnexion sans corps lancé à la main pour vider la session).
Gate : `DATABASE_URL= pnpm check` vert (format, typecheck, lint, 428/428 front, 341/341 serveur, build).

Tranche 13 — surfaces déjà atteignables modifiées : boutons favoris du héros, des cartes et du détail, rangée « Ma Liste », recette mise en avant ; nouvelle synchronisation des favoris avec le compte. Verdict : **PASS**.

Steps (`pnpm exec ng serve --port 4300 --proxy-config <proxy vers 3999>`, API `DATABASE_URL= PORT=3999
ALLOWED_ORIGINS=http://localhost:4300 BETTER_AUTH_URL=http://localhost:4300 pnpm exec tsx server/index.ts`,
navigateur intégré, stockage vidé ; compte `verif-t13@example.test` créé et vérifié par curl) :

| Étape | Action                                                                             | Observé                                                                                                                                                            |
| ----- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1     | 1 024 px, visiteur : bouton du héros (Smash Burger) puis d’une carte (Tiramisu)    | clé `["recette-1","recette-5"]`, toutes les cartes des deux recettes `aria-pressed="true"`, rangée « Ma Liste » apparue, **aucune** requête `/api/me/*`            |
| 2     | `/connexion`, email + mot de passe                                                 | retour à `/` ; requêtes `sign-in`, `get-session`, **un** `POST /api/me/favorites/merge` (200), aucun `GET /api/me/favorites` ; clé locale `null` ; mêmes 2 favoris |
| 3     | connecté : ajout Ramen, retrait Tiramisu ; puis rechargement                       | `PUT …/recette-3` 204, `DELETE …/recette-5` 204, clé toujours `null` ; après rechargement **un** `GET /api/me/favorites`, Smash Burger + Ramen pressés             |
| 4     | API arrêtée (proxy 502), ajout Bœuf Bourguignon                                    | bouton revenu à `aria-pressed="false"`, alerte « Le service est indisponible. Réessayez plus tard. », clé `null`                                                   |
| 5     | API relancée (store mémoire : compte recréé), connexion, ajout, « Se déconnecter » | avant : Bœuf Bourguignon pressé ; après : aucun bouton pressé, rangée « Ma Liste » absente, clé `null`, lien « Se connecter »                                      |
| 6     | 375 × 812, visiteur : bouton du héros puis « Détails »                             | bouton 48 × 48 px, `scrollWidth` 375 ; dans le détail, « Ma liste : Smash Burger Signature & Frites Maison » `aria-pressed="true"`                                 |

Captures (navigateur intégré) : catalogue à 1 024 px avec les deux favoris du visiteur ; alerte d’échec après coupure de l’API ;
héros à 375 px avec le bouton coché. Console navigateur : aucune exception Angular ; seule erreur, le 502 provoqué volontairement
à l’étape 4.
Gate : `DATABASE_URL= pnpm check` vert (format, typecheck, lint, 523/523 front, 341/341 serveur, build).

Tranche 13 (reprise) — surface déjà atteignable modifiée : liste affichée pendant la lecture des favoris du compte (rejeu des
bascules, favoris de l’appareil pendant la fusion). Verdict : **PASS**.

Steps (mêmes serveurs que ci-dessus, `ng serve` sur 4300 pointé sur un proxy local 3998 qui retarde de 12 s
`GET /api/me/favorites` et `POST /api/me/favorites/merge` ; compte `verif-t13@example.test` connecté, favori de compte
`recette-3` posé par `PUT`) :

| Étape | Action                                                                                                  | Observé                                                                                                                                                                    |
| ----- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | clé locale `["recette-6"]`, rechargement connecté                                                       | à 0,4 s, fusion en attente : seul « Ma liste : Bowl Thaï… » pressé, clé intacte ; à 12,4 s : union servie (5 recettes dont Bowl Thaï) pressée, clé `null`                  |
| 2     | clé vide, rechargement connecté ; à 0,5 s (lecture en attente), clic « Ma liste : Tarte aux poireaux… » | avant le clic : rien de pressé ; après le clic : Tarte aux poireaux pressée ; après la réponse (12 s) : liste du compte **et** Tarte aux poireaux pressées (6), clé `null` |

Captures : état des boutons (`aria-pressed`) relevé par script au navigateur intégré pendant et après chaque lecture
retardée. Console navigateur : non relue pendant cette reprise (aucune exception remontée par les scripts) ; dernière lecture, au premier Verify de la tranche, sans exception Angular.
Gate : `DATABASE_URL= pnpm check` vert (format, typecheck, lint, 535/535 front, 341/341 serveur, build).

Revue de PR (T1–T13, HEAD `7c48676`) — re-run par `code-reviewer` : la preuve de la reprise T13 ne relisait pas
la console et précédait les compléments (535 → 540 tests front). Verdict : **PASS**.

Steps (`DATABASE_URL= PORT=3998 ALLOWED_ORIGINS=http://localhost:4310 BETTER_AUTH_URL=http://localhost:4310 pnpm exec tsx server/index.ts` ;
`pnpm exec ng serve --port 4310` avec proxy `/api` → 3998 ; compte `revue@example.test` créé par `POST /sign-up/email`, vérifié
par le lien journalisé → 302 `/`) :

| Étape | Action                                    | Observé                                                                                                                                                                      |
| ----- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | `/` en visiteur, « Ma liste : Tiramisu… » | clé locale `["recette-5"]`, aucune requête `/api/me/*`                                                                                                                       |
| 2     | « Créer Recette »                         | redirection `/connexion?returnUrl=%2Frecettes%2Fnouvelle`                                                                                                                    |
| 3     | connexion email + mot de passe            | `sign-in` 200, `get-session`, **un** `POST /api/me/favorites/merge` 200 ; retour sur `/recettes/nouvelle` (dialogue) ; clé locale `null` ; `document.cookie` vide (HttpOnly) |
| 4     | Échap, puis lecture des boutons           | `/` ; Tiramisu `aria-pressed="true"`                                                                                                                                         |
| 5     | « Se déconnecter »                        | aucun bouton pressé, lien « Se connecter » présent                                                                                                                           |

Captures (navigateur intégré) : catalogue visiteur, `/connexion` avec `returnUrl`, dialogue d'ajout après connexion, catalogue
après déconnexion. Console navigateur : aucune erreur ni warning (seuls `[vite] connected` et « Angular is running in development mode »).

## Review code

**Verdict** : REJECTED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — `DATABASE_URL= pnpm check` exit 0 (prettier OK ; `tsc --noEmit` app + spec + server ; `eslint .` muet ; `ng test` 28 fichiers / 540 tests ; `vitest` serveur 13 fichiers / 341 tests ; `ng build` OK, initial 899 kB brut / 187 kB transfert, aucun dépassement de budget)
**Checks mécaniques** : 16 hit(s) — export-default immutabilite altitude presenter irreversible. Triés : `export-default` `vitest.server.config.ts:4` pré-existant + convention d'outil (levé) ; `immutabilite` `add-recipe-modal.ts:574-593` pré-existants (lignes déplacées seulement), `recipe.service.ts:106` faux positif (tri d'une copie), `recording-email-sender.ts:11` tableau privé d'un double de test exposé en `readonly` (levé) ; `irreversible` `local-favorites.storage.ts:27` voulu (CA6, vidage après fusion réussie) ; altitude/presenter advisory ci-dessous
**Warnings de gate** : (a) nouveau, induit par le diff — `ng test` émet 10× « Not implemented: HTMLCanvasElement's getContext() » : `axe-core` (ajouté par le diff) ne peut pas évaluer `color-contrast` sous jsdom ; la règle finit en `incomplete`, donc les tests axe « sans violation » ne prouvent rien sur le contraste (point 2)
**Rendu compilé** : ✅ (aucun composant à sélecteur attribut porteur de style ; `FavoriteToggle` est une directive sans style)
**Preuve de verify runtime** : ✅ (re-run par la revue ci-dessus, PASS, console propre)
**Score de mutation** : N/A (profil sans outil — commande de mutation à câbler)
**Conventions Angular 20+** : ❌ (point 3)
**Cross-platform** : ✅
**Tests** : ❌ (point 2)
**Sécurité** : ❌ (point 1)
**Alignement spec** : ✅ (écarts tracés dans `## Implémentation` ; deux imprécisions mineures ci-dessous)

**Tests notables** :

- ✨ `server/auth/auth-routes.spec.ts` — budgets de débit testés par route et par IP ; sonde de la revue : `/sign-in/email/`, `//sign-in/email`, casse modifiée, `%2F` ne contournent pas le limiteur (404 Better Auth), `?x=1` et `/./` restent limités.
- ✨ `server/db/migrations.spec.ts:146-254` — migrations jouées depuis le schéma déployé avec données, colonne `is_favorite` vérifiée intacte (expand réel).
- ⚠️ `src/app/app.spec.ts:198,281,515`, `src/app/features/recipes/ui/catalog-page.spec.ts:274` — `axe.run` sur les tags WCAG 2.2 AA sans traiter `incomplete` : le contraste n'est pas couvert (point 2).

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/features/auth/ui/sign-in-page.ts` — 256 LOC, franchit le seuil de 250 dans ce diff ; dérivation (3) × DOM (3) — candidat : sortir l'orchestration des trois méthodes de connexion (gardes de double clic, choix de l'alerte) dans une fonction pure à côté de `sign-in-failure.ts`.
- ⚠️ `add-recipe-modal.ts` (656 LOC / 436 l.), `recipe-detail-modal.ts` (420 / 333), `navbar.ts` (336 / 248), `row-slider.ts` (186 l.) — déjà au-dessus avant le diff, aggravés ou touchés ; découpe à planifier avec la phase UI (`<dialog>`, menu compte).

**Risque résiduel** (advisory, § 8) :

- réversibilité : code `continu` ; migrations Neon `irréversible` · monitoring : Vercel Observability « à mettre en place » — une régression qui passe les gates ne sera signalée que par un utilisateur.
- ⚠️ `server/db/migrations/0002_auth_tables.sql`, `0003_recipes_owner.sql`, `0004_favorites.sql` — additives (revert du code sans perte), mais jamais jouées sur une branche Neon jetable (dette connue) ; `0003` crée l'index sans `CONCURRENTLY` (verrou bref). Un revert du code après T13 ne restaure pas les favoris globaux : `is_favorite` n'est plus écrite depuis T4.
- ⚠️ `src/app/features/favorites/infra/local-favorites.storage.ts:27` — la clé locale est supprimée après fusion : un revert du front ne rend pas ces favoris à l'appareil (ils sont dans le compte).
- non couvert par les gates : Google de bout en bout (identifiants absents), envoi Resend réel, contraste WCAG.

**Mineurs (non bloquants)** :

- `src/app/features/recipes/domain/models/recipe.model.ts:5` — ré-export `RecipeContent` ajouté sans consommateur (barrel, toléré).
- Spec `## Implémentation` T13 : « plus de 500 favoris locaux → la fusion est refusée (422) » ; le serveur répond **400** (`validate('json', MergeFavoritesSchema)`), le front affiche le même message. Corriger le texte.
- `server/auth/session.spec.ts` prévu au plan (§ 2), non créé et non tracé ; `loadViewer`/`requireUser` sont couverts par `server/app.spec.ts`. Tracer l'écart.
- `pnpm audit --prod` : 1 moderate, `esbuild ≤ 0.24.2` via `better-auth > drizzle-kit > @esbuild-kit/*` (serveur de dev seulement) ; chemin ajouté par le diff, sans impact runtime.
- Dettes connues rappelées : `core/` → `features/` (`RecipeService`), modales sans piège à focus, toasts sans fermeture, catalogue vide pendant le rechargement de session, menu compte tablette, migrations non jouées sur Neon, identifiants Resend/Google et domaine de prod absents.

**Points à corriger** :

1. `server/auth/email-templates.ts:30` et `:55` (bloquant, sécurité, chemin critique) — le `name` saisi à l'inscription (`z.string()` sans borne côté Better Auth) est inséré tel quel dans la partie texte des emails de vérification et de réinitialisation. L'inscription envoie l'email de vérification à **n'importe quelle adresse** : un tiers fait partir, depuis le domaine de l'application, un message à une victime avec un texte libre (« Bonjour <votre compte est suspendu, allez sur https://evil.example> »). L'échappement HTML ne protège que la partie HTML. Correction : retirer le nom des gabarits envoyés avant vérification (« Bonjour, »), ou valider le nom côté serveur (longueur max, pas d'URL ni de saut de ligne) avant Better Auth, par exemple un `validate('json', …)` sur `/sign-up/email` dans `auth-routes.ts`. Test : une inscription avec un nom porteur d'URL et de sauts de ligne ne doit pas retrouver ce texte dans l'email capturé, ou doit répondre 400.
2. `src/app/app.spec.ts:198,281,515`, `src/app/features/recipes/ui/catalog-page.spec.ts:274` (bloquant, warning (a)) — rendre le trou de couverture explicite : exclure `color-contrast` des `axe.run` (`rules: { 'color-contrast': { enabled: false } }`) et noter dans la spec que le contraste se vérifie ailleurs (navigateur, revue design). Les 10 warnings jsdom disparaissent, et un vert axe cesse de laisser croire que le contraste est vérifié.
3. `server/testing/cookies.ts:7` (bloquant mineur, convention) — `parseSetCookie` est exporté sans consommateur hors du fichier (seul usage : `setCookies`, l. 18). Retirer `export`.
