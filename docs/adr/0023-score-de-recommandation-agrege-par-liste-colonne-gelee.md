# ADR-0023 — Score de recommandation : agrégat de votes groupé par liste, union `rating` dans le contrat, colonne `match_percentage` gelée

- Statut : accepté (spec 017)
- Date : 2026-12-01

## Context

Chaque recette affiche un pourcentage tiré de `matchPercentage` (Zod `.default(98)`, colonne
`recipes.match_percentage integer DEFAULT 98 NOT NULL`). Il ne mesure rien, il est repris dans la
communication publique, et le Top 10 trie dessus. La spec 017 le remplace par
`round(100 × up / (up + down))`, affiché seulement à partir de 5 votes, « Nouveau » en dessous.

ADR-0015 a posé les votes (`recipe_votes`, index `(recipe_id)`, compteurs calculés à la lecture,
jamais stockés) et notait qu'un score dans le catalogue demanderait « agrégat groupé ou colonne
dénormalisée ».

Contraintes :

- le score doit être identique partout et calculé par le serveur (CA3) ;
- aucune requête par recette (CA6) ;
- toute vue `Recipe` sort par `toRecipeView` (`server/recipes/recipe-view.ts`), depuis neuf
  routes : catalogue, fiche, création, mise à jour, copie, publication, réservation, page de
  groupe, « mes recettes », messages, modération ;
- `RecipeStore` (mémoire + Drizzle) et `VoteStore` (mémoire + Drizzle) sont deux ports
  distincts ; le `VoteStore` mémoire dépend du `RecipeStore` mémoire (visibilité) ;
- migrations Neon irréversibles en production ; un rollback Vercel remet en service l'ancien code,
  qui lit et écrit `match_percentage` ;
- Drizzle émet `default` pour **chaque** colonne déclarée absente d'un `INSERT`
  (`drizzle-orm/pg-core/dialect.js`, vérifié).

## Decision

1. **Agrégat groupé, une requête par liste servie.** Nouveau membre du port `VoteStore` :
   `countAmong(recipeIds) → ReadonlyMap<recipeId, { up, down }>`, une seule instruction
   `SELECT recipe_id, count(*) FILTER (WHERE value = 1), count(*) FILTER (WHERE value = -1)
FROM recipe_votes WHERE recipe_id IN (…) GROUP BY recipe_id` (index existant
   `recipe_votes_recipe_id_idx`). Aucune lecture si la liste est vide. Une recette absente de la
   carte a 0 vote. Aucune migration.
2. **Le score est une valeur du contrat, pas un calcul du front.** `RecipeSchema` gagne
   `rating`, union discriminée :
   `{ kind: 'new' } | { kind: 'rated'; percent: 0..100; votes: ≥ 5 }`. `votes` sert le
   départage du Top 10 ; `new` ne porte rien (aucun chiffre à afficher, aucun à exploiter).
   La règle (`ratingOf`, seuil, arrondi entier exact) est une fonction pure **côté serveur**
   (`server/feedback/recipe-rating.ts`) : la frontière `src/** n'importe pas server/**` empêche
   le front de la recalculer. La réponse de vote (`VoteTally`) porte le même `rating`, produit par
   la même fonction.
3. **Toute vue de recette passe par le compteur.** `toRecipeView` devient interne ;
   `recipeViews(recipes, viewer, votes)` / `recipeView(recipe, viewer, votes)` font l'unique
   appel à `countAmong`. Le nouveau paramètre obligatoire fait refuser au compilateur toute route
   qui servirait une recette sans score.
4. **Expand → contract sur `match_percentage`.** Le code ne la lit plus (colonnes de lecture
   explicites, sans elle) et ne l'écrit plus (absente des schémas Zod et de `StoredRecipe`) ; les
   insertions reçoivent `DEFAULT 98` de la base. La colonne **reste déclarée** dans
   `server/db/schema.ts` : la retirer ferait générer un `DROP COLUMN` au prochain
   `pnpm db:generate`. Le corps de requête qui porte encore `matchPercentage` est accepté et le
   champ ignoré (objets Zod non stricts, comme tout champ inconnu de l'API).

## Consequences

- Deux requêtes par liste (recettes, agrégat), quelle que soit sa taille ; une fiche, deux
  requêtes. Aucun compteur à réconcilier.
- Rollback Vercel sûr : l'ancien code relit une colonne intacte (anciennes valeurs, 98 pour les
  recettes créées entre-temps — exactement l'ancien comportement).
- Onglet ouvert sur l'**ancien** bundle face à la nouvelle API : `matchPercentage` absent est
  complété à 98 par l'ancien schéma (`.default(98)`), `rating` ignoré ; rien ne casse jusqu'au
  rechargement. Onglet sur le **nouveau** bundle face à l'ancienne API (après rollback) : `rating`
  manque, le catalogue s'affiche « indisponible » jusqu'au rechargement — échec visible, jamais
  un faux chiffre.
- **Migration « contract » future** : en deux temps obligatoires. D'abord un déploiement dont
  `schema.ts` ne déclare plus la colonne (sinon Drizzle insère `default` dans une colonne
  disparue), ensuite seulement la migration `DROP COLUMN`.
- Le catalogue entier (`GET /api/recipes`, non paginé) envoie tous ses identifiants dans un
  `IN (…)` : borné en pratique par le volume familial, à revoir avec la pagination du catalogue.
- Les listes déjà chargées ne se mettent à jour qu'au rechargement, sauf la recette votée dans la
  fiche (remplacée localement par la valeur rendue par le serveur).

## Alternatives considered

- **Colonnes dénormalisées `up_votes` / `down_votes` ou `score` sur `recipes`** : rejetées pour
  les raisons d'ADR-0015 (dérive, contention d'écriture sur la ligne de recette, table existante
  modifiée, migration irréversible) ; inutiles au volume visé.
- **Jointure de l'agrégat dans les lectures du `RecipeStore`** (une seule requête par liste) :
  rejetée. Les neuf méthodes de lecture du store changeraient, le store mémoire devrait connaître
  les votes alors que le `VoteStore` mémoire dépend déjà de lui (cycle), et `StoredRecipe`
  porterait une donnée qui n'est pas de la recette.
- **Vue SQL `recipe_scores`** : rejetée. Migration pour un gain nul, et le store mémoire n'a pas
  d'équivalent.
- **Exposer `up` / `down` et calculer le pourcentage dans le front** : rejetée (CA3 ; une règle
  métier dupliquée à chaque client, le seuil modifiable côté navigateur).
- **`score: number | null`** : rejetée. `null` ne dit pas pourquoi (seuil ou erreur), et le Top 10
  a besoin du nombre de votes ; l'union rend l'état « pourcentage sous le seuil » non
  représentable (`votes ≥ 5` au schéma).
- **Refuser `matchPercentage` en entrée (400, objet strict)** : rejetée par défaut. Les onglets
  ouverts sur l'ancien bundle pendant le déploiement échoueraient à l'enregistrement pour un champ
  désormais sans effet ; le champ est ignoré, jamais stocké, et le test le prouve.
- **Retirer la colonne du schéma Drizzle dès maintenant** : rejetée, cf. décision 4.
