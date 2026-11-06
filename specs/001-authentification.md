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
