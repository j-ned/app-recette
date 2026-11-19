# 016 — Dettes de sécurité et de données personnelles

## Description

### Contexte

Les revues des specs 004 bis, 013, 014 et 015 ont relevé des dettes qui touchent à la sécurité ou
aux données personnelles, laissées hors de leur périmètre. Avec la messagerie (spec 015), le
traitement de données personnelles s'est étendu ; l'utilisateur a demandé le 2026-11-19 de solder
ces dettes avant toute nouvelle fonction. La page `/confidentialite` complète (spec 015, tranche 1)
reste bloquée en attente d'informations de l'utilisateur et n'est pas l'objet de cette spec.

### Dettes à solder

1. **Journaux de Better Auth** (revue 015) : sur `/api/auth/**`, la bibliothèque journalise
   elle-même ses erreurs non-API, potentiellement avec les paramètres d'une requête SQL en échec
   (email, jetons), sans passer par `onError` (corrigé pour le reste de l'API en spec 015).
2. **Table `rate_limits` jamais purgée** (inventaire 015, § 11) : les clés `bucket:IP` et les
   empreintes d'email y restent sans limite de durée, alors que les fenêtres ne durent qu'une
   minute.
3. **Photo d'une recette masquée** (revue 004 bis) : la photo d'une recette masquée par la
   modération reste servie à qui connaît son adresse (objet R2 public, cache immuable).
4. **Course à la suppression de compte** (revue 013) : une requête concurrente pendant la
   suppression d'un compte peut laisser un groupe sans propriétaire.

### Décisions de l'utilisateur (2026-11-19, après le plan technique)

- Cache CDN des photos publiques borné à **1 h** (le navigateur garde 1 an) ; purge immédiate
  possible à la main par étiquette depuis Vercel ; la purge automatique au masquage (dépendance
  `@vercel/functions`) est hors périmètre.
- Les photos des recettes de groupe ou privées restent accessibles à qui connaît leur adresse
  (risque accepté par ADR-0019) : **pas dans cette spec**.
- Purge de `rate_limits` **quotidienne** (adresses IP gardées au plus 26 h).
- Chiffrement des jetons OAuth Google : spec dédiée, hors périmètre.

### Critères d'acceptation

- **CA1 — Journaux d'authentification** : aucune donnée personnelle (email, nom, jeton, mot de
  passe, paramètre SQL) n'apparaît dans un journal émis lors d'une erreur sur `/api/auth/**` ;
  le journal reste exploitable (type d'erreur, route, code) ; les réponses au client ne changent
  pas.
- **CA2 — Purge de la limitation de débit** : les lignes de `rate_limits` dont la fenêtre est
  close depuis plus qu'une durée courte (à fixer au plan) sont effacées automatiquement ; aucune
  limite de débit en cours n'est affectée ; la durée est déclarée pour la future page de
  confidentialité.
- **CA3 — Photo d'une recette masquée** : tant qu'une recette est masquée, sa photo n'est plus
  servie à qui n'a pas le droit de lire la recette (auteur et administration exceptés, selon la
  spec 004 bis) ; rétablir la recette rend la photo de nouveau visible ; le mécanisme et son coût
  (cache, CDN, R2) sont tranchés au plan.
- **CA4 — Suppression de compte concurrente** : quelle que soit la requête concurrente (adhésion,
  départ, transfert), aucun groupe ne se retrouve sans propriétaire après la suppression d'un
  compte ; prouvé sur un vrai Postgres.
- **CA5 — Qualité** : chaque correction a un test de régression nommé d'après le symptôme, vu
  rouge avant le correctif ; migration éventuelle additive, répétée sur une branche Neon jetable
  puis appliquée en production avant la fusion avec l'accord de l'utilisateur ; aucune
  régression de bundle.

### Hors périmètre

- Page `/confidentialite` complète et export des données personnelles (portabilité).
- Jetons OAuth Google stockés en base (comportement par défaut de Better Auth), sauf si le plan
  montre une correction triviale.
- Monitoring d'erreurs (Vercel Observability).

## Plan technique

Décisions structurantes : cf. ADR-0021 (`docs/adr/0021-photo-d-une-recette-masquee-retenue-a-la-route-cache-cdn-borne.md`)
et ADR-0022 (`docs/adr/0022-effacement-de-compte-barriere-d-adhesion-sous-verrou-de-quota.md`),
statut « proposé ». S'appuie sur ADR-0009 (effacement idempotent, sans transaction), ADR-0011
(inventaire des photos), ADR-0017 (portée de lecture, masquage), ADR-0018 (verrous : quota puis
groupe), ADR-0019 (risque accepté des photos de groupe), ADR-0020 (purge par tâche GitHub).

Vérifié dans le code installé (`better-auth` 1.7.18, `better-call` 1.4.5, `@better-auth/core`
1.7.18) et dans la documentation Vercel (CDN, en-têtes de cache, purge par étiquette).

**Écarts relevés dans la `## Description`** :

- Dette 2 : les fenêtres ne durent pas toutes une minute. Le budget d'emails **par adresse**
  (`auth-email:<sha256>`, `server/auth/auth.ts`) a une fenêtre d'**une heure** ; la table ne
  stocke pas la durée de fenêtre. La durée de conservation est donc calculée sur la plus longue
  fenêtre (§ 3, T2).
- CA4 cite un « transfert » : il n'existe pas de route de transfert explicite ; la propriété se
  transmet au départ du propriétaire (`leave`, `decideLeave`). Le transfert est couvert par ce
  chemin.
- CA1 : « les réponses au client ne changent pas » est tenu pour le statut et pour toute réponse
  d'erreur attendue (4xx) ; une erreur **non gérée** passait par un 500 au corps vide, elle
  devient le 500 `application/problem+json` « Erreur interne » du reste de l'API (§ 4). Même
  statut, aucune donnée ; le front traite les deux à l'identique (`toAppError` : `default` →
  `{ kind: 'server' }`).

### 1. Architecture

Quatre corrections indépendantes, toutes côté serveur et exploitation ; aucun fichier front.

```
T1 Journaux d'auth
  Better Auth ── options.logger = betterAuthLogger (niveau warn, arguments passés par loggable)
             └─ options.onAPIError.throw = true ── erreur non-API relancée hors du routeur
  Hono /api/auth/* ── auth.handler ── (erreur) ── app.onError ── loggable ── 500 problem

T2 Purge de rate_limits
  GitHub Actions (quotidien, workflow existant messages-retention.yml, 2ᵉ étape)
     └─ scripts/purge-rate-limits.mts ── runRateLimitRetention({ limiter, clock })
           └─ RateLimitRetention.purgeBefore(cutoff) ── DELETE … WHERE window_start < $cutoff

T3 Photo d'une recette masquée
  GET /photos/recipes/<id>.<ext> ── photoRoutes
     ├─ RecipeStore.hiddenWithPhoto(url) = [] ── R2 ── 200 public (navigateur 1 an, CDN 1 h, étiquette)
     └─ ≠ [] ── auth.getViewer ── RecipeStore.getById(id, readScopeOf(viewer))
            ├─ lisible (auteur, admin) ── R2 ── 200 private, no-store
            └─ sinon ── 404 private, no-store (R2 non lu)
  GET /photos/avatars/* ── inchangé (aucune recherche)

T4 Suppression de compte concurrente
  eraseAccountData ── photos ── groups.leaveAll(u, at)
                                  ├─ tx : verrou de quota(u) → UPSERT account_erasures(u, at)
                                  └─ lecture des adhésions → leave(g) par groupe (inchangé)
  create / join ── tx : verrou de quota(u) → lecture account_erasures(u) → refus `account-closing`
```

- **T1 — Journaux Better Auth.** Trois chemins de journalisation existent dans la bibliothèque
  installée, vérifiés :
  1. `ctx.logger.*` (instance créée par `createLogger(options.logger)`) : erreurs capturées puis
     journalisées par la bibliothèque, par exemple `"Failed to create user", e` à l'inscription
     (`api/routes/sign-up.mjs:230-231`, `e` = erreur Drizzle portant email et nom dans ses
     `params`) ou `"Failed to run background task:", e` (`context/create-context.mjs`). L'option
     **`logger.log(level, message, ...args)`** (type `Logger` de `@better-auth/core/env`)
     remplace la sortie console : seul point d'interception de ces appels. **Décision** :
     `betterAuthLogger` = `{ level: 'warn', log }` ; `log` écrit sur `console.error`
     (`error`) ou `console.warn` (autres niveaux) une entrée
     `{ source: 'better-auth', level, message, details: args.map(loggable) }`. Le niveau `warn`
     est explicite : il exclut `logger.info("Sign-up attempt for existing email: ${email}")`
     (le filtre de niveau est appliqué **avant** l'appel de `log`, `env/logger.mjs`).
  2. Le gestionnaire d'erreur du routeur (`api/index.mjs:197-219`) : sans option, il journalise
     `e.message` brut (qui, pour une `DrizzleQueryError`, recopie les paramètres) ou l'erreur
     entière. **Puis** `better-call` (`router.mjs:84-96`) refait un
     `console.error('# SERVER_ERROR: ', error)` **brut, hors de tout logger**, pour toute erreur
     non-API. `onAPIError.onError` seul ne suffit donc pas (le second journal reste).
     **Décision** : `onAPIError: { throw: true }` — le gestionnaire relance avant toute
     journalisation ; le routeur rend une `APIError` en réponse (inchangé) et relance toute autre
     erreur hors de `auth.handler`. Elle remonte alors par la route joker d'`authRoutes` jusqu'à
     `app.onError`, qui journalise `{ method, path, error: loggable(error) }` et répond 500
     problem. `throw` n'est lu nulle part ailleurs dans la bibliothèque (vérifié : les
     redirections OAuth lisent `errorURL`, pas `throw`).
  3. Hors de toute configuration : `console.error(error)` brut dans la jointure de repli de
     l'adaptateur (`@better-auth/core/dist/db/adapter/factory.mjs:392-396`), sur échec de la
     requête qui relit l'utilisateur d'une session ou les comptes d'un utilisateur. Ses paramètres
     sont des **identifiants** (`user_id`, `id`), jamais email, nom ni jeton. **Résidu accepté**
     (§ 9) : un identifiant opaque est déjà ce que le journal de sécurité écrit.
     Les erreurs levées par nos propres appels `auth.api.*` / `internalAdapter.*` (hors routeur)
     remontaient déjà jusqu'à `app.onError`.
- `loggable` (aujourd'hui privé dans `server/app.ts`) devient le **seul** sérialiseur d'erreur
  du serveur : déplacé tel quel dans `server/error-log.ts`, importé par `app.ts` et par
  `auth-log.ts` (réutilisation, aucune seconde politique).
- **T2 — Purge.** Port séparé `RateLimitRetention` (le middleware ne voit que `RateLimiter`) ;
  implémenté par le limiteur mémoire et le limiteur Drizzle (même objet, type
  `RateLimiter & RateLimitRetention`), soumis à la suite de contrat existante. Exécutée par
  l'étape ajoutée au workflow quotidien existant (§ 4). **Purge paresseuse à l'écriture
  rejetée** : chaque requête limitée (toutes les écritures, l'auth) paierait une instruction de
  plus (ou une CTE `DELETE` sur la même table que l'`INSERT … ON CONFLICT`, où une même ligne
  modifiée deux fois dans une instruction est imprévisible), et toutes les instances
  verrouilleraient les mêmes lignes périmées en même temps. Gain nul pour la vie privée face à
  un passage quotidien (l'écart est de quelques heures).
- **T3 — Photo masquée.** La photo est déjà servie par une route contrôlée (`/photos/*` →
  fonction, bucket privé, spec 008) : la correction est un contrôle d'accès **sur le chemin
  d'échec de cache** et un cache CDN **borné**. Options comparées et rejetées : § 9 et ADR-0021.
  La règle de lecture est celle d'ADR-0017, réutilisée par `getById(id, readScopeOf(viewer))` —
  aucune seconde traduction du prédicat. Route extraite d'`app.ts` vers
  `server/images/photo-routes.ts` (précédent `uploadRoutes`).
- **T4 — Course.** Scénario reproduit depuis le code (§ 6) ; correction par **barrière
  d'adhésion** posée sous le verrou consultatif de quota déjà pris par `create` et `join`
  (ADR-0018, décision 4) : même premier verrou, aucun nouvel ordre, aucun cycle possible.
- **Landmarks / presenter / sous-composants** : sans objet (aucune surface UI).

### 2. Fichiers à créer / modifier

T1 — journaux d'authentification :

| Fichier                              | Action     | Rôle                                                                                                                               |
| ------------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `server/error-log.ts`                | créer      | `loggable(error)` et ses aides (`driverCause`, `nestedErrors`, `carriesQueryError`), **déplacés sans changement** depuis `app.ts`. |
| `server/app.ts`                      | modifier   | Import de `loggable` ; `onError` inchangé.                                                                                         |
| `server/auth/auth-log.ts`            | créer      | `betterAuthLogger: NonNullable<BetterAuthOptions['logger']>` (`level: 'warn'`, `log`).                                             |
| `server/auth/auth.ts`                | modifier   | `logger: betterAuthLogger`, `onAPIError: { throw: true }`.                                                                         |
| `server/auth/auth-log.spec.ts`       | créer (qa) | § 8, T1.                                                                                                                           |
| `server/unhandled-error-log.spec.ts` | inchangé   | Doit rester vert sans modification (preuve du déplacement de `loggable`).                                                          |

T2 — purge de `rate_limits` :

| Fichier                                    | Action         | Rôle                                                                                                                                                                                                                                     |
| ------------------------------------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/rate-limit.ts`                     | modifier       | `RATE_LIMIT_WINDOWS`, `RateLimitWindowMs`, `RATE_LIMIT_RETENTION_MS`, `rateLimitCutoff(nowMs)` ; `RateLimitHit.windowMs` et `RateLimitOptions.windowMs` typés `RateLimitWindowMs` ; port `RateLimitRetention` ; mémoire : `purgeBefore`. |
| `server/rate-limit-retention.ts`           | créer          | `runRateLimitRetention({ limiter, clock })` → `{ rateLimits: number }` (précédent `runRetention`).                                                                                                                                       |
| `server/db/drizzle-rate-limiter.ts`        | modifier       | `purgeBefore(cutoff)` : une instruction, compte rendu sans rapatrier les clés (`WITH d AS (DELETE … RETURNING 1) SELECT count(*)`).                                                                                                      |
| `server/app.ts`, `server/auth/auth.ts`     | modifier       | `MINUTE_MS` / `HOUR_MS` tirés de `RATE_LIMIT_WINDOWS` (une seule source).                                                                                                                                                                |
| `scripts/database-url.mts`                 | créer          | `requiredDatabaseUrl(purpose)` (Zod, refus explicite) et `redactedFor(url)` : extraits de `purge-expired-messages.mts`, second consommateur.                                                                                             |
| `scripts/purge-expired-messages.mts`       | modifier       | Utilise `database-url.mts` ; comportement inchangé.                                                                                                                                                                                      |
| `scripts/purge-rate-limits.mts`            | créer          | `createDatabase` + `createDrizzleRateLimiter` + `runRateLimitRetention` ; une ligne JSON `{ purged: { rateLimits: n } }` (aucune clé, aucune IP) ; code de sortie non nul sur erreur.                                                    |
| `.github/workflows/messages-retention.yml` | modifier       | `name: Conservation des données` ; seconde étape « Purger les compteurs de débit » (`if: ${{ !cancelled() }}`, même `DATABASE_URL`) ; fichier, horaire, environnement et `concurrency` inchangés.                                        |
| `server/rate-limit.spec.ts`                | modifier (qa)  | Contrat `purgeBefore` (mémoire + PGlite).                                                                                                                                                                                                |
| `server/rate-limit-retention.spec.ts`      | créer (qa)     | Runner avec horloge figée ; propriété de la constante.                                                                                                                                                                                   |
| `specs/015-messagerie-interne.md` § 11     | modifier (doc) | Lignes « Envois d'emails limités » et « Limitation de débit » : durée de T2 au lieu de « sans limite » ; § 10 point 12 soldé pour `rate_limits`.                                                                                         |

T3 — photo d'une recette masquée :

| Fichier                                     | Action        | Rôle                                                                                                                                                           |
| ------------------------------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/images/photo-routes.ts`             | créer         | `photoRoutes({ photos, store, auth })` : route `/:folder/:file` et jokers 404 **déplacés** d'`app.ts`, décision d'accès, constantes d'en-têtes (§ 4).          |
| `server/app.ts`                             | modifier      | `app.route('/photos', photoRoutes(deps))` à la place du bloc inline (même position, avant `/api/auth`).                                                        |
| `server/images/photo-library.ts`            | modifier      | `recipePhotoUrlAt(key): string \| null` — adresse publique d'une clé définitive `recipes/…`, `null` pour toute autre (avatar, `tmp/`, clé invalide).           |
| `server/store.ts`                           | modifier      | Port `hiddenWithPhoto(imageUrl): Promise<readonly string[]>` (identifiants des recettes **masquées** dont `imageUrl` est cette adresse, au plus 10) ; mémoire. |
| `server/db/drizzle-store.ts`                | modifier      | `SELECT id FROM recipes WHERE hidden_at IS NOT NULL AND image_url = $1 LIMIT 10` (index partiel existant `recipes_hidden_at_idx`).                             |
| `server/images/photo-serving.spec.ts`       | modifier (qa) | Nouveaux en-têtes de la photo publique.                                                                                                                        |
| `server/images/hidden-recipe-photo.spec.ts` | créer (qa)    | § 8, T3.                                                                                                                                                       |
| `server/store.spec.ts`                      | modifier (qa) | Contrat `hiddenWithPhoto`.                                                                                                                                     |
| `docs/adr/0021-…`                           | créé          | Décision et alternatives.                                                                                                                                      |

T4 — suppression de compte concurrente :

| Fichier                                                                               | Action        | Rôle                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/db/schema.ts`                                                                 | modifier      | Table `account_erasures` (§ 3).                                                                                                                                                         |
| `server/db/migrations/0013_*.sql` + `meta/0013_snapshot.json` + `meta/_journal.json`  | générer       | `pnpm db:generate`, jamais écrits à la main ; SQL relu contre § 3.                                                                                                                      |
| `server/groups/group-rules.ts`                                                        | modifier      | `ACCOUNT_ERASURE_BARRIER_MS`, `isClosing(startedAt, at)` (pur) ; `decideCreation` et `decideJoin` prennent `accountClosing` et rendent `account-closing` **avant** tout autre motif.    |
| `server/groups/group-store.ts`                                                        | modifier      | `CreationOutcome` et `JoinOutcome` gagnent `{ kind: 'account-closing' }` ; port `leaveAll(userId, at: Date)` ; mémoire : barrière en `Map`.                                             |
| `server/db/drizzle-group-store.ts`                                                    | modifier      | `closeMembershipsOf(tx, userId, at)` (verrou de quota → upsert) ; `create` et `join` relisent la barrière **après** `lockQuotaOf` ; `leaveAll` pose la barrière puis lit les adhésions. |
| `server/groups/group-routes.ts`                                                       | modifier      | `account-closing` → 409 `ACCOUNT_CLOSING` (création et adhésion ; `switch` exhaustif).                                                                                                  |
| `server/account/account-erasure.ts`                                                   | modifier      | Port `clock: Clock` ; `groups.leaveAll(userId, new Date(clock.now()))`.                                                                                                                 |
| `server/compose.ts`, `server/testing/*` (harnais qui construisent `eraseAccountData`) | modifier      | Passent l'horloge.                                                                                                                                                                      |
| `scripts/account-erasure-race-smoke.mts`                                              | créer         | Essai réel Neon (§ 8, T4), précédent `groups-transactions-smoke.mts`.                                                                                                                   |
| `.github/workflows/db-migrate.yml`                                                    | modifier      | Étape « Éprouver la barrière d'effacement (WebSocket Neon) » dans le job `repetition`, après les deux essais existants.                                                                 |
| `server/db/migrations.spec.ts`                                                        | modifier (qa) | Table, clé, cascade, 0000 → 0013 sans perte.                                                                                                                                            |
| `server/group-store.spec.ts`                                                          | modifier (qa) | Contrat de la barrière (mémoire + PGlite).                                                                                                                                              |
| `server/account/account-erasure-race.spec.ts`                                         | créer (qa)    | Régression bout en bout (PGlite, Better Auth réel).                                                                                                                                     |
| `docs/adr/0022-…`                                                                     | créé          | Décision et alternatives.                                                                                                                                                               |

### 3. Modèles de données

Immutabilité stricte (profil) : toutes les formes nouvelles sont `readonly` / `as const`.

**T2 — contrainte structurelle encodée dans le type** :

```ts
export const RATE_LIMIT_WINDOWS = { minute: 60_000, hour: 3_600_000 } as const;
export type RateLimitWindowMs = (typeof RATE_LIMIT_WINDOWS)[keyof typeof RATE_LIMIT_WINDOWS];
/** Plus longue fenêtre + une heure de marge : une ligne plus ancienne a toujours sa fenêtre close. */
export const RATE_LIMIT_RETENTION_MS = 2 * RATE_LIMIT_WINDOWS.hour;
export const rateLimitCutoff = (nowMs: number) => nowMs - RATE_LIMIT_RETENTION_MS;

export interface RateLimitRetention {
  /** Efface les compteurs dont la fenêtre a commencé avant `windowStart` ; rend leur nombre. */
  purgeBefore(windowStart: number): Promise<number>;
}
```

Une fenêtre plus longue que la conservation est **non représentable** : `windowMs` n'accepte
que les membres de `RATE_LIMIT_WINDOWS`, et un test épingle
`max(RATE_LIMIT_WINDOWS) < RATE_LIMIT_RETENTION_MS`. Ajouter une fenêtre de 3 h casse ce test,
pas la production.

Calcul : purge des lignes de `window_start < now − 7 200 000 ms`. Une fenêtre d'une heure
commencée il y a plus de 2 h est close depuis plus d'1 h ; une fenêtre d'une minute, depuis plus
d'1 h 59. Le passage étant quotidien, une ligne vit au plus `2 h + 24 h = 26 h` après le début
de sa dernière fenêtre (plus le retard éventuel du `schedule:` GitHub). **Durée déclarée pour la
future politique** : « effacés chaque jour ; un compteur ne survit pas plus de 26 heures à la
dernière requête comptée ». Aucune migration : `rate_limits_window_start_idx` (btree,
`0001`) sert le `DELETE` par intervalle.

**T3** : aucun modèle, aucune migration. `hiddenWithPhoto` lit `recipes.image_url` et
`hidden_at` existants.

**T4 — `account_erasures`** (migration `0013`, additive) :

```ts
export const accountErasures = pgTable('account_erasures', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  startedAt: timestamp('started_at', { withTimezone: true, precision: 3 }).notNull(),
});
```

- Une ligne par compte en cours d'effacement, effacée par la cascade quand la ligne `users`
  disparaît. Une suppression avortée la laisse (identifiant + date) jusqu'à la relance ou la
  suppression effective ; elle n'a plus d'effet passé `ACCOUNT_ERASURE_BARRIER_MS`.
- `ACCOUNT_ERASURE_BARRIER_MS = 10 * 60_000` : doit dépasser la durée maximale d'une requête
  (`maxDuration: 30` s dans `vercel.json`), sinon une barrière expirerait pendant l'effacement
  qu'elle protège ; 10 min = 20 × cette durée. Au-delà, un effacement interrompu ne bloque plus
  les groupes du compte.
- `isClosing(startedAt: Date | null, at: Date): boolean` =
  `startedAt !== null && at.getTime() - startedAt.getTime() < ACCOUNT_ERASURE_BARRIER_MS`.
- Issues : `type CreationOutcome = … | { readonly kind: 'account-closing' }` ;
  `JoinOutcome` idem. Le `switch` des routes les rend exhaustives à la compilation.

### 4. API, réactivité et comportements

**T1** :

- Inscription dont l'écriture en base échoue : réponse inchangée (422
  `FAILED_TO_CREATE_USER` de la bibliothèque) ; journal = une entrée
  `{ source: 'better-auth', level: 'error', message: 'Failed to create user', details: [<loggable>] }`
  où `<loggable>` est `{ name: 'DrizzleQueryError', query, cause: { name, code, message } }`.
- Erreur non gérée sur `/api/auth/**` (ex. échec d'une requête dans `update-user`, ou dans
  `eraseAccountData` appelé par `beforeDelete`) : journal `Erreur non gérée` `{ method, path,
error: loggable(error) }` (le journal existant de l'API, désormais commun) ; réponse 500
  problem « Erreur interne ».
- `APIError` (4xx et 5xx explicites de la bibliothèque) : réponse inchangée (`toResponse`).
  Elles ne sont plus journalisées par la bibliothèque ; la ligne du journal de requêtes Hono
  (`POST /api/auth/… 4xx/5xx`) garde route et statut.

**T2** : aucun changement d'API. `RateLimitResult` et `Retry-After` inchangés (une limite en
cours n'est jamais purgée : la ligne de fenêtre courante a `window_start ≥ now − 60 s` ou
`≥ now − 1 h`, toujours après la borne).

**T3 — `GET /photos/:folder/:file`** :

| Cas                                                                           | Statut | `Cache-Control`                             | `Vercel-CDN-Cache-Control` | `Vercel-Cache-Tag` | R2 lu               |
| ----------------------------------------------------------------------------- | ------ | ------------------------------------------- | -------------------------- | ------------------ | ------------------- |
| Avatar, ou photo de recette sans recette masquée                              | 200    | `public, max-age=31536000, immutable`       | `max-age=3600`             | `photo-<uuid>`     | oui                 |
| Photo d'une recette masquée, lecteur qui peut lire la recette (auteur, admin) | 200    | `private, no-store`                         | —                          | —                  | oui                 |
| Photo d'une recette masquée, autre lecteur (anonyme, membre)                  | 404    | `private, no-store`                         | —                          | —                  | non                 |
| Clé invalide, objet absent, `photos` non configuré                            | 404    | inchangé (`public, max-age=0, s-maxage=60`) | —                          | —                  | selon le cas actuel |

- Ordre : `recipePhotoUrlAt(key)` (pur) → si `null` (avatar, clé invalide) : chemin actuel ;
  sinon `hiddenWithPhoto(url)` → si vide : chemin public ; sinon `auth.getViewer` puis
  `getById(id, readScopeOf(viewer))` sur chaque identifiant (≤ 10, en pratique 1) → lisible si au
  moins un ; R2 n'est lu qu'ensuite.
- `s-maxage` disparaît de `Cache-Control` : Vercel transmet `Cache-Control` tel quel au client dès
  que `Vercel-CDN-Cache-Control` est posé ; le cache partagé est piloté par ce dernier (consommé
  et retiré par Vercel). Le navigateur garde 1 an.
- 404 d'une photo retenue : **même corps** problem que la photo inconnue ; seuls les en-têtes de
  cache diffèrent (`no-store` contre `s-maxage=60`). Ne révèle rien que le demandeur ne sache
  déjà (il a l'adresse, tirée au hasard) ; la mettre en cache partagé empêcherait l'auteur, dont
  la requête porte le même chemin, de la voir.
- `Vercel-Cache-Tag: photo-<uuid>` : permet une éviction **immédiate et manuelle** d'une photo
  (tableau de bord Vercel « CDN › Caches › Purge », ou `vercel cache dangerously-delete --tag
photo-<uuid>`) quand l'administration masque une recette pour sa photo — aucune dépendance,
  aucun secret. Étiquette ≤ 256 octets, sans virgule (limites Vercel).
- Rétablir : la réponse retenue n'étant jamais en cache partagé, la requête suivante atteint la
  fonction et sert la photo publique.

**T4 — routes de groupe** : `POST /api/groups` et l'adhésion par lien gagnent 409
`ACCOUNT_CLOSING` (« Compte en cours de suppression »). Seule la session d'un compte en cours
d'effacement peut l'obtenir ; aucune interface ne l'affiche spécifiquement (`toAppError` →
`conflict`). Aucune autre route ne change.

Réactivité front : sans objet.

### 5. État partagé & coordination

Aucun store, facade ni gateway front. Ports serveur : `RateLimitRetention` (nouveau, séparé de
`RateLimiter` : le middleware n'a pas à pouvoir purger) ; `RecipeStore.hiddenWithPhoto` ;
`GroupStore.leaveAll(userId, at)` ; `PhotoLibrary.recipePhotoUrlAt`. Chaque port de persistance
modifié passe sa suite de contrat (mémoire + PGlite). Horloge injectée (`Clock`) partout où le
temps décide (cutoff de T2, barrière de T4).

### 6. Sécurité, concurrence, rendu

**T4 — scénario reproduit depuis le code** (`account-erasure.ts`, `drizzle-group-store.ts`,
`better-auth/dist/api/routes/update-user.mjs:330-336`, `db/internal-adapter.mjs:257-271`) :

1. Ève demande la suppression de son compte. Better Auth appelle `beforeDelete` →
   `eraseAccountData` : photos, puis `leaveAll(ève)` lit ses adhésions (**instantané**) et quitte
   chaque groupe, une transaction par groupe ; puis messages, favoris, votes, commentaires,
   recettes. Ensuite seulement `internalAdapter.deleteUser` efface sessions, comptes liés, puis
   la ligne `users` (trois instructions sans transaction) ; la cascade
   `group_members.user_id → users` efface toute adhésion restante **sans succession**.
2. Entre la lecture de l'instantané et le `DELETE users`, la session d'Ève reste valide. Une
   requête concurrente (autre onglet, autre appareil, ou requête partie juste avant) :
   - **adhère** à « Famille Martin » par un lien (`join`, rôle `member`, plus petit `seq` après
     la propriétaire Ana) ; Ana quitte le groupe (ou supprime elle-même son compte) :
     `decideLeave` désigne Ève héritière ; la cascade efface l'adhésion d'Ève → **groupe sans
     propriétaire** (avec membres), ou **sans aucun membre** si Ève était seule après Ana ;
   - **crée** un groupe : Ève propriétaire seule ; la cascade laisse une ligne `groups` sans
     membre, invisible et jamais purgée.
     Les verrous d'ADR-0018 ne protègent pas : `leaveAll` ne prend aucun verrou avant sa lecture,
     et `join` / `create` ne consultent rien qui signale l'effacement.

**Correction** : `leaveAll(u, at)` ouvre d'abord une transaction `lockQuotaOf(tx, u)` →
`INSERT INTO account_erasures … ON CONFLICT (user_id) DO UPDATE SET started_at = excluded.started_at`,
validée **avant** la lecture des adhésions. `create` et `join` lisent la barrière juste après
`lockQuotaOf` (dans leur transaction, `READ COMMITTED` : instantané pris après l'attente du
verrou) et rendent `account-closing` si `isClosing`.

- Une adhésion ou création validée **avant** la barrière est visible de la lecture des adhésions
  (qui suit la validation de la barrière) : `leaveAll` la traite par `leave`, succession comprise.
- Une adhésion ou création qui attend le verrou de quota pendant la pose de la barrière la voit
  et est refusée ; une qui le tenait déjà fait attendre la barrière, puis est vue par la lecture.
- Un héritage reçu par Ève pendant `leaveAll` porte sur une adhésion existante, donc dans
  l'instantané : traité quand `leaveAll` atteint ce groupe (verrou du groupe, ordre inchangé).
- Ordre des verrous : quota → groupe, inchangé ; la barrière ne prend que le quota ; aucune
  transaction ne tient deux verrous de quota. Pas de cycle.
- **Contrainte en base envisagée et rejetée** (ADR-0022) : `group_members.user_id` en
  `RESTRICT` ferait échouer le `DELETE users` **après** que Better Auth a déjà effacé sessions et
  comptes liés (instructions séparées, sans transaction) : compte orphelin sans moyen de
  connexion. Déclencheur de succession en PL/pgSQL : règle dupliquée hors de `decideLeave`,
  risque d'interblocage avec `join` (groupe puis `users` contre `users` puis groupe), même
  conséquence si le `DELETE users` est la victime.

**T3** : 404 identiques en corps ; aucune information de modération dans la réponse ; R2 non
sollicité pour un refus. **T1** : `loggable` reste exhaustivement testé
(`unhandled-error-log.spec.ts`). **T2** : la sortie du script ne contient que des comptes.

### 7. Bibliothèques

Aucune dépendance ajoutée. Rejeté : `@vercel/functions` (`dangerouslyDeleteByTag`) pour une
éviction automatique au masquage — nouvelle dépendance, contexte de requête Vercel à vérifier
dans le bundle `api/_bundle`, limites de débit de purge ; l'étiquette posée en T3 la rend
possible plus tard sans changer les réponses (question 2, § 10). Réutilisés : `loggable`,
`createAuthMiddleware` non touché, `BetterAuthOptions` (type exporté par `better-auth`),
`readScopeOf`, `getById`, `lockQuotaOf`, `runRetention` (modèle), `redacted` (extrait),
`migratedPglite`, `pgliteHarness`, scènes PGlite existantes.

### 8. Stratégie de test (contrat pour `qa`)

**T1** (`server/auth/auth-log.spec.ts`, PGlite migré, Better Auth Drizzle réel, `console.*`
espionnés comme dans `unhandled-error-log.spec.ts`, fonction `everythingIn` réutilisée — à
extraire dans `server/testing/` si un second fichier l'emploie) :

- Échec réel injecté par une contrainte ajoutée au schéma **dans le test**
  (`ALTER TABLE users ADD CONSTRAINT … CHECK (name <> '<sentinelle>')`) : la cause du pilote porte
  `detail` « Failing row contains (… email …) », le message Drizzle porte les `params`.
- Inscription avec le nom sentinelle → 422 inchangé (corps comparé au cas actuel) ; aucune
  sortie console ne contient l'email, le nom, le mot de passe ni `params:` ; une entrée
  `source: 'better-auth'` porte `DrizzleQueryError` et le texte SQL.
- Changement de nom vers la sentinelle (`/api/auth/update-user`) → 500 problem ; une entrée
  « Erreur non gérée » avec `method`, `path` ; ni email ni nom ; **aucune** ligne
  `# SERVER_ERROR` ni `[Better Auth]` brute.
- Effacement de compte dont une étape échoue (contrainte qui fait échouer une écriture
  d'`eraseAccountData`) → même contrat.
- Inscription avec un email existant : aucune entrée console contenant l'email (niveau `info`
  filtré).
- **RED attendu** sur le code actuel : les trois premiers cas impriment les `params` (vérifié en
  lecture : `sign-up.mjs:231`, `api/index.mjs:211-219`, `router.mjs:94`).

**T2** :

- Contrat `RateLimitRetention` (`server/rate-limit.spec.ts`, mémoire + PGlite, horloge figée) :
  ligne de `window_start` exactement à la borne gardée, une milliseconde avant purgée ; fenêtre
  courante d'une minute et d'une heure jamais purgée ; un `hit` après purge repart à 1 ;
  nombre rendu exact ; purge sur table vide → 0.
- `runRateLimitRetention` : borne = `now − 7 200 000` ; propriété épinglée
  `Math.max(...Object.values(RATE_LIMIT_WINDOWS)) < RATE_LIMIT_RETENTION_MS` ; test de type
  (`expectTypeOf`) : `windowMs: 7_200_000` refusé par `RateLimitHit`.
- Script et workflow : non exerçables en CI (précédent spec 015) ; premier passage manuel après
  fusion.
- **RED** : `purgeBefore` n'existe pas.

**T3** (`server/images/hidden-recipe-photo.spec.ts`, `app.request()`, scène PGlite de
modération avec photos en mémoire, sessions réelles) :

- Matrice recette masquée × lecteur {anonyme, autre membre, auteur, admin} → statut et en-têtes
  du tableau § 4 ; corps du 404 identique (octet pour octet) à celui d'une photo inconnue.
- Refus : le stockage n'a reçu aucun `get` (doublure de stockage, frontière d'I/O).
- Rétablir → 200 public avec les en-têtes publics ; masquer à nouveau → 404.
- Photo publique : `cache-control` sans `s-maxage`, `vercel-cdn-cache-control: max-age=3600`,
  `vercel-cache-tag: photo-<uuid>` ; avatar inchangé et sans recherche en base.
- Deux recettes partageant une adresse (chemin `kept` de la copie) dont une masquée → retenue
  pour un tiers (la retenue l'emporte, ADR-0021).
- Contrat `hiddenWithPhoto` (mémoire + PGlite) : masquée → son id ; visible → vide ; adresse
  inconnue → vide ; borne 10.
- **RED** : le code actuel sert la photo masquée en 200 `immutable`.

**T4** :

- **Régression bout en bout** (`server/account/account-erasure-race.spec.ts`, PGlite, Better
  Auth Drizzle réel) : l'entrelacement est rejoué **séquentiellement**, ce que PGlite permet —
  `eraseAccountData` réel enveloppé (pour le seul test) de façon à exécuter, **après** son
  retour et **avant** le `deleteUser` de la bibliothèque, (a) l'adhésion d'Ève par
  `app.request()` avec sa session encore valide puis le départ d'Ana ; (b) une création de
  groupe par Ève. Après la suppression : `SELECT` des groupes sans propriétaire et sans membre
  → vide. **RED** sur le code actuel : (a) laisse « Famille Martin » sans propriétaire, (b) un
  groupe sans membre. GREEN : adhésion et création refusées (409 `ACCOUNT_CLOSING`), invariants
  tenus. Même scénario par la suppression **admin**.
- Contrat de la barrière (`group-store.spec.ts`, mémoire + PGlite) : barrière posée → `create`
  et `join` rendent `account-closing` sans écrire ; barrière de plus de 10 min → acceptés ;
  `leaveAll` relancé (idempotence) ; adhésion validée avant la barrière → quittée par `leaveAll`
  avec succession.
- Pur : `isClosing` aux bornes (0, 10 min − 1 ms, 10 min) ; `decideCreation` / `decideJoin` :
  `account-closing` prime sur `invalid`, `quota-reached`, `group-full`.
- Migration : table, clé primaire, cascade (`DELETE users` efface la barrière), 0000 → 0013.
- **Preuve de l'entrelacement réel** (hors CI, PGlite étant mono-connexion) :
  `scripts/account-erasure-race-smoke.mts` sur la branche Neon jetable du job `repetition` :
  1. **déterministe** : une connexion du `Pool` ouvre une transaction, prend
     `pg_advisory_xact_lock(hashtextextended('group-quota:' || ève, 0))` et insère une adhésion
     (comme un `join` en cours) ; `leaveAll(ève, at)` est lancé et doit **attendre** (sonde :
     `pg_locks` montre l'attente) ; validation de la première transaction ; `leaveAll` termine
     et l'adhésion a disparu avec succession ;
  2. **aléatoire** : 20 itérations de `Promise.all([effacement d'Ève + DELETE users, join(Ève),
leave(Ana)])` ; après chacune, aucun groupe sans propriétaire ni sans membre ;
  3. nettoyage des lignes créées (préfixe d'identifiant propre au script) ; lecture seule de
     l'invariant sur les données copiées de la production (rapport : nombre de groupes sans
     propriétaire existants, attendu 0).
     Sortie : comptes et verdicts seulement.

**Hors suite (toutes tranches)** : `pnpm check` ; prettier ; bundle front inchangé (aucun
fichier `src/` touché).

### Tranches

Quatre tranches indépendantes (aucune ne lit le code d'une autre ; T1 déplace `loggable` sans
changer son comportement). Ordre proposé par risque décroissant pour la vie privée et
croissant pour l'exploitation : T4 porte la seule migration.

- **Tranche 1 — journaux d'authentification sans donnée personnelle** : `error-log.ts`,
  `auth-log.ts`, options `logger` et `onAPIError` de `auth.ts`. **Fin** : CA1 ;
  `unhandled-error-log.spec.ts` vert sans modification.
- **Tranche 2 — purge de `rate_limits`** : constantes et type des fenêtres, port
  `RateLimitRetention` (mémoire + Drizzle), runner, scripts (`database-url.mts`,
  `purge-rate-limits.mts`), étape du workflow, § 11 de la spec 015. **Fin** : CA2 côté code ;
  après fusion, `workflow_dispatch` de « Conservation des données » et sortie relue (étape
  d'exploitation).
- **Tranche 3 — photo d'une recette masquée retenue** : `photo-routes.ts`,
  `recipePhotoUrlAt`, `hiddenWithPhoto` (mémoire + Drizzle), en-têtes de cache. **Fin** : CA3 ;
  aucune migration.
- **Tranche 4 — barrière d'effacement de compte** : `0013`, `account_erasures`, règles pures,
  issues `account-closing`, `leaveAll(u, at)`, routes 409, horloge d'`eraseAccountData`,
  régression PGlite, essai Neon. **Fin** : CA4 ; puis, **avec l'accord de l'utilisateur et avant
  fusion** : purge des branches `preview/*` des PR fusionnées, `db-migrate` cible `repetition`
  (migration + trois essais), puis `production` (étapes d'exploitation, hors agents).

### 9. Risques & retour arrière

- **Photo (T3)** : une photo déjà vue reste dans le cache des navigateurs qui l'ont affichée
  (1 an, `immutable`) — irréductible côté serveur ; au CDN, au plus 1 h après le masquage (ou
  jusqu'au prochain déploiement, chaque déploiement ayant sa propre clé de cache), ou tout de
  suite par purge manuelle de l'étiquette. Coût : au plus une invocation, une requête SQL et une
  lecture R2 par photo, par région et par heure de consultation, au lieu d'une par an. Les copies
  de recette (spec 014) ont leur propre objet : masquer l'originale ne retient pas la copie.
  **Retour arrière** : code seul (Vercel), sans effet de données.
- **Journaux (T1)** : `throw: true` supprime la journalisation des `APIError` 5xx explicites de
  la bibliothèque (la ligne de requête Hono reste) ; résidu de la jointure de repli de
  l'adaptateur (identifiant opaque, § 1) ; un message de la bibliothèque peut citer une URL
  fournie par le client (`Invalid redirect URL: …`), jamais une donnée lue en base. Une montée
  de version de Better Auth peut changer ces chemins : le test T1 est le garde-fou.
- **Barrière (T4)** : migration additive, **irréversible en production** ; un revert du code
  laisse la table, inerte. Annoncée et appliquée **avant** la fusion (incident PR #11). Une
  personne dont l'effacement échoue ne peut ni créer ni rejoindre de groupe pendant 10 min. Le
  `DELETE users` sans transaction de Better Auth reste un risque connu hors périmètre (compte
  partiellement effacé si la base tombe entre deux instructions).
- **Purge (T2)** : effacement définitif de compteurs éphémères (aucun impact fonctionnel) ; la
  première exécution réelle n'a lieu qu'après fusion (précédent spec 015) ; `schedule:` GitHub
  peut être retardé ; dépôt rendu public → tâche désactivée après 60 jours sans activité.

### 10. Questions ouvertes pour l'utilisateur

1. **Durée du cache CDN des photos publiques** : 1 h retenue (fenêtre d'exposition après
   masquage contre coût). Hypothèse couplée : l'audience reste familiale (peu de consultations
   par heure) ; à une audience publique large, 1 h multiplie le trafic d'origine — revoir alors
   la valeur ou automatiser la purge. Valider 1 h, ou proposer une autre valeur.
2. **Éviction automatique au masquage** (`@vercel/functions`, `dangerouslyDeleteByTag`) : non
   retenue ici (dépendance et contexte d'exécution à vérifier) ; l'étiquette posée en T3 permet
   la purge manuelle. Souhaitez-vous une spec dédiée ?
3. **Photos des recettes de groupe et privées** (ADR-0019, risque accepté) : le mécanisme de T3
   pourrait les retenir aussi (même chemin, `getById` avec la portée du lecteur), au prix de
   réponses `private, no-store` à **chaque** affichage d'une recette de groupe (aucun cache
   partagé). Hors périmètre de cette spec sauf décision contraire.
4. **Purge quotidienne** de `rate_limits` (≤ 26 h) plutôt qu'horaire (≤ 3 h, environ 24 fois
   plus de minutes GitHub Actions sur un dépôt privé) : valider.
5. **Jetons OAuth Google** (hors périmètre) : `account.encryptOAuthTokens` existe dans la
   version installée (`@better-auth/core` `init-options.d.mts:1188`, défaut `false`) mais ne
   chiffre que les jetons écrits ensuite, et la lecture des jetons déjà stockés en clair n'a pas
   été vérifiée. Non trivial : laissé à une spec dédiée.

## Plan de test

### Tranche 1 — journaux d'authentification sans donnée personnelle

Fichier : `server/auth/auth-log.spec.ts` (PGlite migré, Better Auth Drizzle réel via
`buildTestApp`, `eraseAccountData` réel sur les stores Drizzle). Toutes les méthodes de `console`
(`debug`, `error`, `info`, `log`, `trace`, `warn`) sont espionnées après la mise en place ; le texte
contrôlé est la sérialisation profonde `everythingIn` (propriétés non énumérables, `stack`,
`cause`, `params` du pilote). Échecs réels injectés par le test : `CHECK (name <> 'Zéphyrine
Lebrun')` ajouté à `users` (la cause PGlite porte `detail` « Failing row contains (id, nom,
email, …) ») ; pour l'effacement, une table `favorite_holds` dont la clé étrangère retient le
favori du compte (`23503`, `detail` « Key (user_id, recipe_id)=(…) is still referenced … »).

Chemins vérifiés dans le code installé avant d'écrire les oracles : `sign-up.mjs:230-231`
(`ctx.context.logger?.error("Failed to create user", e)`), `api/index.mjs:197-219`
(`ctx.logger.error(name, e)`, court-circuité par `onAPIError.throw`), `better-call`
`router.mjs:94` (`console.error('# SERVER_ERROR: ', error)`), `@better-auth/core`
`env/logger.mjs` (filtre de niveau appliqué avant `options.log` ; défaut `warn`), `sign-up.mjs:194`
(`logger.info("Sign-up attempt for existing email: …")`). Sonde préalable : la cause PGlite a
`name: 'error'` et `code` ; le message Drizzle et sa `stack` recopient les `params`.

Inscription dont l'écriture du compte échoue :

- `répond toujours 422 FAILED_TO_CREATE_USER` — corps `{ message: 'Failed to create user', code:
'FAILED_TO_CREATE_USER' }`, `application/json` (relevé sur le code actuel ; garde-fou, vert).
- `ne journalise ni l'email, ni le nom, ni le mot de passe, ni les paramètres SQL` — aucun de :
  email, nom, mot de passe, `params:`, `Failed query`, `Failing row contains`, `is still
referenced`, `# SERVER_ERROR`, `[Better Auth]` dans aucun argument d'aucune méthode (RED : 6
  fuites).
- `journalise l'échec de Better Auth par la requête et la cause du pilote, sans paramètres` —
  `console.error` appelé exactement une fois avec l'unique argument `{ source: 'better-auth',
level: 'error', message: 'Failed to create user', details: [{ name: 'DrizzleQueryError', query:
/^insert into "users" \("id", "name", "email"/, cause: { name: 'error', code: '23514', message:
'new row for relation "users" violates check constraint "users_name_sentinel_check"' } }] }`.

`POST /api/auth/update-user` dont l'écriture échoue (nom sentinelle) :

- `répond 500 problem « Erreur interne » au lieu d'un 500 au corps vide` — `{ status: 500,
mediaType: 'application/problem+json', body: { type: 'about:blank', title: 'Erreur interne',
status: 500 } }` (écart CA1 acté au plan, § Écarts).
- `ne journalise ni l'email, ni le nom, ni le jeton de session, ni les paramètres SQL` — ni email,
  ni nom sentinelle, ni identifiant, ni jeton de session, ni sorties brutes de la bibliothèque.
- `journalise l'échec comme toute erreur non gérée de l'API : méthode, route, requête et cause` —
  `console.error` exactement `[['Erreur non gérée', { method: 'POST', path:
'/api/auth/update-user', error: { name: 'DrizzleQueryError', query: /^update "users" set "name"
= \$1, "updated_at" = \$2/, cause: { name: 'error', code: '23514', message: … } } }]]` (exclut
  toute ligne `[Better Auth]` ou `# SERVER_ERROR`).

`POST /api/auth/delete-user` dont l'effacement des données échoue (`favorites.clear` retenu) :

- `répond 500 problem « Erreur interne » au lieu d'un 500 au corps vide` — même contrat.
- `ne journalise ni l'email, ni le nom, ni le mot de passe, ni le jeton, ni les paramètres SQL` —
  ajoute l'identifiant et la recette retenue (valeurs du `detail`).
- `journalise l'échec comme toute erreur non gérée de l'API : méthode, route, requête et cause` —
  `path: '/api/auth/delete-user'`, `query: 'delete from "favorites" where
"favorites"."user_id" = $1'`, cause `{ name: 'error', code: '23503', message: 'update or delete
on table "favorites" violates foreign key constraint "favorite_holds_favorite_fkey" on table
"favorite_holds"' }`.

Inscription sur une adresse déjà inscrite :

- `ne journalise pas l'adresse déjà inscrite` — garde-fou du niveau `warn` (vert aujourd'hui par
  le défaut de la bibliothèque ; rouge si `betterAuthLogger` descend à `info`/`debug`).

Pas de spec unitaire isolé de `betterAuthLogger` : le plan (§ 8) ne le prescrit pas, et sa forme
d'entrée, son niveau et son canal (`console.error`) sont épinglés de bout en bout ci-dessus ; un
import du module absent ferait un échec de chargement, pas un RED d'assertion.

Adaptation mécanique : `server/unhandled-error-log.spec.ts` — 1 site repointé (`everythingIn`
extrait tel quel dans `server/testing/log-text.ts`, second consommateur), aucune valeur attendue
modifiée, aucune assertion ajoutée ni retirée ; ses 11 tests restent verts.

Gates : `pnpm typecheck` vert, `pnpm lint` vert, `pnpm format:check` vert ; aucun cache concerné
(aucun fichier `src/` touché, `.angular/cache` hors chemin de `test:server`).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-19 17:17, 8 failed / 3133 total). Nature : 8 `AssertionError` comportementales, toutes
dans `server/auth/auth-log.spec.ts` — fuites listées (`expected [ 'zephyrine@famille.example',
…(5) ] to deeply equal []`, `[ 'ana@famille.example', …(7) ]`, `[ …(7) ]`), 500 au corps vide
(`mediaType: null`, `body: null` contre le problem attendu), journaux bruts (`… ERROR [Better
Auth]: Failed to create user` + `DrizzleQueryError`, puis `# SERVER_ERROR: `). Aucune erreur de
harnais ni échec de chargement. Les 2 garde-fous de la tranche (422 inchangé, email existant) sont
verts ; tests existants : 3123 / 3123 verts (96 fichiers).

Correctif de revue (REJECTED, point 1 : erreur passée en `message` au logger). Chemin vérifié :
`better-auth/dist/api/routes/session.mjs:362-370` (`internalAdapter.listSessions(user.id, {
onlyActiveSessions: true })` → `findMany` sur `sessions` `where user_id = $1 and expires_at > $2`,
puis `ctx.context.logger.error(e)` et `INTERNAL_SERVER_ERROR`) ; la session courante est lue
avant, par `findSession` (`where token = $1`). Échec réel : après une seconde connexion de
l'utilisateur, `sessions` devient dans le test une vue sur la table renommée dont `expires_at`
divise par zéro pour toute session autre que la courante (`22012`) ; la session s'ouvre, la liste
échoue avec une vraie `DrizzleQueryError` dont les `params` portent l'identifiant et la date.
Nouveau `describe` « GET /api/auth/list-sessions dont la lecture des sessions échoue en base » :

- `répond toujours le 500 de Better Auth, sans corps` — `{ status: 500, mediaType:
'application/json', body: null }`, relevé sur HEAD (garde-fou, vert : une `APIError` reste
  rendue telle quelle).
- `ne journalise ni identifiant, ni jeton, ni paramètres SQL quand la lecture des sessions échoue`
  — `leakedAmong([email, identifiant, jeton de session, ...sorties brutes])` vide (RED :
  identifiant, `params:`, `Failed query`).
- `journalise une erreur passée en message par son seul sérialiseur, le message restant textuel`
  — `console.error` exactement `[[{ source: 'better-auth', level: 'error', message: '', details:
[{ name: 'DrizzleQueryError', query: /^select .* from "sessions" where /, cause: { name:
'error', code: '22012', message: 'division by zero' } }] }]]`. Forme fixée : `message` reste
  toujours une chaîne (un collecteur qui indexe `message` garde un type stable) ; un `message` non
  textuel est vide et l'erreur passe **en tête** de `details`, par `loggable` comme tout autre
  argument — un seul sérialiseur, rien de perdu. `message: loggable(message)` est écarté : il
  mettrait un objet dans un champ textuel.

RED du correctif confirmé via `env -u DATABASE_URL pnpm run test:server` le 2026-11-19 20:37 sur
HEAD `8c76a22`, 2 failed / 3227 total : 2 `AssertionError` comportementales dans
`server/auth/auth-log.spec.ts` (`expected [ …(3) ] to deeply equal []` ; `"message":
DrizzleQueryError {…}` reçu contre `message: ''` et `details` attendus). Aucune erreur de harnais.
Tests existants : 3224 / 3224 verts (100 fichiers), plus le garde-fou de réponse ; `pnpm
typecheck`, `pnpm lint`, `pnpm format:check` verts.

### Tranche 2 — purge de `rate_limits`

Contrat fixé ici : `purgeBefore(windowStart)` efface les lignes de `window_start < windowStart`
(strict), rend leur nombre ; une instruction SQL unique, `DELETE` sur `rate_limits` filtré par
`window_start < $1`, sans relecture des clés ; `createInMemoryRateLimiter()` et
`createDrizzleRateLimiter(db)` rendent `RateLimiter & RateLimitRetention` ;
`runRateLimitRetention({ limiter, clock })` → `{ rateLimits: n }` avec la borne
`clock.now() − 7 200 000`. Horloges figées loin de l'heure réelle (`2026-11-06 12:00 UTC`,
`2031-06-15 03:00 UTC`, alignées sur l'heure).

`server/rate-limit.spec.ts`, suite de contrat existante (mémoire + PGlite), bloc `purgeBefore` :

- `efface les compteurs dont la fenêtre a commencé avant la borne et rend leur nombre exact` —
  trois clés anciennes (écriture, auth, empreinte d'email en fenêtre horaire) et une à la borne →
  `3`.
- `garde le compteur dont la fenêtre commence exactement à la borne` — `0`, puis le `hit` suivant
  compte 3 (`remaining: 0`, toujours autorisé).
- `efface le compteur dont la fenêtre a commencé une milliseconde avant la borne` — `purgeBefore(T0 + 1 ms)` → `1`.
- `fait repartir à 1 un compteur effacé, même dans sa fenêtre d'origine` — `remaining: 2`.
- `ne libère aucune limite en cours : une requête limitée juste après la purge reste refusée` — à
  `T0 + 1 h − 1 ms` (pire cas de la fenêtre horaire), budget minute épuisé et budget horaire à 2 ;
  `purgeBefore(rateLimitCutoff(now))` → `0` ; requête suivante refusée (`allowed: false`), budget
  horaire à 3.
- `rend 0 quand il n'y a aucun compteur`.

Même fichier, `RateLimitRetention — Postgres (Drizzle)` (Drizzle `logQuery`, comme
`comment-store.spec.ts`) :

- `efface en une seule instruction, bornée sur le début de fenêtre, sans relire les clés` — `5`
  rendu ; exactement 1 requête journalisée, `/delete from "?rate_limits"?/i` et
  `/"?window_start"?\s*<\s*\$1/i`.
- `ne laisse en base que les compteurs de fenêtre non close` — `SELECT` = la seule ligne
  `{ key: 'write:203.0.113.9', windowStart: T0 + 60 000, count: 1 }`.

`server/rate-limit-retention.spec.ts` :

- Types (`expectTypeOf`, prouvés par `pnpm typecheck`) : `RateLimitWindowMs` =
  `60_000 | 3_600_000` ; `RateLimitHit['windowMs']` et `RateLimitOptions['windowMs']` =
  `RateLimitWindowMs` ; `7_200_000` ne s'étend pas à `RateLimitHit['windowMs']`.
- `garde chaque compteur deux heures après le début de sa fenêtre` — `RATE_LIMIT_RETENTION_MS =
7 200 000` (valeur déclarée à la politique : 26 h) ; `rateLimitCutoff(NOW) = NOW − 7 200 000`.
- `dépasse toute fenêtre déclarée : une ligne effacée a toujours sa fenêtre close` —
  `Math.max(...Object.values(RATE_LIMIT_WINDOWS)) < RATE_LIMIT_RETENTION_MS`.
- `efface à l'heure de l'horloge les compteurs de plus de deux heures et rend leur nombre` —
  limiteur mémoire réel, trois clés (minute à borne − 1 min, minute à la borne, heure commencée à
  borne − 1 h) → `{ rateLimits: 2 }` ; la clé à la borne continue (`remaining: 1`), l'effacée
  repart (`remaining: 2`).
- `efface une milliseconde plus tard le compteur qui commençait à la borne` — horloge `NOW + 1` →
  `{ rateLimits: 3 }` (borne exacte à la milliseconde, pas une constante voisine).
- `ne rend qu'un compte, nul quand rien n'a expiré` — `{ rateLimits: 0 }`.

Non écrits, conformément au plan (§ 8, T2) : `scripts/purge-rate-limits.mts`,
`scripts/database-url.mts` et le workflow (premier passage manuel après fusion) ; aucun test du
script existant `purge-expired-messages.mts` ne sert de modèle.

Sweep de recalibration (`windowMs` passe de `number` à l'union) : `grep` de `windowMs`,
`MINUTE_MS`, `HOUR_MS`, `.hit(`, `createInMemoryRateLimiter`, `createDrizzleRateLimiter`,
`rate_limits` sur `server/` et `scripts/` — seuls `server/rate-limit.spec.ts` (`WINDOW_MS =
60_000`, littéral membre) et les sites applicatifs `server/app.ts` / `server/auth/auth.ts` (dus au
GREEN, plan § 2) portent une fenêtre ; `auth-routes.spec.ts`, `security-log.spec.ts`,
`avatar.spec.ts`, `account-deletion.spec.ts`, `testing/test-app.ts`, `testing/auth-spec-harness.ts`
ne passent qu'un `RateLimiter` (inchangés) ; `migrations.spec.ts` lit la table sans fenêtre.
Adaptation mécanique : `server/rate-limit.spec.ts` — 1 site repointé (type du harnais
`RateLimiter & RateLimitRetention`), aucune valeur attendue modifiée ; ses 10 tests restent verts.

Scaffold dû au GREEN (typecheck `tsconfig.server.json`, 11 erreurs, aucune autre ;
`tsconfig.spec.json` vert) : `TS2305` `RATE_LIMIT_WINDOWS`, `RATE_LIMIT_RETENTION_MS`,
`RateLimitWindowMs`, `rateLimitCutoff`, `RateLimitRetention` (`server/rate-limit.ts`) ; `TS2307`
`./rate-limit-retention.js` ; `TS2554` sur `not.toExtend` (RED de type réel : `windowMs` est
encore `number`) ; `TS2345` / `TS7006` en cascade. Lint : 58 `no-unsafe-*` /
`no-redundant-type-constituents` / `restrict-plus-operands` en cascade des types absents, dans
les deux seules suites touchées ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-19 17:53, 14 failed / 3147 total ; 2 fichiers en échec, 96 réussis). Nature : port absent
→ `TypeError: harness.limiter.purgeBefore is not a function` (contrat, mémoire et PGlite) et
`limiter.purgeBefore is not a function` (bloc Postgres) ; `Cannot read properties of undefined
(reading 'hour')` (`RATE_LIMIT_WINDOWS` absent, lu dans le test). Échec de chargement attendu,
module sous test absent : `rate-limit-retention.spec.ts` (`./rate-limit-retention.js`), 5 tests
hors décompte. Aucune erreur de harnais. Tests existants : 3133 / 3133 verts = référence T1.

### Tranche 3 — photo d'une recette masquée retenue

Contrat fixé ici : réponse publique (photo de recette sans recette masquée, et **tout avatar**)
`200`, `cache-control: public, max-age=31536000, immutable`, `vercel-cdn-cache-control:
max-age=3600`, `vercel-cache-tag: photo-<uuid>` ; photo retenue, lecteur qui peut lire une des
recettes masquées → `200`, `private, no-store`, aucun en-tête `vercel-*`, mêmes octets, une
lecture R2 ; autre lecteur → statut, corps (texte exact) et tous les en-têtes hors
`cache-control` **identiques** à ceux d'une photo inconnue demandée par le même lecteur,
`cache-control: private, no-store`, **aucune** opération de stockage ; 404 existants inchangés
(`public, max-age=0, s-maxage=60`, sans `vercel-*`). `hiddenWithPhoto(url)` : égalité exacte de
l'adresse, recettes masquées seulement, au plus 10, une instruction SQL paramétrée servie par
`recipes_hidden_at_idx`.

`server/images/hidden-recipe-photo.spec.ts` (`groupRecipesScene` PGlite, stores Drizzle, Better
Auth réel, photos sur `InMemoryImageStorage`, journal `operations` comme preuve des lectures R2 ;
horloge figée `2026-11-19 10:00 UTC`) :

- `sert la photo d'une recette visible en cache public : un an au navigateur, une heure au CDN,
étiquetée par photo` — en-têtes publics, `image/webp`, octets, R2 = `[get recipes/<id>.webp]`.
- `une photo de recette masquée reste servie à qui a son adresse : %s reçoit la 404 d'une photo
inconnue, sans cache partagé` (`it.each` : visiteur, Bob, Cléo qui l'avait en favori) —
  comparaison à `/photos/recipes/<uuid inconnu>.webp` ; R2 non sollicité.
- `montre à %s la photo de la recette masquée, hors de tout cache partagé` (Ana autrice,
  l'admin) — `private, no-store`, `nosniff`, octets, une lecture R2.
- `sert de nouveau la photo en cache public quand la recette est rétablie, et la retient quand
elle est masquée à nouveau`.
- `retient une photo partagée par plusieurs recettes dès que l'une d'elles est masquée` —
  recette visible de Bob posée au store avec la même adresse (état du chemin `kept`) ; visiteur
  → 404 `private, no-store`, R2 non lu.
- Copie (spec 014, photo dupliquée par `POST /api/recipes/:id/copies`) :
  `sert la photo de la copie en cache public quand l'originale est masquée`, et l'inverse.
- `sert un avatar en cache public, même à l'adresse que porte une recette masquée` — preuve
  comportementale qu'aucune recherche n'est faite pour un avatar (une recherche le retiendrait).

`server/store.spec.ts`, suite de contrat (mémoire + PGlite), bloc `recettes masquées portant une
photo` : masquée → `[id]` ; visible → `[]` ; rétablie → `[]` ; adresse inconnue → `[]` ;
`${url}?v=2` ne correspond pas à `url` ; trois recettes partageant l'adresse dont deux masquées →
les deux ; onze masquées → 10 identifiants distincts parmi les onze. Bloc `RecipeStore.hiddenWithPhoto
— Postgres (Drizzle)` (`logQuery` avec paramètres) : une seule instruction, l'adresse dans les
paramètres et jamais dans le texte SQL ; oracle relu par Postgres : `EXPLAIN` de l'instruction
capturée (mêmes paramètres, `enable_seqscan = off`) mentionne `recipes_hidden_at_idx`, aucun
`Seq Scan` (sonde préalable : la forme `hidden_at is not null and image_url = $1 limit $2` donne
`Bitmap Index Scan on recipes_hidden_at_idx`).

Recalibration (`s-maxage=31536000` disparaît, nouveaux en-têtes) : `grep` de `31536000`,
`immutable`, `s-maxage`, `cache-control`, `vercel-c`, `/photos/` sur `server/**/*.spec.ts` —
`server/images/photo-serving.spec.ts` : test paramétré des 4 formats (recettes **et avatars**)
réaligné sur le contrat public (valeur attendue changée : contrat, pas adaptation mécanique) ;
`outcomeOf` asserte aussi l'absence de `vercel-*` sur les 404 (verts) ;
`server/vercel/vercel-routing.spec.ts` : littéral de l'ancien `Cache-Control` remplacé par le
nouveau (reste vert, `vercel.json` n'en pose aucun) ; `recipe-copy-routes.spec.ts` et
`recipe-photo-lifecycle.spec.ts` ne lisent que statut et octets (inchangés).
Adaptation mécanique : `server/images/recipe-photo-lifecycle.spec.ts`,
`server/images/uploads.spec.ts` — 2 doublures littérales `RecipeStore` complétées par la
délégation `hiddenWithPhoto`, aucune valeur attendue modifiée.
Non écrit : spec unitaire de `recipePhotoUrlAt` (non prescrit ; tout écart d'adresse ou un avatar
non exclu fait échouer la suite de route).

Scaffold dû au GREEN (typecheck : 15 erreurs, toutes `hiddenWithPhoto` absent de `RecipeStore`
— `TS2339`/`TS2353` — et `TS7006` en cascade ; lint : 17 `no-unsafe-*` en cascade dans
`store.spec.ts`, `uploads.spec.ts`, `recipe-photo-lifecycle.spec.ts`) ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-19 18:37, 31 failed / 3179 total ; 3 fichiers en échec, 96 réussis). Nature : 16
`TypeError: store.hiddenWithPhoto is not a function` (contrat mémoire + PGlite, bloc Postgres) ;
15 `AssertionError` comportementales — photos servies `200` avec l'ancien
`public, max-age=31536000, s-maxage=31536000, immutable` sans `vercel-*` (public, copie, avatar,
4 cas de `photo-serving`), `expected 200 to be 404` (3 lecteurs refusés), `200` non `private,
no-store` (autrice, admin), photo partagée servie, précondition `photo masquée servie (200)`.
Aucune erreur de harnais. Tests existants : 3148 / 3148 verts (3152 de T2 moins les 4 cas
réalignés de `photo-serving.spec.ts`).

### Tranche 4 — barrière d'effacement de compte

Contrat fixé ici : `GroupStore.leaveAll(userId, at: Date)` pose (ou réarme à la date `at`) la
barrière du compte dans **sa propre transaction**, sous
`pg_advisory_xact_lock(hashtextextended('group-quota:' || userId, 0))`, avant la lecture des
adhésions ; `create` et `join` (lien existant) lisent `account_erasures` **après** ce verrou et
**avant** toute écriture, et rendent `{ kind: 'account-closing' }` sans rien écrire tant que
`at − started_at < 600 000 ms`. `decideCreation({ groupsOfUser, accountClosing })` (forme objet,
comme `decideJoin`) et `decideJoin({ …, accountClosing })` rendent `account-closing` avant
**tout** autre motif (`invalid`, `already-member`, `group-full`, `quota-reached`) ;
`isClosing(startedAt | null, at)` ; `ACCOUNT_ERASURE_BARRIER_MS = 600_000` ;
`eraseAccountData({ …, clock })` date la barrière de `clock.now()`. Routes : 409
`application/problem+json`, corps exact `{ type: 'about:blank', title: 'Compte en cours de
suppression', status: 409, code: 'ACCOUNT_CLOSING' }`, rien d'autre. Migration :
`account_erasures (user_id text PK NOT NULL → users.id ON DELETE CASCADE, started_at
timestamptz(3) NOT NULL)`, aucun index secondaire — formes relevées sur Postgres (PGlite, DDL de
la forme que génère `drizzle-kit`, appliquée en sonde) avant d'écrire les égalités.

`server/account/account-erasure-race.spec.ts` (PGlite, Better Auth Drizzle réel, stores Drizzle,
horloge figée `2026-11-19 10:00 UTC`) : `eraseAccountData` réel enveloppé pour exécuter, après
son retour et avant le `deleteUser` de la bibliothèque, des requêtes `app.request()` portées par
la session encore valide d'Ève ; `describe.each` sur la suppression demandée par la personne
(`POST /api/auth/delete-user` → 200) et faite par l'administration
(`DELETE /api/admin/accounts/:id` → 204) :

- `une adhésion pendant la suppression d’un compte ne laisse aucun groupe sans propriétaire` —
  pendant la fenêtre : adhésion d'Ève par lien, adhésion de Bob, départ d'Ana (propriétaire
  seule) ; après : `{ withoutOwner: [], withoutMember: [] }`, Famille Martin = `[Bob owner]`,
  adhésion d'Ève = `ACCOUNT_CLOSING`, départ d'Ana 200 `{ outcome: 'left' }`.
- `une création de groupe pendant la suppression d’un compte ne laisse aucun groupe sans membre`
  — création par Ève → `ACCOUNT_CLOSING` ; seule Famille Martin reste en base.

`server/group-store.spec.ts`, suite de contrat (mémoire + PGlite), bloc `compte en cours
d’effacement` : création refusée sans écriture ; adhésion par lien valide refusée à
10 min − 1 ms, membres du groupe inchangés ; création refusée à 10 min − 1 ms ; à 10 min,
création **et** adhésion acceptées (garde-fou) ; les autres comptes créent et adhèrent
(garde-fou) ; une relance de `leaveAll` repart de sa propre date (`DO UPDATE`, pas
`DO NOTHING`). Bloc Postgres (`logQuery`) : verrou de quota du compte < écriture de la barrière
< lecture des adhésions, ligne `{ user_id, started_at }` exacte ; transaction perdue au premier
groupe → barrière restée posée, adhésions intactes, création refusée ; création et adhésion :
verrou < lecture de `account_erasures` < `insert`. Succession d'une adhésion validée avant la
barrière : tests existants `quitte tous les groupes d’un compte…` (store) et `account-erasure.spec.ts`.

`server/groups/group-rules.spec.ts` : `account-closing` prime (création à 0 et 10 groupes ;
adhésion : lien valide, invalide, déjà membre, groupe complet, quota, tous à la fois) ;
`isClosing` à 0, 10 min − 1 ms, 10 min, 1 h, et `null` ; constante 600 000, supérieure à la plus
grande `maxDuration` de `vercel.json` (en ms).

`server/account/account-erasure.spec.ts` (mémoire + PGlite, horloge `2031-06-15 03:00 UTC`) :
`retient le compte effacé de tout nouveau groupe pendant dix minutes à l’heure de l’horloge` —
création refusée à `ERASED_AT + 10 min − 1 ms`, acceptée à `+ 10 min` (une date prise ailleurs
que dans `clock` fait échouer le test).

Routes : `group-routes.spec.ts` — `refuse 409 ACCOUNT_CLOSING la création…` (corps exact, liste
vide) et `crée de nouveau dix minutes après…` (garde-fou) ; `invitation-routes.spec.ts` —
`refuse 409 ACCOUNT_CLOSING l’adhésion…` (corps exact, rien du groupe, membres inchangés) et
`fait adhérer de nouveau dix minutes après…` (garde-fou).

`server/db/migrations.spec.ts` : table, colonnes, précision 3, clé primaire, clé étrangère en
cascade, aucun index secondaire ; doublon refusé `23505`, compte inconnu `23503` (codes exacts,
précondition « table présente ») ; `DELETE users` n'efface que la barrière du compte ; DDL de
`0013_*` : une seule table créée, `ALTER TABLE` sur elle seule, ni `DROP`, `TRUNCATE`,
`DELETE FROM` ni `UPDATE "…"` ; 0000 → 0012 peuplé (comptes, groupe, adhésions, conversation,
message) → 0013 : données intactes, table vide.

Non écrits, conformément au plan : `scripts/account-erasure-race-smoke.mts` et l'étape du job
`repetition` (code applicatif, entrelacement réel hors CI).

Sweep (`leaveAll`, `eraseAccountData(`, `ErasurePorts`, `decideCreation`, `decideJoin`,
`account_erasures`, listes de tables et de migrations) sur `server/` et `scripts/` : aucune suite
n'épingle la liste complète des tables ni le nombre de migrations ; aucun test ne crée ni ne
fait adhérer un compte après son effacement (réinscription = nouvel identifiant) ; l'effacement
refusé sur panne R2 s'arrête avant `leaveAll` (aucune barrière). Adaptation mécanique :
`group-store.spec.ts` (7 appels `leaveAll` reçoivent `at` ; le compteur de transactions de « un
effacement interrompu se termine à la relance » échoue à la 3ᵉ au lieu de la 2ᵉ, la barrière
occupant la 1ʳᵉ — même interruption après le premier groupe), `group-recipe-release.spec.ts`
(1 `leaveAll` + `AT`), `group-rules.spec.ts` (9 situations de `decideJoin` reçoivent
`accountClosing: false`, `decideCreation` en forme objet), `account-erasure.spec.ts` (harnais +
`clock`), `account-deletion.spec.ts`, `admin-account-delete.spec.ts`, `auth/auth-log.spec.ts`
(`clock` passé à `eraseAccountData` : `systemClock` ou l'horloge figée de la scène) — 25 sites
repointés, aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée. Trois de ces
tests adaptés sont rouges jusqu'au GREEN par leur seule forme d'entrée : `decideCreation` à 10
et 11 groupes (l'objet n'est pas encore lu, `create` rendu) et le test de relance (aucune 3ᵉ
transaction aujourd'hui).

Scaffold dû au GREEN (`tsconfig.server.json`, 30 erreurs, aucune autre ; `tsconfig.spec.json` et
`tsconfig.app.json` verts) : `TS2554` `leaveAll` à deux arguments (21) ; `TS2353` `clock` absent
d'`ErasurePorts` (4) et `accountClosing` absent de `JoinSituation` (1) ; `TS2305`
`ACCOUNT_ERASURE_BARRIER_MS`, `isClosing` (2) ; `TS2345` `decideCreation` en objet (2). Lint : 2
`no-unsafe-call` en cascade (`isClosing`) ; format vert ; aucun hit du motif d'archéologie.
Aucun cache concerné (`test:server` hors `.angular/cache`).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-19 19:29, 42 failed / 3224 total ; 7 fichiers en échec, 93 réussis). Nature : 39 échecs
des tests neufs, tous d'assertion comportementale — race : `withoutOwner: ['Famille Martin']`
(adhésion), `withoutOwner` et `withoutMember: ['Carnet d’Ève']` (création), sur les deux chemins
de suppression ; store : `created` / `joined` au lieu de `account-closing`, verrou absent
(`-1`), ordre `[true, false, true]`, `promise resolved "undefined" instead of rejecting` ;
routes : 201 / 200 au lieu du 409 ; migration : table absente (`to include 'account_erasures'`,
colonnes `[]`, tag `0013_` absent) ; règles : autre motif que `account-closing`, constante
`undefined`, `isClosing is not a function` (export absent, comme T2) — plus les 3 adaptés
ci-dessus. Aucune erreur de harnais, aucun blocage PGlite dans la fenêtre enveloppée. Tests
existants : 3176 / 3179 verts ; garde-fous neufs : 6 verts.

## Journal des tranches

- **Tranche 1 — journaux d'authentification sans donnée personnelle** : GREEN 3133 passed / 3133 total · refactor : aucun (diff de trois fichiers déjà minimal : `loggable` déplacé sans changement, consommé par `app.ts` et `auth-log.ts`).
  `loggable` et ses aides déplacés tels quels de `server/app.ts` vers `server/error-log.ts` ;
  `betterAuthLogger` (`server/auth/auth-log.ts`) ; `logger` et `onAPIError: { throw: true }` dans
  `createAuth`. `unhandled-error-log.spec.ts` vert sans autre changement que l'import qa. Options
  vérifiées dans le code installé : `Logger.log` / `level` (`@better-auth/core` `env/logger`),
  `onAPIError.throw` lu au seul `api/index.mjs:199`, relance par `better-call` `router.mjs`
  (une erreur non-API relancée par `config.onError` est relancée telle quelle ⇒ elle remonte à
  `app.onError`).
- **Tranche 2 — purge de `rate_limits`** : GREEN 3152 passed / 3152 total · refactor : aucun (diff relu : port, deux implémentations et runner sans indirection ; `database-url.mts` a deux consommateurs réels, `purge-expired-messages.mts` et `purge-rate-limits.mts`).
  `RATE_LIMIT_WINDOWS`, `RateLimitWindowMs`, `RATE_LIMIT_RETENTION_MS`, `rateLimitCutoff` et le
  port `RateLimitRetention` dans `server/rate-limit.ts` ; mémoire : filtre strict puis
  suppression ; Drizzle : `with "purged" as (delete from "rate_limits" where … < $1 returning 1)
select count(*)`, une instruction, aucune clé rapatriée ; `runRateLimitRetention` ;
  `MINUTE_MS` / `HOUR_MS` tirés de `RATE_LIMIT_WINDOWS` ; `requiredDatabaseUrl` /
  `redactedFor` extraits tels quels ; seconde étape du workflow (`if: ${{ !cancelled() }}`),
  `name:` « Conservation des données », fichier, horaire, environnement, `concurrency` et
  permissions inchangés ; spec 015 § 10 point 12 et § 11 mis à jour (26 h).
- **Tranche 3 — photo d'une recette masquée retenue** : GREEN 3179 passed / 3179 total · refactor : aucun (diff relu : route extraite sans indirection ; `HIDDEN_WITH_PHOTO_LIMIT` a deux consommateurs réels, store mémoire et store Drizzle ; `recipePhotoUrlAt` prescrit par le plan, un site d'appel).
  `server/images/photo-routes.ts` : route `/:folder/:file` et jokers 404 déplacés d'`app.ts`
  (montés par `app.route('/photos', …)` à la même position) ; décision `public` / `per-reader` /
  `refused` : avatar ou clé non-recette → public sans recherche ; `hiddenWithPhoto(url)` vide →
  public ; sinon `auth.getViewer` puis `getById(id, readScopeOf(viewer))` sur chaque identifiant,
  lisible si au moins un ; R2 lu seulement ensuite. Réponse publique `public, max-age=31536000,
immutable` + `Vercel-CDN-Cache-Control: max-age=3600` + `Vercel-Cache-Tag: photo-<uuid>` (uuid de
  la clé, avatars compris) ; retenue lisible → `private, no-store` ; refus → même `photoNotFound`
  que la photo inconnue, `cache-control` seul différent. `RecipeStore.hiddenWithPhoto` : mémoire
  (filtre exact sur les masquées, borne 10) ; Drizzle `select id from recipes where hidden_at is
not null and image_url = $1 limit $2` (une instruction, adresse en paramètre). `vercel.json` :
  aucun `Cache-Control` sur `/photos/*`, inchangé.
- **Tranche 4 — barrière d'effacement de compte** : GREEN 3224 passed / 3224 total · refactor : aucun dans le code serveur (diff relu : `accountClosingOf` a deux sites, `create` et `join` ; `closeMembershipsOf` est prescrit par le plan ; passe `simplify` faite à la main, le skill étant indisponible en sous-agent) ; dans le script d'essai, le compte des groupes sans membre est fusionné dans celui des groupes sans propriétaire (un groupe sans membre n'a pas de propriétaire).
  Migration `0013_account_erasures` générée par `pnpm db:generate --name account_erasures` (SQL
  relu : une table, une clé étrangère `ON DELETE cascade`, ni `DROP` ni `UPDATE`), puis formatée
  par prettier comme les précédentes. Règles pures : `ACCOUNT_ERASURE_BARRIER_MS = 10 * 60_000`,
  `isClosing`, `decideCreation({ groupsOfUser, accountClosing })`, `decideJoin` avec
  `accountClosing` en premier motif. Store mémoire : date de barrière par compte, posée par
  `leaveAll(u, at)` avant les départs. Store Drizzle : `closeMembershipsOf(tx, u, at)` (verrou de
  quota puis `INSERT … ON CONFLICT DO UPDATE`) dans sa propre transaction, validée avant la
  lecture des adhésions ; `accountClosingOf` lu juste après `lockQuotaOf` dans `create` et `join`
  (ordre quota → groupe inchangé). Routes : 409 `ACCOUNT_CLOSING` sur création et adhésion
  (`switch` exhaustifs). `eraseAccountData` prend `clock` ; `compose.ts` passe `systemClock`.
  `scripts/account-erasure-race-smoke.mts` (non exécuté : réservé au job `repetition`) et son
  étape dans `db-migrate.yml`, après les deux essais existants.
- **Correctif de revue — erreur passée en `message` au logger de Better Auth** : GREEN 3227 passed / 3227 total · refactor : aucun (diff d'un fichier, une condition, aucune indirection ; passe `simplify` faite à la main, le skill étant indisponible en sous-agent).
  `betterAuthLogger.log` (`server/auth/auth-log.ts`) : un `message` non textuel (cas de
  `logger.error(e)` dans `list-sessions`) est journalisé `message: ''` et passe en tête de
  `details`, sérialisé par `loggable` comme les autres arguments ; un `message` textuel est
  inchangé. `auth-log.spec.ts` inchangé (empreinte SHA-256 identique avant et après).
  `pnpm run check:quick` exit 0 (front 3016 / 3016, serveur rapide 2512 passed + 627 skipped,
  `/api/health` → 200) ; `env -u DATABASE_URL pnpm run test:server` exit 0, 3227 / 3227.

## Verify

### Tranche 1 — journaux d'authentification (2026-11-19)

**Verdict : PASS.** Surface atteignable restructurée : toutes les routes `/api/auth/**`
(configuration Better Auth commune). API seule, aucune surface front touchée.

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; requêtes `curl` avec `Origin: http://localhost:4201` :

1. `POST /api/auth/sign-up/email` → 200 (email de vérification écrit par l'expéditeur local).
2. `POST /api/auth/sign-in/email` avant vérification → 403 `EMAIL_NOT_VERIFIED`.
3. `GET /api/auth/verify-email?token=…` (lien du journal local) → 302 vers `/`.
4. `POST /api/auth/sign-in/email` → 200, cookie `rf.session_token` posé ;
   `GET /api/auth/get-session` → 200 avec la session.
5. Mauvais mot de passe → 401 `INVALID_EMAIL_OR_PASSWORD`.
6. Inscription sur l'adresse déjà inscrite → 200 (réponse de la bibliothèque inchangée).
7. `POST /api/auth/sign-out` → 200 `{"success":true}` ; `get-session` → `null`.
8. `GET /api/auth/inexistant` → 404.

Capture (sortie terminal, hors dépôt) : statuts et corps ci-dessus relevés dans le scratchpad de
session (`verify-t1.txt`, journal serveur `api-t1.log`). Console serveur : aucune erreur ; aucune
ligne `[Better Auth]` brute ni `# SERVER_ERROR` ; la seule sortie de la bibliothèque est l'entrée
structurée `{ source: 'better-auth', level: 'warn', message: 'Invalid password', details: [] }`
du mauvais mot de passe ; aucune trace de l'adresse déjà inscrite (niveau `info` filtré). Serveur
arrêté, `ss -ltnp` : aucun port 3000/3001/4200/4201 en écoute.

Hors runtime manuel (prouvé par la suite) : 422 inchangé à l'inscription en échec, 500 problem
« Erreur interne » sur `update-user` / `delete-user` en échec, OAuth, lien magique, vérification
d'email, 2FA et bannissement — `pnpm run test:server` 3133 / 3133.

### Tranche 2 — purge de `rate_limits` (2026-11-19)

**Verdict : PASS.** Surfaces atteignables restructurées : le type des fenêtres de tous les
budgets de l'API (`rateLimit`, `MINUTE_MS`) et du budget d'emails par adresse (`HOUR_MS`) ;
valeurs inchangées. Aucune surface front. Aucune base réelle sollicitée.

Steps reproductibles (scripts lancés en local, jamais contre Neon) :

1. `env -u DATABASE_URL pnpm exec tsx scripts/purge-rate-limits.mts` → code 1, `ZodError`
   « DATABASE_URL (postgresql://…) est requise pour purger les compteurs de débit » ; idem
   `purge-expired-messages.mts` (« … pour purger les messages expirés ») : refus inchangé.
2. `DATABASE_URL='postgresql://verify:<sentinelle>@localhost:5999/verify'` (ports 443 et 5999
   fermés, aucune requête hors de la machine) → code 1 ; sortie : `Failed query: with "purged" as
(delete from "rate_limits" where "rate_limits"."window_start" < $1 returning 1 as "one") select
count(*) from "purged"`, `params:` = la seule borne (horodatage), `cause : NeonDbError: Error
connecting to database: TypeError: fetch failed`. Ni l'URL ni le mot de passe sentinelle
   (0 occurrence, `grep -c`) ; même résultat pour `purge-expired-messages.mts`.
3. `runRateLimitRetention` exercé sur le limiteur mémoire, et `purgeBefore` sur PGlite migré
   (instruction unique, `window_start < $1`, une seule ligne restante) : suites
   `rate-limit-retention.spec.ts` et `rate-limit.spec.ts`, 29 / 29.

Capture (sortie terminal, hors dépôt) : scratchpad de session (`purge-rate-limits.out`,
`purge-expired-messages.out`, `check-quick-t2.log`, `test-server-t2.log`). Console : aucune
erreur hors des refus attendus des étapes 1–2. Aucun serveur lancé ; `ss -ltnp` : aucun port
3000/3001/4200/4201 en écoute.

Gates : `pnpm run check:quick` code 0 (prettier, typecheck des trois tsconfig, `eslint .` sans
avertissement, front 3016 / 3016, `test:server:quick` 2464 passed + 605 skipped, build,
fonction Vercel `/api/health` → 200) ; `pnpm run test:server` 3152 / 3152 (98 fichiers).
Non exerçables ici (plan § 8) : workflow et script contre la vraie base — premier
`workflow_dispatch` de « Conservation des données » après fusion.

### Tranche 3 — photo d'une recette masquée retenue (2026-11-19)

**Verdict : PASS.** Surface atteignable restructurée : `GET /photos/*` (toutes les photos et
avatars servis en production, en-têtes de cache changés). API seule, aucune surface front.

Steps reproductibles : script de scratchpad `verify-t3.mts` (`env -u DATABASE_URL pnpm exec tsx
…/verify-t3.mts`) : application de `buildTestApp` (store mémoire, Better Auth mémoire, photos sur
`InMemoryImageStorage`) servie par `@hono/node-server` sur **3001** ; Ana et Bob inscrits et
vérifiés, photo WebP envoyée puis recette publiée (201) ; requêtes HTTP réelles vers
`http://localhost:3001` :

1. Recette visible, visiteur → 200 `image/webp`, 2048 octets, `public, max-age=31536000,
immutable`, `vercel-cdn-cache-control: max-age=3600`, `vercel-cache-tag: photo-<uuid>`,
   `nosniff` ; R2 : un `get`.
2. Recette masquée (`setHidden` sur le store, le masquage par la route admin est couvert par la
   suite), visiteur → 404 problem `{"type":"about:blank","title":"Ressource introuvable","status":404}`,
   `private, no-store`, aucun `vercel-*` ; R2 : aucune opération. Photo inconnue, visiteur →
   même corps, mêmes en-têtes sauf `public, max-age=0, s-maxage=60`.
3. Masquée, Bob → 404 identique à l'étape 2, R2 non lu.
4. Masquée, Ana autrice → 200, mêmes 2048 octets, `private, no-store`, aucun `vercel-*` ; un `get`.
5. Rétablie, visiteur → 200 public avec les trois en-têtes de l'étape 1.
6. Clé invalide `/photos/tmp/x` → 404 `public, max-age=0, s-maxage=60`, R2 non lu.

Capture (sortie terminal, hors dépôt) : scratchpad de session (`verify-t3.txt`, une ligne JSON par
étape + journal de requêtes Hono ; `verify-t3.err` vide). Console serveur : aucune erreur.
`ss -ltnp` avant et après : aucun port 3000/3001/4200/4201 en écoute.

Hors runtime manuel (prouvé par la suite) : lecture par l'admin (`private, no-store`), Cléo en
favori, photo partagée par deux recettes, copie de groupe, avatar à l'adresse d'une recette
masquée, contrat `hiddenWithPhoto` mémoire + PGlite (instruction unique, `EXPLAIN` sur
`recipes_hidden_at_idx`).

Gates : `pnpm run check:quick` code 0 (front 3016 / 3016, `test:server:quick` 2482 passed + 614
skipped, build, fonction Vercel `/api/health` → 200) ; `pnpm run test:server` 3179 / 3179
(99 fichiers).

### Tranche 4 — barrière d'effacement de compte (2026-11-19)

**Verdict : PASS.** Surfaces atteignables restructurées : `POST /api/groups`,
`POST /api/invitations/accept`, la suppression de compte (personne et administration, via
`eraseAccountData` et `leaveAll`). API seule, aucune surface front. Aucune base réelle
sollicitée ; le script d'essai Neon et la migration n'ont pas été exécutés contre une base.

Steps reproductibles : script de scratchpad `verify-t4.mts` (`env -u DATABASE_URL pnpm exec tsx
…/verify-t4.mts`) : `buildTestApp` en store mémoire, `eraseAccountData` réel sur ces stores
(horloge système), enveloppé pour exécuter des requêtes **après** son retour et **avant** le
`deleteUser` de Better Auth ; servi par `@hono/node-server` sur **3001** ; requêtes HTTP réelles
vers `http://localhost:3001` :

0. Ana crée « Famille Martin » (201) et émet un lien (200).
1. Ève `POST /api/auth/delete-user` → 200 `{"success":true,"message":"User deleted"}` ; pendant la
   fenêtre, avec la session encore valide d'Ève :
2. Ève adhère par le lien → 409 `application/problem+json`
   `{"type":"about:blank","title":"Compte en cours de suppression","status":409,"code":"ACCOUNT_CLOSING"}`.
3. Ève crée un groupe → même 409.
4. Ana crée « Amis du jeudi » → 201 (seul le compte effacé est retenu).
5. Session d'Ève après suppression → `null`.
6. Groupes d'Ana → « Amis du jeudi » et « Famille Martin », chacun 1 membre, Ana propriétaire ;
   aucun groupe d'Ève, aucun groupe sans propriétaire.

Capture (sortie terminal, hors dépôt) : scratchpad de session (`verify-t4.txt`, une ligne JSON par
étape + journal de requêtes Hono ; `verify-t4.err` vide). Console serveur : aucune erreur.
`ss -ltnp` avant et après : aucun port 3000/3001/4200/4201 en écoute.

Hors runtime manuel (prouvé par la suite) : entrelacement rejoué sur PGlite et Better Auth Drizzle
(`account-erasure-race.spec.ts`, suppression par la personne et par l'administration), ordre
verrou de quota < barrière < lecture des adhésions et verrou < lecture de la barrière < écriture
(`logQuery`), barrière restée posée après une transaction perdue, réarmement `DO UPDATE`,
migration 0000 → 0013. Entrelacement réel des verrous : `scripts/account-erasure-race-smoke.mts`
au job `repetition` (étape d'exploitation, avec l'accord de l'utilisateur, avant fusion).

Gates : `pnpm run check:quick` code 0 (prettier, typecheck des trois tsconfig, `eslint .` sans
avertissement, front 3016 / 3016, `test:server:quick` 2512 passed + 624 skipped, build, fonction
Vercel `/api/health` → 200) ; `pnpm run test:server` 3224 / 3224 (100 fichiers).

## Review code

**Verdict** : REJECTED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — `env -u DATABASE_URL pnpm run check:quick` exit 0 (icônes, prettier, `typecheck` des trois tsconfig dont `tsconfig.spec.json`, `eslint .` muet, front 3016 / 3016, `test:server:quick` 2512 passed + 624 skipped, `ng build`, fonction Vercel `/api/health` → 200) ; `env -u DATABASE_URL pnpm run test:server` exit 0, 3224 / 3224 (100 fichiers), HEAD `8c76a22`. Aucun cache à invalider (aucun fichier `src/`).
**Checks mécaniques** : `aak-checks.sh --diff main...HEAD --zoneless --immutability --archaeology '<motif du profil>'` → 6 hit(s) — securite immutabilite ; tous hors des lignes du diff (le script lit les fichiers entiers) : `server/app.ts:163` `console.log(line)` = journal de requêtes préexistant ; 5 `.sort` préexistants sur des copies fraîches (`filter`/`[...]`) dans `group-store.ts` / `store.ts`. Archéologie, tests interdits, zoneless, irreversible : aucun hit.
**Warnings de gate** : (b) préexistant hors diff — jsdom « Not implemented: HTMLCanvasElement's getContext() » pendant `ng test` (aucun fichier front touché). Aucun warning lint, typecheck ni build.
**Rendu compilé** : N/A
**Preuve de verify runtime** : ✅ — section `## Verify` : quatre preuves PASS (T1 à T4) cohérentes avec le diff (API seule, port 3001, store mémoire, sorties terminal en scratchpad, console propre, `ss -ltnp` vide avant et après). Après les gates de cette revue, `ss -ltnp` : aucun port 3000/3001/4200/4201 en écoute.
**Score de mutation** : N/A (profil sans outil : commande de mutation non câblée)
**Conventions Angular 20+** : ✅ (aucun fichier front ; conventions serveur respectées : ports injectés, horloge injectée, `readonly`, unions d'issues exhaustives)
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ❌ (CA1 incomplet, point 1)
**Alignement spec** : ✅

**Vérifications faites dans le code installé et la documentation** :

- `onAPIError.throw` n'est lu qu'à `better-auth/dist/api/index.mjs:199`, **après** le retour anticipé des redirections `FOUND` ; `better-call` 1.4.5 `router.mjs:84-96` rend toute `APIError` relancée par `toResponse` (même réponse qu'avant) et ne relance que les erreurs non-API, ce qui court-circuite le `# SERVER_ERROR` brut. OAuth (`errorURL`), lien magique, vérification d'email, 2FA et bannissement ne lisent pas `throw`.
- Documentation Vercel (CDN cache, purge, 2026-09) : `Vercel-CDN-Cache-Control` ne pilote que le cache Vercel et n'est pas renvoyé au navigateur ; une réponse `private`/`no-store` n'est jamais mise en cache ; `Vercel-Cache-Tag` (liste séparée par des virgules, 256 octets par étiquette) ; la clé de cache contient l'URL du déploiement ; « Delete » (`vercel cache dangerously-delete --tag`) régénère tout de suite, alors qu'« Invalidate » resert une fois le contenu périmé. Le plan l'a bien compris.
- T4 : ordre des verrous quota → groupe tenu (`join` lit la barrière entre `lockQuotaOf` et `lockGroup`), barrière validée dans sa propre transaction avant la lecture des adhésions, `READ COMMITTED` (la lecture qui suit le verrou voit la barrière validée). Un `at` de requête antérieur à la barrière donne une différence négative, donc « en cours ». Pas de cycle possible. 10 min = 20 × `maxDuration` 30 s.
- Migration 0013 : une table et une clé étrangère `ON DELETE cascade` vers `users`, ni `DROP`, ni `UPDATE`, ni réécriture ; verrou bref sur `users` à l'ajout de la clé étrangère (table neuve vide).
- Script d'essai : identifiants préfixés `smoke-erasure-<tag aléatoire>-`, groupes `smoke-<tag>-` ; nettoyage dans `finally`, qui vérifie qu'il ne reste rien ; aucune écriture hors de ses lignes ; `reportExistingOwnerless('')` lit seulement l'invariant sur les données copiées et alerte sans échouer (décision respectée) ; URL et mot de passe masqués (`redactedFor`). Pas exécuté ici, comme prévu.
- T2 : seuil strict `<`, borne `now − 2 h` > plus longue fenêtre (1 h), garanti par le type `RateLimitWindowMs` et le test épinglé ; workflow : même secret `DATABASE_URL_UNPOOLED`, `permissions: contents: read` inchangé, `if: ${{ !cancelled() }}` ; scripts sans dotenv, sortie limitée aux comptes.
- Changements de contrat des tests, tous légitimes et déclarés : en-têtes publics des photos (`photo-serving.spec.ts`, valeur attendue changée par contrat, pas une adaptation mécanique) ; `vercel-routing.spec.ts` réaligné sur le nouvel en-tête ; compteur de transactions « effacement interrompu » de 2 à 3 (la barrière occupe la première transaction, l'interruption reste après le premier groupe) ; horloges passées à `leaveAll` / `eraseAccountData`. Aucune assertion relâchée.

**Tests notables** :

- ✨ `server/auth/auth-log.spec.ts` — vraies erreurs Postgres injectées par contrainte, sérialisation profonde de toutes les méthodes `console` : il prouve vraiment l'absence de fuite.
- ✨ `server/images/hidden-recipe-photo.spec.ts` — 404 refusée comparée octet pour octet à la photo inconnue, et absence de lecture R2 prouvée par le journal du stockage.
- ✨ `server/account/account-erasure-race.spec.ts` — entrelacement rejoué dans la vraie fenêtre (après `eraseAccountData`, avant `deleteUser`), sur les deux chemins de suppression.

**Risque résiduel** (advisory, § 8) :

- réversibilité : code `continu` (Vercel) ; migration 0013 **irréversible** en production · monitoring : Vercel Observability à mettre en place, donc une régression ne remontera que par un utilisateur.
- ⚠️ `server/db/migrations/0013_account_erasures.sql` — ordre impératif : un déploiement sans la table ferait échouer **toute** création de groupe, toute adhésion et toute suppression de compte (`relation "account_erasures" does not exist` → 500). La migration doit passer en production **avant** la fusion. Un revert du code laisse la table, inerte.
- ⚠️ `server/images/photo-routes.ts` (via `recipePhotoUrlAt`) — la retenue compare `image_url` exactement à `${R2_PUBLIC_BASE_URL}/${key}`. Si cette base change (rebranding de domaine prévu au profil), les recettes masquées existantes ne correspondent plus et leur photo redevient publique, sans erreur visible. Lié à la conséquence connue d'ADR-0011 ; à traiter dans la spec du rebranding, ou par une recherche sur la clé.
- T1 : les arguments **objets simples** du journal de la bibliothèque passent par `loggable` sans être parcourus (par exemple `{ providerId, error }` dans `oauth2/callback.mjs:53`). Aucun de ces chemins installés ne porte d'erreur SQL aujourd'hui. À surveiller à chaque montée de version de Better Auth.
- Hors des gates : entrelacement réel des verrous (essai Neon au job `repetition`) ; premier passage réel de la purge ; comportement du CDN Vercel en production (une photo déjà en cache reste servie au plus 1 h : risque accepté).

**Points à corriger** (si REJECTED) :

1. `server/auth/auth-log.ts:8` — `message` est écrit brut alors que Better Auth y passe parfois l'erreur elle-même : `api/routes/session.mjs:370` (`GET /api/auth/list-sessions`, joignable par la route joker `/api/auth/*` avec une session fraîche) fait `ctx.context.logger.error(e)`. Sur une panne de base (Neon injoignable, par exemple), `e` est une `DrizzleQueryError`, et `console.error` imprime sa stack : `Failed query: select … from "sessions" … params: <user_id>, <date>`. Reproduit dans cette revue avec `betterAuthLogger.log('error', new DrizzleQueryError(…, ['user-SECRET-ID'], …))` : `params: user-SECRET-ID` apparaît dans la sortie. CA1 (« aucun paramètre SQL ») n'est donc pas tenu par le chemin `logger` que T1 annonce couvrir, et ce cas ne relève pas du résidu accepté de l'adaptateur, puisqu'il passe par notre propre `log`. **Correction** : faire passer `message` par le même sérialiseur que `details` (`message: loggable(message)`, ou un message vide avec l'erreur reléguée dans `details`). Ajouter un test de régression dans `auth-log.spec.ts` nommé d'après le symptôme (par exemple « une lecture des sessions en échec ne journalise ni identifiant ni paramètre SQL » : `GET /api/auth/list-sessions` sur une table `sessions` rendue illisible dans le test), vu rouge avant la correction. C'est le seul appel `logger.(error|warn)(<variable>)` de la version installée (grep sur `better-auth/dist` et `@better-auth/core/dist`) ; les autres passent une chaîne en `message`.
