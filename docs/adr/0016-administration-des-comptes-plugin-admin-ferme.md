# ADR-0016 — Administration des comptes : plugin `admin` de Better Auth pour le modèle et le blocage, endpoints du plugin fermés, routes Hono maison

- Statut : accepté (spec 004, revue APPROVED le 2026-11-12)
- Date : 2026-11-11

## Context

La spec 004 introduit un rôle `admin` stocké en base (décision utilisateur du 2026-11-07 : « via
le plugin admin de Better Auth »), le bannissement, la révocation des sessions, le retrait de la
2FA et la suppression d'un compte par l'administration. Contraintes de la `## Description` :
aucune route API ne change un rôle (CA1, promotion par script), le bannissement bloque **toutes**
les méthodes de connexion (CA4), pas d'usurpation d'identité (hors périmètre), suppression par la
même cascade que l'auto-suppression (CA7), journalisation sans PII superflue (CA9).

Vérifié dans `node_modules` (better-auth 1.7.18, `dist/plugins/admin/{admin,routes,schema}.mjs`,
`dist/api/dispatch.mjs`, `dist/db/internal-adapter.mjs`, adaptateurs mémoire et Drizzle) :

- **Schéma** : le plugin ajoute `user.role` (string), `user.banned` (boolean, défaut `false`),
  `user.banReason`, `user.banExpires` (date) et `session.impersonatedBy`, tous `input: false`
  (refusés en écriture par `sign-up` et `update-user`), tous renvoyés par `get-session`.
- **Blocage** : `databaseHooks.session.create.before` relit l'utilisateur et lève
  `APIError FORBIDDEN { code: 'BANNED_USER' }` s'il est banni ; si `banExpires` est passé, il
  débannit à la volée (comparaison à `Date.now()`). Toute connexion passe par
  `internalAdapter.createSession` : mot de passe (`sign-in/email`), second facteur
  (`two-factor/verify-*`), Google (`callback/:id` — l'erreur est rattrapée et **redirigée** vers
  `errorCallbackURL?error=BANNED_USER`), lien magique (`magic-link/verify`) et vérification
  d'email (`verify-email`) — pour ces deux derniers l'erreur **n'est pas rattrapée** : réponse
  JSON 403 sur une navigation GET. Les `hooks.after` voient l'erreur dans
  `ctx.context.returned` (`dispatch.mjs`). Le plugin `banUser` met à jour l'utilisateur puis
  supprime **toutes** ses sessions (`deleteUserSessions`).
- **Endpoints** : 15 routes HTTP `/admin/*` (dont `set-role`, `create-user`, `update-user` — qui
  peut écrire `role` —, `set-user-password`, `impersonate-user`, `stop-impersonating`,
  `has-permission`). Le contrôle de droits lit `session.user.role`. `ban-user` refuse soi-même mais
  **pas** un autre admin ; `remove-user` appelle `internalAdapter.deleteUser` **sans**
  `user.deleteUser.beforeDelete` : il n'exécuterait pas l'effacement des données (ADR-0009).
- `disabledPaths` (option Better Auth) ne compare que des chemins **exacts** et ne couvre pas un
  endpoint ajouté par une montée de version.
- Les adaptateurs mémoire et Drizzle supportent `contains` + `mode: 'insensitive'` + connecteur
  `OR` ; `findMany` est borné à 100 lignes par défaut (`defaultFindManyLimit`).
- Aucun `session.cookieCache` n'est configuré : `get-session` relit session **et** utilisateur en
  base à chaque requête.

## Decision

1. **Plugin `admin` activé pour son schéma et son hook de blocage uniquement**, avec
   `bannedUserMessage` en français. Ses champs sont ajoutés par une migration additive (`0008`) :
   `users.role` (`text NOT NULL DEFAULT 'user'`, `CHECK role IN ('user','admin')`),
   `users.banned` (`boolean NOT NULL DEFAULT false`), `users.ban_reason`, `users.ban_expires`,
   `sessions.impersonated_by` (colonne exigée par le schéma du plugin, jamais écrite).
2. **Tous ses endpoints HTTP sont fermés** par une route Hono `all('/admin', '/admin/*')` →
   404 problem+json, montée dans `authRoutes` **avant** le relais vers `auth.handler`. Le
   joker couvre les endpoints présents et futurs ; un test énumère les 15 chemins de 1.7.18.
   Aucun appel `auth.api.*` du plugin n'est fait non plus.
3. **Routes maison `/api/admin/*`** (Hono, Zod, RFC 9457) sur un port `AccountAdministration`
   implémenté **sur l'adaptateur interne de Better Auth** (`(await auth.$context).internalAdapter`,
   précédent `activeSessionsOf`) : même code en mémoire et en Postgres, aucune écriture SQL
   parallèle aux tables d'authentification. Les règles métier absentes du plugin vivent côté
   serveur dans une décision pure : ni soi-même, ni un autre admin, pour **toutes** les actions.
   Les méthodes d'écriture n'acceptent qu'une cible `ManageableAccount` (type de marque) que seule
   la décision fabrique : appeler `ban` sans décision ne compile pas.
4. **Rôle vérifié à chaque requête côté serveur** : `Viewer` (utilisateur) porte `role`, lu dans
   la session Better Auth relue en base ; `requireAdmin` répond 401 / 403. Le front lit le rôle
   dans `get-session` pour l'affichage seulement (guard, lien de menu). **Invariant** : activer un
   `cookieCache` de session impose de revoir cette décision (rôle et bannissement deviendraient
   périmés jusqu'à expiration du cache).
5. **Connexion bannie** : le hook du plugin bloque toutes les méthodes ; une politique
   `hooks.after` (à côté de `secondFactorPolicy`) convertit le 403 `BANNED_USER` des navigations
   GET `/magic-link/verify` et `/verify-email` en redirection `/connexion?error=BANNED_USER`,
   comme le fait déjà le callback OAuth. Le front traduit `BANNED_USER` (retour de redirection et
   403 JSON) en un message unique.
6. **Promotion / rétrogradation par script uniquement** : `pnpm db:set-role --email … --role …
--confirm …` (Drizzle, confirmation = email ressaisi), et un workflow GitHub manuel
   `db-set-role.yml` calqué sur `db-migrate.yml` (répétition sur branche Neon jetable, production
   derrière la saisie exacte d'une phrase de confirmation).
7. **Suppression par l'admin** : `eraseAccountData(userId)` (la fonction composée de
   `compose.ts`, photos R2 comprises) puis `internalAdapter.deleteUser` et
   `deleteUserSessions` — exactement la séquence de `/delete-user` (ADR-0009).
8. **Journal = logs structurés** par le port `SecurityLog` existant, pas de table d'audit :
   événements `admin-*` `{ action, outcome, actorId?, targetId?, at }`, identifiants opaques
   seulement (ni email, ni motif de bannissement, ni terme de recherche).

## Consequences

- Une seule source pour le rôle et le bannissement (colonnes du plugin) ; le blocage de connexion
  est porté par Better Auth au point unique de création de session, pas par une liste de routes
  à tenir à jour. Une montée de version de Better Auth doit rejouer la suite « connexion bannie »
  et la suite « endpoints admin fermés » (elles échouent si le contrat du plugin change).
- Le débannissement automatique à l'échéance compare `banExpires` à l'horloge système (pas à la
  `Clock` injectée) ; la liste admin calcule l'état effectif avec la `Clock` : en production les
  deux horloges coïncident ; les tests de connexion posent des échéances relatives à l'heure réelle.
- En mode mémoire (développement sans `DATABASE_URL`), aucun admin ne peut exister (le script vise
  Postgres) : l'espace `/admin` se teste sur une base (PGlite en test, branche Neon en recette).
- Journal non durable au-delà de la rétention des logs Vercel ; pas de requête possible sur
  l'historique. Bascule vers une table d'audit à décider si plusieurs admins existent ou si la
  modération (spec 004 bis) exige un historique consultable.
- Retour arrière : revert du code ; la migration `0008` reste (colonnes ignorées par l'ancien
  code). Retrait des colonnes seulement par une migration dédiée, destructive, jamais par défaut.

## Alternatives considered

- **Endpoints du plugin exposés, filtrés par `disabledPaths`** (seuls `list-users`, `ban-user`,
  `unban-user`, `revoke-user-sessions` ouverts) : liste exacte à tenir à jour à chaque version,
  pas de recherche « email OU nom », pas de garde « autre admin », réponses hors RFC 9457,
  `remove-user` sans effacement des données. Rejeté.
- **Routes maison et colonnes maison sans plugin** (blocage par hook `session.create.before`
  écrit à la main) : réimplémente exactement le plugin, contre la décision utilisateur du
  2026-11-07, sans gain.
- **Accès SQL direct (Drizzle) aux tables `users` / `sessions` pour l'administration** : deux
  chemins d'écriture sur les tables de Better Auth, divergence mémoire / Postgres, contournement
  de ses hooks. Rejeté, sauf pour le script de rôle (hors processus de l'API, Postgres seul).
- **Table d'audit `admin_actions`** : historique durable et consultable, mais migration en plus,
  conservation d'identifiants de comptes supprimés à encadrer (RGPD : durée, base légale), et un
  seul admin aujourd'hui. Reportée (cf. Consequences).
- **Rôle écrit par une route protégée « super-admin »** : contraire à CA1.
