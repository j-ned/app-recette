# ADR-0004 — Autorisation par auteur des recettes

- Statut : proposé (spec 001)
- Date : 2026-11-06

## Context

Seul l'auteur modifie ou supprime une recette ; les recettes de démonstration (sans auteur) sont en
lecture seule pour tous ; l'auteur est fixé côté serveur depuis la session (CA2, CA3) ; la lecture
reste publique et dit si l'appelant peut éditer, sans exposer de donnée personnelle (CA4). Aucun
rôle administrateur (hors périmètre).

## Decision

1. Colonne `recipes.owner_id text null` → `users(id) on delete cascade`, indexée. `null` ⇔
   recette de démonstration. Migration additive (expand) : les lignes existantes restent `null`.
2. `UserId` est un type brandé produit uniquement par le middleware de session ;
   `RecipeStore.create(data, ownerId: UserId)` rend impossible, au compilateur, de passer une
   valeur issue du corps de requête. Les schémas `Create`/`Update` partagés ne contiennent pas
   `ownerId` (clé éliminée par Zod).
3. Décision d'écriture pure `decideWrite(recipe | null, viewer)` → `not-found` (404) |
   `forbidden` (403, y compris `owner_id null`) | `allowed`, après `requireUser` (401). Ordre :
   401 → 404 → 403.
4. Vue publique `toRecipeView(stored, viewer)` : ajoute `canEdit: boolean`, retire `ownerId`.
   Aucun champ d'auteur (nom, email, id) n'est exposé.
5. Suppression d'un compte ⇒ suppression de ses recettes (cascade), pas de promotion en « démo ».

## Consequences

- Le front n'a pas à connaître l'identité de l'auteur : il affiche les actions selon `canEdit`,
  et le catalogue doit être rechargé quand l'identité du lecteur change.
- Afficher plus tard un nom d'auteur public demandera un champ dédié et consenti (spec future).
- 403 révèle l'existence d'un id de recette — sans enjeu, les ids sont publics via le catalogue.

## Alternatives considered

- **Mise à jour conditionnelle `WHERE id = ? AND owner_id = ?`** seule : rejetée — ne distingue
  pas 404 de 403 sans seconde lecture ; gardée possible comme durcissement si une course apparaît
  (l'auteur étant immuable, la lecture puis l'écriture ne crée pas de TOCTOU exploitable).
- **Exposer `ownerId` et calculer `canEdit` côté front** : rejeté — fuite d'un identifiant de compte
  et règle d'autorisation dupliquée.
- **Attribuer les recettes de démo à un compte système** : rejeté — crée un compte privilégié
  implicite, hors périmètre (pas de rôle admin).
