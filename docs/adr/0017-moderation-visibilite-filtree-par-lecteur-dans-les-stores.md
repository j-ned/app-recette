# ADR-0017 — Modération : masquage par horodatage, visibilité filtrée par lecteur dans chaque lecture des stores

- Statut : accepté (spec 004 bis, revue APPROVED le 2026-11-13)
- Amendé par : ADR-0019 (portée de liste distincte pour l'admin, spec 014)
- Date : 2026-11-12

## Context

La spec 004 bis permet à l'admin de **masquer** une recette ou un commentaire, puis de le
rétablir. Un contenu masqué disparaît de **toutes** les lectures publiques (catalogue, recherche,
filtres, fiche par id, « Titres similaires », commentaires paginés, compteurs), reste visible de son
**auteur** (avec un bandeau) et de l'**admin** (pour le rétablir) ; masquer ne supprime rien (votes,
favoris, commentaires conservés). CA8 exige que le filtrage soit garanti **au niveau des stores**,
pas seulement par l'interface.

État du code (vérifié sur `main` à `f3e698d`) :

- Les lectures passent par quatre ports injectés dans `createApp(deps)` (`RecipeStore`,
  `CommentStore`, `VoteStore`, `FavoriteStore`), chacun en deux implémentations (mémoire et
  Drizzle) soumises à une suite de contrat partagée (mémoire + PGlite migré).
- Ces lectures ne connaissent pas le lecteur : `getAll()`, `getById(id)`, `page(recipeId, …)`,
  `tally(recipeId, voter)`, `list(userId)`. Le lecteur n'intervient qu'en sortie, dans les vues pures
  (`toRecipeView`, `toCommentView`), pour calculer `canEdit` / `canDelete`.
- Les routes de retours (`feedback-routes.ts`) relisent la recette par `store.getById(id)` pour
  répondre 404 ; les stores de votes, commentaires et favoris vérifient l'existence de la recette
  **dans l'écriture elle-même** (`INSERT … SELECT … FROM recipes WHERE id = $1`, ADR-0015) et, en
  mémoire, par `recipes.getById`.
- « Titres similaires » et la page « Mes favoris » sont dérivés **côté front** du catalogue servi
  par `GET /api/recipes` ; « Mes recettes » lit `listOwnedBy(viewer.id)`.
- `Viewer` porte `role`, relu en base à chaque requête (ADR-0016).

Le risque à couvrir n'est pas la règle elle-même (trois lignes), mais **l'oubli d'un chemin** :
huit lectures publiques aujourd'hui, d'autres demain (agrégat groupé de votes, recherche plein
texte, flux), chacune pouvant fuiter un contenu masqué si le filtre vit à côté d'elle.

## Decision

1. **Modèle** : une colonne additive nullable `hidden_at timestamptz(3)` sur `recipes` et sur
   `recipe_comments` (migration `0009`), `NULL` = visible. Pas de colonne d'acteur : le journal
   d'administration porte qui a masqué (ADR-0016, décision 8). Index **partiels**
   `(hidden_at DESC, id DESC) WHERE hidden_at IS NOT NULL` pour la liste des contenus masqués ;
   les lectures publiques filtrent `hidden_at IS NULL` sur leurs index existants.
2. **Portée de lecture** : un type `ReadScope` (`server/moderation/read-scope.ts`) dérivé du
   lecteur par une seule fonction pure `readScopeOf(viewer)` :
   - `public` (visiteur) — ne voit que le non-masqué ;
   - `member` (`userId`) — le non-masqué, plus **ce dont il est l'auteur** ;
   - `unrestricted` (`role = 'admin'`) — tout.
     La règle tient en un prédicat unique par table : une recette est visible si `hidden_at IS NULL`
     ou si le lecteur en est le propriétaire ; un commentaire est visible si `hidden_at IS NULL` ou si
     le lecteur en est l'auteur, **et** si sa recette est visible du même lecteur. Deux traductions,
     et deux seulement : `isVisibleTo(scope, content)` (pur, implémentations mémoire) et
     `recipeVisibleTo(scope)` / `commentVisibleTo(scope)` (fragments `SQL` Drizzle,
     `server/db/visibility.ts`).
3. **La portée est un paramètre obligatoire de chaque lecture publique des ports** :
   `RecipeStore.getAll(scope)`, `getById(id, scope)` ; `CommentStore.page(recipeId, request, scope)`,
   `getById(id, scope)`, `create(…, scope)` ; `VoteStore.tally(recipeId, voter, scope)` (rend
   `null` si la recette n'est pas visible), `cast(…, scope)` ; `FavoriteStore.list(userId, scope)`,
   `add(…, scope)`, `merge(…, scope)`. Les écritures « existence vérifiée par l'insertion »
   (ADR-0015) ajoutent le prédicat de visibilité à leur `WHERE` : on ne vote pas, ne commente pas et
   ne met pas en favori ce qu'on ne peut pas voir. Aucune valeur par défaut : un appel sans portée ne
   compile pas, un nouvel appelant doit choisir, et un nouveau port de lecture se calque sur cette
   signature (vérifié par un test de type, cf. Consequences).
4. **Lectures non publiques nommées** : `listOwnedBy(ownerId, …)` (« Mes recettes ») est une lecture
   d'auteur par construction et n'a pas de portée ; les écritures par identifiant (`update`,
   `delete`, `remove`, `setHidden`) agissent après une décision prise sur une lecture **à portée** ;
   les vérifications d'existence internes des stores mémoire (émulation des clés étrangères) et les
   routes d'administration utilisent la constante `UNRESTRICTED_SCOPE`, seule autre source de
   portée que `readScopeOf`.
5. **Pas de réponse en cache partagé** : `GET /api/recipes` et `GET /api/recipes/:id` passent en
   `cache-control: no-store` (la réponse dépend désormais du rôle et de l'auteur, comme les
   commentaires et les votes).
6. **Routes de modération sous `/api/admin`** (`server/moderation/moderation-routes.ts`) : les routes
   d'auteur et de propriétaire restent inchangées (CA6) ; les actions de l'admin passent par
   `moderationAudit → adminLimit → requireAdmin → validate`, lisent en `UNRESTRICTED_SCOPE` et
   réutilisent la suppression existante (cascade Postgres, photo R2 du **propriétaire**).

## Consequences

- Un contenu masqué ne sort d'aucun store vers un lecteur qui ne doit pas le voir, quel que soit le
  handler qui l'appelle ; le front, « Titres similaires » et « Mes favoris » compris, n'a rien à
  filtrer (il reçoit déjà le bon catalogue).
- Preuves : (a) une **matrice de visibilité** dans chaque suite de contrat de store (mémoire +
  Postgres) — mêmes contenus masqués ou non, mêmes quatre lecteurs (visiteur, auteur, autre membre,
  admin), ensembles attendus écrits en clair ; (b) un balayage de **toutes** les routes de lecture
  publiques sur une recette masquée (`it.each`) ; (c) un test de type (`expectTypeOf`) qui épingle
  le paramètre `ReadScope` de chaque méthode de lecture des quatre ports : retirer la portée d'une
  signature casse `pnpm typecheck`.
- Le propriétaire d'une recette ne voit pas les commentaires masqués d'autrui sous sa recette (il
  n'en est pas l'auteur) : il ne peut donc plus les supprimer (404). Un auteur voit sa recette
  masquée partout où il lit le catalogue, bandeau compris.
- Une requête de catalogue ou de page de commentaires gagne une condition sur une colonne non
  indexée hors index partiel : sans effet mesurable au volume familial (le catalogue n'est pas
  paginé aujourd'hui, dette existante).
- **Retour arrière** : l'ancien code ignore `hidden_at` (Drizzle n'énumère que les colonnes
  déclarées, Zod élimine les clés inconnues). Un revert **rend donc publics** les contenus masqués :
  les rétablir ou les supprimer avant tout revert, ou corriger en avant. La colonne reste ; la
  retirer exige une migration dédiée, destructive.
- Tout futur port de lecture publique (agrégat de votes du catalogue, recherche serveur) doit
  recevoir une portée et s'ajouter à la matrice ; c'est le point d'attention de revue.

## Alternatives considered

- **Filtrage dans les handlers ou dans les vues** (`toRecipeView` rendrait `null`) : une ligne par
  route, oubli silencieux d'un chemin (les compteurs de votes, la mise en favori, la création de
  commentaire ne passent pas par une vue de recette). Contraire à CA8. Rejeté.
- **Vues Postgres ou Row-Level Security** (`SET LOCAL app.viewer = …`) : garantie au plus bas
  niveau, mais le pilote Neon HTTP ne tient pas de session entre requêtes, les implémentations
  mémoire n'en bénéficient pas (divergence de contrat), et l'identité du lecteur devrait traverser
  chaque appel de toute façon. Rejeté.
- **Deux méthodes par lecture** (`getAllPublic` / `getAllAsAdmin`) : multiplie les signatures, ne
  couvre pas le cas « auteur », et laisse la variante privilégiée appelable par erreur sans
  marquer l'intention. Rejeté au profit d'un paramètre unique et obligatoire.
- **Portée optionnelle avec défaut `public`** : sûre par défaut, mais un appelant qui oublie la
  portée prive silencieusement l'auteur ou l'admin de son contenu, et rien ne force la réflexion à
  chaque nouveau chemin. Rejeté.
- **Colonne `hidden_by` (acteur)** : redondante avec le journal ; clé étrangère vers `users` à
  traiter à la suppression d'un compte admin. Reportée avec la table d'audit (ADR-0016,
  Consequences).
- **Suppression logique générale** (`deleted_at`) : hors besoin — la suppression reste réelle
  (ADR-0015, décision 5) ; seul le masquage est réversible.
