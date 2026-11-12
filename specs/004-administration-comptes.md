# 004 — Administration des comptes

## Description

### Contexte

RecetteFlix est une application publique (Better Auth : email + mot de passe, Google, lien
magique, 2FA TOTP). Aucun rôle n'existe aujourd'hui : l'autorisation repose seulement sur
l'auteur (ADR-0004). Plusieurs specs renvoient des recours à « l'administration de la spec 004 » :

- ADR-0008 : un compte qui a perdu son authenticator et ses codes de secours est inaccessible ;
- spec 003 : un compte dont l'utilisateur n'a plus accès à l'adresse ne peut pas en changer ;
- ADR-0009 : pas de contenu orphelin que personne ne peut retirer.

La modération des contenus (commentaires, recettes, recettes de démonstration, masquage) fait
l'objet d'une spec suivante, **004 bis**, qui s'appuiera sur le rôle posé ici.

### Décisions de l'utilisateur

- 2026-11-07 : rôle stocké **en base** via le plugin admin de Better Auth ; le compte de
  l'utilisateur est **promu par un script**, jamais par l'API ; l'admin liste les inscrits,
  bannit et débannit, révoque les sessions.
- 2026-11-11 :
  - deux specs et deux PR : 004 (comptes) puis 004 bis (modération) ;
  - recours inclus dans la 004 : **retirer la 2FA** d'un compte et **supprimer un compte** ;
  - un compte banni ne peut plus se connecter, mais ses contenus publics **restent visibles** ;
  - l'espace admin est une **route `/admin`** chargée à la demande, protégée par un guard, avec un
    lien dans le menu du compte visible des seuls admins.
- 2026-11-11, après le plan technique :
  - un admin n'agit **jamais** sur son propre compte ni sur un autre admin, pour **toutes** les
    actions (bannir, révoquer, retirer la 2FA, supprimer) ;
  - journal des actions admin en **logs structurés** (Vercel), sans table d'audit ;
  - la modale de bannissement (motif + durée 1, 7, 30 jours ou sans limite) **tient lieu de
    confirmation** ;
  - le premier admin est promu par le **workflow GitHub** après application de 0008.

### Critères d'acceptation

- **CA1 — Rôle** :
  - un compte a le rôle `user` (par défaut) ou `admin`, stocké en base ;
  - un script (`pnpm` + confirmation explicite, utilisable contre une branche Neon jetable puis
    la prod) promeut ou rétrograde un compte par son email ;
  - aucune route de l'API ne permet de changer un rôle ;
  - toute route admin répond 401 sans session et 403 sans le rôle `admin`, vérifié côté serveur
    à chaque requête (le rôle n'est jamais lu depuis le client).
- **CA2 — Accès à l'espace** :
  - `/admin` n'est atteignable que par un admin (guard) ; un non-admin est redirigé sans fuite
    d'information ;
  - le lien « Administration » apparaît dans le menu du compte pour un admin seulement ;
  - la route est chargée à la demande (aucun impact sur le bundle initial).
- **CA3 — Liste des inscrits** : `/admin` liste les comptes, paginée et bornée, avec recherche par
  email ou nom. Chaque ligne affiche le nom, l'email, la date d'inscription, le rôle, l'état
  (actif ou banni, avec motif et échéance) et si la 2FA est active.
- **CA4 — Bannir et débannir** :
  - l'admin bannit un compte avec un motif et une durée (ou sans limite) ;
  - le bannissement révoque toutes ses sessions et bloque toute nouvelle connexion, quelle que
    soit la méthode (mot de passe, Google, lien magique), avec un message clair ;
  - ses recettes et commentaires restent visibles ;
  - débannir rétablit la connexion ;
  - un admin ne peut pas se bannir lui-même ni bannir un autre admin.
- **CA5 — Sessions** : l'admin voit le nombre de sessions actives d'un compte et peut toutes les
  révoquer ; le compte est déconnecté à sa prochaine requête.
- **CA6 — Retirer la 2FA** : l'admin retire le second facteur d'un compte (secret et codes de
  secours effacés) ; ses sessions sont révoquées ; il se reconnecte avec son seul mot de passe et
  peut réactiver la 2FA.
- **CA7 — Supprimer un compte** : l'admin supprime un compte (sauf le sien et ceux des admins) ;
  la suppression suit **la même cascade** que l'auto-suppression de la spec 003 (recettes, photos
  R2, favoris, commentaires, votes, second facteur).
- **CA8 — Confirmation et retour** : toute action destructrice (bannir, révoquer, retirer la 2FA,
  supprimer) passe par la modale de confirmation maison (spec 011) et se conclut par un toast
  (spec 009) ; la liste reflète le nouvel état.
- **CA9 — Traçabilité** : chaque action admin est journalisée côté serveur (qui, quoi, sur qui,
  quand), sans PII superflue dans les logs.
- **CA10 — Sécurité** :
  - routes Hono validées par Zod, erreurs RFC 9457 sans fuite ;
  - limite de débit sur les routes admin ;
  - CSRF par l'en-tête `Origin` comme les autres écritures ;
  - toute migration est additive, répétée sur une branche Neon jetable puis appliquée en
    production **avant** la fusion, avec l'accord de l'utilisateur.
- **CA11 — Accessibilité et rendu** : aucune violation axe, contraste AA, parcours complet au
  clavier, tableau lisible à 1280 et 375 px.

### Hors périmètre

- Modération des contenus : supprimer un commentaire ou une recette d'autrui, modifier les
  recettes de démonstration, masquer sans supprimer (spec 004 bis).
- Changement d'email d'un compte par l'admin, usurpation d'identité (« impersonate »).
- Statistiques produit (spec 005).
- Gestion des rôles par l'interface.

## Plan technique

Décision structurante : cf. ADR-0016 (`docs/adr/0016-administration-des-comptes-plugin-admin-ferme.md`).
Faits vérifiés dans `node_modules` (better-auth 1.7.18, `@angular/router` 22.2.4) : cf. § Context
de l'ADR ; chaque comportement de Better Auth sur lequel ce plan s'appuie y est sourcé.

### 1. Architecture

```
/compte (menu « Rubriques du compte ») ── lien « Administration » si session.isAdmin()
/admin ── canMatch: requireAdmin ── loadChildren: features/admin/admin.routes (chunk lazy)
            AdminPage ── providers: [AdminAccountsFacade]
              ├─ AccountSearch · AccountsTable ─ AccountActions (par ligne) · AccountsPagination
              └─ BanDialog (dialog[appModalDialog], spec 011)
                       │ ConfirmationFacade (ADR-0014) · NotificationStore (ADR-0012) · SessionStore
              AdminAccountsGateway (port) ─ HttpAdminAccountsGateway (fourni par admin.routes)
                                   ▼
GET    /api/admin/accounts?q=&page=          DELETE /api/admin/accounts/:id/sessions
POST   /api/admin/accounts/:id/ban           DELETE /api/admin/accounts/:id/two-factor
DELETE /api/admin/accounts/:id/ban           DELETE /api/admin/accounts/:id
                                   │
adminRoutes (server/admin/admin-routes.ts) : adminAudit → limit('admin') → requireAdmin → validate
     decideAccountAction (pur) · banStatusOf (pur) · toAdminAccountView (pur)
                                   │
AccountAdministration (port) ─ createBetterAuthAdministration (internalAdapter Better Auth)
     eraseAccountData (compose.ts, ADR-0009)        users / sessions / two_factors
                                   ▲
Better Auth + plugin admin : hook session.create.before (BANNED_USER) ; /api/auth/admin/* → 404
bannedSignInPolicy (hooks.after) : 403 BANNED_USER sur GET → 302 /connexion?error=BANNED_USER

pnpm db:set-role (CLI) ── assignRole (Drizzle) ── users.role   ;   workflow db-set-role.yml
```

- **Serveur** : un sous-routeur Hono `adminRoutes(deps)` monté par `app.route('/api/admin', …)`
  avant `app.notFound` (précédent `accountRoutes`). L'accès aux comptes passe par un **port**
  `AccountAdministration` injecté via `AuthService.administration` (il n'existe qu'avec l'instance
  Better Auth, comme `listSessions`) ; logique pure séparée des handlers (décision de droit, état de
  bannissement, vue publique).
- **Front** : feature `features/admin/` — `domain` pur (mapping ligne, demandes de confirmation,
  messages d'échec, durées), `infra` (gateway HTTP validant par Zod), une **facade** scoped à la
  page, `ui` découpée en un conteneur et cinq composants. Tout est dans un chunk chargé à la
  demande : la gateway est fournie par `admin.routes.ts` (pas dans `app.config.ts`, qui est eager).
- **Frontière presenter / view-model** : la dérivation (libellés d'état, dates, rôle, sessions,
  « Vous », droit d'action) sort dans la fonction pure `toAccountRow` (`domain/account-row.ts`),
  consommée par un `computed` de la facade ; les composants ne gardent que la glue DOM (focus,
  dialog, formulaire). Pas de classe presenter : la facade porte les `computed` d'écran (précédent
  spec 012).
- **Landmarks** : `app.html` garde `banner` (navbar), `main` et `contentinfo`. `AdminPage` rend une
  `<section aria-labelledby="admin-title">` avec `h1` ; ni `header`, ni `main`, ni `footer`.

### 2. Fichiers à créer / modifier

Serveur :

| Fichier                                                                              | Action           | Rôle                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server/db/schema.ts`                                                                | modifier         | `users` : `role`, `banned`, `banReason`, `banExpires` + `CHECK` ; `sessions` : `impersonatedBy` (cf. § 3).                                                                                                                                                                                                                                 |
| `server/db/migrations/0008_*.sql` + `meta/0008_snapshot.json` + `meta/_journal.json` | générer          | `pnpm db:generate`, jamais écrits à la main ; SQL relu contre le contrat § 3.                                                                                                                                                                                                                                                              |
| `server/db/migrations.spec.ts`                                                       | modifier (qa)    | Colonnes, défauts, `CHECK`, application sur le schéma 0000 → 0007 sans perte.                                                                                                                                                                                                                                                              |
| `src/app/core/models/user-role.model.ts`                                             | créer            | `UserRoleSchema = z.enum(['user', 'admin'])`, `UserRole` (partagé front / API / schéma DB).                                                                                                                                                                                                                                                |
| `server/auth/auth-service.ts`                                                        | modifier         | `Viewer` utilisateur gagne `role: UserRole` ; `AdminViewer` ; `AuthService.administration`.                                                                                                                                                                                                                                                |
| `server/auth/auth.ts`                                                                | modifier         | Plugin `admin({ bannedUserMessage })` ; `hooks.after` composé (bannissement puis 2FA) ; `getViewer` lit `role` ; `administration`.                                                                                                                                                                                                         |
| `server/auth/banned-sign-in-policy.ts`                                               | créer            | Politique `hooks.after` : 403 `BANNED_USER` sur `/magic-link/verify` et `/verify-email` → redirection `/connexion?error=BANNED_USER`.                                                                                                                                                                                                      |
| `server/auth/second-factor-policy.ts`                                                | modifier         | Exposer la politique sous une forme composable avec la précédente (un seul `hooks.after`).                                                                                                                                                                                                                                                 |
| `server/auth/auth-routes.ts`                                                         | modifier         | `/admin` et `/admin/*` → 404 problem+json, avant le relais `auth.handler`.                                                                                                                                                                                                                                                                 |
| `server/auth/session.ts`                                                             | modifier         | `requireAdmin(auth)` : 401 sans session, 403 sans le rôle, `c.var.admin: AdminViewer`.                                                                                                                                                                                                                                                     |
| `server/auth/better-auth-administration.ts`                                          | créer            | `createBetterAuthAdministration(context, { eraseAccountData })` : implémentation du port sur `internalAdapter`.                                                                                                                                                                                                                            |
| `server/admin/account-administration.ts`                                             | créer            | Port `AccountAdministration`, types `AdministeredAccount`, `ManageableAccount` (marque).                                                                                                                                                                                                                                                   |
| `server/admin/account-action.ts`                                                     | créer            | `decideAccountAction(actor, target)` pur.                                                                                                                                                                                                                                                                                                  |
| `server/admin/ban-status.ts`                                                         | créer            | `banStatusOf(account, nowMs)`, `banExpiry(durationDays, nowMs)` purs.                                                                                                                                                                                                                                                                      |
| `server/admin/admin-account-view.ts`                                                 | créer            | `toAdminAccountView(account, actor, sessions, nowMs)` → `AdminAccountSchema.parse`.                                                                                                                                                                                                                                                        |
| `server/admin/admin-routes.ts`                                                       | créer            | Sous-routeur des 6 routes.                                                                                                                                                                                                                                                                                                                 |
| `server/admin/role-assignment.ts`                                                    | créer            | `assignRole(db, { email, role })` (Drizzle) → `RoleAssignmentOutcome`.                                                                                                                                                                                                                                                                     |
| `server/admin/set-role-args.ts`                                                      | créer            | `parseSetRoleArgs(argv)` pur → arguments validés ou refus (confirmation).                                                                                                                                                                                                                                                                  |
| `server/db/set-role.ts`                                                              | créer            | CLI mince : env, `parseSetRoleArgs`, `assignRole`, événement JSON, code de sortie.                                                                                                                                                                                                                                                         |
| `server/security-log.ts`                                                             | modifier         | `AdminAuditEvent` dans l'union `SecurityEvent` ; `adminAudit(action)` à côté de `audit`.                                                                                                                                                                                                                                                   |
| `server/app.ts`                                                                      | modifier         | Budget `admin` (60/min) ; montage `adminRoutes`.                                                                                                                                                                                                                                                                                           |
| `server/testing/admin.ts`                                                            | créer (qa)       | `promoteToAdmin(db, email)` (via `assignRole`), `banned(...)` helpers de mise en place.                                                                                                                                                                                                                                                    |
| `package.json`                                                                       | modifier         | `"db:set-role": "tsx server/db/set-role.ts"`.                                                                                                                                                                                                                                                                                              |
| `.github/workflows/db-set-role.yml`                                                  | créer            | Dispatch manuel : répétition (branche Neon jetable) / production (phrase de confirmation).                                                                                                                                                                                                                                                 |
| Specs (qa)                                                                           | créer / modifier | `server/admin/*.spec.ts`, `server/auth/auth-bannissement.spec.ts`, `server/auth/auth-routes.spec.ts`, `server/security-log.spec.ts`, sweep `role` des littéraux `Viewer` (`recipes/authorization.spec.ts`, `feedback/comment-authorization.spec.ts`, `auth/auth-inscription.spec.ts`) et du faux `AuthService` d'`account/avatar.spec.ts`. |

Partagé :

| Fichier                                                     | Action   | Rôle                                      |
| ----------------------------------------------------------- | -------- | ----------------------------------------- |
| `src/app/core/models/admin-account.model.ts` (+ `.spec.ts`) | créer    | Schémas Zod de l'API admin (cf. § 3).     |
| `src/app/core/models/session.model.ts`                      | modifier | `SessionUserSchema.role: UserRoleSchema`. |

Front :

| Fichier                                                                                     | Action             | Rôle                                                                                                                        |
| ------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| `src/app/features/auth/session.store.ts`                                                    | modifier           | `isAdmin = computed(() => this.user()?.role === 'admin')`.                                                                  |
| `src/app/features/auth/require-admin.guard.ts` (+ spec)                                     | créer              | `CanMatchFn` : admin → `true` ; connecté → `/` ; visiteur → `/connexion?returnUrl=/admin`.                                  |
| `src/app/features/auth/domain/sign-in-failure.ts`, `auth-error-message.ts` (+ specs)        | modifier           | `BANNED_USER` (retour et 403) → message unique.                                                                             |
| `src/app/features/auth/testing/session-body.builder.ts`                                     | modifier (qa)      | Défaut `role: 'user'`.                                                                                                      |
| `src/app/app.routes.ts`                                                                     | modifier           | `{ path: 'admin', canMatch: [requireAdmin], loadChildren: () => import('./features/admin/admin.routes') }` avant `**`.      |
| `src/app/features/admin/admin.routes.ts`                                                    | créer              | `default` : route `''` → `AdminPage`, `providers: [{ provide: AdminAccountsGateway, useClass: HttpAdminAccountsGateway }]`. |
| `src/app/features/admin/domain/admin-accounts.gateway.ts`                                   | créer              | Port abstrait `AdminAccountsGateway`.                                                                                       |
| `src/app/features/admin/domain/account-row.ts` (+ spec)                                     | créer              | `toAccountRow(account)` : view-model d'une ligne.                                                                           |
| `src/app/features/admin/domain/admin-confirmations.ts` (+ spec)                             | créer              | `ConfirmationRequest` de révocation, retrait 2FA, suppression.                                                              |
| `src/app/features/admin/admin-failure.ts` (+ spec)                                          | créer              | `adminFailureNotice(cause)` : codes `SELF_TARGET`, `ADMIN_TARGET`, `TWO_FACTOR_NOT_ENABLED`, 404, sinon `failureNotice`.    |
| `src/app/features/admin/domain/ban-duration.ts`                                             | créer              | `BAN_DURATIONS` (1, 7, 30 jours, sans limite) `as const`.                                                                   |
| `src/app/features/admin/infra/http-admin-accounts.gateway.ts` (+ spec)                      | créer              | `HttpAdminAccountsGateway`.                                                                                                 |
| `src/app/features/admin/admin-accounts.facade.ts`                                           | créer              | `AdminAccountsFacade` (cf. § 4-5).                                                                                          |
| `src/app/features/admin/ui/admin-page.ts` (+ spec)                                          | créer              | Conteneur : section, titres, états, orchestration du focus et du dialog.                                                    |
| `src/app/features/admin/ui/account-search.ts`                                               | créer              | Formulaire `role="search"`.                                                                                                 |
| `src/app/features/admin/ui/accounts-table.ts`                                               | créer              | Tableau, région défilante, légende.                                                                                         |
| `src/app/features/admin/ui/account-actions.ts`                                              | créer              | Boutons d'action d'une ligne.                                                                                               |
| `src/app/features/admin/ui/ban-dialog.ts` (+ spec)                                          | créer              | Modale de bannissement (motif, durée), Signal Forms.                                                                        |
| `src/app/features/admin/ui/accounts-pagination.ts`                                          | créer              | `nav` de pagination.                                                                                                        |
| `src/app/features/admin/testing/admin-http.ts`                                              | créer (qa)         | `anAdminAccount()`, `anAccountPage()`, matchers de requêtes.                                                                |
| `src/app/features/account/ui/account-page.ts`                                               | modifier           | `sections` en `computed` : entrée « Administration » (`/admin`) si `session.isAdmin()`.                                     |
| `src/app/shared/ui/icon/icons.manifest.json` + `icon-sprite.generated.ts` (+ sprite public) | modifier / générer | `user-gear`, `user-gear-fill` (`@phosphor-icons/core` 2.1.1, `user-gear-bold.svg` présent) ; `pnpm icons:build`.            |

### 3. Modèles de données

**Base (Drizzle, `server/db/schema.ts`)** — colonnes du plugin `admin`, noms JS = champs attendus
par l'adaptateur :

```ts
export const users = pgTable(
  'users',
  {
    // … colonnes existantes
    role: text('role').$type<UserRole>().notNull().default('user'),
    banned: boolean('banned').notNull().default(false),
    banReason: text('ban_reason'),
    banExpires: timestamp('ban_expires', { withTimezone: true }),
  },
  (t) => [check('users_role_check', sql`${t.role} IN ('user', 'admin')`)],
);
// sessions : impersonatedBy: text('impersonated_by') — exigée par le schéma du plugin, jamais écrite.
```

- **Contrat SQL attendu de `0008`** (vérifier le fichier généré, sinon corriger le schéma et
  régénérer) : uniquement `ALTER TABLE "users" ADD COLUMN` × 4 (`"role" text DEFAULT 'user' NOT
NULL`, `"banned" boolean DEFAULT false NOT NULL`, `"ban_reason" text`, `"ban_expires" timestamp
with time zone`), `ALTER TABLE "sessions" ADD COLUMN "impersonated_by" text`, `ALTER TABLE
"users" ADD CONSTRAINT "users_role_check" CHECK (…)`. **Aucun** `DROP`, aucun `ALTER COLUMN`,
  aucune autre table. Expand pur : l'ancien code ignore ces colonnes, les lignes existantes
  prennent `role = 'user'`, `banned = false`.
- Pas d'index : liste admin triée par `created_at` sur une table de quelques centaines de lignes,
  recherche `ILIKE '%q%'` (balayage assumé, volume familial).

**Schémas partagés** — `src/app/core/models/admin-account.model.ts` (types par `z.infer`,
`Readonly<…>` sur les sorties) :

- `ADMIN_PAGE_SIZE = 20` (constante, le client ne choisit pas la taille).
- `AccountStatusSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('active') }), z.object({ kind: z.literal('banned'), reason: z.string().nullable(), expiresAt: z.iso.datetime().nullable() })])`.
- `AdminAccountSchema = z.object({ id: z.string().min(1), name: z.string(), email: z.string(), createdAt: z.iso.datetime(), role: UserRoleSchema, status: AccountStatusSchema, twoFactorEnabled: z.boolean(), activeSessions: z.number().int().min(0), self: z.boolean(), manageable: z.boolean() })`
  — `email` en `z.string()` (pas `z.email()` : une adresse acceptée par Better Auth ne doit pas
  rendre la page invalide) ; `manageable` sert l'affichage seul, le serveur redécide.
- `AdminAccountPageSchema = z.object({ items: z.array(AdminAccountSchema), total: z.number().int().min(0), page: z.number().int().min(1), pageSize: z.number().int().min(1) })`.
- `AdminAccountQuerySchema = z.object({ q: z.string().trim().max(100).optional().transform((q) => (q === '' ? undefined : q)), page: z.coerce.number().int().min(1).max(10_000).default(1) })`.
- `BanReasonSchema = z.string().trim().min(1, 'Indiquez le motif du bannissement.').max(200, 'Le motif ne doit pas dépasser 200 caractères.')`.
- `BanDurationDaysSchema = z.union([z.literal(1), z.literal(7), z.literal(30), z.null()])` — `null`
  = sans limite. Contrainte structurelle encodée dans le type : `BAN_DURATIONS` (front) est
  `satisfies readonly { days: BanDurationDays; label: string }[]`, aucune autre durée n'est
  représentable.
- `BanAccountSchema = z.strictObject({ reason: BanReasonSchema, durationDays: BanDurationDaysSchema })`.
- `session.model.ts` : `SessionUserSchema` gagne `role: UserRoleSchema` (sans défaut : l'API le
  renvoie toujours, un champ absent est une réponse invalide).

**Serveur, types internes** (`server/admin/account-administration.ts`) :

- `AdministeredAccount = Readonly<{ id: AccountId; name; email; createdAt: Date; role: UserRole; banned: boolean; banReason: string | null; banExpires: Date | null; twoFactorEnabled: boolean }>`
  — `AccountId` : marque Zod `AccountIdSchema` (identifiant lu dans l'URL, **distinct** de
  `UserId`, qui ne vient que d'une session).
- `ManageableAccount = AdministeredAccount & { readonly [manageable]: true }` (`unique symbol`
  non exporté) : **seule** `decideAccountAction` la fabrique.
- `AccountAdministration` :
  - `list({ search: string | null; offset: number; limit: number }): Promise<{ items: readonly AdministeredAccount[]; total: number }>` ;
  - `activeSessionCounts(ids: readonly AccountId[], now: Date): Promise<ReadonlyMap<AccountId, number>>` ;
  - `find(id: AccountId): Promise<AdministeredAccount | null>` ;
  - `ban(target: ManageableAccount, ban: { reason: string; expiresAt: Date | null }): Promise<void>` ;
  - `unban(target)`, `revokeSessions(target)`, `deleteAccount(target)` : `Promise<void>` ;
  - `removeTwoFactor(target): Promise<'removed' | 'not-enabled'>`.
- `AdminViewer = Extract<Viewer, { kind: 'user' }> & { readonly role: 'admin' }` : les handlers
  admin ne reçoivent qu'un acteur dont le rôle est prouvé par `requireAdmin`.
- `decideAccountAction(actor: AdminViewer, target: AdministeredAccount | null)` →
  `{ kind: 'not-found' } | { kind: 'self' } | { kind: 'admin-target' } | { kind: 'allowed'; target: ManageableAccount }`.
  Règle unique pour **toutes** les actions (bannir, débannir, révoquer, retirer la 2FA,
  supprimer) : ni soi-même, ni un compte `admin` (cf. § 9).
- `banStatusOf({ banned, banReason, banExpires }, nowMs)` → `AccountStatus` : banni si `banned` et
  (`banExpires === null` ou `banExpires > now`), sinon actif (échéance passée = actif, même avant
  que le hook du plugin ne remette `banned` à `false`).
- `banExpiry(durationDays, nowMs)` → `Date | null` (`now + jours × 86 400 000`).
- `RoleAssignmentOutcome = { kind: 'updated'; userId } | { kind: 'unchanged'; userId } | { kind: 'not-found' }`.
- `AdminAuditEvent = { action: 'admin-accounts-list' | 'admin-account-ban' | 'admin-account-unban' | 'admin-sessions-revoke' | 'admin-two-factor-remove' | 'admin-account-delete' | 'admin-role-change'; outcome: 'succeeded' | 'refused'; actorId?: UserId; targetId?: AccountId; at: string }`
  — aucun champ libre (ni email, ni motif, ni terme de recherche), comme `SecurityEvent`.

### 4. API, réactivité et comportements

**Routes admin** (`/api/admin`, toutes : `adminAudit(action)` → `limit('admin', 60)` →
`requireAdmin` → `validate(...)` ; `IdParamSchema` puis `AccountIdSchema` pour `:id`) :

| Route                                         | Action d'audit            | Réponses                                                                            |
| --------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| `GET /accounts?q=&page=`                      | `admin-accounts-list`     | 200 `AdminAccountPage`, `cache-control: no-store` ; 400 ; 401 ; 403 ; 429.          |
| `POST /accounts/:id/ban` (`BanAccountSchema`) | `admin-account-ban`       | 204 ; 400 ; 401 ; 403 (`SELF_TARGET`, `ADMIN_TARGET`, non-admin) ; 404 ; 413 ; 429. |
| `DELETE /accounts/:id/ban`                    | `admin-account-unban`     | 204 (idempotent) ; 401 ; 403 ; 404 ; 429.                                           |
| `DELETE /accounts/:id/sessions`               | `admin-sessions-revoke`   | 204 (idempotent) ; 401 ; 403 ; 404 ; 429.                                           |
| `DELETE /accounts/:id/two-factor`             | `admin-two-factor-remove` | 204 ; 409 `TWO_FACTOR_NOT_ENABLED` ; 401 ; 403 ; 404 ; 429.                         |
| `DELETE /accounts/:id`                        | `admin-account-delete`    | 204 ; 401 ; 403 ; 404 ; 429.                                                        |

- **Ordre** : 401 / 403 (rôle) **avant** toute validation de corps (un non-admin n'apprend rien de
  la forme attendue) ; puis existence avant droit : `administration.find(id)` → 404 ;
  `decideAccountAction` → 403 problem `{ code: 'SELF_TARGET', title: 'Action impossible sur votre
propre compte' }` / `{ code: 'ADMIN_TARGET', title: 'Action impossible sur un compte
administrateur' }` ; puis écriture.
- **Liste** : `offset = (page - 1) × 20` ; `internalAdapter.listUsers(20, offset, { field:
'createdAt', direction: 'desc' }, where)` + `countTotalUsers(where)` ; `where` = deux clauses
  `contains` `mode: 'insensitive'` `connector: 'OR'` sur `email` et `name` quand `q` est présent.
  Sessions actives : **une** requête `adapter.findMany({ model: 'session', where: [userId in ids,
expiresAt > now], limit: 1000 })` comptée en mémoire (pas de N+1 ; limite explicite car
  `findMany` est borné à 100 par défaut). `self` / `manageable` / `status` calculés par les
  fonctions pures avec la `Clock` de `AppDeps`. Page au-delà du total → 200 `items: []`.
- **Bannir** : `banExpires = banExpiry(durationDays, clock.now())` ; `updateUser(id, { banned:
true, banReason, banExpires })` **puis** `deleteUserSessions(id)` (même ordre que le plugin :
  une session créée après la mise à jour est refusée par le hook, une session antérieure est
  supprimée). Rebannir un compte banni remplace motif et échéance.
- **Débannir** : `updateUser(id, { banned: false, banReason: null, banExpires: null })`.
- **Révoquer** : `deleteUserSessions(id)` ; le compte reçoit 401 / `get-session` `null` à sa
  requête suivante (aucun `cookieCache`).
- **Retirer la 2FA** : compte sans 2FA → 409 ; sinon `updateUser(id, { twoFactorEnabled: false })`,
  `adapter.deleteMany({ model: 'twoFactor', where: [{ field: 'userId', value: id }] })` (secret et
  codes de secours), `deleteUserSessions(id)` — séquence du `disable` du plugin `twoFactor`, plus
  la révocation. Le compte se reconnecte par mot de passe sans défi (un compte 2FA a toujours un
  mot de passe : `keepsPasswordUnderTwoFactor`) et peut réactiver la 2FA.
- **Supprimer** : `eraseAccountData(id)` (option de `createAuth`, la même fonction composée que
  pour `/delete-user` : photos R2, favoris, votes, commentaires, recettes), puis
  `internalAdapter.deleteUser(id)` et `deleteUserSessions(id)` — séquence de `/delete-user`
  (ADR-0009, mêmes résidus acceptés, ligne `two_factors` emportée par la cascade Postgres).
- **Endpoints du plugin fermés** : `authRoutes` route `/admin` et `/admin/*` (toutes méthodes) vers
  un 404 problem+json **avant** `.on(['GET', 'POST'], '*', …)`. `update-user` (`UpdateUserSchema`
  strict) et `sign-up/email` ne peuvent pas écrire `role` (`input: false` du plugin + schéma strict).
- **Connexion bannie** (toutes méthodes, cf. ADR-0016 § Context) : `sign-in/email`,
  `two-factor/verify-*`, `sign-in/social` à jeton → 403 JSON `{ code: 'BANNED_USER' }` ;
  `callback/:id` → 302 `/connexion?error=BANNED_USER&error_description=…` (Better Auth) ;
  `magic-link/verify`, `verify-email` → 302 `/connexion?error=BANNED_USER` (`bannedSignInPolicy`).
  Le refus n'intervient **qu'après** la preuve (mot de passe, jeton, OAuth) : aucune énumération
  de comptes bannis. `bannedUserMessage: 'Ce compte est suspendu.'` (lu par aucun écran : le front
  traduit le code).
- **Journal** : `adminAudit(action)` lit le `Viewer` avant `next()` (précédent `audit`), puis
  enregistre `{ action, outcome, actorId?, targetId?, at: clock }` selon le statut (2xx →
  `succeeded`, 4xx → `refused`, 3xx/5xx → rien) ; `targetId` = paramètre `:id` s'il passe
  `AccountIdSchema`. Le script de rôle émet `admin-role-change` sur sa sortie standard.
- **Script de rôle** : `pnpm db:set-role --email <email> --role user|admin --confirm <email>`.
  `parseSetRoleArgs` (`node:util` `parseArgs`, Zod) refuse si `--confirm` diffère de `--email`
  (après normalisation `trim` + minuscules) ; `assignRole` fait `UPDATE users SET role = $r,
updated_at = now() WHERE lower(email) = $e AND role <> $r RETURNING id`, puis relit pour
  distinguer `unchanged` de `not-found`. La CLI affiche l'hôte visé (`new URL(DATABASE_URL).host`,
  jamais les identifiants), l'événement JSON sans email, et sort en code 1 sur refus ou compte
  introuvable.
- **Workflow `db-set-role.yml`** (calqué sur `db-seed.yml`, actions épinglées par SHA) : entrées
  `target` (`repetition` | `production`), `email`, `role` (choix), `confirmation` ; première étape
  `::add-mask::` de l'email ; entrées passées par `env:`, **jamais** interpolées `${{ }}` dans un
  `run` (injection de script). Répétition : branche Neon jetable, `pnpm db:migrate`,
  `pnpm db:set-role`, suppression de la branche (`if: always()`). Production : environnement
  `production`, saisie exacte de `CHANGER UN RÔLE EN PROD`, puis `pnpm db:set-role`.

**Front — réactivité** (signals d'abord ; `rxResource` car la gateway rend des `Observable`,
précédent `FavoritesGateway`) :

- `AdminAccountsFacade` (`@Injectable()`, fournie par `AdminPage`) :
  - `query = signal<{ q: string; page: number }>({ q: '', page: 1 })` (privé) ;
    `accounts = rxResource({ params: () => query(), stream: ({ params }) => gateway.page(params) })` ;
  - lecture seule exposée : `rows = computed(() => accounts.value()?.items.map(toAccountRow) ?? [])`,
    `total`, `page`, `pageCount = computed(() => Math.max(1, Math.ceil(total / pageSize)))`,
    `searchedFor`, `loading`, `readFailed = computed(() => accounts.error() !== undefined)`,
    `busyAccountId: Signal<string | null>` ;
  - `search(q)` → `{ q: q.trim(), page: 1 }` ; `goTo(page)` borné à `[1, pageCount]` ;
    `retry()` → `accounts.reload()` ;
  - `unban(row)`, `ban(row, input)` : pas de confirmation (la modale de bannissement est la
    confirmation, cf. ci-dessous) ; `revokeSessions(row)`, `removeTwoFactor(row)`,
    `deleteAccount(row)` : `if (!(await confirmations.ask(request(row)))) return 'cancelled'` ;
    puis requête ; succès → toast `success` + `accounts.reload()` ; échec →
    `adminFailureNotice(cause)` + `accounts.reload()` sur 404 / 409. Une action déjà en vol
    (`busyAccountId` non nul) est ignorée. Chaque méthode rend
    `Promise<'done' | 'cancelled' | 'failed'>` : la page en déduit le focus.
  - 403 **sans** code (le rôle a été retiré entre-temps) → `session.refresh()` ; `AdminPage` a un
    `effect` qui quitte vers `/` dès que `session.isAdmin()` devient faux (précédent
    `AccountPage.leaveWhenSignedOut`).
- **Recherche** : soumise (bouton « Rechercher » / Entrée), pas de recherche à la frappe : pas de
  minuterie, pas de rafale de requêtes contre le budget de 60/min, pas d'annonce à chaque touche.
- **`toAccountRow(account)`** → `{ id, name, email, joinedOn (formatLongDate), roleLabel
('Administrateur' | 'Membre'), self, manageable, banned, statusLabel ('Actif' | 'Banni'),
banDetail ('Motif : … · jusqu’au 18 novembre 2026' | '… · sans limite' | null), twoFactorLabel
('Activée' | 'Désactivée'), twoFactorEnabled, sessionsLabel ('Aucune session' | '1 session
active' | 'N sessions actives'), activeSessions }`. Dates via `formatLongDate`
  (`features/account/domain/format-date.ts`, réutilisé : module pur, même fuseau Europe/Paris).
- **Garde** `requireAdmin: CanMatchFn` : `await session.whenKnown()` ; admin → `true` ; connecté
  non admin → `router.createUrlTree(['/'])` (même effet qu'une URL inconnue, aucun message) ;
  visiteur → `createUrlTree(['/connexion'], { queryParams: { returnUrl: '/admin' } })` (précédent
  `requireSession`). `canMatch` plutôt que `canActivate` : le chunk admin n'est pas téléchargé pour
  un non-admin.
- **Messages de connexion** : `returnMessage('BANNED_USER')` et `authErrorMessage({ kind:
'forbidden', code: 'BANNED_USER' }, 'sign-in' | 'verify')` → « Ce compte est suspendu. Vous ne
  pouvez plus vous connecter pour le moment. » (sans motif ni échéance : le motif est une note
  interne de l'administration).

### 5. État partagé & coordination

- **`AdminAccountsFacade`** : **facade**, pas store — instance-scopée à `AdminPage`
  (`providers: [AdminAccountsFacade]`), elle ré-expose des slices d'un `rxResource` et coordonne
  gateway, confirmation, notifications et session ; aucun état partagé entre composants non liés.
  Signals exposés via `computed` / `.asReadonly()`, jamais `WritableSignal`.
- **Port front** `AdminAccountsGateway` : `page(query)` → `Observable<AdminAccountPage>` ;
  `ban(id, input: BanAccountInput)`, `unban(id)`, `revokeSessions(id)`, `removeTwoFactor(id)`,
  `deleteAccount(id)` → `Observable<void>`. `HttpAdminAccountsGateway` : `HttpClient`,
  `AdminAccountPageSchema.parse` sur la réponse, ids par `encodeURIComponent`, `q` omis s'il est
  vide.
- **`SessionStore`** : gagne `isAdmin` (lecture seule). Pas d'autre responsabilité.
- **Serveur** : `AccountAdministration` est un **gateway** (frontière vers Better Auth), sans état
  ni coordination ; les décisions vivent dans `admin-routes.ts` + fonctions pures.
  `createBetterAuthAdministration` reçoit `() => auth.$context` et `eraseAccountData` ; il est
  construit dans `createAuth` et exposé par `AuthService.administration`.

### 6. Accessibilité, sécurité, rendu

- **Structure** : `h1` « Administration », `h2` « Comptes » (`tabindex="-1"`, cible de focus) ;
  `<form role="search">` avec `<label>` « Rechercher par nom ou email », `input type="search"`,
  bouton « Rechercher » ; statut `<p role="status">` : « 12 comptes » / « Aucun compte ne
  correspond à « … ». » (texte interpolé).
- **Tableau** : `<table>` + `<caption>` « Comptes inscrits, page 2 sur 3 » ; `th scope="col"` :
  Compte, Inscription, Rôle, État, Double authentification, Sessions, Actions ; première cellule
  `th scope="row" id="account-{id}" tabindex="-1"` (nom, email en dessous, badge « Vous »).
  Enveloppe `<div role="region" aria-labelledby="{caption id}" tabindex="0" class="overflow-x-auto">`
  avec `aria-busy` pendant le chargement ; colonne « Compte » `sticky left-0` à fond opaque. À
  375 px le tableau défile horizontalement dans sa région focusable (exception « tableaux de
  données » du critère WCAG 1.4.10) ; aucun défilement horizontal de la page.
- **Actions** (lignes `manageable` seulement ; sinon « — » + texte masqué « Aucune action
  possible ») : **un seul** bouton « Bannir » / « Débannir » dont le libellé bascule (même élément,
  le focus reste) ; « Révoquer les sessions » ; « Retirer la 2FA » si active ; « Supprimer ».
  Texte visible, distingués par `aria-describedby="account-{id}"` (pas d'`aria-label`). Ligne en
  vol : `aria-busy` sur la ligne, boutons inertes par garde de la facade (pas `disabled`, qui
  ferait perdre le focus).
- **Focus** : bannir / débannir → reste sur le bouton ; révoquer / retirer la 2FA → `th` de la
  ligne ; supprimer → `h2` « Comptes » ; changement de page / recherche → `h2`. Annulation d'une
  confirmation → retour à l'ouvreur (`ModalDialog`, ADR-0014).
- **Bannissement** : `BanDialog` sur la primitive `dialog[appModalDialog]` (spec 011), rendu sous
  `@if` par `AdminPage` hors du tableau ; titre `h2` « Bannir {nom} ? », texte « Ses sessions
  seront révoquées et la connexion lui sera refusée. Ses recettes et commentaires restent
  visibles. » ; `textarea` « Motif » (Signal Forms, `validateStandardSchema(path.reason,
BanReasonSchema)`, compteur « n/200 » par `aria-describedby`, erreur sous le champ,
  `aria-invalid`) ; `fieldset` + `legend` « Durée » : radios « 1 jour », « 7 jours » (défaut),
  « 30 jours », « Sans limite » ; boutons « Bannir le compte » (soumission) et « Annuler ». Cette
  modale **est** la confirmation du bannissement (titre interrogatif, conséquences, bouton
  explicite, Échap / Annuler sans effet) : pas de seconde modale `ConfirmationFacade` à la suite.
  Soumission valide → la page retire la modale **puis** la facade envoie la requête (le toast naît
  après la fermeture, ADR-0014 décision 4).
- **Confirmations** (`ConfirmationFacade.ask`) :
  - révoquer : `{ title: 'Révoquer les sessions de {nom} ?', message: 'Toutes ses sessions seront fermées ; il sera déconnecté à sa prochaine action.', confirmLabel: 'Révoquer' }` ;
  - 2FA : `{ title: 'Retirer la double authentification de {nom} ?', message: 'Son secret et ses codes de secours seront effacés et ses sessions fermées. Il se reconnectera avec son mot de passe et pourra la réactiver.', confirmLabel: 'Retirer' }` ;
  - supprimer : `{ title: 'Supprimer le compte de {nom} ?', message: 'Ses recettes, photos, favoris, commentaires et votes seront supprimés. Cette action est définitive.', confirmLabel: 'Supprimer' }`.
- **Toasts** (`success`) : « Compte de {nom} banni. », « Compte de {nom} débanni. », « Sessions de
  {nom} révoquées. », « Double authentification de {nom} retirée. », « Compte de {nom}
  supprimé. ». Échecs : 404 `warning` « Ce compte n’existe plus. » ; `SELF_TARGET` / `ADMIN_TARGET`
  `error` « Cette action est impossible sur ce compte. » ; `TWO_FACTOR_NOT_ENABLED` `info` « La
  double authentification n’est déjà plus active. » ; sinon `failureNotice(cause)` (401, 429 avec
  délai, réseau).
- **États** : chargement (`aria-busy`), erreur de lecture inline « La liste des comptes n’a pas pu
  être chargée. » + bouton « Réessayer » (pas de toast pour une lecture), vide.
- **Contrastes** (calculés : OKLCH de `node_modules/tailwindcss/theme.css` → sRGB → luminance
  relative WCAG, `(L1 + 0,05) / (L2 + 0,05)`, mêmes valeurs que la spec 012 pour les paires
  communes) — fond de page `#141414` :

  | Usage                                                                                             | Couleurs                                         | Ratio               | Seuil |
  | ------------------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------- | ----- |
  | Texte des cellules                                                                                | `zinc-300` / `#141414`                           | 12,46               | 4,5   |
  | Email, date, sessions, compteur « n/200 »                                                         | `zinc-400` / `#141414`                           | 7,02                | 4,5   |
  | Nom, titres                                                                                       | `white` / `#141414`                              | 18,42               | 4,5   |
  | Badge « Banni » (fond opaque)                                                                     | `red-300` / `red-950`                            | 8,42                | 4,5   |
  | Badge « Administrateur » (fond opaque)                                                            | `amber-300` / `amber-950`                        | 10,37               | 4,5   |
  | Badge « Actif » (fond opaque)                                                                     | `emerald-300` / `emerald-950`                    | 9,97                | 4,5   |
  | Modale de bannissement (fond `zinc-900`, comme `ConfirmDialog`) : texte / aide « n/200 » / erreur | `zinc-300` · `zinc-400` · `red-300` / `zinc-900` | 11,99 · 6,75 · 9,23 | 4,5   |
  | Boutons « Bannir le compte », « Supprimer » (confirmation)                                        | `white` / `red-600`                              | 4,77                | 4,5   |
  | Boutons secondaires                                                                               | `zinc-200` / `zinc-800`                          | 11,74               | 4,5   |

  Fonds **opaques** imposés (pas de `/40`) sous les badges ; `zinc-500` sur `#141414` (3,82) est
  **interdit** pour du texte. L'état « banni » ne repose pas que sur la couleur (libellé texte).

- `focus-visible:outline-2 outline-white` sur tous les contrôles ; pas de `:hover` hors
  `@media (hover: hover)` pour les nouveaux effets.
- **Sécurité** : rôle vérifié côté serveur à chaque requête (`get-session` relu en base, aucun
  `cookieCache`) ; `isAdmin` front = affichage seul ; corps, params, query validés par Zod ; 403
  rôle **avant** la validation du corps ; CSRF `Origin` (`csrf()` sur `/api/*`, déjà en place) ;
  `bodyLimit` 64 Ko ; problem+json sans détail interne ; `UserId` jamais lu dans l'URL (marque
  `AccountId` distincte) ; SQL paramétré (Drizzle, adaptateur Better Auth). Textes toujours
  interpolés, jamais `[innerHTML]` (nom, email, motif sont saisis par des tiers).

### 7. Bibliothèques

Aucun ajout. Plugin `admin` de `better-auth` 1.7.18 (déjà installé : `better-auth/plugins/admin`),
Zod 4, Drizzle / drizzle-kit, Hono, `@angular/forms/signals`, `rxResource`, `node:util`
`parseArgs`, `@phosphor-icons/core` 2.1.1 (`user-gear-bold.svg` et sa variante `fill`).

### 8. Stratégie de test (contrat pour `qa`)

- **Base réelle pour l'admin** : aucun admin n'existe en mémoire (la promotion passe par
  `assignRole`, Drizzle). Les specs de routes admin tournent sur PGlite migré
  (`pgliteHarness`, `buildTestApp({}, { database })`), promotion par `promoteToAdmin(db, email)` ;
  noms de `describe` **sans** « Postgres » quand le fichier doit rester dans `test:server:quick`
  (choix de qa, à justifier par la durée mesurée). Le blocage de connexion se teste sur
  `harnesses` (mémoire + Postgres), bannissement posé par `auth.administration.ban` sur une cible
  obtenue par `decideAccountAction` (acteur `AdminViewer` de test) : la mémoire n'a pas d'admin,
  le port y fonctionne quand même.
- **Pur** (carve-out) : `decideAccountAction` (4 issues), `banStatusOf` (échéance future, passée,
  égale à `now`, nulle, `banned: false`), `banExpiry`, `parseSetRoleArgs`, `toAccountRow`,
  confirmations, `adminFailureNotice`, schémas Zod partagés.
- **Migrations** : colonnes, défauts sur lignes existantes, `CHECK` refusant `role = 'owner'`,
  application sur 0000 → 0007.
- **Script** : `assignRole` sur PGlite (promotion, rétrogradation, inchangé, introuvable, casse de
  l'email, rôle d'un autre compte intact).
- **Routes** : chaque code de la table § 4 ; 401 / 403 sur **chaque** route admin (`it.each`) ;
  15 chemins `/api/auth/admin/*` → 404 ; `update-user` et `sign-up` avec `role: 'admin'` → rôle
  inchangé ; événements d'audit exacts (`RecordingSecurityLog`) sans email ni motif.
- **UI** (Testing Library, `HttpTestingController`, requêtes par rôle / nom, `ConfirmDialog` rendu
  à côté de la page) : garde, lien de menu, tableau, recherche, pagination, chaque action avec
  confirmation acceptée / annulée, toasts, focus, axe sans violation.
- **Navigateur** (fin T6) : parcours clavier complet, 1280 et 375 px, chunk `admin` absent du
  chargement initial (onglet réseau / `pnpm build` : budget initial inchangé à ± 1 kB près).

### Tranches

- **Tranche 1 — rôle en base et liste des comptes côté serveur** : `schema.ts`, génération de
  `0008` et relecture du SQL, `user-role.model.ts`, `admin-account.model.ts` (lecture), plugin
  `admin` dans `createAuth`, `Viewer.role`, `requireAdmin`, `/api/auth/admin/*` fermés,
  `AccountAdministration.list` / `activeSessionCounts`, `banStatusOf`, `toAdminAccountView`,
  `GET /api/admin/accounts`, `adminAudit` (`admin-accounts-list`), `assignRole`,
  `parseSetRoleArgs`, CLI `db:set-role`, workflow `db-set-role.yml`. **Fin** : `migrations.spec`
  vert ; CA1 vert côté serveur (rôle par défaut, script, aucune route ne change un rôle, 401/403) ;
  liste paginée, bornée, recherchable ; `pnpm check:quick` vert.
- **Tranche 2 — l'espace `/admin` en lecture** : `session.model.ts` (`role`), `isAdmin`,
  `requireAdmin` (guard), route lazy + `admin.routes.ts`, gateway (`page`), facade (lecture,
  recherche, pagination), `toAccountRow`, `AdminPage`, `AccountSearch`, `AccountsTable` (sans
  actions), `AccountsPagination`, lien « Administration », icônes. **Fin** : CA2 et CA3 verts côté
  UI ; tests front existants verts après sweep `role` du builder de session.
- **Tranche 3 — bannir, débannir, connexion refusée** : `BanAccountSchema`, `decideAccountAction`,
  `banExpiry`, `ban` / `unban` du port, `POST` / `DELETE …/ban`, `bannedSignInPolicy`, messages
  `BANNED_USER` (connexion, second facteur). **Fin** : CA4 vert côté serveur (sessions révoquées,
  les 5 chemins de connexion refusés, contenus visibles, débannir rétablit, échéance passée,
  soi-même / autre admin refusés, audit) et messages de la page de connexion.
- **Tranche 4 — bannir et débannir depuis `/admin`** : port front `ban` / `unban`, `BanDialog`,
  `AccountActions` (bouton Bannir / Débannir), `adminFailureNotice`, toasts, focus. **Fin** : CA4
  et CA8 (bannissement) verts côté UI.
- **Tranche 5 — sessions et second facteur** : `revokeSessions` / `removeTwoFactor` (port, routes,
  front), confirmations, toasts, focus. **Fin** : CA5 et CA6 verts (serveur : sessions supprimées,
  2FA effacée, reconnexion par mot de passe sans défi puis réactivation ; UI : confirmation,
  annulation, toast, liste rafraîchie).
- **Tranche 6 — supprimer un compte et finitions** : `deleteAccount` (port, route, front),
  confirmation, focus sur `h2` ; passe axe et clavier de bout en bout, rendu 1280 / 375 px,
  budget initial. **Fin** : CA7 (même cascade que l'auto-suppression, photos R2 comprises), CA8,
  CA9 (tableau d'audit complet), CA11 verts ; `pnpm check` complet vert ; puis, **avec l'accord
  de l'utilisateur et avant fusion**, `0008` répétée sur branche Neon jetable et appliquée en
  production (CA10) — étape d'exploitation, hors agents.

### 9. Risques & retour arrière

- **Contrat du plugin** : le blocage et la forme des erreurs reposent sur better-auth 1.7.18 (hook
  `session.create.before`, `BANNED_USER`, redirection OAuth) ; la suite « connexion bannie » et
  la suite « endpoints admin fermés » sont les filets d'une montée de version. Course résiduelle
  acceptée : une connexion dont le hook a lu l'utilisateur **avant** la mise à jour du
  bannissement et insère sa session **après** `deleteUserSessions` survit (fenêtre de quelques
  ms) ; recours : « Révoquer les sessions ».
- **Règle « ni soi-même, ni un admin » étendue à toutes les actions** (la Description ne la pose
  que pour bannir et supprimer) : un admin ne peut ni révoquer les sessions ni retirer la 2FA d'un
  autre admin depuis l'interface ; recours = rétrograder par script puis agir. Pari : un seul admin
  aujourd'hui, un admin compromis ne doit pas neutraliser les autres. Journal non durable (logs
  Vercel, rétention de l'offre à vérifier) ; pagination par `offset` triée sur `created_at` seul
  (deux inscriptions à la même milliseconde peuvent permuter entre deux pages) ; recherche :
  `%` / `_` saisis sont traités en jokers par l'adaptateur (sur-ensemble, sans risque).
- **Exploitation** : `0008` additive, appliquée en production **avant** la fusion (incident
  PR #11), branches Neon à purger (limite 10) avant la répétition ; la promotion du premier admin
  se fait après application de `0008` (workflow disponible une fois fusionné sur `main`, ou CLI
  locale contre la prod avec `DATABASE_URL`). L'email saisi dans le workflow reste visible des
  collaborateurs du dépôt dans les entrées de l'exécution (masqué dans les logs). Retour arrière :
  revert du code, colonnes laissées en place ; budget initial (~993 kB pour un avertissement à
  1 MB) : seuls la garde, `isAdmin`, le champ `role` du schéma et deux messages entrent dans le
  bundle initial — à mesurer à chaque tranche front.

## Plan de test

Conventions : noms de tests en français, comportement observable ; serveur par `app.request()`
(`buildTestApp`, `buildAuthApp`, sessions réelles, `RecordingSecurityLog`, `Clock` figée où le
temps compte) ; front par Testing Library + `HttpTestingController`, requêtes par rôle et nom,
`ConfirmDialog` et `ToastStack` rendus à côté de la page. Chaque tranche liste les **cas
minimaux** ; qa les précise au RED et justifie tout écart.

### Tranche 1 — rôle en base et liste des comptes côté serveur

**Migrations** — `server/db/migrations.spec.ts` :

- `ajoute rôle, bannissement et motif aux comptes, et l’usurpation aux sessions` — colonnes,
  types, nullabilité, défauts.
- `donne le rôle user et l’état non banni aux comptes existants` — compte inséré sur le schéma
  0007, migration 0008 appliquée, `role = 'user'`, `banned = false`.
- `refuse un rôle hors de user et admin` — `UPDATE … role = 'owner'` → violation de
  `users_role_check`.

**Pur** — `server/admin/ban-status.spec.ts` : `considère actif un compte non banni` ; `considère
banni sans limite un compte banni sans échéance` ; `considère banni un compte dont l’échéance est
future, avec motif et échéance` ; `considère actif un compte dont l’échéance est passée ou égale à
maintenant` ; `banExpiry` : 1 / 7 / 30 jours depuis `now`, `null` sans limite.

**Script** — `server/admin/role-assignment.spec.ts` (PGlite) : `promeut admin le seul compte
désigné par son email` ; `rétrograde un admin en user` ; `rend unchanged sans écrire quand le rôle
est déjà le bon` ; `retrouve le compte quelle que soit la casse de l’email saisi` ; `rend
not-found pour un email inconnu sans rien modifier`. `server/admin/set-role-args.spec.ts` :
`accepte email, rôle et confirmation identique` ; `refuse une confirmation différente de l’email`
; `refuse une confirmation absente` ; `refuse un rôle hors de user et admin` ; `refuse un email
invalide`.

**Rôle et routes fermées** — `server/admin/admin-access.spec.ts` (PGlite) :

- `donne le rôle user à un compte inscrit, et get-session l’expose` — `sign-up` puis
  `get-session` → `user.role === 'user'`.
- `ignore ou refuse un rôle admin envoyé à l’inscription` — `sign-up/email` avec `role: 'admin'`
  → aucun compte admin (rôle `user` ou refus 400, jamais `admin`).
- `refuse un rôle envoyé à update-user` — 400 (`UpdateUserSchema` strict), rôle inchangé.
- `ferme tous les endpoints admin de Better Auth` (`it.each` des 15 chemins de 1.7.18 + `/admin`
  - `/admin/inconnu`, en GET et POST, **avec une session admin**) → 404 problem+json, rôle de la
    cible inchangé après `set-role`.
- `refuse 401 chaque route admin sans session` / `refuse 403 chaque route admin à un compte user`
  (`it.each` sur les 6 routes, corps valide) — problem+json, rien de modifié.
- `refuse 403 avant de lire le corps d’un non-admin` — `POST …/ban` corps invalide → 403, pas 400.
- `prend en compte une rétrogradation dès la requête suivante` — admin rétrogradé par `assignRole`
  → 403 à la requête suivante, même session.

**Liste** — `server/admin/admin-accounts-list.spec.ts` (PGlite, `Clock` figée) :

- `liste les comptes du plus récent au plus ancien, 20 par page, avec le total` — 23 comptes :
  page 1 = 20, page 2 = 3, `total: 23`, `pageSize: 20`.
- `rend une page vide au-delà du total`.
- `cherche sans tenir compte de la casse dans l’email ou le nom` — `q=ANA` trouve « Ana » (nom) et
  « jeanne.ana@… » (email), pas « Bob ».
- `rend nom, email, inscription, rôle, état, 2FA et sessions actives de chaque compte` — compte
  banni avec motif + échéance, compte 2FA, compte à 2 sessions actives + 1 expirée → `2`.
- `marque le compte de l’admin lui-même et les admins comme non gérables`.
- `refuse 400 une page nulle, négative, décimale ou au-delà de 10 000, et une recherche de plus de
100 caractères` (`it.each`).
- `ne laisse aucune réponse en cache` — `cache-control: no-store`.
- `journalise la consultation sans terme de recherche` — événement `{ action:
'admin-accounts-list', outcome: 'succeeded', actorId, at }`, aucune clé `q`, aucun email ;
  refus 403 journalisé `refused` avec `actorId`.
- `répond 429 au-delà de 60 requêtes admin par minute et par IP`.

**RED (qa)** — fichiers : `server/db/migrations.spec.ts` (+6), `server/admin/ban-status.spec.ts`
(10), `server/admin/set-role-args.spec.ts` (9), `server/admin/role-assignment.spec.ts` (5),
`server/admin/admin-access.spec.ts` (42 : 8 + 34 chemins fermés), `server/admin/admin-accounts-list.spec.ts`
(17), harnais `server/testing/admin.ts` (`adminScene`, `openAdminSession`, `promoteToAdmin`,
`roleOf`, builder `aSeededAccount`, `insertAccounts`, `insertSessions`). Écarts au plan :

- 401/403 sur « chaque route admin » : la table `ADMIN_ROUTES` ne contient que
  `GET /api/admin/accounts`, seule route de la tranche ; les tranches 3, 5 et 6 y ajoutent leur
  ligne. « 403 avant de lire le corps » devient « 403 avant de valider la requête » (query
  invalide d'un non-admin) ; la variante `POST …/ban` revient en tranche 3.
- Inscription avec `role: 'admin'` : 400 épinglé (better-auth 1.7.18 `parseInputData` refuse un
  champ `input: false` sans `defaultValue`), aucun compte créé.
- `parseSetRoleArgs(argv)` (argv sans `node` ni script) : contrat épinglé
  `{ kind: 'valid'; email; role } | { kind: 'refused'; … }`, email normalisé ; option inconnue
  refusée sans exception. `assignRole` normalise aussi la casse de l'email reçu.
- `banExpiry` testé ici (plan de test) bien que les Tranches le placent en tranche 3.
- Sweep `Viewer.role` : `recipes/authorization.spec.ts`, `feedback/comment-authorization.spec.ts`
  (adaptation mécanique : 5 littéraux, `role: 'user'` ajouté à l'entrée, aucune valeur attendue
  modifiée) ; `auth/auth-inscription.spec.ts` (contrat : `getViewer` rend `role: 'user'`, valeur
  attendue changée, rouge d'assertion). `security-log.spec.ts` : épinglage de type ré-ancré sur
  `Exclude<SecurityEvent, AdminAuditEvent>['action']` (liste inchangée). `account/avatar.spec.ts`
  : aucun changement (le faux `AuthService` étale `real`, `administration` suit).
- Noms de `describe` sans « Postgres » : les suites admin tournent dans `test:server:quick`.

Scaffold dû au GREEN (typecheck `tsconfig.server.json`, 14 erreurs, toutes de cette nature ;
front `tsconfig.app/spec` verts) : modules `server/admin/{role-assignment,ban-status,set-role-args}.ts`,
`src/app/core/models/user-role.model.ts`, colonne `users.role` du schéma Drizzle, `Viewer.role`,
export `AdminAuditEvent` de `server/security-log.ts`. Lint : seules erreurs `no-unsafe-*` en
cascade de ces modules absents ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-11 20:10, 8 failed / 1414 total, plus 5 fichiers en échec d'import attendu — modules
`role-assignment`, `ban-status`, `set-role-args` absents — soit 83 tests non collectés). Nature :
migrations → assertions (`expected [] to deeply equal …`, colonne `role` absente, `CHECK`
absent) ; `getViewer` → assertion (`role` manquant, mémoire et Postgres) ; fichiers admin →
module introuvable. Les 1406 autres tests restent verts.

### Tranche 2 — l'espace `/admin` en lecture

**Pur** — `account-row.spec.ts` : libellés de rôle, état actif / banni (motif + « jusqu’au … » /
« sans limite »), 2FA, sessions (0, 1, N), date d'inscription en Europe/Paris ;
`admin-account.model.spec.ts` : parse d'une page valide, refus d'un état inconnu.
`session.model.spec.ts` : `refuse une session sans rôle` ; `accepte user et admin`.

**Garde** — `require-admin.guard.spec.ts` : `laisse entrer un admin` ; `renvoie un compte user
vers l’accueil sans message` ; `renvoie un visiteur vers la connexion avec returnUrl=/admin` ;
`attend que la session soit connue avant de décider`.

**Menu** — `account-page.spec.ts` : `affiche le lien Administration aux seuls admins` (user : absent ;
admin : lien vers `/admin`).

**Page** — `admin-page.spec.ts` :

- `affiche le titre Administration et la liste des comptes de la première page` — `h1`, `h2`
  « Comptes », table nommée par sa légende, une ligne par compte (`rowheader` = nom), colonnes
  attendues.
- `annonce le nombre de comptes` — statut « 23 comptes ».
- `cherche par nom ou email à la soumission, et repart de la première page` — requête
  `?q=ana&page=1`, statut « 2 comptes » ; aucune requête à la frappe.
- `annonce qu’aucun compte ne correspond`.
- `passe à la page suivante puis précédente, boutons inactifs aux bornes, focus sur Comptes`.
- `affiche l’état banni avec motif et échéance, le badge Vous et aucune action sur son propre
compte ni sur un admin` (la tranche 2 n'affiche aucune action).
- `affiche une erreur de chargement et recharge sur Réessayer` — 500 → message inline, pas de
  toast ; « Réessayer » → nouvelle requête.
- `quitte l’espace quand la session perd le rôle admin`.
- `n’a aucune violation axe`.

**Route lazy** — `app.routes` : `admin` utilise `loadChildren` (test sur la config des routes ou
vérification de build : chunk distinct, consigné au journal).

**RED (qa)** — fichiers (nombre de tests neufs) :

- `src/app/features/admin/ui/admin-page.spec.ts` (12) : application complète (`openAccountApp`,
  vraies routes, chunk lazy, garde) ; visiteur → `/connexion?returnUrl=%2Fadmin` ; première
  lecture `?page=1` sans `q` ; titres, table nommée « Comptes inscrits, page 1 sur 2 », 6 en-têtes
  de colonne, 20 `rowheader`, cellules exactes d'une ligne ; région défilante nommée par la
  légende (`tabindex="0"`) ; statut « 23 comptes » ; recherche au bouton (aucune requête à la
  frappe, `?q=ana&page=1` après passage en page 2, « 2 comptes », focus `h2`) ; recherche à
  Entrée, terme rogné, « Aucun compte ne correspond à « zoé ». » ; pagination (bornes inactives
  sans requête, `?page=2` puis `?page=1`, légende mise à jour, focus `h2`) ; badge « Vous »,
  bannis (motif + « jusqu’au 18 novembre 2026 » / « sans limite »), aucun bouton dans le tableau ;
  500 → message inline sans toast, « Réessayer » relit ; rôle perdu (`session.refresh()` → user)
  → `/` ; axe sans violation.
- `src/app/features/admin/domain/account-row.spec.ts` (10) : view-model complet d'un membre
  (`toEqual`), date Europe/Paris, admin soi-même non gérable, banni avec échéance (bascule de jour
  à Paris), sans limite, 2FA active, sessions 0 / 1 / 2 / 12.
- `src/app/features/admin/infra/http-admin-accounts.gateway.spec.ts` (4) : `q` omis s'il est
  vide, `q` + `page` transmis, état banni rendu, page hors schéma → `ZodError`.
- `src/app/features/auth/require-admin.guard.spec.ts` (4) : admin entre ; user → `/` sans
  notification ; visiteur → `/connexion?returnUrl=%2Fadmin` ; attente de `whenKnown()` avant de
  décider (aucune arrivée tant que la session est inconnue).
- `src/app/core/models/admin-account.model.spec.ts` (4) : page valide, état inconnu, page nulle,
  total négatif refusés.
- `src/app/core/models/session.model.spec.ts` (+4) : session sans rôle refusée, `user` et `admin`
  acceptés et conservés, `owner` refusé.
- `src/app/features/account/ui/account-page.spec.ts` (+1) : lien « Administration » en dernier,
  `href="/admin"`, icône `user-gear` décorative. L'absence chez un user reste prouvée par le test
  existant des 4 rubriques (session par défaut `role: 'user'`).
- `src/app/app.routes.spec.ts` (2) : `admin` en `loadChildren` avec un `canMatch`, déclarée avant
  `**`.
- Harnais : `src/app/features/admin/testing/admin-http.ts` (`anAdminAccount` validé par
  `AdminAccountSchema`, `aBannedStatus`, `anAccountPage`, `isAccountsRead`, `accountsQueryOf`,
  `servePage`, `accountsPage`) ; `account-app.harness.ts` : `RequestMatch` accepte aussi un
  prédicat (forme acceptée par `expectOne`) ; `session-body.builder.ts` : défaut `role: 'user'` et
  `role: UserRole` dans le type du builder.

Écarts et choix au RED :

- `isAdmin` n'a pas de test unitaire sur `SessionStore` : il est couvert par la garde, le menu et
  la page (un test direct ferait échouer la compilation de toute la suite front).
- Libellés non fixés par le plan, épinglés ici : boutons « Page précédente » / « Page suivante »
  (inactifs = `disabled` ou `aria-disabled="true"`, sans requête au clic) ; le `nav` de pagination
  n'est pas nommé par les tests. En tranche 2 le tableau a 6 colonnes, sans « Actions » (la
  tranche 4 ajoutera la colonne en adaptant ce test).
- Recherche : le focus va aussi sur `h2` « Comptes » après la réponse (plan § 6 : « changement de
  page / recherche → `h2` »).
- « Perte du rôle » déclenchée par `SessionStore.refresh()` répondu en `role: 'user'` : en
  tranche 2 aucune action ne provoque de 403.
- Non testé faute de contrat : `banDetail` d'un banni sans motif (`reason: null`) ; singulier
  « 1 compte ».
- Sweep `role` (le défaut du builder change le contrat de session) : aucun corps de session écrit
  à la main dans `src/` (`grep emailVerified`) ; 18 tests existants passent rouges sur la seule clé
  `role` attendue par `aSessionUser()` et retirée par le schéma actuel (`session.store.spec.ts` ×4,
  `session-expired.interceptor.spec.ts` ×11, `http-auth.gateway.spec.ts` ×1,
  `second-factor-page.spec.ts` ×1, `sign-in-page.spec.ts` ×1). Ils repassent au vert quand
  `SessionUserSchema` porte `role`. Aucune valeur attendue n'a été modifiée.

Scaffold dû au GREEN : `pnpm typecheck` ne garde que 4 erreurs, toutes de cette nature :
`TS2307` sur `./account-row`, `./http-admin-accounts.gateway` et `./require-admin.guard`, `TS2724`
sur `AdminAccountPageSchema`. `tsconfig.app` et `tsconfig.server` sont verts. `pnpm lint` : seules
erreurs `no-unsafe-*` en cascade de ces symboles, dans ces 4 fichiers (`admin-account.model.spec.ts`,
`account-row.spec.ts`, `http-admin-accounts.gateway.spec.ts`, `require-admin.guard.spec.ts`). Format
vert. Le builder Angular refuse de compiler la suite tant que ces modules manquent : la preuve
front est donc prise sans ces 4 fichiers (22 tests, rouges par module manquant, qui entrent au GREEN).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
app/features/admin/domain/account-row.spec.ts --exclude
app/features/admin/infra/http-admin-accounts.gateway.spec.ts --exclude
app/features/auth/require-admin.guard.spec.ts --exclude app/core/models/admin-account.model.spec.ts`
le 2026-11-11 20:50, après `pnpm ng cache clean`, 37 failed / 1884 total : 19 tests neufs + 18
existants du sweep `role`). Nature : uniquement des assertions. Page : `expected '/' to be
'/connexion?returnUrl=%2Fadmin'` et `Expected one matching request for criteria "Match by function:
isAccountsRead", found none` (route absente, repli `**` vers le catalogue). Menu : `Unable to find
an accessible element with the role "link" and name "Administration"`. Routes : `expected
'undefined' to be 'function'`, `expected undefined to be defined`. Schéma de session : `expected
true to be false` et égalité profonde sans `role`. Sweep : égalité profonde, seule différence
`"role": "user"`. Aucune erreur de harnais ni d'expiration. Les 1847 autres tests restent verts.

### Tranche 3 — bannir, débannir, connexion refusée

**Pur** — `account-action.spec.ts` : `not-found` sans cible ; `self` pour l'acteur ;
`admin-target` pour un autre admin ; `allowed` pour un user (avec la cible marquée).

**Routes** — `server/admin/admin-ban.spec.ts` (PGlite, `Clock` figée) :

- `bannit un compte avec motif et durée, et révoque toutes ses sessions` — 204 ; ses 2 sessions →
  `get-session` `null` ; liste : banni, motif, échéance = now + 7 j.
- `bannit sans limite` — `durationDays: null` → échéance nulle.
- `remplace motif et échéance d’un compte déjà banni`.
- `refuse 403 SELF_TARGET de se bannir soi-même` / `refuse 403 ADMIN_TARGET de bannir un autre
admin` — rien de modifié.
- `refuse 404 un compte inconnu` ; `refuse 400 un motif vide, de plus de 200 caractères, une durée
hors 1, 7, 30 ou null, un champ en trop` (`it.each`).
- `débannit et rétablit la connexion par mot de passe` ; `répond 204 au débannissement d’un compte
non banni`.
- `garde visibles les recettes et commentaires d’un compte banni` — `GET /api/recipes/:id` et
  `GET …/comments` d'une recette du banni → 200, contenu intact.
- `journalise bannissement et débannissement avec acteur et cible, sans motif`.

**Connexion bannie** — `server/auth/auth-bannissement.spec.ts` (`harnesses` : mémoire et Postgres,
bannissement posé directement par `administration.ban` via la décision, échéances relatives à
l'heure réelle) :

- `refuse la connexion par mot de passe d’un compte banni avec le code BANNED_USER` — 403, aucun
  cookie de session.
- `refuse le mot de passe faux d’un compte banni comme un mot de passe faux` — 401, pas
  `BANNED_USER` (pas d'énumération).
- `renvoie le lien magique d’un compte banni vers la connexion avec error=BANNED_USER` — 302,
  aucun cookie de session.
- `renvoie la connexion Google d’un compte banni vers la connexion avec error=BANNED_USER` —
  callback simulé (`stubGoogleTokenEndpoint`).
- `refuse la vérification du second facteur d’un compte banni entre les deux étapes` — 403
  `BANNED_USER`.
- `refuse la connexion automatique après vérification d’email d’un compte banni` — 302
  `error=BANNED_USER`.
- `laisse se connecter un compte dont le bannissement est échu`.

**Front** — `sign-in-failure.spec.ts`, `auth-error-message.spec.ts` : `BANNED_USER` (retour, 403
mot de passe, 403 second facteur) → « Ce compte est suspendu. Vous ne pouvez plus vous connecter
pour le moment. » ; `sign-in-page.spec.ts` : `affiche le message de compte suspendu au retour
error=BANNED_USER`.

**RED (qa)** — fichiers (nombre de tests neufs) :

- `server/admin/account-action.spec.ts` (5) : `not-found` sans cible ; `self` pour le compte de
  l'acteur **bien qu'il soit admin** (priorité de `self` sur `admin-target`) ; `admin-target` ;
  `allowed` + cible rendue pour un user actif **et** pour un user déjà banni (débannir).
- `server/admin/admin-ban.spec.ts` (25, PGlite, `Clock` figée au 2026-11-08 12:00 UTC) : ban 7 j →
  204, les 2 sessions (lien de vérification + mot de passe) → `get-session` nul, liste
  `{ banned, 'Spam répété', 2026-11-15T12:00Z }`, 0 session ; échéance 1 / 30 j (`it.each`) ; sans
  limite ; motif de 200 caractères rogné accepté ; rebannir remplace motif et échéance ;
  `SELF_TARGET` et `ADMIN_TARGET` (titres exacts du plan) sur `POST` **et** `DELETE` (`it.each`),
  sessions et état intacts ; 404 sur `POST` et `DELETE` d'un compte inconnu, avec l'événement
  `refused` + `targetId` ; 400 × 8 (`it.each` : motif vide, d'espaces, > 200, absent ; durée 3,
  `'7'`, absente ; champ en trop) sans rien modifier ; débannir → connexion par mot de passe
  rétablie (403 `BANNED_USER` avant) ; débannir un non-banni → 204, session gardée ; recette et
  commentaire du banni lus en anonyme (200, contenu intact) ; journal ban + unban `succeeded`
  avec `actorId` / `targetId` / `at` exacts (égalité stricte : aucun motif) ; refus `self`
  journalisé `refused`.
- `server/admin/admin-access.spec.ts` (+5) : lignes `POST` et `DELETE /api/admin/accounts/user-bob/ban`
  ajoutées à `ADMIN_ROUTES` (401 / 403 × 2) ; `refuse 403 avant de lire le corps du bannissement
d’un non-admin` (corps invalide → 403, pas 400).
- `server/auth/auth-bannissement.spec.ts` (10 × 2 harnais = 20, mémoire et Postgres, temps réel) :
  bannissement posé par `administration.list` → `find` → `decideAccountAction` → `ban` ; mot de
  passe → 403 `BANNED_USER` sans session ; mot de passe faux → 401 `INVALID_EMAIL_OR_PASSWORD` ;
  lien magique → 302 `/connexion?error=BANNED_USER` ; callback Google → 302 `/connexion` avec
  `error=BANNED_USER` ; Google par jeton d'identité → 403 `BANNED_USER` ; `two-factor/verify-totp`
  après bannissement entre les deux étapes → 403 `BANNED_USER` ; vérification d'email d'un compte
  banni avant vérification → 302 `/connexion?error=BANNED_USER` ; `unban` → connexion rétablie ;
  échéance passée d'une minute → connexion acceptée ; échéance future d'une minute → 403. Aucune
  session ouverte vérifiée sur chaque refus (cookie absent, tout jeton émis invalide).
- Front : `sign-in-failure.spec.ts` (+2 : retour `BANNED_USER`, 403 mot de passe) ;
  `auth-error-message.spec.ts` (+2 : 403 `BANNED_USER` en `sign-in` et `verify`) ;
  `sign-in-page.spec.ts` (+2 : retour `error=BANNED_USER`, 403 au mot de passe sans session ni
  navigation) ; `second-factor-page.spec.ts` (+1 : 403 `BANNED_USER` au code, alerte, session
  anonyme).
- Harnais : `server/testing/admin.ts` gagne `anAdministeredAccount` (sur `aSeededAccount`, id
  marqué `AccountId`) et `anAdminActor` (`AdminViewer` de test).

Écarts et choix au RED :

- Débannissement : `DELETE /accounts/:id/ban` comme le plan (§ 4), pas de route `…/unban`.
- La règle « ni soi-même, ni un admin » est aussi épinglée sur le débannissement (décision du
  2026-11-11, « toutes les actions »).
- Hors plan, ajoutés : connexion Google par jeton d'identité (6ᵉ chemin, même refus 403 que le
  plan § 4) ; débannissement et ban encore en cours dans la suite de connexion (le port `unban` et
  la comparaison de l'échéance au temps réel y sont prouvés sur les deux harnais) ; refus au second
  facteur côté page.
- Temps : la suite de connexion pose ses échéances relativement à `Date.now()` (le hook du plugin
  compare à l'horloge système). La suite de routes, à `Clock` figée au 2026-11-08, n'utilise que
  des bannissements **sans limite** quand elle teste une connexion : un ban de 7 jours y serait
  échu en temps réel après le 2026-11-15.
- Les tests de connexion bannie (sauf lien magique et vérification d'email, qui exigent
  `bannedSignInPolicy`) caractérisent le contrat du plugin : ils passeront dès que `find` / `ban`
  existent. Ce sont les filets de montée de version voulus par le plan (§ 9).
- Non testés : 413 (limite de corps globale, déjà couverte) et 429 (budget `admin` partagé, déjà
  couvert par la liste).

Scaffold dû au GREEN : `pnpm typecheck` ne garde que 5 erreurs, dans `tsconfig.server.json`, toutes
de cette nature : `TS2307` sur `server/admin/account-action.ts` (×2), `TS2339` sur `find`, `ban`,
`unban` de `AccountAdministration`. `tsconfig.app` et `tsconfig.spec` sont verts. Lint : 13 erreurs
`no-unsafe-*`, toutes en cascade de ces symboles (`account-action.spec.ts`,
`auth-bannissement.spec.ts`). Format vert. Les deux fichiers qui importent `account-action` ne se
chargent pas (25 tests non collectés, rouges par module manquant, qui entrent au GREEN).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-11 21:19, 31 failed / 1527 total, et `pnpm run test` le 2026-11-11 21:28 après
`pnpm ng cache clean`, 8 failed / 1913 total). Nature : serveur, 30 assertions (`expected 404 to be
204`, problem 404 au lieu de 401 / 403 / 400, aucun événement d'audit) + 2 fichiers en échec
d'import attendu ; front, 7 assertions (`Received: "La connexion a échoué. Réessayez plus tard."` /
`"La vérification a échoué…"` au lieu du message de compte suspendu). Un échec de chaque
exécution est un dépassement de délai sous charge dans un fichier non touché, vert relancé seul :
`server/store.spec.ts` (hook PGlite > 30 s ; 42 passed / 42 seul) et `security-page.spec.ts` (axe

> 5 s ; 168 passed / 168 seul). Les 1496 autres tests serveur et 1905 tests front restent verts.

### Tranche 4 — bannir et débannir depuis `/admin`

`admin-page.spec.ts` (+ `ban-dialog.spec.ts`) :

- `ouvre la modale Bannir {nom} ? depuis la ligne, focus sur le motif`.
- `exige un motif et le limite à 200 caractères` — erreur sous le champ, `aria-invalid`, aucune
  requête.
- `bannit avec motif et durée choisie, ferme la modale, annonce et rafraîchit la liste` — corps
  `{ reason, durationDays: 30 }`, toast « Compte de Bob banni. » après fermeture, nouvelle requête
  de liste, bouton devenu « Débannir » et focalisé.
- `annule sans requête par Annuler ou Échap, focus rendu au bouton Bannir`.
- `débannit sans confirmation et annonce`.
- `signale un compte disparu et rafraîchit la liste` — 404 → toast `warning`.
- `signale une action impossible sur ce compte` — 403 `ADMIN_TARGET`.
- `ignore un second clic pendant l’envoi`.
- `n’a aucune violation axe, modale ouverte comprise`.

**RED (qa)** — fichiers (nombre de tests neufs) :

- `src/app/features/admin/ui/admin-page.spec.ts` (21, `describe('bannir et débannir')`, application
  complète) : Bannir sur Bob, Débannir sur Chloé et Emma, chaque bouton décrit par sa ligne
  (`description` = `rowheader`, nom exact sans `aria-label`) ; modale `dialog` « Bannir Bob Martin ? »
  ouverte en modal, hors du tableau, focus sur « Motif », texte des conséquences, groupe « Durée »
  (4 radios, « 7 jours » coché), boutons « Bannir le compte » puis « Annuler » ; compteur « 0/200 »
  puis « 11/200 » dans la description du champ ; motif vide → « Indiquez le motif du
  bannissement. », `aria-invalid="true"`, erreur dans la description, aucune requête, modale
  ouverte ; motif d’espaces et de 201 caractères refusés (`it.each`) ; 200 caractères acceptés ;
  durées 1 / 7 / 30 / sans limite → corps `{ reason, durationDays: 1 | 7 | 30 | null }` et modale
  **déjà retirée** quand la requête part (`it.each`) ; succès → relecture `?page=1`, toast
  « Succès : Compte de Bob Martin banni. », état « Banni », **même** bouton devenu « Débannir » et
  focalisé ; Annuler / Échap → aucune requête, aucun toast, focus rendu à « Bannir » (`it.each`) ;
  débannir → `DELETE` immédiat sans `dialog` ni `alertdialog`, toast « … Chloé Durand débanni. »,
  même bouton devenu « Bannir » et focalisé ; second clic en vol ignoré, ligne `aria-busy="true"`
  puis retiré, bouton jamais `disabled` ; 404 → « Avertissement : Ce compte n’existe plus. » +
  relecture sans Bob ; 403 `ADMIN_TARGET` / `SELF_TARGET` → « Erreur : Cette action est
  impossible sur ce compte. » sans relecture (`it.each`) ; 403 sans code → `get-session` relu,
  rôle `user` → `/` ; axe sans violation, modale ouverte.
- `src/app/features/admin/infra/http-admin-accounts.gateway.spec.ts` (+5) : `POST …/ban` avec le
  corps (30 jours, puis `null`), `DELETE …/ban` sans corps, identifiant encodé
  (`compte%2F%C3%A9trange`), refus 403 propagé (`HttpErrorResponse`, `code`).
- `src/app/features/admin/admin-failure.spec.ts` (7) : 404 → `warning` « Ce compte n’existe
  plus. » ; `SELF_TARGET` / `ADMIN_TARGET` → `error` « Cette action est impossible sur ce
  compte. » ; 403 sans code, 429 avec `Retry-After`, réseau, 500 → messages de `failureNotice`.
- Harnais `admin-http.ts` : `isBan(id)`, `isUnban(id)` (chemin encodé), `noContent`.

Contrat modifié (colonne « Actions », choix 2 de la tranche 2, signalé) : dans `admin-page.spec.ts`,
`affiche le titre Administration…` attend désormais 7 en-têtes (`'Actions'` ajouté) et la ligne de
Bob finit par `'Bannir'` ; `affiche l’état banni… aucune action…` lit les 5 premières cellules
d’Ana (`slice(0, 5)`) et remplace « aucun bouton dans le tableau » par « aucun bouton et
« Aucune action possible » dans la cellule Actions d’Ana et de Denis ». Valeurs attendues changées
à dessein : rouges d’assertion, comptés ci-dessous.

Écarts et choix au RED :

- Pas de `ban-dialog.spec.ts` : la modale est prouvée par la page (outside-in) ; un spec isolé
  imposerait des noms d’entrées / sorties que le plan ne fixe pas. Sa seule logique propre est la
  validation par `BanReasonSchema`, couverte par les cas de motif ci-dessus.
- Toasts et titre portent le **nom complet** (`Bob Martin`) : le plan de test écrit « Compte de
  Bob banni. » mais § 6 dit « {nom} » et le nom de la fixture est complet.
- Erreur du motif liée au champ par sa description (au-delà du plan, qui ne le dit que du
  compteur) ; pas de `maxlength` sur le `textarea` (sinon l’erreur de 200 caractères serait
  inatteignable).
- Durée par défaut « 7 jours » envoyée telle quelle sans toucher aux radios (cas 200 caractères).
- 403 sans code : seule la sortie vers `/` est épinglée, pas le toast (plan muet).
- `adminFailureNotice` : `TWO_FACTOR_NOT_ENABLED` (409) laissé à la tranche 5 qui l’introduit.
- Refus d’un bannissement après fermeture : aucun test du focus après 404 / 403 (plan muet).

Scaffold dû au GREEN : `pnpm typecheck` ne garde que 6 erreurs, dans `tsconfig.spec.json`, toutes de
cette nature : `TS2307` sur `./admin-failure`, `TS2339` sur `ban` / `unban` de
`HttpAdminAccountsGateway` (×5). `tsconfig.app` et `tsconfig.server` verts. Lint : 16 erreurs
`no-unsafe-*`, toutes en cascade de ces symboles, dans ces 2 fichiers. Format vert. Le builder
Angular ne compile pas ces 2 fichiers tant que les symboles manquent : la preuve front est prise
sans eux (12 tests neufs, rouges par symbole manquant, qui entrent au GREEN).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
app/features/admin/domain/admin-failure.spec.ts --exclude
app/features/admin/infra/http-admin-accounts.gateway.spec.ts` le 2026-11-11 22:16, après
`pnpm ng cache clean`, 23 failed / 1930 total : 21 tests neufs + 2 tests adaptés de la tranche 2).
Nature : uniquement l’absence de la colonne « Actions » — `expected [ 'Compte', … (6) ] to deeply
equal [ 'Compte', … (7) ]` pour les en-têtes, `Error: colonne 5 absente pour Bob Martin / Chloé
Durand / Ana Lefèvre` (helper `cellOf`, cellule introuvable) pour les 22 autres, avant toute
interaction. Aucune erreur de harnais, de DI ni d’expiration. Les 1907 autres tests restent verts
(79 fichiers sur 80).

### Tranche 5 — sessions et second facteur

**Routes** — `server/admin/admin-sessions-two-factor.spec.ts` (PGlite) :

- `révoque toutes les sessions d’un compte, déconnecté à sa requête suivante` — 2 sessions →
  `get-session` `null` sur chacune ; liste : 0 session.
- `répond 204 à la révocation d’un compte sans session`.
- `retire la 2FA : secret et codes effacés, sessions révoquées` — ligne `two_factors` absente,
  `twoFactorEnabled: false`, sessions nulles.
- `laisse le compte se reconnecter par mot de passe sans défi, puis réactiver la 2FA` —
  `sign-in/email` → session directe (pas de `twoFactorRedirect`) ; `two-factor/enable` → 200.
- `refuse 409 TWO_FACTOR_NOT_ENABLED un compte sans 2FA`.
- `refuse 403 sur soi-même et sur un autre admin, 404 sur un inconnu` (`it.each` × 2 routes).
- `journalise révocation et retrait avec acteur et cible`.

**UI** — `admin-page.spec.ts` : `révoque après confirmation, annonce, rafraîchit, focus sur la
ligne` ; `n’envoie rien quand la confirmation est annulée` ; `retire la 2FA après confirmation` ;
`n’affiche Retirer la 2FA que si elle est active` ; `signale une 2FA déjà retirée et rafraîchit`
(409) ; `annonce l’échec avec le délai sur 429`.

**RED (qa)** — fichiers (nombre de tests neufs) :

- `server/admin/admin-sessions-two-factor.spec.ts` (13, PGlite, `Clock` figée au 2026-11-08 12:00 UTC) :
  révocation → 204, les 2 sessions de Bob (lien de vérification + mot de passe) → `get-session` nul, session de
  l’admin intacte, liste `{ active, twoFactorEnabled: false, activeSessions: 0 }` ; reconnexion par mot de passe
  possible après révocation (révoquer n’est pas bannir) ; 204 sur un compte sans session ; retrait de la 2FA → 204,
  ligne `two_factors` de Bob absente, ses 2 sessions nulles, liste `twoFactorEnabled: false`, 0 session, **et** la
  2FA et la session de Carl intactes ; après retrait : `sign-in/email` → 200 sans `twoFactorRedirect`, session
  ouverte, puis `two-factor/enable` + `verify-totp` → liste `twoFactorEnabled: true`, une ligne `two_factors`, et
  la connexion suivante redemande le défi ; 409 problem+json `code: 'TWO_FACTOR_NOT_ENABLED'` sans couper la
  session ni rien modifier ; `describe.each` × 2 routes : `SELF_TARGET` / `ADMIN_TARGET` (titres exacts, sessions
  intactes) et 404 avec l’événement `refused` + `targetId` ; journal exact (égalité stricte) : révocation et retrait
  `succeeded`, puis second retrait (409) `refused`, `actorId` / `targetId` / `at`.
- `server/admin/admin-access.spec.ts` (+4) : lignes `DELETE /api/admin/accounts/user-bob/sessions` et
  `…/two-factor` ajoutées à `ADMIN_ROUTES` (401 / 403 × 2).
- `src/app/features/admin/ui/admin-page.spec.ts` (13, `describe('révoquer les sessions et retirer la double
authentification')`, application complète, `ConfirmDialog` du shell) : page de 6 comptes (Iris : 2FA + 1 session ;
  Jules : 2FA, 0 session) ; boutons d’une ligne dans l’ordre `Bannir` / `Révoquer les sessions` / `Retirer la 2FA`,
  « Révoquer » seulement si `activeSessions > 0`, « Retirer la 2FA » seulement si active, chacun décrit par sa ligne,
  aucun bouton sur son propre compte même avec 2FA et session ; `alertdialog` modal nommé par le titre et décrit par
  le message du plan § 6, boutons « Annuler » puis « Révoquer », aucune requête tant qu’elle est ouverte ; révocation
  confirmée → `DELETE …/sessions` sans corps, relecture `?page=1`, toast « Succès : Sessions de Bob Martin
  révoquées. », « Aucune session », bouton retiré, focus sur le `rowheader` de la ligne ; retrait confirmé → `DELETE
…/two-factor`, toast « Succès : Double authentification de Iris Caron retirée. », « Désactivée », focus sur la
  ligne ; Annuler / Échap × 2 actions (`it.each`) → aucune requête, aucun toast, focus rendu au bouton ; second clic
  en vol → ni confirmation ni requête, ligne `aria-busy` puis retiré ; 409 → « Information : La double
  authentification n’est déjà plus active. » + relecture ; 404 → « Avertissement : Ce compte n’existe plus. » +
  relecture sans la ligne ; 429 `Retry-After: 30` → « Avertissement : Trop de requêtes. Réessayez dans 30
  secondes. », aucune relecture ; axe sans violation, confirmation ouverte.
- `src/app/features/admin/infra/http-admin-accounts.gateway.spec.ts` (+5) : `revokeSessions` / `removeTwoFactor` en
  `DELETE` sans corps, identifiant encodé sur les deux chemins (`it.each`), refus 409 propagé avec son `code`.
- `src/app/features/admin/admin-failure.spec.ts` (+2) : 409 `TWO_FACTOR_NOT_ENABLED` → `info` « La double
  authentification n’est déjà plus active. » ; 409 sans code → message générique de `failureNotice` (garde de
  discriminance : vert dès le RED, il tue une implémentation qui rendrait tout 409 en `info`).
- Harnais `admin-http.ts` : `isRevokeSessions(id)`, `isRemoveTwoFactor(id)` (chemin encodé).

Contrat modifié (boutons visibles selon l’état) : Bob (2 sessions) gagne « Révoquer les sessions ». Dans
`admin-page.spec.ts`, `affiche le titre Administration…` attend la cellule Actions de Bob `'Bannir Révoquer les
sessions'` et `propose Bannir aux membres actifs…` attend `['Bannir', 'Révoquer les sessions']` pour Bob. Valeurs
attendues changées à dessein : rouges d’assertion, comptés ci-dessous.

Écarts et choix au RED :

- « Révoquer les sessions » n’est affiché qu’aux comptes ayant au moins une session active (demande de la session
  principale : actions « visibles selon l’état ») ; le plan § 6 le liste sans condition. La route reste idempotente
  (204 sans session).
- Révoquer n’est pas bannir : la reconnexion après révocation est épinglée (non demandée par le plan).
- Pas de `admin-confirmations.spec.ts` : les trois champs de chaque `ConfirmationRequest` sont épinglés par la page
  (nom, description, libellé du bouton de confirmation) ; un spec isolé imposerait un module que le plan laisse libre.
- Focus après un échec (409, 404, 429) non épinglé (plan muet) ; titre du problem 409 non épinglé (plan muet).
- Ordre serveur épinglé : `SELF_TARGET` passe avant 409 (l’admin n’a pas de 2FA dans ce cas).
- Non testés : 413, 429 serveur (budget `admin` partagé, déjà couvert par la liste).

Scaffold dû au GREEN : `pnpm typecheck` ne garde que 5 erreurs, dans `tsconfig.spec.json`, toutes de cette nature :
`TS2339` sur `revokeSessions` / `removeTwoFactor` de `HttpAdminAccountsGateway`. `tsconfig.app` et `tsconfig.server`
verts. Lint : 11 erreurs `no-unsafe-*`, toutes en cascade de ces symboles, dans ce seul fichier. Format vert. Le
builder Angular ne compile pas ce fichier tant que les symboles manquent : la preuve front est prise sans lui (5 tests
neufs, rouges par symbole manquant, qui entrent au GREEN).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le 2026-11-12 18:46,
17 failed / 1569 total, et `pnpm run test --exclude app/features/admin/infra/http-admin-accounts.gateway.spec.ts`
le 2026-11-12 18:48 après `pnpm ng cache clean`, 16 failed / 1952 total). Nature : serveur, uniquement des
assertions — `expected 404 to be 204` (route absente, `app.notFound`) une fois les préconditions passées (2FA
activée, ligne `two_factors` présente, sessions lisibles, défi `twoFactorRedirect`), problem 404 au lieu de
401 / 403 / 409, aucun événement d’audit (`expected [] to deeply equal [ … ]`, `expected undefined …`). Front :
3 égalités profondes (boutons d’une ligne : 2 tests adaptés + liste neuve), 1 égalité `{ kind: 'warning' }` au lieu
de `info`, et 12 tests dont l’ouverture échoue sur `Unable to find … role "button" and name "Révoquer les sessions"
/ "Retirer la 2FA"` (bouton absent : leurs assertions de confirmation, requête, toast et focus ne peuvent s’exercer
qu’après). Aucune erreur de harnais, de DI ni d’expiration ; `security-page.spec.ts` vert dans cette exécution. Les
1552 autres tests serveur et 1936 tests front restent verts.

### Tranche 6 — supprimer un compte et finitions

**Routes** — `server/admin/admin-account-delete.spec.ts` (PGlite, `eraseAccountData` composé comme
`compose.ts`, `InMemoryImageStorage`) :

- `supprime le compte avec la même cascade que l’auto-suppression` — recettes, photos hébergées
  (stockage vide pour ce compte), favoris, commentaires, votes, ligne `two_factors`, sessions,
  comptes liés ; ceux d'un autre compte intacts (même jeu de données que
  `account-deletion.spec.ts`).
- `refuse 403 sur soi-même et sur un autre admin, 404 sur un compte déjà supprimé`.
- `journalise la suppression avec acteur et cible, sans email`.

**UI** — `admin-page.spec.ts` : `supprime après confirmation, retire la ligne, annonce, focus sur
Comptes` ; `n’envoie rien quand la confirmation est annulée` ; `parcourt toutes les actions d’une
ligne au clavier` ; `n’a aucune violation axe sur la page complète`.

**Hors suite** (consigné au journal) : rendu 1280 et 375 px (tableau défilant dans sa région,
aucune barre horizontale de page), parcours clavier navigateur, mesure du bundle initial avant /
après (`pnpm build`), puis répétition de `0008` sur branche Neon jetable et application en
production avec l'accord de l'utilisateur.

**RED (qa)** — fichiers (nombre de tests neufs) :

- `server/admin/admin-account-delete.spec.ts` (10, PGlite migré + recettes de démonstration, stores Drizzle,
  `createPhotoLibrary` sur un `InMemoryImageStorage` sous-classé localement (panne), `eraseAccountData` composé comme
  `compose.ts`, `Clock` figée au 2026-11-08 12:00 UTC) : Bob et Carl publient (avec photo), posent avatar, favoris,
  commentaires et votes chez eux et l’un chez l’autre, Bob active la 2FA et garde un envoi en attente ; préconditions
  épinglées (Bob : 1 compte, 2 sessions, 1 compte lié, 1 `two_factors`, 1 recette, 2 favoris, 2 commentaires, 2 votes,
  3 envois ; 5 objets R2) ; suppression → 204 et **toutes** ces lignes à 0 ; R2 ne garde que les 2 objets de Carl
  (égalité exacte) ; catalogue = démos + recette de Carl, favoris de Carl = [démo], commentaires de la démo = celui de
  Carl, aucun sous la recette de Carl, recette de Bob → 404, votes de Carl intacts, sessions de Carl et de l’admin
  intactes ; session de Bob nulle et `sign-in/email` → 401 ; `SELF_TARGET` / `ADMIN_TARGET` (titres exacts) sans
  rien effacer (session et recette de l’autre admin intactes) ; 404 inconnu avec l’événement `refused` + `targetId` ;
  journal exact (égalité stricte) : suppression `succeeded` puis seconde suppression 404 `refused`, `actorId` /
  `targetId` / `at` ; panne R2 → 500, compte, session et recette intacts, puis nouvelle demande → 204, R2 vide, lignes
  effacées ; `POST /api/auth/admin/remove-user` d’un admin → 404 problem+json, Bob intact (garde, vert dès le RED).
- `server/admin/admin-access.spec.ts` (+2) : ligne `DELETE /api/admin/accounts/user-bob` ajoutée à `ADMIN_ROUTES`
  (401 / 403).
- `src/app/features/admin/ui/admin-page.spec.ts` (9, `describe('supprimer un compte')`, application complète, page de
  5 comptes) : « Supprimer » décrit par sa ligne, absent sur soi-même et sur un admin ; `alertdialog` modal
  « Supprimer le compte de Bob Martin ? » décrit par le message du plan § 6, boutons « Annuler » puis « Supprimer »,
  aucune requête tant qu’elle est ouverte ; confirmé → `DELETE /api/admin/accounts/account-bob` sans corps, relecture
  `?page=1`, toast « Succès : Compte de Bob Martin supprimé. », ligne absente, statut « 4 comptes », focus sur `h2`
  « Comptes » ; Annuler / Échap (`it.each`) → aucune requête, aucun toast, lignes inchangées, focus rendu au bouton ;
  404 → « Avertissement : Ce compte n’existe plus. » + relecture sans Bob ; 403 `ADMIN_TARGET` → « Erreur : Cette
  action est impossible sur ce compte. », aucune relecture, ligne gardée ; parcours clavier : Tab depuis « Bannir » de
  Bob → « Révoquer les sessions » → « Supprimer » → « Débannir » de Chloé, Maj+Tab revient sur « Supprimer », Entrée
  ouvre la confirmation focalisée sur « Annuler », Tab → « Supprimer », Entrée supprime, toast et focus sur `h2` ;
  axe sans violation, confirmation de suppression ouverte.
- `src/app/features/admin/infra/http-admin-accounts.gateway.spec.ts` (+2) : `deleteAccount` en `DELETE` sans corps,
  identifiant encodé (`/api/admin/accounts/compte%2F%C3%A9trange`).
- Harnais : `admin-http.ts` gagne `isDeleteAccount(id)` ; `server/testing/test-app.ts` : `buildTestApp` accepte
  `eraseAccountData` (transmis à `createAuth`, absent par défaut : aucune suite existante ne change).

Contrat modifié (« Supprimer » sur chaque ligne gérable, en dernier) : dans `admin-page.spec.ts`, 5 tests des tranches
2, 4 et 5 attendent « Supprimer » en fin de liste — cellule Actions de Bob `'Bannir Révoquer les sessions Supprimer'`,
listes de boutons de Bob / Chloé / Emma / Iris / Jules, et `['Bannir', 'Supprimer']` après révocation (Bob) et retrait
de la 2FA (Iris). Valeurs attendues changées à dessein : rouges d’assertion, comptés ci-dessous.

Écarts et choix au RED :

- Plan de test : « même jeu de données que `account-deletion.spec.ts` » repris en plus riche (deux comptes croisés,
  avatar, envoi en attente, 2FA) ; les helpers de peuplement sont locaux au fichier (ils le sont aussi dans
  `account-deletion.spec.ts`) : une extraction commune toucherait une suite verte hors tranche.
- Postgres seul : la cascade est prouvée sur PGlite. En base, toutes les tables suivent `users` par `ON DELETE
CASCADE` : c’est la suppression des **photos R2** et la reprise après panne qui discriminent l’appel à
  `eraseAccountData` avant `deleteUser`.
- Panne de stockage (hors plan, conséquence de « même cascade ») : 500, compte entier, puis reprise. L’audit d’un 5xx
  n’est pas épinglé.
- `remove-user` : déjà couvert par les 34 chemins fermés (rôle inchangé) ; le test neuf prouve qu’aucun compte n’est
  supprimé par ce chemin. Vert dès le RED, il tue un relais qui rouvrirait l’endpoint.
- Pas de `admin-confirmations.spec.ts` : la demande de suppression est épinglée par la page (titre, description,
  bouton).
- Focus après 404 / 403 non épinglé (plan muet). Second clic en vol non répété (garde commune à `act`, prouvée en
  tranches 4 et 5).
- Finitions hors suite : rendu 1280 / 375 px, parcours clavier au navigateur, bundle initial (`pnpm build`).

Scaffold dû au GREEN : `pnpm typecheck` ne garde que 2 erreurs, dans `tsconfig.spec.json` : `TS2339` sur `deleteAccount`
de `HttpAdminAccountsGateway` (×2). `tsconfig.app` et `tsconfig.server` verts. Lint : 4 erreurs `no-unsafe-*`, en cascade
de ce symbole, dans ce seul fichier. Format vert. La preuve front est prise sans ce fichier (2 tests neufs, rouges par
symbole manquant, qui entrent au GREEN).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le 2026-11-12 19:16,
11 failed / 1581 total, et `pnpm run test --exclude app/features/admin/infra/http-admin-accounts.gateway.spec.ts`
le 2026-11-12 19:17 après `pnpm ng cache clean`, 14 failed / 1961 total). Nature : serveur, uniquement des
assertions, une fois les préconditions passées (lignes et objets R2 de Bob présents) — `expected 404 to be 204`
(route absente, `app.notFound`), problem 404 au lieu de 401 / 403 / 500, session encore ouverte, catalogue à 11
recettes au lieu de 10, aucun événement d’audit. Front : 5 égalités profondes (tests adaptés, « Supprimer »
manquant) et 9 tests neufs sur `Unable to find … role "button" and name "Supprimer"` (bouton absent ; dans le parcours
clavier, Tab passe de « Révoquer les sessions » à « Débannir »). Aucune erreur de harnais, de DI ni d’expiration ;
`security-page.spec.ts` vert dans cette exécution. Les 1570 autres tests serveur et 1947 tests front restent verts.

## Journal des tranches

- **Tranche 1 — rôle en base et liste des comptes côté serveur** : GREEN serveur 1497 passed / 1497 total, front 1865 passed / 1865 total · refactor : `SetRoleArgs` et `RoleAssignmentOutcome` rendus privés (aucun consommateur hors de leur fichier), lecture des booléens du plugin mise en commun (`absentAsFalse`, deux sites dans le même fichier), message de refus de `--confirm` reformulé (il répétait le nom de l'option) ; passe manuelle (simplify indisponible en sous-agent)
- **Tranche 2 — l’espace `/admin` en lecture** : GREEN front 1906 passed / 1906 total, serveur 1497 passed / 1497 total · refactor : signal `total` de la facade retiré (aucun consommateur), focus de « Comptes » sans `preventScroll` (le titre revient à l’écran, `scroll-mt-28` sous la barre fixe), colonnes Compte et État élargies (`min-w-56`) après lecture à 375 px ; passe manuelle (simplify indisponible en sous-agent)
- **Tranche 3 — bannir, débannir, connexion refusée** : GREEN serveur 1552 passed / 1552 total, front 1913 passed / 1913 total · refactor : `manageable` de `toAdminAccountView` lu dans `decideAccountAction` (une seule règle « ni soi-même, ni un admin »), passe manuelle (simplify indisponible en sous-agent)
- **Tranche 4 — bannir et débannir depuis `/admin`** : GREEN front 1946 passed / 1946 total, serveur rapide 1223 passed / 1512 total (289 Postgres sautés par `test:server:quick`) · refactor : aucun (passe manuelle, simplify indisponible en sous-agent) ; correctif trouvé au verify, tests inchangés : région du tableau en `relative` (le texte masqué « Aucune action possible » débordait la page à 375 px)
- **Tranche 5 — sessions et second facteur** : GREEN serveur 1569 passed / 1569 total, front 1966 passed / 1966 total · refactor : aucun (passe manuelle, simplify indisponible en sous-agent : noms, wrappers, presenter et répétitions relus sur le diff, rien à reprendre)
- **Tranche 6 — supprimer un compte et finitions** : GREEN serveur 1581 passed / 1581 total, front 1977 passed / 1977 total · refactor : classes et `aria-describedby` des quatre boutons de `AccountActions` mis en commun (`actionClass`, `rowHeaderId`), conversion `UserId` de l'effacement posée une fois dans `createAuth` (partagée par `/delete-user` et l'administration) ; passe manuelle (simplify indisponible en sous-agent)

## Implémentation

### Tranche 1

- Migration générée par `pnpm db:generate` : `server/db/migrations/0008_curious_the_hood.sql`
  (+ `meta/0008_snapshot.json`, `meta/_journal.json`, formatés par Prettier). SQL relu contre le
  contrat du § 3 : `ALTER TABLE "sessions" ADD COLUMN "impersonated_by" text`, quatre
  `ALTER TABLE "users" ADD COLUMN` (`role` text DEFAULT 'user' NOT NULL, `banned` boolean DEFAULT
  false NOT NULL, `ban_reason` text, `ban_expires` timestamp with time zone), puis
  `ADD CONSTRAINT "users_role_check" CHECK ("users"."role" IN ('user', 'admin'))`. Aucun `DROP`,
  aucun `ALTER COLUMN`, aucune autre table. **Non appliquée** sur une base distante.
- Plugin `admin({ bannedUserMessage: 'Ce compte est suspendu.' })` ajouté à `createAuth` ; aucun
  `hooks.after` nouveau (la politique de bannissement est en tranche 3). Endpoints du plugin
  fermés par `.all('/admin')` + `.all('/admin/*')` → 404 problem+json, avant le relais
  `auth.handler`.
- `getViewer` relit le rôle par `UserRoleSchema.parse(session.user.role)` : un rôle hors de
  `user` / `admin` lève (500) plutôt que de dégrader en silence ; la contrainte `CHECK` et le défaut
  du plugin rendent ce cas impossible.
- `AccountAdministration` (tranche 1 : `list`, `activeSessionCounts`) implémenté par
  `createBetterAuthAdministration(() => auth.$context)` : lignes de l'adaptateur validées par Zod
  (`AdministeredAccountSchema`, les colonnes du plugin ne figurent pas dans le type `User` de
  Better Auth) ; sessions comptées en une requête `findMany` bornée à 1000.
- `manageable` calculé dans `toAdminAccountView` (`!self && role !== 'admin'`) : `decideAccountAction`
  arrive en tranche 3 et pourra le reprendre.
- `adminAudit({ auth, securityLog, clock })` est une fabrique distincte de `securityAudit`, dont la
  signature à deux arguments est épinglée par `security-log.spec.ts`. `AdminAuditEvent.action`
  ne porte que `admin-accounts-list` et `admin-role-change` ; les tranches suivantes ajoutent les
  leurs.
- `admin-account.model.ts` ne porte que la lecture : `ADMIN_PAGE_SIZE`, `AdminAccountSchema`,
  `AdminAccountQuerySchema` et les types `AccountStatus`, `AdminAccount`, `AdminAccountPage`. Le
  schéma de page Zod (pour la gateway front) vient en tranche 2.
- `banExpiry(durationDays: 1 | 7 | 30 | null, nowMs)` : livré ici car testé en tranche 1 ; la
  tranche 3 le typera par `BanDurationDays`.
- CLI `pnpm db:set-role` : refus (arguments, compte introuvable) → code 1 et événement
  `admin-role-change` `refused` ; promotion → `succeeded` avec `targetId` ; rôle déjà attribué → code 0
  sans événement. Hôte affiché seul, jamais l'URL complète.
- Workflow `.github/workflows/db-set-role.yml` calqué sur `db-seed.yml` (actions épinglées par
  SHA) : `::add-mask::` de l'email en première étape de chaque job, entrées passées par `env:`,
  répétition = branche Neon jetable + `pnpm db:migrate` + `pnpm db:set-role` + suppression
  `if: always()`, production derrière `CHANGER UN RÔLE EN PROD`. En répétition et en production,
  `--confirm` reprend l'email saisi : la confirmation de production est la phrase.
- Bundle initial : 993,43 kB (inchangé, aucun fichier front importé par l'application).

### Tranche 2

- `admin.routes.ts` exporte `adminRoutes` en **export nommé** (`loadChildren: () => import(…).then((m) => m.adminRoutes)`) et
  non `default` comme l’écrivait le plan : la règle de lint du dépôt réserve `export default` aux pages `*-page.ts`.
- Gateway `HttpAdminAccountsGateway` en `@Injectable()` (sans `providedIn`) : elle n’existe que par le provider de
  `admin.routes.ts`, donc dans le chunk lazy.
- `AdminAccountsFacade` : `rxResource` dont la valeur porte la page **et** le terme qui l’a produite (`searchedFor`),
  puis un `linkedSignal` garde la page affichée pendant la relecture (un changement de paramètres vide la valeur
  d’un resource) : tableau, légende et pagination restent en place, région `aria-busy`. Le statut (`summary`) est
  vide pendant la lecture puis réannoncé ; « 1 compte » et « Aucun compte. » (sans recherche) ajoutés hors contrat.
- `goTo` refuse hors bornes **et** la page déjà demandée (double clic pendant la lecture) ; boutons de pagination
  `disabled` aux bornes ; le focus va sur `h2` « Comptes » à la soumission de la recherche et au changement de page.
- `AccountsTable` et `AccountsPagination` portent `role="region"` / `role="navigation"` sur leur hôte (pas
  d’élément enveloppant) ; recherche en Signal Forms (`[formRoot]`, sans validation : terme rogné par la facade).
- `banDetail` d’un banni sans motif : échéance seule (« jusqu’au … » / « sans limite »), non testé faute de contrat.
- Menu du compte : `sections` devient un `computed` (rubriques membres + « Administration » si `isAdmin()`) ;
  icônes `user-gear` / `user-gear-fill` ajoutées au manifeste, sprite régénéré (`public/icons/sprite.aba489f2ffd9.svg`).
- Bundle initial : **994,86 kB** (avant : 993,43 kB, +1,43 kB, aucun avertissement). Mesuré contre un build de
  `HEAD` : `main` +0,36 kB (garde, `isAdmin`, `role`, entrée de route), feuille `styles` +1,03 kB — les utilitaires
  Tailwind des gabarits admin (badges `amber`/`emerald`, `min-w-*`, `sticky`) sont globaux, même si le code est
  lazy. Écart au « ± 1 kB » du plan, à arbitrer. Chunk lazy distinct : `admin-routes` (11,83 kB).

### Tranche 3

- `decideAccountAction(actor, target)` : `self` passe avant `admin-target` ; `ManageableAccount` est une marque de type
  (`declare const manageable: unique symbol` non exporté) posée par la seule assertion de `decideAccountAction`.
- Port : `find` (`findUserById` relu par le schéma Zod de la liste), `ban` (`updateUser` puis `deleteUserSessions`,
  ordre du plugin), `unban` (`banned: false`, motif et échéance à `null`).
- Routes `POST` / `DELETE /api/admin/accounts/:id/ban` : `adminAudit` → `adminLimit` → `requireAdmin` → param
  (`IdParamSchema` puis `AccountIdSchema`) → corps `BanAccountSchema` (POST) → `find` (404) → décision (403
  `SELF_TARGET` / `ADMIN_TARGET`) → écriture → 204. Helper local `onManageable` partagé par les deux routes.
- `adminAudit` ajoute `targetId` quand le paramètre `:id` passe `AccountIdSchema` (refus 400 / 403 / 404 compris).
- `BanAccountSchema`, `BanDurationDays` (exporté pour `banExpiry`) dans `admin-account.model.ts` ; `BanReasonSchema`
  reste privé jusqu’à la tranche 4.
- `bannedSignInPolicy` livrée sous le nom `redirectBannedLinkSignIn` (`server/auth/banned-sign-in-policy.ts`). Elle
  **rend** une `Response` 302 au lieu de `throw ctx.redirect(…)` : vérifié dans `better-auth/dist/api/dispatch.mjs` et
  `better-call/dist/to-response.mjs`, le statut d’origine (403) de l’endpoint refusé l’emporte sur celui de l’`APIError`
  levée par un `hooks.after` (premier essai : `expected 403 to be 302`).
- Un seul `hooks.after` accepté par Better Auth : `createAuth` enchaîne `redirectBannedLinkSignIn` puis
  `refusePasswordlessSecondFactor` (ex-`secondFactorPolicy`, devenue une fonction simple). Leur type de contexte commun,
  `AuthHookContext`, est dérivé de `createAuthMiddleware` dans `server/auth/auth-hook.ts` (fichier hors plan, deux
  consommateurs).
- Front : `ACCOUNT_SUSPENDED` (« Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment. ») rendu pour
  toute 403 `BANNED_USER` quelle que soit l’action, et pour le retour `error=BANNED_USER`.
- Bundle initial : **994,86 kB**, inchangé à l’arrondi, aucun avertissement.

### Tranche 4

- Port front : `ban(id, input: BanAccountInput)` (`POST …/ban`) et `unban(id)` (`DELETE …/ban`), `Observable<void>` ;
  `HttpAdminAccountsGateway` suit le précédent du dépôt (`<unknown>` + `map(() => undefined)` : la règle
  `no-invalid-void-type` refuse `post<void>`). `BanReasonSchema` devient exporté et `BanAccountInput` est dérivé de
  `BanAccountSchema` (`admin-account.model.ts`).
- `adminFailureNotice` (`features/admin/admin-failure.ts`, hors `domain/` à cause de sa dépendance Angular) : 404 →
  `warning`, 403 `SELF_TARGET` / `ADMIN_TARGET` → `error`, sinon `failureNotice`. `TWO_FACTOR_NOT_ENABLED` est laissé à
  la tranche 5.
- Facade : `busyAccountId` (lecture seule) ; `ban` / `unban` passent par un seul `act` : action déjà en vol → ignorée ;
  succès → toast `success` « Compte de {nom} banni. / débanni. » + `reload()` ; échec → `adminFailureNotice`, puis
  `reload()` sur 404, `session.refresh()` sur un 403 **sans** code (la page quitte alors l'espace par son `effect`
  existant). Les méthodes rendent `Promise<void>` : le `'done' | 'cancelled' | 'failed'` du plan n'a de consommateur
  qu'aux tranches 5 et 6 (focus après confirmation), il y arrivera.
- `AccountActions` : un seul bouton dont le libellé bascule (même élément, le focus reste), `aria-describedby` vers
  le `th` de la ligne ; ligne non gérable → « — » + texte masqué « Aucune action possible ». `AccountsTable` gagne la
  colonne « Actions », `aria-busy` par ligne, et les sorties `banRequested` / `unbanRequested`.
- `BanDialog` : `dialog[appModalDialog]` (focus initial sur « Motif »), Signal Forms (`validateStandardSchema` sur
  `BanReasonSchema`, `onInvalid: focusFirstInvalidField`), compteur et erreur reliés par `aria-describedby`, pas de
  `maxlength`. Durée : un bouton radio compare sa valeur DOM (texte) au modèle, le formulaire porte donc un choix
  `'1' | '7' | '30' | 'unlimited'` et `banDurationDays` (`domain/ban-duration.ts`) le traduit en `BanDurationDays`
  (correspondance typée par `satisfies`). Corps final produit par `BanAccountSchema.parse` (motif rogné).
- `AdminPage` : `banTarget` (signal) rend la modale sous `@if`, hors du tableau ; soumission → la modale est retirée
  **puis** la facade envoie ; Échap / Annuler → `banTarget` à `null`, focus rendu à l'ouvreur par `ModalDialog`. Ouvrir
  la modale est ignoré pendant une action en vol.
- Correctif trouvé au verify : la région défilante du tableau passe en `relative`. Sans conteneur positionné, le
  texte `sr-only` (absolu) de la colonne « Actions » sortait de la région et élargissait la page à 1061 px à 375 px de
  large. Classe déjà présente dans la feuille globale, aucun test modifié.
- Bundle initial : **994,81 kB** (avant : 994,86 kB), aucun avertissement. Chunk lazy `admin-routes` : 20,14 kB.

### Tranche 5

- Port serveur : `revokeSessions` (`deleteUserSessions`) et `removeTwoFactor` → `'removed' | 'not-enabled'`. Le retrait
  suit le `disable` du plugin `twoFactor` (vérifié dans `better-auth/dist/plugins/two-factor/index.mjs`) :
  `updateUser({ twoFactorEnabled: false })`, suppression de la ligne `twoFactor` (`adapter.deleteMany`, au lieu du
  `adapter.delete` du plugin : une ligne par compte, même effet), puis `deleteUserSessions`. `not-enabled` est décidé sur
  le compte relu par `find` juste avant (aucune écriture dans ce cas).
- Routes `DELETE …/:id/sessions` et `…/:id/two-factor`, même chaîne que le bannissement. `onManageable` reçoit
  désormais une écriture qui rend la `Response` (`noContent(c)` ou le 409 `TWO_FACTOR_NOT_ENABLED`, titre
  « Double authentification déjà inactive ») : l'ordre 404 → 403 `SELF_TARGET` / `ADMIN_TARGET` → 409 tient par
  construction. `AdminAction` gagne `admin-sessions-revoke` et `admin-two-factor-remove`.
- Front : gateway `revokeSessions` / `removeTwoFactor` (`DELETE` sans corps, chemins par `accountPathOf`) ;
  confirmations dans `domain/admin-confirmations.ts` (textes du plan § 6) ; `adminFailureNotice` : 409
  `TWO_FACTOR_NOT_ENABLED` → `info`, tout autre 409 → `failureNotice`.
- Facade : les actions rendent `Promise<boolean>` (`true` = aboutie) plutôt que `'done' | 'cancelled' | 'failed'` :
  la page ne distingue que « aboutie » (focus sur la ligne) du reste, aucun consommateur ne sépare annulation et
  échec. Une action en vol est ignorée **avant** d'ouvrir la confirmation (second clic sans modale). Relecture de la
  liste sur 404 **et** 409.
- `AccountActions` : « Révoquer les sessions » si `activeSessions > 0`, « Retirer la 2FA » si `twoFactorEnabled`,
  décrits par la ligne comme « Bannir ». `AdminPage` met le focus sur le `th` de la ligne (`DOCUMENT.getElementById`)
  quand l'action aboutit ; après une annulation, `ModalDialog` rend le focus à l'ouvreur.
- Bundle initial : **994,81 kB** (inchangé), aucun avertissement. Chunk lazy `admin-routes` : 23,11 kB (20,14 kB avant).

### Tranche 6

- Port serveur : `deleteAccount(target)` = `eraseAccountData(id)` (photos R2, favoris, votes, commentaires, recettes),
  puis `internalAdapter.deleteUser(id)` et `deleteUserSessions(id)` — séquence de `/delete-user` vérifiée dans
  `better-auth/dist/api/routes/update-user.mjs` (`beforeDelete` → `deleteUser` → `deleteUserSessions`). Une panne de
  stockage lève avant toute écriture de compte : 500, compte entier ; la demande suivante reprend (étapes idempotentes,
  ADR-0009 décision 4).
- `createBetterAuthAdministration(context, { eraseAccountData })` : `createAuth` construit une seule fonction
  `eraseAccountData(id: string)` (`UserIdSchema.parse` puis l'option, absente = rien à effacer hors Better Auth) partagée
  par `beforeDelete` et l'administration. `compose.ts` inchangé : il passait déjà `eraseAccountData` à `createAuth`.
- Route `DELETE /api/admin/accounts/:id` : même chaîne que les autres écritures (`adminAudit('admin-account-delete')`
  → débit → `requireAdmin` → param → `onManageable` → 204). `AdminAction` gagne `admin-account-delete`. L'audit d'un 500
  n'émet rien (règle existante 3xx/5xx).
- Front : `deleteAccount` dans la gateway (`DELETE` sans corps sur `accountPathOf(id)`), `accountDeletionRequest`
  (textes du plan § 6), facade `deleteAccount` par `confirmThenAct` (toast « Compte de {nom} supprimé. », relecture),
  bouton « Supprimer » en dernier sur chaque ligne gérable, focus sur `h2` « Comptes » quand la suppression aboutit.
- Bundle initial : **994,81 kB** (inchangé), aucun avertissement. Chunk lazy `admin-routes` : 23,95 kB (23,11 kB avant).

## Verify

### Tranche 1 (angular-expert, 2026-11-11)

API seule, **en mémoire** (aucune `DATABASE_URL`, aucune base distante contactée), port 3001. Le
front n'importe rien de cette tranche, mais `getViewer` (lu à chaque requête) et le relais
`/api/auth/*` sont des surfaces atteignables aujourd'hui : c'est elles que vise la preuve.

**Steps** (`PORT=3001 DATABASE_URL= pnpm run server`, puis `curl`) :

1. `GET /api/health` → 200 ; `GET /api/recipes` anonyme → 200 (`getViewer` anonyme intact).
2. `GET /api/admin/accounts` sans session → 401 `application/problem+json`.
3. `POST /api/auth/admin/set-role` et `GET /api/auth/admin/list-users` → 404
   `{"title":"Ressource introuvable","status":404}`.
4. `POST /api/auth/sign-up/email` avec `role: 'admin'` → 400 ; sans `role` → 200, email de
   vérification émis.
5. Lien de vérification suivi → 302 avec cookie de session ; `GET /api/auth/get-session` → 200,
   `user.role: "user"`, `banned: false`.
6. Même session : `GET /api/admin/accounts` → 403 « Action réservée à l’administration » ;
   `GET /api/me/recipes` → 200 (`requireUser` intact avec le `Viewer` qui porte le rôle).
7. `pnpm run db:set-role --email ana@… --role admin --confirm bob@…` → refus, code 1, avant toute
   connexion à la base.

**Verdict : PASS.**

**Capture** (journal serveur, extrait) :

```
<-- GET /api/admin/accounts
{"action":"admin-accounts-list","outcome":"refused","at":"2026-11-11T19:29:05.748Z"}
--> GET /api/admin/accounts 401 2ms
--> POST /api/auth/admin/set-role 404 5ms
--> POST /api/auth/sign-up/email 400 15ms
--> POST /api/auth/sign-up/email 200 98ms
{"action":"admin-accounts-list","outcome":"refused","actorId":"9Zgeq…","at":"2026-11-11T19:29:12.024Z"}
--> GET /api/admin/accounts 403 3ms
--> GET /api/me/recipes 200 2ms
```

**Console** : propre — aucune ligne `error` / `exception` dans le journal de l'API. Serveur arrêté
par son groupe de processus ; `ss -ltnp` ne montre plus d'écouteur sur 3000, 3001, 4200 ni 4201.
Pas de rendu visuel : la tranche n'a aucune surface front.

### Tranche 2 (angular-expert, 2026-11-11)

Application réelle sur `http://localhost:4201` (`ng serve`, proxy vers 3001) et API sur 3001 lancée par un script
jetable du scratchpad : `createApp` + `createAuth` sur **PGlite migré en mémoire** (aucune base distante), compte
inscrit par l’API, email marqué vérifié, promu par `assignRole`, 22 comptes insérés (dont un banni 7 jours et un
second admin).

**Steps** :

1. `/admin` sans session → `/connexion?returnUrl=%2Fadmin` ; connexion du compte admin → retour sur `/admin`.
2. Page : `h1` « Administration », `h2` « Comptes », statut « 23 comptes », légende « Comptes inscrits, page 1 sur
   2 », badge « Vous », « Administrateur », « Banni » + « Motif : Spam répété · jusqu’au 18 novembre 2026 ».
3. « Page suivante » → légende « page 2 sur 2 », 3 lignes, focus sur « Comptes », « Page suivante » inactif.
4. Recherche « CHLOÉ » + Entrée → « 1 compte », une ligne (Chloé Durand), focus « Comptes » ; « zoé » →
   « Aucun compte ne correspond à « zoé ». ».
5. 375 × 812 : aucun défilement horizontal de la page, le tableau défile dans sa région.
6. `/compte/informations` : 5e rubrique « Administration » (`href="/admin"`, icône `user-gear`).

**Verdict : PASS.**

**Captures** : `/admin` à 800 px (tableau, badges, bannissement) et à 375 px (région défilante), menu du compte avec
« Administration » — prises dans le panneau navigateur de la session.

**Console** : aucune erreur (`read_console_messages`, filtre erreurs, après chaque étape). Serveurs arrêtés par
groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni 4201.

**Non vérifié au navigateur** : axe avec contraste réel (contrastes pris du calcul du plan ; axe sans contraste vert
en jsdom), redirection d’un compte `user` (couverte par la garde en test), absence du chunk au chargement initial
au panneau réseau (prouvée par le build : chunk `admin-routes` distinct, `main` sans code de page).

### Tranche 3 (angular-expert, 2026-11-11)

API seule sur `http://localhost:3001`, script jetable du scratchpad : `createApp` + `createAuth` sur **PGlite migré en
mémoire** (aucune base distante), journal `consoleSecurityLog`, deux comptes inscrits par l’API (Ana, Bob), emails
marqués vérifiés, Ana promue par `assignRole`. Cette tranche modifie `hooks.after` de Better Auth (toutes les
connexions) et `adminAudit` : surfaces atteignables aujourd’hui.

**Steps** (`curl`, en-tête `origin: http://localhost:4201`) :

1. Connexion par mot de passe d’Ana et de Bob → 200 / 200 (chaîne `hooks.after` intacte).
2. Bob (user) `POST /api/admin/accounts/{Ana}/ban` corps invalide → 403 « Action réservée à l’administration » (pas 400).
3. Ana se bannit → 403 `SELF_TARGET` « Action impossible sur votre propre compte ».
4. Ana bannit Bob 7 jours → 204 ; `get-session` avec le cookie de Bob → `null` ; liste : Bob
   `{ kind: 'banned', reason: 'Spam répété', expiresAt: now + 7 j }`, 0 session.
5. Bob se reconnecte → 403 `{"message":"Ce compte est suspendu.","code":"BANNED_USER"}`.
6. Ana débannit Bob (`DELETE …/ban`) → 204 ; Bob se reconnecte → 200.
7. `DELETE /api/admin/accounts/inconnu/ban` → 404 problem+json.

**Verdict : PASS.**

**Capture** (journal de l’API, extrait) :

```
{"action":"admin-account-ban","outcome":"refused","actorId":"7sqn…","targetId":"Qtll…","at":"2026-11-11T20:55:35.070Z"}
--> POST /api/admin/accounts/Qtll…/ban 403 8ms
{"action":"admin-account-ban","outcome":"succeeded","actorId":"Qtll…","targetId":"7sqn…","at":"2026-11-11T20:55:35.116Z"}
--> POST /api/admin/accounts/7sqn…/ban 204 13ms
--> POST /api/auth/sign-in/email 403 90ms
{"action":"admin-account-unban","outcome":"succeeded","actorId":"Qtll…","targetId":"7sqn…","at":"2026-11-11T20:55:35.273Z"}
--> DELETE /api/admin/accounts/7sqn…/ban 204 8ms
--> POST /api/auth/sign-in/email 200 86ms
{"action":"admin-account-unban","outcome":"refused","actorId":"Qtll…","targetId":"inconnu","at":"2026-11-11T20:55:35.380Z"}
--> DELETE /api/admin/accounts/inconnu/ban 404 7ms
```

**Console** : propre, 0 ligne `error` / `exception` dans le journal de l’API ; aucun motif ni email dans les événements.
Serveur arrêté par son groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni 4201.

**Non vérifié par curl** : lien magique et vérification d’email d’un compte banni (302 `/connexion?error=BANNED_USER`),
callback Google, second facteur. Les liens n’existent que dans l’expéditeur d’emails en mémoire du script ; ces
chemins sont prouvés par `auth-bannissement.spec.ts` (mémoire et Postgres). Pas de rendu visuel : le message
« compte suspendu » est prouvé par `sign-in-page.spec.ts` / `second-factor-page.spec.ts`.

### Tranche 4 (angular-expert, 2026-11-11)

Application réelle sur `http://localhost:4201` (`ng serve`, proxy vers 3001) et API sur 3001 lancée par un script jetable du
scratchpad (celui de la tranche 2, journal `consoleSecurityLog`) : `createApp` + `createAuth` sur **PGlite migré en mémoire**
(aucune base distante), Ana inscrite et promue par `assignRole`, 22 comptes insérés (dont Chloé bannie 7 jours et Denis admin).
Surfaces touchées et atteignables : `/admin` (colonne « Actions », modale, toasts).

**Steps** :

1. Connexion d'Ana par `/connexion?returnUrl=%2Fadmin` → `/admin`. Ana et Denis : « — » (« Aucune action possible ») ;
   Chloé : « Débannir » ; membres : « Bannir », chacun décrit par sa ligne (`aria-describedby="account-…"`).
2. « Bannir » sur Membre 3 → `dialog` modal (`:modal`), focus sur « Motif », « 7 jours » coché ; motif saisi → « 33/200 ».
3. « 30 jours » puis « Bannir le compte » → modale retirée, `POST /api/admin/accounts/seed-3/ban` 204, liste relue, toast
   « Succès : Compte de Membre 3 banni. », état « Banni · Motif : … · jusqu’au 11 décembre 2026 » (+30 j), focus sur le
   **même** bouton devenu « Débannir ».
4. Entrée sur ce bouton → `DELETE …/seed-3/ban` 204 sans modale, toast « … Membre 3 débanni. », ligne « Actif », focus sur
   le bouton redevenu « Bannir ».
5. Membre 4, « Bannir le compte » sans motif → « Indiquez le motif du bannissement. », `aria-invalid="true"`,
   `aria-describedby="ban-reason-counter ban-reason-error"`, focus sur « Motif », modale ouverte.
6. Membre 5, motif saisi puis Échap → modale retirée, aucun toast, focus rendu à « Bannir » de Membre 5.
7. 375 × 812 : largeur de page 375 px (aucun défilement horizontal), tableau défilant dans sa région (341 / 1157 px) ;
   modale de Membre 7 à 337 px de large, boutons empilés ; « Annuler » → modale retirée, focus rendu à « Bannir ».
8. Journal de l'API : exactement un `POST` et un `DELETE` (Membre 3), aucune requête de bannissement pour Membres 4 à 7.

**Verdict : PASS** — après le correctif `relative` de la région (étape 7 : la première lecture à 375 px montrait une page de
1061 px, cause et correctif consignés dans `## Implémentation`).

**Captures** : modale de bannissement à 800 px (motif saisi, « 33/200 », « 7 jours » par défaut) et à 375 px, `/admin` à 375 px
après correctif. Elles ont été prises dans le panneau navigateur de la session.

**Capture** (journal de l'API, extrait) :

```
--> POST /api/admin/accounts/seed-3/ban 204 15ms
{"action":"admin-accounts-list","outcome":"succeeded","actorId":"1DVT…","at":"2026-11-11T21:37:47.703Z"}
{"action":"admin-account-unban","outcome":"succeeded","actorId":"1DVT…","targetId":"seed-3","at":"2026-11-11T21:38:04.218Z"}
--> DELETE /api/admin/accounts/seed-3/ban 204 37ms
```

**Console** : aucune erreur (`read_console_messages`, filtre erreurs) ; 0 ligne `error` / `exception` dans les journaux de
l'API et de `ng serve`. Serveurs arrêtés par groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni 4201.

**Note d'environnement** : panneau navigateur masqué, Chrome ne rend aucune image. L'animation d'entrée des modales reste
alors à opacité 0, et l'événement `close` qui suit l'Échap n'est pas délivré. Un `<dialog>` nu, hors de l'application, se
comporte de la même façon. Une fois le panneau affiché, l'Échap ferme la modale normalement (étape 6). Tout `<dialog>` du
projet subit ce comportement, `ConfirmDialog` compris : il ne vient pas de la tranche.

**Non vérifié au navigateur** : 404 / 403 `ADMIN_TARGET` / 403 sans code (prouvés par `admin-page.spec.ts` ; l'API refuse
déjà ces cas en amont de l'interface), contraste réel des nouveaux contrôles (classes reprises de `ConfirmDialog` et des
boutons secondaires existants, ratios du plan § 6).

### Tranche 5 (angular-expert, 2026-11-12)

API sur `http://localhost:3001` lancée par un script jetable du scratchpad : `createApp` + `createAuth` sur **PGlite migré
en mémoire** (aucune base distante), journal `consoleSecurityLog`. Comptes inscrits par l'API, emails marqués vérifiés,
Ana promue par `assignRole`, Bob connecté deux fois, Chloé une fois, Iris et Jules avec 2FA activée par le vrai parcours
(`two-factor/enable` + `verify-totp`). Application réelle sur `http://localhost:4201` (`ng serve`, proxy vers 3001).
Surfaces touchées et atteignables : `/admin` (colonne « Actions ») et les deux routes.

**Steps — API** (`curl`, cookie d'Ana, en-tête `origin: http://localhost:4201`) :

1. Liste : Bob `{ twoFactorEnabled: false, activeSessions: 2 }`.
2. `DELETE /api/admin/accounts/{Bob}/sessions` → 204 ; liste : Bob `activeSessions: 0`.
3. `DELETE …/{Ana}/sessions` → 403 `SELF_TARGET` « Action impossible sur votre propre compte ».
4. `DELETE …/{Chloé}/two-factor` (sans 2FA) → 409 `application/problem+json`, `code: TWO_FACTOR_NOT_ENABLED` ; Chloé
   garde sa session (`activeSessions: 1`).
5. `DELETE …/inconnu/sessions` → 404 ; sans cookie `DELETE …/{Bob}/two-factor` → 401.
6. `DELETE …/{Jules}/two-factor` → 204 ; liste : Jules `{ twoFactorEnabled: false, activeSessions: 0 }` ; Jules se
   reconnecte par mot de passe → 200 **sans** `twoFactorRedirect`.

**Steps — navigateur** (connexion d'Ana par `/connexion?returnUrl=%2Fadmin`) :

7. Boutons par ligne : Jules et Chloé « Bannir · Révoquer les sessions » ; Iris « Bannir · Révoquer les sessions ·
   Retirer la 2FA » ; Bob (0 session) « Bannir » ; Ana « — » (« Aucune action possible »).
8. « Révoquer les sessions » de Chloé → `alertdialog` modal (`:modal`) « Révoquer les sessions de Chloé Durand ? », texte
   du plan, focus sur « Annuler » ; **Échap** → modale fermée, focus rendu au bouton de Chloé (`aria-describedby` de sa
   ligne), aucune requête.
9. « Retirer la 2FA » d'Iris → « Retirer la double authentification de Iris Caron ? » ; « Annuler » → fermée, focus rendu
   au bouton, aucune requête.
10. « Retirer la 2FA » d'Iris puis « Retirer » → `DELETE …/two-factor` 204, toast « Succès : Double authentification de
    Iris Caron retirée. », ligne « Désactivée · Aucune session · Bannir », focus sur le `th` de la ligne d'Iris.
11. « Révoquer les sessions » de Chloé puis « Révoquer » → `DELETE …/sessions` 204, toast « Succès : Sessions de Chloé
    Durand révoquées. », ligne « Aucune session · Bannir », focus sur le `th` de la ligne de Chloé.

**Verdict : PASS.**

**Capture** : `/admin` après le retrait de la 2FA d'Iris (ligne « Désactivée », toast affiché), prise dans le panneau
navigateur de la session. Journal de l'API, extrait :

```
{"action":"admin-sessions-revoke","outcome":"succeeded","actorId":"CFYs…","targetId":"hdGx…","at":"2026-11-12T17:59:38.457Z"}
{"action":"admin-sessions-revoke","outcome":"refused","actorId":"CFYs…","targetId":"CFYs…","at":"2026-11-12T17:59:38.495Z"}
{"action":"admin-two-factor-remove","outcome":"refused","actorId":"CFYs…","targetId":"6wGi…","at":"2026-11-12T17:59:38.512Z"}
{"action":"admin-two-factor-remove","outcome":"succeeded","actorId":"CFYs…","targetId":"dQo7…","at":"2026-11-12T18:00:44.786Z"}
--> DELETE /api/admin/accounts/dQo7…/two-factor 204 19ms
{"action":"admin-sessions-revoke","outcome":"succeeded","actorId":"CFYs…","targetId":"6wGi…","at":"2026-11-12T18:00:56.000Z"}
--> DELETE /api/admin/accounts/6wGi…/sessions 204 12ms
```

**Console** : aucune erreur (`read_console_messages`, filtre erreurs) ; 0 ligne `error` / `exception` dans les journaux de
l'API et de `ng serve`. Serveurs arrêtés par groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni 4201.

**Note d'environnement** : `tabs_context` donnait le panneau navigateur « masqué », l'Échap a pourtant fermé la
confirmation (étape 8).

**Non vérifié au navigateur** : 409 et 429 dans l'interface, second clic en vol (prouvés par `admin-page.spec.ts`),
rendu à 375 px des nouveaux boutons (classes identiques à « Bannir », boutons en `flex-wrap`).

### Tranche 6 (angular-expert, 2026-11-12)

API sur `http://localhost:3001` lancée par un script jetable du scratchpad : `createApp` + `createAuth` sur **PGlite migré
en mémoire** (aucune base distante), recettes de démonstration, stores Drizzle, `createPhotoLibrary` sur un
`InMemoryImageStorage`, `eraseAccountData` composé comme `compose.ts`, journal `consoleSecurityLog`. Ana et Denis promus
admin par `assignRole`, Bob, Chloé et 20 membres inscrits ; Bob publie une recette avec photo hébergée et met une démo en
favori. Application réelle sur `http://localhost:4201` (`ng serve`, proxy vers 3001). Surfaces touchées et atteignables :
`/admin` (colonne « Actions » de chaque ligne gérable) et la nouvelle route.

**Steps — API** (`curl`, en-tête `origin: http://localhost:4201`) :

1. Avant : R2 = 1 objet (`recipes/….webp` de Bob), catalogue = 10 recettes.
2. `DELETE /api/admin/accounts/{Bob}` sans cookie → 401 ; avec le cookie de Bob (user) → 403 « Action réservée à
   l’administration ».
3. Ana sur elle-même → 403 `SELF_TARGET` ; sur Denis → 403 `ADMIN_TARGET` (titres exacts).
4. Ana supprime Bob → 204 ; `get-session` avec le cookie de Bob → `null` ; Bob se reconnecte → 401 ; R2 = `[]` ;
   catalogue = 9 ; liste `?q=bob` → `total: 0`.
5. Seconde suppression → 404 problem+json.

**Steps — navigateur** (connexion d'Ana par `/connexion?returnUrl=%2Fadmin`) :

6. Chaque membre : « Bannir · Supprimer » ; Ana et Denis : « — ».
7. Clavier : focus sur « Bannir » de Membre 20, Tab → « Supprimer » (`aria-describedby` = `th` de la ligne), Tab →
   « Bannir » de Membre 19, Maj+Tab → « Supprimer », Entrée → `alertdialog` modal « Supprimer le compte de Membre 20 ? »,
   message du plan, focus sur « Annuler » ; Tab → « Supprimer », Entrée → `DELETE` 204, confirmation fermée, toast
   « Succès : Compte de Membre 20 supprimé. », statut « 22 comptes », ligne absente, focus sur `h2` « Comptes ».
8. « Supprimer » de Membre 19 puis Échap → confirmation fermée (`open: false`), focus rendu au bouton, aucune requête
   (journal : un seul `DELETE` venu du navigateur).
9. axe-core 4.14.0 (servi localement, injecté dans la page ; tags WCAG 2.0/2.1/2.2 A-AA + best-practice) : **0 violation**
   confirmation ouverte, à 1280 × 900 et à 375 × 812. Contraste : 211 nœuds conformes ; « incomplets » limités à la barre
   de navigation (fond en dégradé, hors tranche) et au message de `ConfirmDialog` pendant son animation d'entrée.
10. Rendu : 1280 px → page 1265 px de contenu, tableau sans défilement (1150 / 1150) ; 375 px → page 375 px (aucun
    défilement horizontal), tableau défilant dans sa région (341 / 1118 px).

**Verdict : PASS.**

**Captures** : `/admin` à 1280 px (boutons « Bannir · Supprimer »), confirmation de suppression ouverte, `/admin` à 375 px —
prises dans le panneau navigateur de la session. Journal de l'API, extrait :

```
{"action":"admin-account-delete","outcome":"refused","targetId":"u9Tj…","at":"2026-11-12T18:30:20.585Z"}
{"action":"admin-account-delete","outcome":"refused","actorId":"gMtt…","targetId":"gMtt…","at":"2026-11-12T18:30:20.617Z"}
{"action":"admin-account-delete","outcome":"refused","actorId":"gMtt…","targetId":"ay2j…","at":"2026-11-12T18:30:20.632Z"}
{"action":"admin-account-delete","outcome":"succeeded","actorId":"gMtt…","targetId":"u9Tj…","at":"2026-11-12T18:30:20.663Z"}
--> DELETE /api/admin/accounts/u9Tj… 204 24ms
--> DELETE /api/admin/accounts/u9Tj… 404 8ms
--> DELETE /api/admin/accounts/2Rmf… 204 18ms
```

**Console** : aucune erreur (`read_console_messages`, filtre erreurs) ; 0 ligne `error` / `exception` dans les journaux de
l'API et de `ng serve`. Serveurs (API, `ng serve`, serveur statique d'axe sur 3002) arrêtés par groupe de processus ;
`ss -ltnp` : aucun écouteur sur 3000, 3001, 3002, 4200 ni 4201.

**Bundle** (`pnpm run build`, aucun avertissement) : initial **994,81 kB** (budget d'avertissement 1 MB), chunk lazy
`admin-routes` 23,95 kB, absent du bundle initial.

**Note d'environnement** : panneau navigateur masqué ; les captures suivent l'état du DOM avec retard et l'élément de la
confirmation reste dans le DOM après l'Échap (fermé, `open: false`), comme consigné en tranche 4 pour tout `<dialog>`.

**Non vérifié au navigateur** : panne de stockage (500 puis reprise) et 404 / 403 dans l'interface (prouvés par
`admin-account-delete.spec.ts` et `admin-page.spec.ts`) ; contraste de la barre de navigation (hors tranche).

## Review code

**Verdict** : APPROVED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — HEAD `cd4b954`, tous exit 0 : `pnpm run icons:check`, `pnpm run format:check`, `pnpm run typecheck` (app + spec + server), `pnpm run lint`, `pnpm run test:server` (57 fichiers, 1581 passed), `pnpm run test` (82 fichiers, 1977 passed), `pnpm run build` (initial 994,81 kB, chunk lazy `admin-routes` 23,95 kB), `pnpm run check:vercel-function` (`/api/health` → 200)
**Checks mécaniques** : `aak-checks v1 --diff main...HEAD --zoneless --immutability --archaeology <motif du profil>` — 1 hit(s) — presenter (advisory : `account-page.ts`, dérivation 2 × DOM 4) ; suffixe de page par défaut (`-page.ts`), seuils d'altitude par défaut
**Warnings de gate** : aucun (ni lint, ni typecheck, ni build, ni tests)
**Rendu compilé** : N/A (aucun composant à sélecteur attribut ni `shared/ui/**` touché hors sprite d'icônes régénéré)
**Preuve de verify runtime** : ✅ — preuve angular-expert T1 à T6 cohérente avec le diff, rejouée par la revue (API PGlite en mémoire sur 3001, `ng serve` sur 4201) : connexion admin par `/connexion?returnUrl=%2Fadmin` → `/admin`, 24 comptes, page 1 sur 2 ; bannissement de Membre 20 par la modale → toast « Compte de Membre 20 banni. », ligne « Banni · Motif : … · jusqu’au 19 novembre 2026 », focus sur « Débannir » ; 375 px : page 375 px, tableau défilant dans sa région (341 / 1117) ; compte user → `GET /api/admin/accounts` 403, `POST /api/auth/admin/set-role` 404 problem+json ; console navigateur sans erreur, 0 ligne `error` dans les journaux API et `ng serve` ; serveurs arrêtés par groupe, `ss -ltnp` sans écouteur sur 3000, 3001, 4200, 4201
**Score de mutation** : N/A (profil sans outil — « Commande de mutation » non câblée)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅

**Sécurité — preuves de la revue** :

- Fermeture `/api/auth/admin*` : test jetable (hors dépôt) sur l'application complète avec une session **admin**, 25 variantes × 7 méthodes (175 cas) : casse (`/Admin`, `/ADMIN`, `/Set-Role`), double slash, slash final, `%61dmin`, `%2F` / `%2f`, `%2Drole`, `..`, `%2e%2e`, `./`, `;x`, `%00`, query, fragment, réécriture Vercel `/api?__path=…` (via `restoreApiPath`). Résultat : 132 × 404 problem+json de la fermeture, 18 × 404 vide du routeur better-call, 25 × 204 de préflight `OPTIONS` ; **aucune** réponse du plugin, rôle de la cible resté `user` partout. Raison vérifiée dans `node_modules` : Hono décode le chemin avant d'apparier (la fermeture voit `admin`), better-call apparie le `pathname` brut, rejette `//` et le slash final, et rou3 est sensible à la casse sans décodage : toute URL que Better Auth route vers le plugin est d'abord captée par `.all('/admin/*')`.
- `requireAdmin` relit la session (aucun `cookieCache`) ; 401 / 403 avant `validate` ; règle unique `decideAccountAction` sur les six routes ; `ManageableAccount` marquée par un `unique symbol` non exporté.
- Bannissement : refus après la preuve (hook `session.create.before`), redirection 302 à `Location` fixe ; suppression = séquence `/delete-user` avec `eraseAccountData` ; migration `0008` purement additive ; workflow sans interpolation `${{ }}` dans un `run`.

**Tests notables** :

- ✨ `server/admin/admin-access.spec.ts` — 401 / 403 sur chaque route (`it.each`), 403 avant validation du corps, rétrogradation effective dès la requête suivante, 17 chemins du plugin fermés pour un admin avec contrôle du rôle de la cible en base.
- ✨ `server/admin/admin-account-delete.spec.ts` — panne de stockage : compte entier conservé puis supprimé à la demande suivante.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/features/account/ui/account-page.ts` — signal `[presenter]` (le diff ajoute le `computed` `sections`) ; dérivation légère, découpe non exigée.

**Risque résiduel** (advisory) :

- réversibilité : code `continu` (Vercel) · migrations prod `irréversible` · monitoring : Vercel Observability (à mettre en place).
- ⚠️ `server/db/migrations/0008_curious_the_hood.sql` — **à appliquer en production (et sur toute branche Neon de preview) avant le déploiement** : sans les colonnes, l'adaptateur Better Auth échoue et `UserRoleSchema.parse(session.user.role)` lève sur chaque requête authentifiée. Un revert du code laisse les colonnes (ignorées par l'ancien code).
- ⚠️ `server/security-log.ts` (`adminAudit`) — monté avant le limiteur et la garde : un anonyme ou une requête 429 produit une ligne de journal, et `targetId` reprend le paramètre `:id` brut (borné par `AccountIdSchema`, pas par la limite de 128 de `IdParamSchema`). Contenu sous contrôle de l'appelant, sans PII de tiers ; volume de logs amplifiable. Piste : borner `targetId` comme `IdParamSchema`.
- ⚠️ Suppression en panne (5xx) : aucun événement d'audit, alors que des photos peuvent déjà être effacées (règle 3xx/5xx acceptée par le plan). Piste : journaliser `outcome: 'failed'` dans une spec ultérieure.
- Deux lectures de session par requête admin (`adminAudit` puis `requireAdmin`) ; négligeable au volume visé.
- Mineur : ADR-0016 encore au statut « proposé » alors que les décisions ont été prises par l'utilisateur ; `aria-modal="true"` redondant sur le `dialog` modal natif de `BanDialog`.
- Non couvert par les gates : comportement réel sur Neon (`0008` répétée sur branche jetable puis appliquée en prod, étape d'exploitation hors agents), flake connu `security-page.spec.ts` (spec 003, non observé dans ce run).
