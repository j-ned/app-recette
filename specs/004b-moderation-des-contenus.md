# 004 bis — Modération des contenus

## Description

### Contexte

La spec 004 a posé le rôle `admin` en base (ADR-0016) et l'espace `/admin` pour gérer les
comptes. Aucun contenu n'est encore modérable :

- un commentaire ne peut être retiré que par son auteur ou par le propriétaire de la recette
  (spec 012) ; sous une recette de démonstration, sans propriétaire, personne ne peut le
  retirer (ADR-0015) ;
- une recette ne peut être modifiée ou supprimée que par son auteur (ADR-0004) ; les recettes de
  démonstration, sans propriétaire, sont en lecture seule pour tout le monde.

Cette spec donne à l'admin les moyens de modérer recettes et commentaires.

### Décisions de l'utilisateur

- 2026-11-11 (cadrage de la 004) : l'admin peut supprimer tout commentaire, supprimer toute
  recette, modifier les recettes de démonstration et masquer un contenu sans le supprimer ; la
  modération fait l'objet de cette spec distincte de la 004.
- 2026-11-12 :
  - le masquage s'applique aux **recettes et aux commentaires** ; un contenu masqué peut être
    **rétabli** ;
  - un contenu masqué n'est plus visible du public ; son **auteur** le voit encore, avec un
    bandeau « masqué par la modération » ; l'**admin** le voit aussi, pour le rétablir ;
  - l'admin modère **depuis la fiche recette** (boutons sur la recette et sur chaque
    commentaire) ; `/admin` gagne une liste « Contenus masqués » pour les retrouver et les
    rétablir ;
  - l'admin ne modifie que les **recettes de démonstration** ; les recettes des utilisateurs
    restent à leur auteur (l'admin peut les masquer ou les supprimer, pas les réécrire).
- 2026-11-12, après le plan technique :
  - aucun écran « Modifier une recette » n’existe : la 004 bis ne livre que la **route serveur**
    de modification des recettes de démonstration ; l’écran viendra avec une spec dédiée
    « Modifier une recette » (auteur et admin) ;
  - l’auteur voit aussi sa recette masquée **dans le catalogue**, avec le badge : une seule règle
    de visibilité pour toutes les lectures ;
  - un commentaire masqué reste **invisible pour le propriétaire de la recette** (seuls son
    auteur et l’admin le voient) ;
  - la liste « Contenus masqués » plafonnée à **50 pages (1 000 contenus)** convient.

### Critères d'acceptation

- **CA1 — Supprimer un commentaire** : l'admin supprime n'importe quel commentaire, sous
  n'importe quelle recette (démonstration comprise), après la modale de confirmation maison
  (spec 011) ; toast de résultat (spec 009) ; la liste se met à jour.
- **CA2 — Supprimer une recette** : l'admin supprime n'importe quelle recette (démonstration ou
  recette d'un utilisateur), après confirmation ; la suppression emporte ce qu'emporte déjà la
  suppression par l'auteur (photo R2, favoris, commentaires, votes) ; toast ; la fiche se ferme
  et le catalogue se met à jour.
- **CA3 — Modifier une recette de démonstration** : l'admin modifie une recette sans
  propriétaire avec le même formulaire que l'auteur ; la recette reste sans propriétaire ;
  l'admin ne peut **pas** modifier la recette d'un utilisateur (403 côté serveur, aucune action
  proposée côté interface).
- **CA4 — Masquer et rétablir** :
  - l'admin masque une recette ou un commentaire, puis peut le rétablir ;
  - un contenu masqué disparaît de toutes les lectures publiques : catalogue, recherche, filtres,
    fiche (lien direct compris : « introuvable » pour le public), « Titres similaires »,
    commentaires, compteurs ;
  - son auteur le voit encore là où il voit ses contenus (fiche, « Mes recettes », ses
    commentaires), avec le bandeau « Masqué par la modération » ; il ne peut pas le rétablir
    lui-même ;
  - l'admin le voit partout, avec le même bandeau et l'action « Rétablir » ;
  - masquer ne supprime rien : votes, favoris et commentaires sont conservés et réapparaissent
    au rétablissement.
- **CA5 — Liste des contenus masqués** : `/admin` affiche une liste paginée des contenus
  masqués (type, titre ou extrait, auteur, date du masquage), avec « Rétablir » et un lien vers
  le contenu.
- **CA6 — Autorisation** : toutes les actions de modération sont vérifiées côté serveur à chaque
  requête (rôle `admin` relu en base, ADR-0016) : 401 sans session, 403 sans le rôle, 404 pour
  un contenu inconnu ; les droits existants de l'auteur et du propriétaire sont inchangés.
- **CA7 — Traçabilité** : chaque action de modération est journalisée côté serveur (qui, quoi,
  sur quel contenu, quand), sans le texte du contenu ni PII superflue, comme les actions admin
  de la 004.
- **CA8 — Serveur et base** :
  - routes Hono validées par Zod, erreurs RFC 9457, limite de débit, CSRF par `Origin` ;
  - migration **additive** (marque de masquage sur `recipes` et `recipe_comments`), répétée sur
    une branche Neon jetable puis appliquée en production **avant** la fusion, avec l'accord de
    l'utilisateur ; l'ancien code doit rester correct sur le nouveau schéma ;
  - aucune lecture publique non filtrée : le filtrage du masquage est garanti au niveau des
    stores, pas seulement de l'interface.
- **CA9 — Accessibilité, rendu, poids** : aucune violation axe, contraste AA, parcours clavier,
  rendu à 1280 et 375 px ; le bundle initial (994,81 kB pour 1 MB) n'est pas relevé : le code
  propre à l'admin reste dans des chunks chargés à la demande.

### Hors périmètre

- Signalement d'un contenu par les utilisateurs, file de signalements.
- Notification de l'auteur (email ou toast) lors d'un masquage ou d'une suppression.
- Motif de masquage visible de l'auteur.
- Modification par l'admin des recettes appartenant à un utilisateur, ou des commentaires.

## Plan technique

Décision structurante : cf. ADR-0017 (`docs/adr/0017-moderation-visibilite-filtree-par-lecteur-dans-les-stores.md`).
S'appuie sur ADR-0004 (autorisation par auteur), ADR-0009 (cascade de suppression), ADR-0014
(`ConfirmationFacade`), ADR-0015 (existence vérifiée par l'insertion, curseur), ADR-0016
(`requireAdmin`, `adminAudit`, `Viewer.role` relu en base, `adminLimit`).

### 1. Architecture

```
Lecteur ── loadViewer / requireUser ── readScopeOf(viewer) : public | member(userId) | unrestricted
                                              │  (seule fabrique, + UNRESTRICTED_SCOPE pour l'admin
                                              │   et l'émulation de clés étrangères en mémoire)
GET /api/recipes(?q,category) · GET /api/recipes/:id · GET /api/me/favorites · PUT …/favorites/:id
GET|POST /api/recipes/:id/comments · GET /api/recipes/:id/votes · PUT|DELETE …/vote
                                              ▼  portée obligatoire sur chaque lecture
RecipeStore.getAll/getById · CommentStore.page/getById/create · VoteStore.tally/cast
FavoriteStore.list/add/merge
     mémoire : isVisibleTo(scope, …)          Drizzle : recipeVisibleTo(scope) / commentVisibleTo(scope)
                                              ▼
recipes.hidden_at · recipe_comments.hidden_at (0009, additive, index partiels)

/api/admin (moderationRoutes) : moderationAudit → adminLimit → requireAdmin → validate → 404 → 403
  PUT|DELETE recipes/:id/hidden · PUT|DELETE comments/:id/hidden · DELETE recipes/:id
  DELETE comments/:id · PUT recipes/:id (démonstration seule) · GET hidden?page=
     removeRecipe (partagé avec la route d'auteur) · decideModeratorEdit · mergeHiddenPage
     AccountAdministration.namesOf (noms des propriétaires, une requête)

Front
  app.html ── RecipeDetailModal (eager)
     ├─ HiddenNotice (shared/ui, eager, minuscule)        ← bandeau auteur + admin
     ├─ @if (isAdmin) @defer → RecipeModeration ── ModerationFacade ── ModerationGateway (chunk)
     ├─ @defer RecipeFeedback (chunk existant)
     │     └─ CommentItem ── HiddenNotice ; @if (moderator) @defer → CommentModeration
     └─ SimilarRecipes (extrait de la fiche)
  /admin (chunk lazy) ── AdminPage ── HiddenContentSection ── HiddenContentFacade ── ModerationGateway
  RecipeService (eager) : replaceRecipe / forgetRecipe (mise à jour locale du catalogue et de la fiche)
```

- **Serveur** : la visibilité est une propriété des **ports de lecture** (ADR-0017) : la portée est
  un paramètre obligatoire, un seul prédicat par table, traduit en mémoire et en SQL. Les handlers
  ne filtrent rien eux-mêmes ; ils dérivent la portée du `Viewer` et la transmettent. Les routes
  d'auteur et de propriétaire ne changent que par la portée passée à leur relecture (un contenu
  masqué est « introuvable » pour qui ne le voit pas : 404 avant 403, ordre ADR-0004 inchangé).
- **Modération** : sous-routeur `moderationRoutes(deps)` monté par `app.route('/api/admin', …)` à
  côté d'`adminRoutes` (même préfixe, même budget `admin`, même garde), fichier distinct
  (`admin-routes.ts` traite des comptes). Logique pure séparée : `decideModeratorEdit`,
  `mergeHiddenPage`, `excerptOf`, `toHiddenContentView`.
- **Suppression réutilisée** : le corps de `DELETE /api/recipes/:id` (`store.delete` puis
  `photos.discard(owner, 'recipe', imageUrl)`) sort dans `removeRecipe` ; la route d'auteur et
  la route d'admin l'appellent. La photo est rattachée au **propriétaire** de la recette
  (`recipe.ownerId`), jamais à l'acteur : une recette de démonstration (`ownerId` nul) n'a pas de
  photo hébergée à effacer. Cascade Postgres inchangée (favoris, votes, commentaires).
- **Front** : tout ce qui **agit** (gateway HTTP, facade, boutons, liste `/admin`) vit dans
  `features/moderation/` et n'est atteint que par un `@defer` gardé par `isAdmin()` ou par le chunk
  `/admin` ; seul ce qui **affiche** l'état masqué (champ `hiddenAt` des schémas, `HiddenNotice`,
  deux méthodes de `RecipeService`) entre dans le bundle initial.
- **Frontière presenter / view-model** : `toHiddenContentRow` (pur, `features/moderation/domain`)
  pour la liste admin, `toCommentRow` gagne `hidden` ; la facade porte les `computed` d'écran
  (précédent specs 004 et 012), pas de classe presenter. Les composants ne gardent que la glue
  DOM (focus, `@defer`).
- **Dette `recipe-detail-modal.ts` (393 lignes)** : la fiche gagne le bandeau et un bloc différé
  (~10 lignes) ; « Titres similaires » (template ~45 lignes + `computed`) en sort dans
  `features/recipes/ui/similar-recipes.ts`. Solde attendu ≈ −40 lignes ; le reste de la dette
  (ingrédients, étapes, portions) reste hors périmètre.
- **Landmarks** : rien de neuf. `HiddenContentSection` est une `<section aria-labelledby>` avec
  `h2` dans la page `/admin` existante ; aucun `header`/`main`/`footer`.

### 2. Fichiers à créer / modifier

Serveur :

| Fichier                                                                               | Action           | Rôle                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/db/schema.ts`                                                                 | modifier         | `recipes.hiddenAt`, `recipeComments.hiddenAt` (`timestamp(3) with time zone`, nullable) + deux index partiels (cf. § 3).                                                                                          |
| `server/db/migrations/0009_*.sql` + `meta/0009_snapshot.json` + `meta/_journal.json`  | générer          | `pnpm db:generate`, jamais écrits à la main ; SQL relu contre le contrat § 3.                                                                                                                                     |
| `server/db/migrations.spec.ts`                                                        | modifier (qa)    | Colonnes, nullabilité, index partiels, application sur 0000 → 0008 sans perte.                                                                                                                                    |
| `server/moderation/read-scope.ts`                                                     | créer            | `ReadScope`, `readScopeOf(viewer)`, `UNRESTRICTED_SCOPE`, `isVisibleTo(scope, { hiddenAt, authorId })` (pur).                                                                                                     |
| `server/db/visibility.ts`                                                             | créer            | `recipeVisibleTo(scope)`, `commentVisibleTo(scope)` : fragments `SQL \| undefined` Drizzle, miroirs du prédicat pur.                                                                                              |
| `server/store.ts`                                                                     | modifier         | `StoredRecipe.hiddenAt` ; `getAll(scope)`, `getById(id, scope)`, `setHidden`, `listHidden`, `countHidden` ; implémentation mémoire.                                                                               |
| `server/db/drizzle-store.ts`                                                          | modifier         | Idem en Drizzle ; `toStoredRecipe` / `toRow` portent `hiddenAt`.                                                                                                                                                  |
| `server/feedback/comment-store.ts`, `server/db/drizzle-comment-store.ts`              | modifier         | `StoredComment.hiddenAt` ; `page(…, scope)`, `getById(id, scope)`, `create(…, scope)`, `setHidden`, `listHidden`, `countHidden`.                                                                                  |
| `server/feedback/vote-store.ts`, `server/db/drizzle-vote-store.ts`                    | modifier         | `tally(recipeId, voter, scope): VoteTally \| null`, `cast(…, scope)`.                                                                                                                                             |
| `server/favorites/favorite-store.ts`, `server/db/drizzle-favorite-store.ts`           | modifier         | `list(userId, scope)`, `add(…, scope)`, `merge(…, scope)`.                                                                                                                                                        |
| `server/recipes/recipe-view.ts`                                                       | modifier         | Vue : `hiddenAt` (ISO ou `null`).                                                                                                                                                                                 |
| `server/feedback/comment-view.ts`                                                     | modifier         | Vue : `hiddenAt`.                                                                                                                                                                                                 |
| `server/recipes/recipe-removal.ts`                                                    | créer            | `removeRecipe({ store, photos }, recipe)` : suppression + photo du propriétaire ; rend `boolean`.                                                                                                                 |
| `server/app.ts`                                                                       | modifier         | Portée sur catalogue, fiche, `writeAsAuthor`, favoris ; `cache-control: no-store` sur `GET /api/recipes(/:id)` ; route d'auteur `DELETE` via `removeRecipe` ; montage `moderationRoutes`.                         |
| `server/feedback/feedback-routes.ts`                                                  | modifier         | Portée sur toutes les lectures et sur `create` / `cast` ; `tally` `null` → 404 (plus de relecture séparée de la recette pour les votes).                                                                          |
| `server/moderation/moderation-decision.ts`                                            | créer            | `decideModeratorEdit(recipe \| null)` → `not-found` \| `owned` \| `allowed`.                                                                                                                                      |
| `server/moderation/hidden-content.ts`                                                 | créer            | `excerptOf(body)`, `mergeHiddenPage(...)`, `toHiddenContentView(...)` (purs).                                                                                                                                     |
| `server/moderation/moderation-routes.ts`                                              | créer            | Les 8 routes de modération (cf. § 4).                                                                                                                                                                             |
| `server/admin/account-administration.ts`, `server/auth/better-auth-administration.ts` | modifier         | `namesOf(ids: readonly AccountId[]): Promise<ReadonlyMap<AccountId, string>>` (un `findMany` `in`, précédent `activeSessionCounts`).                                                                              |
| `server/images/photo-library.ts`                                                      | modifier         | `isHosted(url): boolean` (enveloppe `hostedPhotoAt(url, publicBaseUrl) !== null`).                                                                                                                                |
| `server/security-log.ts`                                                              | modifier         | `ModerationAuditEvent` dans `SecurityEvent` ; `moderationAudit(action)` à côté d'`adminAudit`.                                                                                                                    |
| `server/testing/moderation.ts`                                                        | créer (qa)       | `moderationScene` (PGlite, stores Drizzle **et** auth sur la même base), `hide(...)`, jeu « matrice de visibilité ».                                                                                              |
| Specs (qa)                                                                            | créer / modifier | `server/moderation/*.spec.ts`, contrats `store` / `comment-store` / `vote-store` / `favorite-store`, sweep des appels sans portée dans les specs existantes, `security-log.spec.ts`, builders (`hiddenAt: null`). |

Partagé :

| Fichier                                                  | Action   | Rôle                                                                          |
| -------------------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| `src/app/core/models/recipe.model.ts`                    | modifier | `RecipeSchema` gagne `hiddenAt: z.iso.datetime().nullable()`.                 |
| `src/app/core/models/recipe-comment.model.ts`            | modifier | `RecipeCommentSchema` gagne `hiddenAt`.                                       |
| `src/app/core/models/moderation.model.ts` (+ `.spec.ts`) | créer    | `HiddenContentSchema`, `HiddenContentPageSchema`, `HiddenContentQuerySchema`. |

Front :

| Fichier                                                                                        | Action     | Rôle                                                                                                                             |
| ---------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/shared/ui/hidden-notice.ts`                                                           | créer      | `HiddenNotice` : bandeau (`variant: 'banner'`) ou badge (`'badge'`) « Masqué par la modération », présentationnel.               |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts`                                | modifier   | Bandeau si `hiddenAt` ; `@if (isAdmin()) { @defer (on immediate) { <app-recipe-moderation> } }` ; « Titres similaires » extrait. |
| `src/app/features/recipes/ui/similar-recipes.ts`                                               | créer      | Extraction à comportement constant (entrée `recipe`, lecture de `RecipeService.recipes()`).                                      |
| `src/app/components/row-slider/row-slider.ts`                                                  | modifier   | Badge sur la carte d'une recette masquée.                                                                                        |
| `src/app/features/recipes/catalog.facade.ts`                                                   | modifier   | `heroRecipe` ignore les recettes masquées (vitrine).                                                                             |
| `src/app/features/account/ui/my-recipes-page.ts`                                               | modifier   | Badge sur la recette masquée.                                                                                                    |
| `src/app/core/services/recipe.service.ts`                                                      | modifier   | `replaceRecipe(recipe)`, `forgetRecipe(id)` ; `deleteRecipe` réutilise `forgetRecipe`.                                           |
| `src/app/features/recipe-feedback/domain/comment-row.ts`                                       | modifier   | `hidden: boolean`.                                                                                                               |
| `src/app/features/recipe-feedback/domain/comment-change.ts`                                    | créer      | `CommentChange = { kind: 'replaced'; comment: RecipeComment } \| { kind: 'removed'; id: string }` (type seul).                   |
| `src/app/features/recipe-feedback/domain/comment-deletion.ts`                                  | modifier   | `commentDeletionRequest(comment: Pick<RecipeComment, 'canEdit' \| 'authorName'>)` (réutilisé par la modération).                 |
| `src/app/features/recipe-feedback/recipe-comments.facade.ts`                                   | modifier   | `apply(change: CommentChange)` : remplace ou retire la ligne chargée.                                                            |
| `src/app/features/recipe-feedback/ui/recipe-feedback.ts`, `comment-list.ts`, `comment-item.ts` | modifier   | `moderator` (= `session.isAdmin()`) et `moderated` descendus ; bandeau ; bloc différé `CommentModeration`.                       |
| `src/app/features/moderation/domain/moderation.gateway.ts`                                     | créer      | Port abstrait `ModerationGateway`.                                                                                               |
| `src/app/features/moderation/moderation-notices.ts` (+ spec)                                   | créer      | Toasts de succès, `moderationFailureNotice(cause)`.                                                                              |
| `src/app/features/moderation/domain/hidden-content-row.ts` (+ spec)                            | créer      | `toHiddenContentRow(item)` : view-model d'une ligne de la liste.                                                                 |
| `src/app/features/moderation/infra/http-moderation.gateway.ts` (+ spec)                        | créer      | `HttpModerationGateway` (Zod sur chaque réponse).                                                                                |
| `src/app/features/moderation/moderation.facade.ts`                                             | créer      | `ModerationFacade` (instance par composant) : actions sur recette et commentaire.                                                |
| `src/app/features/moderation/hidden-content.facade.ts`                                         | créer      | `HiddenContentFacade` : page, pagination, rétablir, ouvrir la fiche.                                                             |
| `src/app/features/moderation/ui/recipe-moderation.ts` (+ spec)                                 | créer      | Boutons de la fiche (admin).                                                                                                     |
| `src/app/features/moderation/ui/comment-moderation.ts` (+ spec)                                | créer      | Boutons d'un commentaire (admin).                                                                                                |
| `src/app/features/moderation/ui/hidden-content-section.ts`, `hidden-content-table.ts` (+ spec) | créer      | Section « Contenus masqués » de `/admin`.                                                                                        |
| `src/app/features/admin/ui/accounts-pagination.ts` → `admin-pagination.ts`                     | renommer   | Entrée `label` (`'Pages des comptes'`, `'Pages des contenus masqués'`) ; réutilisée par les deux sections.                       |
| `src/app/features/admin/ui/admin-page.ts`                                                      | modifier   | Rend `<app-hidden-content-section />` sous la section Comptes.                                                                   |
| `src/app/features/moderation/testing/moderation-http.ts`                                       | créer (qa) | `aHiddenRecipe()`, `aHiddenComment()`, `aHiddenContentPage()`, matchers de requêtes.                                             |
| Builders front (qa)                                                                            | modifier   | `recipe.builder.ts`, `feedback-http.ts` : `hiddenAt: null` par défaut.                                                           |

### 3. Modèles de données

**Base (`server/db/schema.ts`)** :

```ts
// recipes
hiddenAt: timestamp('hidden_at', { withTimezone: true, precision: 3 }),
// … index
index('recipes_hidden_at_idx')
  .on(t.hiddenAt.desc(), t.id.desc())
  .where(sql`${t.hiddenAt} IS NOT NULL`),
// recipe_comments : même colonne, index 'recipe_comments_hidden_at_idx' identique
```

- **Contrat SQL attendu de `0009`** (vérifier le fichier généré, sinon corriger le schéma et
  régénérer) : `ALTER TABLE "recipes" ADD COLUMN "hidden_at" timestamp (3) with time zone`, idem
  pour `"recipe_comments"`, deux `CREATE INDEX … WHERE … IS NOT NULL`. **Aucun** `DROP`, aucun
  `ALTER COLUMN`, aucun défaut, aucune autre table. Expand pur : les lignes existantes sont
  visibles (`NULL`) ; l'ancien code n'énumère pas la colonne (Drizzle) et Zod l'ignorerait.
- `CREATE INDEX` sans `CONCURRENTLY` : index partiels sur zéro ligne, tables de quelques centaines
  de lignes, verrou de l'ordre de la milliseconde (drizzle-kit ne génère pas `CONCURRENTLY`).
- Précision `3` : horodatage fourni par la `Clock` injectée en millisecondes, relu identique
  (précédent `recipe_comments.created_at`, ADR-0015).

**Portée** (`server/moderation/read-scope.ts`) — contrainte structurelle encodée dans le type :

```ts
export type ReadScope =
  | { readonly kind: 'public' }
  | { readonly kind: 'member'; readonly userId: UserId }
  | { readonly kind: 'unrestricted' };
```

- `readScopeOf(viewer: Viewer): ReadScope` — `anonymous` → `public` ; `user` `admin` →
  `unrestricted` ; `user` → `member`. Surcharge `readScopeOf(admin: AdminViewer)` typée
  `{ kind: 'unrestricted' }`.
- `UNRESTRICTED_SCOPE` : constante, réservée à `moderationRoutes` et aux vérifications d'existence
  internes des stores mémoire (émulation des clés étrangères).
- `isVisibleTo(scope, { hiddenAt: string | null; authorId: UserId | null }): boolean` —
  `unrestricted` → vrai ; sinon `hiddenAt === null` ou (`member` et `authorId === scope.userId`).
  Pour une recette, `authorId` = `ownerId` ; pour un commentaire, l'appelant combine avec la
  visibilité de sa recette.
- SQL (`server/db/visibility.ts`) : `recipeVisibleTo(scope)` → `undefined` (unrestricted) |
  `isNull(recipes.hiddenAt)` | `or(isNull(recipes.hiddenAt), eq(recipes.ownerId, userId))` ;
  `commentVisibleTo(scope)` → même forme sur `recipeComments.hiddenAt` / `authorId`, toujours
  **conjoint** à `recipeVisibleTo(scope)` par une jointure `recipes`.

**Ports serveur** (signatures complètes ; `scope` sans défaut, ADR-0017 décision 3) :

- `StoredRecipeSchema` gagne `hiddenAt: z.iso.datetime().nullable()` ; `create` écrit `null` ;
  `UpdateRecipeSchema` ne le contient pas (l'admin et l'auteur ne le réécrivent pas par `update`).
- `RecipeStore` : `getAll(scope)`, `getById(id, scope)`, `listOwnedBy(ownerId, limit)` (inchangé,
  lecture d'auteur), `create`, `update`, `delete`, `deleteAllOwnedBy` (inchangés),
  `setHidden(id, hidden: { at: Date } | null): Promise<StoredRecipe | null>` — masquer une recette
  déjà masquée **garde** sa date (`COALESCE(hidden_at, $at)`), rétablir écrit `NULL` ; `null` si
  inconnue. `listHidden(limit): Promise<readonly StoredRecipe[]>` (masquées, `hidden_at DESC, id
DESC`), `countHidden(): Promise<number>`.
- `StoredCommentSchema` gagne `hiddenAt` ; `CommentStore` : `page(recipeId, request, scope)` (rend
  une page vide si la recette n'est pas visible), `getById(id, scope)`, `create(recipeId, author,
input, at, scope)` (`null` si recette invisible : `INSERT … SELECT … WHERE id = $1 AND
recipeVisibleTo(scope)`), `update`, `remove`, `clearAuthoredBy` (inchangés), `setHidden(id,
hidden)`, `listHidden(limit)`, `countHidden()`.
- `VoteStore` : `tally(recipeId, voter, scope): Promise<VoteTally | null>` (`null` si la recette
  n'est pas visible ; Drizzle : `FROM recipes LEFT JOIN recipe_votes … WHERE recipes.id = $1 AND
visible GROUP BY recipes.id`, une requête), `cast(userId, recipeId, value, scope)`, `retract`,
  `clear` (inchangés).
- `FavoriteStore` : `list(userId, scope)` (jointure `recipes` visible), `add(userId, recipeId,
scope)`, `merge(userId, ids, scope)` (prédicat dans `insertExisting`), `remove`, `clear`
  (inchangés). Un favori sur une recette masquée **reste en base** et réapparaît au rétablissement.
- `ModeratorEditDecision = { kind: 'not-found' } | { kind: 'owned' } | { kind: 'allowed'; recipe: StoredRecipe }`
  — `decideModeratorEdit(recipe)` : `ownerId !== null` → `owned`.
- `AccountAdministration.namesOf(ids: readonly AccountId[]): Promise<ReadonlyMap<AccountId, string>>`
  — vide sans requête si `ids` est vide ; `limit: ids.length`.
- `PhotoLibrary.isHosted(url: string): boolean`.

**Audit** (`server/security-log.ts`) :

```ts
type ModerationAction =
  | 'admin-recipe-hide'
  | 'admin-recipe-restore'
  | 'admin-recipe-delete'
  | 'admin-recipe-edit'
  | 'admin-comment-hide'
  | 'admin-comment-restore'
  | 'admin-comment-delete'
  | 'admin-hidden-list';
/** Identifiants opaques seulement : ni titre, ni texte, ni nom d'auteur. */
export interface ModerationAuditEvent {
  readonly action: ModerationAction;
  readonly outcome: 'succeeded' | 'refused';
  readonly actorId?: UserId;
  readonly contentId?: string; // paramètre `:id` s'il passe `IdParamSchema`
  readonly at: string;
}
```

`SecurityEvent = AccountSecurityEvent | AdminAuditEvent | ModerationAuditEvent`. `moderationAudit`
partage `outcomeOf` / `recordOrReport` avec `adminAudit` (mêmes règles : 2xx `succeeded`, 4xx
`refused`, 3xx/5xx rien ; lu avant `next()`).

**Schémas partagés** (types par `z.infer`, `.readonly()` sur les sorties) :

- `RecipeSchema` : `+ hiddenAt: z.iso.datetime().nullable()` (requis : l'API le renvoie toujours).
- `RecipeCommentSchema` : `+ hiddenAt: z.iso.datetime().nullable()`.
- `moderation.model.ts` :
  - `HiddenContentSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('recipe'), id: z.string().min(1), title: z.string(), authorName: z.string().nullable(), hiddenAt: z.iso.datetime() }), z.object({ kind: z.literal('comment'), id: z.string().min(1), recipeId: z.string().min(1), excerpt: z.string(), authorName: z.string(), hiddenAt: z.iso.datetime() })])`
    — `authorName: null` = recette de démonstration.
  - `HiddenContentPageSchema = z.object({ items: z.array(HiddenContentSchema).readonly(), total, page, pageSize })` (mêmes bornes que `AdminAccountPageSchema`).
  - `HIDDEN_CONTENT_MAX_PAGE = 50` ; `HiddenContentQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(HIDDEN_CONTENT_MAX_PAGE).default(1) })` ; taille de page : `ADMIN_PAGE_SIZE` (20, réutilisé de `admin-account.model.ts`).
- `excerptOf(body)` : 120 points de code au plus (`Array.from`), `…` ajouté si coupé, espaces
  blancs consécutifs réduits à un. Le texte complet n'est servi qu'à l'admin, jamais journalisé.

**Immutabilité** : tous les nouveaux types `readonly` / `ReadonlyArray` ; facades exposées en
`Signal<T>` (`computed` / `.asReadonly()`), jamais `WritableSignal`.

### 4. API, réactivité et comportements

**Lectures publiques** (aucune nouvelle route ; la portée vient de `readScopeOf(c.var.viewer)`) :

| Route                                                          | Effet sur un contenu masqué, pour qui ne le voit pas                               |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `GET /api/recipes?q=&category=`                                | absent du tableau (`getAll(scope)` avant `matchesQuery`) ; `no-store`.             |
| `GET /api/recipes/:id`                                         | 404 ; `no-store`.                                                                  |
| `GET /api/recipes/:id/comments`                                | recette masquée → 404 ; commentaire masqué → absent de la page (curseur inchangé). |
| `GET /api/recipes/:id/votes`                                   | 404 (`tally` → `null`).                                                            |
| `PUT` / `DELETE /api/recipes/:id/vote`                         | 404 (`cast` → `false` ; `DELETE` : `tally` → `null`, rien retiré).                 |
| `POST /api/recipes/:id/comments`                               | 404 (`create` → `null`).                                                           |
| `PATCH` / `DELETE /api/comments/:id`                           | 404 (`getById(id, scope)` → `null`), y compris pour le propriétaire de la recette. |
| `PUT` / `DELETE /api/recipes/:id`                              | 404 pour un autre que l'auteur (`writeAsAuthor` relit en portée).                  |
| `GET /api/me/favorites`, `POST …/merge`, `PUT …/favorites/:id` | id absent / 404 ; la ligne de favori est conservée.                                |
| `GET /api/me/recipes` (« Mes recettes »)                       | inchangé : l'auteur reçoit ses recettes masquées, `hiddenAt` renseigné.            |

L'auteur (`member`) et l'admin (`unrestricted`) reçoivent le contenu avec `hiddenAt` ; l'auteur
conserve ses droits (modifier, supprimer) ; aucune route ne lui permet de rétablir.

**Routes de modération** (`/api/admin`, toutes : `moderationAudit(action)` → `adminLimit` →
`requireAdmin` → `validate(...)` ; lecture en `UNRESTRICTED_SCOPE` ; 404 problem+json pour un id
inconnu) :

| Route                                     | Audit                   | Réponses                                                                                                                                                                                        |
| ----------------------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUT /recipes/:id/hidden`                 | `admin-recipe-hide`     | 200 `Recipe` (vue de l'admin, `hiddenAt` posé, date d'origine gardée si déjà masquée) ; 401 ; 403 ; 404 ; 429.                                                                                  |
| `DELETE /recipes/:id/hidden`              | `admin-recipe-restore`  | 200 `Recipe` (`hiddenAt: null`, idempotent) ; 401 ; 403 ; 404 ; 429.                                                                                                                            |
| `PUT /comments/:id/hidden`                | `admin-comment-hide`    | 200 `RecipeComment` (vue de l'admin) ; 401 ; 403 ; 404 ; 429.                                                                                                                                   |
| `DELETE /comments/:id/hidden`             | `admin-comment-restore` | 200 `RecipeComment` ; 401 ; 403 ; 404 ; 429.                                                                                                                                                    |
| `DELETE /recipes/:id`                     | `admin-recipe-delete`   | 204 ; 401 ; 403 ; 404 ; 429.                                                                                                                                                                    |
| `DELETE /comments/:id`                    | `admin-comment-delete`  | 204 ; 401 ; 403 ; 404 ; 429.                                                                                                                                                                    |
| `PUT /recipes/:id` (`UpdateRecipeSchema`) | `admin-recipe-edit`     | 200 `Recipe` ; 400 ; 401 ; 403 (rôle, ou `{ code: 'OWNED_RECIPE', title: 'Recette d’un membre : seul son auteur la modifie' }`) ; 404 ; 413 ; 422 `{ code: 'HOSTED_PHOTO_UNSUPPORTED' }` ; 429. |
| `GET /hidden?page=`                       | `admin-hidden-list`     | 200 `HiddenContentPage`, `no-store` ; 400 ; 401 ; 403 ; 429.                                                                                                                                    |

- **Ordre** : 401 / 403 (rôle) avant toute validation (précédent ADR-0016) ; puis existence (404)
  avant droit (403 `OWNED_RECIPE`) ; puis écriture.
- **Horodatage** : `setHidden(id, { at: new Date(clock.now()) })` (`Clock` de `AppDeps`).
- **Supprimer une recette** : `removeRecipe({ store, photos }, recipe)` — `store.delete(id)` puis,
  si `recipe.ownerId !== null`, `photos?.discard(recipe.ownerId, 'recipe', recipe.imageUrl)`. La
  route d'auteur garde son comportement (son `viewer.id` est l'`ownerId`).
- **Supprimer un commentaire** : `comments.remove(id)` après `getById(id, UNRESTRICTED_SCOPE)`.
- **Modifier une recette de démonstration** : `decideModeratorEdit` ; si `patch.imageUrl` est
  défini, différent de l'actuel et `photos?.isHosted(patch.imageUrl)` → 422 (une photo hébergée
  appartiendrait au compte admin et partirait avec lui, ADR-0011) ; sinon `store.update(id, patch)`.
  `ownerId` reste `null` (le schéma de mise à jour ne le contient pas).
- **Liste des masqués** : `n = page × ADMIN_PAGE_SIZE` ; `listHidden(n)` sur les deux stores en
  parallèle, `countHidden()` sur les deux ; `mergeHiddenPage(recipes, comments, { offset: n −
20, limit: 20 })` trie par `hiddenAt` décroissant, puis type (`recipe` avant `comment`), puis
  `id` décroissant, et découpe ; `total` = somme. Noms des propriétaires : `administration.namesOf`
  sur les `ownerId` non nuls de la page (une requête). Au plus 1 000 lignes lues par store et par
  requête (page ≤ 50) — borne explicite, cf. § 9.
- **Pas de lecture de contenu dans le journal** : `contentId` seul ; ni titre, ni extrait.

**Front — réactivité et comportements** (signals d'abord ; `rxResource` / `firstValueFrom` comme
les facades existantes, la gateway rend des `Observable`) :

- `RecipeService` : `replaceRecipe(recipe)` remplace la recette dans `catalogue` (si chargé) et dans
  `selectedRecipe` si c'est elle ; `forgetRecipe(id)` la retire du catalogue et ferme la fiche si
  c'est elle (code extrait du succès de `deleteRecipe`, qui l'appelle).
- `ModerationFacade` (`@Injectable()`, fournie par `RecipeModeration` et par `CommentModeration`,
  avec `{ provide: ModerationGateway, useClass: HttpModerationGateway }`) :
  - `busy: Signal<boolean>` ; une action en vol ignore les suivantes ;
  - `toggleRecipe(recipe)` → `hideRecipe` / `restoreRecipe` selon `recipe.hiddenAt` ; succès →
    `recipeService.replaceRecipe(updated)` + toast ; pas de confirmation (réversible) ;
  - `deleteRecipe(recipe)` → `confirmations.ask(recipeDeletionRequest(recipe.title))` (réutilisé)
    puis requête ; succès → `forgetRecipe(id)` + toast « Recette supprimée. » ;
  - `toggleComment(row)` → `Promise<CommentChange | null>` (`replaced`) ; `deleteComment(row)` →
    `commentDeletionRequest(row)` (réutilisé) puis `{ kind: 'removed', id }` ;
  - échec 404 → toast `warning` « Ce contenu n’existe plus. » et, pour une recette,
    `forgetRecipe(id)`, pour un commentaire `{ kind: 'removed', id }` ; sinon
    `moderationFailureNotice(cause)` (→ `failureNotice` : 401, 403, 429 avec délai, réseau) ;
  - rend `'done' | 'cancelled' | 'failed'` (ou le `CommentChange`) : le composant en déduit le focus.
- `RecipeCommentsFacade.apply(change)` : `replaced` → remplace dans `loaded` ; `removed` → retire.
- `HiddenContentFacade` (`@Injectable()`, fournie par `HiddenContentSection`) : `page =
signal(1)` ; `hidden = rxResource({ params: () => page(), stream: … })` ; `rows`, `pageCount`,
  `summary` (« 3 contenus masqués » / « Aucun contenu masqué. »), `readFailed`, `busyId` ;
  `restore(row)` (sans confirmation) → toast + `hidden.reload()` ; `open(row)` →
  `RecipeGateway.getById(recipeId)` (port racine existant) puis `recipeService.openRecipeDetail` ;
  404 → toast `warning` + `reload()`. Un `effect` recharge la page quand la fiche se ferme
  (`selectedRecipe()` passe à `null` après avoir été ouverte depuis la liste) : une action faite
  dans la fiche se reflète dans la liste.
- `toHiddenContentRow(item)` → `{ id, kind, kindLabel ('Recette' | 'Commentaire'), label (titre ou
extrait), authorLabel (nom ou 'Recette de démonstration'), hiddenOn (formatLongDate,
réutilisé de `features/account/domain/format-date.ts`), recipeId }`.
- `isAdmin()` côté front = affichage seul ; le serveur redécide à chaque requête.

### 5. État partagé & coordination

- **`ModerationFacade`**, **`HiddenContentFacade`** : **facades**, instance-scopées au composant
  qui les fournit ; elles coordonnent gateway, confirmation, notifications, `RecipeService` ;
  aucun état partagé entre composants non liés. Jamais suffixées `Store`.
- **`ModerationGateway`** (port, `features/moderation/domain`) : `hideRecipe(id)`,
  `restoreRecipe(id)` → `Observable<Recipe>` ; `deleteRecipe(id)` → `Observable<void>` ;
  `hideComment(id)`, `restoreComment(id)` → `Observable<RecipeComment>` ; `deleteComment(id)` →
  `Observable<void>` ; `hiddenPage(page)` → `Observable<HiddenContentPage>`. `HttpModerationGateway`
  : `RecipeSchema` / `RecipeCommentSchema` / `HiddenContentPageSchema.parse`, ids par
  `encodeURIComponent`. **Fourni au niveau composant** (jamais dans `app.config.ts`, eager).
- **`RecipeService`** reste le propriétaire du catalogue et de la fiche ; il gagne deux commandes
  de mise à jour locale, pas de logique de modération.
- **Serveur** : `moderationRoutes` décide ; les stores filtrent ; `AccountAdministration` reste le
  gateway vers Better Auth (`namesOf` en plus).

### 6. Accessibilité, sécurité, rendu

- **Bandeau** (`HiddenNotice variant="banner"`) dans la fiche, sous le titre : `<p role="note">`
  avec icône décorative (`aria-hidden`) et texte « Masqué par la modération » ; pour l'auteur, la
  phrase « Seuls vous et l’administration le voyez. » ; pour l'admin, aucune phrase de plus (le
  bouton « Rétablir » suit). Badge (`variant="badge"`) : texte « Masqué » + `sr-only` « par la
  modération », sur la carte (`row-slider`), la ligne « Mes recettes » et l'en-tête d'un
  commentaire. Information jamais portée par la seule couleur.
- **Boutons de la fiche (admin)** : « Masquer » / « Rétablir » (un seul bouton dont le libellé
  bascule ; le focus reste), « Supprimer » (seulement si `!recipe.canEdit` : l'auteur-admin garde
  le bouton d'auteur existant, pas de doublon). Texte visible, `aria-describedby` vers le titre
  de la fiche. Groupe `role="group" aria-label="Modération"`.
- **Boutons d'un commentaire (admin)** : « Masquer » / « Rétablir », « Supprimer » (si
  `!row.canDelete`), `aria-describedby="{headingId}"` (précédent `CommentItem`).
- **Focus** : masquer / rétablir → reste sur le bouton ; supprimer une recette → même issue que la
  suppression par l'auteur (fiche fermée) ; supprimer un commentaire → titre « Avis des lecteurs »
  (précédent `focusTitle`) ; rétablir dans la liste → `h2` « Contenus masqués » ; changement de
  page → `h2`. Annulation d'une confirmation → retour à l'ouvreur (ADR-0014).
- **Liste `/admin`** : `h2` « Contenus masqués » (`tabindex="-1"`), statut `<p role="status">`,
  `<table>` + `<caption>` « Contenus masqués, page 1 sur 2 », colonnes Type, Contenu, Auteur,
  Masqué le, Actions ; première cellule `th scope="row"` ; actions « Voir » et « Rétablir »
  distinguées par `aria-describedby`. Région défilante focusable comme `AccountsTable` (exception
  « tableaux de données » de 1.4.10), `aria-busy` pendant le chargement. Erreur de lecture inline
  - « Réessayer » (pas de toast). `AdminPagination` `label="Pages des contenus masqués"`.
- **Toasts** (`success`) : « Recette masquée. », « Recette rétablie. », « Recette supprimée. »
  (réutilisé), « Commentaire masqué. », « Commentaire rétabli. », « Commentaire supprimé. ».
- **Contrastes** — paires **reprises du tableau calculé de la spec 004 § 6** (OKLCH de
  `node_modules/tailwindcss/theme.css` → sRGB → luminance WCAG, `(L1 + 0,05) / (L2 + 0,05)`) ;
  aucune nouvelle paire n'est introduite :

  | Usage                                         | Couleurs                            | Ratio        | Seuil |
  | --------------------------------------------- | ----------------------------------- | ------------ | ----- |
  | Bandeau et badge « Masqué » (fond **opaque**) | `amber-300` / `amber-950`           | 10,37        | 4,5   |
  | Boutons de modération                         | `zinc-200` / `zinc-800`             | 11,74        | 4,5   |
  | Bouton de confirmation « Supprimer »          | `white` / `red-600`                 | 4,77         | 4,5   |
  | Cellules / dates de la liste                  | `zinc-300` · `zinc-400` / `#141414` | 12,46 · 7,02 | 4,5   |

  Badge posé sur l'image d'une carte : fond `amber-950` opaque (le ratio ne dépend pas de la
  photo). Toute autre paire introduite au GREEN se calcule par la même formule et s'ajoute ici.

- `focus-visible:outline-2 outline-white` ; nouveaux `:hover` sous `@media (hover: hover)`.
- **Sécurité** : rôle relu en base à chaque requête (ADR-0016) ; portée dérivée du `Viewer`
  serveur, jamais d'un paramètre client ; 403 rôle avant validation ; CSRF `Origin`, `bodyLimit`
  64 Ko, problem+json sans détail interne ; journal sans contenu ; textes interpolés, jamais
  `[innerHTML]` (titres et commentaires sont saisis par des tiers) ; `no-store` sur les lectures
  qui dépendent du lecteur.
- **Poids** : `HiddenNotice` (une dizaine de lignes de template), deux champs de schéma, deux
  méthodes de `RecipeService` et le `@if` du bloc différé entrent dans le bundle initial ; le reste
  est en chunks. Mesure avant / après à chaque tranche front (`pnpm build`), écart toléré ≤ 1 kB.

### 7. Bibliothèques

Aucun ajout. Drizzle / drizzle-kit (index partiel `.where()`, déjà utilisé par `uploads`), Zod 4,
Hono, `rxResource`, `@defer`, `ConfirmationFacade`, `NotificationStore`, `formatLongDate`.

### 8. Stratégie de test (contrat pour `qa`)

- **Matrice de visibilité** (preuve principale de CA8, ADR-0017) : un jeu unique (`server/testing/
moderation.ts`) — recettes : démo visible, démo masquée, recette d'Ana visible, recette d'Ana
  masquée ; commentaires : de Bob visible / masqué sous la recette visible d'Ana, de Bob sous la
  recette masquée d'Ana ; votes et favoris de Bob sur la recette masquée ; lecteurs : visiteur,
  Ana (auteur), Bob (autre membre), admin. Ensembles attendus **écrits en clair** par lecteur (pas
  recalculés par le prédicat sous test). Rejouée dans chaque suite de contrat (mémoire + Postgres)
  pour chaque lecture à portée.
- **Test de type** (`server/moderation/read-scope.spec.ts`, `expectTypeOf`) : chaque méthode de
  lecture publique des quatre ports a un paramètre `ReadScope` à la position attendue.
- **Balayage des routes** : `it.each` de **toutes** les lectures et écritures publiques du tableau
  § 4 sur la recette masquée d'Ana et sur le commentaire masqué de Bob, pour visiteur et pour un
  autre membre (404 / absent), et contre-épreuve auteur et admin (présent, `hiddenAt`).
- **Pur** (carve-out) : `readScopeOf`, `isVisibleTo`, `decideModeratorEdit`, `excerptOf`,
  `mergeHiddenPage` (ordre, égalité de dates entre types, découpe, page au-delà), `toHiddenContentRow`,
  `moderationFailureNotice`, schémas Zod partagés.
- **Migrations** : colonnes, nullabilité, index partiels, lignes existantes visibles, 0000 → 0009.
- **Routes admin** : chaque code du tableau § 4 ; 401 / 403 sur **chaque** route (`it.each`,
  ajout à la table `ADMIN_ROUTES` existante ou table sœur) ; événements d'audit exacts sans titre
  ni texte ; masquer conserve votes, favoris, commentaires (relus après rétablissement).
- **UI** (Testing Library, `HttpTestingController`, `ConfirmDialog` et `ToastStack` rendus à côté,
  session admin / auteur / visiteur via le builder de session) : bandeau, badges, boutons selon le
  rôle, actions avec confirmation acceptée / annulée, toasts, focus, liste `/admin`, axe.
- **Navigateur** (fin T8) : parcours clavier, 1280 et 375 px, chunk de modération absent du
  chargement initial pour un visiteur, budget initial ± 1 kB.

### Tranches

- **Tranche 1 — une recette masquée disparaît du public** : `0009` (les deux colonnes et index,
  une seule migration), `ReadScope` / `readScopeOf` / `isVisibleTo` / `recipeVisibleTo`,
  `RecipeStore` à portée + `setHidden`, `hiddenAt` dans `StoredRecipe` / `RecipeSchema` / vue,
  `GET /api/recipes(/:id)` à portée et `no-store`, `writeAsAuthor` et routes de retours à portée
  (via `store.getById`), `moderationAudit`, `PUT|DELETE /api/admin/recipes/:id/hidden`. Les
  stores mémoire de retours passent `UNRESTRICTED_SCOPE` à `recipes.getById` (existence). **Fin** :
  CA4 recettes côté serveur (catalogue, recherche, filtres, fiche, 404 des retours, auteur et admin
  la voient, rétablir) ; matrice `RecipeStore` ; `pnpm check:quick` vert.
- **Tranche 2 — le masquage tient au niveau de chaque store de retours** : `VoteStore`,
  `CommentStore` (portée de la recette), `FavoriteStore` à portée ; `tally` `null` ; prédicat dans
  les `INSERT … SELECT`. **Fin** : matrice dans les trois suites de contrat ; votes et favoris
  conservés et réapparus au rétablissement ; test de type des quatre ports.
- **Tranche 3 — masquer et rétablir un commentaire côté serveur** : `commentVisibleTo`,
  `CommentStore.setHidden`, `hiddenAt` dans `StoredComment` / `RecipeCommentSchema` / vue,
  `PUT|DELETE /api/admin/comments/:id/hidden`, audit. **Fin** : CA4 commentaires côté serveur
  (absent pour le public et le propriétaire de la recette, présent pour l'auteur et l'admin,
  curseur stable).
- **Tranche 4 — supprimer et modifier côté serveur** : `removeRecipe` (route d'auteur refaite
  dessus, comportement constant), `DELETE /api/admin/recipes/:id`, `DELETE /api/admin/comments/:id`,
  `decideModeratorEdit`, `PhotoLibrary.isHosted`, `PUT /api/admin/recipes/:id`. **Fin** : CA1, CA2,
  CA3 côté serveur (cascade et photo R2 du propriétaire, démonstration modifiable et restée sans
  propriétaire, 403 `OWNED_RECIPE`, 422 photo hébergée), droits d'auteur inchangés.
- **Tranche 5 — liste des contenus masqués côté serveur** : `listHidden` / `countHidden` (deux
  stores), `excerptOf`, `mergeHiddenPage`, `namesOf`, `moderation.model.ts`, `GET
/api/admin/hidden`. **Fin** : CA5 côté serveur, CA6 et CA7 complets côté serveur (table d'audit
  et 401 / 403 sur les 8 routes).
- **Tranche 6 — l'auteur et l'admin voient l'état masqué** : `HiddenNotice`, bandeau de la fiche,
  badges (carte, « Mes recettes », commentaire), `heroRecipe`, `toCommentRow.hidden`, extraction
  `SimilarRecipes`. **Fin** : CA4 « bandeau » côté UI pour l'auteur, aucun bouton « Rétablir » pour
  lui ; fiche plus courte qu'avant ; budget initial mesuré.
- **Tranche 7 — modérer depuis la fiche** : `ModerationGateway` (actions), `HttpModerationGateway`,
  `ModerationFacade`, `RecipeModeration`, `CommentModeration`, `RecipeService.replaceRecipe /
forgetRecipe`, `RecipeCommentsFacade.apply`, confirmations, toasts, focus. **Fin** : CA1, CA2,
  CA4 côté UI (masquer, rétablir, supprimer recette et commentaire depuis la fiche) ; chunk
  `moderation` absent du bundle initial.
- **Tranche 8 — contenus masqués dans `/admin` et finitions** : `hiddenPage`, `HiddenContentFacade`,
  `toHiddenContentRow`, `HiddenContentSection` / `HiddenContentTable`, `AdminPagination`, « Voir »
  et « Rétablir », rechargement à la fermeture de la fiche ; axe et clavier de bout en bout, rendu
  1280 / 375 px, budget initial. **Fin** : CA5, CA9 ; `pnpm check` complet vert ; puis, **avec
  l'accord de l'utilisateur et avant fusion**, `0009` répétée sur branche Neon jetable et appliquée
  en production (CA8) — étape d'exploitation, hors agents.

### 9. Risques & retour arrière

- **Revert = démasquage** : l'ancien code ignore `hidden_at` ; tout revert du code après un
  masquage rend le contenu public. Procédure : rétablir ou supprimer les contenus masqués avant
  revert, sinon corriger en avant. Migration additive, appliquée en prod **avant** fusion
  (incident PR #11), branches Neon à purger avant la répétition (limite 10).
- **Décisions prises en l'absence d'arbitrage** (cf. questions) : pas d'écran « Modifier » côté
  front pour CA3 (il n'existe pour personne, spec 003 l'a reporté) — route serveur seule ; recette
  masquée **présente** dans le catalogue de son auteur (badge), règle unique pour toutes les
  lectures ; le propriétaire d'une recette ne voit plus les commentaires masqués d'autrui (404).
- **Liste paginée par fusion** : lecture de `page × 20` lignes par store, page bornée à 50
  (1 000 contenus masqués atteignables) ; au-delà, passer à un curseur (précédent ADR-0015). Une
  action pendant la navigation peut décaler une ligne entre deux pages (offset, comme la liste des
  comptes).

## Plan de test

Conventions : noms de tests en français, comportement observable ; serveur par `app.request()`
(`moderationScene` : PGlite migré, stores Drizzle **et** auth sur la même base, sessions réelles,
admin promu par `promoteToAdmin`, `RecordingSecurityLog`, `Clock` figée) ; suites de contrat sur
`mémoire` + `Postgres (Drizzle + migrations)` ; front par Testing Library + `HttpTestingController`,
requêtes par rôle et nom, `ConfirmDialog` et `ToastStack` rendus à côté. Lecteurs nommés : visiteur,
Ana (autrice de la recette masquée), Bob (autre membre, auteur du commentaire masqué), Admin.
Chaque tranche liste les **cas minimaux** ; qa les précise au RED et justifie tout écart.

### Tranche 1 — une recette masquée disparaît du public

**Migrations** — `server/db/migrations.spec.ts` :

- `ajoute la date de masquage, nullable, aux recettes et aux commentaires`.
- `laisse visibles les recettes et commentaires existants` — lignes insérées sur 0008, `0009`
  appliquée, `hidden_at` nul.
- `indexe les seuls contenus masqués` — deux index partiels `WHERE hidden_at IS NOT NULL`.

**Pur** — `server/moderation/read-scope.spec.ts` : `rend la portée publique au visiteur` ; `rend
la portée membre avec son identifiant à un compte user` ; `rend la portée sans restriction à un
admin` ; `isVisibleTo` : non masqué visible de tous ; masqué invisible du public et d'un autre
membre ; masqué visible de son auteur et sans restriction ; masqué sans auteur (démonstration)
invisible de tout membre.

**Contrat** — `server/store.spec.ts` (mémoire + Postgres), matrice recettes :

- `ne rend au visiteur que les recettes non masquées, dans le catalogue et par identifiant`.
- `rend à l’autrice sa recette masquée, pas celle d’un autre ni la démonstration masquée`.
- `rend toutes les recettes, masquées comprises, sans restriction`.
- `masque une recette avec la date fournie, et garde la première date si on la masque à nouveau`.
- `rétablit une recette masquée, et rétablit sans effet une recette visible`.
- `répond null en masquant ou rétablissant une recette inconnue`.
- `ne touche pas la date de masquage par une mise à jour du contenu`.
- `rend les recettes masquées dans « Mes recettes » de leur autrice` (`listOwnedBy`).

**Routes** — `server/moderation/recipe-hiding.spec.ts` (`moderationScene`) :

- `masque une recette et la rend à l’admin avec sa date de masquage` (200, `hiddenAt` = `Clock`).
- `rétablit une recette masquée, de nouveau visible du public`.
- `retire la recette masquée du catalogue, de la recherche et du filtre de catégorie du visiteur
et de Bob` (`it.each` × `?q=`, `?category=`, sans filtre).
- `répond 404 au visiteur et à Bob sur la fiche, les commentaires et les votes de la recette
masquée` (`it.each`).
- `montre la recette masquée à son autrice et à l’admin, dans le catalogue et la fiche, avec sa
date de masquage`.
- `laisse l’autrice modifier et supprimer sa recette masquée, et répond 404 à Bob` (route d'auteur).
- `ne laisse aucune réponse du catalogue ni de la fiche en cache` (`no-store`).
- `refuse 401 sans session et 403 à un compte user, avant toute écriture` (`it.each` × 2 routes).
- `répond 404 pour une recette inconnue`.
- `journalise masquage et rétablissement avec acteur et identifiant, sans titre` ; refus 403
  journalisé `refused`.

**RED (qa)** — fichiers (tests neufs) : `server/db/migrations.spec.ts` (+3),
`server/moderation/read-scope.spec.ts` (12 : 3 `readScopeOf` + 9 `isVisibleTo`), `server/store.spec.ts`
(+9 par implémentation, 18 exécutions), `server/moderation/recipe-hiding.spec.ts` (32),
`src/app/core/models/recipe.model.spec.ts` (+3). Harnais : `server/testing/moderation.ts`
(`moderationScene` : PGlite migré et semé des démonstrations, quatre stores Drizzle et auth sur la même
base ; `recipeHiddenPath`, `hideRecipe` ; matrice `seedRecipeVisibilityMatrix`, `MATRIX_HIDDEN_AT`,
`UNTOUCHED_DEMO_IDS`), `server/testing/read-scopes.ts` (`publicScope`, `memberScope`,
`unrestrictedScope` : littéraux typés par `import type`, pour que les suites existantes se chargent
avant que `read-scope.ts` existe). Builders : `aStoredRecipe` et `aRecipe` gagnent `hiddenAt: null`.

Écarts au plan :

- `read-scope.spec.ts` : `isVisibleTo` en `it.each` par lecteur (non masqué visible des quatre
  portées, avec ou sans auteur ; masqué caché au visiteur et à Bob ; montré à l'autrice et sans
  restriction ; démonstration masquée cachée à tout membre et au visiteur).
- Matrice `RecipeStore` : quatre tests, un par lecteur (Bob ajouté), ensembles d'ids écrits en clair
  et présence par identifiant des quatre contenus de la matrice.
- Routes : ajout de `garde la date du premier masquage quand on masque de nouveau` (horloge
  avancée), `rétablit sans effet une recette visible`, `ouvre à Ana / à l’admin les commentaires et
les votes de la recette masquée` (contre-épreuve de la portée des routes de retours), `montre à Ana
sa recette masquée dans « Mes recettes »`. `répond 404 pour une recette inconnue` passait par
  accident (route absente → 404 générique) : il exige aussi l'événement `refused` avec `contentId`,
  ce qui prouve que la route existe. Le 403 est porté par Ana, autrice de la recette : elle ne peut
  ni masquer ni rétablir.
- Front : `RecipeSchema` change en tranche 1 ; trois tests de schéma (date lue, absence refusée,
  date non ISO refusée).

Sweep (ancien contrat, états seedés) :

- Changements de contrat (valeur attendue modifiée, rouges d'assertion) : `store.spec.ts`
  `récupère une recette par id, à l’identique` (`+ hiddenAt: null`) et `crée une recette avec id,
date et valeurs par défaut` (`hiddenAt: null`) ; `migrations.spec.ts` colonnes de
  `recipe_comments` (`+ hidden_at`), index des retours (`+ recipe_comments_hidden_at_idx`),
  précision des horodatages des commentaires (`+ hidden_at` à 3) ; `recipe.model.spec.ts`
  `lit canEdit et écarte tout identifiant d’auteur` (`+ hiddenAt: null` en entrée et en sortie).
- Adaptation mécanique : `server/store.spec.ts` (16 sites), `server/app.spec.ts` (13),
  `server/images/recipe-photo-lifecycle.spec.ts` (6 sites + doublure), `server/favorite-store.spec.ts`
  (1), `server/account/account-erasure.spec.ts` (1) — `getAll` / `getById` reçoivent
  `unrestrictedScope` ; doublures `RecipeStore` de `recipe-photo-lifecycle.spec.ts` et
  `uploads.spec.ts` relaient la portée et `setHidden` ; `security-log.spec.ts` : épinglage ré-ancré
  sur `Exclude<SecurityEvent, AdminAuditEvent | ModerationAuditEvent>` (liste inchangée) ;
  `recipe.model.spec.ts` : `hiddenAt: null` en entrée de deux tests de refus / d'écartement ;
  `app.spec.ts`, `catalog.facade.spec.ts`, `recipe.service.spec.ts` (front) : catalogue de
  démonstration construit par `aRecipe(...)`. Aucune valeur attendue modifiée.
- Complétude front vérifiée par sonde : `RecipeSchema` modifié localement (`hiddenAt` requis),
  `pnpm run test` → 1980 passed / 1980, puis fichier rétabli (`git diff` vide).

Scaffold dû au GREEN (typecheck `tsconfig.server.json`, 87 erreurs, toutes de cette nature ; front
`tsconfig.spec.json` et `tsconfig.app.json` verts) : module `server/moderation/read-scope.ts`
(`ReadScope`, `readScopeOf`, `isVisibleTo`), signatures `RecipeStore.getAll(scope)`,
`getById(id, scope)`, `setHidden(id, hidden)`, `StoredRecipe.hiddenAt`, export `ModerationAuditEvent`
de `server/security-log.ts` (plus les `TS7006` des doublures en cascade). Lint : seules erreurs
`no-unsafe-*` / `no-redundant-type-constituents` en cascade de ces symboles absents ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-12 22:23, 59 failed / 1634 total, plus 1 fichier en échec d'import attendu —
`server/moderation/read-scope.spec.ts`, module `read-scope.ts` absent, 12 tests non collectés —, et
`pnpm run test` le 2026-11-12 22:20 après `pnpm ng cache clean`, 4 failed / 1980 total). Nature :
migrations → assertions (`hidden_at` et index absents) ; store → `TypeError: store.setHidden is not
a function` pour les 18 exécutions qui masquent, assertions (`hiddenAt` absent) pour les 4 autres ;
routes → assertions (`masquage … refusé (404)`, `cache-control` nul, `expected 404 to be 401`,
événement d'audit absent) ; front → assertions (`hiddenAt` écarté ou non exigé). Les 1575 autres
tests serveur et 1976 front restent verts.

### Tranche 2 — le masquage tient au niveau de chaque store de retours

**Contrat** — `server/vote-store.spec.ts`, `server/comment-store.spec.ts`,
`server/favorite-store.spec.ts` (mémoire + Postgres), matrice :

- votes : `ne compte rien et rend null pour une recette masquée invisible du lecteur` ; `compte les
votes de la recette masquée pour son autrice et sans restriction` ; `refuse un vote sur une
recette masquée invisible, sans rien enregistrer` ; `conserve les votes d’une recette masquée et
les recompte après rétablissement`.
- commentaires : `rend une page vide pour une recette masquée invisible du lecteur` ; `refuse un
commentaire sur une recette masquée invisible, sans rien enregistrer` ; `accepte le commentaire
de l’autrice sur sa recette masquée` ; `ne retrouve pas par identifiant un commentaire d’une
recette masquée invisible`.
- favoris : `n’inclut pas la recette masquée dans les favoris d’un lecteur qui ne la voit pas` ;
  `refuse d’ajouter ou de fusionner une recette masquée invisible` ; `garde le favori et le rend de
nouveau après rétablissement`.

**Type** — `server/moderation/read-scope.spec.ts` : `exige une portée sur chaque lecture
publique des quatre stores` (`expectTypeOf<…>().parameter(n).toEqualTypeOf<ReadScope>()` pour
`getAll`, `getById`, `page`, `create`, `tally`, `cast`, `list`, `add`, `merge`).

**Routes** — `server/moderation/recipe-hiding.spec.ts` : `répond 404 à Bob qui vote, retire son
vote, commente ou met en favori la recette masquée` (`it.each`) ; `retire la recette masquée de
la liste et de la fusion des favoris de Bob, puis la rend après rétablissement`.

**RED (qa)** — tests neufs : `server/vote-store.spec.ts` (+6 par implémentation, 12 exécutions),
`server/comment-store.spec.ts` (+7, 14 exécutions), `server/favorite-store.spec.ts` (+5, 10
exécutions), `server/moderation/recipe-hiding.spec.ts` (+6), `server/moderation/read-scope.spec.ts`
(10 épinglages de type, dont 8 neufs). Matrice : `seedRecipeVisibilityMatrix` (tranche 1) réutilisée
telle quelle ; votes, commentaires et favoris posés sur les recettes masquées en `unrestrictedScope`
(état seedé), puis relus par lecteur (visiteur, Ana, Bob, sans restriction), ensembles écrits en clair.

- Votes : `ne compte rien et rend null pour une recette masquée invisible du lecteur` (`it.each`
  visiteur / Bob ; la recette visible d'Ana reste comptée) ; `compte les votes de la recette masquée
pour son autrice et sans restriction` (la démonstration masquée rend `null` à Ana) ; `refuse un
vote sur une recette masquée invisible, sans rien enregistrer` ; `accepte le vote de l’autrice sur
sa recette masquée` ; `conserve les votes d’une recette masquée et les recompte après rétablissement`.
- Commentaires : `rend une page vide pour une recette masquée invisible du lecteur` (`it.each`) ;
  `rend la page d’une recette masquée à son autrice et sans restriction` ; `refuse un commentaire
sur une recette masquée invisible, sans rien enregistrer` ; `accepte le commentaire de l’autrice
sur sa recette masquée` ; `ne retrouve pas par identifiant un commentaire d’une recette masquée
invisible` (pas même pour Bob, son auteur) ; `rend de nouveau les commentaires d’une recette rétablie`.
- Favoris : `n’inclut pas la recette masquée dans les favoris d’un lecteur qui ne la voit pas` ;
  `rend toutes les recettes en favori sans restriction, masquées comprises` ; `refuse d’ajouter ou de
fusionner une recette masquée invisible` ; `laisse l’autrice mettre en favori sa recette masquée,
pas la démonstration masquée` ; `garde le favori et le rend de nouveau après rétablissement`.
- Routes : `répond 404 à Bob qui vote / retire son vote / commente sur la recette masquée, sans rien
changer` (`it.each` ; Bob a voté avant le masquage, son vote est relu intact après rétablissement,
  aucun commentaire) ; `répond 404 à Bob qui met en favori la recette masquée, sans rien enregistrer` ;
  `retire la recette masquée de la liste et de la fusion des favoris de Bob, puis la rend après
rétablissement` ; `laisse Ana voter, commenter et mettre en favori sa recette masquée`.

Écarts au plan :

- Type : les épinglages `expectTypeOf` sont posés au niveau du module (précédent
  `security-log.spec.ts`), pas dans un `it` : un `it` sans `expect` est refusé par
  `vitest/expect-expect`, et `expectTypeOf` n'échoue qu'au typecheck. `CommentStore.getById` est
  épinglé en plus (ADR-0017, décision 3).
- Contre-épreuves ajoutées (auteur et sans restriction, rétablissement) : vertes dès aujourd'hui,
  par construction (aucun store de retours ne filtre encore), elles interdisent un sur-filtrage au
  GREEN : `accepte le vote / le commentaire de l’autrice…`, `rend de nouveau les commentaires d’une
recette rétablie`, `rend toutes les recettes en favori sans restriction…`, `laisse Ana voter,
commenter…`, et la ligne « retire son vote » de l'`it.each` des routes (déjà 404 depuis la tranche 1 :
  `DELETE …/vote` relit la recette à portée).

Sweep (ancien contrat, états seedés) :

- Changements de contrat (valeur attendue modifiée, rouges d'assertion) : `vote-store.spec.ts`
  `refuse un vote sur une recette inconnue, sans rien enregistrer` et `oublie les votes d’une recette
supprimée…` — `tally` d'une recette inconnue ou supprimée rend désormais `null` (était `{ up: 0,
down: 0, mine: null }`), conséquence directe de « `null` si la recette n'est pas visible » et de la
  requête `FROM recipes LEFT JOIN recipe_votes` du plan.
- Adaptation mécanique : `server/vote-store.spec.ts` (44 sites), `server/comment-store.spec.ts`
  (33), `server/favorite-store.spec.ts` (52), `server/account/account-erasure.spec.ts` (20),
  `server/feedback/comments-routes.spec.ts` (1) — `tally` / `cast` / `page` / `getById` / `create` /
  `list` / `add` / `merge` reçoivent `unrestrictedScope` en dernier argument. Aucune valeur attendue
  modifiée. Aucune doublure de `VoteStore` / `CommentStore` / `FavoriteStore` n'existe dans les specs
  (grep) ; front non touché (aucun contrat partagé ne change en tranche 2).

Scaffold dû au GREEN (typecheck `tsconfig.server.json`, 207 erreurs, toutes de cette nature ;
`tsconfig.spec.json` et `tsconfig.app.json` verts) : `TS2554` (arité) sur les 199 appels adaptés ou
neufs, `TS2344` sur les 8 épinglages neufs — signatures `VoteStore.tally(recipeId, voter, scope):
Promise<VoteTally | null>`, `cast(…, scope)`, `CommentStore.page(…, scope)`, `getById(id, scope)`,
`create(…, scope)`, `FavoriteStore.list(userId, scope)`, `add(…, scope)`, `merge(…, scope)`. Lint
vert sur les fichiers touchés ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-12 22:59, 36 failed / 1688 total ; 36 `AssertionError`, aucune autre erreur). Nature : assertions uniquement — stores → `expected true
to be false` (écritures acceptées), `expected { up: …, down: …, mine: … } to be null` (`tally`),
`expected { items: [ … ] } to deeply equal { items: [] }` (pages), ids de favoris en trop ; routes →
`expected { status: 200 | 201 }`, `expected 204 to be 404`, `recipeIds` de Bob contenant la recette
masquée. Les 1652 autres tests serveur restent verts (tranche 1 comprise).

### Tranche 3 — masquer et rétablir un commentaire côté serveur

**Contrat** — `server/comment-store.spec.ts`, matrice commentaires :

- `omet le commentaire masqué de la page du visiteur et du propriétaire de la recette`.
- `rend le commentaire masqué à son auteur et sans restriction, à sa place dans l’ordre`.
- `pagine sans saut ni doublon autour d’un commentaire masqué` (curseur posé avant / après).
- `masque et rétablit un commentaire, et garde la première date de masquage`.
- `ne retrouve pas par identifiant un commentaire masqué pour un autre que son auteur`.

**Routes** — `server/moderation/comment-hiding.spec.ts` :

- `masque un commentaire sous une recette de démonstration et le rend à l’admin avec sa date`.
- `retire le commentaire masqué de la page du visiteur, d’Ana (propriétaire) et d’un autre membre`.
- `montre son commentaire masqué à Bob, avec sa date de masquage, modifiable et supprimable par lui`.
- `répond 404 à Ana qui supprime le commentaire masqué de Bob sous sa recette`.
- `rétablit un commentaire, de nouveau visible de tous`.
- `refuse 401 / 403, répond 404 pour un commentaire inconnu` (`it.each` × 2 routes).
- `journalise masquage et rétablissement d’un commentaire sans son texte`.

**RED (qa)** — tests neufs : `server/comment-store.spec.ts` (+12 par implémentation, 24 exécutions),
`server/moderation/comment-hiding.spec.ts` (18), `src/app/core/models/recipe-comment.model.spec.ts` (+3 :
date de masquage lue, absente refusée, non ISO refusée). Harnais : `server/testing/moderation.ts` gagne
`commentHiddenPath` et `hideComment` (miroirs de `recipeHiddenPath` / `hideRecipe`) ; la matrice de
commentaires est posée dans la suite de contrat elle-même (seul consommateur) sur
`seedRecipeVisibilityMatrix` : sous la recette visible d'Ana, Ana (min. 1, visible), Bob (min. 2, **masqué**),
Bob (min. 3, visible) ; sous la recette masquée d'Ana, Bob (min. 4, masqué). Lecteurs : visiteur, Ana
(propriétaire), Bob (auteur), Cléo (autre membre), sans restriction ; ensembles écrits en clair.

- Contrat : `omet le commentaire masqué de la page lue par %s` (`it.each` visiteur / Ana propriétaire /
  Cléo) ; `rend le commentaire masqué, à sa place dans l’ordre, à %s` (Bob / sans restriction, `hiddenAt`
  posé) ; `pagine sans saut ni doublon autour d’un commentaire masqué` (limite 1 : curseur de la première
  page publique, parcours public `[[visible], [Ana]]`, parcours de Bob `[[visible], [masqué], [Ana]]`,
  reprise publique après un curseur posé **sur** le masqué → dernier commentaire, sans suite — tue un
  filtrage appliqué après la coupe `limit + 1`) ; `ne retrouve pas par identifiant un commentaire masqué
pour un autre que son auteur` (visiteur, Ana, Cléo → `null`) ; `ne rend un commentaire masqué sous une
recette masquée que sans restriction` (conjonction des deux prédicats : Ana voit sa recette mais pas le
  commentaire, Bob l'auteur ne voit pas la recette) ; `masque et rétablit un commentaire, et garde la
première date de masquage` ; `rétablit sans effet un commentaire visible` ; `répond null en masquant ou
rétablissant un commentaire inconnu` ; `ne touche pas la date de masquage par une modification du texte`.
- Routes : `masque un commentaire sous une recette de démonstration et le rend à l’admin avec sa date`
  (vue exacte : `canEdit` / `canDelete` faux, `hiddenAt` de la `Clock`) ; `garde la date du premier
masquage quand on masque de nouveau` ; `retire le commentaire masqué de la page lue par %s` (visiteur,
  Ana propriétaire, Cléo) ; `montre le commentaire masqué à %s, à sa place, avec sa date de masquage` (Bob
  avec ses droits, admin sans droit) ; `laisse Bob modifier puis supprimer son commentaire masqué, qui reste
masqué` ; `répond 404 à Ana qui supprime / modifie le commentaire masqué de Bob sous sa recette, sans rien
changer` ; `rétablit un commentaire, de nouveau visible de tous et supprimable par Ana` ; `rétablit sans
effet un commentaire visible` ; `refuse 401 sans session et 403 à Bob, auteur du commentaire, sur
PUT / DELETE, sans rien changer` (l'auteur ne rétablit pas lui-même) ; `répond 404 à PUT / DELETE sur un
commentaire inconnu, refus journalisé` ; `journalise masquage et rétablissement d’un commentaire avec
acteur et identifiant, sans son texte` (égalité exacte des événements) ; `journalise le refus d’un
masquage demandé par un compte user`.

Écarts au plan : contre-épreuves et cas ajoutés (re-masquage à la route, rétablissement sans effet, 404
sur `PATCH` en plus de `DELETE` pour Ana, conjonction recette masquée + commentaire masqué, modification
qui garde `hiddenAt`). « Compteurs éventuels » : aucun compteur de commentaires n'existe (ni vue de
recette, ni route) ; rien à tester. Le 403 est porté par Bob, auteur du commentaire.

Sweep (ancien contrat, états seedés, signatures) :

- Signatures : aucune méthode existante ne change de signature en tranche 3 ; `CommentStore` gagne
  `setHidden`. Aucune doublure de `CommentStore` dans les specs (grep des implémentations littérales) :
  rien à étendre.
- Changements de contrat (valeur attendue modifiée, rouges d'assertion) : `comment-store.spec.ts` `rend le
commentaire créé avec son auteur…` (`+ hiddenAt: null`, 2 exécutions) ; `comments-routes.spec.ts` —
  `publicView` et la vue attendue de `publie le commentaire…` gagnent `hiddenAt: null` (18 tests :
  la vue `RecipeComment` porte toujours `hiddenAt`) ; `recipe-comment.model.spec.ts` — `served` gagne
  `hiddenAt: null` (4 tests : deux acceptations, l'écartement de l'identifiant, la page).
- Adaptation mécanique : builders `aStoredComment` (serveur) et `aComment` (front) gagnent `hiddenAt: null`
  (écarté par Zod jusqu'au GREEN) ; `walk` de `comment-store.spec.ts` reçoit une portée (défaut
  `unrestrictedScope`, appel existant inchangé). Aucune valeur attendue modifiée. Front : tous les
  commentaires des specs passent par `aComment` (grep `canDelete`, `RecipeComment`) ; `server/account/*`,
  `server/admin/admin-account-delete.spec.ts` relisent les pages par `CommentPageSchema` ou des `toEqual`
  sur des commentaires renvoyés par le store : verts par construction.

Scaffold dû au GREEN (typecheck `tsconfig.server.json`, 9 erreurs, toutes `TS2339` « `setHidden` does not
exist on type `CommentStore` » dans `comment-store.spec.ts` ; `tsconfig.spec.json` et `tsconfig.app.json`
verts) : `CommentStore.setHidden(id, hidden)`, `StoredComment.hiddenAt`, `RecipeCommentSchema.hiddenAt`,
`ModerationAction` + `'admin-comment-hide' | 'admin-comment-restore'`. Lint : 12 `no-unsafe-*` en cascade
de `setHidden` absent ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-13 17:13, 62 failed / 1730 total, et `pnpm run test` le 2026-11-13 17:16 après `pnpm ng cache
clean`, 7 failed / 1983 total). Nature : contrat → `TypeError: comments.setHidden is not a function` pour les
24 exécutions qui masquent (méthode du port absente, précédent tranche 1), assertions (`hiddenAt` absent)
pour les 2 autres ; routes neuves → assertions (`masquage du commentaire … refusé (404)` du harnais,
`expected 404 to be 200`, événement d'audit absent, 404 au lieu de 401) ; `comments-routes.spec.ts` →
assertions dont le seul écart est `hiddenAt: null` ; front → assertions (`hiddenAt` écarté ou non exigé).
Les 1668 autres tests serveur (tranches 1 et 2 comprises) et 1976 front restent verts.

### Tranche 4 — supprimer et modifier côté serveur

**Pur** — `server/moderation/moderation-decision.spec.ts` : `refuse de modifier une recette
inconnue (not-found)` ; `refuse une recette de membre (owned)` ; `autorise une recette de
démonstration`.

**Routes** — `server/moderation/content-removal.spec.ts` (`InMemoryImageStorage`, photos
configurées) :

- `supprime la recette d’un membre avec sa photo hébergée, ses favoris, ses votes et ses
commentaires` — photo de **son propriétaire** effacée, autres données intactes.
- `supprime une recette de démonstration sans toucher au stockage`.
- `supprime une recette masquée`.
- `supprime n’importe quel commentaire, y compris sous une recette de démonstration`.
- `laisse inchangée la suppression par l’autrice, photo comprise` (route d'auteur sur
  `removeRecipe`).
- `refuse à l’admin la route d’auteur sur la recette d’un membre (403), comme avant`.
- `refuse 401 / 403, répond 404 pour un contenu inconnu` (`it.each` × 2 routes).
- `journalise chaque suppression avec acteur et identifiant`.

**Routes** — `server/moderation/demo-recipe-edit.spec.ts` :

- `modifie une recette de démonstration, qui reste sans propriétaire` (relue : `canEdit: false`
  pour Ana, aucune route d'auteur ne l'accepte).
- `refuse 403 OWNED_RECIPE la recette d’un membre, sans la modifier`.
- `refuse 422 HOSTED_PHOTO_UNSUPPORTED une photo hébergée, accepte une adresse externe`.
- `refuse 400 un corps invalide, 403 avant validation pour un compte user, 404 pour une recette
inconnue`.
- `journalise la modification`.

**RED (qa)** — tests neufs : `server/moderation/moderation-decision.spec.ts` (4),
`server/moderation/content-removal.spec.ts` (12), `server/moderation/demo-recipe-edit.spec.ts` (13).
Harnais : `server/testing/moderation.ts` — `moderationScene(clock, { photos })` (photos facultatives,
appels existants inchangés), `adminRecipePath`, `adminCommentPath`. Photos par `withPhotos({ clock })`
(`InMemoryImageStorage` + inventaire mémoire), stores et cascade sur PGlite migré ; traces relues en base
(`recipes`, `favorites`, `recipe_votes`, `recipe_comments` par `recipe_id`).

- Pur : `refuse de modifier une recette inconnue` ; `refuse de modifier la recette d’un membre` ;
  `autorise une recette de démonstration et la rend` ; `autorise une recette de démonstration masquée`.
- Suppression : `supprime la recette d’un membre avec sa photo hébergée, ses favoris, ses votes et ses
commentaires` (204 sans corps ; recette, favori, vote et commentaire de Bob effacés ; l’autre recette d’Ana
  garde les siens et sa photo ; inventaire d’Ana réduit à l’autre photo — tue un `discard` fait au nom de
  l’acteur) ; `supprime une recette de démonstration sans toucher au stockage` (aucune opération de stockage,
  traces effacées) ; `supprime une recette masquée, avec sa photo hébergée` ; `supprime un commentaire de Bob
%s, sans toucher aux autres` (`it.each` : sous la recette d’Ana, sous une démonstration, masqué) ;
  `laisse inchangée la suppression par l’autrice, photo comprise` (200 `{ id }`) ; `refuse à l’admin la route
d’auteur sur la recette d’un membre, sans rien supprimer` ; `refuse 401 sans session et 403 à son auteur sur
la suppression de $route, sans rien supprimer, refus journalisés` (`it.each` × 2 routes, événements exacts) ;
  `répond 404 pour $route inconnu, refus journalisé` (`it.each` × 2) ; `journalise chaque suppression avec
acteur et identifiant, sans titre ni texte` (égalité exacte).
- Modification : `modifie une recette de démonstration, qui reste sans propriétaire` (vue admin `canEdit:
false`, ligne relue en base `owner_id` nul, champs non envoyés intacts, Ana la lit `canEdit: false` et
  reçoit 403 sur la route d’auteur) ; `modifie une recette de démonstration masquée, qui reste masquée` ;
  `refuse 403 OWNED_RECIPE la recette d’un membre, sans la modifier` (code et titre du plan) ; `refuse 422
HOSTED_PHOTO_UNSUPPORTED pour $cas, sans toucher au stockage` (`it.each` : photo hébergée d’une recette
  d’Ana, adresse de photo définitive sans envoi, envoi temporaire `/photos/tmp/<uuid>`, adresse de photo avec
  paramètres `?w=800`) ; `accepte une adresse de photo externe` ; `refuse 400 un
corps invalide, sans rien modifier` ; `refuse 401 sans session et 403 à un compte user avant toute
validation` (corps invalide → 403 rôle, et Ana sur sa propre recette → 403 rôle, pas `OWNED_RECIPE`) ;
  `répond 404 pour une recette inconnue, refus journalisé` ; `journalise la modification et le refus sur la
recette d’un membre, sans titre`.

Écarts au plan : `removeRecipe` n’a pas de spec unitaire propre — fonction d’orchestration mince, prouvée par
les deux routes qui l’appellent (photo du propriétaire, démonstration sans stockage, route d’auteur
constante) ; `decideModeratorEdit` gagne le cas « démonstration masquée » ; 413 non rejoué (`bodyLimit`
global, déjà couvert par `app.spec.ts`) ; le 403 de rôle est porté par l’auteur du contenu (Ana, Bob).
Décision de la session principale (2026-11-13, incohérence relevée au RED) : sur `PUT
/api/admin/recipes/:id`, toute adresse d’image que `classifyImageUrl(url, base)` ne classe pas `external`
est refusée en 422 `HOSTED_PHOTO_UNSUPPORTED`, sans aucune opération de stockage — photo définitive
hébergée, mais aussi envoi temporaire et adresse sous la base des photos décorée (`?query`), que
`hostedPhotoAt` aurait laissé passer comme externes. Contre-épreuves vertes par construction : `laisse inchangée la suppression par l’autrice…` et `refuse à
l’admin la route d’auteur…` (elles verrouillent l’extraction de `removeRecipe`, comportement constant).

Sweep (signatures, ancien contrat, états seedés) :

- Signatures : `moderationScene` gagne un second paramètre facultatif (2 appels existants inchangés) ;
  `PhotoLibrary` gagne `isHosted` — aucune doublure littérale du port dans les specs (grep `PhotoLibrary` :
  toutes passent par `createPhotoLibrary`, `account-erasure.ts` n’en prend qu’un `Pick<…, 'eraseAllOf'>`) ;
  `moderationRoutes` n’est appelé que par `app.ts` ; `ModerationAction` s’élargit, l’épinglage de
  `security-log.spec.ts` exclut déjà `ModerationAuditEvent`. Route d’auteur `DELETE` : contrat inchangé
  (200 `{ id }`), couvert par `recipe-photo-lifecycle.spec.ts` et `app.spec.ts`, aucun test à adapter.
- Aucun changement de contrat, aucune adaptation mécanique ; front non touché (aucun schéma partagé ne
  change en tranche 4).

À faire au GREEN :

- `server/moderation/moderation-decision.ts` : `ModeratorEditDecision`, `decideModeratorEdit(recipe | null)`
  (seule erreur de typecheck actuelle : `TS2307` sur ce module ; lint : 4 `no-unsafe-call` en cascade).
- `server/recipes/recipe-removal.ts` : `removeRecipe({ store, photos }, recipe)` → `boolean` ; route d’auteur
  `DELETE /api/recipes/:id` refaite dessus (200 `{ id }` et 404 « disparue » inchangés).
- `PhotoLibrary.isHosted(url)` = `classifyImageUrl(url, publicBaseUrl).kind !== 'external'` (pas
  `hostedPhotoAt(...) !== null`, cf. décision ci-dessus).
- `ModerationAction` + `'admin-recipe-delete' | 'admin-comment-delete' | 'admin-recipe-edit'`.
- `moderationRoutes` reçoit `photos` ; routes `DELETE /recipes/:id` (204), `DELETE /comments/:id` (204,
  `comments.remove` après `getById(id, UNRESTRICTED_SCOPE)`), `PUT /recipes/:id` (`UpdateRecipeSchema` ;
  404 → 403 `{ code: 'OWNED_RECIPE', title: 'Recette d’un membre : seul son auteur la modifie' }` → 422
  `{ code: 'HOSTED_PHOTO_UNSUPPORTED' }` → `store.update`, vue `toRecipeView(updated, admin)`), chaînes
  `moderationAudit → adminLimit → requireAdmin → validate`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-13 17:49, 23 failed / 1755 total, plus 1 fichier en échec d’import attendu —
`server/moderation/moderation-decision.spec.ts`, module `moderation-decision.ts` absent, 4 tests non
collectés, précédent tranche 1). Nature : 23 `AssertionError` — `expected 404 to be 204 | 200` (routes
absentes), problem+json 404 au lieu de 401 / 403 / 400 / 422 / `OWNED_RECIPE`, événements d’audit absents
(`expected [] to deeply equal [ … ]`). Les deux cas ajoutés après décision (envoi temporaire, adresse
avec paramètres) sont rouges aujourd’hui par l’absence de route (problem+json 404 au lieu de 422) ; avec la
route et un `isHosted` fondé sur `hostedPhotoAt`, ils resteraient rouges (200 au lieu de 422). Typecheck : seule erreur `TS2307` ci-dessus ; lint et format verts sur
les fichiers touchés hors cascade de ce module. Les 1732 autres tests serveur (tranches 1 à 3 et les deux
contre-épreuves comprises) restent verts ; front non touché (`pnpm run test` non relancé).

### Tranche 5 — liste des contenus masqués côté serveur

**Pur** — `server/moderation/hidden-content.spec.ts` : `excerptOf` (court rendu tel quel, coupe à
120 points de code avec « … », émoji non coupé, espaces réduits) ; `mergeHiddenPage` (`classe
recettes et commentaires du plus récent au plus ancien masquage`, `place la recette avant le
commentaire masqués au même instant`, `découpe la deuxième page`, `rend une page vide au-delà`).
`src/app/core/models/moderation.model.spec.ts` : parse d'une page valide, refus d'un type inconnu.

**Contrat** — `server/store.spec.ts`, `server/comment-store.spec.ts` : `liste les contenus masqués du
plus récent au plus ancien, bornés par la limite` ; `compte les contenus masqués` ; `n’y fait plus
figurer un contenu rétabli`.

**Routes** — `server/moderation/hidden-content-list.spec.ts` (`Clock` figée) :

- `liste recettes et commentaires masqués, 20 par page, avec le total` — 23 contenus.
- `rend type, titre ou extrait, nom de l’auteur et date de masquage` ; recette de démonstration →
  `authorName: null`.
- `refuse 400 une page nulle, décimale ou au-delà de 50`.
- `ne laisse aucune réponse en cache`.
- `journalise la consultation` ; `refuse 401 / 403`.
- **Balayage final** — `server/moderation/admin-moderation-access.spec.ts` : `refuse 401 chaque
route de modération sans session` / `403 à un compte user` (`it.each` × 8) ; `répond 429 au-delà de
60 requêtes admin par minute`.

**RED (qa)** — tests neufs : `server/moderation/hidden-content.spec.ts` (11),
`server/store.spec.ts` (+5 par implémentation, 10 exécutions), `server/comment-store.spec.ts` (+6, 12
exécutions), `server/auth/auth-account-names.spec.ts` (3 par base, 6 exécutions),
`server/moderation/hidden-content-list.spec.ts` (13), `server/moderation/admin-moderation-access.spec.ts`
(24), `src/app/core/models/moderation.model.spec.ts` (10), `server/security-log.spec.ts` (1 épinglage de
type). Builders front : `src/app/features/moderation/testing/moderation-http.ts` (`aHiddenRecipe`,
`aHiddenComment`, `aHiddenContentPage`) ; serveur : `aStoredRecipe` / `aStoredComment` réutilisés.

- Pur : `excerptOf` (`it.each` : court rendu tel quel ; 120 points de code exactement, rendu tel quel ;
  121 → 120 + « … » ; émojis non coupés ; espaces et retours à la ligne réduits à un ; réduction **avant**
  le comptage) ; `mergeHiddenPage` : `classe recettes et commentaires du plus récent au plus ancien
masquage` ; `place les recettes avant les commentaires masqués au même instant, puis par identifiant
décroissant` ; `découpe la deuxième page` ; `rend une dernière page incomplète` ; `rend une page vide
au-delà du dernier contenu`.
- Contrat recettes (mémoire + Postgres, démonstrations aux identifiants connus pour les égalités de
  date) : `liste les recettes masquées de la plus récente à la plus ancienne, bornées par la limite` ;
  `départage par identifiant décroissant les recettes masquées au même instant` ; `rend entières les
recettes masquées de tous les auteurs, démonstrations comprises` ; `compte les recettes masquées` ;
  `n’y fait plus figurer une recette rétablie`.
- Contrat commentaires (sur la matrice `seedHiddenComments` de la tranche 3) : `liste les commentaires
masqués du plus récent au plus ancien, bornés par la limite` ; `départage par identifiant décroissant…` ;
  `liste les commentaires masqués de toutes les recettes, masquées comprises, avec le nom de leur auteur`
  (égalité complète) ; `compte les commentaires masqués` ; `n’y fait plus figurer un commentaire rétabli` ;
  `n’y fait plus figurer le commentaire masqué d’une recette supprimée` (tue l'absence d'émulation de la
  clé étrangère en mémoire).
- `namesOf` (Better Auth, mémoire + Postgres) : `rend le nom de chaque compte demandé` ; `ne rend que les
comptes demandés et ignore un identifiant inconnu` ; `rend une table vide pour une liste vide`.
- Routes (`moderationScene`, horloge avancée d'une minute à chaque écriture : dates distinctes, budgets
  de débit renouvelés) : `liste recettes et commentaires masqués, 20 par page, du plus récent au plus
ancien, sans trou ni doublon` (23 contenus : 2 recettes intercalées parmi **21** commentaires, la page 2
  dépend du 21ᵉ commentaire — tue une lecture de 20 lignes par store au lieu de `page × 20`) ; `rend type,
titre ou extrait, nom de l’auteur et date de masquage, sans le texte complet` (égalité exacte de la
  page : commentaire de Bob sous la recette masquée d'Ana, `excerpt` de 120 points de code + « … », aucun
  `body` ; recette d'Ana `authorName: 'Ana'` ; démonstration `authorName: null`) ; `place la recette avant
le commentaire masqués au même instant` ; `ne liste plus les contenus rétablis` ; `rend une page vide
au-delà du total, jusqu’à la page 50` ; `refuse 400 %s` (`it.each` : nulle, négative, décimale, non
  numérique, 51) ; `ne laisse aucune réponse en cache` ; `refuse 401 sans session et 403 à un compte user,
avant de valider la page` ; `journalise la consultation et le refus d’un compte user, sans contenu`
  (égalité exacte, sans `contentId`).
- Balayage : `refuse 401 $method $path sans session`, `refuse 403 … à un compte user`, `répond 429 à …
au-delà de 60 requêtes admin par minute et par IP` (`it.each` × 8 routes ; budget épuisé par 60 requêtes
  anonymes sur `/api/admin/accounts` depuis la même IP : prouve un budget `admin` partagé et posé avant
  le rôle ; horloge figée).
- Type : `ModerationAuditEvent['action']` épinglé sur les 8 actions (`security-log.spec.ts`, niveau
  module).
- Front : `accepte une page mêlant commentaire, recette d’un membre et recette de démonstration` ; `refuse
%s` (type inconnu, commentaire sans recette, commentaire sans auteur, date de masquage absente) ; `lit la
page 1 par défaut et accepte la page 50` ; `refuse la page %s` (0, 51, 1.5, deux).

Écarts au plan :

- `mergeHiddenPage` : le plan ne fixe pas sa sortie ; les tests la fixent à
  `readonly HiddenEntry[]`, `HiddenEntry = { kind: 'recipe'; recipe: StoredRecipe } | { kind: 'comment';
comment: StoredComment }`, entrées passées dans l'ordre des stores (`hidden_at DESC, id DESC`).
- `excerptOf` : « 120 points de code au plus, … ajouté si coupé » est lu comme 120 points de code de
  texte **puis** « … » (121 au total) ; espaces réduits avant le comptage ; aucune exigence sur le `trim`.
- `namesOf` testé directement sur l'adaptateur Better Auth (mémoire + Postgres) en plus de la route ; le
  test « une seule requête » n'est pas posé (non observable sans espion de l'adaptateur).
- Balayage 429 sur les 8 routes (le plan n'en demandait qu'un) ; les 21 lignes des 7 routes existantes
  sont vertes par construction (contre-épreuves : elles verrouillent l'ordre `audit → débit → rôle`), les
  3 lignes de `GET /hidden` sont rouges.
- Borne de lecture (1 000 lignes par store à la page 50) : non observable par la route ; couverte par le
  400 à la page 51 et la découpe pure.

Sweep (signatures, ancien contrat, états seedés) :

- Signatures : `RecipeStore` et `CommentStore` gagnent `listHidden` / `countHidden` — doublures
  littérales de `RecipeStore` (grep `: RecipeStore = {`, `): RecipeStore =>`) : `recipe-photo-lifecycle.spec.ts`
  et `uploads.spec.ts` ; aucune doublure de `CommentStore` ni d'`AccountAdministration` (grep
  `implements`, littéraux, `satisfies`) ; `ModerationAction` s'élargit (`admin-hidden-list`), l'épinglage
  existant exclut déjà `ModerationAuditEvent`.
- Adaptation mécanique : `server/images/recipe-photo-lifecycle.spec.ts` et `server/images/uploads.spec.ts`
  — 2 sites chacun (relais `listHidden` / `countHidden` vers le store sain). Aucune valeur attendue modifiée.
- Aucun changement de contrat : aucune valeur existante ne change (la liste est neuve, aucun état seedé ne
  change de sens).

À faire au GREEN :

- `server/moderation/hidden-content.ts` : `excerptOf(body)`, `HiddenEntry`, `mergeHiddenPage(recipes,
comments, { offset, limit })`, `toHiddenContentView(...)`.
- `RecipeStore.listHidden(limit)` / `countHidden()` (mémoire + Drizzle, `hidden_at DESC, id DESC`) ;
  `CommentStore.listHidden(limit)` / `countHidden()` (mémoire : commentaires d'une recette supprimée
  exclus ; Drizzle : nom courant de l'auteur joint, comme `page`).
- `AccountAdministration.namesOf(ids)` + implémentation Better Auth (`findMany` `in`, `limit: ids.length`,
  vide sans requête).
- `src/app/core/models/moderation.model.ts` : `HiddenContentSchema`, `HiddenContentPageSchema`,
  `HIDDEN_CONTENT_MAX_PAGE = 50`, `HiddenContentQuerySchema`.
- `ModerationAction` + `'admin-hidden-list'` ; route `GET /api/admin/hidden` (`moderationAudit →
adminLimit → requireAdmin → validate('query', HiddenContentQuerySchema)`, `no-store`, `namesOf` sur les
  `ownerId` non nuls de la page) ; `moderationRoutes` reçoit l'administration (`auth.administration`).

Scaffold dû au GREEN — typecheck : `tsconfig.server.json` 33 erreurs, toutes de cette nature (`TS2339` /
`TS2551` `listHidden` / `countHidden` / `namesOf` absents, `TS2561` sur les deux doublures, `TS2307`
`hidden-content.js`, `TS2344` sur l'épinglage de `ModerationAction`, `TS7006` / `TS7031` en cascade) ;
`tsconfig.spec.json` et `tsconfig.app.json` : `TS2307` `moderation.model` seulement (le fichier
`testing/moderation-http.ts` entre aussi dans le programme de l'app, comme `admin-http.ts`). Lint : 58
`no-unsafe-*` en cascade de ces symboles ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-13 18:19, 44 failed / 1824 total, plus 1 fichier en échec d'import attendu —
`server/moderation/hidden-content.spec.ts`, module `hidden-content.ts` absent, 11 tests non collectés,
précédent tranches 1 et 4 —, et `pnpm run test` le 2026-11-13 18:24 après `pnpm ng cache clean` : échec
de construction attendu, `Could not resolve "./moderation.model"`, module partagé absent, 10 tests non
collectés). Nature : stores et `namesOf` → `TypeError: … is not a function` (méthodes du port absentes,
précédent tranches 1 et 3, 28 exécutions) ; routes → 16 `AssertionError` (`expected 404 to be 200`,
problem+json 404 au lieu de 400 / 401 / 403, `expected 404 to be 429`). Les 1780 autres tests serveur
(1759 des tranches 1 à 4 et les 21 lignes vertes du balayage) restent verts ; front sans le nouveau
fichier (`pnpm run test --exclude src/app/core/models/moderation.model.spec.ts`) : 1983 passed / 1983.

### Tranche 6 — l'auteur et l'admin voient l'état masqué

**Pur** — `comment-row.spec.ts` : `marque masqué un commentaire qui a une date de masquage`.
`catalog.facade.spec.ts` : `ne met jamais une recette masquée en vitrine`.

**UI** :

- `recipe-detail-modal.spec.ts` : `affiche le bandeau « Masqué par la modération » à l’autrice,
avec la mention qu’elle seule et l’administration la voient` ; `n’affiche aucun bandeau pour une
recette visible` ; `ne propose pas « Rétablir » à l’autrice` ; `affiche les titres similaires
comme avant` (extraction, comportement constant) ; `n’a aucune violation axe avec le bandeau`.
- `catalog-page.spec.ts` (ou `row-slider`) : `marque d’un badge la carte d’une recette masquée`.
- `my-recipes-page.spec.ts` : `marque d’un badge la recette masquée, toujours supprimable`.
- `recipe-feedback.spec.ts` : `marque d’un badge son commentaire masqué pour son auteur`.

**Hors suite** : `pnpm build`, budget initial avant / après (consigné au journal).

**RED (qa)** — 25 tests neufs, 18 rouges, 7 verts par construction (contre-épreuves et caractérisation) :

- `src/app/features/recipe-feedback/domain/comment-row.spec.ts` (créé, 2) : `marque masqué un commentaire
qui a une date de masquage` (`hidden: true`) ; `ne marque pas masqué un commentaire sans date de
masquage` (`hidden: false`, tue un champ absent).
- `src/app/features/recipes/catalog.facade.spec.ts` (+4) : `ne met jamais une recette masquée en vitrine,
%s` (`it.each` : favori masqué à bannière → `curry` ; première recette à bannière masquée → `tatin` ;
  première recette masquée sans aucune bannière → `risotto`) ; `ne met rien en avant quand toutes les
recettes sont masquées` (`null`).
- `src/app/features/recipes/ui/catalog-page.spec.ts` (+3, session d'Ana, recette masquée `canEdit`) :
  `marque d’un badge chaque carte de la recette masquée, et seulement elle` (badges par carte des
  carrousels : `[1, 1, …]` pour la recette masquée, `[0, …]` pour l'autre) ; `marque d’un badge la recette
masquée dans les résultats d’une recherche` (grille de résultats, `[1]`) ; `ne présente aucune violation
axe avec une carte marquée masquée`.
- `src/app/features/account/ui/my-recipes-page.spec.ts` (+3) : `marque d’un badge la recette masquée,
toujours ouvrable et supprimable` (badges par carte `[1, 0]`, boutons « Soupe au pistou » et « Supprimer
  Soupe au pistou » présents) ; `affiche « Masqué » et réserve « par la modération » aux lecteurs d’écran`
  (badge « Masqué » au texte complet « Masqué par la modération », partie `sr-only` = `['par la modération']`) ; axe avec la recette masquée.
- `src/app/features/recipe-feedback/ui/recipe-feedback.spec.ts` (+3) : `marque d’un badge le commentaire
masqué lu par %s, et seulement lui` (`it.each` : son auteur, qui garde « Modifier » et « Supprimer » ;
  l'admin, sans action en tranche 6) ; axe avec un commentaire masqué.
- `src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts` (+10) : `affiche à l’autrice, sous le
titre, le bandeau « Masqué par la modération » avec la mention qu’elle seule et l’administration la
voient` (un seul `role="note"`, après le `h2` dans l'ordre du document, aucune image annoncée dedans) ;
  `affiche à l’admin le même bandeau, sans la mention réservée à l’autrice` (texte exact
  `Masqué par la modération`) ; axe avec le bandeau — rouges. Vertes par construction : `n’affiche aucun
bandeau pour une recette visible`, `ne propose pas « Rétablir » à l’autrice` ; caractérisation de
  « Titres Similaires » (verrou de l'extraction) : `affiche jusqu’à trois titres de la même catégorie, sans
la recette ouverte, dans l’ordre du catalogue`, `n’affiche pas « Titres Similaires » sans autre recette
de la même catégorie`, `ouvre la fiche d’un titre similaire par %s` (clic, Entrée, Espace).

Écarts au plan :

- Aucun spec isolé de `HiddenNotice` : composant présentationnel, son contrat (rôle `note` du bandeau,
  texte « Masqué par la modération », icône non annoncée, partie `sr-only` du badge) est épinglé par les
  parents qui le composent. Bénéfice induit : aucun import d'un module absent, la suite front se construit
  et le RED est lisible test par test.
- Aucun test existant ne couvrait « Titres Similaires » (le plan supposait des tests à garder) : la
  caractérisation ci-dessus est écrite à la fiche, point d'entrée stable avant et après l'extraction.
- Badge aussi dans la **grille de résultats** (`catalog-results.ts`, absent du tableau des fichiers) :
  décision de l'utilisateur « l'auteur voit sa recette masquée dans le catalogue, avec le badge » et CA4
  (recherche, filtres).
- Badge du commentaire vérifié aussi pour l'admin (CA4 « l'admin le voit partout, avec le même bandeau »).
- `toCommentRow` asserté par `toMatchObject({ hidden })` : le builder `@angular/build:unit-test` type-check
  les specs, un accès `.hidden` sur `CommentRow` aurait cassé la construction de toute la suite.

Sweep (signatures, ancien contrat, états seedés) : aucun schéma partagé ne change en tranche 6 (`hiddenAt`
déjà requis depuis les tranches 1 et 3, builders `aRecipe` / `aComment` à `hiddenAt: null`) ; aucun état
seedé ne change de sens (une recette ou un commentaire à `hiddenAt: null` reste sans badge ni bandeau,
grep `hiddenAt` dans `src/**/*.spec.ts` : seuls les tests neufs le posent) ; `heroRecipe` : les 8 tests
existants servent des recettes non masquées, inchangés. Adaptation mécanique :
`recipe-detail-modal.spec.ts` — `openDetailOf` délègue à `openFicheOf(recipe, { session, … })` (session et
recette paramétrables, titre attendu relu sur la recette) ; aucune valeur attendue modifiée.

À faire au GREEN :

- `src/app/shared/ui/hidden-notice.ts` : bandeau `<p role="note">`, icône décorative, texte « Masqué par la
  modération » dans son propre élément ; phrase « Seuls vous et l’administration le voyez. » dans son
  propre élément, pour l'autrice seulement (pas pour l'admin) ; badge = « Masqué » + `<span
class="sr-only">` « par la modération » (espace compris : texte complet « Masqué par la modération »).
- Fiche : bandeau sous le `h2`, hors du titre ; « Titres Similaires » extrait dans
  `features/recipes/ui/similar-recipes.ts`, sortie identique.
- Badges : cartes de `row-slider.ts` **et** de `catalog-results.ts` ; carte de « Mes recettes » (le nom du
  bouton d'ouverture reste le titre seul) ; en-tête de `comment-item.ts` (via `CommentRow.hidden`).
- `toCommentRow` : `hidden: comment.hiddenAt !== null` ; `CatalogFacade.heroRecipe` ignore les recettes à
  `hiddenAt` posé.
- Hors suite : `pnpm build`, bundle initial avant / après (≤ 1 kB), au journal.

Correction après le GREEN (décision de la session principale, 2026-11-13) : les 9 tests de badge cherchaient
« Masqué par la modération » par `getByText` / `queryAllByText`, qui ne compare que les nœuds texte propres
d'un élément : le badge prescrit `<span>Masqué<span class="sr-only"> par la modération</span></span>` était
introuvable par construction. Seule la façon de trouver le badge change : helper partagé
`src/app/shared/ui/testing/hidden-badges.ts` — `hiddenBadgesIn(container)` cherche `getAllByText('Masqué', {
exact: true })` (le bandeau de la fiche, lui, porte « Masqué par la modération » en texte propre) et vérifie sur
chaque badge trouvé `textContent` normalisé = « Masqué par la modération » et `.sr-only` = `['par la
modération']` (`badgeParts`). Décomptes par carte (`[1, 0]`, `[1, 1, …]`, `[1]`) et « sur elle seule »
inchangés ; aucune valeur attendue modifiée (le test `sr-only` de « Mes recettes » attend la même partie
`['par la modération']`, accompagnée du texte complet). Fichiers : `catalog-page.spec.ts` (3 tests),
`my-recipes-page.spec.ts` (3), `recipe-feedback.spec.ts` (2 cas de l'`it.each` + axe).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test` le 2026-11-13 18:53
après `pnpm ng cache clean`, 18 failed / 2018 total ; première prise le 2026-11-13 18:47, même compte, avant la
correction de la recherche du badge). Nature : 18 échecs d'assertion comportementale — 15 `AssertionError`
(`hidden` absent de la ligne, vitrine sur la recette masquée, badges « Masqué » comptés `0` ou absents) et 3
`TestingLibraryElementError` d'élément absent (aucun `role="note"` dans la fiche), aucune erreur de harnais.
Typecheck (`pnpm run typecheck`, trois projets) vert, lint et format verts sur les fichiers touchés ; serveur
non touché (`pnpm run test:server` non relancé). Les 2000 autres tests front (1993 des tranches précédentes et
les 7 verts par construction) restent verts.

### Tranche 7 — modérer depuis la fiche

**Pur** — `moderation-notices.spec.ts` : 404 → « Ce contenu n’existe plus. » (`warning`) ; autre
échec → `failureNotice`. `comment-deletion.spec.ts` : la demande se construit depuis une ligne.

**Gateway** — `http-moderation.gateway.spec.ts` : verbe, URL encodée et parse de chaque méthode ;
réponse invalide rejetée.

**UI** — `features/moderation/ui/recipe-moderation.spec.ts` (fiche rendue, session admin) :

- `propose Masquer, Supprimer à l’admin, rien au visiteur ni à un membre` (et aucun chunk chargé
  sans le rôle).
- `masque la recette : bandeau affiché, bouton devenu Rétablir, focus conservé, toast`.
- `rétablit la recette masquée`.
- `supprime après confirmation : fiche fermée, recette retirée du catalogue, toast`.
- `n’envoie rien quand la confirmation est annulée`.
- `ne double pas le bouton Supprimer quand l’admin est l’auteur`.
- `signale un contenu disparu (404) et le retire du catalogue`.

**UI** — `features/moderation/ui/comment-moderation.spec.ts` (`RecipeFeedback` rendu, session
admin) :

- `propose Masquer et Supprimer sur chaque commentaire à l’admin seulement`.
- `masque un commentaire : badge affiché, bouton Rétablir, focus conservé, toast`.
- `supprime un commentaire d’autrui après confirmation : ligne retirée, focus sur Avis des
lecteurs, toast`.
- `supprime un commentaire sous une recette de démonstration`.
- `n’a aucune violation axe avec les boutons de modération`.

**Hors suite** : chunk de modération absent du chargement initial d'un visiteur (onglet réseau),
budget initial.

**RED (qa)** — 58 tests neufs (49 rouges, 9 verts par construction), 1 cas retiré et déplacé :

- `src/app/features/moderation/ui/recipe-moderation.spec.ts` (créé, 22 ; fiche rendue avec `ConfirmDialog` et
  `ToastStack`, `HttpTestingController`, `Playthrough`) : `propose à l’admin Masquer puis Supprimer, regroupés sous
« Modération » et décrits par le titre de la fiche` (groupe `role="group"` nommé « Modération », boutons
  `['Masquer', 'Supprimer']`, chacun décrit par « Gratin de la maison ») ; `ne propose aucune action de modération à
%s` (`it.each` : visiteur, membre, autrice, autrice d'une recette masquée — verts par construction) ; `ne déclare
le bloc différé de modération que pour l’admin` (`DeferBlockBehavior.Manual`, `getDeferBlocks()` : 1 bloc pour
  visiteur et membre — verts —, 2 pour l'admin — rouge) ; `ne double pas le bouton Supprimer quand l’admin est
l’auteur` (groupe `['Masquer']`, un seul bouton `/^Supprimer/` : « Supprimer cette recette ») ; `masque la recette`
  (`PUT /api/admin/recipes/r-1/hidden`, bandeau exact « Masqué par la modération », groupe `['Rétablir',
'Supprimer']`, focus sur « Rétablir », `hiddenAt` de la recette dans `RecipeService.recipes()`, toast
  `success` « Recette masquée. ») ; `rétablit la recette masquée` (symétrique, `DELETE …/hidden`, « Recette
  rétablie. ») ; `n’envoie qu’un masquage pour un double clic` ; `supprime après confirmation` (alertdialog
  « Supprimer « Gratin de la maison » ? », `DELETE /api/admin/recipes/r-1` → 204, fiche fermée, catalogue `['r-2']`,
  « Recette supprimée. ») ; `passe par la route d’administration, jamais par celle de l’auteur` ; `n’envoie rien
quand la confirmation est annulée et rend le focus à Supprimer` ; `signale un contenu disparu (404) au %s`
  (`it.each` masquage / suppression : `warning` « Ce contenu n’existe plus. », fiche fermée, catalogue `['r-2']`) ;
  `notifie un refus %s du masquage` (`it.each` sur `WRITE_FAILURES` 403, 429 avec et sans `Retry-After` : toast
  exact, aucun bandeau, groupe inchangé, `hiddenAt` nul au catalogue) ; `accepte une nouvelle action après un
échec` ; axe avec les actions.
- `src/app/features/moderation/ui/comment-moderation.spec.ts` (créé, 17 ; même fiche, `RecipeFeedback` compris) :
  `propose Masquer et Supprimer sur chaque commentaire d’autrui à l’admin, décrits par l’en-tête du commentaire` ;
  `ne double pas Supprimer sur un commentaire que l’admin peut déjà supprimer` (`['Masquer', 'Modifier',
'Supprimer']`, triés) ; `marque d’un badge le commentaire masqué et propose à l’admin Rétablir et Supprimer` ;
  `ne propose aucune action de modération à %s` (`it.each` : visiteur, membre, autrice de la recette — verts par
  construction) ; `masque un commentaire` (`PUT /api/admin/comments/c-bob/hidden`, badge sur la seule ligne
  masquée, `['Rétablir', 'Supprimer']`, focus sur « Rétablir », « Commentaire masqué. ») ; `rétablit un
commentaire masqué` (« Commentaire rétabli. ») ; `supprime un commentaire d’autrui après confirmation` (alertdialog
  « Supprimer le commentaire de Bob ? », `DELETE /api/admin/comments/c-bob`, jamais `/api/comments/c-bob`, ligne
  retirée, focus sur « Avis des lecteurs », « Commentaire supprimé. ») ; `supprime un commentaire sous une recette
de démonstration` ; annulation (aucune requête, focus rendu à « Supprimer ») ; 404 au masquage et à la
  suppression (« Ce contenu n’existe plus. », ligne retirée) ; refus 403 / 429 (toast exact, ligne inchangée) ; axe.
- `src/app/features/moderation/infra/http-moderation.gateway.spec.ts` (créé, 11) : verbe et URL des six actions,
  réponse parsée rendue (`Recipe` / `RecipeComment`), `void` pour les suppressions, identifiant encodé
  (`a%2Fb%20%C3%A9`, recette et commentaire), `ZodError` sur une recette sans `hiddenAt` et un commentaire à la date
  invalide, refus 404 propagé en `HttpErrorResponse`.
- `src/app/features/moderation/moderation-notices.spec.ts` (créé, 7) : 404 → `warning` « Ce contenu n’existe
  plus. » ; 401, 403, 429 (avec et sans délai), réseau, 500 → messages génériques écrits en clair.
- `src/app/features/recipe-feedback/domain/comment-deletion.spec.ts` (+1) : `se construit depuis une ligne
affichée` (`toCommentRow(…)` passée à `commentDeletionRequest` → « Supprimer le commentaire de Cléo ? ») — rouge au
  typecheck (`TS2345`), le contrat est le type `Pick<RecipeComment, 'canEdit' | 'authorName'>`.

Harnais et doublures (test seul) : `src/app/features/moderation/testing/moderated-fiche.ts` (`openModeratedFiche` :
session, catalogue, favoris, votes et première page de commentaires servis **avant** toute attente de stabilité ;
`deferBlocksOfFiche` en `Manual`) ; `moderation-http.ts` gagne les six matchers (`hideRecipe`, `restoreRecipe`,
`adminDeleteRecipe`, `hideComment`, `restoreComment`, `adminDeleteComment`, identifiants encodés).

Écarts au plan :

- Les deux specs UI montent la **fiche complète** (et non `RecipeFeedback` seul pour les commentaires) :
  `ModerationFacade` dépend de `RecipeService`, dont le catalogue part en requête à sa création ; monté seul,
  `RecipeFeedback` laisserait cette requête en vol (stabilité bloquée) ou ferait tomber l'injection de
  `RecipeGateway`.
- Cas ajoutés : restauration d'un commentaire (CA4), double clic, nouvelle action après échec, refus 403 / 429 côté
  recette et commentaire, 404 sur la suppression, route d'auteur jamais appelée, axe aussi sur la fiche.
- Pas de test isolé de `RecipeService.replaceRecipe` / `forgetRecipe` ni de `RecipeCommentsFacade.apply` : prouvés
  par le catalogue et la liste rendue (une méthode absente de `RecipeService` aurait cassé la construction de toute
  la suite) ; `deleteRecipe` reste couvert par ses tests existants.
- Focus après suppression d'une recette non épinglé (fiche fermée, comme pour l'auteur ; plan muet sur la cible).
- Ordre des boutons d'un commentaire de l'admin-auteur comparé trié (le plan ne fixe pas l'ordre entre actions
  d'auteur et de modération) ; ordre du groupe de la fiche épinglé (`Masquer`/`Rétablir` puis `Supprimer`).

Sweep (ancien contrat, états seedés) : `grep "role: 'admin'"` dans `src/**/*.spec.ts` — seul état seedé qui change
de sens : un commentaire lu par l'admin. `recipe-feedback.spec.ts` y attendait `actions: []` (« sans action en
tranche 6 ») et montait `RecipeFeedback` sans `RecipeService` : le cas `l’admin` est **retiré** de l'`it.each` et
**déplacé** dans `comment-moderation.spec.ts` (`marque d’un badge le commentaire masqué et propose à l’admin
Rétablir et Supprimer`, nouvelle valeur `['Rétablir', 'Supprimer']`). `recipe-detail-modal.spec.ts` (admin, bandeau
exact, aucun commentaire) : inchangé, son harnais fournit déjà `RecipeGateway`. `commentDeletionRequest` : seul
appelant (`RecipeCommentsFacade.remove`) passe un `RecipeComment`, compatible avec le `Pick`. Aucune valeur
calibrée ne change. Aucune adaptation mécanique.

À faire au GREEN :

- `features/moderation/domain/moderation.gateway.ts` (`ModerationGateway`, six actions) ;
  `infra/http-moderation.gateway.ts` (`HttpModerationGateway`, `@Injectable()`, `PUT|DELETE
/api/admin/recipes/:id/hidden`, `DELETE /api/admin/recipes/:id`, idem `comments`, `encodeURIComponent`,
  `RecipeSchema` / `RecipeCommentSchema.parse`, `void` sur 204).
- `moderation-notices.ts` (racine de la feature : dépend de `core/http`, donc hors `domain/`) : `moderationFailureNotice(cause)` (404 → `warning` « Ce contenu n’existe plus. »,
  sinon `failureNotice`) et les six toasts de succès (« Recette masquée. », « Recette rétablie. », « Recette
  supprimée. », « Commentaire masqué. », « Commentaire rétabli. », « Commentaire supprimé. »).
- `moderation.facade.ts` (`busy`, une action en vol ignore les suivantes, y compris après un double clic ;
  confirmations par `recipeDeletionRequest` / `commentDeletionRequest(row)`).
- `ui/recipe-moderation.ts` : `role="group" aria-label="Modération"`, « Masquer » / « Rétablir » (même bouton, focus
  conservé), « Supprimer » si `!recipe.canEdit`, `aria-describedby` vers un `id` posé sur le `h2` de la fiche ;
  fournit `ModerationFacade` et `{ provide: ModerationGateway, useClass: HttpModerationGateway }`.
- Fiche : `@if (isAdmin()) { @defer (on immediate) { <app-recipe-moderation [recipe]="r" /> } }` (un seul bloc
  différé de plus, absent pour tout autre lecteur).
- `ui/comment-moderation.ts` sous `@if (moderator) @defer` dans `comment-item.ts` (« Masquer » / « Rétablir »,
  « Supprimer » si `!row.canDelete`, `aria-describedby` = id de l'en-tête) ; `CommentChange` remonté jusqu'à
  `RecipeCommentsFacade.apply` ; focus sur « Avis des lecteurs » après une suppression ou un 404.
- `RecipeService.replaceRecipe(recipe)` / `forgetRecipe(id)` (catalogue et fiche) ; `deleteRecipe` réutilise
  `forgetRecipe` ; `commentDeletionRequest(comment: Pick<RecipeComment, 'canEdit' | 'authorName'>)`.
- Hors suite : chunk de modération absent du chargement initial d'un visiteur, bundle initial avant / après.

Scaffold dû au GREEN — typecheck : `tsconfig.spec.json` 3 erreurs, toutes de cette nature (`TS2307`
`./moderation-notices`, `TS2307` `./http-moderation.gateway`, `TS2345` `CommentRow` passé à
`commentDeletionRequest`) ; `tsconfig.app.json` et `tsconfig.server.json` verts. Lint : 37 `no-unsafe-*` en cascade
des deux modules absents, aucune autre erreur ; format vert ; aucun motif d'archéologie. Le builder Angular ne
compile pas ces 3 fichiers tant que les symboles manquent : la preuve est prise sans eux. Contrôle préalable avec un
scaffold **inerte** jetable (gateway rendant `NEVER`, notice `{ kind: 'info', text: '' }`, retiré ensuite) :
`pnpm run test --exclude …/comment-deletion.spec.ts` le 2026-11-13 19:22, 48 failed / 2071 total — les 18 tests de
gateway et de notices tombent sur `Expected one matching request …, found none` et `AssertionError` (notice
attendue), aucune erreur de harnais ; sous scaffold, `tsconfig.spec.json` ne garde que le `TS2345`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
src/app/features/recipe-feedback/domain/comment-deletion.spec.ts --exclude
src/app/features/moderation/domain/moderation-notices.spec.ts --exclude
src/app/features/moderation/infra/http-moderation.gateway.spec.ts` le 2026-11-13 19:23, après `pnpm ng cache clean`,
30 failed / 2053 total). Nature : 30 échecs d'assertion comportementale — 29 `TestingLibraryElementError` d'élément
absent (groupe « Modération » introuvable ×15, boutons « Masquer » / « Rétablir » / « Supprimer » d'un commentaire
introuvables) et 1 `AssertionError` (`expected [DeferBlockFixture] to have a length of 2 but got 1`), aucune erreur
de harnais, de DI ni d'expiration de requête. Les 2023 autres tests front restent verts (2014 des tranches 1 à 6,
hors les 3 tests existants du fichier exclu, et les 9 verts par construction) ; serveur non touché
(`tsconfig.server.json` vert, `pnpm run test:server` non relancé).

### Tranche 8 — contenus masqués dans `/admin` et finitions

**Pur** — `hidden-content-row.spec.ts` : libellés de type, titre ou extrait, auteur ou « Recette de
démonstration », date en Europe/Paris.

**UI** — `features/moderation/ui/hidden-content-section.spec.ts` (`AdminPage` rendue) :

- `liste les contenus masqués avec type, contenu, auteur et date, et annonce leur nombre`.
- `annonce qu’aucun contenu n’est masqué`.
- `pagine et met le focus sur Contenus masqués` ; libellé de navigation propre.
- `rétablit un contenu : ligne retirée, toast, focus sur Contenus masqués`.
- `ouvre la fiche d’une recette ou de la recette d’un commentaire`, `recharge la liste à la
fermeture de la fiche`.
- `affiche l’erreur de lecture et Réessayer`.
- `n’a aucune violation axe sur la page complète`.
- `admin-page.spec.ts` existant : pagination des comptes inchangée après renommage.

**Hors suite** (consigné au journal) : parcours clavier navigateur, rendu 1280 et 375 px (tableau
défilant dans sa région, aucune barre horizontale de page), mesure du bundle initial avant /
après (`pnpm build`), puis répétition de `0009` sur branche Neon jetable et application en
production avec l'accord de l'utilisateur, **avant** fusion.

**RED (qa)** — 25 tests neufs, tous rouges ; 1 harnais et 1 suite existante adaptés à iso-invariant.

- `src/app/features/moderation/domain/hidden-content-row.spec.ts` (créé, 5) : `présente une recette masquée par
son titre et son auteur` (`toEqual` complet : `kindLabel 'Recette'`, `label` = titre, `recipeId` = `id`) ;
  `présente une recette de démonstration, sans auteur, comme telle` (`authorLabel 'Recette de démonstration'`) ;
  `présente un commentaire masqué par son extrait, son auteur et la recette qui le porte` (`toEqual` complet,
  `recipeId` de la recette) ; `date le masquage … à l’heure de Paris` (`it.each` : `2026-11-12T23:30Z` → « 13
  novembre 2026 », `2026-07-31T22:15Z` → « 1 août 2026 », heure d'hiver et d'été).
- `src/app/features/moderation/ui/hidden-content-section.spec.ts` (créé, 20 ; `AdminPage` rendue dans le shell par
  `openAccountApp`, comptes et contenus masqués servis à l'arrivée, toasts lus dans `ToastStack`) :
  - lecture : `demande la première page des contenus masqués à l’arrivée` (`GET /api/admin/hidden?page=1`) ;
    `liste les contenus masqués sous les comptes…` (`h2` `['Comptes', 'Contenus masqués']`, statut « 3 contenus
    masqués », tableau nommé « Contenus masqués, page 1 sur 1 », colonnes `Type, Contenu, Auteur, Masqué le,
Actions`, `rowheader` = cellule Contenu (titre ou extrait), cellules exactes dont « Recette de démonstration » et « Voir Rétablir ») ;
    `enveloppe le tableau dans une région défilante nommée par sa légende` (`tabindex="0"`) ; `décrit Voir et
Rétablir par le contenu de leur ligne` (`aria-describedby` → titre ou extrait exact) ; `annonce qu’aucun contenu
n’est masqué` (« Aucun contenu masqué. », aucun bouton) ; `affiche l’erreur de lecture après %s et relit sur
Réessayer` (`it.each` : 500, réponse invalide au schéma — `role="alert"` « La liste des contenus masqués n’a pas
    pu être chargée. », aucun tableau ni toast, comptes intacts, relecture page 1).
  - pagination : `a sa propre navigation, distincte de celle des comptes` (« Pages des comptes » / « Pages des
    contenus masqués ») ; `passe à la page suivante puis précédente…` (`aria-busy="true"` pendant la lecture,
    `page=2` puis `page=1`, légende « page 2 sur 2 », focus sur le `h2`, bornes inactives sans requête) ; `plafonne
la pagination à 50 pages` (`total` 1234 → « page 1 sur 50 »).
  - rétablir : `rétablit %s` (`it.each` recette / commentaire : `DELETE /api/admin/{recipes|comments}/:id/hidden`,
    relecture page 1, ligne restante exacte, « 1 contenu masqué », toast « Succès : Recette rétablie. » /
    « Commentaire rétabli. », focus sur le `h2`) ; `n’envoie qu’un rétablissement pour un double clic` ; `signale un
contenu disparu et relit la liste` (404 → « Avertissement : Ce contenu n’existe plus. ») ; `annonce un refus pour
trop de requêtes sans relire la liste` (429, « Réessayez dans 30 secondes. », ligne gardée).
  - voir : `ouvre la fiche %s` (`it.each` : recette masquée, recette d'un commentaire — `GET /api/recipes/:recipeId`,
    `h2` de la fiche) ; `relit la page courante à la fermeture de la fiche ouverte depuis la liste` (« Fermer » →
    `page=1`, lignes et statut relus) ; `signale une recette disparue à l’ouverture et relit la liste` (404 →
    « Ce contenu n’existe plus. », aucune fiche).
  - axe sur la page complète, contenus listés.

Harnais et doublures (test seul) : `moderation-http.ts` gagne `isHiddenContentRead`, `hiddenContentQueryOf`,
`serveHiddenContent` ; `account-app.harness.ts` répond aux lectures de fond `GET /api/admin/hidden` par une page vide
(sans quoi la lecture en vol retiendrait `whenStable` dans toute suite qui ouvre `/admin`).

Sweep (états seedés, ancien contrat) : toute suite qui ouvre `/admin` va recevoir une seconde section avec son propre
`role="status"`, son tableau et sa pagination. `admin-page.spec.ts` — seul consommateur — interrogeait sans portée
`getByRole('status')`, `getByRole('table')` et les boutons « Page précédente / suivante » : ils lèveraient « plusieurs
éléments » au GREEN. Adaptation mécanique : `admin-page.spec.ts` — 10 sites repointés (statut des comptes hors de la
région « Contenus masqués », tableau nommé `/^Comptes inscrits, page /`, boutons dans la navigation « Pages des
comptes »), aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée ; ces 55 tests restent verts avant et
après le renommage `AdminPagination` (le nom « Pages des comptes » est déjà celui de l'hôte actuel). `require-admin.guard
.spec.ts` (routes factices) et `account-page.spec.ts` (lien seulement) ne rendent pas `AdminPage` : non impactés.
Aucune valeur calibrée ne change.

Décisions de la session principale (2026-11-13, après le premier RED) :

- En-tête de ligne : la cellule **Contenu** (titre ou extrait) est le `th scope="row"`, pas le type — c'est elle qui
  distingue les lignes au lecteur d'écran ; « Voir » et « Rétablir » restent décrits par elle. Seule l'assertion des
  `rowheader` change (`['Trop sucré à mon goût.', 'Soupe d’Ana', 'Gratin dauphinois']`) ; cellules, colonnes et
  descriptions inchangées.
- Auteur effacé (`authorName: ''`, course rare) : pas de test ; l'implémentation affiche un tiret.
- Rétablir depuis la liste ne met pas à jour le catalogue (`RecipeService`) : pas de test, dette notée.
- Textes d'erreur et de 404, relecture après 404, aucune relecture après 429, plafond front de 50 pages, aucun test de
  gateway pour `hiddenPage` : choix acceptés.

Écarts au plan :

- Aucun ajout à `http-moderation.gateway.spec.ts` pour `hiddenPage` : appeler une méthode absente casse la compilation
  du fichier et en exclurait les 11 tests verts ; verbe, URL, `page` et parse Zod (réponse invalide → erreur inline)
  sont prouvés par la section.
- « Ce contenu n’existe plus. » au 404 de « Voir » et de « Rétablir », relecture après un 404, aucune relecture après un
  429 : plan muet sur les échecs de `restore` et sur le texte du 404 d'`open` — alignés sur `moderationFailureNotice`
  et sur `AdminAccountsFacade`.
- Plafond de 50 pages appliqué aussi au front (`pageCount`), sinon « Page suivante » mènerait à un 400.

À faire au GREEN :

- `domain/hidden-content-row.ts` : `toHiddenContentRow(item)` → `{ id, kind, kindLabel, label, authorLabel, hiddenOn,
recipeId }` (`formatLongDate`) ; `ModerationGateway.hiddenPage(page)` + `HttpModerationGateway` (`GET
/api/admin/hidden`, `params: { page }`, `HiddenContentPageSchema.parse`).
- `hidden-content.facade.ts` : `rxResource` sur `page`, page affichée gardée pendant la lecture, `pageCount` =
  `min(50, ceil(total / pageSize))`, `summary` (« N contenus masqués » / « 1 contenu masqué » / « Aucun contenu
  masqué. »), `readFailed` + `retry`, `restore` (une action à la fois, toast de `MODERATION_NOTICES`, relecture ;
  404 → `moderationFailureNotice` + relecture ; autre échec → toast seul), `open` (`RecipeGateway.getById` puis
  `openRecipeDetail` ; 404 → toast + relecture), `effect` de relecture à la fermeture d'une fiche ouverte depuis la liste.
- `ui/hidden-content-section.ts` : `<section aria-labelledby>` + `h2` « Contenus masqués » (`tabindex="-1"`, focus après
  rétablissement et changement de page), `<p role="status">`, erreur `role="alert"` « La liste des contenus masqués n’a
  pas pu être chargée. » + « Réessayer » ; `ui/hidden-content-table.ts` : hôte `role="region"` `tabindex="0"`
  `aria-busy`, légende « Contenus masqués, page X sur Y », cellule Contenu en `th scope="row"` (colonnes dans l'ordre Type, Contenu, Auteur, Masqué le, Actions), « Voir » / « Rétablir » décrits par son `id` ; fournit `HiddenContentFacade` et `ModerationGateway`.
- `accounts-pagination.ts` → `admin-pagination.ts` (`AdminPagination`, entrée `label`) ; `AdminPage` rend la section
  sous les comptes.
- Hors suite : parcours clavier, rendu 1280 / 375 px, bundle initial (997,90 kB, marge 2,10 kB — le code ajouté reste
  dans le chunk `/admin`), puis `0009` sur branche Neon jetable et production avec l'accord de l'utilisateur.

Scaffold dû au GREEN — typecheck : `tsconfig.spec.json` 1 erreur, `TS2307` `./hidden-content-row`
(`hidden-content-row.spec.ts`) ; `tsconfig.app.json` et `tsconfig.server.json` verts. Lint : 7 `no-unsafe-*` en
cascade de ce module absent, aucune autre erreur ; format vert ; aucun motif d'archéologie. Contrôle préalable avec un
scaffold **inerte** jetable (`toHiddenContentRow` rendant `{ id }`, retiré ensuite) : `pnpm run test` le 2026-11-13
19:57, 25 failed / 2100 total — les 5 tests purs tombent sur `AssertionError` (`expected { id: 'recette-ana' } to deeply
equal …`, `to match object { authorLabel }`, `{ hiddenOn }`), aucune erreur de harnais.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
src/app/features/moderation/domain/hidden-content-row.spec.ts` le 2026-11-13 20:02, après la décision sur l'en-tête de ligne ; première prise à 19:59, même compte, après `pnpm ng cache clean`,
20 failed / 2095 total). Nature : 20 échecs d'assertion `HttpTestingController` — `Expected one matching request for
criteria "Match by function: isHiddenContentRead", found none` (la page `/admin` ne lit aucun contenu masqué), aucune
erreur de DI, de compilation ni d'expiration de stabilité. Les 2075 autres tests front (dont les 55 de
`admin-page.spec.ts` adaptés) restent verts ; serveur non touché (`tsconfig.server.json` vert, `pnpm run test:server`
non relancé).

## Journal des tranches

- **Tranche 1 — une recette masquée disparaît du public** : GREEN 1646 passed / 1646 total (serveur), 1980 passed / 1980 total (front) · refactor : l'audit admin et l'audit de modération partagent un middleware unique (`auditedRoute` dans `security-log.ts`), les deux routes de masquage un seul corps (`setRecipeHidden`). Écarts au plan : pas de surcharge `readScopeOf(admin: AdminViewer)` (aucun appelant en tranche 1, les routes lisent par `setHidden`) ; `ModerationAction` limité aux deux actions de la tranche ; `drizzle-comment-store.ts` gagne `hidden_at = NULL` dans son `INSERT … SELECT` (Drizzle exige toutes les colonnes depuis `0009`, sans quoi tout commentaire répond 500) ; owner d'un commentaire relu à la portée du lecteur dans `actOnComment` (comportement inchangé tant que les commentaires ne sont pas filtrés, tranche 3).

- **Tranche 2 — le masquage tient au niveau de chaque store de retours** : GREEN 1688 passed / 1688 total (serveur), 1980 passed / 1980 total (front), après repointage par la session principale d’un site non adapté du sweep RED (`server/comment-store.spec.ts`, `comments.page` sans portée ; `unrestrictedScope` ajouté, valeur attendue inchangée) · refactor : `selectVisible` (jointure `recipes` + `recipeVisibleTo`) partagé par `getById` / `page` du store Drizzle de commentaires et par `list` / `add` du store Drizzle de favoris ; `tallyOrNotFound` partagé par `PUT` / `DELETE …/vote`. Écarts au plan : aucun ; `GET …/votes` ne relit plus la recette (`tally` `null` → 404), `DELETE …/vote` vérifie la visibilité par `tally` avant `retract` ; contrat HTTP front inchangé (404 ou compteurs, `VoteTallySchema`).

- **Tranche 3 — masquer et rétablir un commentaire côté serveur** : GREEN 1730 passed / 1730 total (serveur), 1983 passed / 1983 total (front) · refactor : `Hiding` (ex-`RecipeHiding` de `store.ts`) déplacé dans `read-scope.ts`, partagé par les deux ports ; `hiddenAtAfter(column, hidden)` (`COALESCE` de la première date) dans `visibility.ts`, appelé par `setHidden` des deux stores Drizzle ; `replace` partagé par `update` / `setHidden` du store mémoire de commentaires. Écarts au plan : aucun ; filtrage du commentaire dans le `WHERE` (Drizzle) et avant `slice(0, limit + 1)` (mémoire) ; la vue d'admin calcule `canDelete` sur le propriétaire relu en `UNRESTRICTED_SCOPE`. Bundle initial 994,89 kB (994,85 kB avant, +0,04 kB), aucun budget relevé.

- **Tranche 4 — supprimer et modifier côté serveur** : GREEN 1759 passed / 1759 total (serveur), 1983 passed / 1983 total (front) · refactor : le corps de `PUT /api/admin/recipes/:id` sorti du handler en `editDemoRecipe` (existence, propriétaire, photo, puis écriture), à côté de `setRecipeHidden` / `setCommentHidden`. Écarts au plan : `DELETE /api/admin/comments/:id` s'appuie sur le booléen de `comments.remove(id)` (le port rend `false` pour un commentaire inconnu, masqué compris) sans relecture préalable `getById(id, UNRESTRICTED_SCOPE)` — même réponse, une requête de moins ; sans R2 configuré (`photos` absent), `isHosted` n'est pas consulté et aucune adresse n'est refusée en 422. Bundle initial 994,89 kB (inchangé), aucun budget relevé.

- **Tranche 5 — liste des contenus masqués côté serveur** : GREEN 1835 passed / 1835 total (serveur), 1993 passed / 1993 total (front) · refactor : aucun (l'ordre `hidden_at DESC, id DESC` est écrit une fois, `newestHiddenFirst` dans `hidden-content.ts`, appelé par les deux stores mémoire ; `mergeHiddenPage` y ajoute le départage par type). Écarts au plan : `HIDDEN_CONTENT_MAX_PAGE` reste privé à `moderation.model.ts` (aucun consommateur hors du fichier) ; le nom d'un propriétaire absent de `namesOf` (compte effacé entre les deux lectures) est rendu `''`, jamais `null` (réservé aux démonstrations) ; `moderationRoutes` lit `auth.administration` depuis ses dépendances existantes, sans nouveau paramètre. Bundle initial 994,89 kB (inchangé : `moderation.model.ts` n'est importé que par le serveur et le builder de test), aucun budget relevé.

- **Tranche 6 — l'auteur et l'admin voient l'état masqué** : GREEN 2018 passed / 2018 total (front), 1450 passed / 1450 exécutés (serveur, `test:server:quick`, 342 Postgres ignorés) · refactor : aucun (l'enveloppe de « Titres Similaires » portée par l'hôte de `SimilarRecipes` dès l'extraction, comme celle de `HiddenNotice`). Fiche `recipe-detail-modal.ts` : 393 → 353 lignes. Écarts au plan : bandeau porté par l'hôte `app-hidden-notice` (`role="note"`), pas par un `<p>` enveloppant ; mention de l'autrice affichée selon `recipe.canEdit` ; bandeau en tête du corps de la fiche (sous la bannière et son `h2`), pour ne pas surcharger l'image à 375 px. Bundle initial 997,06 kB (994,89 kB avant, **+2,17 kB**, au-delà de la tolérance de 1 kB du plan : environ 1,2 kB pour `HiddenNotice` et ~0,3 kB de surcoût de composant pour `SimilarRecipes`, le reste aux quatre points d'usage) ; limite de 1 MB tenue, aucun budget relevé.
- **Tranche 7 — modérer depuis la fiche** : GREEN 2075 passed / 2075 total (front), 1450 passed / 1450 exécutés (serveur, `test:server:quick`, 342 Postgres ignorés) · refactor : `RecipeCommentsFacade.replace` partagé par `edit` et `apply` ; les quatre actions de `ModerationFacade` passent par un seul `perform` (action en cours exclusive, confirmation, requête, effets, 404). Écarts au plan : les effets d'une action (catalogue, fiche, ligne de commentaire, toast) sont appliqués **dans** `perform`, sous une tâche `PendingTasks` ouverte après la confirmation, et non par l'appelant après un `Promise<'done' | …>` : sans cela la stabilité de l'application précède la mise à jour (tests rouges) ; d'où `toggleComment(row, changed)` / `deleteComment(row, changed)` à rappel, et les actions de recette rendent `void` ; boutons jamais désactivés (le focus reste sur « Masquer » / « Rétablir »), l'action en cours ignore les suivantes ; groupe « Modération » sous le bandeau, en tête du corps de la fiche ; en-tête d'un commentaire séparé par des espaces (`&ngsp;`) : sa description lue avec chaque action valait « BobAvisavant-hier » ; `moderation-notices.ts` en `domain/` (chemin du test) importe `failureNotice` / `toAppError` de `core/http`, sans import direct d'`@angular/*`. Bundle initial 997,90 kB (997,06 kB avant, **+0,84 kB** : `main` 279,71 → 284,53 kB, chunk partagé initial 634,57 → 630,61 kB, `styles` 74,15 kB inchangé) ; code de modération en différé : `recipe-moderation` 1,62 kB, `comment-moderation` 1,72 kB, chunk commun (facade, gateway, notices) 3,02 kB ; aucun avertissement, aucun budget relevé.
- **Tranche 8 — contenus masqués dans `/admin` et finitions** : GREEN 2100 passed / 2100 total (front), 1450 passed / 1450 exécutés (serveur, `test:server:quick`, 342 Postgres ignorés) · refactor : `HiddenContentFacade.restore` et `open` passent par un seul `act` (action exclusive, tâche `PendingTasks`, toast d'échec, relecture sur 404) ; trois utilitaires Tailwind neufs remplacés par des utilitaires déjà présents (`min-w-[52rem]`, `min-w-56`, espacement porté par le `space-y-6` du parent), boutons « Voir » / « Rétablir » sur une ligne après le verify à 1280 px. Écarts au plan : `HiddenContentSection` porte la région par son hôte (`role="region"` + `aria-labelledby`), pas un `<section>` enveloppant ; tableau et pagination affichés tant que `total > 0` (une page vidée par un rétablissement garde sa navigation) ; `restore` rend `true` aussi après un 404 (la ligne quitte la liste : focus sur le `h2`), `false` après 429 ou refus ; auteur effacé (`''`) affiché « — » ; `AdminPagination` reçoit `label` en entrée requise, comptes inchangés (`label="Pages des comptes"`). Dettes notées : rétablir depuis la liste ne met pas à jour le catalogue (`RecipeService`) ; la fiche ouverte par « Voir » ne reçoit pas le focus (comportement de la fiche, identique depuis le catalogue). Bundle initial 997,90 kB (997,90 kB avant, **+0,00 kB** : `main` 284,53, chunk partagé 630,61, `styles` 74,15 kB, tous inchangés) ; section, table, facade et `toHiddenContentRow` dans `admin-routes` (31,74 kB), gateway dans le chunk différé partagé avec la modération de la fiche ; aucun avertissement, aucun budget relevé.

## Verify

### Tranche 1 (angular-expert, 2026-11-12)

API seule sur `http://localhost:3001`, script jetable du scratchpad : `moderationScene` (PGlite migré **en
mémoire**, stores Drizzle et auth sur la même base, démonstrations semées), servi par `@hono/node-server`,
journal relayé vers `consoleSecurityLog`, sessions admin / Ana / Bob ouvertes par le harnais (aucune base
distante, `DATABASE_URL` retirée de l'environnement). Surfaces atteignables aujourd'hui touchées : catalogue,
fiche, commentaires, votes, routes d'auteur — c'est elles que vise la preuve.

**Steps** (`curl`, origine autorisée pour les écritures) :

1. Ana publie « Clafoutis aux cerises » → 201.
2. `PUT /api/admin/recipes/:id/hidden` (admin) → 200, `hiddenAt` posé, `canEdit: false`.
3. Visiteur : absente de `GET /api/recipes` ; fiche, `/comments`, `/votes` → 404.
4. Bob : absente du catalogue ; fiche → 404.
5. Ana : présente dans le catalogue ; fiche → 200 avec `hiddenAt` et `canEdit: true`.
6. Admin : présente dans le catalogue ; fiche → 200.
7. `GET /api/recipes` → `cache-control: no-store`.
8. `PUT …/hidden` par Ana → 403, anonyme → 401, recette inconnue (admin) → 404.
9. `DELETE /api/admin/recipes/:id/hidden` (admin) → 200, `hiddenAt: null`.
10. Visiteur : de nouveau présente au catalogue, fiche → 200.

**Verdict : PASS.**

**Capture** (journal serveur, extrait) :

```
{"action":"admin-recipe-hide","outcome":"succeeded","actorId":"MR1S…","contentId":"61332c63-…","at":"2026-11-12T21:42:41.714Z"}
--> PUT /api/admin/recipes/61332c63-…/hidden 200 10ms
--> GET /api/recipes/61332c63-… 404 2ms
--> GET /api/recipes/61332c63-…/comments 404 2ms
--> GET /api/recipes/61332c63-…/votes 404 2ms
{"action":"admin-recipe-hide","outcome":"refused","actorId":"uXVW…","contentId":"61332c63-…","at":"…"}
--> PUT /api/admin/recipes/61332c63-…/hidden 403 6ms
{"action":"admin-recipe-hide","outcome":"refused","contentId":"61332c63-…","at":"…"}
--> PUT /api/admin/recipes/61332c63-…/hidden 401 1ms
{"action":"admin-recipe-hide","outcome":"refused","actorId":"MR1S…","contentId":"inconnue","at":"…"}
--> PUT /api/admin/recipes/inconnue/hidden 404 9ms
{"action":"admin-recipe-restore","outcome":"succeeded","actorId":"MR1S…","contentId":"61332c63-…","at":"…"}
```

**Console** : propre — 0 ligne `error` / `exception` / `Erreur` dans le journal de l'API. Serveur arrêté par
son groupe de processus ; `ss -ltnp` : aucun écouteur sur 3001 ni 4201 (3000 et 4200 non touchés). Pas de
rendu visuel : le front ne fait que lire `hiddenAt` dans `RecipeSchema` (tests front verts).

### Tranche 2 (angular-expert, 2026-11-12)

Même montage qu'en tranche 1 : API seule sur `http://localhost:3001`, script jetable du scratchpad
(`moderationScene` : PGlite migré **en mémoire**, stores Drizzle et auth sur la même base), servi par
`@hono/node-server`, `DATABASE_URL` retirée de l'environnement, aucune base distante. Surfaces atteignables
touchées : votes, commentaires, favoris (lecture, ajout, fusion) — c'est elles que vise la preuve.

**Steps** (`curl`, origine autorisée pour les écritures) :

1. Ana publie « Clafoutis aux cerises » → 201 ; Bob vote (+1) → 200 `{up:1,down:0,mine:1}`, met en favori → 204.
2. Admin : `PUT /api/admin/recipes/:id/hidden` → 200.
3. Bob : `PUT …/vote` → 404, `DELETE …/vote` → 404, `POST …/comments` → 404, `PUT /api/me/favorites/:id` → 404 ;
   `GET /api/me/favorites` → `{recipeIds:[]}`, `POST …/merge [id]` → `{recipeIds:[]}`.
4. Visiteur et Bob : `GET …/votes` → 404.
5. Ana (autrice) : vote → 200 `{up:2,down:0,mine:1}`, commentaire → 201, favori → 204, `GET /api/me/favorites` → `[id]`,
   `GET …/votes` → 200.
6. Admin : `GET …/votes` → 200 `{up:2,down:0,mine:null}`, `GET …/comments` → 200.
7. Admin : `DELETE /api/admin/recipes/:id/hidden` → 200.
8. Bob : `GET …/votes` → 200 `{up:2,down:0,mine:1}` (son vote d'avant le masquage, intact) ; `GET /api/me/favorites`
   → `[id]` (favori conservé) ; visiteur : `GET …/comments` → 200 ; Bob vote (−1) → 200, favori → 204.

**Verdict : PASS.**

**Capture** (journal serveur, extrait, identifiant remplacé par `<id>`) :

```
--> PUT /api/recipes/<id>/vote 200
--> PUT /api/me/favorites/<id> 204
{"action":"admin-recipe-hide","outcome":"succeeded","actorId":"bj0W…","contentId":"<id>","at":"2026-11-12T22:11:23.000Z"}
--> PUT /api/recipes/<id>/vote 404
--> DELETE /api/recipes/<id>/vote 404
--> POST /api/recipes/<id>/comments 404
--> PUT /api/me/favorites/<id> 404
--> GET /api/me/favorites 200
--> POST /api/me/favorites/merge 200
--> GET /api/recipes/<id>/votes 404
--> GET /api/recipes/<id>/votes 404
--> PUT /api/recipes/<id>/vote 200
--> POST /api/recipes/<id>/comments 201
--> PUT /api/me/favorites/<id> 204
```

**Console** : propre — 0 ligne `error` / `exception` / `Erreur` dans le journal de l'API (les 400/404 sur
`undefined` en tête de journal viennent d'un premier passage du script avec un corps de recette invalide, avant
création de la recette). Un `POST …/comments` de Bob après rétablissement a répondu 429 : budget de commentaires
par compte entamé par ses deux tentatives précédentes, comportement attendu du limiteur. Serveur arrêté par son
groupe de processus ; `ss -ltnp` : aucun écouteur sur 3001 ni 4201 (3000 et 4200 non touchés).

### Tranche 3 (angular-expert, 2026-11-13)

Même montage que les tranches 1 et 2 : API seule sur `http://localhost:3001`, script jetable du scratchpad
(`moderationScene` : PGlite migré **en mémoire**, stores Drizzle et auth sur la même base), servi par
`@hono/node-server`, `DATABASE_URL` retirée de l'environnement, aucune base distante. Sessions admin, Ana, Bob
et Cléo ouvertes par le harnais. Surfaces atteignables touchées : la page des commentaires (filtrée par lecteur)
et `PATCH` / `DELETE /api/comments/:id` (relecture à portée). C'est elles que vise la preuve.

**Steps** (`curl`, origine autorisée pour les écritures) :

1. Ana publie « Clafoutis aux cerises » → 201 ; Bob commente, Ana répond → 201.
2. Admin : `PUT /api/admin/comments/:id/hidden` (commentaire de Bob) → 200, `hiddenAt` posé, `canEdit` / `canDelete` faux.
3. `GET …/comments` : visiteur, Ana (propriétaire) et Cléo → seul le commentaire d'Ana.
4. Bob (auteur) et admin → les deux commentaires, celui de Bob avec `hiddenAt`.
5. Ana : `DELETE /api/comments/:id` sur le commentaire masqué de Bob → 404.
6. `PUT …/hidden` : Bob → 403, anonyme → 401, commentaire inconnu (admin) → 404.
7. Admin : `DELETE /api/admin/comments/:id/hidden` → 200, `hiddenAt: null`.
8. Visiteur et Ana : de nouveau les deux commentaires.

**Verdict : PASS.**

**Capture** (sortie des steps et journal serveur, extraits) :

```
3. PUT hidden (admin):
{"id":"bf871e15-…","kind":"avis","body":"Bob : trop sucré.","authorName":"Bob","createdAt":"2026-11-13T16:30:12.838Z","editedAt":null,"canEdit":false,"canDelete":false,"hiddenAt":"2026-11-13T16:30:12.892Z"}
4. visiteur:  Ana :hidden=null
   Ana (propriétaire): Ana :hidden=null
   Cléo: Ana :hidden=null
5. Bob (auteur): Ana :hidden=null | Bob :hidden=2026-11-13T16:30:12.892Z
   admin: Ana :hidden=null | Bob :hidden=2026-11-13T16:30:12.892Z
6. Ana DELETE comment masqué: 404
7. Bob PUT hidden (403): 403 ; anonyme (401): 401 ; inconnu (404): 404
9. visiteur:  Ana :hidden=null | Bob :hidden=null

{"action":"admin-comment-hide","outcome":"succeeded","actorId":"Gfao…","contentId":"bf871e15-…","at":"2026-11-13T16:30:12.898Z"}
{"action":"admin-comment-hide","outcome":"refused","actorId":"YQgR…","contentId":"bf871e15-…","at":"…"}
--> PUT /api/admin/comments/bf871e15-…/hidden 403
{"action":"admin-comment-hide","outcome":"refused","contentId":"bf871e15-…","at":"…"}
--> PUT /api/admin/comments/bf871e15-…/hidden 401
{"action":"admin-comment-hide","outcome":"refused","actorId":"Gfao…","contentId":"inconnu","at":"…"}
--> PUT /api/admin/comments/inconnu/hidden 404
{"action":"admin-comment-restore","outcome":"succeeded","actorId":"Gfao…","contentId":"bf871e15-…","at":"…"}
```

**Console** : propre (0 ligne `error` / `exception` / `Erreur` dans le journal de l'API). Les événements d'audit
ne portent aucun texte de commentaire. Serveur arrêté par son groupe de processus ; `ss -ltnp` : aucun écouteur
sur 3001 ni 4201 (3000 et 4200 non touchés).

### Tranche 4 (angular-expert, 2026-11-13)

Même montage que les tranches précédentes : API seule sur `http://localhost:3001`, script jetable du scratchpad
(`moderationScene(clock, { photos })` : PGlite migré **en mémoire**, stores Drizzle et auth sur la même base,
photos sur `withPhotos` — `InMemoryImageStorage` et inventaire mémoire), servi par `@hono/node-server`,
`DATABASE_URL` retirée de l'environnement, aucune base distante. Envoi navigateur de la photo d'Ana simulé dans le
processus (`receiveBrowserPut`), état du stockage exposé par une route de diagnostic du seul script. Surfaces
atteignables touchées : la route d'auteur `DELETE /api/recipes/:id` (refaite sur `removeRecipe`) et les trois
nouvelles routes d'admin.

**Steps** (`curl`, origine autorisée pour les écritures) :

1. Ana publie « Clafoutis aux cerises » avec sa photo hébergée → 201 ; stockage : 1 clé, 1 envoi inventorié.
2. Bob vote (200), met en favori (204), commente la recette d'Ana (201).
3. Bob commente la démonstration `recette-9` ; admin `DELETE /api/admin/comments/:id` → 204 ; la démo n'a plus de commentaire.
4. Admin `PUT /api/admin/recipes/<recette d'Ana>` → 403 `OWNED_RECIPE`.
5. Admin `PUT /api/admin/recipes/recette-9` avec la photo hébergée d'Ana → 422 `HOSTED_PHOTO_UNSUPPORTED`.
6. Admin `PUT /api/admin/recipes/recette-9` `{ title }` → 200, `canEdit: false`, `hiddenAt: null` ; Ana la lit modifiée, `canEdit: false`, et reçoit 403 sur la route d'auteur.
7. `DELETE /api/admin/recipes/<recette d'Ana>` : Ana → 403, anonyme → 401, recette inconnue (admin) → 404.
8. Admin `DELETE /api/admin/recipes/<recette d'Ana>` → 204 ; fiche → 404 ; favoris de Bob vides ; stockage : 0 clé, 0 envoi d'Ana (photo effacée au nom de la propriétaire).

**Verdict : PASS.**

**Capture** (sortie des steps et journal serveur, extraits) :

```
1. Ana publie avec sa photo hébergée: 385aac4d-…
   stockage: {"keys":["recipes/23d3d9f5-….webp"],"anaUploads":1}
4. admin DELETE /api/admin/comments/7d4e85ed-…: 204
   commentaires de la démo (admin): 0
5. … {"title":"Recette d’un membre : seul son auteur la modifie","status":403,"code":"OWNED_RECIPE"} 403
6. … {"title":"Photo hébergée refusée pour une recette de démonstration","status":422,"code":"HOSTED_PHOTO_UNSUPPORTED"} 422
7. admin PUT démo titre: {"title":"Tarte revisitée","canEdit":false,"hiddenAt":null}
   Ana lit la démo: {"title":"Tarte revisitée","canEdit":false} ; Ana PUT route d'auteur: 403
8. Ana DELETE (403): 403 ; anonyme (401): 401 ; inconnue (404): 404
9. admin DELETE /api/admin/recipes/385aac4d-…: 204
   fiche (admin): 404 ; favoris de Bob: {"recipeIds":[]}
   stockage: {"keys":[],"anaUploads":0}

{"action":"admin-comment-delete","outcome":"succeeded","actorId":"4083…","contentId":"7d4e85ed-…","at":"…"}
{"action":"admin-recipe-edit","outcome":"refused","actorId":"4083…","contentId":"385aac4d-…","at":"…"}
--> PUT /api/admin/recipes/recette-9 422
{"action":"admin-recipe-edit","outcome":"succeeded","actorId":"4083…","contentId":"recette-9","at":"…"}
{"action":"admin-recipe-delete","outcome":"refused","actorId":"L9zr…","contentId":"385aac4d-…","at":"…"}
--> DELETE /api/admin/recipes/385aac4d-… 403
{"action":"admin-recipe-delete","outcome":"refused","contentId":"385aac4d-…","at":"…"}
--> DELETE /api/admin/recipes/385aac4d-… 401
{"action":"admin-recipe-delete","outcome":"succeeded","actorId":"4083…","contentId":"385aac4d-…","at":"…"}
--> DELETE /api/admin/recipes/385aac4d-… 204
```

**Console** : propre (0 ligne `error` / `exception` / `Erreur` dans le journal de l'API). Les événements d'audit ne
portent ni titre ni texte. Un premier passage du script avait choisi la « démonstration » dans le catalogue du
visiteur (où `canEdit` est faux partout) et visé la recette d'Ana : serveur relancé à neuf, steps corrigés
(catalogue lu par Ana), la passe ci-dessus est la seconde. Serveur arrêté par son groupe de processus ; `ss -ltnp` :
aucun écouteur sur 3000, 3001, 4200 ni 4201.

### Tranche 5 (angular-expert, 2026-11-13)

Même montage que les tranches précédentes : API seule sur `http://localhost:3001`, script jetable du scratchpad
(`moderationScene` : PGlite migré **en mémoire**, stores Drizzle et auth sur la même base), servi par
`@hono/node-server`, `DATABASE_URL` retirée de l'environnement, aucune base distante. Horloge du script avancée
d'une minute à chaque lecture (dates de masquage distinctes, budgets de débit renouvelés : le 429 n'est pas exercé
ici, il l'est par `admin-moderation-access.spec.ts`). Surface touchée : la nouvelle route `GET /api/admin/hidden`,
atteignable par l'API seule (aucun écran ne la lit avant la tranche 8).

**Steps** (`curl`, origine autorisée pour les écritures) :

1. Ana publie 12 recettes ; Bob commente la démo `recette-1` (texte long, espaces multiples) et une recette d'Ana.
2. Admin masque les 9 démonstrations, le commentaire long, les 12 recettes d'Ana, puis le commentaire court (23 contenus).
3. `GET /api/admin/hidden` (admin) → 200, 20 lignes, `total: 23`, du plus récent au plus ancien, `cache-control: no-store`.
4. `?page=2` → 3 lignes (les trois démonstrations masquées en premier) ; `?page=50` → `items: []`, `total: 23`.
5. `?page=51` → 400 problem+json ; anonyme → 401 ; Ana (compte user) → 403.
6. Admin rétablit le commentaire long et `recette-1` → 200, 200 ; `?page=2` → `total: 21`, 1 ligne.

**Verdict : PASS.**

**Capture** (sortie des steps et journal serveur, extraits) :

```
5. page 1 :
total=23 page=1 pageSize=20 items=20
  comment bf91e880 "Trop sucré." auteur="Bob" 2026-11-13T19:06:25.138Z
  recipe f31266f2 "Recette d’Ana 12" auteur="Ana" 2026-11-13T19:03:25.138Z
  …
  comment 3d3f03e9 "Bob trouve ça très très … très t…" auteur="Bob" 2026-11-13T18:27:25.138Z
  recipe recette- "Tarte aux poireaux et aux lardons" auteur=null 2026-11-13T18:24:25.138Z
  …
   en-tête : cache-control: no-store
6. page 2 :
total=23 page=2 pageSize=20 items=3
7. page 50 :
total=23 page=50 pageSize=20 items=0
8. page 51 (admin) : {"type":"about:blank","title":"Requête invalide","status":400,…} 400
9. anonyme : 401 ; Ana (user) : 403
10. admin rétablit C1 et recette-1 : 200 200
11. page 2 après rétablissement :
total=21 page=2 pageSize=20 items=1

{"action":"admin-hidden-list","outcome":"succeeded","actorId":"6paE…","at":"2026-11-13T19:09:25.138Z"}
--> GET /api/admin/hidden 200 25ms
{"action":"admin-hidden-list","outcome":"refused","actorId":"6paE…","at":"…"}
--> GET /api/admin/hidden?page=51 400 6ms
{"action":"admin-hidden-list","outcome":"refused","at":"…"}
--> GET /api/admin/hidden?page=51 401 1ms
{"action":"admin-hidden-list","outcome":"refused","actorId":"NqOy…","at":"…"}
--> GET /api/admin/hidden?page=51 403 6ms
```

Aucune ligne ne porte `body` (le texte complet) ; l'extrait réduit les espaces et coupe à 120 points de code + « … ».
Les événements d'audit ne portent ni `contentId`, ni titre, ni texte.

**Console** : propre (0 ligne `error` / `exception` / `Erreur` dans le journal de l'API). Serveur arrêté par son
groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni 4201.

### Tranche 6 (angular-expert, 2026-11-13)

Front `ng serve` sur `http://localhost:4201` (proxy `/api` → `3001`), API par un script jetable du scratchpad sur
`http://localhost:3001` : `moderationScene` (PGlite migré **en mémoire**, stores Drizzle et auth sur la même base),
`DATABASE_URL` retirée de l'environnement, aucune base distante. Le script ouvre les sessions d'Ana, Bob et de l'admin par
le harnais et substitue le cookie de session selon un cookie `verify_as` posé dans le navigateur. Ana publie
« Clafoutis aux cerises » et « Tarte fine aux pommes » ; Bob et Ana commentent le clafoutis ; l'admin masque le clafoutis et
le commentaire d'Ana. Surfaces atteignables touchées : cartes du catalogue, fiche (bandeau, « Titres Similaires » extraits),
commentaires, « Mes recettes ».

**Steps** :

1. Ana, 1280 px, `/` : 2 badges (deux carrousels), texte normalisé « Masqué par la modération », classes de position du
   parent fusionnées avec celles de l'hôte, fond `amber-950` / texte `amber-300` calculés ; vitrine sur une autre recette.
2. Ana ouvre le clafoutis : un bandeau `role="note"` « Masqué par la modération / Seuls vous et l’administration le voyez. »
   sous le titre ; badge sur son commentaire masqué (« Modifier », « Supprimer » conservés) ; aucun « Rétablir » ;
   « Titres Similaires » : Tarte fine aux pommes, Moelleux, Tiramisu (même catégorie, ordre du catalogue).
3. Ana, 375 px : bandeau lisible sous les actions, aucune barre horizontale ; `/compte/recettes` : badge sur la seule carte
   du clafoutis, au-dessus du titre, bouton « Supprimer » présent.
4. Visiteur (sans cookie) : 0 badge, clafoutis absent du catalogue, tarte présente.
5. Admin : 2 badges au catalogue ; fiche : bandeau « Masqué par la modération » seul (sans la mention de l'autrice) ; badge sur
   le commentaire masqué ; aucun « Rétablir » (tranche 7).

**Verdict : PASS.**

**Captures** (navigateur intégré) : carte du carrousel avec le badge « Masqué » en bas à gauche de l'image ; fiche à 1280 px,
bandeau ambre sous les actions ; commentaire d'Ana avec badge ; fiche et « Mes recettes » à 375 px. Relevés DOM :

```
Ana /       : {count: 2, texts: ["Masqué par la modération" ×2], cls: "rounded bg-amber-950 text-amber-300 absolute bottom-2 left-2 z-10 font-bold inline-block px-2 py-0.5 text-[10px]"}
Ana fiche   : {h2: "Clafoutis aux cerises", note: "Masqué par la modérationSeuls vous et l’administration le voyez.", restore: 0}
Ana 375 px  : {w: 375, overflow: false} ; Mes recettes : [{badge: false, "Tarte fine…"}, {badge: true, "Masqué par la modération Clafoutis aux cerises Supprimer…"}]
Visiteur    : {badges: 0, clafoutis: false, tarte: true, signedIn: false}
Admin fiche : {badges: 2, note: "Masqué par la modération", commentBadges: 1, restore: 0}
```

**Console** : propre — 0 erreur dans la console du navigateur (Ana, visiteur, admin), 0 ligne `error` / `exception` dans le
journal de l'API et de `ng serve`. Serveurs arrêtés par leur groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000,
3001, 4200 ni 4201 (3000 et 4200 n'avaient pas été lancés ni touchés).

### Tranche 7 (angular-expert, 2026-11-13)

Bundle de **production** (`pnpm run build`) servi sur `http://localhost:4201` par un script jetable du scratchpad (fichiers de
`dist/app-recette/browser`, `/api` relayé vers `3001`) : le serveur de développement charge les blocs différés avec le code
principal, il ne prouve rien sur le découpage. API sur `http://localhost:3001` : `moderationScene` (PGlite migré **en
mémoire**, stores Drizzle et auth sur la même base), `DATABASE_URL` retirée de l'environnement, aucune base distante ;
sessions d'Ana, Bob et de l'admin ouvertes par le harnais, cookie choisi par `verify_as`. Ana publie « Clafoutis aux
cerises » et « Tarte fine aux pommes » ; Bob et Ana commentent le clafoutis. Surfaces atteignables touchées : fiche (groupe
« Modération », bandeau), commentaires, catalogue.

**Steps** :

1. Visiteur, 1280 px, ouvre le clafoutis : aucun groupe « Modération », aucun « Masquer » / « Rétablir » ; onglet réseau :
   8 scripts (`polyfills`, `main`, `chunk-BAQ3PeC5`, `-Cx9fC2-D`, `-DNFBu6vr`, `-CATXEEBc`, `recipe-feedback` `-Cjx72DRl`,
   `-auxNXQ0G`), ni `recipe-moderation` (`chunk-DgZmJmAx`), ni `comment-moderation` (`chunk-CTMeAkCO`), ni le chunk commun
   (`chunk-I3xEEFYm`).
2. Admin ouvre le clafoutis : les trois chunks de modération sont chargés ; groupe `['Masquer', 'Supprimer']`, chacun décrit
   par « Clafoutis aux cerises » ; chaque commentaire `['Masquer', 'Supprimer']`.
3. Clic « Masquer » : `PUT /api/admin/recipes/…/hidden` 200, bandeau « Masqué par la modération », groupe
   `['Rétablir', 'Supprimer']`, focus sur « Rétablir », un toast « Recette masquée. ». Entrée sur « Rétablir » :
   `DELETE …/hidden` 200, bandeau retiré, focus sur « Masquer », toast « Recette rétablie. ».
4. « Masquer » sur le commentaire de Bob : `PUT /api/admin/comments/…/hidden` 200, badge « Masqué par la modération » sur sa
   seule ligne, `['Rétablir', 'Supprimer']`, focus conservé, toast « Commentaire masqué. » ; Entrée : rétabli, badge retiré,
   toast « Commentaire rétabli. ».
5. Tab puis Entrée sur « Supprimer » (Bob) : `<dialog>` « Supprimer le commentaire de Bob ? » ; Tab, Entrée sur « Supprimer » :
   `DELETE /api/admin/comments/…` 204, ligne retirée, focus sur « Avis des lecteurs », toast « Commentaire supprimé. ».
6. 375 px : groupe de 309 px de large sous les actions, aucun débordement horizontal (page ni fiche) ; « Supprimer » de la
   recette → confirmation « Supprimer « Clafoutis aux cerises » ? » → `DELETE /api/admin/recipes/…` 204, fiche fermée,
   clafoutis absent du catalogue, toast « Recette supprimée. ».
7. Ana (autrice) ouvre « Tarte fine aux pommes » : aucun groupe ni bouton de modération, son « Supprimer cette recette »
   seul ; aucun chunk de modération chargé.

**Verdict : PASS.**

**Captures** (navigateur intégré) : fiche à 1280 px après masquage (bandeau ambre, boutons « Rétablir » / « Supprimer »,
toast « Recette masquée. ») ; confirmation de suppression du commentaire de Bob ; fiche à 375 px (groupe sous « Cuisiner
en direct ») et sa confirmation de suppression. Relevés :

```
Visiteur : {group: 0, recipeModChunk: false, commentModChunk: false, sharedModChunk: false}
Admin    : {groupButtons: ["Masquer -> Clafoutis aux cerises", "Supprimer -> Clafoutis aux cerises"], modChunks: 3}
Masquer  : {note: "Masqué par la modération", groupButtons: ["Rétablir", "Supprimer"], focused: "Rétablir"}
Bob      : {buttons: ["Rétablir", "Supprimer"], focused: "Rétablir"} ; suppression : {articles: 1, focused: "Avis des lecteurs"}
375 px   : {w: 375, pageOverflow: false, ficheOverflow: false} ; suppression : {fiche: false, clafoutisCards: 0}
Ana      : {group: 0, modButtons: 0, authorDelete: 1, modChunks: []}
```

**Console** : propre — 0 erreur dans la console du navigateur ; 0 ligne `error` / `exception` dans les journaux de l'API et
du serveur statique ; API : 6 requêtes de modération, toutes 200 / 204. Serveurs arrêtés par leur groupe de processus ;
`ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni 4201 (3000 et 4200 n'avaient été ni lancés ni touchés).

### Tranche 8 (angular-expert, 2026-11-13)

Bundle de **production** (`pnpm run build`) servi sur `http://localhost:4201` par le serveur statique jetable du scratchpad
(`/api` relayé vers `3001`). API sur `http://localhost:3001` : `moderationScene` (PGlite migré **en mémoire**, stores
Drizzle et auth sur la même base), `DATABASE_URL` retirée de l'environnement, aucune base distante ; session admin par
`verify_as=admin`. Jeu : « Tarte fine aux pommes » d'Ana et la recette de démonstration « Ramen Tonkotsu » masquées,
5 avis de Bob sous « Clafoutis aux cerises » masqués (le 6ᵉ avis a reçu 429 de la limite de débit : la pagination à deux
pages reste prouvée par la suite, pas au navigateur). Surface atteignable touchée : `/admin` (section neuve, pagination
des comptes renommée).

**Steps** :

1. Admin, 1280 px, ouvre `/admin` : `h2` `['Comptes', 'Contenus masqués']`, statut « 7 contenus masqués », légende
   « Contenus masqués, page 1 sur 1 », démonstration en tête avec l'auteur « Recette de démonstration » ; scripts chargés :
   les 5 initiaux + `admin-routes` et ses deux chunks différés.
2. axe (WCAG 2.2 AA, **contraste compris**) sur le document entier : 0 violation ; région du tableau 1150 / 1150 px,
   aucun débordement de page.
3. Clavier : focus sur « Contenus masqués », Tab → région du tableau (`aria-labelledby` = légende), Tab → « Voir », Tab →
   « Rétablir » décrit par « Ramen Tonkotsu & Œuf Ajitsuke Mollet » ; Entrée : `DELETE /api/admin/recipes/recette-3/hidden`
   200, `GET /api/admin/hidden?page=1` relu, statut « 6 contenus masqués », ligne retirée, focus sur « Contenus masqués »,
   toast « Recette rétablie. ».
4. Entrée sur « Voir » de l'avis 5 de Bob : `GET /api/recipes/<clafoutis>` 200, fiche « Clafoutis aux cerises » ouverte
   (groupe « Modération » visible) ; « Fermer » : `GET /api/admin/hidden?page=1` relu, statut « 6 contenus masqués ».
5. 375 px : axe 0 violation ; aucun débordement horizontal de la page ; le tableau défile dans sa région (341 px visibles
   sur 832) ; pagination 343 px.

**Verdict : PASS.**

**Captures** (navigateur intégré) : `/admin` à 1280 px avant correction (boutons empilés, corrigé puis rebâti) et après
rétablissement (toast « Recette rétablie. », boutons sur une ligne) ; fiche du clafoutis ouverte depuis « Voir » ; `/admin`
à 375 px (tableau défilant dans sa région). Relevés :

```
1280 px   : {violations: [], pageOverflow: false, tableRegion: {client: 1150, scroll: 1150}}
Rétablir  : {focused: "Contenus masqués", status: "6 contenus masqués", toasts: ["Succès : Recette rétablie."]}
Voir      : {h2: ["Comptes", "Contenus masqués", "Clafoutis aux cerises"]} ; fermer → GET /api/admin/hidden?page=1 200
375 px    : {violations: [], pageOverflow: false, tableRegion: {client: 341, scroll: 832}, pagination: 343}
```

**Console** : propre, aucune erreur ni warning — 0 erreur dans la console du navigateur ; 0 ligne `error` / `exception` dans les journaux de l'API et
du serveur statique. Serveurs arrêtés par leur groupe de processus ; `ss -ltnp` : aucun écouteur sur 3000, 3001, 4200 ni
4201 (3000 et 4200 n'avaient été ni lancés ni touchés). Copie temporaire d'`axe.min.js` dans `dist/` retirée.

## Review code

**Verdict** : APPROVED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — rejoués le 2026-11-13 après `pnpm ng cache clean` (exit 0) : `pnpm run typecheck` exit 0 (app, spec et server) ; `pnpm run lint` exit 0 ; `pnpm run format:check` exit 0 ; `pnpm run test:server` exit 0, 67 fichiers, 1835 passed / 1835 (Postgres PGlite compris) ; `pnpm run test` exit 0, 90 fichiers, 2100 passed / 2100 ; `pnpm run build` exit 0, bundle initial 997,90 kB, aucun avertissement ; `pnpm check:vercel-function` exit 0 (`/api/health` → 200).
**Checks mécaniques** : `aak-checks.sh --diff main...HEAD --zoneless --immutability --archaeology <motif du profil> --page-suffix -page.ts` — « 11 hit(s) — immutabilite altitude presenter ». `immutabilite` (6) levés : chaque `.sort` porte sur un tableau neuf (`filter`, spread, `map`), aucune structure partagée n'est mutée ; `store.ts:76` et `comment-store.ts:137` existaient déjà. `altitude` et `presenter` : advisory, cf. plus bas. Seuils d'altitude : défauts universels (profil).
**Warnings de gate** : aucun (sorties complètes lues : typecheck, lint, format, deux suites de tests, build, fonction Vercel).
**Rendu compilé** : ✅ — `HiddenNotice` (seul ajout sous `shared/ui`) a un sélecteur élément, pas d'encapsulation attribut à vérifier. Les chaînes de modération (`Recette masquée.`, `/api/admin/recipes`) ne sont que dans un chunk différé (`chunk-DgCKqq8c.js`). Aucun des cinq chunks initiaux ne les contient. `main` ne porte que le bandeau.
**Preuve de verify runtime** : ✅ — section `## Verify`, tranches 1 à 8. Chacune contient steps, verdict PASS, captures ou relevés et console propre, sur les surfaces du diff : API, fiche, catalogue, « Mes recettes », `/admin`. Les tranches 7 et 8 ont été vérifiées sur le bundle de production (chunks de modération absents pour le visiteur et l'autrice, axe 0 violation à 1280 et 375 px).
**Score de mutation** : N/A (profil sans outil — `Commande de mutation` à câbler)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅

Constats vérifiés pendant la revue :

- **Aucune fuite de lecture.** J'ai cherché tous les appels `getAll` / `getById` / `page` / `tally` / `list` / `add` / `merge` hors specs. Chaque lecture publique reçoit `readScopeOf(viewer)` : catalogue, fiche, `writeAsAuthor`, favoris, commentaires (page, création, relecture d'`actOnComment`), votes (`tally` / `cast`). `ReadScope` n'a pas de valeur par défaut : le typecheck l'exige partout. Les seules constructions de portée hors tests sont dans `read-scope.ts`. `UNRESTRICTED_SCOPE` ne sert que dans `moderation-routes.ts`, les contrôles d'existence internes des stores mémoire et les relectures après une écriture déjà autorisée (`update` / `setHidden` des stores, `update` sans champ).
- **Autres chemins.** « Mes recettes » (`listOwnedBy`) ne sert que l'auteur. `toRecipeView` et `toCommentView` sont appelés après filtrage. Le corps de `GET /api/recipes(/:id)` porte `no-store`. `vercel.json` force `Cache-Control: no-store` sur `/api/*` et n'ajoute aucun autre cache sur ces routes. Le site est rendu côté client uniquement : ni SSR ni prérendu ne figent une fiche.
- **Autorisation.** Les 8 routes suivent l'ordre `moderationAudit` → `adminLimit` → `requireAdmin` → `validate`. `admin-moderation-access.spec.ts` couvre 401, 403 et 429 en `it.each` sur les huit. `OWNED_RECIPE` vient de `decideModeratorEdit`, après l'existence. Le 422 tombe sur toute adresse non `external` (`isHosted`). `removeRecipe` efface la photo au nom de `recipe.ownerId`. L'auteur passe par la même fonction, sans changement de comportement.
- **Migration 0009.** Purement additive : deux `ADD COLUMN` nullables sans défaut, deux index partiels, aucun `DROP` / `ALTER COLUMN`. J'ai rejoué le **code de `main`** sur une base PGlite migrée jusqu'à 0009 (worktree jetable, retiré). Résultats : `INSERT … SELECT` de commentaire OK, `hidden_at` NULL ; `getAll`, `page`, `cast`, `favorites.add` et `update` OK. Drizzle énumère les colonnes de son propre schéma, donc l'ancien code n'écrit jamais `hidden_at`. Le risque « revert = démasquage » est documenté (ADR-0017, spec § 9).
- **Audit.** `ModerationAuditEvent` ne contient que l'action, le résultat, `actorId`, `contentId` (passé par `IdParamSchema`) et `at`. Les tests vérifient l'événement en entier avec `toEqual`, ce qui interdit tout champ en plus.
- **Front.** Le domaine (`features/*/domain`) n'importe rien d'`@angular/*`. Pas de `changeDetection` explicite (profil 22+). Facades exposées en `Signal`, effet nommé, `@defer` gardé par `isAdmin()`, gateway fournie au niveau composant. A11y : badge `sr-only`, bandeau `role="note"`, `th scope="row"` sur la cellule Contenu, groupe « Modération ».

**Tests notables** :

- ✨ `server/moderation/recipe-hiding.spec.ts:386` — l'événement d'audit est vérifié en entier avec `toEqual`, ce qui interdit structurellement d'ajouter un titre ou un texte au journal.
- ✨ `server/db/migrations.spec.ts` — « laissent visibles les recettes et commentaires du schéma déployé (0000 → 0008) » : des lignes réelles insérées avant 0009 restent intactes après la migration.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/components/recipe-detail-modal/recipe-detail-modal.ts` — 369 lignes (393 sur `main`), template 283 lignes (304 avant), `presenter` dérivation 4 × DOM 7. Le fichier est déjà au-dessus des seuils et le diff le réduit, mais de −24 lignes et non de −40. Le chiffre de 353 du journal date de la tranche 6 ; la tranche 7 a ajouté le bloc de modération. Points de découpe restants : ingrédients, étapes, portions (hors périmètre, dette connue).
- ⚠️ `src/app/components/row-slider/row-slider.ts` — template de 156 à 160 lignes (+4 pour le badge), déjà au-dessus du seuil.

**Duplication / dérivation** (advisory) :

- ⚠️ `src/app/features/moderation/hidden-content.facade.ts:25` — `MAX_PAGE = 50` recopie `HIDDEN_CONTENT_MAX_PAGE`, privé dans `moderation.model.ts`. Il a maintenant un second consommateur : il faut l'exporter du modèle partagé, sinon la borne front divergera en silence si le serveur la change.

**Risque résiduel** (advisory, § 8) :

- Réversibilité : continue pour le code, **irréversible** pour 0009 en production. Monitoring : Vercel Observability, encore à mettre en place.
- ⚠️ `0009` doit être répétée sur une branche Neon jetable puis appliquée en production **avant** la fusion, avec l'accord de l'utilisateur (CA8, incident PR #11). Rien de cela n'est vérifié par cette revue.
- ⚠️ Revert = démasquage : l'ancien code ignore `hidden_at`. Il faut rétablir ou supprimer les contenus masqués avant tout revert, ou corriger en avant.
- ⚠️ `/photos/:folder/:file` (`app.ts:166`) sert toujours la photo hébergée d'une recette masquée, avec `immutable` sur un an. L'adresse n'est plus exposée par aucune lecture publique, mais qui l'a déjà la garde. Si une recette est masquée **pour sa photo**, seule la suppression la retire de R2, et le cache CDN la garde jusqu'à expiration (comportement préexistant de la suppression). Hors périmètre de CA4, à arbitrer.
- Non couvert par les gates : la mise à jour du catalogue après « Rétablir » depuis `/admin`, le focus de la fiche ouverte par « Voir », l'instabilité de `security-page.spec.ts` sous charge (dettes connues et acceptées). Le statut d'ADR-0017 est à passer à « accepté » à la fusion, comme pour ADR-0016.
