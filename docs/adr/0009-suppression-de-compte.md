# ADR-0009 — Suppression de compte et sort des recettes publiées

- Statut : accepté (spec 003) — décision 1 validée par l'utilisateur le 2026-11-07
- Date : 2026-11-07

## Context

CA8 : suppression du compte à la demande de l'utilisateur (RGPD, droit à l'effacement), avec
confirmation explicite, effacement des données personnelles (compte, sessions, comptes liés,
favoris), sort des recettes publiées décidé explicitement, déconnexion immédiate.

Existant : `recipes.owner_id → users(id) ON DELETE CASCADE` (ADR-0004, décision 5) ;
`favorites.user_id` et `favorites.recipe_id` en cascade ; en développement et en CI, les stores
mémoire (`RecipeStore`, `FavoriteStore`) ne connaissent pas les clés étrangères.

Vérifié sur better-auth 1.7.18 : `delete-user` est désactivé par défaut ; `beforeDelete(user)` est
appelé avant `internalAdapter.deleteUser`, qui supprime sessions, comptes liés puis l'utilisateur ;
le cookie est effacé ; pas de transaction (driver `neon-http`).

## Decision

1. **Les recettes publiées sont supprimées avec le compte** (cascade conservée) — proposition à
   valider. L'écran annonce le nombre de recettes supprimées avant confirmation.
2. `user.deleteUser.enabled: true`, **sans** `sendDeleteAccountVerification` ; confirmation par le
   mot de passe ou une session fraîche (ADR-0007). Un compte qui a un mot de passe doit le fournir :
   garde maison sur `/delete-user` (400 `PASSWORD_REQUIRED`), Better Auth acceptant sinon une
   session fraîche seule.
3. `beforeDelete` appelle `eraseAccountData(userId)`, composé des ports `RecipeStore.deleteAllOwnedBy`
   et `FavoriteStore.clear` : le comportement est le même en mémoire et en Postgres (suite de
   contrat partagée) ; en Postgres, les clés étrangères en cascade restent la défense en
   profondeur (lignes `two_factors` comprises).
4. Les opérations sont **idempotentes** : sans transaction, une suppression interrompue après
   l'effacement des recettes et avant celui du compte se termine en relançant la demande.
5. Résidus acceptés : enregistrements `verifications` (jetons expirant en ≤ 30 jours, valeur =
   identifiant opaque), compteurs `rate_limits` (empreinte SHA-256 de l'email, fenêtre d'une
   heure), journal de sécurité (identifiant opaque).
   En mémoire seulement (développement et tests), la ligne `twoFactor` n'est pas effacée par
   Better Auth ; en Postgres, la cascade sur `two_factors.user_id` la supprime.

## Consequences

- Effacement complet sans tri du contenu : aucune recette orpheline que personne ne peut plus
  modifier ni retirer (pas d'administration avant la spec 004).
- Les favoris d'autres membres sur ces recettes disparaissent.
- Pas de migration.

### Variante « recettes conservées sans auteur » (si l'utilisateur la retient)

- Migration additive `000N_recipes_owner_set_null` : contrainte `recipes_owner_id_users_id_fk`
  recréée en `ON DELETE SET NULL` (compatible avec l'ancien code, qui ne supprime jamais
  d'utilisateur).
- Port `RecipeStore.releaseAllOwnedBy` à la place de `deleteAllOwnedBy` ; les recettes deviennent
  en lecture seule pour tous (`canEdit: false`), comme les démos.
- Remplace la décision 5 d'ADR-0004. À préférer si le catalogue familial doit survivre au départ
  d'un membre ; impose d'annoncer à l'utilisateur que son contenu reste publié.

## Alternatives considered

- **Lien de confirmation par email** : rejeté (ADR-0007).
- **Choix laissé à l'utilisateur au moment de la suppression** : rejeté pour cette spec — deux
  chemins de données à maintenir et à tester pour un besoin non exprimé.
- **Compter uniquement sur les clés étrangères** : rejeté — les stores mémoire divergeraient du
  comportement de production, contrairement au pattern de suites de contrat partagées.
- **Suppression différée / compte désactivé N jours** : rejeté — hors CA8, demande un job
  d'effacement planifié inexistant.
