# ADR-0005 — Favoris par utilisateur : migration expand → migrate → contract et fusion visiteur

- Statut : proposé (spec 001)
- Date : 2026-11-06

## Context

Aujourd'hui `recipes.is_favorite` est global : un clic change le favori pour tout le monde. Le
front fusionne en plus une liste d'ids en `localStorage` (`recetteflix_favorites_v1`). CA5 exige
des favoris par utilisateur via une migration compatible en avant ; CA6 exige que les favoris
d'un visiteur soient fusionnés dans son compte à la connexion, sans perte. Les migrations Neon
appliquées en production sont irréversibles (profil). Aucun compte n'existe encore : les valeurs
actuelles de `is_favorite` ne sont attribuables à personne.

## Decision

1. **Expand** (migration additive, avec la tranche favoris) : table `favorites (user_id → users on
delete cascade, recipe_id → recipes on delete cascade, created_at)`, clé primaire composite
   `(user_id, recipe_id)`, index sur `recipe_id`. `is_favorite` est **conservée**.
2. **Migrate** (code) : plus aucune lecture ni écriture de `is_favorite` ; `isFavorite` retiré des
   schémas Zod partagés ; route `PATCH /api/recipes/:id/favorite` supprimée. Aucune copie de
   données : les valeurs globales ne sont attribuables à aucun compte et sont abandonnées.
3. **Contract** (migration `DROP COLUMN`, tranche dédiée) : livrée dans un déploiement **ultérieur**,
   une fois le code « migrate » en production et stable.
4. API idempotente plutôt que bascule : `GET /api/me/favorites`, `PUT` / `DELETE
/api/me/favorites/:recipeId` (204), `POST /api/me/favorites/merge { recipeIds }` (≤ 500 ids,
   ids inconnus ignorés, renvoie l'union). Une bascule non idempotente se désynchronise sous
   retentative et entre appareils.
5. Fusion visiteur (front, `FavoritesStore`) : à la transition anonyme → connecté, lecture des ids
   locaux validés ; s'il y en a, un `merge` ; la clé locale n'est vidée **qu'après succès** ; en
   échec, elle reste intacte et l'erreur est montrée. À la déconnexion, la liste affichée devient
   vide (les favoris du compte ne sont pas recopiés sur l'appareil).

## Consequences

- Rollback du code possible jusqu'au contract (la colonne existe toujours, avec son défaut).
  Après le contract, revenir à un code antérieur exige de recréer la colonne.
- Les favoris « démo » actuels (recettes de démonstration marquées favorites) disparaissent pour
  tous ; la bannière d'accueil, qui s'appuyait dessus, retombe sur la première recette avec
  bannière.
- Un appel `GET /api/me/favorites` en plus pour un utilisateur connecté (pas de N+1 : un seul
  appel, liste bornée par le catalogue).

## Alternatives considered

- **Renommer/réutiliser `is_favorite`** : impossible, la donnée est par couple (utilisateur,
  recette).
- **Tout en une migration (création + `DROP COLUMN`)** : rejeté — casse le code en cours
  d'exécution pendant le déploiement et interdit le rollback.
- **Renvoyer `isFavorite` par recette dans `GET /api/recipes`** : rejeté — deux sources de vérité
  côté front (catalogue et liste des favoris) et un catalogue dépendant de la session pour une
  donnée qui a son propre endpoint.
- **Fusion côté serveur à la connexion (hook Better Auth)** : rejeté — le serveur ne voit pas le
  `localStorage` ; il faudrait faire transiter les ids dans la requête de connexion.
