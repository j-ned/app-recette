# 017 — Score « Recommandé » calculé depuis les votes

## Description

### Contexte

Chaque recette affiche un pourcentage, sous deux formes :

- « {n}% Recommandé » dans la bannière et dans la fiche ;
- « {n}% Match » dans les carrousels, les recettes similaires et le catalogue.

Ce chiffre ne mesure rien. Il vient du champ `matchPercentage` :

- le schéma Zod `RecipeContentSchema` le remplit par défaut à 98 ;
- la colonne Postgres `recipes.match_percentage` a aussi `DEFAULT 98` ;
- le formulaire de création ne le saisit pas, donc toute recette publiée affiche « 98% » sans le
  moindre avis ;
- les recettes de démonstration portent des valeurs figées entre 94 et 99.

Le « Top 10 des recettes aujourd'hui » trie sur ce champ (`CatalogFacade.top10`) : son ordre est
donc arbitraire.

Depuis la spec 012, les lecteurs votent pouce haut / pouce bas (table des votes, `VoteStore.tally`
→ `{ up, down, mine }`). Ces votes n'alimentent pas le pourcentage : la spec 012 avait explicitement
laissé ce remplacement hors périmètre.

Le chiffre est repris tel quel dans la communication publique (vidéos TikTok). Un faux score
affiché sur le site et dans les publicités est un risque de pratique commerciale trompeuse.

### Décisions de l'utilisateur (2026-12-01)

- **Source** : le score est calculé à partir des votes de la recette :
  `round(100 × up / (up + down))`.
- **Seuil** : sous **5 votes** (`up + down < 5`), aucun pourcentage n'est affiché ; un badge
  « Nouveau » le remplace.
- **Top 10** : d'abord les recettes qui ont un score, triées par score décroissant puis par nombre
  de votes décroissant ; ensuite les recettes « Nouveau », de la plus récente à la plus ancienne.
  _Remplacé le 2026-12-11 par la spec 022 : les « Nouveau » n'entrent plus au Top._
- **Ancien champ** : expand → contract.
  - Cette spec arrête toute lecture et toute écriture de `matchPercentage` et de
    `match_percentage` côté applicatif.
  - La colonne reste en base pour que le code déjà déployé (rollback Vercel) continue de
    fonctionner.
  - Sa suppression est une migration ultérieure, hors de cette spec, une fois le nouveau code en
    production.
- Les valeurs figées des recettes de démonstration (94 à 99) disparaissent de l'affichage avec le
  reste.

### Critères d'acceptation

- **CA1 — Score réel** : une recette qui a au moins 5 votes affiche
  `round(100 × up / (up + down))` %. Exemples : 4 pour et 1 contre affichent « 80% » ; 5 pour
  et 0 contre affichent « 100% » ; 0 pour et 5 contre affichent « 0% ».
- **CA2 — Nouveau** : une recette qui a moins de 5 votes, y compris 0, n'affiche aucun
  pourcentage mais un badge « Nouveau ». La règle vaut à tous les emplacements :
  - bannière ;
  - fiche ;
  - carrousels ;
  - recettes similaires ;
  - résultats du catalogue.
- **CA3 — Partout le même chiffre** : pour une même recette, le pourcentage (ou « Nouveau ») est
  identique à tous ces emplacements. Le serveur le calcule ; le front ne le recalcule pas à partir
  d'autre chose.
- **CA4 — Top 10** : le Top 10 suit l'ordre décidé ci-dessus. À égalité de score et de nombre de
  votes, l'ordre est stable et déterministe.
- **CA5 — Fraîcheur** : après un vote dans la fiche, le pourcentage affiché dans la fiche reflète
  le nouveau décompte, y compris quand le vote fait franchir le seuil des 5 votes dans un sens ou
  dans l'autre. Les listes du catalogue n'ont pas besoin de se mettre à jour en direct ; elles le
  sont au prochain chargement.
- **CA6 — Performance** : les listes de recettes obtiennent leur score sans une requête par
  recette (pas de N+1). Le décompte est agrégé en une requête par liste servie.
- **CA7 — Plus de 98 par défaut** :
  - aucun chemin (création, import, copie, seed, schéma Zod) n'attribue ni n'expose plus de
    pourcentage par défaut ;
  - le contrat d'API n'accepte plus `matchPercentage` en entrée ;
  - en sortie, il expose le score calculé à la place (forme laissée au plan technique).
- **CA8 — Migration sûre** : aucune migration de cette spec ne supprime ni ne renomme
  `match_percentage`. Si une migration est nécessaire (index, vue), elle est rejouable en avant et
  testée sur PGlite / une branche Neon jetable, jamais directement sur la production.
- **CA9 — Accessibilité** : le badge « Nouveau » et le pourcentage ont un texte lisible par les
  lecteurs d'écran (« Recommandé à 80 % », « Nouvelle recette, pas encore assez de votes »).
  axe ne relève aucune violation sur les composants touchés.
- **CA10 — Non-régression** : les votes de la fiche, le catalogue, les filtres (spec 010) et les
  recettes de groupe (spec 014) fonctionnent comme avant ; seule la valeur affichée change.

### Hors périmètre

- Suppression de la colonne `match_percentage` (migration « contract » ultérieure).
- Score bayésien, pondération temporelle, « tendances du jour » réellement journalières.
- Mise à jour en direct des listes après un vote ailleurs que dans la fiche ouverte.
- Votes sur les commentaires.

## Plan technique

Décision structurante : cf. ADR-0023
(`docs/adr/0023-score-de-recommandation-agrege-par-liste-colonne-gelee.md`, statut « accepté »).
S'appuie sur ADR-0015 (votes, compteurs calculés à la lecture, jamais stockés), ADR-0017 (portée de
lecture filtrée dans les stores) et ADR-0019 (audience portée par la recette).

Vérifié dans le code : Drizzle émet `default` pour toute colonne déclarée absente d'un `INSERT`
(`node_modules/drizzle-orm/pg-core/dialect.js`) ; index `recipe_votes_recipe_id_idx` présent
(`server/db/schema.ts`) ; `toRecipeView` appelé depuis `app.ts` (4 sites), `moderation-routes.ts`
(2), `visibility-routes.ts` (2), `message-routes.ts`, `group-routes.ts`, `account-routes.ts`,
`recipe-copy-routes.ts` ; toutes ces routes reçoivent `...deps`, qui porte déjà `votes`.

**Écarts relevés dans la `## Description`** :

- CA7 « n'accepte plus `matchPercentage` en entrée » est tenu au sens **ignoré, jamais stocké** :
  les objets Zod de l'API sont non stricts, un champ inconnu est retiré à la validation. Un refus
  400 casserait l'enregistrement depuis un onglet ouvert sur l'ancien bundle pendant le déploiement
  (ADR-0023, alternatives). Décision utilisateur, § 10, point 1.
- **CA10 amendé par décision utilisateur (2026-12-01, § 10, point 2)** : « seule la valeur change »
  ne vaut plus pour le libellé. « {n}% Match » disparaît : les cinq emplacements affichent
  « {n}% Recommandé » (ou « Nouveau » sous le seuil). Le reste de CA10 (votes, catalogue,
  filtres, recettes de groupe inchangés) tient.
- CA9 : le nom accessible **reprend le texte visible** (critère 2.5.3, étiquette dans le nom) au
  lieu des formulations d'exemple de la Description : `rated` est lu « 80% Recommandé » ; `new`
  est lu « Nouveau, pas encore assez de votes » (texte visible + complément `sr-only`). Le sens
  exigé par CA9 est conservé, la formulation exacte non.
- CA5 : la fiche lit `RecipeService.selectedRecipe()`. Après un vote confirmé, la recette est
  remplacée localement (catalogue chargé **et** fiche) par le `rating` rendu par le serveur ; les
  listes affichées reflètent donc aussi le nouveau score, ce que CA5 permet sans l'exiger. Le score
  n'est **pas** réappliqué à l'ouverture de la fiche (lecture des votes) : la fiche et les listes
  montreraient sinon deux chiffres différents pour la même recette (CA3).

### 1. Architecture

```
Lecture d'une liste (GET /api/recipes, page de groupe, mes recettes, messages)
  route ── RecipeStore.<lecture>(scope) ─────────────── 1 requête (inchangée, sans match_percentage)
        └─ recipeViews(recettes, viewer, votes)
              └─ VoteStore.countAmong(ids) ──────────── 1 requête GROUP BY recipe_id (0 si liste vide)
              └─ ratingOf({ up, down }) par recette ─── pur, serveur
        → Recipe[] avec rating: { kind: 'new' } | { kind: 'rated', percent, votes }

Vote (POST|DELETE /api/recipes/:id/vote, GET …/votes)
  VoteStore.cast/retract/tally ── StoredVoteTally { up, down, mine }
        └─ tallyView(stored) = { …stored, rating: ratingOf(stored) } → VoteTally

Front
  HttpRecipeGateway ── RecipeSchema (rating requis) ── RecipeService.recipes / selectedRecipe
     ├─ CatalogFacade.top10 = topRecipes(visibleRecipes, 10)          (pur, domain)
     └─ <app-rating-badge [rating]> × 5 emplacements                  (ratingLabel pur)
  RecipeVotesFacade.vote() ── tally confirmé ── RecipeService.applyRating(id, rating)
                                                  ├─ catalogue chargé : recette remplacée
                                                  └─ selectedRecipe : remplacée → fiche à jour
```

- **Score côté serveur uniquement.** `ratingOf` vit dans `server/feedback/recipe-rating.ts` ; la
  frontière `src/** n'importe pas server/**` rend le recalcul côté front impossible (CA3). Le
  front ne fait que lire `rating` et trier dessus.
- **Une seule porte de sortie des recettes.** `toRecipeView` cesse d'être exporté ;
  `recipeViews` / `recipeView` prennent un `VoteCounter` obligatoire : toute route qui servirait
  une recette sans score ne compile plus (contrainte structurelle → type, pas de garde runtime).
- **Aucune migration.** L'agrégat s'appuie sur l'index existant ; la colonne `match_percentage`
  reste déclarée dans `schema.ts` (la retirer ferait générer un `DROP COLUMN`), mais n'est plus ni
  sélectionnée ni écrite (CA7, CA8).
- **Landmarks** : aucun landmark ajouté ni déplacé. **Presenter** : sans objet — le badge est
  purement présentationnel, sa seule dérivation (`ratingLabel`) est une fonction pure ; le tri du
  Top 10 est une fonction pure de domaine consommée par la facade existante.

### 2. Fichiers à créer / modifier

T1 — score servi et affiché dans les résultats du catalogue :

| Fichier                                                                                                                                                                                                                                            | Action   | Rôle                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/models/recipe-rating.model.ts`                                                                                                                                                                                                       | créer    | `RATING_MIN_VOTES = 5`, `RecipeRatingSchema` (union discriminée, § 3), `type RecipeRating`.                                                                                                        |
| `src/app/core/models/recipe.model.ts`                                                                                                                                                                                                              | modifier | `RecipeSchema` gagne `rating: RecipeRatingSchema` (vue seulement ; ni `RecipeContentSchema` ni `StoredRecipe`).                                                                                    |
| `src/app/core/models/recipe-vote.model.ts`                                                                                                                                                                                                         | modifier | `VoteCountsSchema` `{ up, down }` exporté ; `VoteTallySchema` = compteurs + `mine` + `rating`.                                                                                                     |
| `server/feedback/recipe-rating.ts`                                                                                                                                                                                                                 | créer    | `ratingOf(counts): RecipeRating` (pur, arrondi entier exact § 3) ; `NO_VOTES`.                                                                                                                     |
| `server/feedback/vote-store.ts`                                                                                                                                                                                                                    | modifier | `StoredVoteTallySchema` / `StoredVoteTally` `{ up, down, mine }` (ce que `tally` rendait) ; port `countAmong(recipeIds): Promise<ReadonlyMap<string, VoteCounts>>` ; mémoire.                      |
| `server/db/drizzle-vote-store.ts`                                                                                                                                                                                                                  | modifier | `countAmong` : une instruction `GROUP BY recipe_id`, `inArray` sur les ids dédoublonnés, retour immédiat sur liste vide ; `tally` parse `StoredVoteTallySchema`.                                   |
| `server/recipes/recipe-view.ts`                                                                                                                                                                                                                    | modifier | `type VoteCounter = Pick<VoteStore, 'countAmong'>` ; `recipeViews(recipes, viewer, votes)` (un seul `countAmong`) et `recipeView(recipe, viewer, votes)` ; `toRecipeView` interne, prend `rating`. |
| `server/app.ts`, `server/moderation/moderation-routes.ts`, `server/recipes/visibility-routes.ts`, `server/recipes/recipe-copy-routes.ts`, `server/messages/message-routes.ts`, `server/groups/group-routes.ts`, `server/account/account-routes.ts` | modifier | Deps gagnent `votes: VoteCounter` (déjà présent dans `deps`) ; chaque `toRecipeView` → `recipeView`/`recipeViews`. Le filtre `matchesQuery` du catalogue s'applique **avant** l'agrégat.           |
| `server/feedback/feedback-routes.ts`                                                                                                                                                                                                               | modifier | Les trois réponses de décompte passent par `tallyView` (même `ratingOf`).                                                                                                                          |
| `src/app/shared/ui/rating-label.ts`                                                                                                                                                                                                                | créer    | `ratingLabel(rating): RatingLabel` pur (précédent `visibility-label.ts`) ; un seul libellé « Recommandé ».                                                                                         |
| `src/app/shared/ui/rating-badge.ts`                                                                                                                                                                                                                | créer    | `app-rating-badge` : input `rating` ; texte visible lu tel quel, complément `sr-only` pour `new` seulement (précédent `visibility-badge.ts`).                                                      |
| `src/app/features/recipes/ui/catalog-results.ts`                                                                                                                                                                                                   | modifier | `{{ recipe.matchPercentage }}% Match` → `<app-rating-badge [rating]="recipe.rating" />` (« Recommandé », § 10).                                                                                    |
| `src/app/features/recipes/testing/recipe.builder.ts`                                                                                                                                                                                               | modifier | `aRecipe` : `rating: { kind: 'new' }` par défaut ; `aRatedRecipe(percent, votes, overrides)` pour les tests.                                                                                       |
| `src/app/features/recipe-feedback/testing/feedback-http.ts`                                                                                                                                                                                        | modifier | `aTally` : `rating: { kind: 'new' }` par défaut (le builder ne calcule rien : le test fixe la valeur servie).                                                                                      |
| `server/vote-store.spec.ts`, `server/feedback/recipe-rating.spec.ts`, specs de routes, `src/app/shared/ui/rating-label.spec.ts`, `rating-badge.spec.ts`, `catalog-page.spec.ts`                                                                    | (qa)     | § 8, T1.                                                                                                                                                                                           |

T2 — même score aux quatre autres emplacements :

| Fichier                                                         | Action   | Rôle                                                  |
| --------------------------------------------------------------- | -------- | ----------------------------------------------------- |
| `src/app/components/hero-banner/hero-banner.ts`                 | modifier | Badge.                                                |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts` | modifier | Badge (ligne 158 seulement).                          |
| `src/app/components/row-slider/row-slider.ts`                   | modifier | Badge ; « Match » remplacé par « Recommandé » (§ 10). |
| `src/app/features/recipes/ui/similar-recipes.ts`                | modifier | Badge ; « Match » remplacé par « Recommandé » (§ 10). |

T3 — ordre du Top 10 :

| Fichier                                           | Action        | Rôle                                                                                            |
| ------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------- |
| `src/app/features/recipes/domain/top-recipes.ts`  | créer         | `topRecipes(recipes, size): readonly Recipe[]` et comparateur `byTopRank` (pur, § 4).           |
| `src/app/features/recipes/catalog.facade.ts`      | modifier      | `top10 = computed(() => topRecipes(this.visibleRecipes(), TOP_SIZE))`.                          |
| `src/app/features/recipes/catalog.facade.spec.ts` | modifier (qa) | Le test « Top 10 par affinité » change de contrat (ordre par score) : **réécrit**, pas relâché. |

T4 — fraîcheur de la fiche après un vote :

| Fichier                                                   | Action   | Rôle                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/services/recipe.service.ts`                 | modifier | `applyRating(recipeId, rating)` : remplace `rating` de la recette dans le catalogue chargé et dans `selectedRecipe` (même forme que `replaceRecipe`).                                                                                                                |
| `src/app/features/recipe-feedback/recipe-votes.facade.ts` | modifier | Injecte `RecipeService` (précédent `ModerationFacade`, `RecipeVisibilityFacade`) ; après un décompte **confirmé**, même si une autre recette est ouverte (§ 10 point 3) : `applyRating(recipeId, confirmed.rating)`. Rien sur l'échec, rien sur la lecture initiale. |
| `src/app/features/recipe-feedback/domain/vote-tally.ts`   | modifier | `withVote` conserve `rating` tel quel (`...tally`) : l'optimisme ne recalcule jamais le score.                                                                                                                                                                       |

T5 — fin de `matchPercentage` :

| Fichier                                                                                                                                           | Action        | Rôle                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/models/recipe.model.ts`                                                                                                             | modifier      | Retrait de `MatchPercentageSchema`, du champ dans `RecipeFieldsSchema`, du `.default(98)` de `RecipeContentSchema`, de l'`omit`/`extend` de `CreateRecipeSchema` (donc aussi de `UpdateRecipeSchema`).                                                |
| `server/db/drizzle-store.ts`                                                                                                                      | modifier      | `selectRecipes` sélectionne des colonnes explicites **sans** `matchPercentage` (constante de module `recipeReadColumns` dérivée de `getTableColumns(recipes)`) ; `toRow` n'écrit plus le champ (disparu de `StoredRecipe`).                           |
| `server/db/schema.ts`                                                                                                                             | modifier      | **Colonne conservée** ; une ligne de commentaire WHY (ne pas la retirer sans la migration en deux temps d'ADR-0023 — sans numéro d'ADR, cf. politique commentaires : « colonne gelée, plus lue ni écrite : la retirer d'ici génère sa suppression »). |
| `src/app/core/data/initial-recipes.ts`                                                                                                            | modifier      | Retrait des neuf valeurs 94-99.                                                                                                                                                                                                                       |
| `src/app/features/recipes/testing/recipe.builder.ts`, `src/app/features/recipes/testing/profile-catalogue.ts`, `server/testing/recipe-builder.ts` | modifier      | Retrait de `matchPercentage`.                                                                                                                                                                                                                         |
| `server/app.spec.ts`, `server/store.spec.ts`, `server/recipes/recipe-copy.spec.ts`, `server/recipes/recipe-copy-routes.spec.ts`                   | modifier (qa) | Les fixtures `matchPercentage: 87/98` deviennent les cas « champ envoyé, ignoré » (§ 8, T5).                                                                                                                                                          |
| `docs/adr/0023-…`                                                                                                                                 | créé          | Décision et alternatives.                                                                                                                                                                                                                             |

Non touchés : migrations (aucune), `server/db/migrations.spec.ts` (sa table historique reste
exacte), `server/db/seed-data.ts` (passe par `toRow`), `api/_bundle/**` (artefact de build).

### 3. Modèles de données

Immutabilité stricte (profil) : schémas `.readonly()`, types dérivés par `z.infer`.

```ts
// src/app/core/models/recipe-rating.model.ts
export const RATING_MIN_VOTES = 5;
export const RecipeRatingSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new') }).readonly(),
  z
    .object({
      kind: z.literal('rated'),
      percent: z.number().int().min(0).max(100),
      votes: z.number().int().min(RATING_MIN_VOTES),
    })
    .readonly(),
]);
export type RecipeRating = z.infer<typeof RecipeRatingSchema>;
```

- `new` ne porte ni pourcentage ni compte : rien à afficher, rien à trier hors date. `rated`
  avec `votes < 5` est non représentable (schéma). Exemple de sortie : 4 pour / 1 contre →
  `{ kind: 'rated', percent: 80, votes: 5 }`.
- **Arrondi** : `round(100 × up / total)` au demi supérieur, calculé en entiers pour éviter tout
  doute flottant : `percent = Math.floor((200 × up + total) / (2 × total))`. Vérifié à la main :
  (4, 5) → ⌊805/10⌋ = 80 ; (5, 5) → ⌊1005/10⌋ = 100 ; (0, 5) → ⌊5/10⌋ = 0 ;
  (1, 8) → ⌊208/16⌋ = 13 (12,5 arrondi au-dessus) ; (2, 3) hors seuil ; (1, 6) → ⌊206/12⌋ = 17.
  `qa` épingle ces cas (§ 8) — la formule ne s'affirme pas, elle se teste.
- `VoteCountsSchema = z.object({ up: VoteCount, down: VoteCount }).readonly()` (exporté, réutilisé
  par le serveur) ; `VoteTallySchema = VoteCountsSchema.extend({ mine, rating }).readonly()`.
- Serveur : `StoredVoteTally` (`{ up, down, mine }`) est ce que le store rend ; `rating` n'est
  ajouté qu'à la sortie (`tallyView`). `countAmong` rend `ReadonlyMap<string, VoteCounts>` ; une
  recette absente vaut `NO_VOTES` (`{ up: 0, down: 0 }`).
- `RecipeSchema` = contenu + droits + `rating`. `RecipeContentSchema`, `StoredRecipeSchema`,
  `CreateRecipeSchema`, `UpdateRecipeSchema` ne portent **pas** `rating` (il ne se stocke ni ne
  s'écrit) ; après T5, ils ne portent plus `matchPercentage`. Un corps qui l'envoie le voit retiré
  par Zod.
- `RatingLabel = Readonly<{ kind: RecipeRating['kind']; text: string; hint: string | null }>` ;
  `rated` → `text: '${percent}% Recommandé'`, `hint: null` ; `new` → `text: 'Nouveau'`,
  `hint: 'pas encore assez de votes'`. Nom accessible = `text` (+ `, ${hint}` lu seulement) : il
  commence toujours par le texte visible. Un seul libellé, aucun paramètre de formulation.

### 4. API, réactivité et comportements

- **Contrat de sortie** : toute réponse `Recipe` (liste, fiche, création 201, mise à jour, copie,
  publication, réservation, page de groupe, mes recettes, recettes citées dans les messages,
  modération) porte `rating`. Une recette créée ou copiée : `{ kind: 'new' }`. `VoteTally`
  (`GET …/votes`, `POST …/vote`, `DELETE …/vote`) porte `rating` du décompte rendu.
- **Agrégat** : `recipeViews` appelle `countAmong` **une** fois par réponse, sur les seules
  recettes servies (après filtre `q`/`category`, après pagination). Liste vide : aucune requête.
  Ids dédoublonnés.
- **Top 10** (`byTopRank`) : `rated` avant `new` ; entre `rated` : `percent` décroissant, puis
  `votes` décroissant, puis `createdAt` décroissant, puis `id` décroissant ; entre `new` :
  `createdAt` décroissant, puis `id` décroissant (même départage que `listOwnedBy` côté serveur).
  `createdAt` comparé par `Date.parse` ; une date illisible (`NaN`, le schéma tolère
  `z.string()`) passe après toute date valide. Tri sur une copie, jamais en place (immutabilité).
  Ordre total ⇒ déterministe indépendamment de l'ordre d'entrée (CA4).
- **Fraîcheur (CA5)** : `RecipeVotesFacade.vote()` — `withVote` optimiste (compteurs seulement,
  `rating` inchangé) ; à la confirmation : `recipes.applyRating(recipeId, confirmed.rating)`
  toujours (ciblé par identifiant, § 10 point 3), puis, si `this.recipeId() === recipeId`,
  `current.set(confirmed)`. Échec :
  rollback du décompte seul, `RecipeService` intouché. Franchissement du seuil dans les deux sens
  couvert par construction (le serveur rend `new` ou `rated`).
- **Réactivité** : aucun nouveau `resource`, aucun `effect`. `top10` reste un `computed` ;
  `applyRating` est une commande impérative sur le `rxResource` existant (`catalogue.update`) et
  le signal `selectedRecipeSignal`.

### 5. État partagé & coordination

- Aucun nouveau store ni facade. `RecipeService` (existant, root) gagne une commande
  `applyRating` ; ses signals restent exposés en lecture seule.
- `RecipeVotesFacade` (instance-scopée à la fiche) consomme `RecipeService` comme le font déjà
  `ModerationFacade` et `RecipeVisibilityFacade` (précédent de propagation par `replaceRecipe`).
- Port serveur : `VoteStore.countAmong` ; les routes ne voient que `VoteCounter`
  (`Pick<VoteStore, 'countAmong'>`, moindre privilège). Gateway front inchangé
  (`HttpRecipeGateway`, `HttpVotesGateway` : le schéma partagé suffit).

### 6. Sécurité, concurrence, rendu

- `countAmong` n'a pas de portée : il ne reçoit que des ids déjà filtrés par la portée du lecteur
  (store de recettes). Il ne révèle rien de plus que `GET …/votes`, déjà public pour une recette
  lisible. `new` ne divulgue pas le nombre de votes sous le seuil.
- Requête paramétrée (`inArray`), aucun SQL concaténé. Les compteurs `count(*)` (bigint rendu en
  chaîne par le pilote) passent par `.mapWith(Number)` comme dans `tally`, puis Zod.
- Concurrence : un vote pendant la lecture d'une liste est vu ou non (lecture d'instantané) ; sans
  conséquence. Aucune écriture nouvelle.
- Cache : `GET /api/recipes` et la fiche sont déjà `no-store` ; rien à changer.
- A11y (CA9) : le texte visible **est** lu (aucun `aria-hidden`) ; seul le complément de `new`
  (`, pas encore assez de votes`) est en `sr-only`, après le texte visible. Dans les cartes
  `role="button"` (catalogue, similaires), le nom accessible contient donc le texte visible du
  badge : critère 2.5.3 (étiquette dans le nom) tenu, plus d'écart à arbitrer. Couleurs : `text-green-400` existant pour le pourcentage ; style du badge « Nouveau » repris de
  `visibility-badge` (`bg-zinc-800 text-zinc-200`). Aucun ratio n'est affirmé ici : la revue UI le
  calcule.

### 7. Bibliothèques

Aucune dépendance ajoutée. Réutilisés : `getTableColumns`, `inArray`, `count(*) FILTER` (modèle
de `tally`), `toKeysetPage`, `visibility-label`/`visibility-badge` (couple fonction pure +
composant), `replaceRecipe` (forme d'`applyRating`), harnais PGlite qui enregistre les
instructions (`statements`, `server/testing/group-audience.ts`), `axe-core` (précédent
`avatar.spec.ts`).

### 8. Stratégie de test (contrat pour `qa`)

**T1** :

- `server/feedback/recipe-rating.spec.ts` (pur, carve-out serveur) : `it.each` sur (0, 0) `new`,
  (4, 0) `new`, (2, 2) `new`, (4, 1) 80/5, (5, 0) 100/5, (0, 5) 0/5, (1, 7) 13/8, (1, 5) 17/6,
  (2, 4) 33/6, (99, 1) 99/100 ; frontière exacte : 4 votes `new`, 5 votes `rated`.
- Contrat `countAmong` (`server/vote-store.spec.ts`, mémoire + PGlite) : liste vide → carte vide ;
  id inconnu ou sans vote → absent ; comptes par recette exacts après `cast`/changement/`retract` ;
  doublons d'ids sans effet ; votes d'autres recettes non comptés.
- **N+1 (CA6)** : harnais PGlite à instructions enregistrées ; `GET /api/recipes` avec ≥ 3
  recettes votées → **exactement une** instruction lisant `recipe_votes` ; idem page de groupe ;
  liste vide (filtre `q` sans résultat) → zéro.
- Routes (`app.request()`) : `GET /api/recipes` et `GET /api/recipes/:id` rendent `rating` exact
  (une recette à 4/1 → 80, une à 3 votes → `new`) ; `POST /api/recipes` → `new` ; `GET …/votes`
  et `POST …/vote` rendent `rating` (franchissement 4 → 5 votes : `new` → `rated`). Au moins une
  route secondaire (page de groupe) pour prouver le câblage.
- Front : `rating-label.spec.ts` (textes exacts § 3, `rated` et `new`) ; `rating-badge.spec.ts`
  (nom accessible = « 80% Recommandé » pour `rated`, « Nouveau, pas encore assez de votes » pour
  `new`, qui commence par le texte visible ; aucun texte visible masqué aux AT ; axe sans
  violation) ; `catalog-page.spec.ts` : résultat « 80% Recommandé » / « Nouveau » selon `rating`
  servi, et **aucun** « Match » dans la page.
- `http-recipe.gateway.spec.ts` : réponse sans `rating` → erreur de validation (contrat requis).
- **RED** : `rating` n'existe nulle part.

**T2** : un test par emplacement (bannière, fiche, carrousel, similaires) : `rated` →
« 80% Recommandé » (carrousel et similaires compris, plus de « Match ») ; `new` → « Nouveau » sans aucun `%` dans le texte de l'élément ; axe sans violation
sur les composants touchés. CA3 : une même recette rendue dans le carrousel et la fiche → même
texte lu. **RED** : ces composants lisent `matchPercentage`.

**T3** : `top-recipes.spec.ts` (pur, carve-out domaine) : `rated` avant `new` ; score puis votes
puis date puis id ; `new` par date décroissante ; borne à `size` ; même résultat pour toute
permutation de l'entrée (quelques permutations fixées — property-based `off` au profil) ; entrée
non mutée ; date illisible en dernier. `catalog.facade.spec.ts` : test existant **réécrit**
(contrat changé : il épinglait l'ordre par `matchPercentage`). **RED** : l'ordre actuel ignore
`rating`.

**T4** : `recipe-feedback.spec.ts` / `recipe-detail-modal` (HTTP mocké, frontière réseau) : fiche
ouverte sur une recette `new` à 4 votes ; vote pour → réponse `rated` 80 → la fiche affiche
« 80% Recommandé » ; retrait → réponse `new` → « Nouveau » ; échec du vote → score inchangé ;
réponse arrivée après changement de recette → score appliqué à la recette votée dans le catalogue,
jamais à la recette ouverte (§ 10 point 3). `vote-tally.spec.ts` : `withVote`
conserve `rating`. **RED** : la fiche ne bouge pas.

**T5** :

- `POST /api/recipes` avec `matchPercentage: 87` → 201, réponse sans `matchPercentage`, `rating`
  `new` ; `PUT` avec `matchPercentage` → champ ignoré ; copie d'une recette → ni champ ni score
  hérité.
- Store PGlite (`server/store.spec.ts`) : **la colonne n'est plus lue** — après
  `ALTER TABLE recipes DROP COLUMN match_percentage` dans le test, `getAll`, `getById`,
  `pageInGroup`, `listVisibleAmong`, `listOwnedBy`, `listHidden` réussissent (prouve que la future
  migration « contract » ne casse aucune lecture). Les **insertions** de ce code émettent encore
  `default` pour la colonne déclarée : ne pas les tester après le `DROP` (ADR-0023,
  conséquences).
- Insertion par le code neuf → la ligne porte 98 en base (compatibilité de l'ancien code
  conservée, CA8) ; `pnpm db:generate` ne produit **aucune** migration (vérification manuelle,
  sortie collée au journal).
- Grep de garde dans la revue : `matchPercentage|match_percentage` ne subsiste que dans
  `server/db/schema.ts`, les migrations et `migrations.spec.ts`.
- **RED** : le schéma accepte et sert encore le champ.

**Hors suite (toutes tranches)** : `pnpm check` ; vérification visuelle des cinq emplacements à
375 × 667.

### Tranches

- **Tranche 1 — le score réel s'affiche dans les résultats du catalogue** : modèle `rating`,
  `ratingOf`, `countAmong` (mémoire + Drizzle), `recipeView(s)` dans toutes les routes,
  `tallyView`, badge + `ratingLabel`, résultats du catalogue. **Fin** : CA1, CA6, CA9 (badge) ;
  CA2/CA3 pour le catalogue.
- **Tranche 2 — même score aux quatre autres emplacements** : bannière, fiche, carrousels,
  similaires. **Fin** : CA2, CA3, CA9.
- **Tranche 3 — ordre du Top 10** : `topRecipes`, `CatalogFacade.top10`. **Fin** : CA4.
- **Tranche 4 — la fiche se met à jour après un vote** : `applyRating`, `RecipeVotesFacade`,
  `withVote`. **Fin** : CA5.
- **Tranche 5 — plus de 98 nulle part** : retrait de `matchPercentage` des schémas, des lectures
  et écritures du store, des données de démonstration et des builders ; colonne gelée. **Fin** :
  CA7, CA8, CA10 (suite complète verte).

Ordre imposé : T3 et T1/T2 retirent les derniers lecteurs de `matchPercentage` avant que T5 le
supprime ; T5 ne compile qu'après eux. Chaque tranche est verte sans les suivantes
(`matchPercentage` reste servi, inutilisé, jusqu'à T5).

### 9. Risques & retour arrière

- **Rollback Vercel** : sûr pour les données — la colonne est intacte, l'ancien code relit ses
  valeurs (98 pour les recettes créées entre-temps, comme avant). Un onglet sur le nouveau bundle
  face à l'ancienne API affiche le catalogue « indisponible » jusqu'au rechargement (échec visible,
  jamais un faux chiffre). **Aucune migration** : rien d'irréversible dans cette spec.
- **Migration « contract » future** : deux temps obligatoires (retirer la colonne de `schema.ts`
  et déployer, **puis** `DROP COLUMN`), sinon les insertions du code déployé échouent (Drizzle
  émet `default`). Écrit dans ADR-0023 et dans le commentaire de `schema.ts`.
- **Calibration** : seuil plat de 5 votes et pourcentage brut. Hypothèses couplées à valider :
  (a) au volume familial, la quasi-totalité des recettes affichera « Nouveau » au lancement — la
  bannière et le Top 10 seront dominés par l'ordre de date ; (b) 5 votes à 100 % passent devant 50
  votes à 98 % (pas de pondération, hors périmètre) ; (c) le pourcentage déjà diffusé dans les
  vidéos publiées ne correspond plus au site. Le catalogue non paginé envoie tous ses ids dans un
  `IN (…)` (borné par le volume ; à revoir avec la pagination).

### 10. Décisions sur les questions ouvertes

1. **`matchPercentage` en entrée — décision utilisateur du 2026-12-01** : **ignoré** (retiré par
   Zod, jamais stocké), pas de 400. Validé tel que proposé (ADR-0023, décision 4).
2. **Libellé — décision utilisateur du 2026-12-01** : **« Recommandé » partout**. Carrousels,
   recettes similaires et résultats du catalogue affichent « {n}% Recommandé » (« Nouveau » sous
   le seuil), plus jamais « Match ». Amende CA10 sur ce seul point (changement de libellé assumé
   par l'utilisateur). Conséquences dans le plan : la variante `wording` du badge disparaît
   (`ratingLabel(rating)`, `<app-rating-badge [rating]>`), le nom accessible reprend le texte
   visible (§ 6, 2.5.3 tenu), tests ajustés (§ 8).
3. **Vote puis autre recette ouverte avant la réponse — décision utilisateur du 2026-12-03** :
   le score confirmé est appliqué à la recette votée dans le catalogue, même si la fiche montre
   une autre recette. `applyRating` passe avant la garde `recipeId()` ; la recette ouverte n'est
   pas touchée. Amende le § 4 (« aucune application »), sur recommandation de la revue. Test :
   `recipe-detail-modal.spec.ts`, « donne le score du vote à la recette votée dans le catalogue,
   pas à celle ouverte entre-temps » (garde existante renforcée : catalogue entier en égalité
   exacte), vu rouge le 2026-12-03 (1 failed / 48, `new` au lieu de `rated` 80/5) avant le code.

## Plan de test

### Tranche 1 — le score réel s'affiche dans les résultats du catalogue

**Calcul** — `server/feedback/recipe-rating.spec.ts` (pur, 16 tests) :

- `rend « nouvelle » sous 5 votes` (`it.each`) — (0, 0), (4, 0), (2, 2), (0, 4), (3, 1) →
  `{ kind: 'new' }`.
- `rend $percent % sur $votes votes, arrondi à l'entier le plus proche` (`it.each`) — (4, 1) 80/5,
  (5, 0) 100/5, (0, 5) 0/5, (3, 2) 60/5, (1, 7) 13/8 et (3, 5) 38/8 (demis arrondis au-dessus),
  (1, 5) 17/6, (2, 4) 33/6, (7, 9) 44/16, (99, 1) 99/100 → `{ kind: 'rated', percent, votes }`.
- `bascule au cinquième vote` — (4, 0) `new`, (4, 1) `rated` 80/5.

**Contrat `countAmong`** — `server/vote-store.spec.ts`, bloc « décompte agrégé d'une liste de
recettes » du `describe.each` mémoire + Postgres (5 × 2) :

- `rend une carte vide pour une liste vide` — `new Map()` malgré un vote existant.
- `ne rend que les recettes demandées qui ont au moins un vote` — `[first, second, inconnue]` →
  `Map { first → { up: 1, down: 0 } }`.
- `compte chaque recette après un vote, un changement d'avis et un retrait` — first `{ 1, 1 }`,
  second `{ 0, 1 }`.
- `compte une seule fois une recette demandée plusieurs fois` — `[first × 3]` → une entrée.
- `ne compte pas les votes des recettes qui ne sont pas demandées`.

**Routes et agrégat** — `server/recipes/recipe-rating-routes.spec.ts` (`groupRecipesScene` PGlite,
six votants insérés en base, votes posés par le store Drizzle) :

- `donne au catalogue 80 % sur 5 votes à 4 pour 1 contre, « nouvelle » sous 5 votes` —
  `GET /api/recipes` : les 9 recettes de démonstration `new`, sauf `recette-1` `rated` 80/5
  (`recette-2` à 3 votes reste `new`).
- `donne à la fiche le même score que le catalogue` — `GET /api/recipes/:id` sur les deux.
- `rend une recette tout juste créée sans score` — `POST` 201, `rating` `new`.
- `donne le score aux recettes de la page d'un groupe` — 5 pour → `rated` 100/5, l'autre `new`.
- `lit les votes de tout le catalogue en une seule instruction` — trois recettes votées, une
  seule instruction citant `recipe_votes` pendant le `GET /api/recipes` (CA6).
- `lit les votes de la page d'un groupe en une seule instruction` — idem, trois recettes de groupe.
- `ne lit aucun vote quand la recherche ne trouve aucune recette` — `?q=` sans résultat : `[]`,
  zéro instruction.

**Décomptes** — `server/feedback/votes-routes.spec.ts`, nouveau bloc « score « Recommandé » rendu
avec les compteurs » (store mémoire amorcé de 3 pour 1 contre ; le vote est un `PUT`, pas un
`POST` comme l'écrit le § 8) :

- `rend « nouvelle » à 4 votes, sans pourcentage` ;
- `rend 80 % dès que le cinquième vote est enregistré` — `PUT` → `{ 4, 1, mine: 1, rated 80/5 }` ;
- `rend le même score au visiteur qui lit les compteurs après ce cinquième vote` ;
- `repasse à « nouvelle » quand un retrait ramène la recette à 4 votes`.

**Modèle partagé** :

- `src/app/core/models/recipe-rating.model.spec.ts` (17) — accepte `new`, 80/5, 0/5, 100/1000 ;
  `new` envoyé avec `percent`/`votes` → `{ kind: 'new' }` seul ; refuse 80 % sur 4 votes, 101,
  -1, 80.5, 5.5 votes, `percent` ou `votes` manquant, `percent` en chaîne, sorte inconnue,
  `{ percent: 98 }` sans sorte, `undefined`, `null`.
- `recipe.model.spec.ts` (+3) — `refuse une recette qui ne dit pas son score`, `refuse un score
illisible`, `lit le score d'une recette qui a assez de votes`.
- `recipe-vote.model.spec.ts` (+2) — `refuse un score absent`, `refuse un score illisible`.

**Front** :

- `src/app/shared/ui/rating-label.spec.ts` (6) — `new` → `{ kind: 'new', text: 'Nouveau', hint:
'pas encore assez de votes' }` ; `rated` 80, 0, 100, 13 → `'<n>% Recommandé'`, `hint: null` ; le
  nombre de votes n'apparaît jamais (5 et 500 votes, même libellé).
- `src/app/shared/ui/rating-badge.spec.ts` (7, badge dans un `<button>` hôte, `inputBinding` sur
  un signal) — `rated` 80 : vu et lu « 80% Recommandé », bouton nommé exactement ainsi ; bornes
  0 % et 100 % ; `new` : vu « Nouveau », lu « Nouveau, pas encore assez de votes », bouton nommé
  ainsi ; suit le score quand il passe de `new` à `rated` puis revient ; axe sans violation (×2).
  Aide partagée `src/app/shared/ui/testing/rating-badges.ts` (`shown` sans `.sr-only` ni
  `aria-hidden`, `spoken` sans `aria-hidden`, `readable`) — réutilisable en tranche 2.
- `catalog-page.spec.ts`, bloc « score « Recommandé » dans les résultats » (5, grille ouverte
  par l'onglet « Tendances ») — 80/5 → `{ shown: '80% Recommandé', spoken: '80% Recommandé' }` ;
  `new` → `{ shown: 'Nouveau', spoken: 'Nouveau, pas encore assez de votes' }` ; 0/6 →
  « 0% Recommandé » ; le nom de chaque carte (`role="button"`) contient « titre + texte du
  badge » ; axe sans violation.
- `http-recipe.gateway.spec.ts` (+4) — score servi rendu tel quel ; catalogue rejeté
  (`ZodError`) si une recette arrive sans score, avec 80 % sur 4 votes, ou `{ percent: 98 }`.
- `http-votes.gateway.spec.ts` (+1) — `rejette des compteurs servis sans score`.
- `vote-tally.spec.ts` (+2) — `garde tel quel le score servi, sans le recalculer` (4/1 rated 80
  → vote pour → toujours 80/5 malgré 5/1) ; `laisse « nouvelle » une recette dont le vote
optimiste atteint 5 votes`.

**Écarts au § 8, assumés** :

- `withVote` conserve `rating` dès cette tranche, pas en tranche 4 : `VoteTally.rating` requis rend
  `{ up, down, mine }` non typable, le GREEN T1 doit donc déjà écrire `...tally`. Les 11 cas
  existants de `withVote` attendent désormais `aTally({ up, down, mine: next })` (score `new`
  conservé) ; la tranche 4 n'a plus à le prouver.
- « aucun « Match » dans la page » n'est pas écrit en test négatif : l'égalité exacte du texte vu
  et lu de chaque badge l'implique (anti-archéologie). Les carrousels, qui affichent encore
  « Match », relèvent de la tranche 2.

**Sweep de contrat** (sortie `rating` ajoutée à `VoteTally` et `Recipe`) — `grep` de toute
assertion d'égalité sur un décompte ou une vue de recette, serveur et front :

- Décomptes de route en `toEqual` exact, ré-alignés avec `rating: { kind: 'new' }` (tous sous
  5 votes, rouges tant que le score n'est pas servi) : `votes-routes.spec.ts` (16 tests),
  `compose.spec.ts` (1), `moderation/recipe-hiding.spec.ts` (2 assertions, 4 tests),
  `admin/admin-account-delete.spec.ts` (1).
- Décomptes du store (`VoteStore.tally`, `StoredVoteTally` inchangé) : `vote-store.spec`,
  `group-audience.spec`, `group-recipe-release.spec`, `recipe-visibility-change.spec` — aucun
  changement.
- Vues de recette serveur : uniquement `toMatchObject` ou comparaison à une autre réponse de
  l'API (copie, page de groupe), aucune recette votée — inchangées.
- `recipe.model.spec.ts` : `rating` ajouté à chaque entrée de `RecipeSchema` (sinon les refus
  existants perdraient leur cause) et à la sortie attendue du premier test (contrat de vue
  changé). `recipe-vote.model.spec.ts` : `rating` ajouté aux trois acceptations et aux refus
  existants. `http-votes.gateway.spec.ts` : corps bruts remplacés par `aTally(...)` (score
  compris) en entrée et en attendu.
- Builders : `aRecipe` sert `rating: { kind: 'new' }` par défaut, `aRatedRecipe(percent, votes,
overrides)` ajouté ; `aTally` sert `rating: { kind: 'new' }`. Aucun littéral de recette hors
  builder dans `src/**` (`grep canCopy:`).

**Complément au sweep, après le GREEN** (2026-12-02) : 4 valeurs attendues de décompte de route
avaient échappé au balayage (signalées « rouges hors tranche » au Journal). Ce n'est pas une
adaptation mécanique mais un contrat changé : `VoteTally` porte `rating`, donc
`rating: { kind: 'new' }` est ajouté aux deux décomptes de `account/account-deletion.spec.ts`
(mémoire et Postgres) et aux deux de `recipes/recipe-copy-routes.spec.ts`. Ré-alignement fait par
la session principale, relu par `qa` ; aucune assertion retirée ni relâchée. Serveur : 3264 passed /
3264 total.

Harnais (qa) : `pgliteHarness({ statements })` enregistre les instructions SQL sur demande ;
`groupRecipesScene` expose `statements` (11 suites l'utilisent, inchangées).

**Scaffold inerte, laissé en place pour garder typecheck et lint verts** (à remplacer au GREEN) :

- `src/app/core/models/recipe-rating.model.ts` : `RecipeRatingSchema = z.unknown()` ;
  `RecipeSchema.rating` et `VoteTallySchema.rating` en `.optional()` ; `VoteCountsSchema` /
  `VoteCounts` exportés. Au GREEN : schéma du § 3, `rating` requis, `RATING_MIN_VOTES`.
- `server/feedback/recipe-rating.ts` : `ratingOf` rend toujours `{ kind: 'new' }`.
- `VoteStore.countAmong` déclaré ; mémoire et Drizzle rendent toujours une carte vide.
- `src/app/shared/ui/rating-label.ts` (texte vide), `rating-badge.ts` (gabarit vide, input
  `rating`).
- Rien de servi : ni `recipeView(s)`, ni `tallyView`, ni badge dans `catalog-results.ts`.

**Preuve RED** (2026-12-01 21:16 – 21:20, après `pnpm ng cache clean`) :

- `pnpm typecheck` vert, `pnpm lint` vert. `prettier --check` vert sur tous les fichiers touchés ;
  `pnpm format:check` ne signale que `recetteflix-posts/*.md`, dossier local exclu par
  `.git/info/exclude`, hors dépôt et préexistant.
- `pnpm test` (front) : **52 failed / 3063 total** — uniquement des `AssertionError`
  (`expected { kind: 'new', text: '', hint: null } to deeply equal …`, `promise resolved … instead
of rejecting`, `expected [] to deeply equal [ { shown: '80% Recommandé', … } ]`, score absent
  de la sortie de `withVote`). 3011 verts, dont tous les tests existants hors ceux ré-alignés.
- `env -u DATABASE_URL pnpm test:server` : **51 failed / 3264 total** — 43 blocs d'erreur, tous
  `AssertionError` (`expected Map{} to deeply equal Map{ … }`, `expected [] to have a length of
1`, `{ 'recette-1': undefined, … }`, corps de décompte sans `rating`) ; aucune erreur de harnais,
  d'import ou SQL. 29 nouveaux tests rouges + 22 ré-alignés.
- Verts par construction (13) : serveur — les 5 cas `new` de `ratingOf`, `carte vide pour une
liste vide` (×2), `ne lit aucun vote quand la recherche ne trouve aucune recette` ; front — les
  4 acceptations de `RecipeRatingSchema`, `lit le score d'une recette qui a assez de votes`,
  `renvoie le score servi de chaque recette, tel quel`. Ils tueront au GREEN un calcul qui
  noterait sous le seuil, un agrégat lancé sur liste vide ou un schéma qui altérerait le score.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-12-01 21:20, 51 failed / 3264 total côté serveur et 52 failed / 3063 total côté front — assertions comportementales uniquement, scaffold inerte en place ; typecheck et lint verts).

### Tranche 2 — même score aux quatre autres emplacements

12 tests neufs, tous sur DOM rendu avec HTTP simulé à la frontière réseau. `scoreIn(element)`
(ajouté à `src/app/shared/ui/testing/rating-badges.ts`) rend les badges de l'élément **et** tout
pourcentage lisible, porté ou non par un badge : un ancien « 98% » resté à côté du badge fait
échouer le test. Aucun spec isolé de composant présentationnel : chaque emplacement est prouvé par
la page ou la fiche qui le compose.

**Bannière et carrousels** — `src/app/features/recipes/ui/catalog-page.spec.ts` (5) :

- `montre dans la bannière le score servi de la recette à l'affiche, et lui seul` — 80/5 → un badge
  vu et lu « 80% Recommandé », seul pourcentage de la bannière.
- `montre « Nouveau » sans aucun pourcentage dans la bannière d'une recette sans assez de votes` —
  vu « Nouveau », lu « Nouveau, pas encore assez de votes », aucun `%`.
- `montre « 80% Recommandé » sur chaque carte de carrousel d'une recette notée` — les deux cartes.
- `montre « Nouveau » sans aucun pourcentage sur chaque carte de carrousel d'une recette sans assez
de votes` — les deux cartes.
- `ne présente aucune violation axe avec une bannière et des cartes notées et nouvelles` — badges
  lus dans l'ordre du document, puis zéro violation.

**Carrousel et fiche (CA3)** — même fichier (1) :

- `fait entendre le même score sur la carte du carrousel et dans la fiche qu'elle ouvre` — clic sur
  la carte, fiche réelle montée à côté : « 80% Recommandé » des deux côtés.

**Fiche** — `src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts` (3) :

- `affiche dans la fiche le score servi d'une recette qui a assez de votes, et lui seul`.
- `affiche « Nouveau » sans aucun pourcentage dans la fiche d'une recette sans assez de votes`.
- `ne présente aucune violation WCAG 2.2 AA détectable par axe avec le score dans la fiche et ses
titres similaires` — quatre badges lus (fiche, puis 80 %, « Nouveau », 0 %), zéro violation.

**Titres similaires** — même fichier (3) :

- `montre sur chaque titre similaire le score servi, « Nouveau » sans pourcentage sous le seuil` —
  80/5, `new`, 0/6 (« 0% Recommandé », pas « Nouveau »).
- `fait entendre le score dans le nom de chaque titre similaire, après son titre` — le nom
  accessible de chaque carte (`role="button"`) contient « titre + texte du badge ».
- `fait entendre dans la fiche ouverte depuis un titre similaire le même score que sur ce titre` —
  clic sur « Lasagnes », même texte lu (CA3).

« Plus de Match » n'est pas écrit en test négatif : l'égalité exacte du texte et des pourcentages
l'implique.

**Sweep** : `grep` de `matchPercentage`, `Match`, `% Recommandé`, `app-row-slider`,
`app-hero-banner`, `app-similar-recipes` sur `src/` — aucune suite existante n'épingle l'ancien
texte aux quatre emplacements. `catalog.facade.spec.ts:99-104` (ordre par `matchPercentage`) relève
de la tranche 3 ; les builders et `profile-catalogue.ts`, de la tranche 5.

**Reprise du passage interrompu** : import de `dom-accessibility-api` retiré (non résolu depuis le
projet, cassait typecheck et lint) au profit de requêtes par rôle et nom ; le nom attendu ne fige
plus la durée qui suit le badge ; trois copies de l'aide de score réunies dans `scoreIn` ; axe de la
fiche étendu aux titres similaires ; mise en forme Prettier.

**Preuve RED** (2026-12-02 18:47 – 18:55, après `pnpm ng cache clean`) :

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts.
- `pnpm test` (front) : **12 failed / 3075 total**, 3063 verts. Les 12 échecs sont des
  `AssertionError` (`expected { badges: [], percentages: ['98%'] } to deeply equal …`,
  `expected { onCard: [], inFiche: [] } …`, `expected [ [], [], [] ] …`) ; aucune erreur de harnais.
- `env -u DATABASE_URL pnpm test:server` : 3264 passed / 3264 total (aucun test serveur dans cette
  tranche).
- Tests satisfiables : sur une copie jetable hors dépôt, remplacer les quatre
  `{{ ….matchPercentage }}%` par `<app-rating-badge>` fait passer les 12. Un test sans rapport,
  `conversations-page.spec.ts` « ajoute la page suivante à la suite… », y a dépassé ses 5 s pendant
  que la suite serveur tournait en parallèle (échoué 2 fois, puis vert 2 fois de suite) ; il est
  vert dans la preuve ci-dessus. Sensibilité à la charge, non corrigée ici.

Aucun scaffold : le badge existe depuis la tranche 1.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-12-02 18:55, 12 failed / 3075 total côté front — assertions comportementales uniquement).

### Tranche 3 — ordre du Top 10

**Classement pur** — `src/app/features/recipes/domain/top-recipes.spec.ts` (18 tests neufs),
`topRecipes(recipes, size)` :

- `classe $rule` (`it.each`, 11) — pourcentage décroissant comparé en nombre (100, 80, 9) ;
  pourcentage avant votes (100 %/5 devant 98 %/50) ; votes décroissants (100, 20, 5) malgré une date
  plus ancienne ; puis date décroissante ; puis identifiant décroissant ; notée à 0 % avant une
  « Nouveau » plus récente ; « Nouveau » par date, puis identifiant ; instants comparés et non
  chaînes (10 h +02:00 est plus ancien que 9 h UTC) ; date illisible après toute date valide, chez
  les « Nouveau » comme entre notées à égalité.
- `rend le même classement depuis un catalogue $order` (`it.each`, 4) — sept recettes dans quatre
  ordres d'entrée fixés, un seul résultat attendu.
- `ne garde que les premières du classement, pas les premières du catalogue` — `size` 2 sur 3.
- `laisse le catalogue reçu dans son ordre` — classement exact et entrée inchangée.
- `rend un classement vide pour un catalogue vide`.

**Contrat changé, tests ré-alignés** (7 tests existants, aucune assertion retirée ni relâchée). Ils
épinglaient l'ordre par `matchPercentage`, valeur sans rapport avec les votes ; CA4 le remplace.

- `catalog.facade.spec.ts`, « classe le Top 10 par affinité… » réécrit en `classe le Top 10 par
score puis par date et le borne à dix recettes` : 6 « Nouveau » et 6 notées servies dans l'ordre
  croissant → les 6 notées, puis les 4 « Nouveau » les plus récentes (identifiants exacts).
- `catalog.facade.spec.ts`, « classe le Top 10 de « $profile.name » » (4 profils) et
  `catalog-page.spec.ts`, bloc « profil actif » (2, cartes du Top 10 rendues dans le DOM) : nouvel
  ordre attendu. Les autres rangées et la bannière gardent leurs valeurs.
- `testing/profile-catalogue.ts` : curry 100/6, mousse 95/10, cacio 90/20, bœuf 90/8 ; burger et
  tatin restent « Nouveau », burger un jour plus récent. Cet ordre diffère de celui de
  `matchPercentage` pour chaque profil. Le champ `matchPercentage` y reste jusqu'à la tranche 5.

**Sweep** : `grep` de `top10`, `Top 10`, `topRecipes`, `matchPercentage` sur `src/` et `server/`, et
des consommateurs de `profile-catalogue` et d'`app-row-slider` (`catalog.facade.spec.ts`,
`catalog-page.spec.ts`, `catalog-filters.spec.ts`, `app-icons.spec.ts`). Les autres occurrences de
`matchPercentage` sont des données, des schémas et des specs serveur : tranche 5.

**Scaffold inerte** : `domain/top-recipes.ts` rend toujours `[]`. `CatalogFacade.top10` n'est pas
touché. Au GREEN : `byTopRank`, `topRecipes`, câblage avec `TOP_SIZE`.

**Preuve RED** (2026-12-02 19:21 – 19:23, après `pnpm ng cache clean`) :

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts.
- `pnpm test` (front) : **24 failed / 3093 total**, 3069 verts. 17 neufs et 7 ré-alignés, tous en
  `AssertionError` (`expected [] to deeply equal [ 'cent', … ]`, `expected [ 'tatin', 'mousse' ] to
deeply equal [ 'mousse', 'tatin' ]`) ; aucune erreur de harnais.
- Vert par construction (1) : `rend un classement vide pour un catalogue vide`.
- `env -u DATABASE_URL pnpm test:server` (fin 19:32) : 3264 passed / 3264 total (aucun test serveur
  dans cette tranche).
- Tests satisfiables : sur une copie jetable hors dépôt, une implémentation d'essai de `topRecipes`
  câblée dans la facade donne 3093 passed / 3093 total ; aucune autre suite n'épingle donc l'ancien
  ordre.

Tous les tests de cette tranche échouent à ce stade, sauf le cas du catalogue vide (RED confirmé via la commande test du profil le 2026-12-02 19:23, 24 failed / 3093 total côté front — assertions comportementales uniquement).

### Tranche 4 — la fiche se met à jour après un vote

**Fiche et catalogue** — `recipe-detail-modal.spec.ts`, bloc « score « Recommandé » après un vote »
(9 tests neufs ; fiche montée avec la vraie `RecipeService`, HTTP mocké). Catalogue servi : la
recette ouverte et « Lasagnes » (100/6).

- `fait passer la fiche et le catalogue $change, à la réponse du serveur seulement` (`it.each`, 4) —
  cinquième vote (« Nouveau » → 80 %), retrait sous le seuil (80 % → « Nouveau »), changement d'avis
  (80 % → 60 %), score servi avec d'autres votes arrivés entre-temps (88 % sur 8). Avant la réponse :
  compteurs déjà déplacés, score de la fiche et catalogue intacts. Après : texte lu du badge exact,
  catalogue identique au champ `rating` près, Lasagnes inchangées, aucune relecture (`verify`).
- `met la fiche à jour même quand le catalogue est indisponible, sans annoncer d'échec` — catalogue
  en 500 : badge à 80 %, compteurs confirmés, aucune notification, catalogue toujours indisponible.
- `met le catalogue à jour sans rouvrir la fiche fermée avant la réponse`.
- `garde le score de la fiche et du catalogue quand le vote échoue` — retrait en 500 sur 80/5.
- `ne change pas le score à la simple lecture des votes à l'ouverture` — fiche « Nouveau », décompte
  lu `rated` 80/5 : la fiche et le catalogue restent « Nouveau ».
- `ne donne pas à la recette ouverte entre-temps le score du vote de la précédente` — Lasagnes
  ouvertes pendant le vote : titre, compteurs et score de Lasagnes exacts, dans la fiche et le
  catalogue. Le sort de la recette votée dans le catalogue n'est pas épinglé. (Renforcé et renommé
  le 2026-12-03 : § 10 point 3.)

`withVote` conserve `rating` : déjà couvert et vert depuis la tranche 1, non re-testé.

**Harnais adaptés, aucune valeur attendue modifiée** :

- `recipe-feedback.spec.ts` : `RecipeVotesFacade` injectera `RecipeService`. Le harnais fournit donc
  `RecipeGateway` et `FavoritesGateway`, instancie `RecipeService` et répond au catalogue et aux
  favoris après la session (`answerReader`, 4 appels repointés). Sans cela, le GREEN casserait la
  suite (fournisseur absent, puis `whenStable` retenu par le catalogue en vol).
- `recipe-detail-modal.spec.ts` : option `answerCatalogue` d'`openFicheOf` ; `spokenScoresOf` extrait
  d'un test de la tranche 2, qui l'utilise désormais.

**Sweep** : consommateurs de `RecipeFeedback` et des lectures de votes (`moderated-fiche.ts`,
`account-app.harness.ts`, `catalog-page.spec.ts`, les deux specs ci-dessus). Les trois premiers
montent la fiche, qui injecte déjà `RecipeService` : rien à adapter.

**Scaffold** : aucun, `applyRating` n'étant exercée qu'à travers la fiche. Au GREEN :
`RecipeService.applyRating` et son appel dans `RecipeVotesFacade.vote()`.

**Preuve RED** (2026-12-02 19:54, après `pnpm ng cache clean`) :

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts.
- `pnpm test` (front) : **6 failed / 3102 total**, 3096 verts (les 3093 antérieurs et 3 neufs). Les six
  échecs sont des `AssertionError` (`expected [ Array(1) ] to deeply equal [ '80% Recommandé' ]`) ;
  aucune erreur de harnais.
- Verts par construction (3 gardes, rien n'étant encore appliqué) : échec du vote, lecture initiale,
  changement de recette.
- `pnpm test:server` non relancé (aucun fichier serveur touché dans cette tranche).
- Tests satisfiables et discriminants : une spec d'essai temporaire, supprimée, remplaçait
  `RecipeVotesFacade.vote` à l'exécution (code applicatif intact). Version conforme au plan :
  48 passed / 48. Versions fautives, toutes détectées : sans garde de recette (1 rouge), score
  optimiste (6), catalogue modifié sans être chargé (1), score changé sur échec (1), fiche rouverte
  (2). La garde « lecture initiale » n'a pas été essayée contre une version fautive.

Six des neuf tests de cette tranche échouent à ce stade, les trois autres sont des gardes (RED confirmé via la commande test du profil le 2026-12-02 19:54, 6 failed / 3102 total côté front — assertions comportementales uniquement).

### Tranche 5 — plus de 98 nulle part

**Routes** — `server/recipes/client-percentage.spec.ts` (25 tests, PGlite ; toutes les lignes portent
73 en base avant chaque test) :

- `est ignoré à la création` (`it.each` : 87, 98, 12, « élevé », `null`) — 201, corps exactement égal
  à la saisie plus les champs du contrat, `rating` `new`, 98 en base.
- `est ignoré à la modification` (mêmes valeurs) — 200, `servings` enregistré, 73 intact en base.
- `laisse la recette telle quelle quand il est le seul champ d'une modification`.
- `est ignoré quand l'administration modifie une recette de démonstration`.
- `est ignoré à la copie, qui n'hérite pas non plus de la valeur de l'originale` — copie à 98,
  originale à 73, `rating` `new`.
- `ne figure pas dans $response : exactement les champs du contrat` (12) — catalogue, fiche, « mes
  recettes », page de groupe, création, modification, copie, publication, réservation, envoi d'un
  message, fil de messages, masquage par l'administration.

**Colonne gelée** — `server/db/match-percentage-column.spec.ts` (13 tests, PGlite) :

- `reste un entier obligatoire qui vaut 98 par défaut`.
- `ne fait générer aucune migration` — `schema.ts` comparé au dernier instantané par
  `drizzle-kit/api` : `[]`. Retirer la colonne de `schema.ts` fait échouer ce test. Il remplace
  `pnpm db:generate` à la main.
- `reçoit 98 pour une recette créée, publique ou de groupe` ; `… pour chaque recette de
démonstration semée`.
- `n'est pas lue par $read` (6) et `n'est ni lue ni écrite par $write` (`update`, `setHidden`,
  `publish`) — même résultat après `DROP COLUMN` dans la base du test.

**Front** — `recipe.model.spec.ts`, bloc « Le pourcentage ne vient pas du client » (11 tests) :
création et mise à jour acceptées sans le champ (5 valeurs chacune) ; rien n'est ajouté à une recette
servie.

**Tests existants dont l'attente change** (contrat : le champ n'existe plus, CA7) :

- `store.spec.ts`, `crée une recette publique…` (×2) : `toMatchObject` avec `matchPercentage: 98`
  devient une égalité exacte sans le champ (assertion renforcée).
- `recipe-copy.spec.ts` : `matchPercentage: 87` retiré de `richContent` ; les 3 égalités strictes de
  `copyDecision` qui en dépendent sont rouges jusqu'au GREEN.
- `recipe-copy-routes.spec.ts` (`tarteContent`) et `app.spec.ts` (`conserve les champs absents d'une
mise à jour partielle`) : 87 retiré de la saisie et de l'attendu ; `tags` garde la preuve. Verts.
- `http-recipe.gateway.spec.ts`, import : la réponse simulée porte en plus 87 ; attendu inchangé,
  rouge jusqu'au GREEN. Côté serveur, l'import n'a jamais produit ce champ : pas de test ajouté.

**Builders et harnais** : `matchPercentage` retiré dès maintenant de `recipe.builder.ts`,
`profile-catalogue.ts` et `server/testing/recipe-builder.ts` (le schéma complète encore à 98 jusqu'au
GREEN, sans contournement de type). `groupRecipesScene` sert aussi la messagerie Drizzle.

**Dû au GREEN (`angular-expert`)** : `recipe.model.ts`, `drizzle-store.ts`, le commentaire de
`schema.ts`, et les neuf valeurs d'`initial-recipes.ts`. Ces dernières ne peuvent pas partir avant :
`RecipeContent` exige encore le champ. Elles se retirent dans la même modification que le schéma.
Aucun scaffold.

**Sweep** : `grep -rnE "matchPercentage|match_percentage"` sur `server` et `src`. Restent, hors dû au
GREEN : `schema.ts`, `migrations.spec.ts` (DDL historique), les migrations, et les quatre specs qui
envoient le champ ou lisent la colonne. La garde de revue du § 8 doit admettre ces quatre specs.

**Preuve RED** (2026-12-02 20:22 – 20:29, caches Vitest et Angular purgés) :

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts.
- `env -u DATABASE_URL pnpm test:server` : **40 failed / 3302 total**, 3262 verts. 35 tests neufs et
  5 existants ré-alignés.
- `pnpm test` (front) : **12 failed / 3113 total**, 3101 verts. 11 tests neufs et 1 ré-aligné.
- Uniquement des `AssertionError`. Pour 9 tests, `promise rejected … instead of resolving` : le store
  lit la colonne retirée, c'est le comportement visé.
- Verts par construction (3) : définition de la colonne, aucune migration à générer, 98 à la création.
- Essai de satisfiabilité : configuration Vitest hors dépôt qui transforme les sources à la volée,
  cache disque désactivé, sur les deux specs serveur neuves et `recipe.model.spec.ts`. Version
  conforme au plan : 66 passed / 66. Fautives, toutes détectées : schéma inchangé (40 rouges), valeurs
  de démonstration gardées (6), colonne encore lue (9), colonne retirée de `schema.ts` (16).
- **Piège** : Vitest 5 garde les modules transformés dans `node_modules/.vitest-cache`. Un premier
  essai y avait écrit du code simulé et rendait de faux verts ; il est écarté. Le cache a été vidé par
  `vitest --clearCache` avant les mesures ci-dessus.

Tous les tests pilotes de cette tranche échouent à ce stade, trois autres sont des gardes (RED confirmé via la commande test du profil le 2026-12-02 20:29, 40 failed / 3302 total côté serveur et 12 failed / 3113 total côté front — assertions comportementales uniquement).

## Journal des tranches

- **Tranche 1 — le score réel s'affiche dans les résultats du catalogue** : GREEN front 3063 passed / 3063 total, serveur 3261 passed / 3264 total (3 rouges hors tranche, voir ci-dessous) · refactor : `recipeView` lit directement `countAmong([id])` au lieu de passer par `recipeViews` et un `throw` défensif (aide locale `ratingIn` partagée par les deux) ; `VoteTallySchema` et `StoredVoteTallySchema` dérivés de `VoteCountsSchema` (compteurs déclarés une fois) ; expressions `count(*) FILTER` de `tally` et `countAmong` partagées dans le module Drizzle.
  Écart au plan : `VoteCountsSchema` est `.readonly()`, donc `.extend` passe par `.unwrap()`.
  Badge : texte visible et complément `sr-only` dans deux `<span>` frères (un texte nu suivi d'un
  saut de ligne, reformaté par Prettier, ajoutait une espace lue avant la virgule).
  **Rouges hors tranche (sweep de contrat incomplet, à `qa`)** : décomptes de route en `toEqual`
  exact sans `rating` — `server/account/account-deletion.spec.ts:434-435` (2 tests, mémoire et
  Postgres) et `server/recipes/recipe-copy-routes.spec.ts:296,298` (1 test). Non modifiés.
- **Tranche 2 — même score aux quatre autres emplacements** : GREEN front 3075 passed / 3075 total (serveur non touché, non relancé) · refactor : aucun (passe `simplify` faite à la main, l'agent ne lançant pas de sous-agents : rien à factoriser dans le remplacement des quatre interpolations).
  Écarts au plan, dans `row-slider.ts` seulement, constatés au rendu :
  le pied de carte passe à la ligne (`flex-wrap`), car « 100% Recommandé » dépassait de 4 à 10 px à
  375 px ; le badge passe au-dessus du chiffre géant du Top 10, sur fond de carte opaque et sans
  capter le clic, car ce chiffre cachait le nombre à 1280 px (superposition préexistante).
  **Signalé, non corrigé (hors tranche)** : contraste des résultats du catalogue, voir `## Verify`.
  **Corrigé ensuite par la session principale (2026-12-02, après le GREEN)** : `relative` ajouté au
  conteneur d'image de `catalog-results.ts` (ligne 57) ; le dégradé `absolute inset-0` couvrait toute
  la carte et rendait le score illisible (contraste 1,34 pour « Nouveau »). La valeur de 11,74 vient
  de l'essai d'`angular-expert` dans le DOM avec ce même correctif ; elle n'a **pas été remesurée**
  dans l'app depuis la modification du fichier. État annoncé par la session principale après ce
  correctif : `pnpm test` 3075 passed / 3075 total, typecheck, lint, format:check et build verts.
- **Tranche 3 — ordre du Top 10** : GREEN front 3093 passed / 3093 total (serveur non touché, non relancé) · refactor : aucun (passe `simplify` faite à la main, l'agent ne lançant pas de sous-agents).
  Écart au plan : `byTopRank` n'est pas exporté, `topRecipes` étant son seul appelant.
- **Tranche 4 — la fiche se met à jour après un vote** : GREEN front 3102 passed / 3102 total (serveur non touché, non relancé) · refactor : garde `hasValue()` et remplacement dans la fiche ouverte partagés par `replaceRecipe` et `applyRating` (`changeRecipe`, privée) ; passe `simplify` faite à la main, l'agent ne lançant pas de sous-agents.
  Le `try` de `RecipeVotesFacade.vote()` ne couvre plus que la requête : une erreur de la mise à jour
  locale remonte comme erreur non gérée, sans annuler le vote confirmé ni annoncer d'échec. Aucun
  test n'épingle ce cas.
  **Compromis du plan (§ 4), respecté** : si une autre recette est ouverte dans la même fiche avant
  la réponse, le score de la recette votée n'est appliqué nulle part ; le catalogue garde l'ancien
  jusqu'au prochain chargement. Fiche fermée avant la réponse : le catalogue est mis à jour.
  (Compromis levé le 2026-12-03 : § 10 point 3.)
- **Tranche 5 — plus de 98 nulle part** : GREEN serveur 3302 passed / 3302 total, front 3113 passed / 3113 total (caches Vitest et Angular purgés) · refactor : aucun (passe `simplify` faite à la main, l'agent ne lançant pas de sous-agents).
  Écarts au plan, dans la lecture seulement : `recipeReadColumns` énumère ses colonnes au lieu de
  dériver de `getTableColumns` (le reste d'une déstructuration laisse une variable inutilisée, refusée
  par le lint), avec `satisfies Record<keyof RecipeRow, unknown>` : une colonne oubliée, ou la colonne
  gelée rajoutée, ne compile pas. `RecipeRow` exclut `matchPercentage` dans `schema.ts`.
  Migrations : aucune. `pnpm db:generate` n'a pas été lancé ; `match-percentage-column.spec.ts` le
  remplace.
  Garde du § 8 (`git grep --untracked` sur `src`, `server`, `scripts`) : `schema.ts`, la migration 0000
  et les instantanés, `migrations.spec.ts`, plus les quatre specs admises au Plan de test
  (`match-percentage-column`, `client-percentage`, `recipe.model`, `http-recipe.gateway`).

## Verify

### Tranche 1 — score dans les résultats du catalogue (2026-12-01)

**Verdict : PASS.** Surface atteignable restructurée : toutes les réponses `Recipe` et `VoteTally`
de l'API, et les cartes des résultats du catalogue.

Steps reproductibles : API `DATABASE_URL= PORT=3000 ALLOWED_ORIGINS=http://localhost:4200
BETTER_AUTH_URL=http://localhost:3000 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») et `pnpm exec ng serve --proxy-config proxy.conf.json --port 4200`.

1. `curl localhost:3000/api/recipes` → 200, 9 recettes, chacune `rating: { kind: 'new' }`
   (aucun vote dans le store mémoire neuf).
2. `http://localhost:4200`, onglet « Tendances » → « 1 recette trouvée », carte « Smash
   Burger… » avec le badge « Nouveau » ; `textContent` du badge = « Nouveau, pas encore assez de
   votes » (complément `sr-only`), plus aucun « % Match » sur la carte.

Capture : vue de la grille (session, hors dépôt). Console navigateur : aucune erreur ; journal
API sans erreur. Serveurs arrêtés, ports 3000/4200 libres.

Non vérifié au runtime : le rendu `rated` (cinq comptes vérifiés nécessaires) — prouvé par
`recipe-rating-routes.spec.ts` (PGlite) et `catalog-page.spec.ts`. À l'œil : la carte du
catalogue est sous le dégradé `absolute inset-0` de l'image (préexistant, comme l'ancien
« % Match ») ; seul `app-visibility-badge` en sort par `relative` — contraste du badge
« Nouveau » à juger par la revue UI.

### Tranche 2 — bannière, fiche, carrousels, titres similaires (2026-12-02)

**Verdict : PASS** pour les quatre emplacements de la tranche. Les résultats du catalogue
(tranche 1) ont un **contraste insuffisant**, détaillé plus bas.

Steps reproductibles : serveurs lancés comme en tranche 1 (store mémoire), Chrome sans interface à
1280 × 800 puis 375 × 667. Deux jeux : les données réelles (toutes « Nouveau »), puis la réponse de
`GET /api/recipes` modifiée dans le navigateur (100 %, 80 % et « Nouveau » alternés).

1. `http://localhost:4200` → badge dans la bannière et sur les 19 cartes de carrousel, aucun
   « % Match » ni « 98% » ; aucune carte ne déborde et la page ne défile pas horizontalement.
2. Clic sur le titre d'une carte (`recette-5`, puis `recette-2`) → badge dans la fiche et dans
   « Titres Similaires ».
3. Le centre d'un badge du Top 10 reste une cible du bouton de la carte (`elementFromPoint`).

Contraste mesuré sur les pixels peints, voiles compris (minimum, seuil AA 4,5:1) :

| Emplacement                          | « Nouveau » | « n% Recommandé » |
| ------------------------------------ | ----------- | ----------------- |
| Bannière                             | 11,24       | 10,26             |
| Carrousels, rangs 2, 3, 4, 9 compris | 11,74       | 9,96              |
| Fiche                                | 11,74       | 9,96              |
| Titres similaires                    | 11,74       | non mesuré        |
| **Résultats du catalogue (T1)**      | **1,34**    | **1,26**          |

**Résultats du catalogue** : le dégradé `absolute inset-0` de `catalog-results.ts` couvre toute la
carte, faute d'un parent `relative` sur le conteneur d'image. Correctif essayé dans le DOM
seulement : ajouter `relative` au `div.aspect-16/10` → 11,74 (« Nouveau ») et 9,96 (pourcentage).
Le fichier n'est pas dans cette tranche : non modifié.

Reste aussi, préexistant : à 1280 px le chiffre du Top 10 recouvre le début du titre et du synopsis.

Captures : session, hors dépôt. Console navigateur : aucune erreur ni avertissement ; journaux
serveurs sans erreur. Serveurs arrêtés, ports 3000/4200 libres.

Non vérifié au runtime : un score `rated` servi par l'API réelle (cinq comptes vérifiés nécessaires).

### Tranche 3 — ordre du Top 10 (2026-12-02)

**Verdict : PASS.**

Steps reproductibles : serveurs lancés comme en tranche 1 (store mémoire), Chrome sans interface à
1280 × 800 puis 375 × 667. Deux jeux : les données réelles (toutes « Nouveau »), puis la réponse de
`GET /api/recipes` modifiée dans le navigateur (score `percent`/`votes` fixé sur cinq recettes).

1. `http://localhost:4200`, rangée « Top 10 des recettes aujourd'hui », données réelles → `recette-9`
   à `recette-1`, de la plus récente à la plus ancienne, alors que l'ancien ordre aurait mis en tête
   les 99 de `matchPercentage` (`recette-1`, `-5`, `-8`).
2. Même rangée, données modifiées → `recette-3` (100/5), `-5` (98/50), `-2` (80/20), `-1` (80/5),
   `-4` (0/5), puis les « Nouveau » `-9`, `-8`, `-7`, `-6`. Même ordre aux deux largeurs.

**Contraste des résultats du catalogue, remesuré** dans l'app avec le fichier modifié (`relative`),
à `/?temps=60&difficulte=facile,moyen,difficile` : 6 cartes par jeu, pixels peints, voiles compris
(minimum, seuil AA 4,5:1). Remplace les valeurs 1,34 et 1,26 de la tranche 2.

| Largeur | « Nouveau » | « n% Recommandé » |
| ------- | ----------- | ----------------- |
| 1280 px | 11,74       | 9,96              |
| 375 px  | 11,74       | 9,96              |

Captures : session, hors dépôt. Console navigateur : aucune erreur ; un avertissement NG0913 répété
à l'ouverture directe de l'URL filtrée (image en `loading="lazy"` devenue le LCP, attribut déjà
présent sur la branche avant cette spec). Serveurs arrêtés, ports 3000/4200 libres.

**Signalé, non corrigé (hors tranche)** : à 375 px, dans les résultats du catalogue, « 80% Recommandé »
touche presque la durée (« 25 min »).

Non vérifié au runtime : un score `rated` servi par l'API réelle, et la coupe à dix (neuf recettes de
démonstration), prouvée par `catalog.facade.spec.ts`.

### Tranche 4 — la fiche se met à jour après un vote (2026-12-02)

**Verdict : PASS**, avec un score `rated` servi par l'API réelle (point non vérifié des tranches 1 à 3).

Steps reproductibles : API composée par `composeApp` avec des variables explicites (store mémoire,
aucun fichier d'environnement lu, aucune base, `fetch` injecté coupé), `ng serve` sur 4200, Chrome sans
interface à 1280 × 800. Cinq comptes de test inscrits, vérifiés par le lien du journal et connectés ;
quatre votent par l'API sur `recette-5` (3 pour, 1 contre), le cinquième vote dans la fiche.

| Étape                              | Fiche       | Carrousels  | `GET /api/recipes` |
| ---------------------------------- | ----------- | ----------- | ------------------ |
| Ouverture, 4 votes                 | « Nouveau » | « Nouveau » | `new`              |
| 5e vote (« J’aime »)               | 80 %        | 80 %        | `rated` 80/5       |
| Retrait du vote                    | « Nouveau » | « Nouveau » | `new`              |
| Nouveau vote, requête retenue      | « Nouveau » | « Nouveau » | `new`              |
| Fiche fermée, puis requête libérée | fermée      | 80 %        | `rated` 80/5       |
| Page rechargée                     | fermée      | 80 %        | `rated` 80/5       |

Pendant la requête retenue, le compteur « J’aime » est déjà à 4. La fiche fermée ne se rouvre pas.

Captures : session, hors dépôt. Console navigateur : aucune erreur ni avertissement ; aucune
notification d'échec ; journaux serveurs sans erreur. Serveurs arrêtés, ports 3000/4200 libres.

Non vérifié au runtime : échec du vote, catalogue indisponible et autre recette ouverte pendant le vote
(prouvés par `recipe-detail-modal.spec.ts`), store Postgres, largeur 375 px.

### Tranche 5 — plus de 98 nulle part (2026-12-02)

**Verdict : PASS.**

Steps reproductibles : serveurs lancés comme en tranche 4 (`composeApp`, store mémoire, aucun fichier
d'environnement, aucune base), Chrome sans interface à 1280 × 800, un compte de test vérifié.

1. `/recettes/nouvelle`, formulaire rempli puis « Publier » → retour à l'accueil ; le corps envoyé ne
   contient pas `matchPercentage`.
2. La recette créée porte « Nouveau » dans les carrousels et dans sa fiche ; aucun « 98% » ni
   « % Match » dans la page.
3. `GET /api/recipes` (10 recettes, toutes `new`), fiche, `GET /api/me/recipes` : 200, sans
   `matchPercentage`.
4. Ancien onglet simulé : `POST` avec `matchPercentage: 87` → 201, `rating` `new` ; `PUT` avec 87 →
   200, `servings` enregistré. Réponses sans `matchPercentage`.

Captures : session, hors dépôt. Console navigateur : aucune erreur ni avertissement ; journaux
serveurs sans erreur. Serveurs arrêtés, ports 3000/4200 libres.

Non vérifié au runtime : store Postgres (prouvé sur PGlite), groupes, messages et modération (prouvés
par `client-percentage.spec.ts`).

## Review code

### Re-revue du 2026-12-03 (verdict en vigueur)

**Verdict** : APPROVED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — arbre final contre `64b582d`, fichiers non suivis compris. Après `pnpm ng cache clean` et `vitest --clearCache`, sur secteur et seul : `env -u DATABASE_URL pnpm check` exit 0 (icônes, prettier, `typecheck` des trois tsconfig, specs comprises, `eslint .` muet, front 3113 / 3113 en 54 s, serveur 3302 / 3302 en 356 s, `ng build`, fonction Vercel `/api/health` → 200). `conversations-page.spec.ts` est vert.
**Checks mécaniques** : `aak-checks.sh --diff HEAD --zoneless --immutability --src "src server" --archaeology '<motif du profil>'`, depuis une copie de travail qui ajoute les fichiers non suivis → 8 hit(s) — securite immutabilite altitude presenter. Les mêmes qu'au 2026-12-02, tous levés pour les mêmes raisons (journal de requêtes préexistant, harnais de test, tris sur copies, altitude préexistante).
**Warnings de gate** : (b) préexistant hors diff — jsdom « Not implemented: HTMLCanvasElement's getContext() ». Aucun autre.
**Rendu compilé** : ✅ — mesuré dans Chrome sur `ng serve`, tableau ci-dessous. Aucun composant à sélecteur attribut touché.
**Preuve de verify runtime** : ✅ — PASS, steps, captures et console ci-dessous.
**Score de mutation** : N/A (profil sans outil : commande de mutation non câblée)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅ (CA1 à CA10, § 10 point 3 compris)

**Bloquant du 2026-12-02 : levé.** `GET /api/recipes` remplacé dans le navigateur (80 %, 100 %, « Nouveau » × 25 et 210 min), URL `/?difficulte=facile,moyen,difficile`, puis fiche ouverte pour les titres similaires. Écart horizontal entre le badge et la durée, en px, pour 25 min / 210 min ; « 2 l. » = durée passée entière sous le badge.

| Emplacement et largeur | 80 %          | 100 %         | « Nouveau »   |
| ---------------------- | ------------- | ------------- | ------------- |
| Résultats, 375 px      | 2 l. / 2 l.   | 2 l. / 2 l.   | 41,0 / 34,7   |
| Résultats, 320 px      | 2 l. / 2 l.   | 2 l. / 2 l.   | 13,5 / 2 l.   |
| Résultats, 1280 px     | 59,1 / 52,8   | 52,8 / 46,5   | 98,5 / 92,2   |
| Similaires, 375 px     | 2 l. / 2 l.   | 2 l. / 2 l.   | 37,2 / 31,5   |
| Similaires, 320 px     | 2 l. / 2 l.   | 2 l. / 2 l.   | 9,7 / 2 l.    |
| Similaires, 1280 px    | 127,1 / 121,4 | 121,4 / 115,7 | 157,4 / 151,7 |

Dans les 36 cas : badge et durée chacun sur une seule ligne, aucun débordement de la rangée ni de la carte, aucun défilement horizontal de la page ni de la fiche. Cas le plus serré : « 100% Recommandé », 106,8 px dans 110 px (résultats, 320 px).

**Vote et autre recette ouverte (§ 10 point 3)** : `composeApp` (variables explicites, store mémoire, `fetch` coupé), cinq comptes de test vérifiés, quatre votes sur `recette-2`, 1280 × 800.

| Étape                                   | Fiche                         | Carrousels, recette votée | Carrousels, autre |
| --------------------------------------- | ----------------------------- | ------------------------- | ----------------- |
| Ouverture, 4 votes                      | « Nouveau », 3 / 1            | « Nouveau »               | « Nouveau »       |
| 5e vote                                 | 80 %, 4 / 1                   | 80 %                      | « Nouveau »       |
| Retrait                                 | « Nouveau », 3 / 1            | « Nouveau »               | « Nouveau »       |
| Revote, réponse retenue                 | « Nouveau », 4 / 1            | « Nouveau »               | « Nouveau »       |
| `recette-9` ouverte, réponse libérée    | `recette-9`, « Nouveau », 0/0 | 80 %                      | « Nouveau »       |
| `recette-2` rouverte, sans rechargement | 80 %, 4 / 1                   | 80 %                      | « Nouveau »       |

Console : aucune erreur de l'application. NG0956 au changement de recette dans la fiche, attribué par lecture à `track tag` (`recipe-detail-modal.ts:177`, ligne inchangée) ; NG0913 déjà connu. Les 404 de `/votes` et `/comments` de la mesure viennent des identifiants fictifs. Captures `rr-*.png` en scratchpad, hors dépôt. Serveurs et Chrome arrêtés, ports 3000 et 4200 libres.

**Changement 2, jugé** : `recipe-votes.facade.ts:76-79` est correct. `applyRating` est ciblé par identifiant ; l'échec sort avant lui ; le décompte et l'annonce restent derrière la garde. Le test renforcé (`recipe-detail-modal.spec.ts:922`) compare le catalogue entier en égalité exacte, après une barrière réelle (un second vote accepté) : il attrape un score non appliqué comme un score posé sur la recette ouverte. Rien n'y est relâché. RED non rejoué.

**Non bloquant** :

- Spec, trois passages dépassés : l'ADR-0023 y est encore dite « proposé » (début du Plan technique) ; le Plan de test de la tranche 4 cite l'ancien nom du test et « le sort de la recette votée […] n'est pas épinglé » ; le Journal de la tranche 4 dit que le score « n'est appliqué nulle part ». Le § 10 point 3 fait foi ; un renvoi suffirait.
- CA9 : formulations différentes des exemples de la Description, toujours à confirmer par l'utilisateur.
- `row-slider.ts:141` : badge au-dessus du voile du bouton de défilement, par lecture seulement ; sans effet sur le clic.

**Risque résiduel** (advisory, § 8) :

- réversibilité : `continu`, aucune migration · monitoring : Vercel Observability à mettre en place, une régression ne remontera que par un utilisateur.
- Après un rollback, un onglet resté sur le nouveau bundle voit le catalogue « indisponible » jusqu'au rechargement (assumé, ADR-0023). Migration « contract » en deux temps obligatoires. `IN (…)` non borné tant que le catalogue n'est pas paginé.

**Non vérifié** : Postgres Neon réel (PGlite seulement) ; production et rollback réel ; lecteur d'écran réel ; contrastes non remesurés ; autres navigateurs et autres polices système (les largeurs en dépendent) ; RED non rejoués ; vote au runtime à 375 px. La relecture ligne à ligne du reste du diff est celle du 2026-12-02 ; seuls les deux changements ci-dessus ont été relus ici.

### Revue du 2026-12-02 (remplacée)

**Verdict** : REJECTED (un seul point, mineur, une correction de classes)
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — arbre de travail contre `64b582d`, fichiers non suivis compris. Après `pnpm ng cache clean` et `vitest --clearCache`, `env -u DATABASE_URL pnpm check` exit 0 : icônes, prettier, `typecheck` des trois tsconfig (specs comprises), `eslint .` muet, front 3113 / 3113, serveur 3302 / 3302, `ng build`, fonction Vercel `/api/health` → 200.
**Checks mécaniques** : `aak-checks.sh --diff HEAD --zoneless --immutability --archaeology '<motif du profil>'`, joué depuis une copie de travail qui ajoute les fichiers non suivis à la sélection → 8 hit(s) — securite immutabilite altitude presenter. Tous levés : `server/app.ts:163` est le journal de requêtes préexistant ; `auth-spec-harness.ts:44` est l'enregistreur d'instructions d'un harnais de test ; les trois `.sort` portent sur des copies fraîches ; altitude et presenter sont préexistants (`row-slider.ts` : 161 lignes de gabarit avant comme après). Aucun hit : archéologie, tests interdits, zoneless, irreversible.
**Warnings de gate** : (b) préexistant hors diff — jsdom « Not implemented: HTMLCanvasElement's getContext() ». Aucun warning lint, typecheck ni build.
**Rendu compilé** : ❌ — à 375 px, résultats du catalogue (point 1). Aucun composant à sélecteur attribut touché.
**Preuve de verify runtime** : ✅ — cinq preuves PASS en `## Verify`, complétées par cette revue (`composeApp`, store mémoire, aucun fichier d'environnement, `ng serve`, Chrome sans interface, 1280, 375 et 320 px) : cinquième vote, retrait et revote reflétés dans la fiche et les carrousels ; console propre ; serveurs arrêtés, ports 3000/4200 libres. Captures `rev-*.png` en scratchpad, hors dépôt.
**Score de mutation** : N/A (profil sans outil : commande de mutation non câblée)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅ (requête paramétrée, ids déjà filtrés par la portée, rien d'exposé sous le seuil)
**Alignement spec** : ✅ sur le fond (CA1 à CA10), sous réserve du point 1

**Points à corriger** (bloquants) :

1. `src/app/features/recipes/ui/catalog-results.ts:86` et, même motif, `src/app/features/recipes/ui/similar-recipes.ts:34` — à 375 × 667, viewport de référence du profil, le libellé « n% Recommandé », plus long que « n% Match », ne tient plus à côté de la durée. Mesuré dans les résultats : « 80% Recommandé » à 1,6 px de « 22 min » (lu « Recommandé22 min ») ; « 100% Recommandé » et « 15 min » coupés chacun sur deux lignes, écart 0. Titres similaires : 7 px à 375 px pour 80 %, coupés à 320 px ; 100 % non mesuré à 375 px. C'est un effet du diff, que le carrousel a déjà corrigé pour lui-même. Correction attendue aux deux endroits : `flex-wrap gap-x-2` sur la ligne, et badge et durée insécables (`whitespace-nowrap`), puis remesure à 375 px avec 80 % et 100 %. Aucun test à ajouter : jsdom ne calcule pas la mise en page.

**Non bloquant** :

- `src/app/features/recipe-feedback/recipe-votes.facade.ts:76-79` — vote puis autre recette ouverte avant la réponse : reproduit. La recette votée, rouverte sans recharger, montre « Nouveau » à côté de 4 pour / 1 contre alors que l'API rend 80/5. Compromis écrit au plan (§ 4), fenêtre étroite, se corrige au chargement ou au vote suivant : accepté. `applyRating` étant ciblé par identifiant, l'appeler **avant** la garde `recipeId()` supprimerait l'écart sans toucher la recette ouverte ; aucun test n'épingle le comportement actuel. Recommandé, avec un test, mais c'est un changement de plan.
- `recipe-votes.facade.ts:79` — erreur d'`applyRating` non testée : accepté. Ce ne sont que des mises à jour synchrones de signaux, gardées par `hasValue()`. Sortir l'appel du `try` est le bon choix : une erreur locale n'annule pas un vote confirmé.
- `catalog-results.ts:57` (`relative`) — correct : le dégradé est borné à l'image, badges de catégorie et de masquage inchangés à l'œil. L'absence de test est justifiée, la mesure au navigateur est en `## Verify` (tranche 3).
- `row-slider.ts:138-143` — rendu correct à 375 et 1280 px. Par lecture du code seulement : le badge `z-20` vient après le bouton « Défiler vers la gauche », aussi `z-20`, et se peint donc au-dessus de son voile quand la rangée est défilée ; sans effet sur le clic (`pointer-events-none`). Le chiffre du Top 10 le fait déjà. Ce chiffre recouvre encore le début du titre à 1280 px, défaut préexistant.
- CA9 — formulations différentes des exemples de la Description : le sens est tenu et le critère 2.5.3 est mieux servi. L'utilisateur n'a pas répondu : à confirmer par lui.
- ADR-0023 — « proposé » : à faire accepter par l'utilisateur avant la fusion. Statut non modifié.

**Tests existants modifiés** (valeurs attendues relues une à une) : aucun affaiblissement.

- Contrat `rating` ajouté aux décomptes exacts : `account-deletion`, `recipe-copy-routes`, et de même `admin-account-delete`, `compose`, `recipe-hiding`, `votes-routes`.
- Champ disparu (CA7) : `recipe-copy.spec.ts`, `recipe-copy-routes.spec.ts` et `app.spec.ts` perdent 87 en entrée et en attendu ; `tags` garde la preuve de la mise à jour partielle, et `client-percentage.spec.ts` reprend le champ. `store.spec.ts` passe de `toMatchObject` à `toEqual` : renforcé.
- `http-recipe.gateway.spec.ts` : entrée enrichie, attendu inchangé, quatre cas ajoutés.
- `catalog.facade.spec.ts`, `catalog-page.spec.ts` : ordre du Top 10 changé par CA4, attendus exacts ; les autres rangées sont intactes.
- `recipe-feedback.spec.ts` : harnais seul, aucune valeur attendue modifiée (vérifié dans le diff).

**Tests notables** :

- ✨ `server/db/match-percentage-column.spec.ts` — retire réellement la colonne et compare chaque lecture ; l'absence de migration est prouvée par `drizzle-kit/api`.
- ✨ `server/recipes/client-percentage.spec.ts` — jeu de champs exact sur douze réponses, avec 73 en base pour distinguer une lecture d'un défaut.
- ✨ `recipe-detail-modal.spec.ts`, bloc « après un vote » — sépare l'état avant et après la réponse du serveur.

**Risque résiduel** (advisory, § 8) :

- réversibilité : `continu`, aucune migration · monitoring : Vercel Observability à mettre en place, une régression ne remontera que par un utilisateur.
- Après un rollback, un onglet resté sur le nouveau bundle voit le catalogue « indisponible » jusqu'au rechargement (assumé, ADR-0023).
- Migration « contract » future : deux temps obligatoires. `IN (…)` non borné tant que le catalogue n'est pas paginé.

**Non vérifié** : Postgres Neon réel (PGlite seulement) ; comportement en production et rollback réel ; lecteur d'écran réel ; contrastes non remesurés par cette revue (valeurs de `## Verify` reprises) ; RED de chaque tranche non rejoué ; badge au-dessus du bouton de défilement non observé ; titres similaires à 100 % sur 375 px.
