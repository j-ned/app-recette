# 012 — Commentaires et votes sous les recettes

## Description

### Contexte

La fiche recette (`components/recipe-detail-modal`) ne permet aucun retour des lecteurs. Le
« 98% Match » affiché est une valeur fixe de la recette, et non un avis réel. L'utilisateur veut
deux choses :

- que les lecteurs laissent un avis ou proposent une modification de la recette ;
- que chacun puisse noter la recette d'un pouce vers le haut ou vers le bas.

Données actuelles (Drizzle, Neon) : `users` (Better Auth) et `recipes`, dont `owner_id` est nul
pour les recettes de démonstration. L'auth est en place : session par cookie et `SessionStore`
côté front.

### Décisions de l'utilisateur (2026-11-11)

- **Accès** : tout le monde lit les commentaires et les compteurs de votes. Commenter ou voter
  demande d'être **connecté**. Chaque personne a un vote par recette, qu'elle peut changer ou
  retirer. Une limite anti-spam s'applique côté serveur.
- **Format des commentaires** : chaque commentaire a un **type**, « Avis » ou « Suggestion de
  modification », affiché sous forme de badge. Le contenu est un texte seul de 500 caractères au
  plus. Les commentaires sont triés du plus récent au plus ancien et paginés.
- **Pouces** : ils portent **sur la recette**. La fiche affiche les compteurs (👍 N · 👎 M), et
  le vote de la personne connectée apparaît comme actif.
- **Modération** :
  - l'**auteur** peut modifier et supprimer son commentaire ;
  - le **propriétaire de la recette** peut supprimer les commentaires sous sa recette ;
  - les recettes de démonstration, sans propriétaire, seront modérées par l'administration de
    la spec 004, plus tard.

### Critères d'acceptation

- **CA1 — Lire** : la fiche recette montre les compteurs 👍 et 👎 et la liste des commentaires.
  Chaque commentaire affiche son auteur (nom affiché), son type, son texte et sa date (relative,
  avec la date exacte au survol). La liste charge les 10 plus récents, puis « Voir plus ». Un
  état vide invite à laisser le premier avis. Un visiteur non connecté voit tout cela et un lien
  « Se connecter pour commenter ».
- **CA2 — Voter** : une personne connectée clique 👍 ou 👎 :
  - un clic enregistre le vote ;
  - un clic sur le même pouce le retire ;
  - un clic sur l'autre pouce change le vote.

  Les compteurs se mettent à jour, de façon optimiste avec retour arrière en cas d'échec et un
  toast d'erreur. Les boutons ont un nom accessible et `aria-pressed`. Un visiteur non connecté
  qui clique est invité à se connecter, sans erreur.

- **CA3 — Commenter** :
  - le formulaire propose le choix du type (Avis par défaut) et un texte de 1 à 500 caractères,
    avec un compteur ;
  - l'erreur est affichée en ligne ;
  - « Publier » ajoute le commentaire en tête de liste et affiche le toast « Commentaire
    publié. ».
- **CA4 — Modifier et supprimer** :
  - l'auteur peut modifier le texte et le type de son commentaire, avec la mention « modifié »,
    et le supprimer ;
  - le propriétaire de la recette peut supprimer n'importe quel commentaire sous sa recette ;
  - toute suppression passe par la modale de confirmation maison (spec 011) ;
  - les droits sont **vérifiés côté serveur** : 403 sinon, 404 si le commentaire est inconnu.
- **CA5 — Serveur** :
  - routes Hono validées par Zod ;
  - authentification requise en écriture ;
  - limite de débit sur la création de commentaires et sur les votes ;
  - liste paginée (curseur ou limite bornée) ;
  - un compte supprimé emporte ses commentaires et ses votes ;
  - une recette supprimée emporte les siens.
- **CA6 — Base** :
  - migration additive : tables `recipe_comments` et `recipe_votes` ;
  - unicité (utilisateur, recette) pour les votes ;
  - index utiles et contraintes CHECK (type, longueur, valeur du vote) ;
  - migration répétée sur une branche Neon jetable, puis appliquée en production **avant** la
    fusion, avec l'accord de l'utilisateur.
- **CA7 — Accessibilité et rendu** :
  - aucune violation axe ;
  - contraste AA ;
  - parcours complet au clavier ;
  - rendu vérifié à 1280 et 375 px ;
  - textes des commentaires échappés (jamais de HTML injecté).

### Hors périmètre

- Votes sur les commentaires (« utile »).
- Suivi des suggestions (appliquée ou refusée) par l'auteur de la recette.
- Signalement, modération par l'administration (spec 004), notifications par e-mail.
- Remplacement du « 98% Match » par un score calculé depuis les votes.

## Plan technique

Décision structurante : cf. ADR-0015 (`docs/adr/0015-retours-lecteurs-compteurs-agreges-curseur-opaque.md`).

### 1. Architecture

```
Fiche recette (components/recipe-detail-modal) ── <app-recipe-feedback [recipe]="r" />
                                                       │ crée (contexte d'injection, durée de vie = composant)
                                 ┌─────────────────────┴──────────────────────┐
                        RecipeVotesFacade                            RecipeCommentsFacade
                 (rxResource + linkedSignal, optimiste)    (rxResource 1re page + linkedSignal, Voir plus)
                                 │                                            │  ConfirmationFacade (spec 011)
                          VotesGateway (port)                        CommentsGateway (port)   NotificationStore (spec 009)
                                 │ HttpVotesGateway                           │ HttpCommentsGateway   SessionStore
                                 ▼                                            ▼
   GET  /api/recipes/:id/votes         GET    /api/recipes/:id/comments?cursor=&limit=
   PUT  /api/recipes/:id/vote          POST   /api/recipes/:id/comments
   DELETE /api/recipes/:id/vote        PATCH  /api/comments/:id      DELETE /api/comments/:id
                                 │                                            │
             feedbackRoutes (server/feedback/feedback-routes.ts, monté dans createApp)
                 decideCommentAction (pur) · toCommentView (pur) · comment-cursor (pur)
                                 │                                            │
                       VoteStore (port)                              CommentStore (port)
            mémoire | Drizzle (agrégat à la lecture)      mémoire | Drizzle (jointure users.name, keyset)
                                 ▼                                            ▼
                      recipe_votes (FK cascade)                  recipe_comments (FK cascade)
```

- **Nom de la feature** : `features/recipe-feedback/` — elle porte deux retours lecteurs (pouces et
  commentaires) sur une recette ; `comments` seul mentirait sur les votes, `reviews` évoque une note
  chiffrée hors périmètre.
- **Serveur** : deux ports injectés dans `createApp(deps)` (`comments: CommentStore`,
  `votes: VoteStore`), chacun avec une implémentation mémoire (dev/test) et Drizzle (prod), suites de
  contrat partagées (pattern `FavoriteStore`). Routes regroupées dans un sous-routeur Hono
  `feedbackRoutes(deps)` (précédent `uploadRoutes` / `accountRoutes`), monté par `app.route('/api', …)`
  **avant** `app.notFound`. Logique pure séparée des handlers : décision de droit, vue publique,
  curseur.
- **Front** : couche `domain` pure (transitions de vote, dates relatives, libellés, demandes de
  confirmation), `infra` (gateways HTTP validant par Zod), deux **facades** instance-scopées à la fiche,
  `ui` découpée en un conteneur et quatre composants présentationnels.
- **Frontière presenter / view-model** : toute dérivation non triviale sort dans des fonctions pures
  de `domain/` (`withVote`, `nextVote`, `relativeTime`, `exactDateTime`, `toCommentRow`) consommées par
  `computed` dans les facades ou composants ; les composants ne gardent que la glue DOM (focus, Échap,
  clics). Pas de classe presenter supplémentaire : les facades portent déjà les `computed` d'écran.
- **Landmarks** : aucun `banner` / `main` / `contentinfo` ajouté ; le bloc est une
  `<section aria-labelledby="recipe-feedback-title">` (région nommée), le titre `h3` sous le `h2` de la
  recette. `app.html` garde l'ownership des landmarks.

### 2. Fichiers à créer / modifier

Serveur :

| Fichier                                                                              | Action           | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/db/schema.ts`                                                                | modifier         | Tables `recipeComments`, `recipeVotes` (cf. § 3).                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `server/db/migrations/0007_*.sql` + `meta/0007_snapshot.json` + `meta/_journal.json` | générer          | `pnpm db:generate` (drizzle-kit), jamais écrits à la main ; SQL relu contre le contrat § 3.                                                                                                                                                                                                                                                                                                                                                                                               |
| `server/db/migrations.spec.ts`                                                       | modifier (qa)    | Création depuis zéro, application sur le schéma déployé 0000 → 0006, CHECK, cascades.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `server/auth/auth-service.ts`                                                        | modifier         | `Viewer` utilisateur : `{ kind: 'user'; id: UserId; name: string }`.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `server/auth/auth.ts`                                                                | modifier         | `getViewer` remplit `name` depuis `session.user.name`.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `server/feedback/vote-store.ts`                                                      | créer            | Port `VoteStore` + `createInMemoryVoteStore(recipes)`.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `server/feedback/comment-store.ts`                                                   | créer            | Port `CommentStore`, type `StoredComment` + `createInMemoryCommentStore(recipes)`.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `server/feedback/comment-cursor.ts`                                                  | créer            | `encodeCursor` / `decodeCursor` purs (base64url + Zod).                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `server/feedback/comment-authorization.ts`                                           | créer            | `decideCommentAction(comment, recipeOwnerId, viewer, action)` pur.                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `server/feedback/comment-view.ts`                                                    | créer            | `toCommentView(stored, viewer, recipeOwnerId)` → `RecipeCommentSchema.parse`.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `server/feedback/feedback-routes.ts`                                                 | créer            | Sous-routeur Hono des 7 routes.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `server/db/drizzle-vote-store.ts`                                                    | créer            | `createDrizzleVoteStore(db)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `server/db/drizzle-comment-store.ts`                                                 | créer            | `createDrizzleCommentStore(db)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `server/app.ts`                                                                      | modifier         | `AppDeps.comments` / `AppDeps.votes` ; `PATCH` dans `allowMethods` du CORS ; budgets `comment` et `vote` ; montage de `feedbackRoutes`.                                                                                                                                                                                                                                                                                                                                                   |
| `server/compose.ts`                                                                  | modifier         | Câblage mémoire / Drizzle des deux ports ; ports passés à `eraseAccountData`.                                                                                                                                                                                                                                                                                                                                                                                                             |
| `server/account/account-erasure.ts`                                                  | modifier         | `ErasurePorts` + `comments.clearAuthoredBy`, `votes.clear`.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `server/testing/test-app.ts`                                                         | modifier         | Défauts mémoire des deux ports.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `server/testing/comment-builder.ts`                                                  | créer (qa)       | `aCommentInput()`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Specs (qa)                                                                           | créer / modifier | `server/vote-store.spec.ts`, `server/comment-store.spec.ts` (contrat mémoire + PGlite), `server/feedback/comment-cursor.spec.ts`, `server/feedback/comment-authorization.spec.ts`, `server/feedback/votes-routes.spec.ts`, `server/feedback/comments-routes.spec.ts`, `server/account/account-erasure.spec.ts`, `server/account/account-deletion.spec.ts`, `server/recipes/authorization.spec.ts` (littéraux `Viewer`), `server/auth/auth-inscription.spec.ts` (l. 350 : `name` attendu). |

Partagé (source unique des types, profil) :

| Fichier                                                      | Action | Rôle                                    |
| ------------------------------------------------------------ | ------ | --------------------------------------- |
| `src/app/core/models/recipe-comment.model.ts` (+ `.spec.ts`) | créer  | Schémas Zod des commentaires (cf. § 3). |
| `src/app/core/models/recipe-vote.model.ts` (+ `.spec.ts`)    | créer  | Schémas Zod des votes.                  |

Front :

| Fichier                                                                                     | Action             | Rôle                                                                                                                             |
| ------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/time/clock.ts`                                                                | créer              | `InjectionToken<Clock>` (`now(): number`), défaut `Date.now()` (précédent `BrowserLocation`).                                    |
| `src/app/features/recipe-feedback/domain/votes.gateway.ts`                                  | créer              | Port abstrait `VotesGateway`.                                                                                                    |
| `src/app/features/recipe-feedback/domain/comments.gateway.ts`                               | créer              | Port abstrait `CommentsGateway`.                                                                                                 |
| `src/app/features/recipe-feedback/domain/vote-tally.ts` (+ spec)                            | créer              | `nextVote`, `withVote` purs.                                                                                                     |
| `src/app/features/recipe-feedback/domain/relative-time.ts` (+ spec)                         | créer              | `relativeTime(iso, nowMs)`, `exactDateTime(iso)`.                                                                                |
| `src/app/features/recipe-feedback/domain/comment-row.ts` (+ spec)                           | créer              | `toCommentRow(comment, nowMs)` : libellé du type, dates, mention « modifié ».                                                    |
| `src/app/features/recipe-feedback/domain/comment-deletion.ts` (+ spec)                      | créer              | `commentDeletionRequest(comment)` → `ConfirmationRequest`.                                                                       |
| `src/app/features/recipe-feedback/infra/http-votes.gateway.ts` (+ spec)                     | créer              | `HttpVotesGateway`.                                                                                                              |
| `src/app/features/recipe-feedback/infra/http-comments.gateway.ts` (+ spec)                  | créer              | `HttpCommentsGateway`.                                                                                                           |
| `src/app/features/recipe-feedback/recipe-votes.facade.ts`                                   | créer              | `RecipeVotesFacade` (cf. § 4-5).                                                                                                 |
| `src/app/features/recipe-feedback/recipe-comments.facade.ts`                                | créer              | `RecipeCommentsFacade` (cf. § 4-5).                                                                                              |
| `src/app/features/recipe-feedback/ui/recipe-feedback.ts` (+ spec)                           | créer              | Conteneur `app-recipe-feedback` : section, titre, crée les facades, lien de connexion.                                           |
| `src/app/features/recipe-feedback/ui/vote-buttons.ts`                                       | créer              | Deux pouces, `aria-pressed`, région de statut.                                                                                   |
| `src/app/features/recipe-feedback/ui/comment-list.ts`                                       | créer              | Liste, état vide, « Voir plus », état d'erreur de lecture.                                                                       |
| `src/app/features/recipe-feedback/ui/comment-item.ts`                                       | créer              | Un commentaire : auteur, badge, texte, `<time>`, actions, édition en place.                                                      |
| `src/app/features/recipe-feedback/ui/comment-form.ts` (+ spec)                              | créer              | Formulaire Signal Forms (création et édition).                                                                                   |
| `src/app/features/recipe-feedback/testing/feedback-http.ts`                                 | créer (qa)         | Matchers de requêtes, builders `aComment()`, `aTally()`.                                                                         |
| `src/app/app.config.ts`                                                                     | modifier           | `{ provide: VotesGateway, useClass: HttpVotesGateway }`, idem `CommentsGateway`.                                                 |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts`                             | modifier           | `<app-recipe-feedback [recipe]="r" />` entre les étapes et « Titres Similaires », précédé d'un `<hr class="border-zinc-800" />`. |
| `src/app/shared/ui/icon/icons.manifest.json` + `icon-sprite.generated.ts` (+ sprite public) | modifier / générer | `thumbs-up`, `thumbs-up-fill`, `thumbs-down`, `thumbs-down-fill` ; `pnpm icons:build`, `pnpm icons:check` vert.                  |

### 3. Modèles de données

**Base (Drizzle, `server/db/schema.ts`)** — immuabilité côté code : lignes lues en `readonly`.

```ts
export const recipeComments = pgTable(
  'recipe_comments',
  {
    id: text('id').primaryKey(), // crypto.randomUUID() (précédent drizzle-store)
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CommentKind>().notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, precision: 3 }),
  },
  (t) => [
    index('recipe_comments_page_idx').on(t.recipeId, t.createdAt.desc(), t.id.desc()),
    index('recipe_comments_author_id_idx').on(t.authorId),
    check('recipe_comments_kind_check', sql`${t.kind} IN ('avis', 'suggestion')`),
    check('recipe_comments_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 500`),
  ],
);

export const recipeVotes = pgTable(
  'recipe_votes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipes.id, { onDelete: 'cascade' }),
    value: smallint('value').$type<VoteValue>().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.recipeId] }),
    index('recipe_votes_recipe_id_idx').on(t.recipeId),
    check('recipe_votes_value_check', sql`${t.value} IN (-1, 1)`),
  ],
);
```

- `precision: 3` : l'horodatage stocké a exactement la précision d'un `Date` JS (ms) ; le curseur
  `(createdAt, id)` relu côté serveur retombe sur la valeur stockée, sans saut ni doublon à la
  pagination même pour une ligne posée hors application (défaut `now()` tronqué à la ms).
- `id DESC` dans l'index : même sens que `ORDER BY created_at DESC, id DESC` → parcours d'index sans tri.
- `recipe_comments_author_id_idx` : la cascade à la suppression d'un compte et `clearAuthoredBy`
  filtrent par auteur. Pas d'index `user_id` seul sur les votes : la clé primaire commence par
  `user_id`.
- `created_at` / `updated_at` sont **toujours** fournis par l'application depuis la `Clock` injectée
  (déterminisme des tests, profil) ; le `defaultNow()` n'est qu'un filet.
- **Contrat SQL attendu de `0007`** (à vérifier sur le fichier généré, sinon corriger le schéma et
  régénérer) : uniquement `CREATE TABLE "recipe_comments"` et `CREATE TABLE "recipe_votes"` avec leurs
  CHECK et la clé `"recipe_votes_user_id_recipe_id_pk" PRIMARY KEY("user_id","recipe_id")`, quatre
  `ALTER TABLE … ADD CONSTRAINT … FOREIGN KEY … ON DELETE cascade`, trois `CREATE INDEX` (dont
  `("recipe_id","created_at" DESC NULLS LAST,"id" DESC NULLS LAST)` ou équivalent) ; **aucun**
  `ALTER`/`DROP` sur une table existante, aucun `DROP`. Colonnes `timestamp (3) with time zone`.
- **Compteurs : agrégés à la lecture**, pas dénormalisés (ADR-0015). Une requête par fiche :
  `SELECT count(*) FILTER (WHERE value = 1) AS up, count(*) FILTER (WHERE value = -1) AS down,
max(value) FILTER (WHERE user_id = $viewer) AS mine FROM recipe_votes WHERE recipe_id = $1`, servie par
  `recipe_votes_recipe_id_idx`. Volume familial (dizaines de votes par recette) ; aucun compteur à
  réconcilier, aucune contention d'écriture, migration purement additive.

**Schémas partagés (`src/app/core/models/`)** — types par `z.infer`, champs `readonly`
(`Readonly<…>` sur les sorties) :

- `recipe-comment.model.ts`
  - `CommentKindSchema = z.enum(['avis', 'suggestion'])`.
  - `CommentBodySchema = z.string().trim().min(1, 'Écrivez votre commentaire.').max(500, 'Le commentaire ne doit pas dépasser 500 caractères.')`.
    `max` compte en unités UTF-16 (`String.length`) et `char_length` en points de code : Zod est
    toujours au moins aussi strict que le CHECK, la base ne refuse jamais ce que l'API accepte.
  - `CreateCommentSchema = z.object({ kind: CommentKindSchema, body: CommentBodySchema })`.
  - `UpdateCommentSchema = CreateCommentSchema.partial().refine((p) => p.kind !== undefined || p.body !== undefined, 'Rien à modifier.')`.
  - `RecipeCommentSchema = z.object({ id, kind, body, authorName: z.string(), createdAt: z.iso.datetime(), editedAt: z.iso.datetime().nullable(), canEdit: z.boolean(), canDelete: z.boolean() })`
    — **ni `authorId`, ni e-mail** : seul le nom affiché sort (moindre privilège, comme
    `toRecipeView` retire `ownerId`).
  - `CommentPageSchema = z.object({ items: z.array(RecipeCommentSchema), nextCursor: z.string().nullable() })`.
  - `CommentPageQuerySchema = z.object({ cursor: z.string().min(1).max(200).optional(), limit: z.coerce.number().int().min(1).max(50).default(10) })`.
- `recipe-vote.model.ts`
  - `VoteValueSchema = z.union([z.literal(1), z.literal(-1)])`.
  - `CastVoteSchema = z.object({ value: VoteValueSchema })`.
  - `VoteTallySchema = z.object({ up: z.number().int().min(0), down: z.number().int().min(0), mine: VoteValueSchema.nullable() })`.

**Serveur, types internes** :

- `StoredComment = Readonly<{ id; recipeId; authorId: UserId; authorName: string; kind; body; createdAt: string; updatedAt: string | null }>`.
- `CommentCursor = Readonly<{ createdAt: string; id: string }>` ; jeton = base64url du JSON ;
  `decodeCursor(raw): CommentCursor | null` (Zod : `createdAt` `z.iso.datetime()`, `id` 1..128).
  **Opaque** pour le client (il ne le construit ni ne le lit), **non signé** : il ne désigne qu'une
  position dans une liste publique, le falsifier ne donne accès à rien de plus.
- `Viewer` utilisateur gagne `name: string` (lu dans la session Better Auth, déjà chargée à chaque
  requête ; pas de `cookieCache` configuré, donc nom courant). Il sert à rendre le commentaire créé
  sans relecture et à l'implémentation mémoire.
- Contrainte structurelle encodée dans les types : `decideCommentAction(…, action: 'edit' | 'delete')`
  rend `{ kind: 'allowed' } | { kind: 'forbidden' } | { kind: 'not-found' }` ; l'action `edit` n'a
  qu'un ayant droit (l'auteur), `delete` deux (auteur, propriétaire de la recette) ; recette de
  démonstration (`ownerId === null`) : seul l'auteur.

### 4. API, réactivité et comportements

**Routes** (toutes `validate(...)` → 400 problem+json ; `IdParamSchema` pour `:id`) :

| Route                                          | Middlewares                                                                | Réponses                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/recipes/:id/comments?cursor=&limit=` | `withViewer`                                                               | 200 `CommentPage` ; 400 (query, curseur indécodable) ; 404 recette inconnue. |
| `POST /api/recipes/:id/comments`               | `limit('comment', 5)`, `signedIn`, `validate('json', CreateCommentSchema)` | 201 `RecipeComment` ; 400 ; 401 ; 403 (CSRF) ; 404 ; 413 ; 429.              |
| `PATCH /api/comments/:id`                      | `writeLimit`, `signedIn`, `validate('json', UpdateCommentSchema)`          | 200 `RecipeComment` ; 400 ; 401 ; 403 (pas l'auteur) ; 404 ; 429.            |
| `DELETE /api/comments/:id`                     | `writeLimit`, `signedIn`                                                   | 204 ; 401 ; 403 (ni auteur, ni propriétaire) ; 404 ; 429.                    |
| `GET /api/recipes/:id/votes`                   | `withViewer`                                                               | 200 `VoteTally` ; 404.                                                       |
| `PUT /api/recipes/:id/vote`                    | `limit('vote', 30)`, `signedIn`, `validate('json', CastVoteSchema)`        | 200 `VoteTally` ; 400 ; 401 ; 404 ; 429.                                     |
| `DELETE /api/recipes/:id/vote`                 | `limit('vote', 30)`, `signedIn`                                            | 200 `VoteTally` ; 401 ; 404 ; 429.                                           |

- **Ordre « existence avant droit »** (précédent `writeAsAuthor`) : `comments.getById(id)` → 404 ;
  `store.getById(comment.recipeId)` pour le propriétaire ; `decideCommentAction` → 403 « Action
  réservée à l’auteur du commentaire » (édition) / « Action réservée à l’auteur du commentaire ou de
  la recette » (suppression) ; écriture qui rend `null`/`false` (suppression concurrente) → 404.
- **Lecture** : `store.getById(recipeId)` (404 + `ownerId` pour `canDelete`), puis **une** requête
  page avec jointure `users.name` (`innerJoin(users, eq(users.id, recipeComments.authorId))`) : pas de
  N+1. Le store lit `limit + 1` lignes ; s'il y en a plus, `nextCursor = encodeCursor(dernière ligne
rendue)`. Keyset : `WHERE recipe_id = $r AND (created_at, id) < ($t, $id) ORDER BY created_at DESC,
id DESC LIMIT $n + 1` (comparaison de tuples SQL via `sql\`\``).
- **Création** : insertion conditionnée à l'existence de la recette par `INSERT … SELECT … FROM
recipes WHERE id = $r RETURNING` (précédent `insertExisting` des favoris) ; aucune ligne → 404, sans
  course lecture/écriture. `authorName` = `viewer.name`.
- **Vote** : `cast` = `INSERT … SELECT … FROM recipes WHERE id = $r ON CONFLICT (user_id, recipe_id)
DO UPDATE SET value = excluded.value` ; `false` si aucune ligne → 404. `PUT` idempotent. `retract`
  supprime la ligne si elle existe ; la route vérifie l'existence de la recette (`store.getById`) pour
  le 404. Les deux rendent le décompte à jour (une requête d'agrégat) : le front se recale sur la
  vérité serveur. `count(*)` est un `bigint` que le pilote rend en chaîne : `sql<number>\`…\`.mapWith(Number)`puis`VoteTallySchema.parse` sur la ligne (validation des lignes DB, profil).
- **409 et 422 ne sont pas émis** : aucun état de conflit n'existe (vote = `PUT` idempotent ; pas de
  version sur les commentaires) et la convention du dépôt rend 400 pour tout échec de schéma Zod
  (`validate.ts`), 422 étant réservé à l'import (`ImportFailure`). Côté front, `toAppError` mappe déjà
  les deux si un jour ils apparaissent.
- **Erreurs** : `problem()` RFC 9457 uniquement ; exceptions du store remontées à `onError` (500
  générique, rien d'interne). Les deux `GET` posent `cache-control: no-store` : `canEdit` / `canDelete`
  / `mine` dépendent du lecteur, aucune réponse ne doit être partagée par un cache.
- **CORS** : ajouter `'PATCH'` à `allowMethods` (absent aujourd'hui ; sans lui un front d'une autre
  origine autorisée ne peut pas modifier). Le middleware CSRF couvre déjà `PATCH`.
- **Débits** (budgets par IP, fenêtre fixe d'une minute, limiteur existant) : création de
  commentaire 5/min (`comment`) ; votes 30/min (`vote`, `PUT` et `DELETE` confondus) ; édition et
  suppression de commentaire sur `writeLimit` (60/min) ; lectures non limitées (comme
  `GET /api/recipes`).

**Front — réactivité** (signals d'abord ; `rxResource` car les gateways rendent des `Observable`,
précédent `FavoritesGateway`) :

- `RecipeVotesFacade(recipeId: Signal<string>)` :
  - `served = rxResource({ params: () => sessionKnown() ? { recipeId: recipeId(), viewer: session.viewerKey() } : undefined, stream: ({ params }) => gateway.tally(params.recipeId) })` ;
    `tally = linkedSignal(() => served.value() ?? null)` exposé en lecture seule (`Signal<VoteTally | null>`).
  - `vote(clicked: VoteValue)` : visiteur → `signInHint.set(true)`, aucune requête ; écriture déjà en
    vol → ignoré (précédent `FavoritesStore.toggle`) ; sinon `next = nextVote(mine, clicked)`,
    `previous = tally()`, `tally.set(withVote(previous, next))` **avant** la requête, puis
    `next === null ? gateway.retract(id) : gateway.cast(id, next)` ; succès → `tally.set(served)` +
    message de statut ; échec → `tally.set(previous)` + `notify(failureNotice(cause))`. Réponse
    arrivée après un changement de recette (`recipeId()` différent de celui capturé) → ignorée.
  - `pending: Signal<boolean>`, `status: Signal<string>` (texte de la région de statut),
    `signInHint: Signal<boolean>` ; tous en lecture seule.
- `RecipeCommentsFacade(recipeId: Signal<string>)` :
  - `firstPage = rxResource({ params: (même clé recette + lecteur), stream: gateway.page(recipeId, null) })` ;
    `items = linkedSignal(() => firstPage.value()?.items ?? [])`,
    `nextCursor = linkedSignal(() => firstPage.value()?.nextCursor ?? null)` : changer de recette ou
    de session repart de la première page (les droits `canEdit`/`canDelete` dépendent du lecteur).
  - `loadMore()` : garde `loadingMore` ; ajoute la page à la fin ; recette changée entre-temps →
    réponse ignorée ; échec → `failureNotice`.
  - `publish(input): Promise<'published' | 'failed'>` → ajout **en tête**, toast `success`
    « Commentaire publié. ».
  - `edit(comment, input): Promise<'edited' | 'failed'>` → remplacement en place, toast
    « Commentaire modifié. ».
  - `remove(comment)` → `await confirmations.ask(commentDeletionRequest(comment))` ; `false` → rien ;
    sinon `DELETE` → retrait de la liste, toast « Commentaire supprimé. ».
  - Échecs d'écriture : `404` → retrait local du commentaire + toast `warning` « Ce commentaire
    n’existe plus. » (le `failureNotice` générique dirait « La recette demandée est introuvable ») ;
    autres → `failureNotice(cause)` (401 « session expirée », 403, 429 avec délai, réseau).
  - `readFailed = computed(() => firstPage.error() !== undefined)` → état inline « Les commentaires
    n’ont pas pu être chargés. » + bouton « Réessayer » (`firstPage.reload()`), pas de toast pour une
    lecture.
- `nextVote(mine, clicked)` = `mine === clicked ? null : clicked` ; `withVote(tally, next)` retire
  l'ancien `mine` des compteurs, ajoute `next`, fixe `mine = next` ; compteurs jamais négatifs.
- **Dates relatives** : `relativeTime(iso, nowMs)` via `new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' })`
  (instance de module) ; seuils : < 60 s ou date future (dérive d'horloge) → « à l’instant » ;
  < 60 min → minutes ; < 24 h → heures ; < 7 j → jours ; < 35 j → semaines ; < 365 j → mois ;
  sinon années ; troncature vers zéro. `exactDateTime(iso)` via `Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Paris' })`
  (même fuseau que `features/account/domain/format-date.ts`, qui n'a pas d'heure : on ne l'étend pas
  depuis une autre feature). `now` est lu à la `Clock` injectée **au rendu de la liste** (computed
  dépendant des items) : pas de minuterie qui rafraîchit les libellés.
- `Clock` front : `InjectionToken<Clock>('Clock', { providedIn: 'root', factory: () => ({ now: () => Date.now() }) })`
  dans `core/time/clock.ts` ; les tests le fournissent figé. `NotificationStore` n'est pas migré (hors
  périmètre).
- **Formulaire** (`CommentForm`, Signal Forms comme `profile-info-page.ts`) : modèle
  `signal<{ kind: CommentKind; body: string }>({ kind: 'avis', body: '' })` (ou valeurs du
  commentaire en édition, input `initial`) ; `validateStandardSchema(path.body, CommentBodySchema)` ;
  `submission: { action, onInvalid: focusFirstInvalidField }` (réutilisé depuis
  `features/auth/ui/auth-form-rules.ts`, comme le fait `account`) ; `action` = input fonction
  `save: (input) => Promise<'published' | 'edited' | 'failed'>` fourni par le conteneur ; succès en
  création → modèle remis à zéro et `form().reset()`. Type : `<fieldset><legend>Type</legend>` avec
  deux `<input type="radio" [formField]="f.kind" value="avis|suggestion">` (radio supporté par
  `@angular/forms/signals`). Texte : `<textarea [formField]="f.body" rows="3">` **sans**
  `maxlength` (on laisse dépasser pour afficher l'erreur) ; compteur « {n}/500 » relié par
  `aria-describedby` (pas de `aria-live` : il parlerait à chaque frappe) ; erreur sous le champ,
  `aria-invalid`, comme `AuthField`. Bouton « Publier » (création) / « Enregistrer » + « Annuler »
  (édition), `aria-busy` pendant l'envoi.
- **Échap dans le formulaire** : la fiche se ferme sur un `keydown.escape` remonté (ADR-0014). En
  édition, Échap annule l'édition et `stopPropagation()` ; en création, Échap ne remonte pas tant que
  le brouillon n'est pas vide (aucune perte de saisie).
- **Focus** : après suppression confirmée, focus sur le titre de section (`h3`, `tabindex="-1"`) ;
  après « Enregistrer » / « Annuler » en édition, retour au bouton « Modifier » du commentaire ;
  après « Voir plus », focus sur le premier commentaire ajouté (`article`, `tabindex="-1"`).

### 5. État partagé & coordination

- **`RecipeVotesFacade`, `RecipeCommentsFacade`** : **facades**, pas stores — instance-scopées à une
  fiche, elles ré-exposent des slices de `rxResource` et coordonnent gateway, confirmation et
  notifications ; aucun état partagé entre composants non liés (critères store (a)(b) non remplis).
  Ce sont des classes **non `@Injectable`** instanciées par `RecipeFeedback` dans ses initialiseurs de
  champ (`new RecipeVotesFacade(computed(() => this.recipe().id))`), donc en contexte d'injection :
  leur constructeur appelle `inject()` et `rxResource` s'attache au `DestroyRef` du composant. Raison :
  la clé (l'id de recette) est une `input` du composant, inaccessible à un provider de composant sans
  cycle d'injection. Signals exposés via `.asReadonly()` / `computed`, jamais `WritableSignal`.
- **Ports** : `VotesGateway` (`tally(recipeId)`, `cast(recipeId, value)`, `retract(recipeId)` → `Observable<VoteTally>`),
  `CommentsGateway` (`page(recipeId, cursor | null)` → `Observable<CommentPage>`, `create`, `update`
  → `Observable<RecipeComment>`, `remove(commentId)` → `Observable<void>`). Implémentations HTTP :
  `HttpClient` + `Schema.parse` sur toute réponse (frontière), ids encodés par
  `encodeURIComponent`, `limit` fixé à 10 par la gateway.
- **Serveur** : `CommentStore` et `VoteStore` sont des ports de persistance, pas des coordinateurs.
  `CommentStore` : `page(recipeId, { after, limit })`, `create(recipeId, author, input, at)`,
  `getById(id)`, `update(id, patch, at)`, `remove(id)`, `clearAuthoredBy(userId)`. `VoteStore` :
  `tally(recipeId, voter: UserId | null)`, `cast(userId, recipeId, value)`, `retract(userId, recipeId)`,
  `clear(userId)`. Implémentations mémoire : pas de clé étrangère, donc filtrage par existence de la
  recette à la lecture (précédent `createInMemoryFavoriteStore`) ; le nom d'auteur y est celui du
  `Viewer` à l'écriture (instantané).
- **Effacement du compte** : `ErasurePorts` gagne `comments` et `votes` ; `eraseAccountData`
  appelle `votes.clear(userId)` et `comments.clearAuthoredBy(userId)` avant `recipes.deleteAllOwnedBy`
  (étapes idempotentes, sans transaction, comme l'existant). En Postgres, la suppression de la ligne
  `users` par Better Auth emporte aussi tout par cascade ; les appels explicites servent la mémoire et
  rendent l'effacement indépendant de l'ordre. Les commentaires **d'autres personnes** sous une
  recette supprimée partent avec elle (cascade `recipe_id` ; mémoire : filtrage par existence).
- **SessionStore** : lecture seule (`state`, `viewerKey`, `isAuthenticated`) ; pas de nouvelle
  responsabilité.

### 6. Accessibilité, sécurité, rendu

- **Texte toujours interpolé** (`{{ }}`) : jamais `[innerHTML]`, ni dans la liste, ni dans la demande
  de confirmation qui reprend le nom d'auteur. Rendu `whitespace-pre-line break-words` (sauts de
  ligne conservés, URL longues coupées). CA7 « échappé » : test avec un corps `<img src=x onerror=…>`
  rendu en texte littéral, aucun élément `img` créé.
- **Pouces** : `<button type="button" [attr.aria-pressed]="mine() === 1">` ; nom accessible =
  contenu : texte masqué visuellement « J’aime » / « Je n’aime pas » + compteur visible → nom
  « J’aime 12 » (requête de test `{ name: /^J’aime/ }`) ; icône `app-icon` décorative,
  `thumbs-up` (Bold) au repos, `thumbs-up-fill` (Fill) quand pressé. Région
  `<p role="status" class="sr-only">` : « Vous aimez cette recette. » / « Vous n’aimez pas cette
  recette. » / « Vote retiré. » après confirmation serveur. Visiteur : boutons actifs (pas
  `disabled`, découvrables), le clic affiche sous les boutons « Connectez-vous pour voter. » avec un
  lien « Se connecter ».
- **Lien de connexion** : `routerLink="/connexion"` + `[queryParams]="returnUrlQuery(safeReturnUrl(router.url))"`
  (réutilise `features/auth/domain/return-url.ts`). Libellé « Se connecter pour commenter ».
- **Commentaire** : `<article aria-labelledby>` ; en-tête auteur (nom), badge, `<time [attr.datetime]="iso" [title]="exact">relatif</time>`,
  mention « (modifié) » si `editedAt`. Boutons « Modifier » (si `canEdit`) / « Supprimer » (si
  `canDelete`) au texte visible, distingués d'un commentaire à l'autre par `aria-describedby` vers
  l'en-tête du commentaire (auteur + date) — pas d'`aria-label`, qui écraserait le texte visible.
- **Liste** : `<ul role="list">` ; « Voir plus » est un `button` sous la liste, absent quand
  `nextCursor === null` ; état vide : « Aucun avis pour l’instant. Soyez la première personne à
  donner le vôtre. » ; chargement : `aria-busy` sur la liste.
- **Libellés de confirmation** : propre commentaire → `{ title: 'Supprimer votre commentaire ?', message: 'Cette action est définitive.', confirmLabel: 'Supprimer' }` ;
  modération → `title: 'Supprimer le commentaire de {authorName} ?'`, même message et libellé.
  Discriminant : `canEdit` (seul l'auteur peut éditer).
- **Contrastes** (calculés : OKLCH Tailwind v4 de `node_modules/tailwindcss/theme.css` → sRGB →
  luminance relative WCAG, `(L1 + 0,05) / (L2 + 0,05)`) — fond de la fiche `zinc-900` :

  | Usage                                              | Couleurs                                          | Ratio       | Seuil |
  | -------------------------------------------------- | ------------------------------------------------- | ----------- | ----- |
  | Texte du commentaire                               | `zinc-300` / `zinc-900`                           | 11,99       | 4,5   |
  | Date, compteur « n/500 », état vide                | `zinc-400` / `zinc-900`                           | 6,74        | 4,5   |
  | Nom d'auteur, compteurs des pouces                 | `white` / `zinc-900`                              | 17,73       | 4,5   |
  | Badge « Avis » (fond opaque)                       | `sky-300` / `sky-950`                             | 8,34        | 4,5   |
  | Badge « Suggestion de modification » (fond opaque) | `amber-300` / `amber-950`                         | 10,37       | 4,5   |
  | Erreur de champ                                    | `red-300` / `zinc-900`                            | 9,23        | 4,5   |
  | Pouce actif (icône Fill, non-texte)                | `green-400` / `zinc-800` ; `red-400` / `zinc-800` | 8,39 ; 5,15 | 3     |
  | Bouton « Publier »                                 | `white` / `red-600`                               | 4,76        | 4,5   |

  Fonds **opaques** imposés (pas de `/40`, `/60`) sur badges et cartes : un fond translucide
  invaliderait le calcul. L'état pressé ne repose pas que sur la couleur (Fill vs Bold +
  `aria-pressed`). `zinc-500` sur `zinc-900` (3,67) est **interdit** pour du texte.

- Pas de `:hover` hors `@media (hover: hover)` pour les nouveaux effets ; `focus-visible:outline-2
outline-white` sur tous les contrôles (précédent formulaires). Rendu vérifié à 1280 et 375 px.
- **Sécurité** : validation Zod au bord (params, query, corps, curseur) ; `UserId` jamais lu dans un
  corps (marque `UserIdSchema`) ; droits décidés côté serveur uniquement (les booléens `canEdit` /
  `canDelete` ne servent qu'à l'affichage) ; vue publique parsée par `RecipeCommentSchema` (champs
  inconnus retirés : ni `authorId`, ni e-mail, même si une jointure future en ramenait) ; SQL
  paramétré par Drizzle (`sql\`\`` avec placeholders, jamais de concaténation).

### 7. Bibliothèques

Aucun ajout. Zod 4, Drizzle / drizzle-kit, Hono, `@angular/forms/signals`, `rxResource`
(`@angular/core/rxjs-interop`), `Intl` natif, `@phosphor-icons/core` 2.1.1 (fichiers
`thumbs-up-bold.svg`, `thumbs-up-fill.svg`, `thumbs-down-bold.svg`, `thumbs-down-fill.svg` présents
dans `node_modules`).

### 8. Stratégie de test (contrat pour `qa`)

- **Contrat de ports** (`server/vote-store.spec.ts`, `server/comment-store.spec.ts`) :
  `describe.each` mémoire + Postgres (PGlite migré) comme `favorite-store.spec.ts`. Cas : vote
  posé / changé / retiré / recette inconnue (`false`) ; décompte avec et sans votant ; pagination
  (10 + curseur, ordre décroissant, égalité d'horodatage départagée par id, dernière page sans
  curseur) ; création sur recette inconnue (`null`) ; mise à jour (`updatedAt` = horloge) ; recette
  supprimée → ses commentaires et votes disparaissent ; `clear` / `clearAuthoredBy` ciblés.
  **Postgres seul** (`describe` dédié, précédent « lignes effacées en base ») : le nom affiché suit un
  renommage de l'auteur (jointure) — la mémoire garde un instantané, écart assumé.
- **Migrations** (`migrations.spec.ts`) : tables, colonnes, index et clés étrangères `CASCADE`
  depuis zéro ; application sur le schéma déployé 0000 → 0006 sans perte ; CHECK refusant
  `kind = 'autre'`, `body = ''`, 501 caractères, `value = 0` et `2` ; doublon de vote refusé par la
  clé primaire ; seconde application sans effet (test existant).
- **Routes** (`app.request()`, `buildTestApp`) : chaque code de la table § 4, dont 401 sans session,
  403 édition par un tiers, 403 suppression par un tiers, suppression autorisée au propriétaire de la
  recette, 403 au propriétaire sur une recette de démonstration (personne d'autre que l'auteur), 404
  recette / commentaire inconnus, 400 curseur indécodable et `limit=51`, 429 au 6ᵉ commentaire et au
  31ᵉ vote dans la minute (`Clock` figée), corps de réponse sans `authorId` ni `email`,
  `cache-control: no-store` sur les `GET`, préflight CORS `PATCH` accepté.
- **Effacement** (`account-erasure.spec.ts`, `account-deletion.spec.ts`, mémoire + Postgres) :
  suppression du compte → ses commentaires et votes partent, ceux d'autrui restent ; les
  commentaires d'autrui sous ses recettes partent avec elles.
- **Domaine front pur** (carve-out) : `nextVote` / `withVote` (table des 9 transitions mine × clic),
  `relativeTime` (chaque seuil, futur, `numeric: 'auto'` → « hier »), `toCommentRow`,
  `commentDeletionRequest`.
- **UI** (Testing Library, `HttpTestingController`, `Clock` figée, requêtes par rôle/nom) : CA1 à CA4
  par l'utilisateur, optimisme observé **avant** `flush` puis retour arrière sur 500/429 avec toast,
  visiteur invité sans requête, confirmation via `ConfirmDialog` rendu à côté
  (`<app-recipe-feedback /><app-confirm-dialog />`, précédent spec 011), axe sans violation
  (`axe-core`), parcours clavier (Tab jusqu'aux pouces, Espace bascule `aria-pressed`, formulaire,
  « Voir plus »), texte HTML rendu littéralement.

### Tranches

- **Tranche 1 — pouces côté serveur** : `schema.ts` (deux tables), génération de `0007` et relecture
  du SQL, `recipe-vote.model.ts`, `VoteStore` mémoire + Drizzle, routes votes de `feedbackRoutes`
  (montage, budget `vote`), `AppDeps.votes`, `compose.ts`, `test-app.ts`. **Fin** : `migrations.spec`
  (deux tables, CHECK, cascades, schéma 0006 préservé), contrat `VoteStore` mémoire + Postgres et
  `votes-routes.spec.ts` (200/400/401/404/429, `mine` du lecteur) verts ; `pnpm check:quick` vert ;
  `0007_*.sql` conforme au contrat § 3.
- **Tranche 2 — pouces dans la fiche** : `VotesGateway` + `HttpVotesGateway`, `vote-tally.ts`,
  `RecipeVotesFacade`, `VoteButtons`, conteneur `RecipeFeedback` (section + titre), branchement dans
  `recipe-detail-modal.ts`, `app.config.ts`, quatre icônes + `pnpm icons:build`. **Fin** : CA2 vert
  (compteurs, `aria-pressed`, trois transitions, optimisme puis retour arrière + toast, visiteur
  invité sans requête, région de statut), `icons:check` vert, tests de la fiche existants verts.
- **Tranche 3 — lire les commentaires** : `recipe-comment.model.ts`, `CommentStore` mémoire + Drizzle
  (`page`, `create` pour l'amorçage des tests), `comment-cursor.ts`, `comment-view.ts`, `GET
/api/recipes/:id/comments`, `AppDeps.comments` ; front `Clock`, `relative-time.ts`,
  `comment-row.ts`, `CommentsGateway` (`page`), `RecipeCommentsFacade` (première page, « Voir plus »,
  erreur de lecture), `CommentList`, `CommentItem` (lecture seule), lien « Se connecter pour
  commenter ». **Fin** : contrat `CommentStore` (pagination, jointure du nom) et route GET (200/400/404,
  pas d'e-mail, `no-store`) verts ; CA1 vert côté UI (10 plus récents, « Voir plus », état vide,
  date relative + exacte au survol, visiteur), texte HTML rendu littéralement.
- **Tranche 4 — écrire, modifier, supprimer** : `Viewer.name`, `comment-authorization.ts`, `POST` /
  `PATCH` / `DELETE`, budget `comment`, `PATCH` dans le CORS ; front `CommentForm`, `publish` / `edit`
  / `remove`, `comment-deletion.ts`, toasts, gestion d'Échap et du focus. **Fin** : CA3 et CA4 verts
  (serveur : droits 403/404, propriétaire de recette, démo ; UI : publication en tête + toast,
  erreur en ligne, compteur, « (modifié) », suppression via la modale maison, 404 retiré localement),
  tranches 1-3 toujours vertes.
- **Tranche 5 — effacement du compte et finitions** : `ErasurePorts` + `eraseAccountData`,
  `compose.ts`, specs d'effacement (mémoire + Postgres), passe axe et clavier de bout en bout,
  vérification navigateur 1280 / 375 px. **Fin** : CA5 (comptes et recettes supprimés emportent
  commentaires et votes) et CA7 verts ; `pnpm check` complet vert ; puis, **avec l'accord de
  l'utilisateur et avant fusion**, `0007` rejouée sur une branche Neon jetable puis appliquée en
  production (CA6) — étape d'exploitation, hors agents.

### 9. Risques & retour arrière

- **Migration** : additive (deux `CREATE TABLE`, aucun `ALTER` d'existant) ; elle reste en place sans
  dommage après un revert du code (aucun code ancien ne lit ces tables). Retour arrière des données
  seulement si la fonctionnalité est abandonnée : `DROP TABLE recipe_votes; DROP TABLE recipe_comments;`
  (destructif, migration `0008` dédiée, jamais par défaut). Application en prod **avant** la fusion
  (incident PR #11) ; limite de 10 branches Neon à purger avant la répétition.
- **Modération démo / anti-spam** : les recettes de démonstration n'ont aucun modérateur avant la
  spec 004 (un commentaire abusif y reste jusqu'à ce que son auteur le retire) ; les budgets sont par
  IP, partagés par un foyer derrière la même box (5 commentaires/min par foyer) et contournables par
  changement d'IP — pas de budget par compte sans étendre `rateLimit` (clé dérivée du `viewer`).
- **Écart mémoire / Postgres** sur le nom d'auteur (instantané vs jointure) et fiche non adressable
  par URL : après « Se connecter pour commenter », le retour se fait sur la page d'origine fiche
  fermée. `recipe-detail-modal.ts` dépasse déjà le seuil de 250 lignes (385) : on n'y ajoute qu'une
  balise, l'extraction reste une dette distincte.

### Décisions sur le plan (session principale, 2026-11-11)

- **409 et 422** : ils ne sont pas émis. Aucun conflit réel n'existe, et le dépôt renvoie 400 pour
  toute validation Zod. Le CA5 est lu ainsi.
- **`Viewer.name`** : accepté. qa adapte les specs transverses en le justifiant. L'écart entre la
  mémoire (nom figé) et Postgres (jointure) est acceptable, et il est testé côté Postgres.
- **Limites de débit par IP** : acceptées pour cette spec. Une limite par compte est une dette
  notée.
- **Recettes de démonstration** : pas de modération par l'administration avant la spec 004. C'est
  une dette notée.
- **Retour après « Se connecter pour commenter »** : la fiche est fermée au retour, car elle n'a
  pas d'URL propre. C'est accepté.
- **Visiteur qui clique un pouce** : un message en ligne avec un lien de connexion, plutôt qu'un
  toast. C'est accepté.
- **Migration 0007** : générée par `pnpm db:generate` en tranche 1 et comparée au SQL du plan.
  Elle est répétée sur une branche Neon jetable, puis appliquée en production avec l'accord de
  l'utilisateur, **avant** la fusion. Le nombre de branches Neon est vérifié avant la répétition.

## Plan de test

### Tranche 1 — pouces côté serveur

**Contrat de port** — `server/vote-store.spec.ts`, `describe.each` mémoire + Postgres (PGlite
migré, recettes de démonstration et trois comptes amorcés), comme `favorite-store.spec.ts` :

- `compte zéro pouce sur une recette sans vote, pour un visiteur comme pour un compte` —
  `tally(r, null)` et `tally(r, ana)` = `{ up: 0, down: 0, mine: null }`.
- `enregistre un pouce levé sur la seule recette votée` — `cast(ana, r1, 1)` → `true` ;
  `{ up: 1, down: 0, mine: 1 }` sur r1, zéro sur r2.
- `enregistre un pouce baissé` — `cast(…, -1)` → `true` ; `{ up: 0, down: 1, mine: -1 }`.
- `remplace le vote quand la même personne change d’avis, sans en ajouter un second` — 1 puis -1 →
  `{ up: 0, down: 1, mine: -1 }`.
- `garde un seul vote quand la même personne envoie deux fois le même pouce` — `{ up: 1, … }`.
- `additionne les votes de chacun et ne rend que le vote du lecteur demandé` — Ana +1, Bob +1,
  Cléo -1 sur r1 (Bob -1 sur r2) → `{ up: 2, down: 1 }` avec `mine` = 1 (Ana), -1 (Cléo), `null`
  (compte sans vote, visiteur).
- `retire le vote de la seule personne qui le retire` — `retract(ana, r1)` : `mine` d’Ana `null`,
  celui de Bob intact.
- `accepte le retrait d’un vote absent ou sur une recette inconnue, sans effet`.
- `refuse un vote sur une recette inconnue, sans rien enregistrer` — `cast` → `false`, décompte nul.
- `vide les votes du seul compte visé, et termine sans effet une seconde fois` — `clear(ana)`
  deux fois + compte sans vote ; votes de Bob intacts.
- `oublie les votes d’une recette supprimée, sans toucher à ceux des autres recettes` —
  `recipes.delete` → décompte nul sur la recette supprimée (cascade en Postgres, filtrage par
  existence en mémoire), r1 intacte.
- Postgres seul — `VoteStore — Postgres : cycle de vie lié aux comptes` › `fait disparaître les
votes d’un compte supprimé, sans toucher à ceux des autres` (`DELETE` de la ligne `users`).

**Routes** — `server/feedback/votes-routes.spec.ts` (`app.request()`, `buildTestApp`, sessions
réelles ; aucun nom de `describe` ne contient « Postgres », tout tourne en `test:server:quick`) :

- `rend des compteurs à zéro à un visiteur, sans réponse partageable par un cache` — 200
  `application/json`, `{ up: 0, down: 0, mine: null }`, `cache-control: no-store`.
- `rend à un visiteur les compteurs de tous les votes, sans vote personnel` — Ana +1, Bob -1 →
  `{ up: 1, down: 1, mine: null }`.
- `rend à chaque personne connectée les compteurs et son propre vote` — `mine` 1 pour Ana, -1 pour
  Bob ; `no-store`.
- `refuse 404 les compteurs d’une recette inconnue` — problem+json `{ type: 'about:blank', status: 404 }`.
- `enregistre un pouce levé et rend les compteurs à jour` — `PUT { value: 1 }` → 200 `{ 1, 0, 1 }`.
- `change le vote quand la personne baisse le pouce après l’avoir levé` — 200 `{ 0, 1, -1 }`.
- `garde un seul vote quand le même pouce est envoyé deux fois` — 200 `{ 1, 0, 1 }`.
- `retire le vote par DELETE et rend les compteurs à jour` — Ana et Bob +1, Ana `DELETE` → 200
  `{ up: 1, down: 0, mine: null }`.
- `répond 200 au retrait d’un vote absent, compteurs inchangés`.
- `refuse 401 un PUT|DELETE sans session, sans rien changer` (`it.each`) — problem 401, puis
  lecture publique toujours `{ 1, 0, null }`.
- `refuse 404 un PUT|DELETE sur une recette inconnue` (`it.each`).
- `refuse 400 un vote valant zéro|deux|un décimal|une chaîne|null|aucune valeur, sans rien
enregistrer` (`it.each`, 6 cas) — problem 400, `mine` toujours `null`.
- `répond 429 avec Retry-After au-delà de 30 votes par minute et par IP, PUT et DELETE confondus`
  — `Clock` figée à hh:mm:30 ; 15 `PUT` + 15 `DELETE` alternés → 30 × 200, le 31ᵉ → problem 429,
  `retry-after: 30` ; une autre IP passe. Discrimine un budget porté par `writeLimit` (60) ou
  limité au seul `PUT`.
- `ne limite pas la lecture des compteurs` — 40 `GET` → tous 200.

**Migrations** — `server/db/migrations.spec.ts` (ajouts au `describe('migrations')` existant) :

- `créent les tables des votes et des commentaires depuis zéro : colonnes, clés, liens en cascade
et index` — colonnes exactes (`value smallint NOT NULL`, `created_at` défaut `now()`, `updated_at`
  nullable…), PK `(user_id, recipe_id)` et `(id)`, quatre FK `CASCADE`, index
  `recipe_comments_author_id_idx`, `recipe_comments_page_idx`
  (`(recipe_id, created_at DESC, id DESC)`, `NULLS LAST` toléré), `recipe_votes_recipe_id_idx`.
- `horodatent les commentaires à la milliseconde, comme une date JavaScript` —
  `datetime_precision` = 3 sur `created_at` et `updated_at`.
- `contraintes des votes et des commentaires` : `acceptent un vote valant 1|-1` ;
  `refusent un vote valant 0|2` (`recipe_votes_value_check`) ; `refusent un second vote de la même
personne sur la même recette` (`recipe_votes_user_id_recipe_id_pk`) ; `acceptent un avis d’un
caractère|une suggestion de 500 caractères accentués` (`char_length` compte les points de code) ;
  `refusent un commentaire avec un type inconnu|un texte vide|un texte de 501 caractères`
  (`recipe_comments_kind_check` / `recipe_comments_body_check`).
- `effacent les votes et les commentaires avec leur recette ou avec leur auteur, sans toucher aux
autres` — suppression de la recette de Bob puis du compte d’Ana : reste le vote et le commentaire
  de Bob sur la recette de démonstration.
- `gardent comptes, recettes, favoris et envois du schéma déployé (0000 → 0006), votes et
commentaires vides`.

Chaque test qui insère commence par asserter la présence des deux tables : sans la migration, il
tombe sur une assertion et non sur une erreur SQL.

**Modèle partagé** — `src/app/core/models/recipe-vote.model.spec.ts` (plan § 2, `+ .spec.ts`) :
`VoteTallySchema` accepte trois décomptes valides et refuse un compteur négatif, décimal ou en
chaîne, un `mine` à 0 et un `mine` absent. `CastVoteSchema` est couvert par les 400 des routes.

**Sweeps** :

- Liste des migrations : `migrations.spec.ts` ne fige ni le nombre ni les tags des migrations
  (`arrayContaining` / `toContain`, `migrationsUpTo` par tag) ; « ne changent rien à une seconde
  application » compare avant/après et reste valable avec deux tables de plus. Aucune adaptation.
- `AppDeps.votes` (requis) : `grep "createApp("` hors `app.ts` → trois sites qui assemblent
  l’application à la main : `server/testing/test-app.ts` (code de test listé au plan, à faire au
  GREEN), `server/testing/auth-spec-harness.ts` et `server/account/account-deletion.spec.ts`.
- CORS `PATCH` : placé en tranche 4 par le plan (`### Tranches`), pas couvert ici.
- Aucun test existant n’encode un état que la tranche change : aucune table, route ni budget
  existant ne bouge.

Adaptation mécanique : `server/testing/auth-spec-harness.ts`, `server/account/account-deletion.spec.ts`
— 2 sites `createApp({ … })` reçoivent `votes: createInMemoryVoteStore(<store du site>)` (+ 1 import
chacun), aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée. Le câblage
d’effacement (`ErasurePorts`) reste en tranche 5.

**Sonde réaliste (jetable, retirée)** — schéma des deux tables du § 3, `pnpm run db:generate`
(→ `0007_previous_northstar.sql`, conforme au contrat SQL du § 3 : deux `CREATE TABLE`, CHECK, PK
`recipe_votes_user_id_recipe_id_pk`, quatre FK `ON DELETE cascade`, trois `CREATE INDEX`, aucun
`ALTER`/`DROP` d’existant, `timestamp (3) with time zone` ; index de page généré en
`"created_at" DESC NULLS LAST, "id" DESC NULLS LAST`), modèle Zod, `VoteStore` mémoire + Drizzle
(agrégat `count(*) FILTER`, `INSERT … SELECT … ON CONFLICT DO UPDATE`), sous-routeur des trois
routes, `AppDeps.votes`, `test-app.ts`, `compose.ts`. Résultat : les 78 tests des trois fichiers
serveur et les 8 du modèle verts, `test:server` complet 1261 / 1261, `typecheck` et `lint` verts.
Deux mutants tués : budget `write` 60 au lieu de `vote` 30 (le 429 tombe) ; mémoire sans filtrage
par existence (« oublie les votes d’une recette supprimée » tombe). Restauration fichier par
fichier (`schema.ts`, `app.ts`, `test-app.ts`, `compose.ts`, `meta/_journal.json` et snapshots
recopiés depuis une sauvegarde, `0007_*.sql` et `meta/0007_snapshot.json` supprimés).

**Preuve RED** :

- Prise le 2026-11-11 12:41, après `pnpm run ng cache clean`, avec un scaffold **inerte** posé le
  temps de la preuve puis retiré : `VoteStore` + `createInMemoryVoteStore` et
  `createDrizzleVoteStore` qui rendent toujours `{ up: 0, down: 0, mine: null }` et `cast` →
  `false`, `VoteTallySchema = z.unknown()`, `AppDeps.votes` câblé dans `test-app.ts` et
  `compose.ts` ; ni route, ni table, ni migration.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` verts.
- `pnpm run test:server` : **51 failed / 1261 total** (3 fichiers en échec, 40 verts) —
  `vote-store.spec` 19, `votes-routes.spec` 18, `migrations.spec` 14. Nature : uniquement des
  `AssertionError` (`expected false to be true`, `expected { status: 404 … } to deeply equal
{ status: 200 … }`, `expected [ 'accounts', … ] to deeply equal ArrayContaining […]`, colonnes
  `[]`) ; aucune erreur de harnais, d’import ou SQL. Les 1203 tests existants restent verts,
  dont les dix suites qui passent par les deux harnais adaptés.
- `pnpm run test` (front) : **5 failed / 1674 total** — les cinq refus de `VoteTallySchema`.
- Verts par construction (7) : « compte zéro pouce » et « refuse un vote sur une recette inconnue »
  (mémoire + Postgres, l’inertie rend zéro et `false`) ; les trois 404 de route (sans route,
  `app.notFound` répond déjà 404 problem+json) ; ils tuent au GREEN un store ou une route qui
  ignorerait l’existence de la recette. Côté front, les trois acceptations du schéma inerte.
- Sans scaffold (état rendu) : `pnpm run typecheck` échoue uniquement sur `TS2307`
  (`./feedback/vote-store.js`, `./db/drizzle-vote-store.js`, `./recipe-vote.model`) et `TS2353`
  (`votes` absent d’`AppDeps`) ; `pnpm run lint` : 117 erreurs `no-unsafe-*` en cascade sur les
  quatre fichiers qui importent ces modules ; `format:check` vert ; `test:server` :
  32 failed / 909 total, `vote-store.spec` et les dix suites des harnais adaptés n’étant pas
  collectées (module introuvable).

Scaffold dû au GREEN :

- `src/app/core/models/recipe-vote.model.ts` : `VoteValueSchema`, `VoteValue`, `CastVoteSchema`,
  `VoteTallySchema`, `VoteTally`.
- `server/feedback/vote-store.ts` : `VoteStore` (`tally(recipeId, voter: UserId | null):
Promise<VoteTally>`, `cast(userId, recipeId, value): Promise<boolean>`, `retract(userId,
recipeId): Promise<void>`, `clear(userId): Promise<void>`) et `createInMemoryVoteStore(recipes:
RecipeStore)`.
- `server/db/drizzle-vote-store.ts` : `createDrizzleVoteStore(db: AppDatabase): VoteStore`.
- `AppDeps.votes: VoteStore` ; `server/testing/test-app.ts` (`votes: createInMemoryVoteStore(store)`),
  `server/compose.ts`.
- `schema.ts` (deux tables) + `pnpm db:generate` → `0007_*.sql`, `meta/0007_snapshot.json`,
  `meta/_journal.json`.
- `feedbackRoutes` (trois routes votes, budget `vote` 30/min, `cache-control: no-store` sur le
  `GET`), monté avant `app.notFound`.
- Point d’attention pour la tranche 3 : drizzle-kit génère l’index de page en `DESC NULLS LAST`.
  Un `ORDER BY created_at DESC, id DESC` (nulls en tête par défaut) ne correspond pas à cet ordre
  d’index ; la requête keyset devra trier en `NULLS LAST`, ou l’index être déclaré
  `.desc().nullsFirst()`, pour éviter un tri. Vérifié par `EXPLAIN` sur PGlite : `ORDER BY
created_at DESC, id DESC` ajoute un nœud `Sort` au-dessus de l’`Index Only Scan` ; en
  `DESC NULLS LAST`, le parcours d’index suffit.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 12:41, 51 failed / 1261 total côté serveur et 5 failed / 1674 total côté front — assertions comportementales, scaffold inerte posé ; typecheck, lint et format verts).

### Tranche 2 — pouces dans la fiche

Aide partagée — `src/app/features/recipe-feedback/testing/feedback-http.ts` : matchers
`readVotes(id)`, `castVote(id)`, `retractVote(id)`, prédicat `isVotesRead`, builder `aTally()`
(défauts validés par `VoteTallySchema`), `answerVotes(httpMock, tally)` (répond à toute lecture de
compteurs en vol, sans en exiger une).

**Domaine pur** — `domain/vote-tally.spec.ts` (17) :

- `nextVote` › `rend $next quand le vote est $mine et que le pouce $clicked est cliqué` (`it.each`,
  6 cas) — même pouce → `null`, sinon le pouce cliqué.
- `withVote` › `recompte 4 pouces levés et 2 baissés quand le vote passe de $mine à $next`
  (`it.each`, les 9 transitions `mine × next`) — `toEqual({ up, down, mine: next })` exact.
- `withVote` › `ne descend jamais sous zéro quand le vote $mine n’est pas compté` (2 cas) — décompte
  incohérent `{ 0, 0, mine }` : `{ 0, 0, null }` et `{ 1, 0, 1 }`.

**Gateway** — `infra/http-votes.gateway.spec.ts` (9, `HttpTestingController`, `verify()`) :

- `renvoie les compteurs servis pour la recette` — `GET /api/recipes/tatin/votes`.
- `rejette des compteurs qui ne respectent pas le schéma` — `up: '3'` → `ZodError`.
- `envoie le pouce 1|-1 et renvoie les compteurs à jour` (`it.each`) — `PUT …/vote`, corps
  `{ value }`.
- `retire le vote et renvoie les compteurs à jour` — `DELETE …/vote`.
- `rejette des compteurs à jour qui ne respectent pas le schéma` — `mine: 0` → `ZodError`.
- `encode l’identifiant de la recette dans l’adresse pour la lecture|le vote|le retrait`
  (`it.each`) — `../r 1` → `..%2Fr%201`.

**UI** — `ui/recipe-feedback.spec.ts` (25 ; hôte `<app-recipe-feedback [recipe]="recipe()" />` à
signal source, vrai `Router` sur `/compte/favoris`, `SessionStore` réel via `HttpAuthGateway`,
`VotesGateway` → `HttpVotesGateway`, `NotificationStore` réel). Pouces lus par nom accessible
`/^(J’aime|Je n’aime pas) \d+$/`, état résumé `[{ name, pressed }]` dans l’ordre J’aime puis Je n’aime
pas :

- Compteurs : `place les pouces dans une section nommée par son titre de niveau 3` (région nommée
  par le `h3`, deux pouces dedans) ; `ne lit les compteurs qu’une fois le lecteur connu, en une seule
requête` (aucune lecture avant la session, une seule après) ; `affiche à un visiteur les compteurs
servis, sans pouce enfoncé` (noms exacts `J’aime 12`, `Je n’aime pas 3`, `aria-pressed="false"`) ;
  `enfonce et remplit le pouce du vote du membre (1|-1|null)` (`it.each` : `aria-pressed` et icônes
  `thumbs-up(-fill)` / `thumbs-down(-fill)`).
- Vote d’un membre : `lève le pouce aussitôt, avant la réponse du serveur, sans rien annoncer
encore` (`PUT { value: 1 }` en vol → `J’aime 5` enfoncé, icône Fill, région de statut vide) ;
  `adopte les compteurs servis et annonce le vote une fois acquitté` (réponse `{ 9, 1, 1 }` →
  `J’aime 9`, statut « Vous aimez cette recette. », aucun toast) ; `retire le vote par un clic sur le
pouce déjà levé` (`DELETE`, aucun `PUT`, statut « Vote retiré. ») ; `change le vote par un clic sur
l’autre pouce` (`PUT { value: -1 }`, aucun `DELETE`, `J’aime 4` / `Je n’aime pas 3` enfoncé, statut
  « Vous n’aimez pas cette recette. ») ; `vote au clavier : Tab mène aux pouces, Espace baisse le
pouce` ; `revient au vote d’avant et notifie l’échec sur $label` (`it.each` sur `WRITE_FAILURES`
  sans 401 : 403, 429 avec et sans `Retry-After`, 500, 503, panne réseau → état initial restauré,
  toast `failureNotice` exact, statut vide).
- Clics rapprochés : `ignore les clics sur un pouce tant que le vote précédent est en vol` (un seul
  `PUT`, aucune autre écriture, état du premier clic) ; `accepte un nouveau vote une fois le
précédent acquitté` (`DELETE` suivant) ; `accepte un nouveau vote après un échec` (`PUT { value:
-1 }` après un 500) ; `ignore la réponse d’un vote arrivée après l’ouverture d’une autre recette`
  (réponse de « gratin » arrivée sur « soupe » : compteurs de « soupe » intacts).
- Visiteur : `invite un visiteur à se connecter sans envoyer de vote ni changer les compteurs`
  (« Connectez-vous pour voter. » absent avant, présent après ; aucune écriture, aucun toast,
  compteurs inchangés) ; `mène à la connexion avec le retour vers la page d’origine` (lien « Se
  connecter » `href="/connexion?returnUrl=%2Fcompte%2Ffavoris"`, le clic y navigue).
- Accessibilité : `ne présente aucune violation WCAG 2.2 AA détectable par axe pour un membre au
pouce levé|un visiteur invité à se connecter` (`it.each`, contraste coupé en jsdom).

**Fiche** — `recipe-detail-modal.spec.ts` (+1) : `RecipeDetailModalComponent — pouces de la recette`
› `affiche dans la fiche les compteurs servis et le pouce du membre` (`J’aime 3` enfoncé, `Je n’aime
pas 1` non enfoncé).

**Sweep états seedés** : la fiche ouverte émet désormais `GET /api/recipes/:id/votes`, et une
requête en vol retient la stabilité. Toute suite qui ouvre la fiche puis attend `whenStable` est
impactée sans nommer aucun symbole du diff : `recipe-detail-modal.spec.ts` (`openDetailOf`, 15 tests existants)
et `app-icons.spec.ts` via `openAccountApp` (3 tests : fiche ouverte depuis la bannière). Preuve
par la sonde : sans les deux adaptations ci-dessous, ces 18 tests existants (et le nouveau) tombent
en `Test timed out in 5000ms`. `my-recipes-page.spec.ts` › `ouvre le détail…` n’attend pas la
stabilité après l’ouverture : vert sans adaptation. `catalog-page.spec.ts` ne rend pas la fiche.

Adaptation mécanique : `recipe-detail-modal.spec.ts` — `openDetailOf` reçoit un 4ᵉ paramètre
`tally` (défaut `aTally()`), le provider `VotesGateway → HttpVotesGateway` et un `answerVotes`
avant `whenStable` ; `features/account/testing/account-app.harness.ts` — `answerBackground` répond
`aTally()` aux lectures de compteurs en vol ; 2 fichiers, 3 sites, aucune valeur attendue modifiée,
aucune assertion ajoutée ni retirée dans les tests existants (seul ajout : le nouveau test ci-dessus).
Les deux réponses sont tolérantes (`match`) : les suites restent vertes avant comme après le GREEN.

**Sonde réaliste (jetable, retirée)** — `VotesGateway`, `HttpVotesGateway`, `vote-tally.ts`,
`RecipeVotesFacade` (rxResource conditionné à la session + `linkedSignal`, garde d’écriture en vol,
réponse périmée ignorée), `RecipeFeedback`, quatre icônes + `pnpm run icons:build`, `app.config.ts`,
balise dans `recipe-detail-modal.ts`. Résultat : `pnpm run test` 1726 passed / 1726 total,
`typecheck`, `lint`, `format:check` et `icons:check` verts. Huit mutants de la facade tous tués :
garde en vol retirée (« ignore les clics » tombe), pas de retour arrière (6 échecs), réponse
périmée adoptée, visiteur qui écrit, lecture avant la session (« ne lit … qu’une fois » et la suite
tombent), garde jamais libérée (2), compteurs optimistes gardés, statut annoncé avant la réponse
(7). Restauration fichier par fichier : cinq fichiers de la sonde supprimés ; `app.config.ts`,
`recipe-detail-modal.ts`, `icons.manifest.json`, `icon-sprite.generated.ts` et
`public/icons/sprite.0f54427efb82.svg` recopiés depuis la sauvegarde, `sprite.78fea959047c.svg`
supprimé.

**Preuve RED** :

- Prise le 2026-11-11 13:18, après `pnpm run ng cache clean`, avec un scaffold **inerte** posé le
  temps de la preuve puis retiré : port `VotesGateway`, `HttpVotesGateway` dont les observables ne
  répondent jamais (aucune requête), `nextVote` / `withVote` faux (pouce inversé, compteurs
  permutés), composant `RecipeFeedback` vide avec son `input` `recipe` ; ni facade, ni icônes, ni
  branchement dans la fiche.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` verts.
- `pnpm run test` : **51 failed / 1726 total** (4 fichiers en échec, 67 verts) — `vote-tally.spec`
  16 (`AssertionError`), `http-votes.gateway.spec` 9 et `recipe-feedback.spec` 25 (requête attendue
  absente : `Expected one matching request … found none`), `recipe-detail-modal.spec` 1
  (`TestingLibraryElementError`, bouton `J’aime 3` absent). Aucun timeout, aucune erreur d’import,
  de DI ou de harnais, aucun rejet non géré. Les 1674 tests existants restent verts.
- Vert par construction (1) : `ne descend jamais sous zéro … (1 → null)`, l’inertie rendant
  `{ 0, 0, null }` ; il tue au GREEN un `withVote` qui soustrait sans plancher.
- Sans scaffold (état rendu) : `pnpm run typecheck` échoue uniquement sur 7 `TS2307` (`./vote-tally`,
  `./http-votes.gateway`, `./recipe-feedback`, `../domain/votes.gateway`,
  `../infra/http-votes.gateway`, et les deux mêmes depuis `recipe-detail-modal.spec.ts`) ;
  `pnpm run lint` : 35 erreurs `no-unsafe-*` en cascade sur ces quatre specs ; `format:check` vert.
- Serveur non touché par la tranche : `test:server` non rejoué.

Scaffold dû au GREEN :

- `features/recipe-feedback/domain/votes.gateway.ts` : `abstract class VotesGateway` (`tally`,
  `cast(recipeId, value)`, `retract` → `Observable<VoteTally>`).
- `features/recipe-feedback/infra/http-votes.gateway.ts` : `HttpVotesGateway` injectable (fourni
  explicitement par le spec), `VoteTallySchema.parse`, `encodeURIComponent`.
- `features/recipe-feedback/domain/vote-tally.ts` : `nextVote(mine, clicked)`, `withVote(tally, next)`.
- `features/recipe-feedback/ui/recipe-feedback.ts` : `RecipeFeedback`, sélecteur
  `app-recipe-feedback`, `input.required<Recipe>()` nommé `recipe` ; `RecipeVotesFacade`,
  `VoteButtons`.
- `app.config.ts` (`VotesGateway → HttpVotesGateway`), balise dans `recipe-detail-modal.ts`, quatre
  icônes `thumbs-up(-fill)`, `thumbs-down(-fill)` + `pnpm icons:build`.
- Piège mesuré par la sonde : Angular retire les nœuds texte faits d’espaces seuls, et le calcul du
  nom accessible en jsdom ne garde pas d’espace entre deux `span`. `<span class="sr-only">J’aime</span>
<span>{{ up }}</span>` donne le nom « J’aime12 ». Le compteur en nœud texte direct,
  `<span class="sr-only">J’aime</span> {{ up }}`, donne « J’aime 12 », comme dans un navigateur.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 13:18, 51 failed / 1726 total — assertions comportementales et requêtes attendues absentes, scaffold inerte posé ; typecheck, lint et format verts).

### Tranche 3 — lire les commentaires

Aides partagées :

- `server/testing/comment-builder.ts` (créé, plan § 2) : `aCommentInput()`, défauts validés par
  `CreateCommentSchema`.
- `features/recipe-feedback/testing/feedback-http.ts` (étendu) : `commentsReadOf(req)` (recette telle
  qu’écrite dans l’adresse, `cursor`, `limit`, lus sur `urlWithParams`, indifférent à la façon de
  poser la requête), `readComments(id, cursor = null)`, `isCommentsRead`, builders `aComment()` /
  `aCommentPage()` (validés par `RecipeCommentSchema` / `CommentPageSchema`), `answerComments(httpMock,
page)` tolérant comme `answerVotes`.

Contrat de port retenu (le plan laissait la forme ouverte) : `CommentStore.page(recipeId, { after:
CommentCursor | null, limit })` → `{ items: readonly StoredComment[], next: CommentCursor | null }`,
`next` = position `{ createdAt, id }` du dernier commentaire rendu, `null` sans suite ; la route
l’encode. `create(recipeId, author: CommentAuthor = { id: UserId, name }, input: CreateCommentInput,
at: Date)` → `StoredComment | null`. `CommentAuthor` est découplé de `Viewer.name` (tranche 4).

**Curseur** — `server/feedback/comment-cursor.spec.ts` (16) :

- `relit exactement la position qu’il désigne ($id)` (`it.each`, 3 : UUID, identifiant `>>>???~~~`
  qui produit `+`/`/` en base64 classique, identifiant de 128 caractères).
- `produit un jeton utilisable tel quel dans une adresse` — `^[A-Za-z0-9_-]+$`.
- `lit un jeton base64url du JSON de la position`.
- `refuse $label` (`it.each`, 11) — hors base64url, pas du JSON, JSON tableau, `null`, sans date, sans
  identifiant, date « hier », identifiant vide, de 129 caractères, numérique, jeton vide → `null`.

**Contrat de port** — `server/comment-store.spec.ts`, `describe.each` mémoire + Postgres (PGlite
migré, recettes de démonstration, trois comptes), comme `vote-store.spec.ts` (11 × 2) :

- `ne rend aucun commentaire, ni suite, pour une recette sans commentaire`.
- `rend le commentaire créé avec son auteur, son type, son texte et sa date` — `create` rend
  `{ id, recipeId, authorId, authorName: 'Ana', kind: 'suggestion', body, createdAt:
'2026-11-11T10:00:00.000Z', updatedAt: null }` (horodatage fourni par l’appelant), relu à
  l’identique par `page`.
- `refuse un commentaire sur une recette inconnue, sans rien enregistrer` — `null`.
- `classe les commentaires du plus récent au plus ancien` (créés dans le désordre).
- `départage par identifiant décroissant les commentaires publiés au même instant`.
- `ne rend que les commentaires de la recette demandée`.
- `coupe la page à la limite et désigne par le curseur le dernier commentaire rendu`.
- `ne rend pas de curseur quand la page contient exactement les derniers commentaires` — lecture
  `limit + 1` (aucun curseur vers une page vide).
- `reprend après le curseur, sans doublon ni trou, même à horodatage égal` — 6 commentaires dont
  trois puis deux au même instant, pages de 2 : `[2, 2, 2]`, concaténation = lecture d’un bloc.
- `rend une page vide, sans curseur, après le plus ancien commentaire`.
- `oublie les commentaires d’une recette supprimée, sans toucher à ceux des autres`.

Postgres seul — `CommentStore — Postgres : lecture jointe aux comptes` (fixture qui insère
directement dans `recipe_comments`) :

- `affiche le nom courant de l’auteur après un renommage` — `UPDATE users` → `Ana Martin`.
- `lit une page et les noms de tous ses auteurs en une seule requête` — neuf commentaires de trois
  auteurs, `logger.logQuery` de Drizzle : **une** requête pour la page de 5 (garde anti N+1).
- `pagine sans saut ni doublon des commentaires horodatés par la base` — trois lignes insérées en un
  `INSERT` sans `created_at` (même `now()` de transaction) : `c-c`, `c-b` puis `c-a`, sans curseur
  final.
- `fait disparaître les commentaires d’un compte supprimé, sans toucher à ceux des autres`.

**Route** — `server/feedback/comments-routes.spec.ts` (27 ; `app.request()`, `buildTestApp({ store,
comments })`, trois sessions réelles, commentaires amorcés par `CommentStore.create` ; aucun
`describe` ne contient « Postgres ») :

- Lecture publique : `rend une page vide à un visiteur, sans réponse partageable par un cache` (200
  `{ items: [], nextCursor: null }`, `no-store`) ; `rend à un visiteur chaque commentaire avec le nom
de son auteur, son type, son texte et sa date, sans aucun droit` (vue exacte `{ id, kind, body,
authorName, createdAt, editedAt: null, canEdit: false, canDelete: false }`, plus récent d’abord) ;
  `ne livre ni l’identifiant ni l’e-mail de l’auteur` (texte brut sans `userId`, e-mail ni
  `authorId`) ; `pose no-store sur la page lue par une personne connectée` ; `refuse 404 les
commentaires d’une recette inconnue` ; `ne limite pas la lecture des commentaires` (70 `GET` → 200 ;
  discrimine un `writeLimit` de 60).
- Droits : `annonce à $reader ses droits sur un commentaire` (`it.each`, recette de Cléo, commentaire
  d’Ana : visiteur `false/false`, auteur `true/true`, propriétaire `false/true`, tiers `false/false`) ;
  `ne laisse sur une recette de démonstration que l’auteur agir sur son commentaire`.
- Pagination : `rend les 10 plus récents par défaut, puis la suite au curseur, sans curseur à la fin`
  (12 commentaires) ; `parcourt toutes les pages sans doublon ni trou, même à horodatage égal` (7
  commentaires, trois par minute, `limit=3` → `[3, 3, 1]`) ; `rend jusqu’à 50 commentaires par page`
  (52 amorcés) ; `rend un seul commentaire par page à la limite basse` ; `refuse 400 une limite
$label` (`it.each`, 5 : 0, 51, -1, 2.5, « dix ») ; `refuse 400 un curseur $label` (`it.each`, 7 :
  hors base64url, pas du JSON, sans date, date invalide, identifiant vide, vide, > 200 caractères).

**Modèle partagé** — `src/app/core/models/recipe-comment.model.spec.ts` (19) : `RecipeCommentSchema`
accepte deux commentaires, **retire `authorId` et `email`**, refuse type inconnu, date invalide,
`editedAt` / droit / auteur absents ; `CommentPageSchema` accepte une page avec et sans curseur,
refuse un curseur non déclaré ; `CommentPageQuerySchema` : `{}` → `{ limit: 10 }`, `'1'` / `'50'`
convertis, refuse 0, 51, 2.5, curseur vide et de 201 caractères. `CreateCommentSchema` /
`CommentBodySchema` restent à tester en tranche 4 (écriture).

**Domaine pur** — `domain/relative-time.spec.ts` (19) : `relativeTime` (`it.each`, 16 : futur, 0 s,
59 s → « à l’instant » ; 60 s, 59 min 59 s, 1 h, 23 h 59, 24 h et 47 h → « hier », 6 j 23 h, 7 j →
« la semaine dernière », 34 j, 35 j → « le mois dernier », 100 j → « il y a 3 mois », 365 j →
« l’année dernière », 800 j) — chaque seuil du plan et `numeric: 'auto'` ; les valeurs choisies ne
dépendent pas de la longueur retenue pour un mois. `exactDateTime` (`it.each`, 3) : heure de Paris
en hiver, en été, et passage d’année (« 1 janvier 2027 à 00:30 »).
`comment-row.ts` n’a pas de spec dédié : libellés de type, date relative et date exacte sont
assertés au rendu (ci-dessous), la forme du view-model reste libre pour le specialist.

**Gateway** — `infra/http-comments.gateway.spec.ts` (5, `verify()`) : `demande la première page de
10 commentaires et la renvoie` (`GET …/tatin/comments`, `limit=10`, sans `cursor`) ; `demande la page
suivante au curseur reçu` ; `encode l’identifiant de la recette dans l’adresse` (`..%2Fr%201`) ;
`rejette une page qui ne respecte pas le schéma` (`ZodError`) ; `ne garde d’un commentaire reçu que
les champs du contrat public`.

**UI** — `ui/recipe-feedback.spec.ts` (+18, même hôte, `CommentsGateway → HttpCommentsGateway`,
`Clock` figée au 2026-11-11 12:00 UTC ; commentaires lus par rôle `article`, date par `<time>`) :

- Lecture : `affiche chaque commentaire avec son auteur, son type, son texte et sa date, la date
exacte au survol` (« Bob », « Suggestion de modification », texte, `<time datetime=…
title="11 novembre 2026 à 11:00">il y a 2 heures</time>` ; « Avis », « hier ») ; `ne lit les
commentaires qu’une fois le lecteur connu, en une seule requête` ; `invite à laisser le premier avis
quand la recette n’a aucun commentaire` (texte du plan § 6, aucun `article`, pas de « Voir plus ») ;
  `affiche le HTML d’un commentaire comme du texte, sans l’interpréter` (`<img … onerror>` +
  `<b>` : texte littéral, aucun `img` ni `b` dans l’article) ; `montre les commentaires à un visiteur
et le mène à la connexion pour commenter` (lien « Se connecter pour commenter »
  `/connexion?returnUrl=%2Fcompte%2Ffavoris`, le clic y navigue) ; `ne propose pas à un membre de se
connecter pour commenter`.
- « Voir plus » : `ajoute les pages suivantes à la suite, puis retire le bouton en fin de liste` (10 +
  10 + 2, requêtes aux curseurs `suite-1` puis `suite-2`) ; `demande la page suivante au curseur
reçu, 10 commentaires à la fois` ; `porte le focus sur le premier commentaire ajouté` ; `ne charge
qu’une page pour un double clic sur « Voir plus »` ; `notifie l’échec de « Voir plus », garde la
liste et permet de réessayer` (500 → toast `failureNotice` exact) ; `ignore une page arrivée après
l’ouverture d’une autre recette`.
- Échec de lecture : `annonce l’échec sur une erreur serveur|une panne réseau, sans notification, et
propose de réessayer` (`it.each` : « Les commentaires n’ont pas pu être chargés. », bouton
  « Réessayer », ni état vide ni toast) ; `recharge les commentaires par « Réessayer »`.
- Accessibilité : `ne présente aucune violation WCAG 2.2 AA détectable par axe pour une liste à
compléter par « Voir plus »|un visiteur devant une liste vide|un échec de lecture` (`it.each`,
  contraste coupé en jsdom).

**Sweeps** :

- `AppDeps.comments` (requis) : `grep "createApp("` hors `app.ts` → `server/testing/test-app.ts` (code
  de test listé au plan, à faire au GREEN), `server/testing/auth-spec-harness.ts`,
  `server/account/account-deletion.spec.ts`, `server/compose.ts` (GREEN).
- États seedés : la fiche ouverte émettra aussi `GET /api/recipes/:id/comments`, qui retient la
  stabilité. Sont impactées sans nommer un symbole du diff les suites qui ouvrent la fiche puis
  attendent `whenStable` : `recipe-feedback.spec.ts` (`openFiche` + le test « ignore la réponse d’un
  vote… » qui ouvre « soupe »), `recipe-detail-modal.spec.ts` (`openDetailOf`), `app-icons.spec.ts`
  via `account-app.harness.ts`. Preuve par la sonde : sans les adaptations ci-dessous, **43 tests
  existants** de ces trois fichiers tombent en `Test timed out in 5000ms`.
  `my-recipes-page.spec.ts` reste vert (n’attend pas la stabilité après l’ouverture).
- Aucun test existant n’encode un contrat que la tranche change : aucune route, table, budget ni
  libellé existant ne bouge (la région « Avis des lecteurs » et les pouces sont inchangés).

Adaptation mécanique : `server/testing/auth-spec-harness.ts`, `server/account/account-deletion.spec.ts`
— 2 sites `createApp({ … })` reçoivent `comments: createInMemoryCommentStore(<store du site>)` (+ 1
import chacun) ; `recipe-feedback.spec.ts` — provider `CommentsGateway → HttpCommentsGateway`,
`Clock` figée, type `Match` élargi au prédicat d’`expectOne`, `answerComments` dans `openFiche` et
après l’ouverture de « soupe » ; `recipe-detail-modal.spec.ts` — provider `CommentsGateway` +
`answerComments` après `answerVotes` dans `openDetailOf` ; `account-app.harness.ts` —
`answerBackground` répond `aCommentPage()` aux lectures de commentaires en vol. 5 fichiers, 9 sites,
aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée dans les tests existants
(`recipe-feedback.spec.ts` : 46 `expect(` dans les tests de la tranche 2 avant comme après). Les
réponses sont tolérantes (`match`) : les suites restent vertes avant comme après le GREEN.

**Sonde réaliste (jetable, retirée)** — modèle Zod complet, `comment-cursor.ts` (base64url + Zod),
`CommentStore` mémoire (filtrage par existence, tri `createdAt DESC, id DESC`, `limit + 1`) et Drizzle
(`innerJoin(users)`, keyset `(created_at, id) < ($t, $id)`, `INSERT … SELECT … FROM recipes`),
`toCommentView`, route `GET` (`CommentPageQuerySchema`, 400 si curseur indécodable, 404, `no-store`),
`AppDeps.comments`, `test-app.ts`, `compose.ts` ; front `Clock`, `relative-time.ts`, port + gateway
HTTP, `RecipeCommentsFacade` (première page sur `rxResource` conditionné à la session, `linkedSignal`,
garde `loadMore`, réponse périmée ignorée), liste dans `RecipeFeedback`, `app.config.ts`. Résultat :
`pnpm run test` **1787 passed / 1787**, `pnpm run test:server` **1330 passed / 1330**, `typecheck` et
`lint` verts. Mutants tous tués — serveur : tri sans départage par id en Drizzle (3 échecs), curseur
rendu même sans suite (12), propriétaire ignoré pour `canDelete` (1), `<=` au lieu de `<` dans la
reprise au curseur (4), lecture N+1 des auteurs (1), `no-store` retiré + limite 100 (3) ; front :
réponse périmée de « Voir plus » adoptée, garde de chargement retirée, `Date.now()` au lieu de la
`Clock`, `[innerHTML]`, échec de « Voir plus » muet, focus non posé, lien de connexion montré au
membre (1 échec chacun). Restauration fichier par fichier : `app.ts`, `compose.ts`,
`feedback-routes.ts`, `test-app.ts`, `app.config.ts`, `recipe-feedback.ts` recopiés depuis la
sauvegarde ; dix fichiers de la sonde supprimés.

**Preuve RED** :

- Prise le 2026-11-11 14:16, après `pnpm run ng cache clean`, avec un scaffold **inerte** posé le
  temps de la preuve puis retiré : modèle aux schémas permissifs (`createdAt` en `z.string()`,
  `.loose()`, requête sans bornes), `encodeCursor` → `''` et `decodeCursor` → `null`, `CommentStore`
  mémoire et Drizzle dont `page` rend toujours `{ items: [], next: null }` et `create` un
  commentaire non enregistré, `AppDeps.comments` câblé dans `test-app.ts` et `compose.ts` ; `Clock`,
  `relativeTime` / `exactDateTime` → `''`, port `CommentsGateway`, `HttpCommentsGateway` qui ne
  répond jamais (aucune requête) ; ni route, ni facade, ni liste.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` verts.
- `pnpm run test:server` : **51 failed / 1330 total** (3 fichiers en échec, 43 verts) —
  `comment-store.spec` 20, `comments-routes.spec` 26, `comment-cursor.spec` 5. Nature : uniquement des
  `AssertionError` (`expected { status: 404 … } to deeply equal { status: 200 … }`, `expected [] to
deeply equal [ 'inerte', … ]`, `expected null to be 'no-store'`, `expected '' to match
/^[A-Za-z0-9_-]+$/`) ; aucune erreur d’import, SQL ni de harnais. Les 1261 tests existants restent
  verts, dont les dix suites des deux harnais adaptés.
- `pnpm run test` (front) : **49 failed / 1787 total** (4 fichiers en échec, 70 verts) — `relative-time.spec`
  19, `recipe-feedback.spec` 18, `recipe-comment.model.spec` 7 (`AssertionError`), `http-comments.gateway.spec`
  5 (requête attendue absente : `Expected one matching request … found none`). Aucun timeout, aucune
  erreur de DI ni de harnais. Les 1726 tests existants restent verts.
- Verts par construction (30) : côté serveur, les 11 refus du curseur (l’inertie rend `null`),
  « aucun commentaire », « pas de curseur quand la page contient exactement les derniers » et « page
  vide après le plus ancien » (mémoire + Postgres) et le 404 de route (`app.notFound` répond déjà) ;
  côté front, les 12 cas du modèle que les schémas permissifs satisfont (acceptations, type inconnu,
  champs absents). Ils tuent au GREEN un curseur trop laxiste, un store qui rend un curseur vers une
  page vide, une route qui ignorerait l’existence de la recette, un schéma qui perdrait un refus.
- Sans scaffold (état rendu) : `pnpm run typecheck` échoue uniquement sur `TS2307` (modules de la
  tranche introuvables : `recipe-comment.model`, `core/time/clock`, `comments.gateway`,
  `http-comments.gateway`, `relative-time`, `comment-cursor`, `comment-store`, `drizzle-comment-store`),
  `TS2353` (`comments` absent d’`AppDeps`, 3 sites) et 9 `TS7006` en cascade dans
  `comment-store.spec.ts` ; `pnpm run lint` : 287 erreurs `no-unsafe-*` en cascade sur les 13
  fichiers qui importent ces modules ; `format:check` vert ; `test:server` : 932 passed, 13 fichiers
  non collectés (module introuvable) ; `pnpm run test` : le bundle de test ne se construit pas
  (`Could not resolve`).

Scaffold dû au GREEN :

- `src/app/core/models/recipe-comment.model.ts` : `CommentKindSchema` / `CommentKind`,
  `CommentBodySchema`, `CreateCommentSchema` / `CreateCommentInput`, `RecipeCommentSchema` /
  `RecipeComment`, `CommentPageSchema` / `CommentPage`, `CommentPageQuerySchema` (plan § 3).
- `server/feedback/comment-cursor.ts` : `CommentCursor`, `encodeCursor`, `decodeCursor`.
- `server/feedback/comment-store.ts` : `CommentAuthor`, `StoredComment`, `CommentStore` (`page`,
  `create`, signatures ci-dessus), `createInMemoryCommentStore(recipes: RecipeStore)`.
- `server/db/drizzle-comment-store.ts` : `createDrizzleCommentStore(db: AppDatabase)`.
- `server/feedback/comment-view.ts` (`toCommentView`), route `GET /api/recipes/:id/comments` dans
  `feedbackRoutes`, `AppDeps.comments`, `server/testing/test-app.ts` (`comments:
createInMemoryCommentStore(store)`), `server/compose.ts`.
- `src/app/core/time/clock.ts` : interface et `InjectionToken` **tous deux nommés `Clock`**
  (précédent `BrowserLocation`), défaut `Date.now()`.
- `features/recipe-feedback/domain/relative-time.ts` (`relativeTime`, `exactDateTime`),
  `domain/comments.gateway.ts` (`abstract class CommentsGateway`, `page(recipeId, cursor: string |
null): Observable<CommentPage>`), `infra/http-comments.gateway.ts` (`HttpCommentsGateway`
  injectable, `limit=10`, `cursor` seulement s’il existe, `CommentPageSchema.parse`,
  `encodeURIComponent`).
- `RecipeCommentsFacade`, `CommentList`, `CommentItem`, lien « Se connecter pour commenter » dans
  `RecipeFeedback`, `app.config.ts` (`CommentsGateway → HttpCommentsGateway`).
- Piège mesuré par la sonde : la page de « Voir plus » arrive par une promesse hors `PendingTasks` ;
  les tests attendent donc l’affichage (`vi.waitFor` sur le nombre d’`article`) et non `whenStable`
  seul. Une facade qui passerait par une ressource suivie resterait compatible.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 14:16, 51 failed / 1330 total côté serveur et 49 failed / 1787 total côté front — assertions comportementales et requêtes attendues absentes, scaffold inerte posé ; typecheck, lint et format verts).

### Tranche 4 — écrire, modifier, supprimer

Aides partagées :

- `server/testing/comment-builder.ts` (étendu) : `aStoredComment()`, défauts validés par
  `StoredCommentSchema`.
- `features/recipe-feedback/testing/feedback-http.ts` (étendu) : matchers `publishComment(recipeId)`
  (`POST /api/recipes/:id/comments`), `editComment(id)` (`PATCH /api/comments/:id`),
  `deleteComment(id)` (`DELETE /api/comments/:id`).

Contrat de port retenu : `CommentStore.getById(id)` → `StoredComment | null` (nom d’auteur joint ;
`null` pour une recette supprimée) ; `update(id, patch: UpdateCommentInput, at: Date)` →
`StoredComment | null` (`updatedAt` = `at`, `createdAt` inchangé) ; `remove(id)` → `boolean`.
`decideCommentAction(comment: StoredComment | null, recipeOwnerId: UserId | null, viewer, action)`
→ `{ kind: 'allowed' | 'forbidden' | 'not-found' }`. Front : `CommentsGateway.create(recipeId,
input)`, `update(commentId, input)` → `Observable<RecipeComment>`, `remove(commentId)` →
`Observable<void>`.

**Décision pure** — `server/feedback/comment-authorization.spec.ts` (13) :

- `$action par $viewer sur une recette $recipe : $expected` (`it.each`, 11) — édition : seule
  l’autrice (recette de Cléo, de démonstration ou d’Ana) ; la propriétaire et un tiers `forbidden`.
  Suppression : autrice et propriétaire `allowed`, tiers `forbidden`, recette de démonstration :
  autrice seule.
- `signale un commentaire introuvable avant tout droit (edit|delete)` (`it.each`, 2) — commentaire
  `null` demandé par un tiers → `not-found`, jamais `forbidden`.

**Contrat de port** — `server/comment-store.spec.ts` (+8 × 2, mémoire + Postgres) :

- `relit un commentaire par son identifiant, avec le nom de son auteur`.
- `ne trouve ni un commentaire inconnu, ni un commentaire d’une recette supprimée` — `null` ×2.
- `modifie le texte, garde le type et la date de publication, et date la modification` — rend
  `{ …créé, body, updatedAt: '2026-11-11T10:45:00.000Z' }`, relu à l’identique par `page`.
- `change le type sans toucher au texte`.
- `ne modifie que le commentaire visé`.
- `refuse de modifier un commentaire inconnu` — `null`.
- `supprime le seul commentaire visé, puis répond qu’il n’existe plus` — `true`, puis `false` ;
  l’autre reste ; `getById` → `null`.
- `refuse de supprimer un commentaire inconnu` — `false`, rien ne bouge.

Postgres seul (`CommentStore — Postgres : lecture jointe aux comptes`, +1) : `relit par identifiant
le nom courant de l’auteur après un renommage`.

**Routes** — `server/feedback/comments-routes.spec.ts` (+34 ; `Clock` figée à 12:00:30 UTC ;
aucun `describe` ne contient « Postgres ») :

- Publier (15) : `publie le commentaire d’une personne connectée et rend sa vue, horodatée par
l’horloge` (201, vue exacte `{ id, kind, body, authorName: 'Ana', createdAt: '2026-11-11T12:00:30.000Z',
editedAt: null, canEdit: true, canDelete: true }`) ; `signe le commentaire du nom de la personne
connectée` (« Cléo » : `Viewer.name`) ; `place le commentaire publié en tête de la liste lue par
tous` ; `enregistre le texte sans les espaces qui l’entourent` ; `accepte un texte de 500
caractères exactement` ; `ne livre ni l’identifiant ni l’e-mail de l’auteur dans la réponse` ;
  `refuse 401 un commentaire sans session, sans rien enregistrer` ; `refuse 404 un commentaire sur
une recette inconnue` ; `refuse 400 $label, sans rien enregistrer` (`it.each`, 6 : type inconnu,
  sans type, texte vide, fait d’espaces, 501 caractères, sans texte) ; `répond 429 avec
Retry-After au-delà de 5 commentaires par minute et par IP` (5 × 201, le 6ᵉ → 429
  `retry-after: 30`, une autre IP → 201 ; discrimine un budget `writeLimit`).
- Modifier (11) : `laisse l’auteur modifier son texte, garde le type et date la modification` (200,
  `editedAt` = horloge) ; `laisse l’auteur changer le type sans toucher au texte` ; `montre la
modification à tous les lecteurs` ; `refuse 403 la modification par la propriétaire de la
recette|une autre personne, sans rien changer` (`it.each`) ; `refuse 404 la modification d’un
commentaire inconnu` ; `refuse 401 une modification sans session, sans rien changer` ; `refuse 400
rien à modifier|un texte vide|un texte de 501 caractères|un type inconnu, sans rien changer`
  (`it.each`, 4).
- Supprimer (6) : `laisse l’auteur supprimer son commentaire` (204 sans corps, l’autre reste) ;
  `laisse la propriétaire de la recette supprimer le commentaire d’une autre personne` ; `refuse 403
la suppression par une personne sans lien, sans rien supprimer` ; `ne laisse sur une recette de
démonstration que l’auteur supprimer son commentaire` (tiers 403, puis auteur 204) ; `refuse 404
la suppression d’un commentaire inconnu, ou déjà supprimé` ; `refuse 401 une suppression sans
session, sans rien supprimer`.
- Débit et CORS (2) : `répond 429 au-delà de 60 modifications et suppressions par minute et par IP`
  (60 × 200, le 61ᵉ → 429 `retry-after: 30`, une autre IP passe ; discrimine le budget `comment`
  appliqué au `PATCH`) ; `accepte le préflight CORS d’une modification depuis une origine
déclarée` (`OPTIONS` + `access-control-request-method: PATCH` → 204, `allow-origin`,
  `allow-methods` contient `PATCH`).

**Modèle partagé** — `src/app/core/models/recipe-comment.model.spec.ts` (+16) :
`CreateCommentSchema` accepte trois saisies (texte rogné, 500 caractères accentués), refuse texte
vide, fait d’espaces et de 501 caractères **avec le message affiché** (`Écrivez votre
commentaire.`, `Le commentaire ne doit pas dépasser 500 caractères.`), type inconnu ou absent,
texte absent ; `UpdateCommentSchema` accepte le texte seul, le type seul, les deux, refuse `{}`
avec `Rien à modifier.`, un texte vide, de 501 caractères, un type inconnu.

**Domaine pur** — `domain/comment-deletion.spec.ts` (3) : `commentDeletionRequest` →
`Supprimer votre commentaire ?` quand `canEdit`, sinon `Supprimer le commentaire de {authorName} ?`
(Bob, Cléo) ; message `Cette action est définitive.`, libellé `Supprimer`.

**Gateway** — `infra/http-comments.gateway.spec.ts` (+8, `verify()`) : `publie le type et le texte
du commentaire et renvoie le commentaire créé` ; `envoie la modification au commentaire visé et
renvoie le commentaire modifié` (`PATCH`, corps `{ kind, body }`) ; `supprime le commentaire visé,
sans attendre de corps en retour` (`DELETE`, 204) ; `encode l’identifiant dans l’adresse pour la
publication|la modification` (`it.each`) ; `encode l’identifiant du commentaire dans l’adresse pour
la suppression` ; `rejette un commentaire publié|modifié qui ne respecte pas le schéma` (`it.each`,
`ZodError`).

**UI** — `ui/recipe-feedback.spec.ts` (+41 ; même hôte, `ConfirmDialog` rendu à côté ; champ
« Votre commentaire » (`textarea`), radios « Avis » / « Suggestion de modification », boutons
« Publier », « Modifier », « Supprimer », « Enregistrer », « Annuler ») :

- Publier (17) : `propose à un membre d’écrire un avis, type « Avis » choisi par défaut, compteur à
zéro` (description du champ `['0/500']`) ; `ne propose pas d’écrire à un visiteur` ; `compte les
caractères saisis sur 500` (`16/500`) ; `refuse un texte vide|fait d’espaces|de 501 caractères sans
rien envoyer et le dit sous le champ` (`it.each`, 3 : aucun `POST`, `aria-invalid="true"`,
  description = compteur + message exact, focus sur le champ) ; `accepte un texte de 500 caractères
exactement` ; `publie le type choisi et le texte, ajoute le commentaire en tête, vide le formulaire
et l’annonce` (corps `{ kind: 'suggestion', body }`, nouvel `article` en tête, champ vide, « Avis »
  recoché, `0/500`, toast `success` « Commentaire publié. ») ; `remplace l’invitation à laisser le
premier avis par le commentaire publié` ; `n’envoie qu’une publication pour un double clic sur
« Publier »` ; `notifie l’échec de la publication sur $label et garde le brouillon` (`it.each` sur
  les 7 `WRITE_FAILURES` : toast `failureNotice` exact, texte et type conservés, liste inchangée).
- Échap en création (2) : `garde Échap pour le brouillon en cours, sans le laisser fermer la fiche`
  (aucun `keydown` Échap ne remonte à l’hôte, brouillon intact) ; `laisse Échap fermer la fiche
quand le formulaire est vide` (l’Échap remonte).
- Actions proposées (5) : `ne propose à son auteur|à la propriétaire de la recette|aux autres
lecteurs que les actions permises` (`it.each` : `['Modifier', 'Supprimer']`, `['Supprimer']`,
  `[]`) ; `distingue les boutons de chaque commentaire par son auteur, sans changer leur nom`
  (`aria-describedby` vers l’en-tête, nom exact « Supprimer ») ; `signale « (modifié) » sur un
commentaire modifié, et seulement sur lui`.
- Modifier (7) : `remplit le formulaire avec le type et le texte du commentaire` ; `enregistre la
modification, met la ligne à jour avec « (modifié) » et l’annonce` (`PATCH { kind, body }`, toast
  `success` « Commentaire modifié. », plus de champ dans l’`article`, focus sur « Modifier ») ;
  `refuse d’enregistrer un texte vide et le dit sous le champ` ; `abandonne la modification sur
« Annuler »|Échap, sans rien envoyer ni fermer la fiche` (`it.each` : aucun `PATCH`, texte
  d’origine, aucun Échap remonté, focus sur « Modifier ») ; `retire le commentaire et prévient
quand il n’existe plus` (404 → `warning` « Ce commentaire n’existe plus. ») ; `notifie un autre
échec de modification et garde le brouillon` (500).
- Supprimer (7) : `demande confirmation à l’auteur dans la modale maison, focus sur « Annuler »`
  (`alertdialog` nommé « Supprimer votre commentaire ? », décrit « Cette action est définitive. ») ;
  `nomme l’auteur du commentaire quand la propriétaire de la recette le supprime` ; `ne supprime
rien sur « Annuler »` ; `supprime après « Supprimer » par l’auteur|la propriétaire de la recette,
retire la ligne, l’annonce et rend le focus au titre` (`it.each` : `DELETE` → 204, toast `success`
  « Commentaire supprimé. », focus sur le `h3`) ; `retire le commentaire et prévient quand il
n’existe déjà plus` (404) ; `garde le commentaire et notifie un refus de suppression` (403).
- Accessibilité (3) : `ne présente aucune violation WCAG 2.2 AA détectable par axe pour un
formulaire en erreur au-dessus de commentaires à modifier ou supprimer|un commentaire en cours de
modification|la confirmation de suppression ouverte` (`it.each`, contraste coupé en jsdom).

**Fiche** — `recipe-detail-modal.spec.ts` (+2) : `RecipeDetailModalComponent — Échap dans le
formulaire de commentaire` › `garde la fiche ouverte et le brouillon sur Échap pendant l’écriture
d’un commentaire` ; `ferme la fiche sur Échap depuis un formulaire de commentaire vide`.

**Sweeps** :

- `Viewer.name` (contrat d’un type partagé) : `grep "kind: 'user'"` sur `server/` et `src/` → deux
  littéraux dans `server/recipes/authorization.spec.ts` (adaptés, ci-dessous), l’attendu de
  `server/auth/auth-inscription.spec.ts` l. 350 (changement de contrat, ci-dessous), `auth.ts`
  (GREEN) et le type de `session.ts` (dérivé, sans littéral). Aucune doublure d’`AuthService` ne
  fabrique de `Viewer` (`security-log.spec.ts` passe par la vraie auth).
- Ports élargis : aucune doublure de `CommentStore` ni de `CommentsGateway` hors des
  implémentations mémoire, Drizzle et HTTP (`grep implements|extends|useValue|useClass`) ; les
  harnais câblent `createInMemoryCommentStore` / `HttpCommentsGateway`, rien à adapter.
- États seedés : une session `authenticated` fait désormais apparaître un formulaire dans la fiche.
  Suites qui ouvrent la fiche en membre : `recipe-feedback.spec.ts` (dont « Tab mène aux pouces » :
  les pouces restent les premiers contrôles), `recipe-detail-modal.spec.ts` (`openDetailOf`, axe,
  Échap), `app-icons.spec.ts` via `account-app.harness.ts`. Preuve par la sonde : `pnpm run test`
  complet vert avec le formulaire rendu, sans adaptation. Le formulaire n’émet aucune requête à
  l’ouverture : la stabilité n’est pas retenue.
- CORS : aucun test ne fige la liste `allow-methods` (`grep allow-methods`) ; le préflight `POST`
  d’`app.spec.ts` reste valable avec `PATCH` en plus.
- Budgets : `comment` est un bucket neuf ; `writeLimit` (60) est partagé avec les écritures de
  recettes et de favoris, dont les tests de débit existants restent sur leur propre route.

Adaptation mécanique : `server/recipes/authorization.spec.ts` — 2 littéraux `Viewer` reçoivent
`name` (`'Ana'`, `'Bob'`), 4 `expect(` avant comme après, aucune valeur attendue modifiée ;
`ui/recipe-feedback.spec.ts` — l’hôte `FicheHost` rend `<app-confirm-dialog />` à côté de la fiche
(+ 2 imports), 93 `expect(` dans les tests des tranches 2-3 avant comme après. 2 fichiers, 3 sites,
aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée.

Changement de contrat (pas une adaptation) : `server/auth/auth-inscription.spec.ts` ›
`identifie le lecteur à partir du cookie de session` (mémoire + Postgres) — l’attendu passe de
`{ kind: 'user', id }` à `{ kind: 'user', id, name: session.user.name }`, comme le prévoit le plan
(§ 2, `Viewer.name` accepté dans « Décisions sur le plan ») ; 84 `expect(` avant comme après ; rouge
d’assertion tant que `getViewer` ne remplit pas `name`.

**Sonde réaliste (jetable, retirée)** — `UpdateCommentSchema` (`partial` + `refine` « Rien à
modifier. »), `Viewer.name` lu dans la session, `CommentStore.getById` / `update` / `remove` en
mémoire (filtrage par existence) et en Drizzle (jointure `users.name`, `UPDATE … RETURNING` puis
relecture jointe, `DELETE … RETURNING`), `decideCommentAction`, routes `POST` / `PATCH` / `DELETE`
(budget `comment` 5/min, `writeLimit`, horodatage par la `Clock`, 404 avant 403), `PATCH` dans le
CORS ; front : gateway `create` / `update` / `remove`, `commentDeletionRequest`,
`RecipeCommentsFacade.publish` / `edit` / `remove` (ajout en tête, 404 → retrait + `warning`,
`ConfirmationFacade`), `CommentForm` en Signal Forms (`validateStandardSchema`, `onInvalid:
focusFirstInvalidField`, compteur et erreur en `aria-describedby`, Échap), édition en place dans
`CommentItem`, focus sur « Modifier » puis sur le `h3`. Résultat : `pnpm run test` **1857 passed /
1857**, `pnpm run test:server` **1394 passed / 1394**, `typecheck` et `lint` verts. Mutants tous
tués — serveur : budget `write` au lieu de `comment` sur le `POST` (1 échec), propriétaire autorisé
à modifier (2), propriétaire ignoré pour la suppression (2), `new Date()` au lieu de la `Clock` (1) ;
front : Échap toujours retenu en création (2), formulaire non vidé après publication (1), ajout en
fin de liste + 404 non traité (3), focus non rendu au titre (2), suppression sans confirmation (8).
Restauration fichier par fichier : `server/app.ts`, `server/auth/auth-service.ts`,
`server/auth/auth.ts`, `server/feedback/comment-store.ts`, `server/feedback/feedback-routes.ts`,
`server/db/drizzle-comment-store.ts`, `recipe-comment.model.ts`, `comment-row.ts`,
`comments.gateway.ts`, `http-comments.gateway.ts`, `recipe-comments.facade.ts`,
`recipe-feedback.ts`, `comment-item.ts`, `comment-list.ts` recopiés depuis la sauvegarde ;
`comment-authorization.ts`, `comment-deletion.ts`, `comment-form.ts` supprimés.

**Preuve RED** :

- Prise le 2026-11-11 15:12, après `pnpm run ng cache clean`, avec un scaffold **inerte** posé le
  temps de la preuve puis retiré : `Viewer.name` typé mais rempli d’une chaîne vide,
  `UpdateCommentSchema` permissif (sans `refine` ni bornes), `CommentStore.getById` → `null`,
  `update` → `null`, `remove` → `false` (mémoire et Drizzle), `decideCommentAction` →
  `forbidden`, `HttpCommentsGateway.create` / `update` / `remove` qui ne répondent jamais (aucune
  requête), `commentDeletionRequest` → libellés vides ; ni route, ni budget, ni CORS, ni facade, ni
  formulaire.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` verts.
- `pnpm run test:server` : **53 failed / 1394 total** (4 fichiers en échec, 43 verts) —
  `comments-routes.spec` 31, `comment-store.spec` 11, `comment-authorization.spec` 9,
  `auth-inscription.spec` 2 (l’attendu `name`). Nature : uniquement des `AssertionError`
  (`expected { status: 404 … } to deeply equal { status: 201 … }`, `expected null to deeply equal
{ … }`, `expected { kind: 'forbidden' } to deeply equal { kind: 'allowed' }`, `expected 404 to be
201`) ; aucune erreur d’import, SQL ni de harnais. Les 1330 tests existants restent verts.
- `pnpm run test` (front) : **55 failed / 1857 total** (5 fichiers en échec, 70 verts) —
  `recipe-feedback.spec` 39 et `recipe-detail-modal.spec` 2 (`TestingLibraryElementError` : champ
  « Votre commentaire », boutons « Modifier » / « Supprimer », « (modifié) » absents ;
  `AssertionError` sur les actions proposées, `expected [] to deeply equal [ 'Supprimer' ]`), `http-comments.gateway.spec` 8 (`Expected one matching request … found none`),
  `comment-deletion.spec` 3 et `recipe-comment.model.spec` 3 (`AssertionError`). Aucun timeout,
  aucune erreur de DI ni de harnais. Les 1787 tests existants restent verts.
- Verts par construction (28) : côté serveur (13), les 4 refus de `decideCommentAction` (l’inertie
  rend `forbidden`), « ne trouve ni un commentaire inconnu… », « refuse de modifier un commentaire
  inconnu » et « refuse de supprimer un commentaire inconnu » (mémoire + Postgres, l’inertie rend
  `null` / `false`), les trois 404 de route (`app.notFound` répond déjà) ; côté front (15),
  « ne propose pas d’écrire à un visiteur », « aux autres lecteurs » (aucune action), et 13 cas du
  modèle (`CreateCommentSchema` existe depuis la tranche 3, ses messages n’étaient pas encore
  épinglés ; acceptations et type inconnu d’`UpdateCommentSchema`). Ils tuent au GREEN une
  décision trop permissive, un store qui trouverait un commentaire orphelin, une route qui
  ignorerait l’existence du commentaire, un formulaire ou des actions montrés à qui n’y a pas droit.
- Sans scaffold (état rendu) : `pnpm run typecheck` échoue uniquement sur `TS2307`
  (`./comment-authorization.js`, `./comment-deletion`), `TS2724` (`UpdateCommentSchema`), `TS2339`
  (`getById` / `update` / `remove` absents de `CommentStore` et `create` / `update` / `remove`
  d’`HttpCommentsGateway`) et `TS2353` (`name` absent de `Viewer`, 5 littéraux) ; `pnpm run lint` :
  48 erreurs `no-unsafe-*` en cascade sur `comment-store.spec`, `comment-authorization.spec`,
  `recipe-comment.model.spec`, `comment-deletion.spec` et `http-comments.gateway.spec` ;
  `format:check` vert.

Scaffold dû au GREEN :

- `src/app/core/models/recipe-comment.model.ts` : `UpdateCommentSchema` / `UpdateCommentInput`
  (plan § 3 : `partial` + `refine` « Rien à modifier. »). `CreateCommentSchema` est `readonly()` :
  partir de l’objet non figé pour en dériver le `partial`.
- `server/auth/auth-service.ts` : `Viewer` utilisateur `{ kind: 'user'; id: UserId; name: string }` ;
  `server/auth/auth.ts` : `name: session.user.name`.
- `server/feedback/comment-store.ts` : `getById(id)`, `update(id, patch: UpdateCommentInput, at:
Date)`, `remove(id): Promise<boolean>` (mémoire : filtrage par existence de la recette) ;
  `server/db/drizzle-comment-store.ts` : mêmes méthodes, nom d’auteur joint.
- `server/feedback/comment-authorization.ts` : `decideCommentAction(comment: StoredComment | null,
recipeOwnerId: UserId | null, viewer: Extract<Viewer, { kind: 'user' }>, action: 'edit' |
'delete')`.
- Routes `POST /api/recipes/:id/comments` (`limit('comment', 5)`, 201), `PATCH /api/comments/:id`
  et `DELETE /api/comments/:id` (`writeLimit`, 204 sans corps) dans `feedbackRoutes`, horodatage
  `new Date(clock.now())` ; `'PATCH'` dans `allowMethods`.
- Front : `CommentsGateway` + `HttpCommentsGateway` (`create(recipeId, input)`, `update(commentId,
input)` → `RecipeCommentSchema.parse`, `remove(commentId)` → `Observable<void>`,
  `encodeURIComponent`) ; `domain/comment-deletion.ts` (`commentDeletionRequest(comment:
RecipeComment)`) ; `RecipeCommentsFacade.publish` / `edit` / `remove` ; `ui/comment-form.ts`
  (champ libellé « Votre commentaire », `fieldset` « Type » à radios « Avis » / « Suggestion de
  modification », compteur « n/500 » et erreur en `aria-describedby`, « Publier » ou « Enregistrer »
  - « Annuler ») ; `CommentItem` (« (modifié) » quand `editedAt`, boutons selon `canEdit` /
    `canDelete`, `aria-describedby` vers l’en-tête, édition en place) ; `h3` en `tabindex="-1"`.
- Points d’attention relevés par la sonde : deux formulaires coexistent pendant une édition
  (création et édition) ; les identifiants du champ, du compteur et de l’erreur sont donc propres à
  chaque instance (le test axe « commentaire en cours de modification » le garde). Les réponses d’écriture arrivent par promesse hors `PendingTasks` : les tests
  attendent la notification ou l’`article` (`vi.waitFor`), pas `whenStable` seul.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 15:12, 53 failed / 1394 total côté serveur et 55 failed / 1857 total côté front — assertions comportementales, éléments et requêtes attendus absents, scaffold inerte posé ; typecheck, lint et format verts).

**Note — formulaires chargés en différé (budget du bundle initial)** : `CommentForm` embarque
`@angular/forms/signals` dans la fiche chargée au démarrage (1,05 Mo contre un budget de 997 ko) ;
la session principale garde le budget et fait différer les deux formulaires (`@defer`). Testing
Library rend par défaut les blocs différés en `DeferBlockBehavior.Manual` : un `@defer (on
immediate)` n’y est jamais chargé, d’où 28 tests en échec (mesuré : 28 failed / 102 total sur les
deux fichiers, anciennes specs, sonde différée).

- Adaptation mécanique : `ui/recipe-feedback.spec.ts` — `mountFeedback`, `openComments` et
  `openWriting` reçoivent un paramètre `deferBlockBehavior` (défaut
  `DeferBlockBehavior.Playthrough`, chargement comme dans l’application) ; `openWriting` attend le
  champ « Votre commentaire » d’un membre (`vi.waitFor`), `startEditing` attend le champ de
  l’`article` ; `recipe-detail-modal.spec.ts` — `openDetailOf` rend en `Playthrough`, l’aide
  `commentField` attend le champ (`vi.waitFor`, 3 sites `await`). 2 fichiers, aucune valeur attendue
  modifiée, aucune assertion retirée : `expect(` 171 → 175 (les 4 des deux tests de garde
  ci-dessous) et 28 → 28.
- Garde (+2, `RecipeFeedback — chargement différé des formulaires`, en `DeferBlockBehavior.Manual`) :
  `ne rend le formulaire de publication qu’une fois son bloc différé chargé` et `ne rend le
formulaire de modification qu’une fois son bloc différé chargé` — aucun champ « Votre
  commentaire » avant `fixture.getDeferBlocks()` → `render(DeferBlockState.Complete)`, puis le champ
  (vide en création, texte d’origine en modification). API vérifiée dans `@angular/core/testing`
  installé (`DeferBlockBehavior`, `DeferBlockState`, `ComponentFixture.getDeferBlocks`) et option
  `deferBlockBehavior` de `render` (Testing Library, défaut `Manual`).
- Preuve, `pnpm run test` le 2026-11-11 : sur le code actuel (formulaires non différés),
  2 failed / 1859 total — les deux gardes seules, `AssertionError: expected [ <textarea …> ] to deeply
equal []`, toutes les adaptations vertes ; sous une sonde jetable `@defer (on immediate)` sur les
  deux formulaires (`recipe-feedback.ts`, `comment-item.ts`), 1859 passed / 1859. Sonde restaurée
  fichier par fichier depuis sa sauvegarde (`cmp` identique).
- Fiche différée (`@defer (on immediate)` autour d’`app-recipe-feedback` dans
  `recipe-detail-modal.ts`) : les lectures des pouces et des commentaires partent une fois le bloc
  chargé, après la réponse que les harnais leur faisaient ; la requête restée en vol retenait
  `whenStable` (2 tests en `Test timed out in 5000ms` : `app-icons.spec.ts`, fiche ouverte ;
  `recipe-detail-modal.spec.ts`, premier test du fichier). Adaptation mécanique :
  `account-app.harness.ts` — `settle` répond toujours deux fois aux lectures de fond, puis continue
  d’y répondre (`vi.waitFor`, 4 s) jusqu’à ce que `whenStable` aboutisse ;
  `recipe-detail-modal.spec.ts` — `openDetailOf` attend la lecture des compteurs (`vi.waitFor` +
  `expectOne(isVotesRead)`) avant d’y répondre. `expect(` : 1 → 1 et 28 → 28, aucune valeur attendue
  modifiée. `pnpm run test` : 1859 passed / 1859, deux exécutions.

### Tranche 5 — effacement du compte et finitions

Contrat de port retenu : `CommentStore.clearAuthoredBy(userId: UserId): Promise<void>` (plan § 5),
idempotent. `VoteStore.clear` existe depuis la tranche 1 et n'est pas re-testé.
`eraseAccountData` reçoit `comments` et `votes` dans ses ports.

**Contrat de port** — `server/comment-store.spec.ts` (+1 × 2, mémoire + Postgres) :
`efface les commentaires du seul auteur visé sur toutes les recettes, et termine sans effet une
seconde fois`. Ana commente deux recettes, Bob une. Après `clearAuthoredBy(ana)` deux fois, puis
celui de Cléo, qui n'a aucun commentaire, `page(first)` vaut `{ items: [celui de Bob], next: null }`
et `page(second)` est vide.

**Effacement par les ports** — `server/account/account-erasure.spec.ts` (+1 × 2, mémoire +
Postgres). Le harnais reçoit `comments` et `votes`, Drizzle côté Postgres. Test :
`efface les commentaires et les votes du compte, et les commentaires d’autrui sous ses recettes,
sans toucher au reste`.

- Mise en place : Ana commente la démo et le gratin de Bob, Bob commente la démo et la tarte d'Ana.
  Ana lève le pouce sur la démo et le baisse sur le gratin ; Bob lève le pouce sur la démo et sur la
  tarte.
- Après `eraseAccountData(…)(ana)` :
  - la démo ne garde que le commentaire de Bob ;
  - le gratin et la tarte n'ont plus de commentaire ;
  - le décompte de la démo vaut `{ up: 1, down: 0, mine: null }` pour Ana et `mine: 1` pour Bob ;
  - le décompte du gratin vaut `{ up: 0, down: 0, mine: null }`.
- En Postgres, `eraseAccountData` ne supprime pas la ligne `users`. Le test exige donc les appels
  explicites, comme le prévoit le plan.

**Suppression par la route Better Auth** — `server/account/account-deletion.spec.ts`
(+1 × 2). Test : `efface les commentaires et les votes de l’auteur, et les commentaires sous ses
recettes, sans toucher à ceux d’un autre`.

- Tout passe par HTTP : `POST /api/recipes/:id/comments`, `PUT …/vote`, puis
  `POST /api/auth/delete-user`.
- Résultat attendu :
  - la démo ne garde que « Bob sur la démo » ;
  - le gratin de Bob n'a plus de commentaire ;
  - les commentaires de la tarte supprimée répondent 404 ;
  - les compteurs vus par Bob valent `{ up: 1, down: 0, mine: 1 }` sur la démo et zéro sur le gratin.

**Câblage de l'API assemblée** — `server/compose.spec.ts`. Le test existant devient
`efface les recettes, les commentaires et les votes d’un compte supprimé dans l’API assemblée`.
Après la suppression, la démo commentée et votée par Ana n'a plus de commentaire, et son décompte
vaut `{ up: 0, down: 0, mine: null }`. Ce test garde le câblage de `compose.ts` : passer les ports au
seul harnais ne le prouverait pas.

**UI** — `ui/recipe-feedback.spec.ts`, +4 (tous verts par construction, voir plus bas) :

- `RecipeFeedback — parcours complet au clavier` :
  - `mène un membre, touche Tab après touche Tab, des pouces au formulaire, aux actions des
commentaires puis à « Voir plus », qu’Entrée charge` : l'ordre des arrêts est exactement `J’aime 0`,
    `Je n’aime pas 0`, `Avis`, `Votre commentaire`, `Publier`, `Modifier`, `Supprimer`, `Supprimer`,
    `Voir plus`. Le bouton radio non coché ne prend pas le focus. Entrée demande la page
    `suite-1`.
  - `mène un visiteur des pouces au lien de connexion puis à « Voir plus », sans autre arrêt`.
- `RecipeFeedback — accessibilité du bloc complet` : axe sans violation pour un membre (pouces,
  formulaire chargé, commentaires avec actions, « Voir plus ») et pour un visiteur (pouces, lien,
  liste en lecture seule, « Voir plus ») ; `it.each` de 2 cas.

**Déjà couvert, aucun test ajouté** (vérifié par `grep` des noms de test) :

- Suppression d'une recette, à la fois en mémoire et en Postgres :
  - store : `oublie les commentaires d’une recette supprimée, sans toucher à ceux des autres` et
    `ne trouve ni un commentaire inconnu, ni un commentaire d’une recette supprimée`
    (`comment-store.spec`), `oublie les votes d’une recette supprimée, sans toucher à ceux des autres
recettes` (`vote-store.spec`) ;
  - SQL : `effacent les votes et les commentaires avec leur recette ou avec leur auteur, sans toucher
aux autres` (`migrations.spec`) ;
  - route : `DELETE /api/recipes/:id` appelle `store.delete`, et les deux `GET` répondent déjà 404
    pour une recette inconnue (`votes-routes.spec`, `comments-routes.spec`).

  Un test de route n'apporterait rien d'observable de plus.

- Cascade d'un compte supprimé en Postgres : `fait disparaître les commentaires d’un compte supprimé…`
  (`comment-store.spec`), `fait disparaître les votes d’un compte supprimé…` (`vote-store.spec`).
  `VoteStore.clear` est couvert par `vide les votes du seul compte visé, et termine sans effet une
seconde fois`.
- Clavier :
  - `vote au clavier : Tab mène aux pouces, Espace baisse le pouce` ;
  - `porte le focus sur le premier commentaire ajouté` ;
  - focus après « Enregistrer », « Annuler » ou Échap, et après une suppression (tranche 4).
- axe, déjà passé sur sept états partiels : pouce levé, visiteur invité, liste à compléter, visiteur
  devant une liste vide, échec de lecture, formulaire en erreur, édition, confirmation ouverte. Les
  deux cas « bloc complet » les recoupent en partie. Ils sont gardés parce que le plan demande la
  passe de bout en bout, et aucun cas existant ne réunit formulaire, actions et « Voir plus », ni un
  visiteur devant une liste paginée.
- Contraste et rendu à 1280 et 375 px : vérification au navigateur, hors tests (la règle
  `color-contrast` est coupée en jsdom).

**Sweeps** :

- Ports élargis (`clearAuthoredBy`, `ErasurePorts`) : `grep "eraseAccountData("` trouve
  `compose.ts`, `account-erasure.spec` et `account-deletion.spec`. Les deux specs passent leurs
  ports. Aucune doublure de `CommentStore` hors des implémentations mémoire et Drizzle.
- Adaptation mécanique : dans `server/account/account-deletion.spec.ts`, `AccountData` reçoit
  `comments` et `votes`.
  - `assemble` passe ces ports à `createApp` au lieu de créer des stores mémoire.
  - Le harnais Postgres et le harnais photos Postgres utilisent les stores Drizzle, par
    `drizzleFeedback(db)`. Les harnais mémoire utilisent `memoryFeedback(recipes)`.
  - Aucune assertion existante ne lisait les votes ni les commentaires.
  - 5 sites, aucune valeur attendue modifiée. Les 65 `expect(` d'origine sont intacts ; le
    fichier en compte 73 avec les 8 du nouveau test et de ses aides.
- Changement de contrat (pas une adaptation) : le test de `compose.spec` change de titre et gagne
  deux assertions. `expect(` passe de 21 à 23, sans aucune valeur attendue modifiée.

**Sonde de discriminance (jetable, restaurée)** sur les tests UI verts par construction :

- Formulaire déplacé sous la liste dans `recipe-feedback.ts` : seul le parcours clavier du membre
  échoue (1 failed / 90).
- `tabindex="-1"` sur « Se connecter pour commenter » : seul le parcours du visiteur échoue
  (`AssertionError`, 1 failed / 90).
- Texte de « Voir plus » en `aria-hidden` dans `comment-list.ts` : les deux axe « bloc complet »
  échouent, ainsi que l'axe existant « liste à compléter ».

`recipe-feedback.ts` et `comment-list.ts` ont été recopiés depuis la sauvegarde ; `cmp` les
trouve identiques.

**Preuve RED** :

- Prise le 2026-11-11 16:19, après `pnpm run ng cache clean`, avec un scaffold **inerte** posé le
  temps de la preuve puis retiré. Ce scaffold déclare `clearAuthoredBy(userId)` dans `CommentStore`
  et l'implémente sans effet en mémoire et en Drizzle. Il ne touche ni `eraseAccountData` ni
  `compose.ts`.
- `pnpm run typecheck`, `pnpm run lint` et `pnpm run format:check` sont verts.
- `pnpm run test:server` : **6 failed / 1400 total**, 4 fichiers en échec et 43 verts.
  - Échecs : `comment-store.spec` 2, `account-erasure.spec` 2, `account-deletion.spec` 1
    (mémoire), `compose.spec` 1.
  - Ce sont uniquement des `AssertionError`, par exemple `expected { items: [ {…}, {…} ] } to
deeply equal { items: [ {…} ], next: null }` ou `expected [ Array(2) ] to deeply equal [ 'Bob
sur la démo' ]`.
  - Les 1394 tests existants restent verts.
- `pnpm run test` (front) : **1863 passed / 1863**. Les 4 nouveaux tests sont verts par
  construction, et les 1859 existants restent verts.
- Verts par construction, 5 au total :
  - `account-deletion.spec` › Postgres : la cascade `users` de la tranche 1 suffit. Le test garde
    le parcours HTTP complet en base réelle.
  - Les 4 tests UI : la tranche 4 a déjà livré l'ordre du DOM et la sémantique ; la sonde ci-dessus
    prouve qu'ils peuvent échouer.
- Sans scaffold (état rendu) : `pnpm run typecheck` échoue uniquement sur `TS2339` (`clearAuthoredBy`
  absent de `CommentStore`, 3 sites dans `comment-store.spec.ts`). `pnpm run lint` donne 3 erreurs
  `no-unsafe-call` en cascade sur les mêmes lignes. `format:check` est vert.

Scaffold dû au GREEN :

- `server/feedback/comment-store.ts` : `clearAuthoredBy(userId: UserId): Promise<void>` dans
  `CommentStore`, implémenté en mémoire.
- `server/db/drizzle-comment-store.ts` : `DELETE FROM recipe_comments WHERE author_id = $1`, servi
  par `recipe_comments_author_id_idx`.
- `server/account/account-erasure.ts` :
  - `ErasurePorts` gagne `comments: CommentStore` et `votes: VoteStore` ;
  - `eraseAccountData` appelle `votes.clear` et `comments.clearAuthoredBy` avant
    `recipes.deleteAllOwnedBy`.
- `server/compose.ts` : `eraseAccountData({ recipes: store, favorites, comments, votes, photos })`.

Tous les tests de cette tranche échouent à ce stade, sauf les 5 verts par construction listés plus haut (RED confirmé via la commande test du profil le 2026-11-11 16:19, 6 failed / 1400 total côté serveur ; côté front 1863 passed, sans nouvel échec — assertions comportementales uniquement, scaffold inerte posé ; typecheck, lint et format verts).

### Tranche 5bis — corrective : revue — RED

Cette tranche traite deux points de la `## Review code` : le point bloquant 1 et le point 4. Le
point bloquant 2 (`export` de `CommentEditOutcome`, `focus()` public) relève du code applicatif,
pas de qa. Le diff de travail montre que `recipe-comments.facade.ts` et `comment-form.ts` ont été
modifiés en parallèle : je n'y ai pas touché.

**Point bloquant 1 — builder `aCommentInput` sur les entrées de création valides** (adaptation
mécanique) :

- `server/feedback/comments-routes.spec.ts`, 9 sites :
  - l. 361 : `aCommentInput({ kind: 'suggestion', body: 'Un peu moins de crème ?' })`, valeurs
    vérifiées par le test ;
  - l. 380, 389, 415, 428, 438 et 463 : `aCommentInput()`, valeur indifférente ;
  - l. 407 : `aCommentInput({ body: 'é'.repeat(500) })` ;
  - l. 399 : `{ ...aCommentInput(), body: '   Délicieux.   ' }`.
- `server/compose.spec.ts:102` : `aCommentInput()`.
- `server/account/account-deletion.spec.ts:179` : `aCommentInput({ body })`, dont les textes sont
  vérifiés.
- Imports ajoutés dans les deux derniers fichiers.

Pour l. 399, je n'ai pas suivi la suggestion `aCommentInput({ body: '   Délicieux.   ' })`. Le
builder passe par `CreateCommentSchema.parse`, qui rogne le texte : le serveur recevrait
`'Délicieux.'` et le test de rognage ne prouverait plus rien. L'override appliqué **après** le
builder garde les espaces envoyés.

Restent des littéraux, comme le dit la revue : les charges invalides et les patchs partiels de
`PATCH`.

Comptes, au commit `17fd1b0` puis après la tranche. Aucune valeur attendue n'a changé, aucune
assertion n'a été ajoutée ni retirée :

| Fichier                    | `expect(` | `it` / `it.each` |
| -------------------------- | --------- | ---------------- |
| `comments-routes.spec.ts`  | 77 → 77   | 39 → 39          |
| `compose.spec.ts`          | 23 → 23   | 8 → 8            |
| `account-deletion.spec.ts` | 73 → 73   | 16 → 16          |

Les tableaux `it.each` existants de `comments-routes.spec.ts` gagnent chacun une ligne pour le
point 4, ci-dessous.

Adaptation mécanique : `comments-routes.spec.ts`, `compose.spec.ts`, `account-deletion.spec.ts`
— 11 sites repointés vers `aCommentInput`, aucune valeur attendue modifiée.

**Point 4 — texte contenant un caractère NUL** : test de régression. Le symptôme : `\u0000` est
accepté par Zod puis refusé par le type `text` de Postgres, ce qui donne un 500.

- Routes (`comments-routes.spec.ts`), en mémoire. Je n'ai pas ajouté de test Postgres : la
  validation `validate('json', …)` s'exécute avant tout accès au store, et le 400 se prouve donc
  sans la base.
  - Publier : le tableau `refuse 400 $label, sans rien enregistrer` gagne la ligne `un texte
contenant un caractère NUL`, `{ kind: 'avis', body: 'Bon\u0000appétit' }`. Résultat attendu :
    400 problem+json, liste vide.
  - Modifier : le tableau `refuse 400 $label, sans rien changer` gagne la même ligne
    (`{ body: 'Bon\u0000appétit' }`). Résultat attendu : 400, commentaire intact.
- Modèle (`recipe-comment.model.spec.ts`) :
  - `CreateCommentSchema` › `refuse %s avec un message pour la personne` gagne la ligne `un texte
contenant un caractère NUL`. Message exact attendu : `Le commentaire contient un caractère
invalide.` ;
  - `UpdateCommentSchema` gagne le test `refuse un texte contenant un caractère NUL avec un message
pour la personne`, avec le même message. `expect(` passe de 15 à 16.
- Le caractère est écrit en séquence d'échappement `\u0000` : un comptage d'octets confirme
  qu'aucun octet NUL réel n'est présent dans les deux fichiers.

**Sonde (jetable, restaurée)** : `CommentBodySchema` reçoit `.refine((body) =>
!body.includes('\u0000'), 'Le commentaire contient un caractère invalide.')`. Résultats :
`comments-routes.spec` 63 passed / 63, `recipe-comment.model.spec` 37 passed / 37.
`recipe-comment.model.ts` a été recopié depuis sa sauvegarde ; `cmp` le trouve identique.

**Preuve RED**, prise le 2026-11-11 16:49 après `pnpm run ng cache clean` :

- `pnpm run typecheck`, `pnpm run lint` et `pnpm run format:check` sont verts. Aucun scaffold n'est
  nécessaire.
- `pnpm run test:server` : **2 failed / 1402 total**, 1 fichier en échec, 46 verts. Les deux
  échecs viennent de `comments-routes.spec` : `AssertionError: expected { status: 201, … } to
deeply equal { status: 400, … }` pour le `POST`, et `{ status: 200, … }` pour le `PATCH`. Le
  texte est enregistré, NUL compris.
- `pnpm run test` (front) : **2 failed / 1865 total**, 1 fichier en échec, 74 verts. Les deux
  échecs viennent de `recipe-comment.model.spec` : `AssertionError: expected [] to deeply equal
[ Array(1) ]`.
- Tous les tests existants restent verts, y compris les 11 sites repointés vers le builder.

Dû au GREEN : `src/app/core/models/recipe-comment.model.ts`, où `CommentBodySchema` doit refuser
`\u0000` avec le message `Le commentaire contient un caractère invalide.`. `CreateCommentSchema`
et `UpdateCommentSchema` en héritent, ainsi que la validation en ligne du formulaire.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 16:49, 2 failed / 1402 total côté serveur et 2 failed / 1865 total côté front — assertions comportementales uniquement ; typecheck, lint et format verts).

## Journal des tranches

- **Tranche 1 — pouces côté serveur** : GREEN serveur 1261 passed / 1261 total, front 1674 passed / 1674 total · refactor : aucun (relecture du diff : pas de doublon interne ni de nom à reprendre ; le 404 du sous-routeur reste local, `notFound` d'`app.ts` n'étant pas exporté)
- **Tranche 2 — pouces dans la fiche** : GREEN front 1726 passed / 1726 total · refactor : variable locale `served` de `vote()` renommée `confirmed` (elle masquait la ressource du constructeur) ; passe manuelle sans autre reprise (deux boutons gardés en clair plutôt qu'une boucle sur deux entrées)
- **Tranche 3 — lire les commentaires** : GREEN serveur 1330 passed / 1330 total, front 1787 passed / 1787 total · refactor : `CommentPageRequest` et `StoredCommentPage` rendus privés à `comment-store.ts` (aucun consommateur hors du fichier) ; passe manuelle (simplify indisponible en sous-agent), sans autre reprise
- **Tranche 4 — écrire, modifier, supprimer** : GREEN serveur 1394 passed / 1394 total, front 1857 passed / 1857 total · refactor : `getById` partagé en fonction locale dans les deux stores (mémoire : filtrage par existence ; Drizzle : `update` relit par la même requête jointe que `page`, colonnes mises en commun), `POST` sans relecture de la recette (l'auteur a tous les droits sur son commentaire) ; passe manuelle (simplify indisponible en sous-agent), sans autre reprise
- **Tranche 5 — effacement du compte et finitions** : GREEN 1863 passed / 1863 (front) · 1400 passed / 1400 (serveur) · refactor : aucun (ajout de `clearAuthoredBy` et branchement de deux ports)
- **Tranche 5bis — corrective** : GREEN 1865 passed / 1865 (front) · 1402 passed / 1402 (serveur) · refactor : aucun

## Implémentation

### Tranche 1

- Migration générée : `server/db/migrations/0007_hesitant_puff_adder.sql` (+ `meta/0007_snapshot.json`,
  `meta/_journal.json`). Additive : deux `CREATE TABLE`, quatre `ALTER TABLE … ADD CONSTRAINT …
FOREIGN KEY … ON DELETE cascade` portant **uniquement** sur les deux nouvelles tables (forme
  imposée par drizzle-kit, prévue au contrat SQL du § 3), trois `CREATE INDEX`. Aucun `ALTER` ni
  `DROP` sur une table existante.
- Index de page déclaré `.desc().nullsFirst()` sur `created_at` et `id` : SQL généré
  `("recipe_id","created_at" DESC NULLS FIRST,"id" DESC NULLS FIRST)`, que `pg_indexes` rend en
  `created_at DESC, id DESC` (ordre par défaut d'un `DESC`). Vérifié par `EXPLAIN` sur PGlite
  (scans séquentiels et bitmap désactivés) : `ORDER BY created_at DESC, id DESC LIMIT 11` → `Index
Only Scan` sans `Sort` ; `… DESC NULLS LAST` ajoute un `Sort`. La requête keyset de la tranche 3
  écrit donc `ORDER BY created_at DESC, id DESC` tel quel.
- `recipe_comments.kind` est typé `'avis' | 'suggestion'` en littéral : `CommentKind` n'existe pas
  avant `recipe-comment.model.ts` (tranche 3), qui le remplacera.
- `VoteTallySchema` est `.readonly()` (sortie `Readonly`, profil `Immutabilité: strict`).
- `createDrizzleVoteStore` : décompte par un seul `SELECT` (`count(*) FILTER` ×2 + `max(value)
FILTER (WHERE user_id = $voter)`, `mapWith(Number)` sur les `bigint`), ligne revalidée par
  `VoteTallySchema.parse` ; `cast` = `INSERT … SELECT … FROM recipes WHERE id = $r ON CONFLICT
(user_id, recipe_id) DO UPDATE SET value = excluded.value RETURNING` → `false` si aucune ligne.
- Mémoire : votes en tableau immuable ; `tally` rend zéro pour une recette qui n'existe plus
  (pas de clé étrangère), `cast` refuse une recette inconnue.
- `feedbackRoutes({ auth, store, votes, voteLimit })` monté par `app.route('/api', …)` juste avant
  `app.notFound`. Ordre des middlewares d'écriture : `voteLimit` (bucket `vote`, 30/min) →
  `signedIn` → `validate('param')` → `validate('json', CastVoteSchema)`. `GET` : `loadViewer`, 404
  avant le décompte, `cache-control: no-store`. `DELETE` vérifie l'existence par
  `store.getById` (le retrait est sans effet sur une recette inconnue).
- `server/testing/test-app.ts` reçoit `votes: createInMemoryVoteStore(store)` (câblage prévu au plan,
  aucun test ni assertion modifiés).
- Verify runtime : non joué (aucun serveur autorisé par le brief) ; aucune surface UI atteignable
  ne change dans cette tranche, les routes sont couvertes par `app.request()`.

### Tranche 2

- `RecipeVotesFacade` (`features/recipe-feedback/recipe-votes.facade.ts`) : classe non `@Injectable`,
  instanciée dans un initialiseur de champ de `RecipeFeedback` (contexte d'injection, comme le prévoit
  le plan § 5). `rxResource` conditionné à `session.state().status !== 'loading'`, clé
  `{ recipeId, viewer }` ; `tally = linkedSignal(() => served.hasValue() ? served.value() : null)`
  (`value()` lève en état d'erreur). Garde d'écriture en vol par un booléen privé ; la région de
  statut est vidée au début de chaque vote et remplie depuis le `mine` **servi** après acquittement.
  Réponse ou échec arrivés après un changement de recette : compteurs non touchés ; l'échec est
  tout de même notifié (le vote de la personne a échoué).
- `HttpVotesGateway` : `@Injectable({ providedIn: 'root' })` (précédent `HttpFavoritesGateway`),
  `VoteTallySchema.parse` sur les trois réponses, id par `encodeURIComponent`.
- `vote-tally.ts` : `withVote` recompte chaque pouce par `max(0, n − ancien + nouveau)`.
- UI : `RecipeFeedback` porte `role="region"` + `aria-labelledby="recipe-feedback-title"` sur son
  hôte (pas de `<section>` enveloppante unique, règle hôte plutôt qu'enveloppe) ; titre `h3`
  « Avis des lecteurs ». `VoteButtons` (présentationnel : `tally` en entrée, `voted` en sortie) :
  `aria-pressed`, nom « J’aime N » / « Je n’aime pas M » par `sr-only` + compteur en nœud texte
  direct (piège des espaces entre `span`), icônes Fill `text-green-400` / `text-red-400` sur
  `bg-zinc-800` (ratios du plan), `hover:` Tailwind v4 (déjà sous `@media (hover: hover)`),
  `focus-visible:outline-white`.
- Écarts au plan (mineurs) : la région de statut et l'invitation « Connectez-vous pour voter. »
  vivent dans le conteneur et non dans `VoteButtons`, pour que la région `role="status"` existe en
  permanence (elle disparaîtrait avec les boutons pendant le rechargement des compteurs d'une autre
  recette) et que le lien de connexion lise `router.url` au même endroit que le futur « Se connecter
  pour commenter ». `pending` n'est pas exposé : aucun consommateur dans cette tranche.
- Câblage : `app.config.ts` (`VotesGateway → HttpVotesGateway`) ; `<hr class="border-zinc-800" />`
  puis `<app-recipe-feedback [recipe]="r" />` avant « Titres Similaires » ; manifeste + `pnpm run
icons:build` → `public/icons/sprite.78fea959047c.svg` (remplace `sprite.0f54427efb82.svg`).
- Verify runtime : non joué, le brief interdit de lancer un serveur. La fiche est une surface déjà
  atteignable que la tranche modifie : preuve `## Verify` (1280 et 375 px, console) due avant revue.

### Tranche 3

- Modèle `recipe-comment.model.ts` : schémas du plan § 3, sorties `.readonly()` (comme
  `VoteTallySchema`). `UpdateCommentSchema` n'est pas posé : aucun consommateur avant la tranche 4.
  `server/db/schema.ts` type désormais `recipe_comments.kind` par `CommentKind`.
- Curseur : `encodeCursor` = base64url du JSON `{ createdAt, id }` ; `decodeCursor` refuse d'abord
  tout caractère hors `[A-Za-z0-9_-]` (Node décode sinon en silence un base64 laxiste), puis
  `JSON.parse` et Zod (`z.iso.datetime()`, id 1..128), `null` sinon.
- `CommentStore` (`page`, `create`) : `StoredComment` dérivé d'un `StoredCommentSchema` Zod qui
  revalide aussi chaque ligne Drizzle. `toPage(rows, limit)` est partagé par les deux
  implémentations (lecture de `limit + 1` lignes, `next` = position du dernier rendu). Mémoire :
  filtrage par existence de la recette, tri `createdAt DESC, id DESC` par comparaison de chaînes ISO
  (toutes à la milliseconde), reprise `(createdAt, id) < curseur`.
- Drizzle : une requête par page, `innerJoin(users)` pour le nom courant, keyset
  `(created_at, id) < ($t::timestamptz, $id)` paramétré par `sql`, `ORDER BY created_at DESC, id
DESC` (sans `NULLS LAST`, pour rester sur l'index de la tranche 1), `LIMIT n + 1`. `create` =
  `INSERT … SELECT … FROM recipes WHERE id = $r RETURNING` ; le nom d'auteur rendu est celui fourni
  par l'appelant.
- `toCommentView(comment, viewer, recipeOwnerId)` : `canEdit` = auteur ; `canDelete` = auteur ou
  propriétaire non nul de la recette ; `RecipeCommentSchema.parse` retire `authorId` et `recipeId`.
  `decideCommentAction` reste en tranche 4 (actions d'écriture).
- Route `GET /api/recipes/:id/comments` : `loadViewer`, `validate('param')`,
  `validate('query', CommentPageQuerySchema)` (limite 1..50, 10 par défaut, curseur 1..200) ;
  curseur indécodable → 400 problem+json (`errors[0].path = 'cursor'`) ; recette inconnue → 404 ;
  `cache-control: no-store` ; aucun limiteur. Câblage : `AppDeps.comments`, `compose.ts` (mémoire /
  Drizzle), `server/testing/test-app.ts` (`comments: createInMemoryCommentStore(store)`, aucune
  assertion touchée).
- Front : `core/time/clock.ts` (interface et jeton `Clock`, défaut `Date.now()`), `relative-time.ts`
  (`Intl.RelativeTimeFormat` `numeric: 'auto'`, mois de 30 jours, année de 365 jours, troncature),
  `comment-row.ts` (`toCommentRow` : libellé du type, date relative, date exacte), port
  `CommentsGateway` et `HttpCommentsGateway` (`@Injectable({ providedIn: 'root' })`, `limit=10`,
  `cursor` seulement s'il existe, `CommentPageSchema.parse`).
- `RecipeCommentsFacade` (classe non `@Injectable`, instanciée par `RecipeFeedback` comme la facade
  des votes) : `rxResource` de la première page conditionné à la session, clé `{ recipeId, viewer }` ;
  `linkedSignal` des commentaires chargés et du curseur ; `rows` = `computed` qui lit la `Clock` ;
  `readState` (`loading` / `failed` / `ready`) ; `loadMore()` gardé par `loadingMore`, page ignorée
  si la recette **ou** le curseur ont changé pendant la requête, échec → `failureNotice`.
- UI : `CommentList` (présentationnel : échec + « Réessayer », état vide, `<ul role="list">` avec
  `aria-busy`, « Voir plus ») ; `loadMore` passé en entrée fonction (`() => Promise<boolean>`) pour
  que la liste ne pose le focus sur le premier commentaire ajouté (`afterNextRender`) que si la page a
  été adoptée. `CommentItem` : hôte `role="article"`, `tabindex="-1"`, `aria-labelledby` vers sa
  ligne d'en-tête (auteur, badge, `<time datetime title>`), texte interpolé
  `whitespace-pre-line break-words`. En-tête en `<p>` et non `<header>` : sous un `role="article"`
  posé sur un élément non natif, un `<header>` serait exposé comme landmark `banner`.
- Lien « Se connecter pour commenter » dans `RecipeFeedback`, montré quand la session est
  `anonymous` (ni pendant son chargement, ni à un membre). `app.config.ts` :
  `CommentsGateway → HttpCommentsGateway`.
- Écarts au plan (mineurs) : la mention « (modifié) » n'est pas encore rendue (tranche 4) ;
  `UpdateCommentSchema` reporté en tranche 4.
- Verify runtime : non joué, le brief interdit de lancer un serveur. La fiche (surface atteignable)
  gagne la liste des commentaires : preuve `## Verify` (1280 et 375 px, console) due avant revue.

### Tranche 4

- Modèle : `UpdateCommentSchema` dérive d'un objet de base non figé (`CommentFieldsSchema`, privé)
  dont `CreateCommentSchema` est la version `readonly()` ; `partial()` + `refine` « Rien à
  modifier. » puis `readonly()`.
- `Viewer` utilisateur porte `name`, lu dans `session.user.name` par `getViewer`. Le `Viewer`
  satisfait directement `CommentAuthor` (`{ id, name }`) : la route passe le lecteur au store.
- `CommentStore` : `getById`, `update(id, patch, at)`, `remove(id)`. Mémoire : un commentaire
  dont la recette n'existe plus est introuvable (lecture, modification, suppression). Drizzle :
  `getById` par la jointure `users.name` de `page` (colonnes partagées) ; `update` = `UPDATE …
RETURNING id` (Drizzle ignore les champs `undefined` du patch) puis relecture jointe ; `remove`
  = `DELETE … RETURNING id`.
- `decideCommentAction` (pur) : `not-found` d'abord ; `edit` → auteur seul ; `delete` → auteur ou
  propriétaire non nul.
- Routes : `POST /api/recipes/:id/comments` (`limit('comment', 5)` → `signedIn` → `validate`),
  201 avec la vue, `createdAt` = `new Date(clock.now())`, recette inconnue → 404 par l'insertion
  conditionnée ; `PATCH` / `DELETE /api/comments/:id` sur `writeLimit`, passant par
  `actOnComment` (commentaire → propriétaire de sa recette → décision → 404/403 → écriture ;
  écriture qui rend `null`/`false` → 404), `DELETE` → 204 sans corps. Titres 403 du plan § 4.
  `PATCH` ajouté à `allowMethods`. `feedbackRoutes` reçoit `clock`, `commentLimit`, `writeLimit`.
- Front : `CommentsGateway.create` / `update` / `remove` (HTTP : `RecipeCommentSchema.parse`,
  `encodeURIComponent`, `remove` → `Observable<void>`) ; `commentDeletionRequest` (discriminant
  `canEdit`) ; `CommentRow` gagne `edited`, `canEdit`, `canDelete`.
- `RecipeCommentsFacade` : `publish(input)` → `boolean` (ajout en tête si la recette n'a pas
  changé, toast « Commentaire publié. ») ; `edit(commentId, input)` → `'saved' | 'gone' |
'failed'` (remplacement en place, toast « Commentaire modifié. ») ; `remove(commentId)` →
  `boolean` (ligne retirée) après `ConfirmationFacade.ask`. 404 en écriture → retrait local +
  `warning` « Ce commentaire n’existe plus. » ; autres échecs → `failureNotice`.
- `CommentForm` (Signal Forms, `validateStandardSchema(path.body, CommentBodySchema)`,
  `onInvalid: focusFirstInvalidField`) : modèle `linkedSignal` de l'entrée `initial` ; envoi de
  `CreateCommentSchema.parse(brouillon)` (texte rogné) ; double soumission bloquée par
  `submit()` lui-même (aucun envoi tant que `submitting`) ; création réussie →
  `form().reset(brouillon vide)` ; échec → brouillon gardé. Identifiants dérivés d'une entrée
  `idPrefix` (`comment-new`, `comment-<id>-edit`) : uniques par instance sans état de module.
  Compteur « n/500 » (longueur brute) et erreur en `aria-describedby`, `aria-invalid`, pas de
  `maxlength`. Échap : en édition, annule et ne remonte pas ; en création, retenu tant que le
  texte n'est pas vide.
- `CommentItem` : « (modifié) » dans l'en-tête, « Modifier » / « Supprimer » selon les droits,
  `aria-describedby` vers l'en-tête ; édition en place (actions masquées pendant l'édition, focus
  sur le champ à l'ouverture, retour sur « Modifier » après « Enregistrer » / « Annuler » /
  Échap) ; graine du brouillon en `computed` à égalité par valeur, pour qu'une nouvelle ligne au
  même contenu (autre commentaire publié) ne réinitialise pas la saisie. `CommentList` relaie les
  fonctions `edit` / `remove`.
- `RecipeFeedback` : formulaire de création pour une session `authenticated`, sous les pouces ;
  `h3` en `tabindex="-1"` qui reprend le focus quand une ligne disparaît (suppression, ou 404 en
  modification ou suppression).
- Écarts au plan (mineurs) : facade `edit` / `remove` prennent l'identifiant (la facade retrouve le
  commentaire) ; les fonctions `save` rendent `boolean` (enregistré ou non) plutôt que
  `'published' | 'edited' | 'failed'` ; le `POST` ne relit pas la recette (vue de l'auteur
  indépendante du propriétaire).
- Budget de build : `pnpm run build` passe mais avertit `bundle initial exceeded maximum budget`
  (1,05 Mo pour un seuil d'avertissement de 1 Mo ; 997,13 ko mesurés sur `cd61a4b`) : la fiche est
  chargée d'emblée et `CommentForm` y fait entrer `@angular/forms/signals`. Un `@defer (on
immediate)` sur les deux formulaires ramènerait le paquet, mais 28 tests de la tranche lisent le
  formulaire sans attendre le chargement différé : essai retiré, décision à prendre (adaptation des
  tests par qa pour un `@defer`, ou relèvement assumé du budget).
- Verify runtime : non joué, le brief interdit de lancer un serveur. La fiche (surface atteignable)
  gagne le formulaire et les actions : preuve `## Verify` (1280 et 375 px, console) due avant revue.

#### Tranche 4 — budget du bundle initial (session principale)

- Premier essai : avec `CommentForm` rendu dans la fiche, chargée dès le départ, le bundle initial
  montait à 1,05 Mo, au-dessus du budget de 1 Mo. Il était de 997 ko sur `cd61a4b`. On ne relève
  pas le budget, pour ne pas affaiblir une gate.
- Correctif :
  - les deux formulaires passent en `@defer (on immediate)` ;
  - `viewChild(CommentForm)` disparaît de `CommentItem`, car cette référence directe gardait
    `@angular/forms/signals` dans `main`. `CommentForm` prend désormais le focus lui-même en
    édition, par `afterNextRender` ;
  - `<app-recipe-feedback>` passe en `@defer (on immediate)` dans la fiche.
- Résultat : bundle initial à 993 ko, sans avertissement, et `main` ne contient plus aucune trace
  des formulaires. Les harnais ont été adaptés par qa pour attendre les blocs différés, sans
  aucune assertion relâchée.

### Tranche 5

Implémentée par la session principale :

- `CommentStore.clearAuthoredBy(authorId)`, en mémoire (filtre) et en Drizzle
  (`DELETE … WHERE author_id = $1`).
- `eraseAccountData` reçoit `comments` et `votes`, et appelle `votes.clear` puis
  `comments.clearAuthoredBy` avant `recipes.deleteAllOwnedBy`. Les commentaires et votes d'autrui
  sous les recettes du compte partent avec ces recettes : par cascade en Postgres, par le filtre
  d'existence en mémoire.
- `compose.ts` passe ces deux ports à l'effacement.

## Verify

### Revue de PR (code-reviewer, 2026-11-11)

Front seul, sans API (consigne : l'API pointe vers une vraie base Neon). Les 502 de `/api/*` sont
attendus.

**Steps**

1. `pnpm exec ng serve --port 4201 --proxy-config proxy.conf.json`, puis ouverture de
   `http://localhost:4201/`. Le catalogue affiche « Catalogue indisponible » (502, attendu).
2. Ouverture de la fiche depuis la console de dev :
   `ng.getComponent(app-recipe-detail-modal).recipeService.openRecipeDetail(<recette « gratin »>)`.
   Le bloc différé `<app-recipe-feedback>` se charge. Il émet `GET /api/recipes/gratin/votes` et
   `GET /api/recipes/gratin/comments?limit=10`, tous deux en 502. Rendu observé : titre « Avis des
   lecteurs », lien « Se connecter pour commenter », état « Les commentaires n’ont pas pu être
   chargés. » et bouton « Réessayer ». Les pouces sont absents : un échec de lecture des compteurs
   ne s'affiche pas (cf. Review code, point non bloquant 3).
3. État simulé par la console, en écrivant dans les signaux des facades :
   - compteurs `{ up: 12, down: 3, mine: 1 }` ;
   - trois commentaires, dont un corps `<img src=x onerror=…><b>…</b>`, un commentaire modifié et
     un « Suggestion de modification » ;
   - curseur de suite.

   Résultat : le texte hostile est rendu littéralement. Il y a 0 `img` dans le bloc et
   `window.__pwned` reste `null`.

4. Session passée à `authenticated` (signal du `SessionStore`). Le formulaire de création, chargé en
   différé, apparaît. Les boutons sont `J’aime 12 [pressed=false]` et
   `Je n’aime pas 3 [pressed=true]`, puis Publier, Modifier, Supprimer ×2 et Voir plus.
5. « Publier » à vide : l'erreur en ligne « Écrivez votre commentaire. » apparaît, avec
   `aria-invalid="true"` et `aria-describedby="comment-new-counter comment-new-error"`.
   « Modifier » : le formulaire d'édition se charge et prend le focus
   (`document.activeElement = comment-c1-edit-body`).
6. axe-core (WCAG 2.0, 2.1 et 2.2 A/AA), lancé **dans le navigateur, règle `color-contrast`
   incluse**, sur deux états :
   - lecture (visiteur, liste, texte hostile) : 0 violation, `color-contrast` en _pass_ ;
   - membre (formulaire en erreur, édition ouverte) : 0 violation, `color-contrast` en _pass_.
7. Rendu à 1280 × 800 et à 375 × 812 : à 375 px, `scrollWidth` = 375, sans défilement horizontal.
   Les pouces, les boutons radio, le champ, le compteur et l'erreur restent lisibles.
8. Build de production : le bloc différé est effectif.
   - Le bundle initial pèse 993,33 kB, sans avertissement de budget.
   - « Avis des lecteurs » n'apparaît que dans le bloc paresseux `recipe-feedback`
     (`chunk-CVUiMpWj.js`, 15,86 kB).
   - « Votre commentaire » n'apparaît que dans le bloc `comment-form` (`chunk-BrV94J6z.js`,
     4,45 kB).
   - `main` et les fragments initiaux n'en contiennent aucune trace. Il n'y a aucun `innerHTML`
     dans les deux blocs.

**Captures** (screenshot du panneau navigateur) :

- état d'échec visiteur ;
- liste avec pouce levé à 800 px ;
- formulaire membre en erreur à 1280 px ;
- même état à 375 px.

Elles sont jointes à la session de revue, dans le répertoire `tool-results` de la session.

**Console** : aucune erreur JavaScript, aucun warning Angular. On n'y trouve que :

- les `Failed to load resource … 502` attendus de `/api/*` ;
- l'info dev `NG0751`. Sous HMR, les dépendances `@defer` sont chargées d'emblée. Le différé est
  donc prouvé par le build de production (step 8), pas par `ng serve`.

Un toast « Le service est indisponible » apparaît. Il vient de `GET /api/me/favorites` (favoris,
hors diff), déclenché par la session simulée.

**Arrêt** : tout le groupe de processus de `ng serve` est tué. `ss -ltnp` ne montre plus d'écoute
sur 3000, 4200 ou 4201 (« port 4201 libre »). L'API n'a jamais été lancée, et les ports 3000 et
4200 n'ont pas été touchés.

**Verdict verify runtime : PASS.** La console est propre hors 502 attendus. Couverture limitée par
l'absence d'API : les écritures réelles (vote, publication, modification, suppression) et la
pagination « Voir plus » réseau sont prouvées par `recipe-feedback.spec.ts` et
`comments-routes.spec.ts`, **pas** au navigateur.

## Review code

**Verdict** : REJECTED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Après `pnpm ng cache clean` :

- `pnpm run icons:check` : exit 0 ;
- `format:check` : exit 0 ;
- `typecheck` : exit 0. C'est la source de vérité, specs incluses : `tsconfig.app`, `spec` et
  `server` ;
- `lint` : exit 0, zéro warning ;
- `test` : exit 0, 75 fichiers, 1863 / 1863 ;
- `test:server` : exit 0, 47 fichiers, 1400 / 1400, PGlite inclus ;
- `build` : exit 0, initial 993,33 kB ;
- `check:vercel-function` : exit 0.
  **Checks mécaniques** : `aak-checks.sh --diff main...HEAD --zoneless --immutability --archaeology <motif profil> --page-suffix -page.ts`. Résumé : « 9 hit(s) — immutabilite altitude presenter » ; seuils d'altitude aux défauts universels (profil). Tri :
- `immutabilite` (3 hits), levés :
  - `comment-store.ts:94` : `.sort` sur le tableau neuf rendu par `.filter`, aucune structure
    partagée ;
  - `auth-spec-harness.ts:128` et `:288` : hors diff, déjà présents (seul l'import du harnais
    change).
- `altitude` et `presenter` : advisory, cf. ci-dessous.
  **Warnings de gate** : aucun. Les sorties test, test:server et build ne contiennent aucune ligne `warn`, et le build n'émet aucun avertissement de budget.
  **Rendu compilé** : ✅. Aucun composant à sélecteur attribut. Le bloc différé est vérifié dans `dist/app-recette/browser` (cf. `## Verify`, step 8).
  **Preuve de verify runtime** : ✅. Front seul, en PASS, console propre hors 502 attendus. La couverture est partielle sans API (cf. `## Verify`).
  **Score de mutation** : N/A (profil sans outil — « Commande de mutation : <à câbler> », étape sautée)
  **Conventions Angular 20+** : ❌ (point bloquant 2)
  **Cross-platform** : ✅
  **Tests** : ❌ (point bloquant 1)
  **Sécurité** : ✅
  **Alignement spec** : ✅ (écarts documentés dans `## Implémentation` : `comment-row.ts` et `comment-form.ts` sans spec dédié, couverts par le rendu ; retours `boolean` ; statut hors `VoteButtons`)

Ce qui a été vérifié et tient :

- **Droits par ressource** : `actOnComment` suit l'ordre `getById` → propriétaire de la recette →
  `decideCommentAction`. `not-found` passe avant `forbidden`. L'édition est réservée à l'auteur. La
  suppression revient à l'auteur ou au propriétaire non nul. Une écriture concurrente qui rend
  `null` ou `false` donne 404.
- **Aucune fuite** : `RecipeCommentSchema.parse` retire `authorId` et `recipeId`. Les tests
  vérifient l'absence de l'identifiant et de l'e-mail sur `GET` et `POST`.
- **Validation et transport** : Zod sur `param`, `query`, `json`, et sur le curseur (base64url
  strict, puis JSON, puis Zod, sinon 400). Limites de débit : `comment` 5, `vote` 30 (`PUT` et
  `DELETE` confondus), `writeLimit` 60. `no-store` sur les deux `GET`. `PATCH` dans le CORS, avec
  préflight testé. Drizzle et `sql` paramétré uniquement.
- **Migration 0007** : strictement additive. Les CHECK, les quatre FK `ON DELETE cascade` et
  l'index `DESC NULLS FIRST` sont alignés sur `ORDER BY … DESC`. Pas de N+1 : le test vérifie une
  seule requête par page.
- **Effacement du compte** : votes, puis commentaires, puis recettes (les cascades emportent ceux
  d'autrui).
- **Front** : vote optimiste avec retour arrière, une écriture à la fois, réponse périmée ignorée.
  Brouillon gardé en cas d'échec. Échap retenu. `ConfirmationFacade`. Focus, `aria-pressed`, région
  de statut.
- **Tests** : aucune assertion relâchée dans les suites adaptées. Les seules lignes retirées sont
  des signatures, remplacées par des attentes plus strictes : `Viewer.name` attendu, `whenStable`
  encadré par un `vi.waitFor` borné. Les attentes des blocs différés passent par
  `vi.waitFor(TestBed.tick + requête)` (conditionnelles, sans `sleep`) et par
  `DeferBlockBehavior.Manual` pour prouver le différé.
- **`guardrail-allow` de `comment-cursor.ts:23`** : justifié. `JSON.parse` sur une chaîne ne lève
  que `SyntaxError`, et `null` est la décision métier « curseur invalide → 400 ». Ce n'est pas une
  erreur avalée.

**Tests notables** :

- ✨ `server/comment-store.spec.ts:410` : la page et les noms de ses auteurs sont lus en une seule
  requête. Le test compte les requêtes et épingle donc l'absence de N+1.
- ✨ `src/app/features/recipe-feedback/ui/recipe-feedback.spec.ts:1543-1570` : le différé est
  prouvé en `DeferBlockBehavior.Manual`. Le champ est absent avant `render(Complete)` et présent
  après.
- ✨ `server/feedback/comments-routes.spec.ts:231` : le parcours complet ne produit ni doublon ni
  trou, même à horodatage égal.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/components/recipe-detail-modal/recipe-detail-modal.ts` : 393 LOC, 302 lignes de
  template. Le fichier dépassait déjà le seuil avant le diff, qui y ajoute 7 lignes (`<hr>` et
  `@defer`). Dette connue (plan § 9) : extraire les sections ingrédients, étapes et similaires en
  sous-composants.
- `presenter` sur `comment-form`, `comment-item`, `recipe-feedback`, `vote-buttons` : faux signal.
  Les « dérivations » sont des identifiants DOM et des booléens d'une ligne. La dérivation réelle
  vit déjà dans `domain/` (`toCommentRow`, `withVote`, `nextVote`).

**Risque résiduel** (advisory, § 8) :

- **Réversibilité** : continue pour le code, **irréversible** pour la migration Neon. Monitoring
  Vercel Observability « à mettre en place » : une régression qui franchit les gates ne sera
  signalée que par un utilisateur.
- ⚠️ `server/db/migrations/0007_hesitant_puff_adder.sql` : additive. Un revert du code laisse les
  deux tables, inertes. Elles ne disparaissent qu'avec une migration `0008` destructive dédiée.
  **CA6 : à appliquer en production, avec l'accord de l'utilisateur, avant la fusion.** Ce n'est
  pas fait à ce jour.
- **Non couvert par les gates** :
  - écritures réelles au navigateur (aucune API en revue) ;
  - le comportement Neon HTTP réel. Testé sur PGlite et répété sur une branche Neon jetable,
    selon le brief.

**Points à corriger** (bloquants, gravité mineure, aucun ne touche la correction ni la sécurité) :

1. **Le builder `aCommentInput` existe mais n'est pas utilisé pour des entrées de création
   valides.** Ces fixtures sont nouvelles dans le diff et le builder est importé dans le même
   fichier (`comments-routes.spec.ts:7`). Sites concernés :
   - `server/feedback/comments-routes.spec.ts:361, 380, 389, 399, 407, 415, 428, 438, 463` ;
   - `server/compose.spec.ts:102` ;
   - `server/account/account-deletion.spec.ts:179`.

   Correction attendue : `aCommentInput()` quand la valeur est indifférente, `aCommentInput({ body:
'   Délicieux.   ' })` ou `aCommentInput({ kind: 'suggestion', body: '…' })` quand elle est
   assertée, et en serveur un import de `server/testing/comment-builder.ts`.

   Restent légitimement des littéraux : les charges **invalides** (l. 444-449, 576-578) et les
   **patchs partiels** de `PATCH` (l. 484, 499, 514, 543, 554, 565, 670), car aucun builder ne les
   couvre.

2. **API sans consommateur** :
   - `src/app/features/recipe-feedback/recipe-comments.facade.ts:30` : `export type
CommentEditOutcome` n'est importé nulle part hors du fichier. Correction : retirer l'`export`.
   - `src/app/features/recipe-feedback/ui/comment-form.ts:116` (`focus(): void`) : méthode
     publique dont le seul appel est interne (l. 112). Son appelant externe (`viewChild` dans
     `CommentItem`) a disparu avec le correctif de budget. Correction : la passer en `private`.

**Non bloquant** (à trancher par la session principale, rétro ou BACKLOG) : 3. `recipe-votes.facade.ts:39-47` et `recipe-feedback.ts:39-41` : un échec de lecture des
compteurs est muet. Les pouces disparaissent, sans message ni « Réessayer », alors que la liste
des commentaires a son état d'échec. Le comportement a été observé au navigateur. Le plan ne
l'exigeait pas. Suggestion : exposer `readFailed` et un `retry()` symétriques à
`RecipeCommentsFacade`. 4. `CommentBodySchema` (`recipe-comment.model.ts:8`) accepte un caractère NUL (`\u0000`), que le
type `text` de Postgres refuse. Résultat : 500 générique au lieu de 400. Il n'y a pas de fuite
(`onError`), mais c'est un défaut de robustesse ASVS V5. Ce comportement est déduit du type
`text`, pas reproduit pendant la revue. Il est probablement partagé avec les champs de recette.
Suggestion : `.refine` sans `\u0000`, avec un test de route 400. 5. `server/feedback/comment-store.ts:73-75` (mémoire, dev uniquement) : `isBefore` compare des
chaînes ISO. Un curseur forgé avec une autre précision (sans millisecondes) donnerait une
reprise approximative. Postgres compare en `timestamptz`, il n'est donc pas concerné. Le curseur
n'est pas signé (ADR-0015) : c'est sans incidence de sécurité. 6. Le tableau de contrastes du plan § 6 est calculé sur `zinc-900`, alors que les cartes de
commentaire sont en `zinc-800`. Calcul de vérification : `zinc-400` sur `zinc-800` donne environ
5,7, au-dessus de 4,5. axe au navigateur passe `color-contrast` sur tous les états rendus.
L'écart est sans conséquence, mais le tableau est à corriger pour la traçabilité.

### Tranche 5bis — corrective (revue)

Session principale :

- Point bloquant 2 : `CommentEditOutcome` n'est plus exporté, et `CommentForm.focus()` passe en
  `private`.
- Point 4 : `CommentBodySchema` refuse le caractère NUL (« Le commentaire contient un caractère
  invalide. »). Résultat : 400 au lieu d'un 500 Postgres, sur `POST` et `PATCH`.
- Point bloquant 1 : traité côté tests par qa (`aCommentInput`, sans aucune assertion modifiée).
- Dette notée, non bloquante :
  - point 3 : pas d'état d'échec ni de bouton « Réessayer » pour la lecture des votes ;
  - point 5 : curseur du store mémoire comparé sur des chaînes ISO (en développement seulement) ;
  - point 6 : tableau de contraste calculé sur `zinc-900` au lieu de `zinc-800` (axe passe) ;
  - point 7 : `recipe-detail-modal.ts` dépasse 390 lignes.
