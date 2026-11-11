# ADR-0015 — Retours lecteurs : compteurs de votes agrégés à la lecture, pagination par curseur opaque, droits de modération décidés côté serveur

- Statut : proposé (spec 012)
- Date : 2026-11-11

## Context

La spec 012 ajoute sous chaque recette des pouces (un vote par personne et par recette,
modifiable et retirable) et des commentaires typés (« Avis » / « Suggestion de modification »,
500 caractères au plus), lus par tout le monde, écrits par les personnes connectées, triés du plus
récent au plus ancien et paginés. L'auteur modifie et supprime son commentaire ; le propriétaire de
la recette supprime ceux de sa recette ; les recettes de démonstration (`owner_id` nul) attendent
la modération de la spec 004.

Contraintes du dépôt :

- les migrations Neon appliquées en production sont irréversibles (profil) : il faut une migration
  additive ;
- tout port de persistance a une implémentation mémoire et une Drizzle qui passent la même suite de
  contrat (profil, précédent `FavoriteStore`) ;
- le volume est familial : quelques dizaines de votes et de commentaires par recette ;
- les droits sur les recettes suivent déjà la règle « existence avant droit » (`writeAsAuthor`,
  ADR-0004) ;
- le « 98% Match » ne doit pas encore être remplacé par un score issu des votes (hors périmètre).

## Decision

1. **Deux tables, une migration additive `0007`** : `recipe_comments` (id, `recipe_id` et
   `author_id` en `ON DELETE CASCADE`, `kind` et longueur du `body` en CHECK, `created_at` et
   `updated_at` en `timestamp(3) with time zone`, index `(recipe_id, created_at DESC, id DESC)` et
   `(author_id)`) et `recipe_votes` (clé primaire `(user_id, recipe_id)`, `value smallint` en CHECK
   `IN (-1, 1)`, index `(recipe_id)`, les deux FK en cascade). Aucune table existante modifiée.
2. **Compteurs calculés à la lecture** par un seul agrégat
   (`count(*) FILTER (WHERE value = 1)`, `… = -1`, `max(value) FILTER (WHERE user_id = $viewer)`),
   jamais stockés sur `recipes`.
3. **Pagination par curseur keyset opaque** : jeton base64url d'un JSON `{ createdAt, id }`, validé
   par Zod au décodage (400 sinon), non signé. Page par défaut de 10, `limit` borné à 50. Horodatages
   à la milliseconde (`precision: 3`) et fournis par la `Clock` injectée, pour que le curseur relu
   corresponde exactement à la valeur stockée.
4. **Droits décidés côté serveur** par une fonction pure `decideCommentAction` : 404 si le
   commentaire est inconnu, puis 403 ; édition réservée à l'auteur, suppression à l'auteur ou au
   propriétaire de la recette ; sur une recette de démonstration, seul l'auteur. La vue publique ne
   porte que `canEdit` / `canDelete` et le nom affiché de l'auteur, jamais son identifiant ni son
   e-mail.
5. **Suppression réelle** (pas de suppression logique) ; un compte ou une recette supprimés emportent
   leurs commentaires et leurs votes par cascade, et `eraseAccountData` les efface aussi
   explicitement pour les implémentations mémoire.

## Consequences

- Revert du code sans risque : les tables restent, inutilisées. Les supprimer détruit des données
  et demande une migration dédiée.
- Pas de compteur à réconcilier ni de contention d'écriture sur `recipes` ; chaque ouverture de fiche
  coûte une requête d'agrégat indexée. Afficher un score dans le catalogue (plusieurs recettes à la
  fois) demandera de revoir ce choix : agrégat groupé ou colonne dénormalisée.
- Un commentaire publié pendant qu'on parcourt les pages n'en décale aucune (keyset) ; il n'apparaît
  qu'à la relecture de la première page.
- `Viewer` gagne le nom affiché : l'implémentation mémoire en garde un instantané, alors que
  Postgres le relit par jointure. L'écart n'apparaît qu'après un renommage et il est testé côté
  Postgres seulement.
- Tant que la spec 004 n'est pas livrée, rien ne modère les recettes de démonstration.

## Alternatives considered

- **Compteurs dénormalisés** (`recipes.up_votes` / `down_votes`, maintenus par l'application ou par
  un trigger) : rejetés. Ils peuvent dériver et doivent être réconciliés, ils sérialisent les votes
  concurrents sur la ligne de recette, ils modifient une table existante et ils n'apportent rien au
  volume visé.
- **Pagination par `offset`** : rejetée. Une publication ou une suppression pendant la lecture décale
  les pages (doublons ou trous), et le coût croît avec l'offset.
- **Curseur signé (HMAC)** : rejeté. Il ne désigne qu'une position dans une liste publique : le
  falsifier ne donne accès à rien.
- **Suppression logique (`deleted_at`)** : rejetée par la décision de l'utilisateur (« supprimer,
  c'est supprimer »). Elle garderait en base un contenu que son auteur a voulu retirer.
- **Exposer `authorId` et calculer les droits côté front** : rejeté. Cela fuit un identifiant
  interne et duplique une règle qui doit rester côté serveur.
