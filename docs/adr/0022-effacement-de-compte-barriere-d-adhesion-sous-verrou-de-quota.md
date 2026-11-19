# ADR-0022 — Effacement de compte : barrière d'adhésion posée sous le verrou de quota

- Statut : proposé (spec 016)
- Date : 2026-11-19

## Context

`eraseAccountData` (ADR-0009) quitte les groupes du compte par `groups.leaveAll(userId)` : une
lecture des adhésions, puis une transaction par groupe avec succession (ADR-0018, décision 5).
Better Auth n'efface la ligne `users` qu'ensuite, en trois instructions sans transaction
(sessions, comptes liés, utilisateur ; `better-auth` 1.7.18,
`db/internal-adapter.mjs:257-271`), et la cascade `group_members.user_id → users` efface toute
adhésion restante **sans succession**.

Entre la lecture des adhésions et le `DELETE users`, la session du compte reste valide. Une
adhésion concurrente suivie du départ du propriétaire fait hériter le compte en cours
d'effacement, puis la cascade laisse le groupe sans propriétaire (ou sans membre) ; une création
concurrente laisse une ligne `groups` sans membre (revue de la spec 013). `create` et `join`
prennent déjà un verrou consultatif par utilisateur (`group-quota:<id>`) avant le verrou du
groupe ; `leaveAll` n'en prend aucun avant sa lecture.

## Decision

1. Table `account_erasures (user_id PK → users ON DELETE CASCADE, started_at)` (migration
   `0013`, additive).
2. `leaveAll(userId, at)` pose d'abord la barrière dans une transaction qui prend le verrou de
   quota du compte (`INSERT … ON CONFLICT DO UPDATE SET started_at`), la valide, **puis** lit les
   adhésions et quitte chaque groupe comme aujourd'hui.
3. `create` et `join` relisent la barrière juste après le verrou de quota ; si elle a moins de
   10 minutes (`ACCOUNT_ERASURE_BARRIER_MS`, vingt fois la durée maximale d'une requête), ils
   rendent `account-closing` sans rien écrire (409 `ACCOUNT_CLOSING`).
4. Ordre des verrous inchangé : quota, puis groupe. La barrière ne prend que le quota.

## Consequences

- Toute adhésion validée avant la barrière est vue par la lecture qui la suit et quittée avec
  succession ; toute adhésion ou création ultérieure est refusée. Aucun groupe ne perd son
  propriétaire par la cascade.
- PGlite étant mono-connexion, la CI prouve la règle et sa régression séquentielle ;
  l'entrelacement des verrous se prouve par un essai sur branche Neon jetable
  (`scripts/account-erasure-race-smoke.mts`, job `repetition` de `db-migrate`).
- Un effacement interrompu laisse la barrière : le compte ne peut ni créer ni rejoindre de
  groupe pendant 10 minutes, puis la barrière est sans effet jusqu'à la relance.
- La cascade reste la défense en profondeur d'ADR-0018.
- **Retour arrière** : un revert du code laisse la table, inerte ; la retirer exige une
  migration destructive dédiée.

## Alternatives considered

- **`group_members.user_id` en `RESTRICT`** : le `DELETE users` échouerait après que Better Auth
  a déjà effacé sessions et comptes liés, laissant un compte sans moyen de connexion. Rejeté.
- **Déclencheur de succession en PL/pgSQL** sur la cascade : duplique `decideLeave` hors du code,
  prend le verrou du groupe après celui de `users` quand `join` prend l'inverse (interblocage
  possible, avec la même conséquence si la suppression est la victime). Rejeté.
- **Révoquer les sessions au début de l'effacement et exiger une session active dans `create` /
  `join`** : aucune migration, mais une nouvelle connexion pendant l'effacement rouvre la
  fenêtre, et le groupe dépendrait de la table de sessions de Better Auth. Rejeté.
- **Colonne sur `users`** (table de Better Auth) : couple le schéma de la bibliothèque à une
  règle de groupe. Rejeté au profit d'une table propre.
- **Une seule transaction pour tout l'effacement** : les autres stores écrivent par le driver
  HTTP, sans transaction interactive (ADR-0009). Rejeté.
