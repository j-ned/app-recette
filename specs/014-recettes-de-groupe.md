# 014 — Recettes de groupe

## Description

### Contexte

Depuis la spec 013, des personnes peuvent se regrouper (famille, amis) par lien d'invitation.
Toutes les recettes restent pourtant publiques : un groupe n'a encore rien à partager. Cette spec
permet à un auteur de réserver une recette aux membres d'un de ses groupes, puis de la rendre
publique quand il le décide. Elle étend la visibilité par lecteur posée par la spec 004 bis
(`ReadScope`, ADR-0017) et s'appuie sur les adhésions de la spec 013 (ADR-0018). Le chat de
groupe reste l'objet de la spec 015.

### Décisions de l'utilisateur (2026-11-14)

- Une recette est visible de **tout le monde**, d'**un seul groupe** de son auteur, ou de son
  **seul auteur** (cas où elle a perdu son groupe). Pour la partager à un autre groupe, on la
  rend publique.
- Le **formulaire de création** propose « Visible par » : Tout le monde (par défaut) ou l'un de
  mes groupes. Les recettes existantes restent publiques.
- **Publier est définitif** : une recette publique ne redevient pas réservée à un groupe. La
  publication demande une confirmation.
- Quand l'auteur **quitte** le groupe ou en est **retiré**, et quand le groupe est **supprimé**,
  la recette redevient **privée à son auteur** : plus aucun membre ne la voit, l'auteur la garde
  et peut la publier ou la réserver à un autre de ses groupes.
- Les recettes d'un groupe apparaissent sur **la page du groupe** et **dans le catalogue** de
  chaque membre, avec un badge au nom du groupe.
- **Commentaires et votes** sont ouverts aux membres, avec les règles de la spec 012 ; ils
  restent visibles après publication.
- **Photo** : l'adresse R2 non devinable suffit, comme aujourd'hui ; le risque (une adresse
  transmise reste lisible, cache long) est accepté et documenté.
- 2026-11-14, après le plan technique :
  - **retour arrière** : la procédure d'ADR-0019 s'applique (verrouiller d'abord les recettes non
    publiques) ; aucun retour arrière instantané Vercel vers un déploiement antérieur à cette
    spec ;
  - **formulaire de création** : pas de migration vers Signal Forms dans cette spec (dette notée) ;
  - **administration** (précise CA2) : ses **listes** (catalogue, recherche, similaires, page
    d'accueil, favoris) se comportent comme celles d'un membre ordinaire — les recettes de groupe
    et privées des autres n'y figurent pas, seules celles de ses propres groupes ; elle garde
    l'accès complet dans les écrans de modération et sur la fiche par identifiant (portée sans
    restriction), pour pouvoir modérer ;
  - réglages validés : 12 recettes par page sur la page du groupe, 10 changements de visibilité
    par minute.
- 2026-11-15, après la mise en production (CA11 à CA13) :
  - bouton « Ajouter une recette » sur la page du groupe, groupe présélectionné, et retour sur la
    page du groupe en sortie de la fenêtre ;
  - une recette publique existante ne passe pas dans un groupe (publier reste définitif) : on la
    **copie** dans le groupe, l'originale reste publique avec ses avis et favoris ;
  - copies multiples de la même recette vers le même groupe autorisées (pas de migration) ;
    titre de la copie identique (le badge suffit) ; après la copie, on reste sur la fiche de
    l'originale ; « Mes recettes » et la page du groupe montrent la copie à leur prochaine
    lecture ; copier une recette de groupe vers un autre groupe reste hors périmètre.
- 2026-11-16, après la mise en production de CA13 (constat : les 9 recettes du catalogue sont des
  démonstrations sans auteur, aucune action « Copier dans un groupe » n'apparaît) :
  - **tout membre connecté** peut copier une **recette de démonstration** publique non masquée
    dans l'un de ses groupes ; la copie lui appartient ;
  - les recettes publiques **des autres membres** restent non copiables (RGPD, § 10 maintenu).

### Critères d'acceptation

- **CA1 — Créer pour un groupe** : le formulaire de création propose « Visible par » avec Tout
  le monde (par défaut) et les groupes de la personne connectée ; le serveur refuse un groupe
  dont elle n'est pas membre (sans révéler son existence).
- **CA2 — Lire** : une recette de groupe n'est visible (fiche, catalogue, recherche, recettes
  similaires, commentaires, votes) que de son auteur et des membres du groupe ; une recette
  privée de son seul auteur. Pour tout autre lecteur, visiteur compris, la fiche répond 404 et
  la recette n'apparaît nulle part. L'administration voit tout (portée `unrestricted`).
- **CA3 — Catalogue et page du groupe** : le catalogue d'un membre mêle les recettes publiques
  et celles de ses groupes, ces dernières avec un badge au nom du groupe ; la page du groupe
  liste ses recettes (paginées), avec un état vide.
- **CA4 — Mes recettes** : `/compte/recettes` indique la visibilité de chaque recette de
  l'auteur (publique, nom du groupe, privée).
- **CA5 — Rendre publique** : depuis la fiche, l'auteur d'une recette de groupe ou privée la
  rend publique après confirmation (modale maison, spec 011) et toast (spec 009) ; l'action est
  définitive et n'est offerte qu'à l'auteur.
- **CA6 — Réserver à un groupe** : depuis la fiche, l'auteur d'une recette **privée** la
  réserve à l'un de ses groupes ; une recette publique ne le peut pas (refus serveur).
- **CA7 — Départ, retrait, suppression** : quitter un groupe, en être retiré, la suppression du
  groupe ou celle du compte d'un membre (spec 013, CA6 à CA8) rend privées à leur auteur les
  recettes concernées, dans la même transaction que le changement d'adhésion.
- **CA8 — Modération** : masquage et rétablissement (spec 004 bis) s'appliquent aussi aux
  recettes de groupe et à leurs commentaires ; les règles de visibilité se cumulent.
- **CA9 — Serveur et base** :
  - la portée de lecture tient compte des groupes du lecteur sur **toutes** les lectures de
    recettes et de commentaires (pas de N+1, index adaptés) ;
  - routes Hono validées par Zod, erreurs RFC 9457, autorisation vérifiée à chaque requête,
    limite de débit sur les changements de visibilité ;
  - migration **additive** (les recettes existantes restent publiques), répétée sur une branche
    Neon jetable puis appliquée en production **avant** la fusion, avec l'accord de
    l'utilisateur.
- **CA10 — Accessibilité, rendu, poids** : aucune violation axe, contraste AA, parcours clavier,
  rendu à 1280 et 375 px ; le bundle initial (669,49 kB, avertissement à 750 kB) n'augmente que
  du strict nécessaire.
- **CA11 — Ajouter depuis le groupe** (2026-11-15, après mise en production : la page du groupe
  n'offrait aucun moyen d'ajouter une recette) : la section « Recettes du groupe » propose
  « Ajouter une recette », qui ouvre la fenêtre de création avec ce groupe déjà choisi dans
  « Visible par » ; un visiteur passe par la connexion puis revient. Le groupe transmis à la
  fenêtre (paramètre d'URL) n'est qu'une préférence : identifiant mal formé, groupe inconnu ou dont
  la personne n'est pas membre → « Tout le monde », sans message ni requête supplémentaire ; le
  serveur reste seul juge (CA1).
- **CA12 — Retour au groupe** (2026-11-15, demande de l'utilisateur) : quand la fenêtre de
  création a été ouverte depuis la page d'un groupe, la fermer ou y publier une recette ramène à
  la page de ce groupe (`/groupes/<id>`) au lieu de l'accueil ; ouverte autrement, rien ne change.
  L'origine n'est jamais une URL libre lue dans l'adresse (pas de redirection ouverte).
- **CA13 — Copier une recette publique dans un groupe** (2026-11-15, demande de l'utilisateur :
  « un bouton sur les recettes déjà existantes pour la mettre dans le groupe » ; « publier est
  définitif » reste vrai) : sur la fiche d'une de ses recettes **publiques** non masquées, l'auteur
  choisit « Copier dans un groupe » puis l'un de ses groupes. Une **nouvelle** recette, réservée à
  ce groupe, reprend le contenu et la photo de l'originale ; l'originale reste publique et
  inchangée, avec ses commentaires, votes et favoris (la copie n'en a aucun). Les deux vivent
  ensuite indépendamment : supprimer l'une ne touche ni l'autre ni sa photo. Les recettes
  d'autrui (hors démonstration, cf. CA14), les recettes masquées, de groupe ou privées ne se
  copient pas ; un groupe dont l'auteur n'est pas membre est refusé comme en CA1, sans révéler son
  existence.
- **CA14 — Copier une recette de démonstration dans un groupe** (2026-11-16, après mise en
  production : le catalogue ne contient que des démonstrations, CA13 n'offrait donc rien) : sur la
  fiche d'une recette de démonstration (sans auteur) publique non masquée, **toute personne
  connectée**, administration comprise, voit la phrase « Visible de tous » et « Copier dans un
  groupe », avec le même dialogue, les mêmes refus et le même toast que CA13. La copie est une
  nouvelle recette réservée au groupe choisi, dont la personne qui copie est l'**autrice** (elle la
  voit dans « Mes recettes », peut la rendre publique ou la supprimer, et la copie devient privée
  si elle quitte le groupe, CA7) ; elle reprend le contenu et l'adresse de la photo de la
  démonstration, qui reste inchangée. Un visiteur ne voit pas l'action ; une personne sans groupe
  la voit et le dialogue l'invite à rejoindre ou créer un groupe. La fiche ne révèle aucune
  identité : elle sait seulement si la personne peut copier. Les refus de CA13 pour les recettes
  des autres membres (403), masquées, de groupe ou privées sont inchangés ; une démonstration
  masquée reste introuvable (404) pour un membre ordinaire. Sans migration.

### Hors périmètre

- Partage d'une recette avec plusieurs groupes, ou d'une recette publique avec un groupe (la copie
  de CA13 crée une **autre** recette : l'originale n'est partagée avec aucun groupe).
- Retour d'une recette publique vers un groupe.
- Écran « Modifier une recette » (spec dédiée) ; seule la visibilité change ici.
- Photos servies par l'API après contrôle d'accès.
- Chat de groupe (spec 015), modération des groupes par l'administration.
- Copie d'une recette publique d'un autre membre (RGPD, § 10) ; seule la démonstration, sans
  auteur, fait exception (CA14). Mise à jour d'une copie quand sa démonstration est modifiée.

## Plan technique

Décision structurante : cf. ADR-0019 (`docs/adr/0019-recettes-de-groupe-audience-portee-par-la-recette.md`).
S'appuie sur ADR-0004 (404 avant 403), ADR-0009 (`eraseAccountData`), ADR-0010/0011 (photos R2),
ADR-0014 (`ModalDialog`, `ConfirmationFacade`), ADR-0015 (existence vérifiée par l'écriture),
ADR-0017 (`ReadScope`, prédicat unique par table, paramètre obligatoire), ADR-0018 (adhésions,
`Transact`, ordre des verrous). ADR-0018 passe au statut « accepté » (spec 013 en production).

### 1. Architecture

```
Front
  /recettes/nouvelle (lazy, nouveau) ── AddRecipeModalComponent ── VisibleToField ─┐
  Fiche (RecipeDetailModal, shell) ── VisibilityBadge                               │
      └─ @defer RecipeVisibilityPanel ── RecipeVisibilityFacade ── ReserveDialog    ├─ MyGroupOptions ── GroupsGateway.list()
  Catalogue (CatalogResults, RowSlider) ── VisibilityBadge                           │
  /compte/recettes ── VisibilityBadge (publique incluse)                             │
  /groupes/:id ── GroupPage ── GroupRecipes ── GroupRecipesFacade ── GroupsGateway.recipes(id, cursor)
                  GroupFacade / InvitationFacade : RecipeService.reloadCatalogue() après chaque changement d'adhésion

API Hono
  POST /api/recipes            { …contenu, visibleTo }      → store.create | store.createInGroup
  PUT  /api/recipes/:id/visibility  { kind: 'public' } | { kind: 'group', groupId }
                               → writeAsAuthor → store.publish | store.reserveForGroup
  GET  /api/groups/:id/recipes ?cursor&limit → groups.getForMember → store.pageInGroup(scope)
  toutes les lectures existantes : inchangées, la portée étendue s'applique d'elle-même
     ▼
RecipeStore (mémoire | Drizzle)   recipeVisibleTo(scope) / canReadRecipe(scope, recette, isMember)
                                  listes : ListScope (listScopeOf) · par identifiant : ReadScope (readScopeOf)
GroupStore  (mémoire | Drizzle)   leave · removeMember · remove · leaveAll : privatisation DANS la transaction
     ▼
recipes + visibility, group_id ; FK composite (group_id, owner_id) → group_members (0011, additive)
```

- **Une seule règle, deux traductions** (ADR-0017 inchangé dans son principe) : la portée de lecture
  gagne l'axe « audience ». Le prédicat de recette devient :
  - `unrestricted` : tout ;
  - `public` : `hidden_at IS NULL AND visibility = 'public'` ;
  - `member(u)` : `owner_id = u OR (hidden_at IS NULL AND (visibility = 'public' OR (visibility =
'group' AND group_id IN (SELECT group_id FROM group_members WHERE user_id = u))))` ;
  - `moderator(u)` (nouveau, listes de l'admin) : `owner_id = u OR visibility = 'public' OR
(visibility = 'group' AND group_id IN (…même sous-requête…))` — l'audience d'un membre, le
    masquage ignoré (l'admin continue de voir les recettes **publiques** masquées dans son
    catalogue, comportement de la 004 bis conservé).
    L'auteur voit toujours sa recette (masquée, privée ou de groupe) ; un membre ne voit une recette
    de groupe que non masquée (cumul CA8) ; une recette privée n'est vue que de son auteur et de
    l'admin **par identifiant**. Le prédicat de commentaire reste `commentVisibleTo ∧
recipeVisibleTo` : les commentaires, votes et favoris héritent sans changement de leurs stores
    Drizzle.
- **Portée de liste distincte de la portée par identifiant** (décision de l'utilisateur sur
  l'admin, encodée dans les types, pas dans un `if`) :
  - `AudienceScope = public | member(u)` ; `ReadScope = AudienceScope | unrestricted` (lectures
    **par identifiant** : fiche, commentaires, votes, existence pour écrire, `writeAsAuthor`,
    modération) ; `ListScope = AudienceScope | moderator(u)` (lectures **de liste** :
    `RecipeStore.getAll`, `pageInGroup`, `FavoriteStore.list` et `merge`).
  - `readScopeOf(viewer)` inchangé (admin → `unrestricted`) ; nouveau `listScopeOf(viewer)` (admin
    → `moderator(viewer.id)`, sinon comme `readScopeOf`).
  - Les signatures de liste prennent `ListScope` : passer `UNRESTRICTED_SCOPE` ou `readScopeOf(…)` à
    `getAll` **ne compile pas** ; un futur port de liste doit choisir `ListScope` (test de type).
    Les écrans de modération gardent leurs lectures dédiées (`listHidden`, `getById` en
    `UNRESTRICTED_SCOPE`).
  - Conséquences : catalogue, recherche, « Titres similaires », héros et « Mes favoris » (tous
    dérivés de `GET /api/recipes` côté front) n'exposent à l'admin que les recettes de ses propres
    groupes ; `GET /api/recipes/:id` et les retours d'une recette restent sans restriction pour lui.
    Un favori posé par l'admin sur une recette de groupe ouverte par identifiant n'apparaît pas
    dans « Mes favoris » s'il n'est pas membre (liste), ce qui est voulu.
  - Aucune route front n'ouvre aujourd'hui une fiche par URL : l'accès « par lien direct » de l'admin
    est celui de l'API et des écrans de modération ; une route de fiche reste hors périmètre.
- **Groupes du lecteur** (point 2 du brief, tranché) : **sous-requête non corrélée** `group_id IN
(SELECT group_id FROM group_members WHERE user_id = $u)` dans la même instruction. Postgres
  l'évalue une fois par instruction (sous-plan haché, ≤ 10 lignes par le quota, index
  `group_members_user_id_idx`) : aucun aller-retour supplémentaire, aucun N+1, exacte à l'instant de
  l'instruction (y compris dans les `INSERT … SELECT` d'ADR-0015). Rejeté : liste d'ids chargée par
  requête dans `ReadScope` (un aller-retour Neon de plus sur **chaque** requête connectée,
  `readScopeOf` deviendrait asynchrone, liste périmée face aux écritures transactionnelles) ;
  `EXISTS` corrélé (équivalent sur une fiche, moins bon sur le balayage du catalogue).
- **Mémoire** : le store mémoire des recettes reçoit un port synchrone `GroupDirectory`
  (`isMember(groupId, userId)`, `nameOf(groupId)`) ; le store mémoire des groupes reçoit un port
  synchrone `GroupRecipeRelease` (`privatize(groupId, author: UserId | 'every-author')`). Les deux
  sont câblés par une fabrique unique `createInMemoryRecipesAndGroups()` (compose, `test-app`) ;
  `createInMemoryStore()` / `createInMemoryGroupStore()` seuls gardent leur signature (défauts :
  personne n'est membre de rien / aucune recette à libérer) — aucun test existant ne casse.
  Les stores mémoire de commentaires, votes et favoris passent déjà par `recipes.getById(scope)` /
  `getAll(scope)` : ils héritent.
- **Privatisation transactionnelle** (CA7, point 3) : dans le store Drizzle des groupes, chaque
  transaction qui retire une adhésion exécute, **après** le verrou du groupe et **avant** le
  `DELETE`, `privatizeGroupRecipes(tx, groupId, auteur | 'every-author')` (`server/db/visibility.ts`) :
  `UPDATE recipes SET visibility = 'private', group_id = NULL WHERE group_id = $g [AND owner_id = $u]`.
  Ordre des verrous inchangé et étendu : (a) verrou consultatif de quota, (b) groupe `FOR UPDATE`,
  (c) lignes de `recipes`, (d) adhésions / groupe. Cas :
  - `leave` → `leave` : recettes du partant ; `transfer` : recettes du partant ; `delete-group` :
    `every-author` ;
  - `removeMember` → recettes du membre retiré ; `remove` (suppression du groupe) → `every-author` ;
  - `leaveAll` (effacement de compte, utilisateur et admin) hérite de `leave`.
- **Invariant tenu par la base** : clé étrangère composite `recipes(group_id, owner_id) →
group_members(group_id, user_id)` (`MATCH SIMPLE`, `ON DELETE NO ACTION`). Une recette de groupe
  dont l'auteur n'est pas membre est **non représentable** : un chemin qui retirerait une adhésion
  sans privatiser échoue (violation de clé, 500) au lieu de fuiter. C'est la défense en profondeur
  qui rend un oubli de CA7 bruyant, pas silencieux. La cascade `users → recipes` et `users →
group_members` d'une même suppression passe (contrôle en fin d'instruction).
- **Écritures vers un groupe** (création pour un groupe, réservation) : `transact` → groupe
  `FOR UPDATE` → relecture de l'adhésion de l'auteur → écriture conditionnelle. Même ordre (groupe
  avant recettes) que les départs : aucune course « je réserve pendant que je quitte », aucun
  interblocage. **Publier** est une instruction unique sur le driver HTTP (`UPDATE … WHERE id AND
owner_id`), sans verrou de groupe : sortir d'un groupe ne viole aucun invariant.
- **Front** : badge et formulaire touchent du code initial ; tout le reste est lazy. La route
  `recettes/nouvelle` passe en `loadComponent` (aujourd'hui importée statiquement par
  `app.routes.ts`) : le champ « Visible par » et le gateway des groupes qu'il tire ne pèsent pas sur
  le bundle initial, qui **baisse** (le formulaire de 669 lignes en sort). Les actions de la fiche
  sont un composant `@defer (on immediate)` à fournisseurs locaux (précédent `RecipeModeration`).
- **Frontière presenter / view-model** : fonctions pures (précédent specs 004, 012, 013, pas de
  classe presenter) — `visibilityLabel` (`shared/ui`), `toGroupOptions`, `publicationRequest`
  (`features/recipe-visibility/domain`), `toGroupRecipeCard` (`features/groups/domain`) ; les facades
  portent les `computed` d'écran ; les composants ne gardent que la glue DOM (focus, dialogue).
- **Décomposition** : `VisibilityBadge` (présentationnel) ; `VisibleToField` (contrôle) ;
  `RecipeVisibilityPanel` (statut + 2 boutons) + `ReserveDialog` ; `GroupRecipes` (titre, liste,
  état vide, « Afficher plus »). Aucun composant ne mêle dérivation et interaction DOM.
- **Landmarks** : aucun nouveau landmark ; `GroupRecipes` est une `<section aria-labelledby>` avec
  `h2` dans la section de `GroupPage` ; le panneau de la fiche est un `role="group"` nommé
  (précédent `RecipeModeration`).

### 2. Fichiers à créer / modifier

Serveur :

| Fichier                                                                                      | Action              | Rôle                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/db/schema.ts`                                                                        | modifier            | `recipes.visibility`, `recipes.groupId`, 3 `CHECK`, FK composite, index de page de groupe (§ 3).                                                                                                                                                                                                                                      |
| `server/db/migrations/0011_*.sql` + `meta/0011_snapshot.json` + `meta/_journal.json`         | générer             | `pnpm db:generate`, jamais écrits à la main ; SQL relu contre le contrat § 3.                                                                                                                                                                                                                                                         |
| `server/db/migrations.spec.ts`                                                               | modifier (qa)       | Colonnes, défaut, contraintes, FK, index, 0000 → 0011 sans perte, recettes existantes publiques.                                                                                                                                                                                                                                      |
| `server/recipes/recipe-audience.ts`                                                          | créer               | `StoredAudienceSchema` (union discriminée), `VisibilityChange`, `canReadRecipe(scope, recette, isMember)` (pur), `GroupDirectory`, `GroupRecipeRelease`, constantes `NO_GROUPS`, `NO_GROUP_RECIPES`.                                                                                                                                  |
| `server/moderation/read-scope.ts`                                                            | modifier            | `AudienceScope`, `ReadScope` (par identifiant), `ListScope` (listes, variante `moderator(u)`), `listScopeOf(viewer)` ; `readScopeOf` et `isVisibleTo` inchangés.                                                                                                                                                                      |
| `server/db/visibility.ts`                                                                    | modifier            | `recipeVisibleTo(scope: ReadScope \| ListScope)` étendu (§ 1, variante `moderator`) ; `privatizeGroupRecipes(tx, groupId, author)`.                                                                                                                                                                                                   |
| `server/store.ts`                                                                            | modifier            | `StoredRecipeSchema.audience` ; port : `getAll(scope: ListScope)`, `createInGroup`, `publish`, `reserveForGroup`, `pageInGroup` (§ 3) ; `InMemoryStore(directory = NO_GROUPS)` ; `privatize` interne.                                                                                                                                 |
| `server/db/drizzle-store.ts`                                                                 | modifier            | `createDrizzleStore(db, transact)` ; sélection commune avec `LEFT JOIN groups` (nom du groupe) ; écritures relues par `getById(id, UNRESTRICTED_SCOPE)` (précédent store de commentaires) ; `toRow` traduit `audience`.                                                                                                               |
| `server/db/seed-data.ts`                                                                     | modifier            | `audience: { kind: 'public' }` pour les recettes de démonstration.                                                                                                                                                                                                                                                                    |
| `server/pagination/keyset-cursor.ts`                                                         | créer (`git mv`)    | Déplacement de `server/feedback/comment-cursor.ts` (type `KeysetCursor`) : second consommateur, même forme `{ createdAt, id }` ; imports du flux de commentaires mis à jour, aucun changement de comportement.                                                                                                                        |
| `server/groups/group-store.ts`                                                               | modifier            | `createInMemoryGroupStore(release = NO_GROUP_RECIPES)` : privatisation synchrone avant chaque retrait d'adhésion ; l'implémentation mémoire expose `GroupDirectory`.                                                                                                                                                                  |
| `server/groups/in-memory-recipes-and-groups.ts`                                              | créer               | `createInMemoryRecipesAndGroups(): { store; groups }` (câblage croisé des deux ports).                                                                                                                                                                                                                                                |
| `server/db/drizzle-group-store.ts`                                                           | modifier            | `privatizeGroupRecipes` dans `leave`, `removeMember`, `remove` (§ 1, ordre des verrous).                                                                                                                                                                                                                                              |
| `server/recipes/visibility-routes.ts`                                                        | créer               | `PUT /api/recipes/:id/visibility` (§ 4), monté par `app.ts` ; réutilise `writeAsAuthor` (exporté depuis `app.ts` vers `server/recipes/write-as-author.ts`, déplacement sans changement).                                                                                                                                              |
| `server/favorites/favorite-store.ts`, `server/db/drizzle-favorite-store.ts`                  | modifier            | `list` et `merge` prennent `ListScope` (`add` garde `ReadScope`).                                                                                                                                                                                                                                                                     |
| `server/recipes/write-as-author.ts`                                                          | créer (déplacement) | `writeAsAuthor` sorti de `app.ts` : second consommateur.                                                                                                                                                                                                                                                                              |
| `server/recipes/recipe-view.ts`                                                              | modifier            | `visibility` de la vue dérivée de `audience`.                                                                                                                                                                                                                                                                                         |
| `server/groups/group-routes.ts`                                                              | modifier            | `GET /groups/:id/recipes` (dépendance `store` déjà dans `deps`), portée `listScopeOf`.                                                                                                                                                                                                                                                |
| `server/app.ts`                                                                              | modifier            | `POST /api/recipes` valide `NewRecipeRequestSchema`, aiguille `visibleTo` (`assertNever`) ; `GET /api/recipes`, `GET /api/me/favorites` et `POST /api/me/favorites/merge` passent à `listScopeOf` ; budget `recipe-visibility` ; montage des routes de visibilité.                                                                    |
| `server/compose.ts`                                                                          | modifier            | Drizzle : `transact` partagé entre `createDrizzleStore` et `createDrizzleGroupStore` ; mémoire : `createInMemoryRecipesAndGroups()`.                                                                                                                                                                                                  |
| `server/testing/test-app.ts`, `server/testing/groups.ts`, `server/testing/recipe-builder.ts` | modifier (qa)       | Paire mémoire par défaut ; scène PGlite avec store de recettes Drizzle ; builders `aGroupRecipe`, `aPrivateRecipe`.                                                                                                                                                                                                                   |
| Specs (qa)                                                                                   | créer/modifier      | `server/store.spec.ts` (matrice), `server/comment-store.spec.ts`, `server/vote-store.spec.ts`, `server/favorite-store.spec.ts`, `server/group-store.spec.ts`, `server/recipes/group-recipe-reads.spec.ts` (balayage + inventaire), `server/recipes/visibility-routes.spec.ts`, `server/moderation/read-scope.spec.ts` (test de type). |

Partagé :

| Fichier                                                         | Action        | Rôle                                                                                                      |
| --------------------------------------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------- |
| `src/app/core/models/recipe-visibility.model.ts` (+ `.spec.ts`) | créer         | `RecipeVisibilitySchema`, `VisibleToSchema`, `GroupRecipePageSchema`, `GroupRecipePageQuerySchema` (§ 3). |
| `src/app/core/models/recipe.model.ts`                           | modifier      | `RecipeSchema.visibility` ; `NewRecipeRequestSchema`.                                                     |
| `src/app/features/recipes/testing/recipe.builder.ts`            | modifier (qa) | `visibility: { kind: 'public' }` par défaut ; `aGroupRecipe(group)`, `aPrivateRecipe()`.                  |

Front :

| Fichier                                                                                                           | Action                | Rôle                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/app.routes.ts`                                                                                           | modifier              | `recettes/nouvelle` en `loadComponent` (plus d'import statique).                                                                                         |
| `src/app/shared/ui/visibility-label.ts` (+ spec)                                                                  | créer                 | Pur : `visibilityLabel(visibility, { showPublic })` → `{ icon, text } \| null`.                                                                          |
| `src/app/shared/ui/visibility-badge.ts`                                                                           | créer                 | `VisibilityBadge` présentationnel (précédent `HiddenNotice`) : `users-three` + « Groupe X », `lock` + « Privée », « Publique » si `showPublic`.          |
| `src/app/features/recipes/ui/catalog-results.ts`, `src/app/components/row-slider/row-slider.ts`                   | modifier              | Badge sur les cartes (CA3).                                                                                                                              |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts`                                                   | modifier              | Badge sous le titre ; `@defer (on immediate)` `RecipeVisibilityPanel` si `canEdit && visibility.kind !== 'public'`.                                      |
| `src/app/features/account/ui/my-recipes-page.ts`                                                                  | modifier              | Badge `showPublic` par recette (CA4).                                                                                                                    |
| `src/app/core/services/recipe.service.ts`                                                                         | modifier              | `createRecipe(request: NewRecipeRequest)` ; toast « partagée avec « X » » pour un groupe.                                                                |
| `src/app/features/recipes/domain/gateways/recipe.gateway.ts`, `infra/http-recipe.gateway.ts`                      | modifier              | `create(request: NewRecipeRequest)`.                                                                                                                     |
| `src/app/components/add-recipe-modal/add-recipe-modal.ts`                                                         | modifier              | `visibleTo = signal<VisibleTo>({ kind: 'public' })`, `<app-visible-to-field [(value)]>`, envoi de `visibleTo`, export par défaut pour `loadComponent`.   |
| `src/app/features/recipe-visibility/domain/recipe-visibility.gateway.ts`                                          | créer                 | Port `RecipeVisibilityGateway.change(id, target: VisibleTo): Observable<Recipe>`.                                                                        |
| `src/app/features/recipe-visibility/infra/http-recipe-visibility.gateway.ts` (+ spec)                             | créer                 | `PUT /api/recipes/:id/visibility`, Zod sur la réponse, id par `encodeURIComponent`.                                                                      |
| `src/app/features/recipe-visibility/domain/group-options.ts` (+ spec)                                             | créer                 | `toGroupOptions(summaries)` : `{ id, name }` triés par nom (`localeCompare('fr')`).                                                                      |
| `src/app/features/recipe-visibility/domain/visibility-confirmations.ts` (+ spec)                                  | créer                 | `publicationRequest(recipe)` (`ConfirmationRequest`).                                                                                                    |
| `src/app/features/recipe-visibility/visibility-notices.ts` (+ spec)                                               | créer                 | Toasts, `visibilityFailureNotice(cause)` (codes § 4, puis `failureNotice`) — à la racine de la feature (dépend de `core/http`).                          |
| `src/app/features/recipe-visibility/my-group-options.ts`                                                          | créer                 | `MyGroupOptions` (`@Injectable()`, fourni par composant) : `rxResource(GroupsGateway.list)` → `options`, `status`.                                       |
| `src/app/features/recipe-visibility/recipe-visibility.facade.ts`                                                  | créer                 | `RecipeVisibilityFacade` : `publish(recipe)`, `reserve(recipe, groupId)` (mécanique `perform` de `ModerationFacade`).                                    |
| `src/app/features/recipe-visibility/ui/visible-to-field.ts` (+ spec)                                              | créer                 | `VisibleToField` : `FormValueControl<VisibleTo>` (`value = model()`), `<select>` natif ; fournit `MyGroupOptions` + `GroupsGateway → HttpGroupsGateway`. |
| `src/app/features/recipe-visibility/ui/recipe-visibility-panel.ts` (+ spec)                                       | créer                 | Statut + « Rendre publique » + « Réserver à un groupe » (privée) ; fournisseurs locaux.                                                                  |
| `src/app/features/recipe-visibility/ui/reserve-dialog.ts` (+ spec)                                                | créer                 | `dialog[appModalDialog]`, Signal Forms (`form`, `[formRoot]`, `[formField]`, groupe requis), précédent `GroupFormDialog`.                                |
| `src/app/features/groups/domain/groups.gateway.ts`, `infra/http-groups.gateway.ts`                                | modifier              | `recipes(id, cursor: string \| null): Observable<GroupRecipePage>`.                                                                                      |
| `src/app/features/groups/domain/group-recipe-card.ts` (+ spec)                                                    | créer                 | `toGroupRecipeCard(recipe)` : `{ id, title, imageUrl, category, minutesLabel, hidden }` (réutilise `totalMinutes`).                                      |
| `src/app/features/groups/group-recipes.facade.ts`                                                                 | créer                 | `GroupRecipesFacade` (`@Injectable()`, fournie par `GroupRecipes`) : pages cumulées, `loadMore()`, état (précédent `RecipeCommentsFacade`).              |
| `src/app/features/groups/ui/group-recipes.ts` (+ spec)                                                            | créer                 | Section « Recettes du groupe » dans `GroupPage`.                                                                                                         |
| `src/app/features/groups/ui/group-page.ts`                                                                        | modifier              | `<app-group-recipes [groupId]>` après la description.                                                                                                    |
| `src/app/features/groups/group.facade.ts`, `invitation.facade.ts`                                                 | modifier              | `RecipeService.reloadCatalogue()` après départ, retrait, suppression, adhésion réussis.                                                                  |
| `src/app/features/groups/testing/groups-http.ts`, `src/app/features/recipe-visibility/testing/visibility-http.ts` | modifier / créer (qa) | `aGroupRecipePage`, matchers de requêtes.                                                                                                                |

### 3. Modèles de données

**Base (`server/db/schema.ts`, table `recipes`)** :

```ts
groupId: text('group_id'),
visibility: text('visibility').$type<RecipeVisibilityKind>().notNull().default('public'),
// extra config
check('recipes_visibility_check', sql`${t.visibility} IN ('public', 'group', 'private')`),
check('recipes_group_visibility_check', sql`(${t.visibility} = 'group') = (${t.groupId} IS NOT NULL)`),
check('recipes_restricted_owner_check', sql`${t.visibility} = 'public' OR ${t.ownerId} IS NOT NULL`),
foreignKey({
  name: 'recipes_group_author_membership_fk',
  columns: [t.groupId, t.ownerId],
  foreignColumns: [groupMembers.groupId, groupMembers.userId],
}), // ON DELETE NO ACTION (défaut) : voulu
index('recipes_group_page_idx')
  .on(t.groupId, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst())
  .where(sql`${t.groupId} IS NOT NULL`),
```

- États représentables, et seulement eux : `public` (pas de groupe), `group` (groupe **dont l'auteur
  est membre**), `private` (pas de groupe, auteur obligatoire). Une recette de démonstration
  (`owner_id NULL`) ne peut être que publique.
- `groupMembers` est déclaré après `recipes` : la config étendue est évaluée paresseusement par
  Drizzle ; si l'ordre gêne le typecheck ou le lint, déplacer `groups` / `groupMembers` avant
  `recipes` (aucun effet SQL).
- **Contrat SQL attendu de `0011`** : `ADD COLUMN "group_id" text`, `ADD COLUMN "visibility" text
DEFAULT 'public' NOT NULL` (défaut constant : métadonnée seule, aucune réécriture), une FK
  composite, un index partiel, trois `CHECK`. **Aucun** `DROP`, aucun changement de colonne
  existante. Le défaut reste (l'ancien code insère des recettes publiques).
- **Index** : `recipes_group_page_idx` sert la page du groupe (lecture par clé, sans tri) **et** la
  vérification de la FK à chaque retrait d'adhésion (préfixe `group_id`). Le catalogue n'a pas
  d'index nouveau : il balaie déjà toutes les recettes (dette existante, non paginé) ; le filtre
  d'audience y ajoute une comparaison par ligne et un sous-plan haché unique.

**Schémas partagés** (`src/app/core/models/recipe-visibility.model.ts`, `.readonly()` sur les sorties) :

- `RecipeVisibilitySchema = z.discriminatedUnion('kind', [{ kind: 'public' }, { kind: 'group',
groupId: z.uuid(), groupName: z.string().min(1).max(GROUP_NAME_MAX) }, { kind: 'private' }])`.
- `VisibleToSchema = z.discriminatedUnion('kind', [{ kind: 'public' }, { kind: 'group', groupId:
z.uuid() }])` — sert à la création **et** au changement de visibilité. La cible « privée » n'existe
  pas dans le type : on ne rend pas une recette privée à la main (contrainte structurelle encodée,
  pas de garde runtime).
- `RecipeSchema` (`recipe.model.ts`) : `+ visibility: RecipeVisibilitySchema` (requis).
- `NewRecipeRequestSchema = CreateRecipeSchema.extend({ visibleTo: VisibleToSchema.default({ kind:
'public' }) })` : `CreateRecipeSchema` / `CreateRecipeInput` restent le contenu seul (l'importer et
  `parseRecipeHtml` ne changent pas) ; un client sans `visibleTo` crée une recette publique.
- `GroupRecipePageSchema = { items: array(RecipeSchema).readonly(), nextCursor: string | null }` ;
  `GroupRecipePageQuerySchema = { cursor?: string 1..200, limit: coerce int 1..48, défaut 12 }`
  (calque de `CommentPageQuerySchema`).

**Serveur** :

- `StoredAudienceSchema = z.discriminatedUnion('kind', [{ kind: 'public' }, { kind: 'group',
groupId: GroupIdSchema, groupName }, { kind: 'private' }])` ; `StoredRecipeSchema = … .extend({
audience })`. Drizzle : `visibility`, `group_id`, `groups.name` (jointure gauche) → revalidés par Zod
  (une incohérence lève, elle ne sort pas).
- `canReadRecipe(scope: ReadScope | ListScope, { hiddenAt, authorId, audience }, isMember: (groupId) => boolean)` (pur,
  mémoire) : traduction exacte du prédicat SQL du § 1 ; s'appuie sur `isVisibleTo` pour le masquage.
- Port `RecipeStore` (ajouts ; aucune méthode existante ne change de signature) :

```ts
/** `null` : groupe inconnu ou dont l'auteur n'est pas membre — rien n'est créé. */
createInGroup(data: CreateRecipeInput, ownerId: UserId, groupId: GroupId): Promise<StoredRecipe | null>;
/** Idempotent ; `null` si la recette n'existe plus ou n'est pas à `ownerId`. */
publish(id: string, ownerId: UserId): Promise<StoredRecipe | null>;
reserveForGroup(id: string, ownerId: UserId, groupId: GroupId): Promise<ReservationOutcome>;
pageInGroup(groupId: GroupId, request: Readonly<{ after: KeysetCursor | null; limit: number }>, scope: ListScope): Promise<StoredRecipePage>;
// et : getAll(scope: ListScope) (seule signature existante qui change de type de portée)
```

- `ReservationOutcome = { kind: 'reserved'; recipe } | { kind: 'not-private' } | { kind:
'group-unavailable' } | { kind: 'not-found' }` (`assertNever` dans le handler).
- `createInGroup` renvoie `null` plutôt qu'une issue : c'est le contrat de
  `withPhotoReleasedOnFailure` (un `null` libère la photo associée), réutilisé tel quel.
- `create(data, ownerId)` reste la création **publique** (signature inchangée : pas de paramètre
  d'audience optionnel qui ferait d'un oubli une recette publique ; la route aiguille explicitement).
- `pageInGroup` : `group_id = $g AND recipeVisibleTo(scope)`, `ORDER BY created_at DESC, id DESC`,
  `limit + 1`, curseur `(created_at, id) < (…)` (précédent `page` des commentaires). Les dates de
  recette sont écrites par le store en millisecondes : le curseur JSON les reproduit exactement.

**Immutabilité** : `readonly` partout ; facades exposées en `Signal<T>` (`computed` /
`.asReadonly()`) ; pages cumulées par nouvelle valeur (`[...items, ...page.items]`).

### 4. API, réactivité et comportements

Chaîne : débit → `signedIn` → `validate(param)` → `validate(json)` → `writeAsAuthor` (404 avant 403,
portée du lecteur) → store. Lectures en `cache-control: no-store`. Erreurs RFC 9457.

| Route                             | Débit                      | Réponses                                                                                                                                                                          |
| --------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/recipes`               | `write` (inchangé)         | 201 `Recipe` ; 400 ; 401 ; 422 `GROUP_UNAVAILABLE` (groupe inconnu ou non-membre, corps identique) ; 422 photo (inchangé) ; 429.                                                  |
| `PUT /api/recipes/:id/visibility` | `recipe-visibility` 10/min | 200 `Recipe` ; 400 ; 401 ; 403 (auteur seul, titre existant) ; 404 ; 409 `RECIPE_NOT_PRIVATE` (cible groupe, recette publique ou déjà de groupe) ; 422 `GROUP_UNAVAILABLE` ; 429. |
| `GET /api/groups/:id/recipes`     | —                          | 200 `GroupRecipePage` ; 400 (curseur invalide, `INVALID_CURSOR` comme les commentaires) ; 401 ; 404 (inconnu, non-membre, id non UUID).                                           |

- **Publier** : corps `{ kind: 'public' }` ; idempotent (200 sur une recette déjà publique). Définitif
  par construction : aucune transition `public → group` n'est acceptée (409).
- **Réserver** : corps `{ kind: 'group', groupId }` ; seulement depuis `private`. Dans `transact` :
  groupe `FOR UPDATE` → adhésion de l'auteur relue → `UPDATE recipes SET visibility = 'group',
group_id = $g WHERE id = $id AND owner_id = $u AND visibility = 'private'` → issue.
- **Créer pour un groupe** : photo associée d'abord (inchangé), puis `createInGroup` dans
  `withPhotoReleasedOnFailure` ; `null` → photo libérée, 422 `GROUP_UNAVAILABLE`.
- **Sans fuite d'existence d'un groupe** : un `groupId` inconnu, d'un groupe dont la personne n'est
  pas membre, ou d'un groupe supprimé entre-temps donne **le même** 422 (corps comparés en test) ;
  un `groupId` mal formé donne le 400 de validation, sans rien révéler.
- **Débit** : `recipe-visibility` 10/min par IP (un changement de visibilité est rare ; borne le
  sondage de `groupId`). La création garde `write`.
- **Vues** : `toRecipeView` dérive `visibility` de `audience` ; `GET /api/me/recipes` l'expose donc
  sans changement de route (CA4).
- **Journaux** : aucun événement d'audit (action d'auteur, pas d'administration).

**Inventaire exhaustif des lectures** (base du test transverse, § 8) :

| #   | Chemin                                                                                                     | Lecture                                       | Portée                               |
| --- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------ |
| 1   | `GET /api/recipes` (catalogue, `q`, `category` ; front : similaires, « Mes favoris », héros)               | `store.getAll`                                | **liste**                            |
| 2   | `GET /api/recipes/:id`                                                                                     | `store.getById`                               | lecteur                              |
| 3   | `PUT` / `DELETE /api/recipes/:id`, `PUT /api/recipes/:id/visibility`, `POST /api/recipes/:id/copies` (T10) | `writeAsAuthor` → `store.getById`             | lecteur (404 avant 403)              |
| 4   | `GET /api/recipes/:id/comments`                                                                            | `store.getById` + `comments.page`             | lecteur                              |
| 5   | `POST /api/recipes/:id/comments`                                                                           | `comments.create` (`INSERT … SELECT … WHERE`) | lecteur                              |
| 6   | `PATCH` / `DELETE /api/comments/:id`                                                                       | `comments.getById` + `store.getById`          | lecteur                              |
| 7   | `GET /api/recipes/:id/votes`, `PUT` / `DELETE …/vote`                                                      | `votes.tally` / `votes.cast`                  | lecteur                              |
| 8   | `GET /api/me/favorites`, `PUT /api/me/favorites/:id`, `POST …/merge`                                       | `favorites.list` / `merge` ; `add`            | **liste** ; lecteur                  |
| 9   | `GET /api/groups/:id/recipes`                                                                              | `groups.getForMember` + `store.pageInGroup`   | adhésion puis **liste**              |
| 10  | `GET /api/me/recipes`                                                                                      | `store.listOwnedBy`                           | auteur par construction              |
| 11  | `/api/admin/**` (modération, contenus masqués)                                                             | `UNRESTRICTED_SCOPE`                          | admin                                |
| 12  | `DELETE /api/me/favorites/:id`, retrait de vote                                                            | aucune lecture rendue (204 constant)          | sans oracle                          |
| 13  | `/photos/:folder/:file`                                                                                    | aucune                                        | **non filtré** (risque accepté, § 9) |

**Front — réactivité et comportements** (signals d'abord ; `rxResource` + `firstValueFrom`) :

- `VisibleToField` : `value = model<VisibleTo>({ kind: 'public' })` ; options « Tout le monde » puis
  les groupes (`MyGroupOptions.options`) ; sélection d'un groupe → `{ kind: 'group', groupId }`.
  Lecture des groupes en échec : seule « Tout le monde » reste, message inline « Vos groupes n’ont
  pas pu être chargés. » ; aucun groupe : aide « Rejoignez ou créez un groupe pour partager une
  recette en privé. » (lien `/groupes`).
- `AddRecipeModalComponent` : `visibleTo` joint à l'envoi (`NewRecipeRequestSchema.safeParse`) ;
  422 `GROUP_UNAVAILABLE` → toast d'échec, formulaire conservé (comportement d'échec existant).
- `RecipeService.createRecipe` : toast « Recette « X » partagée avec « Groupe ». » pour une recette
  de groupe, message existant sinon.
- `RecipeVisibilityFacade` (`@Injectable()`, fournie par `RecipeVisibilityPanel`) : `publish`
  (confirmation → requête → `RecipeService.replaceRecipe(updated)` → toast), `reserve(groupId)`
  (dialogue → requête → `replaceRecipe` → toast) ; exclusives ; `PendingTasks` ouverte **après** la
  confirmation (précédent `ModerationFacade`) ; 404 → `forgetRecipe` + toast `warning`.
- `GroupRecipesFacade` : première page par `rxResource({ params: groupId })`, pages suivantes
  cumulées dans un `linkedSignal` remis à zéro au changement de groupe ; `loadMore()` exclusif ;
  états `loading | failed | empty | ready`. Clic sur une carte →
  `RecipeService.openRecipeDetail(recipe)` (fiche du shell).
- `GroupFacade` / `InvitationFacade` : `RecipeService.reloadCatalogue()` après départ, retrait,
  suppression du groupe et adhésion réussis (le catalogue en mémoire n'expose plus, ou expose
  désormais, les recettes du groupe ; le serveur reste seul juge).

### 5. État partagé & coordination

- **`RecipeVisibilityFacade`**, **`GroupRecipesFacade`** : facades instance-scopées à leur composant
  (coordonnent gateway, confirmation, notifications, `RecipeService`). Jamais suffixées `Store`.
- **`MyGroupOptions`** : facade de lecture fournie par composant (`VisibleToField`,
  `RecipeVisibilityPanel`) ; aucun état partagé entre composants non liés (seuil de store non
  atteint).
- **`RecipeService`** (root, existant) reste la source du catalogue ; on n'y ajoute que la variante
  de toast et le type d'entrée.
- **Gateways** : `RecipeVisibilityGateway` (port, `features/recipe-visibility/domain`) ;
  `GroupsGateway.recipes` (port existant étendu) ; `RecipeGateway.create(NewRecipeRequest)`.
- **Serveur** : `RecipeStore` / `GroupStore` restent les gateways de persistance injectés dans
  `createApp` ; `GroupDirectory` / `GroupRecipeRelease` sont des ports **mémoire seulement** (le
  Drizzle exprime la même chose en SQL dans la transaction) ; `Transact` est injecté aux deux stores
  Drizzle.
- **Frontières** : `domain/**` n'importe ni `@angular/*` ni `core/http` (`visibility-confirmations.ts`
  n'importe que le type `ConfirmationRequest`, précédent `group-confirmations.ts`) ; tout ce qui
  dépend de `failureNotice` vit à la racine de la feature ; `shared/ui/**` n'accède ni au HTTP ni au
  stockage (`VisibilityBadge` est purement présentationnel).

### 6. Accessibilité, sécurité, rendu

- **Badge** : texte toujours présent (« Groupe Famille Martin », « Privée », « Publique »), icône
  `aria-hidden` ; jamais la couleur seule ; nom de groupe interpolé (saisi par des tiers, jamais
  `[innerHTML]`) et tronqué visuellement (`max-w` + `truncate`) avec le nom complet en
  `title` **et** en texte accessible.
- **Champ « Visible par »** : `<label for>` « Visible par », `<select>` natif (clavier natif),
  `aria-describedby` vers l'aide ; placé avant le pied du formulaire.
- **Fiche** : panneau `role="group"` `aria-label="Visibilité"`, phrase d'état (« Visible des membres
  de « X » » / « Privée : vous seul la voyez »), boutons nommés, `aria-describedby` vers le titre de
  la recette (précédent `RecipeModeration`). Confirmation de publication (`ConfirmationFacade`) :
  titre « Rendre « X » publique ? », texte « Tout le monde pourra la voir, avec ses commentaires et
  ses votes. Cette action est définitive. », bouton « Rendre publique ». `ReserveDialog` : titre
  « Réserver à un groupe », `fieldset`/`legend` ou `<select>` étiqueté, focus initial sur le
  champ, erreur « Choisissez un groupe. », retour du focus à l'ouvreur.
- **Page du groupe** : `h2` « Recettes du groupe » (`tabindex="-1"`), liste `<ul>` de boutons
  (titre, catégorie, durée, badge « Masqué » si masquée pour l'auteur), « Afficher plus de
  recettes » (`aria-describedby` vers le compteur), statut `role="status"` pendant le chargement,
  état vide « Aucune recette n’est encore partagée avec ce groupe. », erreur inline + « Réessayer ».
  Après « Afficher plus », le focus va à la première carte ajoutée.
- **Toasts** (`success`) : « Recette publiée : tout le monde peut la voir. », « Recette réservée à
  « X ». », « Recette « X » partagée avec « Groupe ». ». Échecs (`visibilityFailureNotice`) :
  `RECIPE_NOT_PRIVATE` « Seule une recette privée peut être réservée à un groupe. »,
  `GROUP_UNAVAILABLE` « Ce groupe n’est plus disponible. », 404 « Cette recette n’existe plus. »
  (`warning`), sinon `failureNotice`.
- **Contrastes** — paires **reprises** des tableaux calculés des specs 004 § 6 / 013 § 6 (OKLCH de
  `node_modules/tailwindcss/theme.css` → sRGB → luminance WCAG, `(L1 + 0,05) / (L2 + 0,05)`) ;
  aucune nouvelle paire :

  | Usage                                     | Couleurs                            | Ratio        | Seuil |
  | ----------------------------------------- | ----------------------------------- | ------------ | ----- |
  | Badge de visibilité, boutons secondaires  | `zinc-200` / `zinc-800`             | 11,74        | 4,5   |
  | Bouton « Rendre publique » (confirmation) | `white` / `red-600`                 | 4,77         | 4,5   |
  | Textes d'état, listes du groupe           | `zinc-300` · `zinc-400` / `#141414` | 12,46 · 7,02 | 4,5   |

  Le badge pose son propre fond opaque `zinc-800` (jamais de texte sur l'image). Toute autre paire
  introduite au GREEN se calcule par la même formule et s'ajoute ici.

- `focus-visible:outline-2 outline-white` ; nouveaux `:hover` sous `@media (hover: hover)`.
- **Sécurité** : identité du `Viewer` serveur seule (l'auteur n'est jamais lu d'un corps) ; 404 sans
  fuite pour une recette invisible ; 422 identique pour tout groupe indisponible ; CSRF `Origin`,
  `bodyLimit` inchangés ; `no-store` sur la page de groupe.
- **Poids** : bundle initial **mesuré avant / après** chaque tranche front (`pnpm build`) ; attendu
  en baisse (formulaire sorti du chargement initial) ; tolérance : aucune hausse au-delà de 1 kB
  par rapport à 669,49 kB, avertissement à 750 kB inchangé.

### 7. Bibliothèques

Aucune dépendance ajoutée. Réutilisés : Drizzle (`foreignKey`, `.for('update')`, `INSERT …
SELECT`), `Transact` / `neonTransactions` (ADR-0018), Zod 4, Hono, `@angular/forms/signals`
(`form`, `FormValueControl`, `validateStandardSchema`), `rxResource`, `ModalDialog`,
`ConfirmationFacade`, `NotificationStore`, `totalMinutes`, icônes `users-three` et `lock` déjà dans
le sprite (aucun `pnpm icons:build`).

### 8. Stratégie de test (contrat pour `qa`)

- **Matrice de visibilité** (ADR-0017, étendue) dans **chaque** suite de contrat (mémoire + PGlite
  migré) : recettes `public`, `group(G)`, `private`, chacune masquée ou non ; lecteurs : visiteur,
  membre hors groupe, membre de G, ex-membre de G, auteur, admin **par identifiant**
  (`unrestricted`), admin **en liste** (`moderator`, membre ou non de G) ; ensembles attendus écrits
  en clair (l'admin non membre ne voit en liste ni la recette de groupe ni la privée d'autrui, mais
  voit les recettes publiques masquées). Suites : `store.spec.ts` (`getAll`, `getById`, `pageInGroup`), `comment-store.spec.ts`
  (`page`, `getById`, `create`), `vote-store.spec.ts` (`tally`, `cast`), `favorite-store.spec.ts`
  (`list`, `add`, `merge`). L'équivalence `canReadRecipe` ↔ `recipeVisibleTo` est prouvée par la
  même matrice sur les deux implémentations.
- **Balayage transverse des routes** (`server/recipes/group-recipe-reads.spec.ts`, `app.request()`,
  sessions réelles) : `it.each` sur **chaque ligne 1–9** de l'inventaire § 4 × lecteurs ci-dessus,
  sur une recette de groupe et une recette privée : 404 (ou absence de la liste) pour qui ne doit pas
  voir, réponse normale sinon ; aucun corps ne contient le titre ni le nom du groupe pour un lecteur
  exclu.
- **Garde d'inventaire** (même fichier) : énumère `app.routes` (Hono) et échoue si une route `GET`
  sous `/api/recipes`, `/api/comments`, `/api/me/favorites`, `/api/groups/:id/recipes` — ou toute
  nouvelle route qui lit une recette — n'est pas déclarée dans la table du balayage. Ajouter une
  lecture sans l'ajouter au balayage casse la suite (risque n° 1 du § 9).
- **Test de type** (`read-scope.spec.ts`, existant) : `expectTypeOf` épingle `ListScope` sur
  `getAll`, `pageInGroup`, `favorites.list` / `merge` et `ReadScope` sur les lectures par
  identifiant ; `UNRESTRICTED_SCOPE` n'est pas assignable à `ListScope`.
- **Admin** (balayage) : sur une recette de groupe dont l'admin n'est pas membre, `GET /api/recipes`
  (avec et sans `q`) et `GET /api/me/favorites` ne la contiennent pas ; `GET /api/recipes/:id`, ses
  commentaires et ses votes répondent 200 ; masquer / rétablir fonctionne (CA8).
- **Pur** (carve-out) : `canReadRecipe` (`it.each` de la table de vérité), schémas partagés
  (`VisibleToSchema` refuse `{ kind: 'private' }`, défaut de `visibleTo`), domaine front
  (`visibilityLabel`, `toGroupOptions`, `toGroupRecipeCard`, `publicationRequest`,
  `visibilityFailureNotice`).
- **Contrat `GroupStore` étendu** (mémoire + PGlite, paire de stores) : après `leave` (simple,
  transfert, dernier membre), `removeMember`, `remove`, `leaveAll` → les recettes concernées sont
  `private`, les autres intactes (recettes d'autres auteurs du même groupe, d'autres groupes) ;
  l'auteur qui revient dans le groupe ne les y retrouve pas. **Défense en profondeur** (PGlite seul) :
  un `DELETE` brut d'une adhésion dont l'auteur a une recette de groupe est refusé par la base.
- **Routes** : chaque code du tableau § 4 ; 401 sur chaque nouvelle route ; 422 identiques (corps
  comparés) pour groupe inconnu / non-membre ; débit `recipe-visibility` ; photo libérée quand la
  création pour un groupe est refusée (`InMemoryImageStorage`).
- **Effacement** : suppressions par l'utilisateur et par l'admin (scènes existantes) avec recettes
  de groupe → aucune violation de clé, groupe transmis, recettes effacées.
- **Migrations** : colonnes, défaut, trois `CHECK` (états impossibles refusés : `group` sans
  groupe, `private` avec groupe, `private` sans auteur), FK (recette de groupe d'un non-membre
  refusée), index, 0000 → 0011, recettes existantes `public`.
- **UI** (Testing Library, `HttpTestingController`, `ConfirmDialog` / `ToastStack` rendus à côté) :
  badge (3 états, `showPublic`), champ « Visible par » (options, échec, aucun groupe, corps envoyé),
  panneau de la fiche (auteur seul, publication confirmée / annulée, réservation, 409, 422, 404),
  liste du groupe (pages, vide, erreur, focus), rechargement du catalogue après départ ; axe.
- **Hors suite** (fin T8) : clavier, 1280 et 375 px, bundle, chunk du formulaire absent du
  chargement initial ; `0011` répétée sur branche Neon jetable (purger d'abord les branches
  `preview/*` des PR fusionnées), chemin WebSocket essayé sur la prévisualisation (réserver,
  quitter avec recettes de groupe), puis application en production **avec l'accord de
  l'utilisateur et avant fusion**.

### Tranches

- **Tranche 1 — créer une recette de groupe et ne la montrer qu'à ses lecteurs (serveur, toutes les
  lectures)** : `0011`, `recipe-visibility.model.ts`, `RecipeSchema.visibility`,
  `NewRecipeRequestSchema`, `StoredAudienceSchema`, `canReadRecipe`, `recipeVisibleTo` étendu,
  `ListScope` / `listScopeOf` (listes de l'admin comme celles d'un membre),
  `GroupDirectory` + `createInMemoryRecipesAndGroups`, `createInGroup` (mémoire + Drizzle sous
  `transact`), `POST /api/recipes` avec `visibleTo`, vue `visibility`, builders front et serveur ;
  matrices des quatre suites de contrat, balayage transverse et garde d'inventaire (lignes 1–8, 10,
  11). Une tranche unique pour toutes les lectures : elles partagent **un** prédicat, les découper
  produirait des tests verts dès leur écriture. **Fin** : CA1 et CA2 côté serveur (dont la règle
  de l'admin), CA8 (cumul),
  CA4 côté API ; `pnpm check:quick` vert.
- **Tranche 2 — lister les recettes d'un groupe (serveur)** : déplacement du curseur vers
  `server/pagination/keyset-cursor.ts`, `pageInGroup`, `GET /api/groups/:id/recipes`, ligne 9 du
  balayage. **Fin** : CA3 côté serveur (pagination, 404 non-membre, masquées pour l'auteur seul).
- **Tranche 3 — départ, retrait, suppression rendent privé (serveur)** : `privatizeGroupRecipes`
  dans `leave` / `removeMember` / `remove`, `GroupRecipeRelease` mémoire, `leaveAll` via `leave`,
  scènes d'effacement. **Fin** : CA7 (dont suppression de compte par l'utilisateur et l'admin) ;
  défense en profondeur de la FK prouvée.
- **Tranche 4 — rendre publique, réserver à un groupe (serveur)** : `publish`, `reserveForGroup`,
  `writeAsAuthor` déplacé, `PUT /api/recipes/:id/visibility`, budget `recipe-visibility`.
  **Fin** : CA5 et CA6 côté serveur ; CA9 complet côté serveur.
- **Tranche 5 — badge au catalogue, sur la fiche et dans « Mes recettes » (front)** :
  `visibilityLabel`, `VisibilityBadge`, `CatalogResults`, `RowSlider`, fiche, `MyRecipesPage`.
  **Fin** : CA3 (catalogue) et CA4 côté UI ; bundle initial mesuré.
- **Tranche 6 — créer pour un groupe (front)** : route lazy `recettes/nouvelle`, `MyGroupOptions`,
  `toGroupOptions`, `VisibleToField`, `RecipeGateway.create(NewRecipeRequest)`, toast de groupe.
  **Fin** : CA1 côté UI ; baisse du bundle initial constatée.
- **Tranche 7 — recettes sur la page du groupe (front)** : `GroupsGateway.recipes`,
  `toGroupRecipeCard`, `GroupRecipesFacade`, `GroupRecipes`, ouverture de la fiche, rechargement du
  catalogue après départ / retrait / suppression / adhésion. **Fin** : CA3 côté UI.
- **Tranche 8 — rendre publique et réserver depuis la fiche (front), finitions** :
  `RecipeVisibilityGateway` + HTTP, `RecipeVisibilityFacade`, `RecipeVisibilityPanel`,
  `ReserveDialog`, `publicationRequest`, notices ; axe et clavier de bout en bout, 1280 / 375 px,
  bundle. **Fin** : CA5, CA6 côté UI, CA10 ; `pnpm check` complet vert ; puis, **avec l'accord de
  l'utilisateur et avant fusion**, `0011` répétée sur branche Neon jetable et appliquée en
  production (CA9) — étape d'exploitation, hors agents.
- **Tranche 9 — ajouter une recette depuis la page du groupe (front)** : bouton « Ajouter une
  recette » dans `GroupRecipes` (lien vers `/recettes/nouvelle?groupe=<id>`, y compris en état
  vide), présélection du groupe dans `VisibleToField` / la fenêtre d'ajout une fois les options
  lues, repli silencieux sur « Tout le monde » si le paramètre n'est pas un groupe proposé ;
  `returnUrl` conservé par `requireSession`. Sans migration. **Fin** : CA11.
- **Tranche 9 bis — retour sur la page du groupe (front)** : sortie de la fenêtre d'ajout
  (fermeture, Échap, publication réussie) vers `/groupes/<id>` quand elle a été ouverte depuis la
  section du groupe, sinon comportement actuel ; destination construite à partir d'un identifiant
  validé, jamais d'une URL. **Fin** : CA12.
- **Tranche 10 — copier une recette publique dans un groupe (serveur)** : `copyDecision`
  (pur), `PhotoLibrary.duplicate` (copie R2 côté stockage, nouvelle clé inventoriée),
  `POST /api/recipes/:id/copies` sur `createInGroup`, budget `recipe-visibility` partagé, ligne 3 du
  balayage et garde d'inventaire. Sans migration (§ 10). **Fin** : CA13 côté serveur, cycle de vie
  des deux photos prouvé (suppression de l'une, effacement du compte).
- **Tranche 10 bis — copier depuis la fiche (front)** : `visibilityActions` (pur), panneau offert à
  l'auteur d'une recette publique non masquée, `ReserveDialog` renommé `GroupPickerDialog` et
  paramétré, `RecipeVisibilityGateway.copyToGroup`, `RecipeVisibilityFacade.copyToGroup`,
  `RecipeService.addRecipe`, notices. **Fin** : CA13 côté UI ; axe, clavier, 1280 / 375 px, bundle.
- **Tranche 11 — copier une recette de démonstration dans un groupe (serveur + front)** : une seule
  tranche verticale (un comportement : un membre copie une démonstration depuis la fiche), l'action,
  le dialogue, la facade et `duplicate` existent déjà. `copyRefusal` / `copyDecision(found, viewer)`
  (pur, démonstration autorisée à toute personne connectée), route sans `writeAsAuthor` (problèmes
  404 / 403 partagés), `canCopy` dans la vue (`toRecipeView`, `RecipeSchema`), `visibilityActions`
  sur `canCopy`, builder `canCopy: false` par défaut. Sans migration (§ 11). **Fin** : CA14 ; refus
  de CA13 inchangés pour les recettes de membres ; cycle de vie de la photo de démonstration prouvé
  (suppression de la copie, de la démonstration, effacement du compte) ; axe, 1280 / 375 px,
  bundle.

### 9. Risques & retour arrière

- **Fuite par une lecture oubliée** (risque n° 1) : couverte par le prédicat unique, la portée
  obligatoire (ADR-0017), le balayage transverse **et** la garde d'inventaire sur `app.routes` ; la
  photo R2 reste lisible par qui détient son adresse (cache `immutable` d'un an) — risque accepté
  par l'utilisateur, documenté dans ADR-0019. Perf du catalogue : un sous-plan haché par requête,
  sans effet mesurable au volume familial ; la pagination du catalogue reste une dette existante.
- **Retour arrière du code = fuite** (décision de l'utilisateur : procédure obligatoire, aucun
  rollback instantané Vercel vers un déploiement pré-014) : l'ancien code ignore `visibility` ; un
  revert vers un déploiement antérieur à 014 **rend publiques** les
  recettes de groupe et privées, et fait échouer (500, FK) les départs d'auteurs de recettes de
  groupe. Procédure (ADR-0019) : avant tout revert, verrouillage par horodatage sentinelle
  (`UPDATE recipes SET hidden_at = '2000-01-01T00:00:00Z' WHERE visibility <> 'public' AND
hidden_at IS NULL`), annulé exactement après correction en avant ; prévenir l'admin de ne pas
  « rétablir » ces recettes pendant la fenêtre. La migration elle-même est sûre en avant : appliquée
  avant fusion, l'ancien code ne voit que des recettes publiques.
- **Dette notée** : le contrôle « Visible par » est un `FormValueControl` (compatible Signal Forms)
  branché dans le formulaire de création existant, en `ngModel` ; la migration de ce formulaire
  (669 lignes) vers Signal Forms est **hors périmètre** par décision de l'utilisateur (spec dédiée).
  Réglages validés : page de 12 recettes (max 48), budget `recipe-visibility` 10/min.
- **Portée de l'admin** : un appelant de liste qui utiliserait `readScopeOf` exposerait les recettes
  de groupe à l'admin ; c'est refusé par le compilateur (`ListScope`), et le balayage le vérifie.

### 10. Copie d'une recette publique dans un groupe (CA13, tranches 10 et 10 bis)

Décision structurante consignée en amendement d'ADR-0019 (« Amendement — copie dans un groupe »).
Aucune migration : la copie est une création pour un groupe (`createInGroup`, T1) et la nouvelle
photo passe par l'inventaire `uploads` existant (ADR-0011).

**Décisions tranchées**

- **Qui : l'auteur seul, d'une recette publique non masquée.** Confirmé.
  - Recette d'autrui exclue : la copie appartiendrait à celui qui copie, photo comprise ; l'auteur
    qui efface son compte (ADR-0009, `eraseAllOf`) laisserait son contenu et sa photo vivre sous un
    autre compte (RGPD), et la règle « écriture réservée à l'auteur » tomberait. Recette de
    démonstration exclue : personne n'en est l'auteur (`decideWrite`) — **révisé le 2026-11-16 par
    CA14 et le § 11** : toute personne connectée copie une démonstration. L'admin non auteur est
    traité comme tout non-auteur (403) : la modération ne copie pas.
  - Recette de groupe ou privée exclue (409 `RECIPE_NOT_PUBLIC`) : la privée se réserve (CA6), la
    copie d'une recette de groupe vers un autre groupe contournerait « un seul groupe, sinon
    publique » (décision du 2026-11-14).
  - Recette masquée exclue (409 `RECIPE_HIDDEN`) : la copie naît avec `hidden_at NULL` ; copier
    une recette masquée **blanchirait** la modération (CA8). L'auteur voit sa recette masquée, d'où
    un 409 et non un 404.
  - Contrainte variable (audience et masquage sont des données) → garde runtime dans une fonction
    pure, pas de type.
- **Où : le panneau « Visibilité » de T8, étendu** plutôt qu'une action séparée. Il porte déjà
  la phrase d'état (« Visible de tous » existe dans `statementOf`), le `@defer` à fournisseurs
  locaux, le dialogue de groupe et la mécanique de la facade ; une seconde zone d'actions dupliquerait
  tout cela. Les actions offertes deviennent une **dérivation pure** `visibilityActions(recipe)` :
  privée → `['publish', 'reserve']`, groupe → `['publish']`, publique non masquée → `['copy']`,
  publique masquée ou `canEdit` faux → `[]`. La fiche rend le panneau si et seulement si cette
  liste est non vide (une seule règle pour la fiche et le panneau).
- **Dialogue : `ReserveDialog` réutilisé, renommé `GroupPickerDialog`** (`git mv`, deux
  consommateurs : le nom « Reserve » mentirait), paramétré par `heading`, `submitLabel` et
  `explanation: string | null` (entrées requises, aucune valeur par défaut qui coderait un usage).
  `MyGroupOptions`, validation, aides « aucun groupe » / « échec » et focus inchangés.
- **Après la copie : on reste sur la fiche de l'originale.** L'action porte sur l'originale ; ouvrir
  la copie remplacerait la fiche par une fiche au titre identique, sans repère sur ce qui a changé.
  Toast de succès au nom du groupe, focus rendu à « Copier dans un groupe » (le bouton reste : la
  recette est toujours publique), copie ajoutée au catalogue en mémoire (`RecipeService.addRecipe`,
  avec son badge de groupe). La page du groupe et « Mes recettes » la montrent à leur prochaine
  lecture (question ouverte n° 2).
- **Serveur, pas client.** Une copie côté client (`GET` puis `POST /api/recipes` avec le contenu)
  enverrait l'adresse de photo hébergée de l'originale : `attachImageUrl` la refuse (ce n'est pas un
  envoi `pending`), et l'accepter ferait partager l'objet R2 par deux recettes. Elle laisserait aussi
  le client choisir le contenu « copié ». Côté serveur : une requête, le contenu relu sous la portée
  du lecteur, la photo dupliquée par le stockage, la création sous le verrou du groupe
  (`createInGroup`, même ordre groupe → recettes que T1/T3 : aucune course avec un départ).
- **Photo : copie de l'objet R2 côté stockage, nouvelle clé inventoriée.** Aujourd'hui
  `removeRecipe` et le remplacement appellent `photos.discard(auteur, 'recipe', imageUrl)`, qui
  supprime l'objet **et** sa ligne `uploads` dès que l'auteur possède la photo. Une référence
  partagée ferait donc perdre sa photo à la survivante dès la suppression de l'autre.
  - Retenu — **duplication** par `ImageStorage.copy({ from, to, ifMatch })`, déjà en production
    (`PUT` + `x-amz-copy-source` + `x-amz-copy-source-if-match`, `server/images/r2-image-storage.ts`,
    utilisé par `attach`), après `ImageStorage.head` pour l'ETag. Invariant d'ADR-0011 conservé :
    **un objet inventorié ⇔ une recette**. Suppression, remplacement et effacement du compte restent
    inchangés et justes ; les deux objets appartiennent à l'auteur, `eraseAllOf` efface les deux.
    Coût : un `HEAD` et un `CopyObject` par copie, puis le stockage d'une photo de plus, au plus
    `UPLOAD_LIMITS.recipe.maxBytes` = 1 572 864 o (1,5 Mio). Formule :
    `n × 1,5 Mio × tarif R2 au Go-mois` ; pour 1 000 copies, 1 000 × 1 572 864 o = 1,46 Gio
    (tarif public R2 à vérifier au moment de l'exploitation, négligeable au volume familial).
  - Rejeté — **référence partagée + suppression conditionnelle** (comptage des recettes qui citent
    l'adresse) : change la sémantique de `discard` sur ses deux chemins de recette
    (suppression, remplacement), compte non atomique avec la suppression sur le driver HTTP
    (course : deux suppressions concurrentes gardent ou perdent l'objet), et la ligne `uploads` ne
    dit plus qui « possède » l'objet. Plus de risque sur un chemin critique, sans gain réel.
  - Rejeté — **copie sans photo** : `imageUrl` est requis (`z.url`, `RecipeFieldsSchema`) ; il
    faudrait une image de remplacement et la copie perdrait ce qui la rend reconnaissable.
- **Migration : aucune.** Ni colonne `copied_from` (pas de lien affiché, pas d'unicité imposée :
  question ouverte n° 1), ni changement d'`uploads`.

**Architecture**

```
Fiche ── RecipeVisibilityPanel (visibilityActions) ── GroupPickerDialog ── MyGroupOptions
                    └─ RecipeVisibilityFacade.copyToGroup ── RecipeVisibilityGateway.copyToGroup
                                                              └─ RecipeService.addRecipe + toast
POST /api/recipes/:id/copies { groupId }
  recipe-visibility (10/min, partagé avec PUT …/visibility) → requireUser → validate(param, json)
  → writeAsAuthor (404 avant 403) → copyDecision (409) → photos.duplicate (422 photo)
  → withPhotoReleasedOnFailure(createInGroup) (null → photo libérée, 422 GROUP_UNAVAILABLE) → 201
```

**Fichiers**

| Fichier                                                                                  | Action              | Rôle                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/core/models/recipe-visibility.model.ts` (+ spec)                                | modifier            | `RecipeCopyRequestSchema = z.object({ groupId: z.uuid() })`.                                                                                                                                                                                                                         |
| `server/recipes/recipe-copy.ts` (+ spec, carve-out pur)                                  | créer               | `copyDecision(source: StoredRecipe): CopyDecision` ; `CopyDecision = { kind: 'copyable'; content: CreateRecipeInput } \| { kind: 'not-public' } \| { kind: 'hidden' }` ; contenu = `CreateRecipeSchema.parse(source)` (retire `id`, `createdAt`, `ownerId`, `hiddenAt`, `audience`). |
| `server/images/photo-library.ts`                                                         | modifier            | `duplicate(ownerId, purpose, url): Promise<DuplicateResult>` (ci-dessous).                                                                                                                                                                                                           |
| `server/recipes/recipe-copy-routes.ts`                                                   | créer               | `recipeCopyRoutes({ auth, store, photos, visibilityLimit })` : `POST /recipes/:id/copies`.                                                                                                                                                                                           |
| `server/app.ts`                                                                          | modifier            | Un seul `visibilityLimit = limit('recipe-visibility', VISIBILITY_CHANGES_PER_MINUTE)` passé aux deux routes ; montage de `recipeCopyRoutes`.                                                                                                                                         |
| `src/app/features/recipe-visibility/domain/visibility-actions.ts` (+ spec)               | créer               | `visibilityActions(recipe: Pick<Recipe, 'canEdit' \| 'visibility' \| 'hiddenAt'>): readonly VisibilityAction[]`.                                                                                                                                                                     |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts`                          | modifier            | Condition du `@defer` : `visibilityActions(r).length > 0`.                                                                                                                                                                                                                           |
| `src/app/features/recipe-visibility/ui/reserve-dialog.ts` → `group-picker-dialog.ts`     | déplacer (`git mv`) | `GroupPickerDialog`, sélecteur `app-group-picker-dialog`, entrées requises `heading`, `submitLabel`, `explanation`.                                                                                                                                                                  |
| `src/app/features/recipe-visibility/ui/recipe-visibility-panel.ts`                       | modifier            | Boutons dérivés de `visibilityActions` ; `picking = signal<'reserve' \| 'copy' \| null>(null)` remplace `reserving` (un seul dialogue à la fois, par construction).                                                                                                                  |
| `src/app/features/recipe-visibility/domain/recipe-visibility.gateway.ts`, `infra/http-…` | modifier            | `copyToGroup(recipeId, groupId): Observable<Recipe>` : `POST /api/recipes/:id/copies`, id encodé, `RecipeSchema.parse`.                                                                                                                                                              |
| `src/app/features/recipe-visibility/recipe-visibility.facade.ts`                         | modifier            | `copyToGroup(recipe, groupId)` ; `change` généralisé en `perform({ request, confirmation?, onSuccess, notice })`.                                                                                                                                                                    |
| `src/app/features/recipe-visibility/visibility-notices.ts` (+ spec)                      | modifier            | `copiedNotice(copy)` ; codes `RECIPE_NOT_PUBLIC`, `RECIPE_HIDDEN`, `PHOTO_UNAVAILABLE`.                                                                                                                                                                                              |
| `src/app/core/services/recipe.service.ts`                                                | modifier            | `addRecipe(recipe)` (tête du catalogue s'il est chargé) ; `createRecipe` le réutilise (refactor sous vert).                                                                                                                                                                          |
| Harnais (qa)                                                                             | modifier            | `server/testing/group-audience.ts`, `in-memory-image-storage.ts` (si un échec de `copy` doit être injecté), `visibility-http.ts` (`copyRequest`, `isCopyRequest`, réponses des nouveaux codes), `visibility-fiche.ts` (ouverture / envoi de la copie).                               |

**Modèle et contrat de `PhotoLibrary.duplicate`**

```ts
type DuplicateResult =
  | ({ readonly kind: 'attached' } & AttachedPhoto) // nouvel objet, nouvelle ligne `attached` de l'auteur
  | { readonly kind: 'kept' } // adresse reprise telle quelle : aucun chemin de l'auteur ne la supprime
  | { readonly kind: 'unavailable' }; // photo inventoriée de l'auteur introuvable : rien n'est copié
```

- Adresse externe, hébergée non canonique (`hosted-unknown`), ou photo définitive **non
  inventoriée pour l'auteur** → `kept`, aucun appel au stockage : `discard(auteur)` ne la
  supprime jamais (test existant « photo hébergée d'un autre membre portée par la recette »), la
  copie hérite exactement de l'état de l'originale.
- Photo définitive inventoriée pour l'auteur (`attached`, même usage et même type) : `head(clé)` →
  `null` ⇒ `unavailable` ; sinon nouvel identifiant (`crypto.randomUUID`, précédent `issueTicket`),
  `uploads.create` puis `uploads.claim` (la ligne existe **avant** l'objet : un objet écrit est
  toujours inventorié, donc effacé avec le compte), puis `storage.copy({ from, to: finalKey(…),
ifMatch: head.etag })`. `copied` ⇒ `attached` ; `source-missing` / `source-changed` ⇒ `release`
  puis `unavailable` ; exception (`R2Failure`) ⇒ `release` puis relance (agrégée si `release`
  échoue, précédent `withPhotoReleasedOnFailure`).
- Aucune nouvelle méthode de `UploadStore` (contrat de persistance inchangé).
- `photos` absent (R2 non configuré, dev) : adresse reprise telle quelle, comme `POST /api/recipes`
  (et `removeRecipe` ne supprime rien sans `photos`).

**API**

| Route                          | Débit                                       | Réponses                                                                                                                                                                                                                                                                                 |
| ------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/recipes/:id/copies` | `recipe-visibility` 10/min, compteur commun | 201 `Recipe` (la copie, `visibility: group`, `canEdit: true`, `hiddenAt: null`) ; 400 ; 401 ; 403 (non-auteur, démonstration, admin non auteur) ; 404 ; 409 `RECIPE_NOT_PUBLIC` ; 409 `RECIPE_HIDDEN` ; 422 `GROUP_UNAVAILABLE` (corps identique à CA1) ; 422 `PHOTO_UNAVAILABLE` ; 429. |

- Copié : tout le contenu de `CreateRecipeSchema` (titre identique, `bannerUrl` reprise telle quelle
  : jamais supprimée par l'application, ADR-0011 § 3). Non copié : identifiant, date (nouvelle),
  masquage, audience, commentaires, votes, favoris (clés par identifiant de recette).
- Budget **partagé** avec `PUT …/visibility` (même seau, même clé `recipe-visibility:<ip>`) : les
  deux routes sondent un `groupId` ; deux seaux doubleraient le débit de sondage.
- Ordre des refus : 404/403 (`writeAsAuthor`), puis `not-public` avant `hidden`, puis photo, puis
  groupe. Un refus de groupe coûte une copie R2 aussitôt supprimée (même ordre que `POST
/api/recipes`, borné par le débit) ; pas de pré-lecture de l'adhésion hors verrou.
- Journaux : aucun événement d'audit (action d'auteur) ; `PHOTO_UNAVAILABLE` signale une
  incohérence d'inventaire, journalisée par `console.error` avec la seule clé (précédent `discard`).

**Réactivité et comportements (front)**

- `RecipeVisibilityFacade.copyToGroup(recipe, groupId)` : exclusif avec les autres actions (même
  `acting`), sans confirmation (le dialogue en tient lieu), `PendingTasks` sur la requête ; succès →
  `RecipeService.addRecipe(copy)` puis `copiedNotice(copy)` ; échec → `visibilityFailureNotice` ; 404
  → `forgetRecipe(original)` (l'originale a disparu).
- Panneau : `picking()` choisit le dialogue ; `GroupPickerDialog` lit les groupes à l'ouverture
  seulement (contrat T8 conservé). Focus : succès ou échec de copie → « Copier dans un groupe » ;
  Échap ferme le dialogue sans fermer la fiche (contrat T8).

**Accessibilité, textes**

- Bouton « Copier dans un groupe », décrit par le titre de la fiche (`aria-describedby`, comme les
  deux autres). Phrase d'état « Visible de tous ».
- Dialogue : titre « Copier dans un groupe », explication reliée au dialogue par
  `aria-describedby` : « La copie ne sera visible que des membres du groupe. La recette publique
  reste inchangée, avec ses commentaires, ses votes et ses favoris. » ; `combobox` « Groupe » ;
  boutons « Copier » puis « Annuler ».
- Toasts : succès « Recette copiée dans « X ». » ; `RECIPE_NOT_PUBLIC` (`warning`) « Seule une
  recette publique peut être copiée dans un groupe. » ; `RECIPE_HIDDEN` (`warning`) « Une recette
  masquée ne peut pas être copiée. » ; `PHOTO_UNAVAILABLE` (`error`) « La photo de cette recette est
  introuvable : la copie n’a pas été faite. » ; `GROUP_UNAVAILABLE`, 404, génériques inchangés.
- Contrastes : aucune nouvelle paire (boutons et dialogue reprennent les classes de T8).

**Tests (contrat pour `qa`)**

- Pur : `copyDecision` (publique → contenu sans `id`/`createdAt`/`ownerId`/`hiddenAt`/`audience`,
  `bannerUrl`, `tags`, `matchPercentage` gardés ; groupe, privée → `not-public` ; publique masquée →
  `hidden` ; privée masquée → `not-public`) ; `visibilityActions` (table complète) ;
  `RecipeCopyRequestSchema` ; notices.
- `PhotoLibrary.duplicate` (stockage en mémoire, journal d'opérations) : externe / non canonique /
  non inventoriée → `kept` sans appel ; inventoriée → nouvelle clé, octets identiques, nouvelle ligne
  `attached` de l'auteur, source intacte ; `head` nul, `source-missing`, `source-changed` →
  `unavailable`, ni objet ni ligne laissés ; panne de `copy` → relancée, ligne retirée.
- Routes (`app.request()`, scène PGlite des recettes de groupe) : chaque code du tableau ;
  copie listée par `GET /api/groups/:id/recipes`, lisible des membres, 404 pour un visiteur et un
  non-membre ; originale inchangée (publique, mêmes commentaires et compte de votes, favori
  conservé) ; copie sans commentaire ni vote ; 422 `GROUP_UNAVAILABLE` identiques (inconnu,
  non-membre, groupe quitté) et photo dupliquée libérée (aucun objet ni ligne en plus) ; débit
  commun (10 changements de visibilité puis une copie → 429).
- Cycle de vie (`recipe-photo-lifecycle.spec.ts`) : supprimer l'originale laisse la photo de la
  copie servie (`/photos/…` 200) et inversement ; remplacer la photo de l'une ne touche pas
  l'autre ; effacement du compte (utilisateur et admin) → aucun objet ni ligne restants.
- CA7 : l'auteur quitte le groupe → la copie devient privée, l'originale reste publique.
- Balayage transverse : `POST /api/recipes/:id/copies` ajoutée à la table (la garde d'inventaire
  couvre toutes les méthodes sous `/api/recipes` et casse tant qu'elle n'y est pas) : lecteur exclu
  d'une recette de groupe ou privée → 404, sans titre ni nom de groupe dans le corps.
- UI (fiche du shell, `ConfirmDialog` et `ToastStack` rendus) : autrice d'une publique →
  `['Copier dans un groupe']` et « Visible de tous » ; publique masquée, non-auteur, visiteur,
  démonstration, admin non autrice → aucun panneau ; dialogue (titre, explication en description,
  boutons, groupes triés, aucun groupe, échec de lecture) ; succès (corps `{ groupId }`, toast exact,
  fiche toujours sur l'originale sans badge, copie en tête du catalogue avec badge de groupe, focus) ;
  échecs (`it.each`) ; double clic → une requête ; axe (dialogue ouvert, panneau public).
- **Changements de contrat T8** (pas des adaptations mécaniques) : dans
  `recipe-visibility-panel.spec.ts`, la ligne « l’autrice d’une recette publique » quitte le
  `it.each` « aucune action » (elle reçoit `['Copier dans un groupe']`) et son compte de blocs
  différés passe de 1 à 2. Les scénarios de réservation (`reserve-dialog.spec.ts`) interrogent par
  rôle et nom : le renommage du composant ne les touche pas.

**Risques & retour arrière**

- Copies multiples vers le même groupe possibles (aucune unicité sans migration) ; course rare : une
  suppression concurrente de l'originale peut donner une copie dont la photo non inventoriée
  (`kept`) est déjà effacée, ou un 422 `PHOTO_UNAVAILABLE`.
- Un masquage posé entre la lecture et la création laisse une copie non masquée : la fenêtre est
  celle d'une copie faite une seconde plus tôt, acceptée.
- Retour arrière : code seul, sans état nouveau ; une copie est une recette de groupe ordinaire avec
  une photo inventoriée, qu'un repli vers T9 bis laisse intacte et cohérente. Le repli vers un
  déploiement antérieur à 014 reste proscrit (ADR-0019).

### 11. Copie d'une recette de démonstration dans un groupe (CA14, tranche 11)

Décision consignée en second amendement d'ADR-0019 (« Amendement — copie d'une recette de
démonstration ») : elle ouvre une écriture à un non-auteur et ajoute un droit à la vue publique.
Aucune migration.

**Faits vérifiés dans le code**

- Démonstration ⇔ `ownerId === null` : c'est déjà la définition du serveur (`isAuthor`,
  `server/recipes/authorization.ts` ; `removeRecipe`). Aucune recette de membre ne peut devenir sans
  auteur : `recipes.owner_id` est en `ON DELETE CASCADE` (`0003_recipes_owner.sql`), l'effacement
  d'un compte supprime ses recettes ; `recipes_restricted_owner_check` (`0011`) impose qu'une recette
  sans auteur soit **publique**. Une démonstration n'est donc jamais de groupe ni privée.
- Photo d'une démonstration : toujours une adresse **externe** (`initial-recipes.ts` :
  `images.unsplash.com`, `assets.afcdn.com`), et la modération refuse toute photo hébergée sur une
  démonstration (`HOSTED_PHOTO_UNSUPPORTED`, `moderation-routes.ts`).
- `PhotoLibrary.duplicate(copieur, 'recipe', url)` rend `kept` **sans appel au stockage** pour une
  adresse externe (`hostedPhotoAt` nul) comme pour une adresse hébergée non inventoriée au nom du
  copieur (`ownedUpload` absent). Aucun changement de `photo-library.ts`.
- Chemins de suppression, tous sans effet sur la photo d'une démonstration ou de sa copie :
  suppression de la copie et remplacement de sa photo → `discard(copieur, url)` ne supprime que ce
  que le copieur possède (`ownedUpload`), donc rien ; effacement du compte du copieur →
  `eraseAllOf` ne parcourt que ses lignes `uploads`, et la copie part par cascade ; suppression de
  la démonstration par l'admin → `removeRecipe` n'appelle pas `discard` quand `ownerId` est nul.
  Hypothèse future (démonstration à photo hébergée sans inventaire) : `kept`, mêmes garanties.
- La vue publique ne porte aucun auteur (`toRecipeView` → `RecipeSchema.parse` écarte `ownerId`) ;
  la fiche ne sait aujourd'hui qu'`canEdit`, faux pour tout le monde sur une démonstration.
- Le catalogue est relu à chaque changement de session (`RecipeService`, clé `viewerKey()`) : un
  droit calculé par lecteur s'y met à jour à la connexion et à la déconnexion, comme `canEdit`.

**Décisions tranchées**

- **Serveur : une autorisation propre à la copie, `writeAsAuthor` intact.** La règle d'écriture
  (`decideWrite`, auteur seul) reste celle de `PUT`/`DELETE /api/recipes/:id` et de
  `PUT …/visibility` : une démonstration y reste refusée à tous (403). Élargir `decideWrite`
  rendrait les démonstrations modifiables, supprimables et publiables par n'importe qui. La route de
  copie cesse d'appeler `writeAsAuthor` et décide par une fonction pure de `recipe-copy.ts` :
  - `copyRefusal(recipe: StoredRecipe, viewer: Viewer): CopyRefusal | null`, avec
    `CopyRefusal = 'forbidden' | 'not-public' | 'hidden'`, dans cet ordre :
    `forbidden` si le lecteur n'est pas connecté, ou n'est ni l'auteur (`isAuthor`) ni devant une
    démonstration (`recipe.ownerId === null`, prédicat local `isDemo`) ; puis `not-public` ; puis
    `hidden`. L'ordre « 403 avant 409 » de CA13 est conservé pour les recettes de membres.
  - `copyDecision(found: StoredRecipe | null, viewer: Viewer): CopyDecision`, avec
    `CopyDecision = { kind: 'not-found' } | { kind: CopyRefusal } | { kind: 'copyable'; content }`
    (contenu par `CreateRecipeSchema.parse`, inchangé). Remplace la signature de T10.
  - La route lit `store.getById(id, readScopeOf(viewer))` puis `copyDecision` ; `not-found` et
    `forbidden` répondent par les **mêmes** problèmes que `writeAsAuthor` : les deux corps sont
    extraits de `write-as-author.ts` en fonctions exportées (`recipeNotFound(c)`,
    `authorOnly(c)`), consommées par `writeAsAuthor` et par la route (deux sites, corps identiques
    par construction ; le test « refus identique à `PUT` » de T10 le vérifie déjà).
  - Contrainte variable (l'auteur est une donnée) → garde runtime dans une fonction pure, pas de
    type.
- **Qui possède la copie : le copieur.** `createdIn` est inchangé :
  `store.createInGroup(content, viewer.id, groupId)` — adhésion relue sous le verrou du groupe (422
  `GROUP_UNAVAILABLE` identique à CA1 pour un groupe inconnu, d'autrui ou quitté). Le copieur en
  est l'auteur :
  `canEdit`, « Mes recettes », publication (CA5), suppression, CA7 (copie rendue privée à son
  départ) et effacement de son compte (cascade) s'appliquent comme à toute recette de groupe.
  Le contenu de démonstration est un contenu de l'application (fichier versionné, sans donnée
  personnelle) : l'objection RGPD du § 10 ne s'y applique pas.
- **Photo : adresse reprise telle quelle** (`kept`), aucune opération de stockage, aucun coût R2.
  Une démonstration n'ayant jamais de photo hébergée, `PHOTO_UNAVAILABLE` est inatteignable sur ce
  chemin.
- **Administration : traitée comme tout membre connecté pour une démonstration** (décision
  « tout membre connecté »). Elle copie une démonstration non masquée dans un de ses groupes ;
  elle reste refusée (403) sur la recette publique d'un autre membre (« la modération ne copie
  pas », § 10). Démonstration masquée : l'admin la lit (`unrestricted`) → 409 `RECIPE_HIDDEN` ;
  un membre ordinaire ne la lit pas → 404, corps identique à une recette inconnue.
- **Masquage, débit : inchangés.** La copie naît non masquée ; budget `recipe-visibility` 10/min
  partagé avec `PUT …/visibility` ; visiteur → 401 (`requireUser`, après le débit, comme T10).
- **Front : un droit `canCopy` calculé par le serveur dans la vue**, pas un fait `isDemo`.
  - `RecipeSchema` gagne `canCopy: z.boolean()` (requis, comme `canEdit` : « ce que le lecteur a le
    droit d'en faire ») ; `toRecipeView` pose `canCopy: copyRefusal(recipe, viewer) === null`. Le
    serveur reste seul juge : la même fonction pure décide la route et la vue, le front ne
    réimplémente ni la règle de l'auteur, ni celle de la démonstration, ni le masquage.
  - Aucune identité : `canCopy` vaut faux pour un visiteur, vrai pour l'auteur d'une publique non
    masquée et pour toute personne connectée devant une démonstration non masquée. Un membre déduit
    au plus « cette recette publique n'a pas d'auteur » ; la vue ne porte toujours ni identifiant
    ni nom d'auteur.
  - Rejeté — `isDemo: boolean` exposé : le front devrait croiser ce fait avec la session (connue
    du shell, pas de `visibilityActions`) et dupliquer la règle de masquage ; deux juges pour un
    droit. Rejeté — exposer `ownerId` : fuite d'identité (§ 6, ADR-0017).
  - `visibilityActions(recipe: Pick<Recipe, 'canEdit' | 'canCopy' | 'visibility'>)` :
    privée → `canEdit ? ['publish', 'reserve'] : []` ; groupe → `canEdit ? ['publish'] : []` ;
    publique → `canCopy ? ['copy'] : []`. `hiddenAt` sort de la signature (le masquage est déjà
    dans `canCopy`). La condition de la fiche (`visibilityActions(r).length > 0`) et le panneau
    sont **inchangés** : une démonstration non masquée, ouverte par une personne connectée, montre
    le panneau « Visibilité » avec « Visible de tous » et « Copier dans un groupe ».
  - **Visiteur** : `canCopy` faux → aucun panneau (et le catalogue relu à la connexion fait
    apparaître l'action sans recharger la page). **Membre sans groupe** : le bouton est offert
    (savoir s'il a des groupes coûterait une lecture à chaque ouverture de fiche) ; le dialogue
    montre l'aide existante « Rejoignez ou créez un groupe pour partager une recette en privé. »
    avec son lien vers `/groupes`, contrat T8 inchangé.
  - Après la copie : comportement de T10 bis (on reste sur la démonstration, toast « Recette copiée
    dans « X ». », copie en tête du catalogue avec son badge, focus rendu au bouton).

**Fichiers**

| Fichier                                                                    | Action   | Rôle                                                                                                                                                                   |
| -------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/recipes/recipe-copy.ts` (+ spec)                                   | modifier | `copyRefusal`, `isDemo` (local), `copyDecision(found, viewer)` avec `not-found` et `forbidden`.                                                                        |
| `server/recipes/write-as-author.ts`                                        | modifier | `recipeNotFound(c)`, `authorOnly(c)` exportés, réutilisés par `writeAsAuthor` (comportement inchangé).                                                                 |
| `server/recipes/recipe-copy-routes.ts`                                     | modifier | `getById` sous `readScopeOf(viewer)` + `copyDecision` à la place de `writeAsAuthor` ; `createdIn` inchangé.                                                            |
| `server/recipes/recipe-view.ts`                                            | modifier | `canCopy: copyRefusal(recipe, viewer) === null`.                                                                                                                       |
| `src/app/core/models/recipe.model.ts` (+ spec)                             | modifier | `RecipeSchema.canCopy: z.boolean()`.                                                                                                                                   |
| `src/app/features/recipe-visibility/domain/visibility-actions.ts` (+ spec) | modifier | Copie offerte selon `canCopy` ; `hiddenAt` retiré du `Pick`.                                                                                                           |
| `src/app/features/recipes/testing/recipe.builder.ts`                       | modifier | `aRecipe` : `canCopy: false` par défaut (un builder n'accorde aucun droit en silence) ; `aGroupRecipe` / `aPrivateRecipe` posent `canCopy: false` (invariant serveur). |
| Harnais (qa)                                                               | modifier | `visibility-fiche.ts` : `publishedFrom` pose `canCopy: true` (vue servie à l'autrice après publication) ; fixture de démonstration copiable.                           |

Aucun changement : `photo-library.ts`, `authorization.ts` (`decideWrite`, `isAuthor`),
`app.ts`, `recipe-detail-modal.ts`, `recipe-visibility-panel.ts`, `group-picker-dialog.ts`, la facade,
la gateway, les notices.

**API**

| Route                          | Changement                                                                                                                                                                                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/recipes/:id/copies` | Démonstration publique non masquée + personne connectée → 201 (copie à son nom, `imageUrl` identique). Démonstration masquée → 404 (membre) / 409 `RECIPE_HIDDEN` (admin). Recettes de membres : 401, 403, 404, 409, 422, 429 **inchangés**. |
| Toute réponse `Recipe`         | Champ `canCopy` ajouté (catalogue, fiche, recherche, similaires, page du groupe, « Mes recettes », modération, réponses d'écriture). Producteur unique : `toRecipeView`.                                                                     |

**Réactivité, a11y** : aucun nouveau signal, aucun nouvel élément ; bouton, dialogue, textes,
toasts, focus et contrastes de T10 bis. `canCopy` arrive par les lectures existantes.

**Tests (contrat pour `qa`)**

- Pur, `copyRefusal` / `copyDecision` (table) : autrice d'une publique → `copyable` ; démonstration
  × membre, × admin → `copyable` (contenu de la démonstration, sans `ownerId`) ; démonstration ×
  visiteur → `forbidden` ; publique d'autrui × membre, × admin → `forbidden` ; recette de groupe ou
  privée d'autrui × admin → `forbidden` (avant `not-public`, inchangé) ; démonstration masquée ×
  admin → `hidden` ; `null` → `not-found`.
- Vue (routes de lecture) : `canCopy` vrai pour un membre et l'admin sur chaque démonstration du
  catalogue, faux pour un visiteur ; vrai pour l'autrice sur sa publique, faux sur sa publique
  masquée, sa recette de groupe, sa privée ; faux pour un membre sur la publique d'autrui ; faux pour
  l'admin sur une démonstration masquée. Aucun champ d'auteur dans le corps.
- Routes (`groupRecipesScene`) : Cléo copie une démonstration dans « Famille Martin » → 201,
  `visibility` de groupe, `canEdit: true`, `canCopy: false`, `imageUrl` identique à la
  démonstration, copie dans « Mes recettes » de Cléo et sur la page du groupe, démonstration
  inchangée ; **aucune opération de stockage** (journal du stockage en mémoire vide) ; l'admin
  copie une démonstration dans un groupe dont il est membre → 201 ; Bob vers « Famille Martin » et
  l'Admin (membre de rien) → 422 `GROUP_UNAVAILABLE` identiques ; visiteur → 401 ; démonstration
  masquée → 404 pour Cléo (corps identique à une recette inconnue), 409 `RECIPE_HIDDEN` pour
  l'admin ; non-régression : `PUT`, `DELETE`, `PUT …/visibility` sur une démonstration restent 403
  pour un membre ; tous les refus de T10 sur les recettes de membres restent verts.
- Cycle de vie : Cléo supprime sa copie → démonstration servie avec la même `imageUrl`, aucune
  suppression au stockage ; l'admin supprime la démonstration → copie intacte ; effacement du compte
  de Cléo → copie disparue, démonstration intacte, aucune opération de stockage. CA7 : Cléo quitte le
  groupe → sa copie devient privée, toujours à elle.
- Front : `RecipeSchema` (champ requis, booléen) ; `visibilityActions` (table : `canCopy` seul ouvre
  `copy` sur une publique, `canCopy` ignoré sur groupe et privée) ; fiche d'une démonstration
  (`canEdit: false`, `canCopy: true`) → panneau « Visible de tous » + « Copier dans un groupe »,
  copie de bout en bout (`POST /api/recipes/<démo>/copies`, toast, copie en tête du catalogue) ;
  démonstration servie au visiteur (`canCopy: false`) → aucun panneau ; membre sans groupe → aide
  « aucun groupe » avec lien ; axe (panneau d'une démonstration, dialogue ouvert).
- **Changements de contrat** (pas des adaptations mécaniques) : `recipe-copy-routes.spec.ts`,
  « refuse 403 sur une recette de démonstration sans autrice » devient une copie réussie (201) ;
  `visibility-actions.spec.ts`, les lignes « publique de l'auteur » et « publique et masquée de
  l'auteur » se décrivent par `canCopy` (vrai / faux) ; dans `recipe-visibility-panel.spec.ts` et
  `group-picker-dialog.spec.ts`, les recettes publiques d'autrice qui attendent « Copier dans un
  groupe » portent `canCopy: true`. **Adaptation mécanique** : fixtures littérales (hors builders)
  qui passent par `RecipeSchema` — `canCopy` est requis.

**Risques & retour arrière**

- Hypothèse à vérifier avant fusion (lecture seule, par l'utilisateur) : en production,
  `SELECT count(*) FROM recipes WHERE owner_id IS NULL` = 9 (les seules lignes sans auteur sont les
  démonstrations ; une recette antérieure à `0003` sans auteur deviendrait copiable par tous).
- Une copie fige le contenu de la démonstration ; une modification ultérieure par l'admin ne la
  suit pas (copie, pas lien). La photo reste celle d'un site tiers : si l'adresse cesse de répondre,
  la démonstration et ses copies la perdent ensemble.
- Retour arrière : code seul. Les copies de démonstrations sont des recettes de groupe ordinaires
  appartenant au copieur ; un repli vers T10 bis les laisse cohérentes. Au déploiement, un onglet
  resté sur T10 bis ignore `canCopy` (clé retirée par Zod) ; au repli, un onglet resté sur T11 ne lit
  plus les recettes (champ requis absent) jusqu'à son rechargement. Le repli vers un déploiement
  antérieur à 014 reste proscrit (ADR-0019).

## Plan de test

Conventions : noms de tests en français, comportement observable. Suites de contrat sur `mémoire`
(paire `createInMemoryRecipesAndGroups()`) + `Postgres (Drizzle + migrations)` (PGlite, stores
Drizzle sous un même `transact`). Routes par `app.request()` sur `groupRecipesScene` (PGlite,
recettes, retours, groupes et authentification sur la même base, sessions réelles, horloge
figée). Personnes : Ana (autrice, propriétaire de « Famille Martin »), Cléo et Admin Martin
(membres), Ève (partie du groupe), Bob (propriétaire d'un autre groupe), Admin (membre de rien),
visiteur.

### Tranche 1 — créer une recette de groupe et ne la montrer qu'à ses lecteurs (serveur)

**Portées** — `server/moderation/read-scope.spec.ts` (+3, + test de type) :

- `listScopeOf` : visiteur → `public` ; compte user → `member(id)` ; admin → `moderator(id)`.
- Type : `ListScope` sur `RecipeStore.getAll`, `FavoriteStore.list` / `merge` ; `ReadScope` sur
  les lectures par identifiant (inchangées) ; `readScopeOf` → `ReadScope`, `listScopeOf` →
  `ListScope` ; `UNRESTRICTED_SCOPE` et `ReadScope` **non assignables** à `ListScope`.

**Pur** — `server/recipes/recipe-audience.spec.ts` (+8) : `canReadRecipe`, table de vérité
`it.each` sur 7 recettes (publique, publique masquée, démonstration masquée, de groupe, de groupe
masquée, privée, privée masquée) × 8 lecteurs (visiteur, membre hors groupe, membre du groupe,
autrice membre / sortie du groupe, sans restriction, admin en liste hors / membre du groupe) ;
ensembles attendus écrits en clair.

**Contrat** — `server/group-audience.spec.ts` (+44 × mémoire / Postgres) : `createInGroup` (audience
`{ group, groupId, groupName }`, relue par un membre ; `null` sans écriture pour un groupe d'un
autre, un groupe inconnu, une personne partie) ; `create` publique ; `getAll` × 7 lecteurs de
liste et `getById` × 6 lecteurs par identifiant (ensembles en clair, l'admin hors groupe ne liste
que les publiques, masquées comprises) ; nom courant du groupe après renommage ; `listOwnedBy`
avec audience ; recettes d'un autre groupe invisibles ; `CommentStore` (page / `getById` vides
pour visiteur, Bob, Ève ; rendus à Cléo, Ana, admin par identifiant ; commentaire refusé à Bob et
Ève ; cumul du masquage) ; `VoteStore` (`tally` / `cast` idem, cumul) ; `FavoriteStore` (favori
gardé mais plus listé après départ du groupe, `merge` filtré, favori posé par l'admin par
identifiant absent de sa liste hors groupe, présent pour l'admin membre).

**Routes** — `server/recipes/group-recipe-creation.spec.ts` (+12) : 201 avec `visibility` de
groupe (autrice propriétaire et membre arrivé par lien) ; publique sans `visibleTo` et avec
`{ kind: 'public' }` ; 422 `GROUP_UNAVAILABLE` identiques (corps comparés) pour groupe inconnu
et groupe d'un autre, rien de créé ; 422 après départ du groupe ; 400 × 4 (privée, UUID mal
formé, groupe sans identifiant, audience inconnue) ; `ownerId` du corps ignoré ; photo libérée et
autorisation supprimée sur 422.

**Balayage transverse et garde d'inventaire** — `server/recipes/group-recipe-reads.spec.ts` :

- Garde (+2) : les routes de `app.routes` (hors `ALL`) sous `/api/recipes`, `/api/comments`,
  `/api/me/favorites`, `/api/me/recipes`, `/api/admin/{recipes,comments,hidden}`,
  `/api/groups/:id/recipes`, `/photos/` sont **exactement** celles de la table d'inventaire
  (balayée, ou non balayée avec sa raison) ; chaque route déclarée balayée a au moins une sonde.
- Balayage (`it.each` sondes × lecteurs, recette de groupe puis recette privée) : lignes 1 (avec
  et sans `q`), 2, 3, 4, 5, 6, 7 (dont `DELETE …/vote`, qui lit : il rend le décompte ou 404),
  8, 10, 11 (routes d'administration refusées 401 / 403 aux non-admins). Attendus dérivés d'une
  table d'accès écrite en clair (par identifiant / en liste / auteur du commentaire) : 404 (ou
  401 sans session, 403 sans droit) ou absence de la liste ; aucun corps exclu ne contient le
  titre, le nom du groupe ni le commentaire. Actions destructrices des ayants droit exclues.
- Fiche avec audience pour chaque lecteur qui la voit par identifiant ; audience dans « Mes
  recettes » de l'autrice (CA4 côté API) ; cumul du masquage (CA8).

**Migrations** — `server/db/migrations.spec.ts` (+14) : colonnes `group_id` (nullable) et
`visibility` (`'public'` par défaut, non nulle) ; contraintes exactes (`recipes_group_author_membership_fk`
composite `(group_id, owner_id) → group_members(group_id, user_id)`, `NO ACTION`, `MATCH SIMPLE`,
les trois `CHECK`) ; index partiel `recipes_group_page_idx` ; états acceptés (démo publique,
groupe de l'autrice, privée) et refusés × 7 ; retrait d'adhésion d'une autrice refusé par la clé ;
suppression du compte en une instruction admise ; `0000 → 0010` : recettes existantes publiques.

**Partagé** — `src/app/core/models/recipe-visibility.model.spec.ts` (+19) : `VisibleToSchema`
(publique, groupe ; refuse privée, UUID mal formé, sans identifiant, inconnue ; écarte
`groupName`), `RecipeVisibilitySchema` (3 états, nom 1..60), `NewRecipeRequestSchema` (défaut
public, groupe gardé, privée refusée). `src/app/core/models/recipe.model.spec.ts` (+3) :
`visibility` requise et lue (groupe, privée).

**Adaptations au nouveau contrat (recalibrées, rouges)** : `server/store.spec.ts` (lecture par id
et création rendent `audience: { kind: 'public' }` ; liste de l'admin = `moderator`) ;
`server/favorite-store.spec.ts` (liste de l'admin = `moderator`) ; `recipe.model.spec.ts`
(réponses avec `visibility`). `server/db/migrations.spec.ts` : la clé `owner_id → users` est
filtrée sur `users` (le nouvel invariant composite est épinglé à part).

Adaptation mécanique : `createDrizzleStore(db)` → `createDrizzleStore(db, transact)` (8 fichiers) ;
`getAll` / `favorites.list` / `merge` en `unrestrictedScope` → `publicScope` ou `memberScope` du
titulaire sur données toutes publiques (`store.spec`, `app.spec`, `favorite-store.spec`,
`account-erasure.spec`, `recipe-photo-lifecycle.spec`) ; `createInGroup` délégué dans les deux
doublures de `RecipeStore` (`uploads.spec`, `recipe-photo-lifecycle.spec`) ; builder front
`visibility` publique par défaut — aucune valeur attendue modifiée.

Harnais (qa) : `server/testing/group-audience.ts` (paires mémoire / Postgres, scène
d'audience), `server/testing/groups.ts` (`groupRecipesScene`, `markPrivate`),
`server/testing/read-scopes.ts` (`AudienceScope`, `moderatorScope`), `server/testing/recipe-builder.ts`
(`audience` publique par défaut, `aGroupRecipe`, `aPrivateRecipe`).

Écarts au plan, justifiés : la matrice des quatre stores est dans **un** fichier de contrat
(`server/group-audience.spec.ts`) et non dans chaque suite : sa paire mémoire importe un module
absent, ce qui aurait empêché de charger les quatre suites existantes au RED. La recette privée
n'est produite qu'en Postgres, par `markPrivate` (le départ qui privatise arrive en tranche 3) ;
la traduction mémoire du cas privé est couverte par `canReadRecipe`. `aGroupRecipe` /
`aPrivateRecipe` côté front attendent leur premier usage (tranche 5). `test-app.ts` garde
`createInMemoryStore()` : basculer sur la paire avant que le module existe casserait les 77
fichiers serveur — **dû au GREEN** (adaptation mécanique, qa).

À faire au GREEN : `read-scope.ts` (`AudienceScope`, `ListScope`, `listScopeOf`) ;
`recipes/recipe-audience.ts` (`canReadRecipe`, `StoredAudienceSchema`, `GroupDirectory`) ;
`groups/in-memory-recipes-and-groups.ts` ; `StoredRecipeSchema.audience`,
`RecipeStore.getAll(ListScope)` et `createInGroup` ; `createDrizzleStore(db, transact)` ;
`FavoriteStore.list` / `merge` en `ListScope` ; `0011` par `pnpm db:generate` ;
`recipe-visibility.model.ts`, `RecipeSchema.visibility`, `NewRecipeRequestSchema` ; `POST
/api/recipes` ; `toRecipeView`. Typecheck attendu sans scaffold : `tsconfig.server.json` 52
erreurs (`TS2305` / `TS2307` des symboles et modules ci-dessus, `TS2554` du second argument de
`createDrizzleStore`, `TS2339` / `TS2353` de `audience` et `createInGroup`, `TS7006` en cascade,
et les assertions de type de `read-scope.spec.ts`) ; `tsconfig.spec.json` 2 (`NewRecipeRequestSchema`,
`./recipe-visibility.model`) ; `tsconfig.app.json` vert. Lint : 217 `no-unsafe-*` /
`no-redundant-type-constituents` en cascade de ces types absents, aucun autre ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-15 09:32, 77 failed / 2430 total, 155 skipped, après `pnpm ng cache clean` ; et `pnpm run
test --exclude src/app/core/models/recipe-visibility.model.spec.ts` le 2026-11-15 09:37, 5 failed
/ 2382 total ; `pnpm run test` complet : échec de construction attendu, `Could not resolve
"./recipe-visibility.model"`). Nature : `AssertionError` (statuts 200/201/204 au lieu de 404 / 422 /
400, recette de groupe présente dans les listes des exclus, `visibility` / `audience` absentes,
`expected [Function] to throw … but got 'column "visibility" … does not exist'`) ; échecs
d'import attendus de `server/group-audience.spec.ts` (`../groups/in-memory-recipes-and-groups.js`)
et `server/recipes/recipe-audience.spec.ts` (`./recipe-audience.js`) ; `TypeError: listScopeOf is
not a function` × 3 ; balayage de la recette privée : `beforeAll` en échec sur `column
"visibility" does not exist` (`markPrivate`), 155 cas non joués. Aucune erreur de harnais. Tests
existants : tous verts hors les 6 recalibrés ci-dessus (référence : 2089 / 2089 avant RED) ;
front : 2377 verts, seuls les 5 tests de `recipe.model.spec.ts` liés à `visibility` échouent.

### Tranche 2 — lister les recettes d'un groupe (serveur)

Port attendu : `pageInGroup(groupId, { after: KeysetCursor | null; limit }, scope: ListScope)` rend
`{ items: readonly StoredRecipe[]; next: KeysetCursor | null }` (forme de `CommentStore.page`), `next`
étant la position `{ createdAt, id }` de la dernière recette rendue quand il en reste.

**Contrat** — `server/group-audience.spec.ts`, bloc « RecipeStore — page du groupe » (+10 ×
mémoire / Postgres) :

- `it.each` sur les 7 lecteurs de liste : la page du groupe rend exactement les recettes de groupe
  de leur ensemble attendu (visiteur, Bob, Ève, admin hors groupe : aucune ; Cléo : la visible ;
  Ana et Admin Martin : visible et masquée), `next` nul.
- Recettes d'un autre groupe jamais mêlées ; la page de « Amis du jeudi » ne rend que la sienne.
- Groupe inconnu : `{ items: [], next: null }`.
- Pagination : 7 recettes, pages de 2 → longueurs `[2, 2, 2, 1]`, concaténation égale à la page
  de 48, ordre `createdAt` puis `id` décroissants, chaque `next` égal à la position de la dernière
  recette de sa page, `null` à la fin.

**Routes** — `server/groups/group-recipes-routes.spec.ts` (+20, `groupRecipesScene`, sessions
réelles) :

- 200 `application/json`, `no-store` ; corps égal à `{ items: <fiches servies à Cléo par GET
/api/recipes/:id, plus récentes d'abord>, nextCursor: null }` ; ni la recette publique d'Ana ni
  celle d'un autre groupe.
- Masquée : absente pour Cléo, présente pour Ana (autrice) et Admin Martin (admin membre).
- 12 par défaut puis la suite au curseur (14 recettes → 12 + 2, `nextCursor` nul) ; parcours
  `limit=3` sur 7 → `[3, 3, 1]` sans doublon ni trou ; `limit=48` sur 49 → 48 et un curseur ;
  `limit=1` → la plus récente et un curseur.
- 400 × 5 limites (0, 49, -1, 2.5, « dix ») et × 7 curseurs (hors base64url, pas du JSON, sans
  date, date invalide, identifiant vide, vide, > 200 caractères).
- 401 sans session ; 404 identique (corps comparés, ni nom du groupe ni titre) pour Bob, Ève
  partie, l'admin hors groupe, un groupe inconnu, un identifiant non UUID, alors que Cléo lit 200.

**Balayage et garde** — `server/recipes/group-recipe-reads.spec.ts` : ligne 9 déclarée balayée
dans l'inventaire ; sonde `GET /api/groups/:id/recipes` × 7 lecteurs × 2 recettes (401 visiteur,
404 Bob / Ève / Admin, 200 pour Ana / Cléo / Admin Martin, listée seulement pour la recette de
groupe ; aucun secret dans un corps exclu). Les 6 cas 404 sont verts dès le RED (route absente) :
ils gardent l'absence de fuite une fois la route montée.

**Type** — `server/moderation/read-scope.spec.ts` : `ListScope` épinglé sur
`RecipeStore['pageInGroup']` (troisième paramètre).

Adaptation mécanique : `server/feedback/comment-cursor.spec.ts` déplacé en
`server/pagination/keyset-cursor.spec.ts` (import `./keyset-cursor.js`, type `KeysetCursor`, titre
du `describe`) ; `server/comment-store.spec.ts` importe le type `KeysetCursor` (3 sites) ;
`pageInGroup` délégué dans les deux doublures de `RecipeStore` (`uploads.spec`,
`recipe-photo-lifecycle.spec`) — aucune valeur attendue modifiée.

Harnais (qa) : `server/testing/test-app.ts` bascule sur `createInMemoryRecipesAndGroups()` (store
de recettes de la paire sauf surcharge `store`, groupes de la paire ; dette de la tranche 1
soldée, suite serveur existante verte) ; `server/testing/groups.ts` : `groupRecipesScene` rend
aussi son store de recettes (`GroupRecipesScene.recipes`), `groupRecipesPath(id, query)`.

Sweeps : aucun contrat existant ne change de valeur ; seul le type `CommentCursor` disparaît
(`grep` : `comment-cursor.spec.ts`, `comment-store.spec.ts`, seuls consommateurs en test). Aucun
état seedé ne change de sens.

Scaffold dû au GREEN (`tsconfig.server.json`, 26 erreurs, aucune autre) : `TS2307`
`./pagination/keyset-cursor.js` (déplacement `git mv` de `server/feedback/comment-cursor.ts`,
`CommentCursor` → `KeysetCursor`, imports de `comment-store.ts` et `feedback-routes.ts`) ;
`TS2339` / `TS2353` `pageInGroup` absent de `RecipeStore` (`server/store.ts`), `TS7006` en
cascade. `tsconfig.spec.json` et `tsconfig.app.json` verts. Lint : 72 `no-unsafe-*` /
`no-redundant-type-constituents` en cascade de ces types, dans les seuls fichiers qui les
importent ; format vert. À faire au GREEN : `server/pagination/keyset-cursor.ts`,
`GroupRecipePageSchema` / `GroupRecipePageQuerySchema` (`recipe-visibility.model.ts`, limite 1..48
défaut 12, curseur 1..200), `pageInGroup` (mémoire + Drizzle), `GET /groups/:id/recipes`
(`getForMember` puis `listScopeOf`, `no-store`).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-15 10:39, 49 failed / 2564 total, après `pnpm ng cache clean`). Nature :
`AssertionError` (`expected 404 to be 200` / `401`, `{ status: 404 } to deeply equal { status: 400 }`,
inventaire `[…27]` au lieu de `[…28]`) ; `TypeError: harness.recipes.pageInGroup is not a
function` (20 cas du contrat) ; fichier `server/pagination/keyset-cursor.spec.ts` non chargé
(`Cannot find module './keyset-cursor.js'`, 16 tests du curseur hors décompte jusqu'au
déplacement). Aucune erreur de harnais. Tests existants : tous verts (2515 passés = 2526 de la
tranche 1 − 16 tests du curseur déplacé − la garde d'inventaire, désormais rouge + 6 sondes 404).

### Tranche 3 — départ, retrait, suppression rendent privé (serveur)

Scène de contrat : la scène d'audience des tranches 1-2, plus une recette de Cléo dans « Famille
Martin », et Ana membre des « Amis du jeudi » de Bob où chacun partage une recette. Audiences lues
par identifiant sans restriction, écrites en clair pour les cinq recettes de groupe.

**Contrat** — `server/group-recipe-release.spec.ts` (+10 × mémoire / Postgres, +1 Postgres) :

- `leave` simple (Cléo) : `{ kind: 'left' }` ; sa recette `private`, celles d'Ana et des Amis du
  jeudi inchangées.
- `leave` avec transmission (Ana) : `{ kind: 'transferred', to: Cléo }` ; ses deux recettes de
  Martin `private` (dont la masquée), celle de Cléo reste à Martin, celle d'Ana aux Amis du jeudi
  aussi.
- `leave` du dernier membre : `{ kind: 'group-deleted' }` ; les trois recettes de Martin `private`,
  l'autre groupe intact.
- `removeMember` (Ana retire Cléo) : `{ kind: 'removed' }` ; seule la recette de Cléo `private`.
- `remove` (Ana supprime Martin) : `{ kind: 'done' }` ; recettes de chaque auteur `private`, autre
  groupe intact.
- `leaveAll` (Ana) : plus aucun groupe ; ses recettes `private` dans **chacun** de ses groupes,
  celle de Cléo reste à Martin, celle de Bob aux Amis du jeudi.
- Autrice : la recette privatisée reste lue par Cléo (`getById`, audience `private`) et figure dans
  « Mes recettes » avec cette audience.
- Anciens co-membres : `getById` nul pour Ana et Admin Martin ; catalogue d'Admin Martin (membre)
  et liste de modération (`moderator`) égaux à leurs ensembles en clair ; page du groupe d'Ana sans
  elle.
- Retours : après départ, page et `getById` du commentaire d'Ana vides pour Ana, commentaire
  d'Admin Martin refusé ; `tally` nul et `cast` refusé pour Admin Martin ; son favori n'est plus
  listé ; Cléo garde le commentaire d'Ana sous sa recette et le décompte `{ up: 1, down: 0 }`.
- Retour au groupe : Cléo qui rejoint par un nouveau lien ne retrouve pas sa recette (`private`,
  absente de la page du groupe).
- **Atomicité** (Postgres) : un déclencheur `BEFORE DELETE ON group_members` qui lève fait rejeter
  `leave` (cause « retrait d’adhésion refusé ») ; la ligne de la recette reste `group` / groupe,
  Cléo reste membre ; déclencheur retiré, le même `leave` rend `left` et la ligne devient
  `private` / `NULL` (clé composite non violée). Le sens inverse (privatisation en échec,
  adhésion gardée) n'est pas testé : la clé composite l'impose déjà.

**Routes** — `server/groups/group-recipe-release-routes.spec.ts` (+5, `groupRecipesScene`,
sessions réelles) : `DELETE …/membership` de Cléo → 200 `{ outcome: 'left' }`, sa fiche
`private` pour elle, 404 pour Ana, absente du catalogue et de la page du groupe d'Ana ; départ de
la propriétaire → 200, fiche `private` pour Ana, 404 pour Cléo, page du groupe de Cléo = sa seule
recette ; dernier départ → `{ outcome: 'group-deleted' }`, deux fiches `private` ; retrait de
Cléo → 204, sa fiche `private`, 404 pour Ana, celle d'Ana `group` ; suppression du groupe → 204,
chaque fiche `private` pour son autrice, 404 croisés.

**Effacement** :

- `server/account/account-erasure.spec.ts` (+1 × mémoire / Postgres) : `eraseAccountData` d'une
  autrice de recette de groupe → ses recettes effacées, celle de Cléo reste à « Famille Martin »
  (audience exacte), Cléo propriétaire.
- `server/account/account-deletion.spec.ts` (+1 × mémoire / Postgres) : suppression par
  l'utilisatrice → 200, sa recette 404 pour Bob, page du groupe de Bob = sa seule recette.
- `server/admin/admin-account-delete.spec.ts` (+1, Postgres) : suppression par l'admin → 204,
  même attendu.
- Les deux cas mémoire sont verts dès le RED : la recette de l'autrice est effacée juste après
  `leaveAll`, aucune différence observable en fin d'effacement ; la privatisation mémoire par
  `leaveAll` est prouvée par le contrat. Ils gardent l'issue complète de l'effacement.

Adaptation mécanique : `account-erasure.spec.ts` et `account-deletion.spec.ts` (2 harnais mémoire)
passent de `createInMemoryStore()` + `createInMemoryGroupStore()` à la paire
`createInMemoryRecipesAndGroups()` — 3 sites repointés, aucune valeur attendue modifiée.

Harnais (qa) : `server/testing/group-audience.ts` exporte `pgliteAudienceHarness` (avec `db`) et
`createdInGroup` accepte un auteur (Ana par défaut) ; helpers locaux `shareWith` (création de
groupe par `POST /api/recipes`) dans les deux scènes d'effacement HTTP.

Sweeps : la sémantique de « retirer une adhésion » change. `grep` des départs / retraits /
suppressions / `leaveAll` dans les suites qui seedent des recettes de groupe
(`group-audience.spec`, `group-recipe-creation.spec`, `group-recipes-routes.spec`,
`group-recipe-reads.spec`, `testing/group-audience.ts`) : aucun ne retire l'adhésion d'un auteur
de recette de groupe (Ève, Bob partent sans recette) ; `migrations.spec.ts` (`DELETE` brut refusé,
effacement en une instruction) reste vrai ; `group-store.spec.ts` et les scènes d'effacement
existantes n'ont aucune recette de groupe. `markPrivate` reste valable. Aucun contrat existant ne
change de valeur.

À faire au GREEN : `GroupRecipeRelease` + `NO_GROUP_RECIPES` (`recipe-audience.ts`),
`createInMemoryGroupStore(release)` (privatisation avant chaque retrait d'adhésion, y compris
`dropGroup`), câblage dans `createInMemoryRecipesAndGroups`, `privatizeGroupRecipes(tx, groupId,
author)` (`server/db/visibility.ts`) dans `leave` (les trois cas), `removeMember` et `remove` du
store Drizzle, après le verrou du groupe et avant le `DELETE`. Aucun scaffold de type : typecheck
(`app`, `spec`, `server`), lint et format verts.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check && pnpm
lint && pnpm typecheck && pnpm test && pnpm test:server` le 2026-11-15 12:36, après `pnpm ng cache
clean` : serveur 29 failed / 2611 total ; front 2401 / 2401 verts). Nature : `AssertionError`
(audiences `group` au lieu de `private`, recette encore lue par les co-membres, `expected 500 to be
200` / `204` sur les routes et les suppressions de compte, `promise rejected … instead of
resolving`) ; en Postgres, le store lève la violation `recipes_group_author_membership_fk`
(`23503`, 11 cas) ; en mémoire, `Recette rattachée à un groupe inexistant` (2 cas, groupe supprimé
sans privatisation). Aucune erreur de harnais. Tests existants : tous verts (2582 passés = 2564 de
la tranche 2 + 16 du curseur désormais chargés + 2 cas mémoire d'effacement).

### Tranche 4 — rendre publique, réserver à un groupe (serveur)

Ports attendus : `publish(id, ownerId)` rend la recette (audience `public`) ou `null` (inconnue, pas
à `ownerId`, démonstration) ; `reserveForGroup(id, ownerId, groupId)` rend `{ kind: 'reserved';
recipe }`, `{ kind: 'not-private' }`, `{ kind: 'group-unavailable' }` ou `{ kind: 'not-found' }`.
Recette privée produite par le chemin réel : l'autrice crée un groupe « Brouillons », y partage la
recette puis le quitte (dernier membre, recette privatisée).

**Contrat** — `server/recipe-visibility-change.spec.ts` (+20 × mémoire / Postgres, scène
d'audience + recettes privées d'Ana, Cléo, Ève) :

- `publish` : recette de groupe → `public`, lue par visiteur (`getById`, `getAll`) et Bob ; privée
  → `public` ; déjà publique → rendue égale à sa relecture (idempotent) ; masquée → `public`,
  `hiddenAt` conservé, toujours absente pour un visiteur ; `null` sans changement pour Cléo sur la
  recette d'Ana, Bob sur la privée d'Ana, une recette inconnue, une démonstration ; commentaire et
  vote de Cléo lus par un visiteur après publication (`page`, `tally` `{ up: 1, down: 0 }`).
- `reserveForGroup` : privée d'Ana → `reserved` avec audience `{ group, Martin, nom }`, lue par
  Cléo (`getById`, `pageInGroup`), pas par Bob ; privée de Cléo (membre non propriétaire) →
  `reserved` ; `not-private` pour publique, de groupe, de groupe masquée (inchangées) ;
  `group-unavailable` pour groupe inconnu, groupe de Bob, groupe quitté par Ève (recette restée
  `private`) ; `not-found` pour recette inconnue et pour Bob visant la privée d'Ana vers son
  propre groupe ; recette réservée redevenue `private` au départ de son autrice.

**Routes** — `server/recipes/visibility-routes.spec.ts` (+25, `groupRecipesScene`, sessions réelles,
horloge à `:30`) :

- Publier : 200 `application/json`, corps égal à la fiche relue par Ana (`visibility` publique,
  `canEdit`), lue par un visiteur et au catalogue public ; privée → publique pour Bob ; déjà
  publique → 200, corps inchangé ; masquée publiée par l'autrice → reste 404 au visiteur et à Cléo.
- Réserver : privée → 200 `{ group, Martin, « Famille Martin » }`, lue par Cléo, 404 pour Bob ;
  409 `RECIPE_NOT_PRIVATE` (publique, déjà de groupe), inchangées ; 422 `GROUP_UNAVAILABLE`
  **identiques** (corps complets comparés) pour groupe inconnu, groupe de Bob, groupe supprimé ;
  recette restée privée.
- Autorisation : 401 sans session (× 2 corps) ; 403 à Cléo et à l'admin non autrice, **corps égal**
  à celui de `PUT /api/recipes/:id` ; 403 à l'admin qui réserve la privée d'Ana ; 404 à Bob égal
  (texte) au 404 d'une recette inconnue, sans « Martin » ni « Carnet » (× 2 recettes) ; 404 à
  Cléo sur la recette masquée ; 403 sur une démonstration (× 2 corps).
- Validation : 400 `problem+json` × 5 corps (privée, groupe sans id, UUID mal formé, inconnue,
  vide), rien changé ; 400 identifiant de 129 caractères.
- Débit : 10 × 200 puis 429, `RateLimit-Limit: 10`, `Retry-After: 30`, autre IP 200, `PUT
/api/recipes/:id` de la même IP 200 (budget distinct de `write`).

**Balayage et garde** — `server/recipes/group-recipe-reads.spec.ts` : `PUT
/api/recipes/:id/visibility` déclarée balayée (ligne 3) ; sonde `{ kind: 'public' }` × lecteurs hors
Ana × 2 recettes (401 visiteur, 403 lecteurs non auteurs, 404 sinon, aucun secret dans un corps
exclu). Action de l'ayant droit exclue (elle rendrait la recette publique pour les sondes
suivantes).

Non testé, justifié : la course « réserver pendant que l'autrice quitte » n'est pas reproductible en
process (PGlite = une connexion, transactions sérialisées) ; l'ordre groupe `FOR UPDATE` → recettes
relève de la revue. Son issue séquentielle est épinglée (`group-unavailable` après départ ; retour
à `private` après réservation puis départ).

Verts dès le RED (route absente → 404 du `notFound`), gardés pour l'absence de fuite : 3 cas de
route (Bob × 2, Cléo sur masquée) et 5 sondes 404 du balayage.

Correction après GREEN (défaut de harnais du test, pas de contrat) : le cas « 403 sur une recette de
démonstration (réserver) » lisait `martin` dans la table `it.each`, évaluée à la collecte avant le
`beforeEach` ; le corps partait sans `groupId` (400 de validation). Les corps passent désormais par
une fonction appelée dans le test ; attendu (403) inchangé. Aucune autre table `it.each` des
tranches 1 à 4 ne lit une variable remplie en `beforeEach` / `beforeAll`.

Adaptation mécanique : `publish` et `reserveForGroup` délégués dans les deux doublures de
`RecipeStore` (`server/images/uploads.spec.ts`, `server/images/recipe-photo-lifecycle.spec.ts`) —
2 sites, aucune valeur attendue modifiée.

Sweeps : aucun contrat existant ne change de valeur ; la seule suite existante touchée est la garde
d'inventaire (route nouvelle, rouge voulue). `grep` `RecipeStore` (implémentations : mémoire,
Drizzle, deux doublures), budgets `rateLimit` (aucune suite n'énumère les buckets), `app.routes`
(seule la garde). Aucun état seedé ne change de sens.

Scaffold dû au GREEN (`tsconfig.server.json`, 30 erreurs, aucune autre) : `TS2339` / `TS2353`
`publish`, `reserveForGroup` absents de `RecipeStore` (`server/store.ts`), `TS7006` en cascade dans
les doublures. `tsconfig.spec.json`, `tsconfig.app.json`, format verts. Lint : 31 `no-unsafe-*` en
cascade, dans les trois seuls fichiers qui appellent ces méthodes. À faire au GREEN :
`ReservationOutcome`, `publish` / `reserveForGroup` (mémoire + Drizzle sous `transact`),
`server/recipes/write-as-author.ts`, `server/recipes/visibility-routes.ts` (`VisibleToSchema`,
`IdParamSchema`, `writeAsAuthor`, `RECIPE_NOT_PRIVATE` 409, `GROUP_UNAVAILABLE` 422), budget
`recipe-visibility` 10/min.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check`, `pnpm
typecheck` (scaffold seul), `pnpm lint` (cascade seule), `pnpm test` et `pnpm test:server` le 2026-11-15 13:48, après `pnpm ng cache
clean` : serveur 70 failed / 2688 total ; front 2401 / 2401 verts). Nature : `AssertionError`
(`expected 404 to be 200` / `403` / `401` / `400` / `422`, `{ status: 404 } to deeply equal {
status: 409 }`, dix 404 au lieu de dix 200, inventaire `[…28]` au lieu de `[…29]`) ; `TypeError:
harness.recipes.publish is not a function` / `reserveForGroup is not a function` (40 cas du
contrat, beforeEach Postgres et mémoire passés). Aucune erreur de harnais. Tests existants : tous
verts hors la garde d'inventaire (2618 passés = 2611 de la tranche 3 − la garde + 8 cas verts dès le
RED).

### Tranche 5 — badge au catalogue, sur la fiche et dans « Mes recettes » (front)

Contrat du badge fixé ici (le plan laisse ouverts trois détails) : hôte `app-visibility-badge`
(seul repère DOM du harnais) ; infobulle `title` égale au libellé complet « Groupe <nom> » pour un
groupe (non exigée pour « Privée ») ; icône de « Publique » libre, seul son texte est épinglé.
`VisibilityBadge` est présentationnel : pas de spec isolé, rendu prouvé par ses trois parents.

**Pur** — `src/app/shared/ui/visibility-label.spec.ts` (+7) : `visibilityLabel` → `null` pour une
publique sans `showPublic` ; `{ text: 'Publique' }` avec ; `{ icon: 'users-three', text: 'Groupe
Famille Martin' }` et `{ icon: 'lock', text: 'Privée' }` quel que soit `showPublic` (`it.each`) ;
nom de 60 caractères gardé entier.

**Catalogue** — `src/app/features/recipes/ui/catalog-page.spec.ts`, bloc « visibilité des recettes
d’un membre » (+10, cartes `RowSlider` de l’accueil et grille `CatalogResults` d’une recherche) :

- chaque carte d’accueil de la recette de groupe porte exactement `['Groupe Famille Martin']`, de
  la privée `['Privée']`, de la publique aucun badge ;
- grille de résultats : `[['Groupe Famille Martin']]`, `[['Privée']]`, `[[]]` ;
- parties du badge : texte affiché = texte lu (hors `aria-hidden`), icône `users-three` / `lock`
  du sprite, tous les `svg` `aria-hidden="true"` ; infobulle « Groupe Famille Martin » ;
- nom long (60 caractères) entier dans le texte lu et l’infobulle (troncature visuelle seulement) ;
- nom hostile `<img src=x onerror=alert(1)>` rendu comme texte, aucun `img` dans le badge ;
- recette de groupe masquée : badge « Masqué » (`hiddenBadgesIn`) et badge du groupe sur la même
  carte ;
- axe WCAG 2.2 AA sans violation avec badges de groupe, privée et masqué.

**Fiche** — `src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts`, bloc « badge de
visibilité » (+5) : badge de groupe unique, parties et infobulle exactes, placé **après** le `h2`
du titre ; « Privée » (cadenas) pour l’autrice ; aucun badge sur une publique ; bandeau « Masqué »
(`role="note"`) et badge du groupe ensemble ; axe sans violation.

**Mes recettes** — `src/app/features/account/ui/my-recipes-page.spec.ts`, bloc « visibilité de
chaque recette » (+5) : cartes `[['Publique'], ['Groupe Famille Martin'], ['Privée']]` dans
l’ordre servi ; parties et infobulle du badge de groupe ; « Publique » lu, icône éventuelle
masquée ; recette de groupe masquée `[1, ['Groupe Famille Martin']]`, toujours ouvrable ; axe
sans violation avec les trois visibilités.

Harnais (qa) : `src/app/shared/ui/testing/visibility-badges.ts` (`visibilityBadgesIn`,
`visibilityLabelsIn` = texte lu hors `aria-hidden`, `visibilityBadgeParts`, `visibilityBadgeTitle`) ;
builders front `FAMILLE_MARTIN`, `aGroupRecipe(group, overrides)`, `aPrivateRecipe(overrides)`
(`recipe.builder.ts`) ; `cardOf` du catalogue remonté au niveau du fichier (+ `cardsOf`) pour être
partagé avec le bloc « recette masquée », sans changement de comportement.

Verts dès le RED, gardés : « aucun badge » d’une publique au catalogue et sur la fiche (2 cas).

Sweeps : nouveau rendu, aucun contrat existant ne change de valeur. `grep` des suites qui rendent
une carte de recette (`catalog-page`, `recipe-detail-modal`, `my-recipes-page`, `similar-recipes`,
`my-favorites-page`) : aucune ne compare le texte complet d’une carte ni le nom accessible du
`role="button"` d’une carte de grille ; le seul badge ajouté sur une recette publique (« Publique »,
`/compte/recettes`) n’est lu que par les titres `h3` et les noms de boutons de cette suite, inchangés.
Aucun état seedé ne change de sens (le builder rend déjà `visibility` publique par défaut).

Scaffold dû au GREEN : `tsconfig.spec.json` 1 erreur `TS2307 './visibility-label'`
(`src/app/shared/ui/visibility-label.ts`, `visibilityLabel(visibility, { showPublic })`) ;
`tsconfig.app.json` vert ; lint : 6 `no-unsafe-*` en cascade dans `visibility-label.spec.ts` seul ;
format vert. `pnpm test` complet : échec de construction attendu (`Could not resolve
"./visibility-label"`). À faire au GREEN : `visibility-label.ts`, `visibility-badge.ts`, badge
dans `CatalogResults`, `RowSlider`, la fiche (sous le titre) et `MyRecipesPage` (`showPublic`) ;
bundle initial mesuré.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
src/app/shared/ui/visibility-label.spec.ts` le 2026-11-15 14:35, après `pnpm ng cache clean` :
front 18 failed / 2421 total ; `pnpm run test:server` 2688 / 2688 verts). Nature : `AssertionError`
uniquement (`expected [] to deeply equal [ 'Groupe Famille Martin' ]`, `expected [ [], [], [] ] to
deeply equal [ [ 'Publique' ], … ]`, `expected 0 to be greater than 0` sur les badges d’une carte,
`expected Set{} …`) ; `visibility-label.spec.ts` (7 tests) non chargé jusqu’à la création du module.
Aucune erreur de harnais. Tests existants : tous verts (2403 passés = 2401 de la tranche 4 + 2 cas
verts dès le RED).

### Tranche 6 — créer une recette pour un groupe (front)

Contrat fixé ici (le plan laisse ouverts trois détails) : chaque option de groupe porte le **nom
seul** du groupe (« Famille Martin », pas « Groupe … ») ; le refus 422 `GROUP_UNAVAILABLE` à la
création s'annonce en **erreur** avec le libellé du § 6, « Ce groupe n’est plus disponible. »
(le repli générique « La demande a été refusée par le serveur. » ne dit rien du groupe) ; l'aide
« aucun groupe » et le message d'échec de lecture sont la description (`aria-describedby`) du
`<select>`. Pendant la lecture des groupes, seule « Tout le monde » est proposée.

**Pur** — `src/app/features/recipe-visibility/domain/group-options.spec.ts` (+4) :
`toGroupOptions([])` → `[]` ; ne garde que `{ id, name }` (`toStrictEqual`) ; tri alphabétique
français, accents et casse compris (`amis du jeudi`, `Écoliers gourmands`, `Famille Martin`,
`zèbres du parc`) ; liste reçue non réordonnée.

**Champ** — `src/app/features/recipe-visibility/ui/visible-to-field.spec.ts` (+6, `TestBed` +
`twoWayBinding('value', signal)`, `HttpTestingController`, `provideRouter([])`) :

- lecture en vol : options `['Tout le monde']`, sélectionnée, valeur `{ kind: 'public' }` ;
- groupes servis `[Les cousins, Famille Martin]` → options `['Tout le monde', 'Famille Martin',
'Les cousins']`, « Tout le monde » sélectionnée, aucune description pendante ;
- choisir « Famille Martin » → `{ kind: 'group', groupId }`, revenir à « Tout le monde » →
  `{ kind: 'public' }` ;
- valeur liée posée par le parent (`Les cousins`) → option sélectionnée ;
- aucun groupe : options `['Tout le monde']`, description exacte « Rejoignez ou créez un groupe
  pour partager une recette en privé. », un seul lien, vers `/groupes` ;
- lecture en échec (500) : options `['Tout le monde']`, valeur publique, description « Vos
  groupes n’ont pas pu être chargés. ».

**Fenêtre d'ajout** — `src/app/components/add-recipe-modal/add-recipe-modal.spec.ts`, bloc
« Fenêtre d’ajout — visible par » (+8, `openAccountApp('/recettes/nouvelle')`, groupes servis à
l'arrivée) :

- `combobox` « Visible par » : « Tout le monde » par défaut puis les groupes ;
- publication par défaut : corps brut `visibleTo` = `{ kind: 'public' }` (présent, pas déduit du
  défaut du schéma), contenu intact ;
- groupe choisi : corps `{ kind: 'group', groupId: FAMILLE_MARTIN.id }`, réponse 201 de groupe →
  statut exact « Succès : Recette « Tarte aux poireaux de Mamie » partagée avec « Famille
  Martin ». », fenêtre fermée, URL `/` ;
- 422 `GROUP_UNAVAILABLE` : alerte exacte « Erreur : Ce groupe n’est plus disponible. », aucun
  statut, fenêtre ouverte, titre gardé, « Famille Martin » toujours sélectionné, URL inchangée ;
- lecture des groupes en échec : seule « Tout le monde », message inline, **aucune** pile de
  notifications, puis publication publique ;
- axe WCAG 2.2 AA sans violation avec groupes, sans groupe, lecture en échec (`it.each`).

**Route** — `src/app/app.routes.spec.ts` (+1) : `recettes/nouvelle` (enfant de `''`) a un
`loadComponent`, ni `component` ni `loadChildren`, garde `[requireSession]`. Le parcours réel
(garde, ouverture, focus, axe) reste prouvé par les tests existants d'`app.spec.ts`, qui
traversent désormais la route paresseuse.

Adaptation mécanique (iso-invariant, anticipée pour le GREEN) :
`src/app/features/recipes/testing/recipe.builder.ts` gagne `aNewRecipeRequest(overrides)`
(`NewRecipeRequestSchema.parse`, publique par défaut) ; `recipe.service.spec.ts` (7 sites) et
`http-recipe.gateway.spec.ts` (2 sites) passent de `aCreateRecipeInput` à `aNewRecipeRequest` pour
`createRecipe` / `gateway.create` — aucune valeur attendue modifiée (les `toEqual(input)` comparent
la même variable). Sweep d'état seedé : toute suite qui ouvre la fenêtre d'ajout par les vraies
routes verra une lecture `GET /api/groups` en vol, qui retient `whenStable`. Réponse tolérante
`[]` ajoutée (aucun effet tant que la requête n'existe pas) : `account-app.harness.ts`
(`answerBackground`, seulement sur `/recettes/nouvelle` pour ne pas devancer les suites de
groupes qui servent leurs propres listes — couvre `add-recipe-modal.spec.ts` et le lien de
`my-recipes-page.spec.ts`) ; `app.spec.ts` (`startAppAt`, et le test « se connecte puis arrive
sur la fenêtre d’ajout » avant son `whenStable`). Autres suites balayées, non concernées : routes
factices (`auth-page.harness`, `require-session.guard.spec.ts`, `require-anonymous.guard.spec.ts`),
`href` seuls (`navbar`, `catalog-page`, `empty-catalogue`), `sign-in-welcome.spec.ts` (aucune
attente de stabilité après l'arrivée).

Scaffold dû au GREEN : `tsconfig.spec.json` 3 erreurs — `TS2307 './group-options'`
(`src/app/features/recipe-visibility/domain/group-options.ts`, `toGroupOptions`), `TS2307
'./visible-to-field'` (`src/app/features/recipe-visibility/ui/visible-to-field.ts`,
`VisibleToField`) et un `TS7006` en cascade ; lint : 9 `no-unsafe-*` en cascade dans ces deux
specs seuls ; `tsconfig.app.json` et `tsconfig.server.json` verts ; format vert. À faire au GREEN :
ces deux modules, `MyGroupOptions`, champ dans `AddRecipeModalComponent` + envoi de `visibleTo`,
`RecipeGateway.create(NewRecipeRequest)`, toast de groupe, libellé du 422 `GROUP_UNAVAILABLE`,
route `recettes/nouvelle` en `loadComponent` ; bundle initial mesuré (baisse attendue).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
src/app/features/recipe-visibility/domain/group-options.spec.ts --exclude
src/app/features/recipe-visibility/ui/visible-to-field.spec.ts` le 2026-11-15 15:17, après `pnpm
ng cache clean` : front 9 failed / 2437 total). Nature : 8 × `Expected one matching request for
criteria "Match by function: isGroupsRead", found none` (la fenêtre ne lit pas encore les groupes ;
assertion de `HttpTestingController`, levée à l'arrivée de chaque scénario), 1 × `AssertionError:
expected 'undefined' to be 'function'` (route encore statique) ; les 10 tests des deux specs
exclus non chargés jusqu'à la création des modules. Aucune erreur de harnais. Tests existants :
tous verts (2428 passés = 2428 de la tranche 5) ; serveur non touché.

Correction d'oracle (au GREEN) : dans le scénario 422 `GROUP_UNAVAILABLE`, la région polie
contient le statut de l'import Marmiton qui précède l'envoi, déjà épinglé par ce fichier ;
`statuses()` attend désormais exactement `[`Succès : ${IMPORTED}`]` au lieu de `[]`. L'égalité
stricte sur un tableau d'un élément échoue toujours si un statut « ajoutée au catalogue » ou
« partagée avec … » s'y ajoute. `pnpm run test` le 2026-11-15 15:38 : 2447 / 2447.

### Tranche 7 — recettes sur la page du groupe (front)

Contrat fixé ici (le plan laisse ouverts cinq détails) : la section est une `region` nommée
« Recettes du groupe » (`h2`), **avant** « Membres » ; chaque carte est un `listitem` portant
**un seul** bouton, nommé par le **titre seul**, et dont le texte lu est, dans l'ordre, titre,
catégorie, durée (« 35 min »), sans badge de visibilité (redondant sur la page du groupe) ;
le client demande `limit=12` explicitement, sans `cursor` à la première page ; le statut de
chargement dit « Chargement des recettes… » ; « Afficher plus de recettes » est décrit par
« N recettes affichées » ; un échec de **première** page s'annonce dans la section (`alert`
« Les recettes du groupe n’ont pas pu être chargées. » + « Réessayer », aucun toast), un échec
de **page suivante** par un toast d'erreur (`failureNotice`, précédent des commentaires), liste
gardée. L'état vide ne rend **ni liste ni bouton** (les suites existantes de la page du groupe
comptent sur une seule `list` et, pour un membre, sur le seul bouton « Quitter le groupe »).

**Pur** — `src/app/features/groups/domain/group-recipe-card.spec.ts` (+6) : `toGroupRecipeCard`
→ `{ id, title, imageUrl, category, minutesLabel: '35 min', hidden: false }` (`toStrictEqual`) ;
durée = préparation + cuisson (`it.each` 0/0, 0/45, 90/0, 25/160) ; `hidden` vrai pour une
recette masquée.

**Gateway** — `src/app/features/groups/infra/http-groups.gateway.spec.ts`, bloc « les recettes
d’un groupe » (+4) : première page `GET /api/groups/:id/recipes` `{ cursor: null, limit: '12' }`,
page rendue telle que servie ; page suivante au curseur, `limit` 12 ; identifiant encodé
(`/api/groups/a%2Fb%3Fc/recipes`) ; corps hors schéma → `ZodError`.

**Section** — `src/app/features/groups/ui/group-recipes.spec.ts` (+25, application réelle à
`/groupes/:id`, `HttpTestingController`) :

- lecture : première requête `{ cursor: null, limit: '12' }` ; statut « Chargement des
  recettes… » sans liste pendant la lecture, disparu ensuite ; ordre servi gardé (`Soupe`,
  `Blanquette`, `Tarte`) ; texte de carte exact ; boutons nommés par le titre ; recette masquée
  de l'autrice : `hiddenBadgesIn` `[1, 0]`, toujours ouvrable ; vide : message exact, ni liste ni
  « Afficher plus » ;
- ouverture : clic sur « Soupe au pistou » → fiche du shell (« Fermer », `h2` du titre, synopsis
  de la recette complète), URL inchangée ;
- « Afficher plus » : 12 + 12 + 2 = 26 titres exacts dans l'ordre (aucun doublon), bouton retiré
  en fin ; requête `{ cursor: 'suite-1', limit: '12' }` ; description « 12 » puis « 15 recettes
  affichées » ; focus sur le bouton de la 13ᵉ recette ; double clic → une seule requête ; échec →
  toast « Erreur : Le service est indisponible. Réessayez plus tard. », 12 titres gardés, même
  curseur redemandé ;
- échec de première page (500 et panne réseau, `it.each`) : `alert` exacte, « Réessayer », aucune
  carte ni toast, `h1` du groupe toujours là ; « Réessayer » relit la première page ;
- retrait d'un membre par la propriétaire (CA7, ajouté à la tranche sur arbitrage de la session
  principale) : retrait accepté → **une seule** relecture de la liste après le `DELETE`, depuis la
  première page (`{ cursor: null, limit: '12' }`), la recette de Bob (« Galette de Bob ») n'est
  plus affichée, seule « Soupe au pistou » reste ; retrait annulé ou refusé (403) → aucune
  relecture, les deux recettes restent ;
- changement de groupe (`/groupes/<jeudi>`) : première page du nouveau groupe, aucune recette du
  précédent, pas de « Afficher plus » ;
- accessibilité : `h2` « Recettes du groupe » puis « Membres (3 sur 30) » ; axe WCAG 2.2 AA sans
  violation (liste à compléter avec recette masquée, vide, échec ; `it.each`).

**Catalogue relu** — `group-page.spec.ts`, bloc « catalogue relu après un changement d’adhésion »
(+5) et `invitation-page.spec.ts` (+2), par le journal des requêtes envoyées (`recordRequests`) :
exactement **une** lecture `GET /api/recipes` partie **après** le départ, le retrait d'un membre,
la suppression du groupe et l'adhésion acceptés ; aucune après un départ annulé, un retrait
refusé (403) ou une adhésion refusée (404 `INVITATION_INVALID`).

Verts dès le RED, gardés (3) : les trois cas « ne relit pas le catalogue » (ils empêchent une
relecture inconditionnelle). Les deux cas « ne relit pas la liste » échouent au RED à l'arrivée
(première page jamais demandée) et deviendront des gardes du même type au GREEN.

Harnais (qa) : `groups-http.ts` gagne `groupRecipesReadOf`, `isGroupRecipesRead(id, cursor)`,
`isAnyGroupRecipesRead`, `aGroupRecipePage(items, nextCursor)` (`GroupRecipePageSchema.parse`) ;
`group-page.harness.ts` gagne `isCatalogueRead`, `catalogueReadsAfter` et un paramètre
`providers` à `openGroup`.

Adaptation mécanique : `invitation-page.spec.ts` — `recordRequests` remonté tel quel dans
`group-page.harness.ts` (1 définition déplacée, imports repointés), aucune valeur attendue
modifiée. Sweep d'état seedé : toute suite qui affiche `/groupes/:id` (`group-page`,
`invitation-page` après adhésion, `groups-page` après création, `invitation-panel`) verra une
lecture de recettes en vol qui retient `whenStable`. Réponse tolérante `aGroupRecipePage()`
(vide) ajoutée à `answerBackground` d'`account-app.harness.ts`, ciblée sur
`GET /api/groups/:id/recipes` seul (sans effet tant que la requête n'existe pas) ; les tests de la
tranche répondent eux-mêmes avant toute attente de stabilité. `app.spec.ts` n'ouvre aucune page
de groupe (non concerné). Bundle : la section vit sous la route paresseuse `groupes` (déjà
épinglée par `app.routes.spec.ts`) ; poids initial mesuré au GREEN (`pnpm build`), hors suite.

Scaffold dû au GREEN : `tsconfig.spec.json` 5 erreurs — `TS2307 './group-recipe-card'`
(`src/app/features/groups/domain/group-recipe-card.ts`, `toGroupRecipeCard`) et 4 × `TS2339
'recipes'` sur `HttpGroupsGateway` (`GroupsGateway.recipes(id, cursor)` + implémentation HTTP) ;
lint : 13 `no-unsafe-*` en cascade dans ces deux specs seules ; `tsconfig.app.json` et
`tsconfig.server.json` verts ; format vert. Le constructeur Angular type-checke les specs : ces
deux fichiers sont exclus du run jusqu'au GREEN. À faire au GREEN : ces deux symboles,
`GroupRecipesFacade`, `GroupRecipes` dans `GroupPage`, `RecipeService.reloadCatalogue()` dans
`GroupFacade` (départ, retrait, suppression) et `InvitationFacade` (adhésion), relecture de la
liste du groupe depuis la première page après un retrait de membre accepté (et seulement
alors).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
src/app/features/groups/domain/group-recipe-card.spec.ts --exclude
src/app/features/groups/infra/http-groups.gateway.spec.ts` le 2026-11-15 16:18, après `pnpm ng
cache clean` : front 29 failed / 2453 total). Nature : 25 × `Expected one matching request for
criteria "Match by function: ", found none. Requests received are: GET /api/me/favorites, GET
/api/recipes` (la page ne lit pas encore les recettes du groupe ; assertion de
`HttpTestingController`), 4 × `AssertionError: expected +0 to be 1` (aucune relecture du
catalogue) ; les 6 tests purs et les 4 tests du gateway non chargés jusqu'au GREEN. Aucune erreur
de harnais. Tests existants : tous verts (2424 passés = 2421 hors gateway exclu + 3 cas verts dès
le RED) ; serveur non touché.

### Tranche 8 — rendre publique et réserver depuis la fiche (front)

Contrat fixé ici (le plan laisse ouverts sept détails) : le panneau `group` « Visibilité » porte
une phrase d'état puis ses boutons, chacun décrit par le titre de la fiche ; phrases exactes
« Privée : vous seul la voyez » et « Visible des membres de « X » » (guillemets à espaces
insécables, comme partout) ; les groupes de l'autrice ne sont lus **qu'à l'ouverture** du dialogue
de réservation (aucune lecture pour afficher le panneau, ni pour une recette de groupe) ;
`ReserveDialog` = `dialog` nommé « Réserver à un groupe », `combobox` « Groupe » (option de valeur
vide choisie d'avance, puis les groupes triés par nom), boutons « Réserver » puis « Annuler » ; le
dialogue se ferme à l'envoi, et sur tout échec (toast, focus rendu à « Réserver à un groupe ») ;
**focus après succès** : titre `h2` de la fiche après publication (le panneau disparaît), « Rendre
publique » après réservation (seule action restante) ; Échap dans le dialogue de réservation ne
ferme **pas** la fiche ; 409 `RECIPE_NOT_PRIVATE` en `warning`.

**Pur** — `src/app/features/recipe-visibility/domain/visibility-confirmations.spec.ts` (+2) :
`publicationRequest(recipe)` → titre « Rendre « Carnet de mamie » publique ? », message « Tout le
monde pourra la voir, avec ses commentaires et ses votes. Cette action est définitive. », bouton
« Rendre publique » ; même demande pour une recette de groupe, titre hostile gardé tel quel.
`src/app/features/recipe-visibility/visibility-notices.spec.ts` (+9) : `visibilityFailureNotice` →
409 `RECIPE_NOT_PRIVATE` `warning` « Seule une recette privée peut être réservée à un groupe. »,
422 `GROUP_UNAVAILABLE` `error` « Ce groupe n’est plus disponible. », 404 `warning` « Cette
recette n’existe plus. » ; génériques (`it.each`) : 409 d'un autre code (conflit), 401, 403, 429,
réseau, 500.

**Gateway** — `src/app/features/recipe-visibility/infra/http-recipe-visibility.gateway.spec.ts`
(+5) : `change(id, { kind: 'public' })` et `change(id, { kind: 'group', groupId })` en `PUT
/api/recipes/:id/visibility`, corps exact, recette servie rendue ; identifiant encodé
(`a%2Fb%3Fc`) ; réponse hors schéma → `ZodError` ; refus 409 transmis en `HttpErrorResponse`.

**Panneau** — `src/app/features/recipe-visibility/ui/recipe-visibility-panel.spec.ts` (+40, fiche
du shell rendue avec `ConfirmDialog` et `ToastStack`, `HttpTestingController`) :

- actions : privée de l'autrice → `['Rendre publique', 'Réserver à un groupe']` et phrase
  « Privée … » ; de groupe → `['Rendre publique']` et phrase du groupe ; boutons décrits par
  « Carnet de mamie » ; admin autrice → les deux actions ; **aucune** action (`it.each`, 6) pour
  l'autrice d'une publique, un membre non auteur, un visiteur, l'admin non autrice (groupe,
  privée), une recette de démonstration ;
- chargement à la demande (`DeferBlockBehavior.Manual`, `it.each`, 7) : 2 blocs différés pour
  l'autrice d'une privée ou d'une recette de groupe, 1 pour une publique, un membre non auteur, un
  visiteur, 2 pour l'admin non autrice (modération), 3 pour l'admin autrice ; panneau affiché sans
  lecture `GET /api/groups` (privée, groupe) ;
- publication : confirmation modale nommée, message en description, boutons `['Annuler', 'Rendre
publique']`, focus sur « Annuler », rien d'envoyé ; confirmée (privée puis groupe) → corps
  `{ kind: 'public' }`, badge retiré, panneau et boutons retirés, recette publique au catalogue,
  toast exact « Recette publiée : tout le monde peut la voir. » ; focus sur le titre de la fiche ;
  annulée par « Annuler » / Échap → aucune requête, badge « Privée », focus rendu à « Rendre
  publique » ; ouverture au clavier (Entrée) ;
- échecs (`WRITE_FAILURES`, 7) : toast exact, badge et actions gardés, catalogue inchangé, focus
  sur « Rendre publique » ; 404 → `warning` « Cette recette n’existe plus. », fiche fermée, retirée
  du catalogue ; nouvelle publication acceptée après un 403 ;
- « Mes recettes » (application réelle `/compte/recettes`, fiche ouverte depuis la carte) : après
  publication, cartes `[['Publique'], ['Publique']]` ; après réservation, `[['Groupe Famille
Martin'], ['Publique']]` — une relecture `GET /api/me/recipes`, si l'écran en fait une, reçoit
  l'état servi (mise à jour locale ou relecture, au choix du GREEN) ;
- axe WCAG 2.2 AA (`it.each`, 3) : panneau privé, panneau de groupe, confirmation ouverte.

**Dialogue de réservation** — `src/app/features/recipe-visibility/ui/reserve-dialog.spec.ts` (+27,
même fiche) :

- ouverture : modale, focus sur « Groupe », boutons `['Réserver', 'Annuler']` ; groupes servis
  `[Les cousins, Famille Martin]` → `['Famille Martin', 'Les cousins']`, aucun choisi (`['']`),
  aucune description ; aucune lecture des groupes avant le clic, **une** après ; aucun groupe
  proposé pendant la lecture ; aucun groupe → description exacte « Rejoignez ou créez un groupe
  pour partager une recette en privé. », un lien `/groupes`, envoi impossible ; lecture en échec →
  « Vos groupes n’ont pas pu être chargés. », ni toast ni envoi ;
- validation : envoi sans choix → description exacte `['Choisissez un groupe.']`, `aria-invalid`
  vrai, focus sur le champ, aucune requête, dialogue ouvert ; l'erreur disparaît au choix d'un
  groupe ;
- réservation : corps `{ kind: 'group', groupId }`, dialogue fermé, badge « Groupe Famille
  Martin », actions `['Rendre publique']`, phrase du groupe, catalogue à jour, toast exact
  « Recette réservée à « Famille Martin ». » ; focus sur « Rendre publique » ; double clic → une
  seule requête ; fermeture par « Annuler », Échap, clic sur le fond (`it.each`) → aucune requête,
  **fiche toujours ouverte**, focus rendu à « Réserver à un groupe » ;
- échecs (`it.each`, 8) : 409 `RECIPE_NOT_PRIVATE`, 422 `GROUP_UNAVAILABLE`, 401, 403, 429 ×2,
  500, réseau → toast exact, dialogue fermé, badge « Privée », phrase et actions gardées, catalogue
  inchangé, focus sur « Réserver à un groupe » ; 404 → fiche fermée, retirée du catalogue ;
- axe WCAG 2.2 AA (`it.each`, 4) : groupes proposés, erreur de validation, aucun groupe, lecture
  en échec.

Verts dès le RED, gardés (10) : les 6 cas « aucune action de visibilité » et les 4 comptes de
blocs différés à 1 bloc (ils interdisent un panneau offert hors de l'autrice d'une recette non
publique).

Harnais (qa) : `src/app/features/recipe-visibility/testing/visibility-http.ts` (`visibilityChange`,
`isVisibilityChange`, `isAnyVisibilityChange`, réponses `recipeNotPrivate`, `groupUnavailable`,
`recipeGone`) ; `src/app/features/recipe-visibility/testing/visibility-fiche.ts`
(`openVisibilityFiche`, bâti sur `openModeratedFiche` réutilisé tel quel : panneau, actions,
phrase d'état, badges, publication, ouverture / choix / envoi de la réservation, `settle` qui
répond à une éventuelle relecture du catalogue avec l'état servi en dernier ; `publishedFrom`,
`reservedFrom` par les builders).

Sweeps : nouveau comportement, aucun contrat existant ne change de valeur. Suites qui ouvrent la
fiche d'une recette non publique dont le lecteur est l'auteur (`recipe-detail-modal.spec.ts`, bloc
badge : « Privée » et groupe masqué ; `group-recipes.spec.ts`, ouverture d'une carte ;
`my-recipes-page.spec.ts`, carte ouvrable) : le panneau y apparaîtra, sans requête par contrat
(lecture des groupes au dialogue seulement) ; aucune ne compte les boutons ni les `group` de la
fiche. Comptes de blocs différés existants (`recipe-moderation.spec.ts`) portés par des recettes
publiques ou non modifiables : inchangés. Aucun état seedé ne change de sens. Hors suite (fin de
tranche) : clavier de bout en bout, 1280 / 375 px, bundle initial (`pnpm build`), `0011` sur
branche Neon puis production avec l'accord de l'utilisateur.

Scaffold dû au GREEN : `tsconfig.spec.json` 3 erreurs `TS2307` — `./visibility-confirmations`
(`src/app/features/recipe-visibility/domain/visibility-confirmations.ts`, `publicationRequest`),
`./visibility-notices` (`src/app/features/recipe-visibility/visibility-notices.ts`,
`visibilityFailureNotice`), `./http-recipe-visibility.gateway`
(`src/app/features/recipe-visibility/infra/http-recipe-visibility.gateway.ts`,
`HttpRecipeVisibilityGateway.change`) ; lint : 23 `no-unsafe-*` en cascade dans ces trois specs
seules ; `tsconfig.app.json` et `tsconfig.server.json` verts ; format vert. Ces trois fichiers sont
exclus du run jusqu'au GREEN. À faire au GREEN : ces trois modules, `RecipeVisibilityGateway`,
`RecipeVisibilityFacade`, `RecipeVisibilityPanel` (`@defer (on immediate)` dans la fiche si
`canEdit` et non publique), `ReserveDialog`, toasts, focus après succès, Échap confiné au dialogue.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude
src/app/features/recipe-visibility/domain/visibility-confirmations.spec.ts --exclude
src/app/features/recipe-visibility/visibility-notices.spec.ts --exclude
src/app/features/recipe-visibility/infra/http-recipe-visibility.gateway.spec.ts` le 2026-11-15
17:02, après `pnpm ng cache clean` : front 57 failed / 2556 total). Nature : 54 ×
`TestingLibraryElementError: Unable to find an accessible element with the role "group" and name
"Visibilité"` (la fiche n'offre pas encore le panneau ; requête Testing Library levée à l'arrivée
de chaque scénario), 3 × `AssertionError: expected [ DeferBlockFixture… ] to have a length of 2|3
but got 1|2` (bloc différé absent) ; les 16 tests purs et du gateway non chargés jusqu'au GREEN.
Aucune erreur de harnais (aucun délai de stabilité, aucune requête restée en vol). Tests
existants : tous verts (2499 passés = 2489 de la tranche 7 + 10 cas verts dès le RED) ; serveur
non touché.

Correction (au GREEN) : dans le cas « montre la recette réservée avec le nom de son groupe dans la
liste », le test cherchait l’option « Famille Martin » juste après la réponse `GET /api/groups`,
alors que la ressource des groupes publie sa valeur après une promesse ; `await app.settle()` est
ajouté après cette réponse, aucune valeur attendue modifiée. Balayage des autres cas T8 : chaque
réponse aux groupes est déjà suivie d’un `settle` (`openReservation`, lecture en cours, lecture
unique). `pnpm run test` le 2026-11-15 17:31 : 2572 / 2572.

### Tranche 9 — ajouter une recette depuis la page du groupe (front)

Contrat fixé ici (le plan laisse ouverts quatre détails) : le lien `link` « Ajouter une
recette » (nom exact) est le **seul** lien de la section, hors de la liste, `href`
`/recettes/nouvelle?groupe=<id du groupe>` ; il n'apparaît qu'une fois la liste lue, **avec ou sans
recettes** (`ready`, `empty`), **jamais** pendant la lecture ni sur un échec de première page (la
seule action y reste « Réessayer » : un lien qui paraît puis disparaît pendant le chargement
n'aide personne, et l'échec garde une action unique) ; le paramètre s'appelle `groupe` ; il est
appliqué **une seule fois**, à la première lecture des groupes réussie, et seulement si son
identifiant figure parmi les options proposées — sinon (mal formé, UUID non proposé, vide, lecture
en échec) « Tout le monde » reste choisi, sans alerte, sans notification, et **aucune** requête
`/api/groups…` autre que la lecture de la liste. Le paramètre n'est pas retiré de l'adresse.

**Section** — `src/app/features/groups/ui/group-recipes.spec.ts`, bloc « ajouter une recette »
(+5, application réelle à `/groupes/:id`) :

- avec des recettes, puis sans recette (`it.each`, 2) : liens de la section = `['Ajouter une
recette']`, `href` exact `/recettes/nouvelle?groupe=<GROUP_ID>` ;
- pendant la lecture de la première page : aucun lien ; présent après la réponse (vide) ;
- échec de première page : aucun lien, « Réessayer » présent ;
- clic (aboutissement) : fenêtre d'ajout ouverte, `Location.path(true)` =
  `/recettes/nouvelle?groupe=<GROUP_ID>`, groupes servis `[Amis du jeudi, Famille Martin]` →
  « Famille Martin » sélectionné dans « Visible par ».

**Fenêtre d'ajout** — `src/app/components/add-recipe-modal/add-recipe-modal.spec.ts`, bloc
« groupe proposé par l’adresse » imbriqué dans « Fenêtre d’ajout — visible par » (+9) :

- `?groupe=<Famille Martin>`, groupes `[Les cousins, Famille Martin]` : options inchangées, « Famille
  Martin » sélectionné, adresse gardée ;
- envoi sans autre choix : corps `visibleTo` = `{ kind: 'group', groupId: FAMILLE_MARTIN.id }` ;
- groupe proposé puis « Les cousins » choisi → `{ kind: 'group', groupId: COUSINS.id }` ;
- groupe proposé puis « Tout le monde » choisi, import Marmiton ensuite (nouveaux cycles de
  détection) → « Tout le monde » toujours choisi, corps `{ kind: 'public' }` (le paramètre ne
  réécrase pas un choix de la personne) ;
- repli silencieux (`it.each`, 4) — identifiant mal formé (`pas-un-uuid`), UUID d'un groupe non
  proposé, paramètre vide, lecture des groupes en échec (500) avec l'identifiant de Famille
  Martin : à l'arrivée « Tout le monde » choisi, `alert` vides, aucune pile de notifications ;
  corps `{ kind: 'public' }` ; requêtes `/api/groups…` envoyées = `['GET /api/groups']` (journal
  `recordRequests`) ;
- visiteur : `/recettes/nouvelle?groupe=<id>` → `/connexion`, `returnUrl` lu par `searchParams` =
  `/recettes/nouvelle?groupe=<id>` ; connexion (`signInAs`) → `Location.path(true)` =
  `/recettes/nouvelle?groupe=<id>`, « Famille Martin » sélectionné.

Accessibilité : les axe existants de la section (`it.each` « liste à compléter » et « aucune
recette partagée », autrice) et de la fenêtre d'ajout analysent la page entière : ils couvriront
le lien dès qu'il existe ; aucun doublon ajouté.

Verts dès le RED, gardés (5) : les 4 replis silencieux (ils interdisent une préselection hors des
options, une alerte ou une lecture de groupe supplémentaire) et l'absence de lien sur échec. Dans
le test du visiteur, la redirection et le `returnUrl` passent déjà (`requireSession` garde la
query, prouvé aussi par `require-session.guard.spec.ts`) ; le test échoue sur la présélection au
retour.

Adaptation mécanique : `add-recipe-modal.spec.ts` — `openStudioWithGroups` scindé en
`withStudio(app)` + ouverture paramétrée (`url`, `providers`, défauts identiques), aucune valeur
attendue modifiée. Sweeps : nouveau comportement, aucun contrat existant ne change de valeur ;
aucun état seedé ne change de sens. Suites qui comptent des liens ou des boutons sur la page du
groupe (`group-page`, `groups-page`, `invitation-page`, `invitation-panel`) : aucune ne compte les
liens de `main` (requêtes par nom : « Mes groupes », « Voir le groupe ») ; les comptes de boutons ne
voient pas un lien. `answerBackground` répond déjà à `GET /api/groups` pour toute adresse qui
commence par `/recettes/nouvelle` (query comprise). Aucun scaffold : typecheck, lint et format
verts.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check && pnpm
lint && pnpm typecheck && pnpm run test` le 2026-11-15 19:45, après `pnpm ng cache clean` : front
9 failed / 2586 total). Nature : 5 × `AssertionError` sur la sélection de « Visible par »
(`expected [ 'Tout le monde' ] to deeply equal [ 'Famille Martin' ]`) ou le corps envoyé
(`expected { kind: 'public' } to deeply equal { kind: 'group', … }`), 2 ×
`TestingLibraryElementError: Unable to find an accessible element with the role "link"`, 1 ×
`expected null not to be null` (lien absent après la lecture), 1 × précondition du test « lien
« Ajouter une recette » attendu » (lien absent avant le clic). Aucune erreur de harnais. Tests
existants : tous verts (2577 passés = 2572 de la tranche 8 + 5 cas verts dès le RED) ; serveur non
touché, `pnpm test:server` 2688 / 2688.

### Tranche 9 bis — retour sur la page du groupe (front)

Contrat fixé ici (le plan laisse ouvert **comment** la fenêtre sait d'où elle vient) : l'origine est
un **paramètre d'URL dédié**, `depuis=groupe`, à valeur **énumérée** (jamais une adresse), ajouté
par le lien de la section : `href` = `/recettes/nouvelle?groupe=<id>&depuis=groupe` (ordre
`groupe` puis `depuis`). Destination de sortie : `/groupes/<groupe>` **si et seulement si**
`depuis` vaut exactement `groupe` **et** `groupe` est un UUID (même validation que la
présélection) ; dans tout autre cas, `/` comme aujourd'hui. La destination ne dépend **pas** des
groupes lus (lecture en échec → retour au groupe quand même) : la page du groupe gère seule un
groupe inconnu. Sorties concernées : « Fermer », « Annuler », Échap, clic sur le fond, publication
réussie (quel que soit « Visible par »). Échec de publication : fenêtre ouverte, adresse inchangée.

Pourquoi ce choix :

- **paramètre d'URL plutôt qu'état de navigation** : l'état d'historique ne survit ni au détour par
  la connexion (`returnUrl` ne transporte qu'une adresse) ni à une ouverture dans un nouvel onglet ;
  la query survit au rechargement et au `returnUrl` (`requireSession` la garde, prouvé en T9) ;
- **paramètre dédié plutôt que `groupe` seul** : CA11 fait de `groupe` une simple _préférence_ de
  visibilité à repli silencieux ; lui faire porter aussi l'origine couplerait deux contrats, ferait
  sortir vers une page de groupe tout lien direct `?groupe=` (CA12 : « ouverte autrement, rien ne
  change ») et ferait atterrir sur la page du groupe les tests de CA11 qui publient ; une valeur
  énumérée ne peut pas devenir une redirection ouverte, la destination n'étant construite que depuis
  l'identifiant validé.

**Fenêtre d'ajout** — `src/app/components/add-recipe-modal/add-recipe-modal.spec.ts`, bloc
« retour à la page du groupe » imbriqué dans « Fenêtre d’ajout — visible par » (+18) :

- fermeture (`it.each`, 4 : « Fermer », « Annuler », Échap, fond) depuis
  `?groupe=<Famille Martin>&depuis=groupe` → `Location.path(true)` = `/groupes/<id>`, fenêtre
  absente, région « Recettes du groupe » rendue ;
- publication réussie (`it.each`, 2 : « Famille Martin », « Tout le monde ») → `/groupes/<id>`,
  fenêtre absente ;
- publication refusée (`it.each`, 2 : 422 `GROUP_UNAVAILABLE`, 500) → fenêtre ouverte, titre
  gardé, adresse = adresse d'arrivée ;
- groupes de la personne en échec (500) puis « Fermer » → `/groupes/<id>` ;
- origine invalide (`it.each`, 7 — `groupe` mal formé, `//evil.example`,
  `https://evil.example/groupes`, `<id>/../../admin`, `depuis=//evil.example`, `depuis` sans
  `groupe`, `groupe` sans `depuis`) puis « Fermer » → `router.url` = `/`, fenêtre absente, une
  seule origine dans les entrées de `PlatformNavigation` (aucune navigation hors du site) ;
- publication réussie avec `groupe=//evil.example&depuis=groupe` → `/`, même origine ;
- visiteur : `returnUrl` = adresse complète (deux paramètres), adresse après connexion identique,
  puis « Fermer » → `/groupes/<id>`.

**Section** — `src/app/features/groups/ui/group-recipes.spec.ts`, bloc « retour sur la page du
groupe » dans « ajouter une recette » (+2, application réelle) :

- lien → fenêtre → « Fermer » → `/groupes/<id>`, fenêtre absente, section relue, titres
  `['Soupe au pistou']` ;
- lien → import Marmiton → publication (201, recette du groupe) → `/groupes/<id>`, première page
  relue au retour et servie avec la recette créée : titres `[recette créée, 'Soupe au pistou']`
  (observable dans le harnais : la section est recréée et relit sa première page).

Changement de contrat (pas une adaptation mécanique) : `STUDIO_FOR_GROUP` passe à
`/recettes/nouvelle?groupe=<id>&depuis=groupe` ; les 3 tests de T9 qui l'assertent (`href` × 2,
adresse après clic) deviennent rouges sur cette valeur. Sweep `groupe=` / `depuis=` sur `src/` :
aucun autre consommateur. Gardes de « ouverte autrement » déjà en place et inchangés :
`app.spec.ts` (fermetures de `/recettes/nouvelle` → `/`, menu « Créer Recette » avec focus rendu),
`add-recipe-modal.spec.ts` (publication sans origine → `router.url` = `/`). Aucun état seedé ne
change de sens : les tests de CA11 (`?groupe=` seul) gardent leur sortie vers `/`.

Verts dès le RED, gardés (10) : 2 échecs de publication, 7 origines invalides, publication avec
adresse hostile — ils interdisent toute navigation sur échec et toute sortie construite depuis
autre chose qu'un UUID accompagné de `depuis=groupe`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check && pnpm
lint && pnpm typecheck && pnpm run test` le 2026-11-15 20:22, après `pnpm ng cache clean` : front
13 failed / 2606 total). Nature : 13 × `AssertionError` — 10 sur l'adresse de sortie
(`expected '' to be '/groupes/<id>'` : la fenêtre ramène encore à l'accueil), 3 sur la valeur du
lien (`expected '/recettes/nouvelle?groupe=<id>' to be '…&depuis=groupe'`). Aucune erreur de
harnais. Tests existants : tous verts (2593 passés = 2586 de la tranche 9 − 3 dont le contrat
change + 10 cas verts dès le RED) ; format, lint, typecheck verts ; aucun scaffold dû au GREEN ;
serveur non touché, `pnpm test:server` 2688 / 2688.

### Tranche 10 — copier une recette publique dans un groupe (serveur)

Contrat fixé ici (le plan laisse ces points ouverts) : la ligne d'inventaire de la photo dupliquée
porte le `byteSize` de la source et `attachedAt` = horloge injectée ; `duplicate` lit l'objet
source (`head`) puis le copie (`copy`), sans aucune suppression sur le chemin nominal ;
`PHOTO_UNAVAILABLE` est journalisé par `console.error(<message>, { key: <clé source> })`, seul
appel, sans email ni identifiant ; sur la sonde de balayage, l'autrice reçoit 409
`RECIPE_NOT_PUBLIC` (recette de groupe ou privée), sans titre ni nom de groupe dans le corps.

**Partagé** — `src/app/core/models/recipe-visibility.model.spec.ts` (+6) :
`RecipeCopyRequestSchema` accepte `{ groupId }` ; refuse corps vide, UUID mal formé, `null`, cible
de visibilité sans identifiant ; écarte titre, auteur et audience envoyés avec le groupe.

**Pur** — `server/recipes/recipe-copy.spec.ts` (+6, carve-out) : `copyDecision` — publique non
masquée → `{ copyable, content }` **strictement égal** à `aCreateRecipeInput` du même contenu
(`bannerUrl`, `caloriesPerServing`, `matchPercentage: 87`, `tags` gardés ; ni `id`, `createdAt`,
`ownerId`, `hiddenAt`, `audience`) ; photo hébergée reprise telle quelle ; `not-public` × 4 (groupe,
privée, groupe masquée, privée masquée : `not-public` passe avant `hidden`) ; publique masquée →
`hidden`.

**Photo** — `server/images/photo-duplicate.spec.ts` (+13, stockage en mémoire, journal
d'opérations) : `kept` sans aucune opération de stockage pour une adresse externe, une adresse
hébergée hors clé, la photo inventoriée de Bob (gardée), une clé définitive sans ligne, l'avatar
d'Ana présenté comme photo de recette ; inventoriée → `attached`, nouvel UUID ≠ source, clé
`recipes/<id>.webp`, adresse publique, octets et type identiques, source intacte, nouvelle ligne
`attached` d'Ana ; opérations exactes `[head(source), copy(source)]` ; deux copies → deux clés ;
`unavailable` (objet absent au `head`, `source-missing`, `source-changed`) sans objet ni ligne
laissés ; panne de `copy` relancée telle quelle, ligne retirée ; panne de `copy` puis de la
libération → `AggregateError([copie, suppression])`. Doublure : sous-classe locale
`FailingCopyStorage` (mode dégradé à un seul fichier).

**Routes** — `server/recipes/recipe-copy-routes.spec.ts` (+30, `groupRecipesScene` PGlite,
photos sur doublures, horloge à `:30`) :

- 201 `application/json`, corps **égal** à la fiche relue par Ana (`canEdit`, `hiddenAt: null`,
  `visibility` de groupe, titre identique, id nouveau) ; contenu égal à l'originale hors identité,
  photo et audience ; photo hébergée propre (adresse ≠, servie 200, mêmes octets, deux lignes
  `attached` d'Ana) ; photo externe reprise sans opération de stockage ; copie sur la page du
  groupe pour Cléo, 404 visiteur et Bob, présente dans « Mes recettes » ; originale inchangée
  (fiche égale avant / après, publique, commentaire, `{ up: 1, down: 0, mine: 1 }`, favori de
  Cléo) et copie sans commentaire ni vote ni favori ; deux copies vers le même groupe ; CA7 :
  départ de l'autrice → copie `private`, 404 à Cléo, originale publique ; sans R2 : adresse reprise.
- 401 ; 403 Cléo et admin non autrice (corps égal au 403 de `PUT /api/recipes/:id`), 403
  démonstration ; 404 Bob × 2 (texte égal au 404 d'une recette inconnue, sans « Martin » ni
  « Carnet »), 404 Cléo sur publique masquée ; 409 `RECIPE_NOT_PUBLIC` × 4 (groupe, privée, groupe
  masquée, groupe + groupe inconnu : refus avant le groupe) ; 409 `RECIPE_HIDDEN` ; 422
  `GROUP_UNAVAILABLE` **identiques** (corps complets) pour groupe inconnu, d'un autre, supprimé,
  quitté, photo dupliquée libérée ; 422 `PHOTO_UNAVAILABLE` ; 400 × 4. Chaque refus vérifie
  l'empreinte inchangée (« Mes recettes », page du groupe, objets, lignes d'Ana).
- Débit commun : 10 `PUT …/visibility` puis copie → 429 (`RateLimit-Limit: 10`,
  `Retry-After: 30`), autre IP 201 ; 10 copies puis `PUT …/visibility` → 429, `PUT
/api/recipes/:id` 200.

**Cycle de vie** — `server/images/recipe-photo-lifecycle.spec.ts` (+8, mémoire + Postgres) :
supprimer l'originale ou la copie efface sa photo (404, objet et ligne) et laisse l'autre servie
à l'identique ; remplacer la photo de l'une laisse l'autre servie. Effacement :
`server/account/account-deletion.spec.ts` (+2, utilisateur, mémoire + Postgres) et
`server/admin/admin-account-delete.spec.ts` (+1, admin, Postgres) — après une copie (deux objets),
aucun objet ni ligne restants. Écart au plan justifié : ces trois cas vivent dans les fichiers qui
câblent déjà `eraseAccountData` avec un `PhotoLibrary`.

**Balayage et garde** — `server/recipes/group-recipe-reads.spec.ts` : `POST
/api/recipes/:id/copies` déclarée balayée (ligne 3) ; sonde `{ groupId }` × 7 lecteurs × 2
recettes (401 visiteur, 409 Ana, 403 lecteurs non auteurs, 404 sinon, aucun secret dans un corps
exclu). Aucune table `it.each` ne lit une variable remplie en `beforeEach` / `beforeAll` (corps
et identifiants passés par des fonctions).

Verts dès le RED (route absente → 404 du `notFound`), gardés pour l'absence de fuite : 3 cas de
route (Bob × 2, Cléo sur masquée) et 5 sondes 404 du balayage.

Sweeps : aucun contrat existant ne change de valeur ; seule suite existante touchée, la garde
d'inventaire (route nouvelle, rouge voulue). `grep` `PhotoLibrary` (une implémentation, aucune
doublure du port à étendre), `recipe-visibility` (aucune suite n'énumère les budgets),
`app.routes` (seule la garde), `discard` / `eraseAllOf` (comportements inchangés). Aucun état
seedé ne change de sens ; aucune adaptation mécanique.

Scaffold dû au GREEN : `tsconfig.server.json` 13 erreurs (`TS2339` `duplicate` absent de
`PhotoLibrary` × 12, `TS2307` `./recipe-copy.js`) ; `tsconfig.spec.json` 1 (`TS2305`
`RecipeCopyRequestSchema`) ; `tsconfig.app.json` et format verts ; lint : 53 `no-unsafe-*` en
cascade, dans les trois seuls fichiers qui référencent ces symboles. À faire au GREEN :
`RecipeCopyRequestSchema`, `server/recipes/recipe-copy.ts` (`copyDecision`),
`PhotoLibrary.duplicate`, `server/recipes/recipe-copy-routes.ts`, montage dans `server/app.ts`
avec un seul `visibilityLimit` partagé.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check`, `pnpm
typecheck` (scaffold seul), `pnpm lint` (cascade seule), `pnpm run test:server` et `pnpm run test`
le 2026-11-16 16:22–16:29, après `pnpm ng cache clean` : serveur 60 failed / 2755 total ; front :
`pnpm run test` complet en échec de construction attendu, `No matching export … for import
"RecipeCopyRequestSchema"`, et `pnpm run test --exclude
src/app/core/models/recipe-visibility.model.spec.ts` 2587 / 2587 verts). Nature : `AssertionError`
(`expected 404 to be 201` / `401` / `403` / `400` / `409` / `422`, `{ status: 404 } to deeply equal
{ status: 409 }`, dix 404 au lieu de dix 201, `copie refusée (404)` dans les `beforeEach` du cycle
de vie, inventaire `[…29]` au lieu de `[…30]`) ; `TypeError: photos.photos.duplicate is not a
function` (13 cas) ; import attendu en échec de `server/recipes/recipe-copy.spec.ts`
(`./recipe-copy.js`, 6 cas non joués). Aucune erreur de harnais. Tests existants : tous verts hors
la garde d'inventaire (2695 passés = 2688 de la tranche 9 bis − la garde + 8 cas verts dès le RED).

Correctif de revue (point 2 et advisory de la `## Review code`) — `server/images/photo-duplicate.spec.ts`
(+2) : `unavailable sans rien copier quand la ligne de la copie ne peut être réclamée` (inventaire
dont `claim` rend `null` après la mise en place de la source → `{ kind: 'unavailable' }`, aucune
opération `copy` au journal, objets `[source]`, lignes d'Ana `[[source, attached]]`) ; `inventorie
la copie, réclamée, avant d'écrire l'objet` (doublure locale `InventoryWitnessStorage` qui relève
l'inventaire au moment du `copy` : `[[source, attached], [copie, attached]]`, verte, épingle
l'ordre « ligne puis objet »). Contrat : `unavailable`, aligné sur `attach` qui rend un refus
(`rejected('not-found')`) et non une exception quand `claim` rend `null` ; l'issue de refus de
`duplicate` est `unavailable` (→ 422 `PHOTO_UNAVAILABLE`), la ligne créée par `duplicate` est
retirée. Harnais : `withPhotos` accepte un `uploads` injecté (défaut inchangé). RED confirmé via
`pnpm typecheck`, `eslint`, `prettier --check` et `pnpm run test:server` le 2026-11-16 17:57,
serveur 1 failed / 2764 total (84 fichiers verts sur 85, les 2763 autres tests verts, dont les 13 existants de `photo-duplicate.spec.ts` et le test d'ordre) ; nature : `AssertionError: expected { kind: 'attached', …(3) } to strictly equal
{ kind: 'unavailable' }`, aucune erreur de harnais.

### Tranche 10 bis — copier depuis la fiche (front)

Contrat fixé ici (le plan laisse ouverts quatre détails) : `visibilityActions` garde le
comportement de T8 pour une recette masquée **non publique** (privée masquée → `['publish',
'reserve']`, groupe masquée → `['publish']`) ; seule la publique masquée perd toute action ;
**après une publication**, la recette devenue publique garde le panneau avec la seule action
« Copier dans un groupe » et la phrase « Visible de tous », et le focus reste porté sur le titre `h2`
de la fiche (valeur T8 inchangée : le bouton activé disparaît) ; le dialogue de réservation n'a
**aucune** description (explication `null`) ; `copiedNotice` d'une copie servie sans groupe →
« Recette copiée dans un groupe. ». Le dialogue de copie reprend l'aide « aucun groupe » et l'aide
d'échec de lecture de T8 telles quelles.

**Pur** — `src/app/features/recipe-visibility/domain/visibility-actions.spec.ts` (+9, `it.each`) :
privée, privée masquée → `['publish', 'reserve']` ; groupe, groupe masquée → `['publish']` ;
publique → `['copy']` ; publique masquée, privée / groupe / publique d'autrui → `[]`.
`src/app/features/recipe-visibility/visibility-notices.spec.ts` (+5) : 409 `RECIPE_NOT_PUBLIC`
`warning` « Seule une recette publique peut être copiée dans un groupe. », 409 `RECIPE_HIDDEN`
`warning` « Une recette masquée ne peut pas être copiée. », 422 `PHOTO_UNAVAILABLE` `error` « La
photo de cette recette est introuvable : la copie n’a pas été faite. » ; `copiedNotice` → `success`
« Recette copiée dans « Famille Martin ». » (insécables), repli sans groupe.

**Gateway** — `src/app/features/recipe-visibility/infra/http-recipe-visibility.gateway.spec.ts`
(+4) : `copyToGroup('r-1', groupId)` en `POST /api/recipes/r-1/copies`, corps `{ groupId }`, copie
servie rendue ; identifiant encodé (`a%2Fb%3Fc`) ; réponse hors schéma → `ZodError` ; refus 409
transmis en `HttpErrorResponse`.

**Catalogue** — `src/app/core/services/recipe.service.spec.ts` (+3) : `addRecipe` place la recette
en tête du catalogue chargé, sans annonce ni requête ; pendant le chargement, le catalogue servi
ensuite est intact ; catalogue indisponible → reste indisponible, vide.

**Panneau** — `src/app/features/recipe-visibility/ui/recipe-visibility-panel.spec.ts` (+11 nets,
fiche du shell) : autrice d'une publique → `['Copier dans un groupe']` et « Visible de tous » ;
bouton décrit par « Tarte publique » ; admin autrice d'une publique → la copie ; aucune action pour
l'autrice d'une publique masquée et l'admin non autrice d'une publique ; blocs différés : 2 pour
l'autrice d'une publique, 1 pour une publique masquée, 3 pour l'admin autrice d'une publique, 2
pour l'admin non autrice d'une publique ; panneau public affiché sans lecture `GET /api/groups` ;
axe sur le panneau public.

**Dialogue** — `src/app/features/recipe-visibility/ui/group-picker-dialog.spec.ts` (renommé depuis
`reserve-dialog.spec.ts`, +1 réservation, +29 copie, même fiche) :

- réservation : dialogue sans description ;
- copie, ouverture : modale `dialog` nommée « Copier dans un groupe », titre, `aria-modal`, focus sur
  « Groupe », boutons `['Copier', 'Annuler']` ; explication exacte reliée au dialogue ; groupes triés,
  aucun choisi, champ sans description ; aucune lecture des groupes avant le clic, une après ;
  ouverture au clavier (Entrée) ; aucun groupe (aide, lien `/groupes`, envoi impossible) ; lecture en
  échec (aide, ni toast ni envoi) ; envoi sans choix → « Choisissez un groupe. », champ invalide et
  focalisé, aucune requête ;
- copie réussie : corps `{ groupId }`, dialogue fermé, toast exact, catalogue `['r-copie', 'r-1',
'r-2']` (copie en tête, visibilité du groupe ; originale publique), aucun `PUT …/visibility` ;
  fiche toujours sur l'originale (`selectedRecipe` = `r-1`, sans badge, « Visible de tous »,
  `['Copier dans un groupe']`) ; focus sur « Copier dans un groupe » ; seconde copie vers le même
  groupe acceptée ; double clic → une requête ; fermeture par « Annuler », Échap, fond (`it.each`) →
  aucune requête, fiche ouverte, catalogue inchangé, focus rendu ;
- échecs (`it.each`, 10) : 409 `RECIPE_NOT_PUBLIC`, 409 `RECIPE_HIDDEN`, 422 `PHOTO_UNAVAILABLE`, 422
  `GROUP_UNAVAILABLE`, 401, 403, 429 ×2, 500, réseau → toast exact, dialogue fermé, catalogue
  inchangé, sans badge, phrase et action gardées, focus sur « Copier dans un groupe » ; 404 → fiche
  fermée, originale retirée du catalogue ; nouvelle copie acceptée après un échec ;
- axe WCAG 2.2 AA (`it.each`, 3) : groupes proposés, erreur de validation, aucun groupe.

**Changements de contrat T8** (pas des adaptations mécaniques) dans
`recipe-visibility-panel.spec.ts` : la ligne « l’autrice d’une recette publique » quitte le
`it.each` « aucune action » (−1 cas : elle reçoit désormais l'action de copie, prouvée par le test
neuf) ; son compte de blocs différés passe de 1 à 2 ; le test « publie la recette privée confirmée »
n'attend plus « panneau et boutons retirés » mais `['Copier dans un groupe']`, « Visible de tous » et
un seul bouton de visibilité dans la fiche (la recette publiée est publique non masquée de
l'autrice) ; le test de focus après publication est renommé (« une fois la recette publiée »),
valeur attendue inchangée (titre `h2`).

Adaptation mécanique : `reserve-dialog.spec.ts` → `group-picker-dialog.spec.ts` (déplacé, intitulés
`describe` « ReserveDialog — » → « GroupPickerDialog en réservation — », type local
`ReservationFailure` → `PickerFailure`) — 6 sites repointés, aucune valeur attendue modifiée.
Harnais : `visibility-fiche.ts` étendu (`COPY`, `COPY_SUBMIT`, `copiedFrom`, `copied` — 201, ajoutée
au catalogue servi aux relectures —, `copies`, `copyRequest`, `shownRecipeId`, `openCopy`, `copy`,
dialogue de groupe paramétré par titre et bouton ; `visibilityButtons` reconnaît aussi « Copier dans
un groupe », ce qui renforce les gardes « aucune action ») ; `visibility-http.ts` (`copyPathOf`,
`copyRequest`, `isCopyRequest`, `isAnyCopyRequest`, `recipeNotPublic`, `recipeHidden`,
`photoUnavailable`, corps calqués sur `server/recipes/recipe-copy-routes.ts`).

Sweeps : état seedé dont le sens change — `aRecipe` crée par défaut une recette **publique, non
masquée, `canEdit: true`** : toute fiche ouverte avec ces défauts montrera le panneau (bouton
« Copier dans un groupe », bloc différé de plus, aucune requête à l'affichage). `grep` des suites qui
ouvrent la fiche (`recipe-detail-modal.spec.ts`, `recipe-feedback.spec.ts`,
`recipe-moderation.spec.ts`, `comment-moderation.spec.ts`, specs d'application via les cartes) :
boutons comptés seulement dans des conteneurs scopés (confirmation, « Modération », titres
similaires), aucun `group` non nommé ni `Tab` dans la fiche, comptes de blocs différés de
`recipe-moderation.spec.ts` portés par `canEdit: false`, `renderDeferred` de
`recipe-feedback.spec.ts` rend tous les blocs sans en compter ; aucun nom « Copier dans un groupe » /
« Copier » / « Visible de tous » ailleurs (seul « Copier le lien », panneau d'invitation, autre
écran). Sonde runtime (condition de la fiche modifiée le temps d'un run) refusée par le garde-fou
de l'environnement : ce balayage repose sur `grep`, le GREEN le confirmera. `ReserveDialog` /
`reserve-dialog` : aucun consommateur de test hors le fichier déplacé.

Verts dès le RED, gardés (5) : aucune action pour l'autrice d'une publique masquée et pour l'admin
non autrice d'une publique, leurs comptes de blocs différés (1 et 2), dialogue de réservation sans
description — ils interdisent une copie offerte hors de l'autrice d'une publique non masquée et une
explication de copie fuyant dans la réservation.

Scaffold dû au GREEN : `tsconfig.spec.json` 9 erreurs — `TS2307` `./visibility-actions`
(`src/app/features/recipe-visibility/domain/visibility-actions.ts`, `visibilityActions`), `TS2305`
`copiedNotice` (`visibility-notices.ts`), `TS2339` `copyToGroup` × 4
(`HttpRecipeVisibilityGateway`), `TS2339` `addRecipe` × 3 (`RecipeService`) ; lint : 14
`no-unsafe-*` en cascade dans ces quatre specs seules ; `tsconfig.app.json`, `tsconfig.server.json`
et format verts. Le compilateur Angular de `ng test` vérifiant les types, ces quatre fichiers sont
exclus du run jusqu'au GREEN (21 tests neufs non joués). À faire au GREEN : `visibilityActions`,
condition de la fiche, `GroupPickerDialog` (`git mv`, entrées `heading`, `submitLabel`,
`explanation`), panneau (`picking`), `copyToGroup` (port + HTTP), `RecipeVisibilityFacade.copyToGroup`,
`copiedNotice` et les trois codes, `RecipeService.addRecipe`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check`, `pnpm
typecheck` (scaffold seul), `pnpm lint` (cascade seule) et `pnpm run test --exclude
src/app/features/recipe-visibility/domain/visibility-actions.spec.ts --exclude
src/app/features/recipe-visibility/visibility-notices.spec.ts --exclude
src/app/core/services/recipe.service.spec.ts --exclude
src/app/features/recipe-visibility/infra/http-recipe-visibility.gateway.spec.ts` le 2026-11-16
17:01, après `pnpm ng cache clean` : front 39 failed / 2585 total). Nature : 37 ×
`TestingLibraryElementError: Unable to find an accessible element with the role "group" and name
"Visibilité"` (la fiche n'offre pas de panneau sur une recette publique, ni après publication),
2 × `AssertionError: expected [ DeferBlockFixture… ] to have a length of 2|3 but got 1|2`. Aucune
erreur de harnais. Rouges = 37 tests neufs + 2 dont le contrat change (publication, blocs différés
de l'autrice d'une publique). Tests existants du run : tous verts (2546 passés = 2541 existants + 5
verts dès le RED) ; serveur non touché.

Correction (au GREEN) : dans « copie une seconde fois la même recette dans le même groupe », l'oracle
attendait deux toasts `[COPIED, COPIED]` alors que la pile de notifications relance un message
identique au lieu de l'empiler (contrat de la spec 009, `notice-stack.spec.ts`,
`notification-store.spec.ts`) ; attendu ramené à `[COPIED]`, et la preuve de la seconde copie
renforcée : deux requêtes `POST …/copies` distinctes, aucune restée en vol, catalogue `['r-copie-2',
'r-copie', 'r-1', 'r-2']`. `pnpm run test` le 2026-11-16 17:30 : 2674 / 2674.

### Tranche 11 — copier une recette de démonstration dans un groupe (serveur + front)

Contrat fixé ici (le plan laisse ouverts ces points) : `copyDecision(null, …)` → `not-found` quel
que soit le lecteur ; une démonstration masquée → `hidden` pour toute personne connectée dans la
fonction pure (la route répond 404 au membre parce qu'il ne la lit pas) ; la copie d'une
démonstration servie au front est éditable (`canEdit: true`, `canCopy: false`). Le builder front
exporte `COPYABLE` (`{ canCopy: true }`) : les fixtures l'étalent (`aRecipe({ …, ...COPYABLE })`),
forme qui compile avant comme après l'ajout du champ à `RecipeSchema`, sans conversion de type ;
`aGroupRecipe` / `aPrivateRecipe` forcent `canCopy: false` (invariant serveur) ; `aRecipe` vaut
`canCopy: false` par défaut.

**Pur** — `server/recipes/recipe-copy.spec.ts` (+19, carve-out ; 7 existants repointés sur
`copyDecision(source, ana)`, valeurs inchangées) : `copyDecision` — démonstration × membre, × admin
→ `copyable`, contenu strictement égal à `aCreateRecipeInput` du même contenu (sans auteur) ;
démonstration × visiteur → `forbidden` ; publique d'Ana × Cléo, × admin, groupe d'Ana × admin →
`forbidden` ; `null` → `not-found`. `copyRefusal` (table, 12) : `null` pour l'autrice sur sa
publique, un membre et l'admin sur une démonstration ; `forbidden` pour le visiteur (démonstration,
publique d'autrice), Cléo et l'admin sur la publique d'Ana, l'admin sur la recette de groupe ou
privée d'Ana (avant `not-public`) ; `not-public` pour la recette de groupe masquée de l'autrice
(avant `hidden`) ; `hidden` pour la publique masquée de l'autrice et la démonstration masquée × admin.

**Vue** — `server/recipes/recipe-copy-right.spec.ts` (+8, `groupRecipesScene`) : `canCopy` vrai sur
chaque démonstration du catalogue pour Cléo et pour l'admin, faux pour le visiteur ; pour l'autrice,
`{ tarte: true, hiddenTarte: false, groupRecipe: false, privateRecipe: false }` ; faux pour Cléo et
l'admin sur la publique d'Ana ; faux pour l'admin sur une démonstration masquée ; aucune clé du
catalogue hors `RecipeSchema.shape` (aucun auteur).

**Routes** — `server/recipes/recipe-copy-routes.spec.ts` (+12, describe « copie d’une recette de
démonstration ») : Cléo → 201, corps `{ title, imageUrl de la démonstration, canEdit: true, canCopy:
false, hiddenAt: null, visibility de groupe }`, égal à sa fiche relue et au contenu de la
démonstration hors identité et droits, « Mes recettes » de Cléo `[copie]`, page du groupe vue par
Ana, démonstration servie au visiteur inchangée, **aucune opération de stockage** ; l'admin membre
→ 201 ; Bob et l'admin non membres → même 422 `GROUP_UNAVAILABLE` (corps complet), rien créé ;
visiteur 401 ; démonstration masquée → 404 à Cléo (texte égal à une recette inconnue), 409
`RECIPE_HIDDEN` à l'admin ; `PUT`, `DELETE`, `PUT …/visibility` sur la démonstration → 403 à Cléo ;
cycle de vie : Cléo supprime sa copie (démonstration identique, aucune opération de stockage),
l'admin supprime la démonstration (`DELETE /api/admin/recipes/:id`, copie de Cléo identique, aucune
opération), Cléo quitte le groupe (copie privée, `canEdit`, 404 à Ana).
**Effacement** — `server/account/account-deletion.spec.ts` (+2, mémoire + Postgres) : Cléo copie
une démonstration puis supprime son compte → catalogue = démonstrations seules, démonstration servie
à l'identique, aucune opération de stockage.

**Front** — `src/app/core/models/recipe.model.spec.ts` (+2) : `canCopy` requis, booléen.
`src/app/features/recipe-visibility/domain/visibility-actions.spec.ts` (+5) : publique copiable non
éditable (démonstration) → `['copy']` ; publique éditable sans `canCopy` → `[]` ; `canCopy` ignoré
sur groupe et privée (3 lignes, objets étalés hors builder).
`recipe-visibility-panel.spec.ts` (+7) : `COPYABLE_DEMO` (`canEdit: false`, `canCopy: true`) →
`['Copier dans un groupe']` + « Visible de tous » pour une personne connectée et pour l'admin ;
bouton décrit par « Pizza de démonstration » ; blocs différés 2 (membre) et 3 (admin) ; panneau sans
lecture des groupes ; axe. `group-picker-dialog.spec.ts` (+3) : copie de la démonstration
(`POST /api/recipes/r-1/copies`, corps `{ groupId }`, toast exact, catalogue `['r-copie', 'r-1',
'r-2']`, copie `canEdit: true` du groupe, fiche restée sur la démonstration, phrase, action et focus
gardés) ; membre sans groupe → aide « Rejoignez ou créez un groupe… » et lien `/groupes`, aucun
envoi ; axe, dialogue ouvert. **Bout en bout** —
`src/app/features/recipe-visibility/demo-recipe-copy.spec.ts` (+1, application complète
`openAccountApp('/')`) : Ana ouvre la démonstration depuis sa carte du catalogue, « Copier dans un
groupe », « Famille Martin », « Copier » → corps `{ groupId }`, toast, catalogue servi
`['r-copie', 'r-1', 'r-2']`, cartes du titre portant un badge = `['Groupe Famille Martin']` (au
moins une). Parcours du harnais vérifié avant le RED sur une fixture d'autrice (copie déjà offerte),
sonde retirée.

**Changements de contrat** (pas des adaptations mécaniques) :

- `recipe-copy-routes.spec.ts` : « refuse 403 sur une recette de démonstration sans autrice »
  devient « copie pour l’autrice, à son nom, une recette de démonstration sans autrice » (201,
  empreinte = « Mes recettes » et page du groupe augmentées de la copie, photos inchangées) ;
  « reprend tout le contenu de l’originale » attend `canCopy: false` sur la copie (l'originale,
  publique de l'autrice, porte `canCopy: true`).
- `visibility-actions.spec.ts` : les lignes « publique de l’auteur » / « publique et masquée de
  l’auteur » se décrivent par le droit (`...COPYABLE` → `['copy']` ; masquée sans droit → `[]`).
- `recipe-visibility-panel.spec.ts`, `group-picker-dialog.spec.ts` : `TARTE` porte `...COPYABLE`.
- `recipe.model.spec.ts` : « lit canEdit… » devient « lit canEdit et canCopy… » (`canEdit: false,
canCopy: true` lus, auteur écarté).
- Harnais `visibility-fiche.ts` : `publishedFrom` pose `...COPYABLE` (vue servie à l'autrice après
  publication) ; `copiedFrom` pose `canEdit: true` (la copie appartient au copieur ; valeur déjà
  vraie pour `TARTE`, aucune attente existante ne bouge) ; nouvelle fixture `COPYABLE_DEMO`.

Adaptation mécanique : `recipe.model.spec.ts` — 7 sites (fixtures littérales passées à
`RecipeSchema`) reçoivent `canCopy: false`, aucune valeur attendue modifiée (les attentes
`toEqual(response)` et `success: false` restent les mêmes ; sans ce champ, chaque refus deviendrait
non discriminant après le GREEN). `recipe-copy.spec.ts` — 7 sites repointés sur
`copyDecision(source, ana)`, aucune valeur attendue modifiée.

Sweeps : contrat `Recipe` élargi (`canCopy` requis) — `grep canEdit` serveur : seuls des
`toMatchObject` (inchangés), `account-routes.spec.ts` en `strictObject(RecipeSchema.shape)` (suit le
schéma), égalité complète entre deux vues seulement dans `recipe-copy-routes.spec.ts` (contrat
ci-dessus) ; front : toutes les recettes servies passent par `aRecipe` / `aGroupRecipe` /
`aPrivateRecipe` sauf `recipe.model.spec.ts` (adapté) ; `aHiddenRecipe` relève d'un autre schéma.
État seedé dont le sens change : `aRecipe({ canEdit: true })` public **n'offre plus** la copie
après le GREEN — suites qui ouvrent une telle fiche (`recipe-detail-modal.spec.ts`,
`recipe-moderation.spec.ts`, `recipe-feedback.spec.ts`, `catalog-page.spec.ts`, specs du shell) :
le panneau disparaît, retour à l'état antérieur à la tranche 10 bis, aucune ne compte le bouton ni
les blocs différés d'une publique éditable (balayage de T10 bis, en sens inverse) ; seules les
suites du panneau et du dialogue l'attendaient (`TARTE` adaptée). `copyDecision(` : deux
appelants, la spec pure et la route. `group-recipe-reads.spec.ts` (sonde `copies` sur recettes de
groupe et privées) : résultats inchangés par l'ordre `forbidden → not-public → hidden`. `decideWrite`
(`authorization.spec.ts`, démonstration 403) : inchangé, voulu.

Verts dès le RED, gardés (11) : serveur — démonstration × membre, × admin → `copyable` (la fonction
actuelle ignore le lecteur), visiteur 401, 404 de Cléo sur démonstration masquée, 3 refus 403
d'écriture sur la démonstration, aucune clé hors schéma ; front — 3 lignes « `canCopy` ignoré sur
groupe et privée ».

Scaffold dû au GREEN : `tsconfig.server.json` 9 erreurs (`TS2305` `copyRefusal`, `TS2554`
`copyDecision` à deux arguments × 8, `server/recipes/recipe-copy.ts`) ; `tsconfig.app.json` et
`tsconfig.spec.json` verts ; lint : 2 `no-unsafe-call` en cascade dans `recipe-copy.spec.ts` seul ;
format vert. À faire au GREEN : `copyRefusal` / `copyDecision(found, viewer)`, `recipeNotFound` /
`authorOnly` exportés de `write-as-author.ts`, route sans `writeAsAuthor`, `canCopy` dans
`toRecipeView` et `RecipeSchema`, `visibilityActions` sur `canCopy`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm format:check`, `pnpm
typecheck` (scaffold serveur seul), `eslint` (cascade seule), `pnpm run test` et `pnpm run
test:server` le 2026-11-16 19:21–19:31, après `pnpm ng cache clean` : front 19 failed / 2692 total,
serveur 35 failed / 2805 total). Nature front : 9 × `TestingLibraryElementError: Unable to find an
accessible element with the role "group" and name "Visibilité"` (aucun panneau sur une
démonstration), 2 × `expected [ DeferBlockFixture… ] to have a length of 2|3 but got 1|2`,
`expected [] to deeply equal [ 'copy' ]`, `expected [ 'copy' ] to deeply equal []`, 4 ×
`expected { … (18) } to deeply equal { … (19) }` (`canCopy` écarté par le schéma), 2 × `expected
true to be false` (`canCopy` absent ou non booléen accepté). Nature serveur : `AssertionError`
(`expected 403 to be 201`, `[403, …] to deeply equal [422, …]`, `{ status: 403 } to deeply equal {
status: 409 }`, `copie refusée (403)` × 5, `canCopy` `undefined` au lieu de `true` / `false`, `{
kind: 'copyable' | 'not-public' } to strictly equal { kind: 'forbidden' }`, copie à 19 clés au lieu
de 20) ; `TypeError: copyRefusal is not a function` (12, export absent) et `Cannot read properties of
null (reading 'audience')` (`copyDecision(null, …)`, signature de T10). Aucune erreur de harnais.
Tests existants : front 2673 passés = 2674 de T10 bis − 4 du modèle (contrat ci-dessus) + 3 verts
dès le RED ; serveur 2770 passés = 2764 − 2 (contrats de `recipe-copy-routes.spec.ts`) + 8 verts dès
le RED.

Correction (au GREEN) : dans « laisse la copie de Cléo intacte quand l’admin supprime la démonstration », l'oracle attendait `200` sur `DELETE /api/admin/recipes/:id`, alors que la route répond `204` (contrat existant, épinglé par `content-removal.spec.ts`) ; attendu ramené à `204`, aucune autre assertion touchée. Les trois assertions suivantes, jamais jouées au RED (404 au visiteur, copie de Cléo identique, aucune opération de stockage), passent : `pnpm run test:server` le 2026-11-16 19:48, 2805 / 2805, et run ciblé `--reporter=verbose` du test seul : 1 passed.

## Journal des tranches

- **Tranche 1 — créer une recette de groupe et ne la montrer qu'à ses lecteurs (serveur)** : GREEN 2526 passed / 2526 total (serveur, PGlite compris ; front 2401 / 2401) · refactor : `compose.ts` déstructure directement la paire de stores ; exports sans consommateur retirés (`RecipeVisibility`, `NewRecipeRequest`).
- **Tranche 2 — lister les recettes d'un groupe (serveur)** : GREEN **SERVER** · refactor : page par clé générique (`KeysetPage`, `KeysetPageRequest`, `toKeysetPage`, `newestFirst`, `isPast`) dans `server/pagination/keyset-cursor.ts`, consommée par les stores de commentaires et de recettes (mémoire et Drizzle) ; problème `invalidCursor` partagé (`server/pagination/invalid-cursor.ts`) par les routes de commentaires et de groupe.
- **Tranche 3 — départ, retrait, suppression rendent privé (serveur)** : GREEN 2611 passed / 2611 total (serveur, PGlite compris ; front 2401 / 2401) · refactor : aucun (seul ajustement sous vert : `NO_GROUP_RECIPES` gardé privé dans `server/groups/group-store.ts`, son unique consommateur, au lieu de `recipe-audience.ts` : l'importer comme valeur y créait un cycle d'import avec `GroupIdSchema` qui laissait `StoredAudienceSchema` indéfini au chargement).
- **Tranche 4 — rendre publique, réserver à un groupe (serveur)** : GREEN partiel 2687 passed / 2688 total (serveur, PGlite compris ; front 2401 / 2401) — reste rouge `refuse 403 sur une recette de démonstration sans autrice (réserver)` : la table `it.each` lit `martin` à la collecte (`undefined`), le corps envoyé est donc invalide et la route répond le 400 de validation (contrat de test à reprendre par qa) · refactor : aucun (`writeAsAuthor` et `groupUnavailable` sortis de `app.ts` par le plan, deux consommateurs chacun). **Vert ensuite** : oracle corrigé par qa (corps passé par une fonction, attendu 403 inchangé), serveur 2688 / 2688.
- **Tranche 5 — badge au catalogue, sur la fiche et dans « Mes recettes » (front)** : GREEN 2428 passed / 2428 total (front ; serveur complet, PGlite compris : 2688 / 2688) · refactor : aucun (seul ajustement sous vert : badge de la grille de résultats passé en `relative` pour s'afficher au-dessus du dégradé de la carte, constaté au navigateur).
- **Tranche 6 — créer une recette pour un groupe (front)** : GREEN partiel 2446 passed / 2447 total (front ; serveur complet, PGlite compris : 2688 / 2688) — reste rouge `signale un groupe devenu indisponible et garde la fenêtre remplie, groupe compris` sur `expect(studio.statuses()).toStrictEqual([])` : le toast d'import (« Recette « … » importée … », `success`, région polie) reste annoncé, comme l'épingle le test existant « Fenêtre d’ajout » (`statuses()` = `[Succès : …importée…]`) ; un échec n'annonce qu'en région assertive (contrat de test à reprendre par qa) · refactor : `PHOTO_REFUSALS`/`photoRefusal` renommés `CODED_REFUSALS`/`codedRefusal` (la table porte désormais `GROUP_UNAVAILABLE`) ; valeur « Tout le monde » écrite en littéral `''` dans `VisibleToField` (constante à un seul site retirée). Bundle initial 673,78 → 601,92 kB (fenêtre d'ajout en chunk paresseux de 24,45 kB). **Vert ensuite** : oracle corrigé par qa (`[Succès : import]` en égalité stricte), front 2447 / 2447.
- **Tranche 7 — recettes sur la page du groupe (front)** : GREEN 2489 passed / 2489 total (front ; serveur complet, PGlite compris : 2688 / 2688) · refactor : `RecipeService` injecté sous le nom `recipeService` (et non `recipes`) dans `GroupFacade` et `InvitationFacade`, pour ne pas le confondre avec la section des recettes. Bundle initial 601,92 → 601,73 kB (section sous la route paresseuse `groupes`). Écart au plan § 2 (relevé en revue) : `GroupRecipesFacade` n'est pas `@Injectable()` fournie par le composant mais créée par `new` dans `GroupRecipes` (contexte d'injection), comme `RecipeCommentsFacade`, pour lire l'input `groupId` sans détour.
- **Tranche 8 — rendre publique et réserver depuis la fiche (front)** : GREEN partiel 2571 passed / 2572 total (front ; serveur complet, PGlite compris : 2688 / 2688) — reste rouge `montre la recette réservée avec le nom de son groupe dans la liste` (`recipe-visibility-panel.spec.ts`, bloc « Mes recettes ») sur `getByRole('option', { name: 'Famille Martin' })` : après `flush` de `GET /api/groups`, le test cherche l'option sans attendre ; `rxResource` (prescrit pour `MyGroupOptions`) ne publie sa première valeur qu'après une promesse (microtâche), le seul `TestBed.tick()` synchrone du `vi.waitFor` qui retrouve le dialogue passe avant. Prouvé : une source synchrone (`toSignal`) fait passer les 8 fichiers de la feature et la fenêtre d'ajout, essai retiré (contrat de test à reprendre par qa : attendre l'option, ou `app.settle()` après la lecture des groupes ; ou arbitrage du plan sur `rxResource`) · refactor : aide du choix de groupe (`hint`) remontée dans `MyGroupOptions`, consommée par `VisibleToField` et `ReserveDialog` (deux sites), `status` rendu privé. Bundle initial 601,73 → 602,05 kB (+0,32 kB : bloc `@defer` et garde d'Échap de la fiche ; panneau et dialogue en chunk paresseux `recipe-visibility-panel` de 8,55 kB). **Vert ensuite** : `app.settle()` ajouté par qa après la lecture des groupes, aucune valeur attendue modifiée, front 2572 / 2572.
- **Tranche 9 — ajouter une recette depuis la page du groupe (front)** : GREEN 2586 passed / 2586 total (front ; serveur complet, PGlite compris : 2688 / 2688) · refactor : groupe de l'adresse validé par `z.uuid().safeParse(…).data ?? null` au lieu de `.nullable().catch(null).parse(…)` (même résultat, une chaîne de schéma de moins) ; `ActivatedRoute` lu une fois (`query`) pour `import` et `groupe`. Bundle initial 602,05 → 602,17 kB (+0,12 kB : liaison `[queryParams]` du lien de la section, mesurée en retirant le seul changement de `GroupRecipes` → 602,05 kB ; fenêtre d'ajout toujours en chunk paresseux, 24,33 kB). Choix laissés au specialist : présélection portée par `VisibleToField` (entrée `proposedGroupId`, effet nommé détruit à la première liste d'options non vide), lien placé sous le contenu de la section (après la liste ou le message d'état vide).
- **Tranche 9 bis — retour sur la page du groupe (front)** : GREEN 2606 passed / 2606 total (front ; serveur `test:server:quick` 2124 passed / 492 skipped, serveur non touché, `test:server` complet non relancé) · refactor : aucun (diff de 6 lignes : `exitCommands` calculé une fois depuis `proposedGroupId` déjà validé par `z.uuid()` et `depuis === 'groupe'`, sortie par `router.navigate(['/groupes', id])` ; lien de la section avec `depuis: 'groupe'`). Bundle initial 602,17 kB, inchangé.
- **Tranche 10 — copier une recette publique dans un groupe (serveur)** : GREEN 2762 passed / 2762 total (serveur complet, PGlite compris ; front 2612 / 2612) · refactor : test de possession d'une photo définitive (`ownedUpload`) partagé par `discard` et `duplicate`, `release` sorti en fonction locale réutilisée par `duplicate` ; un seul `visibilityLimit` construit dans `app.ts` et passé aux deux routes. Bundle initial 602,17 → 602,23 kB (+0,06 kB : `RecipeCopyRequestSchema`, seul fichier front touché).
- **Tranche 10 bis — copier depuis la fiche (front)** : GREEN partiel 2673 passed / 2674 total (front ; serveur : voir récap) — reste rouge `copie une seconde fois la même recette dans le même groupe` (`group-picker-dialog.spec.ts`) sur `expect(fiche.notices()).toEqual([COPIED, COPIED])` : la pile de notifications fusionne un message identique à une notice affichée (`push` de `notice-stack.ts`, épinglé par `notice-stack.spec.ts` et `notification-store.spec.ts` « message identique à une notice affichée ») ; la seconde copie relance le toast existant, la pile n'en montre qu'un (contrat de test à reprendre par qa) · refactor : `change` de la facade généralisé en `perform({ request, confirmation?, onSuccess, notice })` (trois actions) ; codes d'échec de visibilité en table (`RECIPE_NOT_PRIVATE`, `RECIPE_NOT_PUBLIC`, `RECIPE_HIDDEN`, `PHOTO_UNAVAILABLE`) ; `createRecipe` réutilise `addRecipe` ; explication de copie gardée en champ du panneau (constante à un seul site retirée). Bundle initial 602,23 → 602,48 kB (+0,25 kB : `visibilityActions` et condition de la fiche ; panneau et dialogue en chunk paresseux `recipe-visibility-panel` de 11,49 kB). **Vert ensuite** : oracle corrigé par qa (`[COPIED]`, notice identique relancée par la pile — spec 009 — et seconde requête `POST …/copies` prouvée), front 2674 / 2674.
- **Correctifs de revue (points 1 et 2 de la `## Review code`)** : GREEN serveur complet 2764 passed / 2764 total (PGlite compris ; front 2674 / 2674, `check:quick` exit 0) · `duplicate` vérifie `uploads.claim(…)` comme `attach` : réclamation refusée → ligne de la copie retirée, `unavailable`, aucun `storage.copy` · refactor : `picking` du panneau typé `Exclude<VisibilityAction, 'publish'> | null` (le type exporté gagne son consommateur, redéfinition littérale `'reserve' | 'copy'` retirée). Bundle initial 602,48 kB, inchangé.
- **Tranche 11 — copier une recette de démonstration dans un groupe (serveur + front)** : GREEN partiel serveur 2804 passed / 2805 total (complet, PGlite compris) ; front 2692 / 2692 — reste rouge `laisse la copie de Cléo intacte quand l’admin supprime la démonstration` (`recipe-copy-routes.spec.ts:682`) sur `expect(res.status).toBe(200)` : `DELETE /api/admin/recipes/:id` répond **204** (`moderation-routes.ts:180`, épinglé par `content-removal.spec.ts:170` et `:292`), route non touchée par la tranche ; les trois assertions suivantes du test (404 au visiteur, copie de Cléo identique, aucune opération de stockage) ne sont pas exécutées (contrat de test à reprendre par qa) · refactor : aucun (problèmes 404 / 403 extraits par le plan en `recipeNotFound` / `authorOnly`, deux consommateurs chacun : `writeAsAuthor` et la route de copie). Bundle initial 602,48 → 602,49 kB (+0,01 kB : `canCopy` du schéma et `visibilityActions`).

## Verify

Tranche 1 (serveur seul, aucune surface UI). Surface déjà atteignable restructurée : `GET
/api/recipes` (portée de liste) et `POST /api/recipes` (corps `NewRecipeRequestSchema`).

- Étapes : `DATABASE_URL= PORT=3001 pnpm exec tsx server/index.ts` (store mémoire, aucune base
  Neon touchée) ; `curl http://localhost:3001/api/recipes` ; `curl -X POST …/api/recipes` sans
  session avec `visibleTo` de groupe ; arrêt du serveur, `ss -ltnp` sans écouteur sur
  3000/3001/4200/4201.
- Capture (sortie) : `9 recettes; visibilités: ['{"kind": "public"}']` ; POST sans session →
  `401`.
- Console : `Store : mémoire`, `API démarrée sur http://localhost:3001`, `GET /api/health 200`,
  `GET /api/recipes 200`, `POST /api/recipes 401` — aucune erreur.
- Verdict : **PASS**.

Tranche 2 (serveur seul, aucune surface UI). Surface déjà atteignable restructurée : `GET
/api/recipes/:id/comments` (curseur déplacé, page et problème de curseur partagés) ; surface
nouvelle : `GET /api/groups/:id/recipes`.

- Étapes : `DATABASE_URL= PORT=3001 pnpm exec tsx server/index.ts` (store mémoire, aucune base
  Neon) ; `GET /api/recipes/recette-1/comments?limit=2` puis `?cursor=@@@` ; `GET
/api/groups/<uuid>/recipes` sans session ; compte de test local (inscription, lien de
  vérification du journal de dev), groupe, trois recettes de groupe (`POST /api/recipes` avec
  `visibleTo`), parcours `limit=2` puis au curseur, `limit=49`, curseur `@@@`, id non UUID,
  groupe inconnu, catalogue public ; arrêt du serveur, `ss -ltnp` sans écouteur sur
  3000/3001/4200/4201.
- Capture (sortie) : commentaires `200 application/json`, curseur invalide `400` (`path:
cursor`) ; page de groupe sans session `401` ; `200`, `cache-control: no-store`, page 1
  `['Soupe trois', 'Tarte deux']` (visibilité `group`) avec curseur, page 2 `['Gratin un']`,
  curseur `None` ; `limit=49` → `400`, curseur `@@@` → `400`, non UUID → `404`, groupe inconnu
  → `404` ; catalogue public sans aucune recette non publique.
- Console : `Store : mémoire`, requêtes `200` / `201` / `400` / `401` / `404` attendues ; une
  seule ligne `ERROR [Better Auth]: Invalid origin` due à un premier essai avec une `Origin`
  non autorisée (refus attendu, rejoué avec l'origine de dev) — aucune erreur applicative.
- Verdict : **PASS**.

Tranche 3 (serveur seul, aucune surface UI). Surfaces déjà atteignables restructurées : `DELETE
/api/groups/:id` (suppression du groupe), `DELETE /api/groups/:id/membership` (départ, dont le
dernier membre), retrait d'un membre et effacement de compte (`leaveAll`) — toutes privatisent
désormais les recettes de groupe concernées avant de retirer l'adhésion.

- Étapes : `DATABASE_URL= PORT=3001 pnpm exec tsx server/index.ts` (store mémoire, aucune base
  Neon) ; compte de test local (inscription, lien de vérification du journal de dev) ; groupe
  « Groupe supprime » + recette créée pour lui (`POST /api/recipes`, `visibleTo` de groupe), `DELETE
/api/groups/:id` ; groupe « Groupe quitte » + recette, `DELETE /api/groups/:id/membership` de
  l'unique membre ; relecture des deux fiches par l'autrice et sans session, catalogue public,
  « Mes recettes », « Mes groupes » ; arrêt du groupe de processus, `ss -ltnp` sans écouteur sur
  3000/3001/4200/4201.
- Capture (sortie) : avant suppression `{"kind": "group", …, "groupName": "Groupe supprime"}` →
  `DELETE /api/groups/:id 204` → `{"kind": "private"}` ; avant départ `{"kind": "group", …}` →
  `200 {"outcome":"group-deleted"}` → `{"kind": "private"}` ; catalogue public sans les deux
  recettes (`True`) ; fiche sans session `404` ; « Mes recettes » les liste ; « Mes groupes » `[]`.
  Sans la tranche, la relecture levait « Recette rattachée à un groupe inexistant » (500).
- Console : `Store : mémoire`, `API démarrée sur http://localhost:3001`, `200` / `201` / `204` /
  `302` attendus ; aucune ligne d'erreur (0 `error`/`exception`). Trois `400` et deux `404` viennent
  d'un premier essai du script (création de groupe sans `description`, puis identifiants vides),
  rejoué correctement — aucune erreur applicative.
- Verdict : **PASS**.

Tranche 4 (serveur seul, aucune surface UI). Surfaces déjà atteignables restructurées : `PUT
/api/recipes/:id` et `DELETE /api/recipes/:id` (`writeAsAuthor` déplacé), `POST /api/recipes`
(`groupUnavailable` déplacé) ; surface nouvelle : `PUT /api/recipes/:id/visibility`.

- Étapes : `DATABASE_URL= PORT=3001 setsid pnpm exec tsx server/index.ts` (store mémoire, aucune
  base Neon) ; compte de test local (inscription, lien de vérification du journal de dev,
  connexion) ; groupe « Brouillons » + recette de groupe, départ de l'unique membre (recette
  privée) ; groupe « Famille verif » ; `PUT …/visibility` sans session, cible `private`, groupe
  inconnu, réservation, publication, re-réservation de la publique, démonstration ; `PUT
/api/recipes/:id` par l'autrice ; `POST /api/recipes` vers un groupe inconnu ; arrêt du groupe
  de processus, `ss -ltnp` sans écouteur sur 3000/3001/4200/4201, aucun process `tsx` restant.
- Capture (sortie) : départ `200`, fiche `{'kind': 'private'}` ; sans session `401` ; cible
  privée `400` ; groupe inconnu `422 GROUP_UNAVAILABLE` ; réserver `200` `{'kind': 'group', …,
'groupName': 'Famille verif'}`, `canEdit` vrai ; publier `200` `{'kind': 'public'}` ;
  re-réserver `409 RECIPE_NOT_PRIVATE` ; fiche sans session `200` ; démonstration `403` ; `PUT
/api/recipes/:id` `200` ; `POST /api/recipes` groupe inconnu `422 GROUP_UNAVAILABLE` (corps
  identique à celui de la route de visibilité).
- Console : `Store : mémoire`, requêtes `200` / `201` / `400` / `401` / `403` / `409` / `422`
  attendues ; 0 ligne `error`/`exception`.
- Verdict : **PASS**.

Tranche 5 (front). Surfaces déjà atteignables restructurées : cartes de l'accueil (`RowSlider`),
grille de recherche (`CatalogResults`), fiche (`RecipeDetailModal`) et `/compte/recettes`.

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon) ; `ng serve --port 4201` avec un proxy `/api`
  → 3001 (fichier temporaire hors dépôt) ; compte de test local (inscription, lien de vérification
  du journal de dev) ; groupes « Famille Martin », « Les cousins de la branche Martin-Lefebvre du
  Haut-Languedoc! » et « Brouillons » ; recettes « Galette des rois » et « Tourte au confit » de
  groupe, « Carnet de mamie » (groupe « Brouillons » quitté → privée), « Tarte publique » ;
  connexion dans le navigateur ; accueil, recherche « badge », fiche de « Galette des rois »,
  `/compte/recettes`, à 1280 puis 375 px ; arrêt des groupes de processus, `ss -ltnp` sans
  écouteur sur 3000/3001/4200/4201, aucun process `tsx` / `ng serve` restant.
- Capture (relevés DOM et captures d'écran) : accueil, cartes de la rangée « Desserts » —
  « Groupe Famille Martin » (icône groupe), « Groupe Les cousins de la branch… » tronqué (226 px
  dans une carte de 288 px, `title` complet), « Privée » (cadenas), aucun badge sur « Tarte
  publique » ; grille de recherche : 4 cartes, 3 badges, chacun au premier plan
  (`elementFromPoint` = le badge) ; fiche : un badge « Groupe Famille Martin » après le `h2`,
  `title` identique ; `/compte/recettes` : `Publique`, `Privée`, `Groupe Les cousins…` (tronqué),
  `Groupe Famille Martin`. À 375 px : `scrollWidth` 375 sur l'accueil et `/compte/recettes`, chaque
  badge contenu dans sa carte, fiche lisible. Couleurs calculées du badge : `zinc-200` sur
  `zinc-800` (oklch 0.92 / 0.274), paire déjà au tableau du § 6 (11,74).
- Console : navigateur sans erreur (`read_console_messages`, erreurs : aucune) ; API : 0 ligne
  `error`/`exception`.
- Verdict : **PASS**.

Tranche 6 (front). Surface déjà atteignable restructurée : `/recettes/nouvelle` (route devenue
paresseuse, corps de création avec `visibleTo`, toast de création, libellé du 422) ; surface
nouvelle : champ « Visible par ».

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon) ; `ng serve --port 4201` avec un proxy `/api`
  → 3001 (fichier temporaire hors dépôt) ; compte de test local (inscription, lien de vérification
  du journal de dev), groupes « Famille Martin » et « Les cousins » ; connexion dans le navigateur
  à 1280 px ; `/recettes/nouvelle` : « Tarte verif publique » publiée avec « Tout le monde » ;
  « Galette verif groupe » publiée pour « Famille Martin » ; « Clafoutis verif 422 » saisie pour
  « Les cousins », groupe supprimé par l'API avant l'envoi, puis publication ; `/recettes/nouvelle`
  à 375 px ; arrêt des groupes de processus, `ss -ltnp` sans écouteur sur 3000/3001/4200/4201,
  aucun process `tsx` / `ng serve` restant.
- Capture (relevés DOM et captures d'écran) : options `['Tout le monde', 'Famille Martin', 'Les
cousins']`, « Tout le monde » sélectionnée, aucun `aria-describedby` ; publique → `POST
/api/recipes 201`, statut « Succès : Recette « Tarte verif publique » ajoutée au catalogue. »,
  fenêtre fermée, URL `/` ; groupe → `201`, statut « Succès : Recette « Galette verif groupe »
  partagée avec « Famille Martin ». », URL `/` ; groupe supprimé → `422`, alerte « Erreur : Ce
  groupe n’est plus disponible. », fenêtre ouverte, titre « Clafoutis verif 422 » gardé, « Les
  cousins » toujours sélectionné, URL `/recettes/nouvelle`. À 375 px : `scrollWidth` 375, le
  `<select>` (41–334 px) contenu dans la fenêtre (17–358 px), libellé `zinc-400` sur `zinc-900`
  (paire déjà employée par tous les libellés de la fenêtre). Constat hors tranche, préexistant :
  les champs « Quantité » des ingrédients débordent de la fenêtre à 375 px (lignes non touchées).
- Console : navigateur, une seule erreur, le `422` attendu (« Failed to load resource … 422 ») ;
  API : 0 ligne `error`/`exception`.
- Verdict : **PASS**.

Tranche 7 (front). Surfaces déjà atteignables restructurées : `/groupes/:id` (nouvelle section avant
« Membres »), départ, retrait d'un membre, suppression du groupe et adhésion (relecture du
catalogue) ; surface nouvelle : « Recettes du groupe ».

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon) ; `ng serve --port 4201` avec un proxy `/api`
  → 3001 (fichier temporaire hors dépôt, supprimé) ; comptes de test locaux Ana (propriétaire) et
  Bob (membre par lien d'invitation) ; groupe « Famille Verif » avec 13 recettes d'Ana et 2 de Bob,
  groupe « Groupe vide » ; connexion d'Ana dans le navigateur à 1280 px ; « Afficher plus de
  recettes » ; ouverture de « Recette Ana n°03 » ; retrait de Bob confirmé ; « Groupe vide » ;
  page du groupe à 375 px ; arrêt des groupes de processus, `ss -ltnp` sans écouteur sur
  3000/3001/4200/4201, aucun process `tsx` / `ng serve` restant.
- Capture (relevés DOM et captures d'écran) : `h2` « Recettes du groupe » puis « Membres (2 sur 30) » ; 12 cartes (image, titre, catégorie, durée), « 12 recettes affichées » ; après « Afficher
  plus » 15 titres sans doublon, focus sur « Recette Ana n°03 » (13ᵉ), bouton retiré, requête
  `?limit=12&cursor=…` ; clic sur une carte → fiche du shell (`h2` « Recette Ana n°03 »), URL
  inchangée ; retrait de Bob → `DELETE …/members/… 204`, toast « Succès : Bob Verif a été retiré
  du groupe. », une seule relecture `GET …/recipes?limit=12` puis `GET /api/recipes` (catalogue),
  liste repartie de la première page sans « Galette de Bob n°1/2 » ; « Groupe vide » : « Aucune
  recette n’est encore partagée avec ce groupe. », ni liste ni bouton. À 375 px : `scrollWidth`
  375, section 16–359 px, 0 carte qui déborde. Couleurs : titres `white`, métadonnées `zinc-400`
  sur `zinc-900/60` (paire déjà employée par la liste des membres).
- Console : navigateur sans erreur (`read_console_messages`, erreurs : aucune) ; API : 0 ligne
  `error`/`exception`. Constat hors tranche, préexistant (fiche du shell) : `Échap` ne ferme pas la
  fiche et sa fermeture ne rend pas le focus à la carte ouvrante.
- Verdict : **PASS**.

Tranche 8 (front). Surfaces déjà atteignables restructurées : fiche du shell (`RecipeDetailModal` :
titre focalisable, nouveau bloc différé, Échap venu d'un dialogue de la fiche ignoré) et
`/compte/recettes` (liste mise à jour par la fiche) ; surfaces nouvelles : panneau « Visibilité »,
confirmation de publication, dialogue « Réserver à un groupe ».

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon) ; `ng serve --port 4201` avec un proxy `/api`
  → 3001 (fichier temporaire hors dépôt) ; compte de test local (inscription, lien de vérification
  du journal de dev, connexion), groupes « Famille Martin », « Les cousins », « Brouillons » ;
  « Galette des rois » pour « Famille Martin », sept recettes pour « Brouillons » puis départ
  (recettes privées) ; connexion dans le navigateur, `/compte/recettes` à 1280 px, parcours au
  clavier (Entrée, Tab, flèches, Échap) : publier « Galette des rois » (groupe), réserver
  « Carnet de mamie » (Échap dans le dialogue, envoi sans choix, puis « Famille Martin ») ; erreurs
  provoquées : « Clafoutis 409 » publiée par l'API dialogue ouvert puis réservée (409),
  « Les cousins » supprimé par l'API dialogue ouvert puis choisi (422), « Soupe 404 » supprimée par
  l'API fiche ouverte puis publiée (404), API arrêtée puis publication de « Tourte au confit »
  (502 du proxy) ; fiche et dialogue à 375 px ; arrêt des groupes de processus, `ss -ltnp` sans
  écouteur sur 3000/3001/4200/4201, aucun process `tsx` / `ng serve` restant.
- Capture (relevés DOM et captures d'écran) : panneau de groupe « Visible des membres de « Famille
  Martin » » + `['Rendre publique']`, boutons décrits par `recipe-detail-title`, aucune lecture
  `GET /api/groups` à l'affichage ; confirmation modale « Rendre « Galette des rois » publique ? »,
  focus sur « Annuler », Tab puis Entrée → toast « Succès : Recette publiée : tout le monde peut la
  voir. », panneau et badge retirés, focus sur le `h2` de la fiche, carte « Publique » dans « Mes
  recettes » ; « Carnet de mamie » : panneau « Privée : vous seul la voyez » + deux actions ;
  dialogue modal, une lecture des groupes, focus sur « Groupe », options `['Choisir un groupe',
'Famille Martin', 'Les cousins']` ; Échap → dialogue fermé, **fiche ouverte**, focus rendu à
  « Réserver à un groupe » ; envoi sans choix → `aria-invalid="true"`, description « Choisissez un
  groupe. », focus sur le champ, aucune requête ; flèche bas → erreur retirée ; envoi → dialogue
  fermé, toast « Succès : Recette réservée à « Famille Martin ». », badge « Groupe Famille Martin »,
  panneau du groupe, focus sur « Rendre publique », carte « Groupe Famille Martin » dans la liste.
  Erreurs : 409 → « Avertissement : Seule une recette privée peut être réservée à un groupe. » ;
  422 → « Erreur : Ce groupe n’est plus disponible. », dialogue fermé, recette toujours privée,
  focus sur « Réserver à un groupe » ; 404 → « Avertissement : Cette recette n’existe plus. »,
  fiche fermée ; panne → « Erreur : Le service est indisponible. Réessayez plus tard. », focus sur
  « Rendre publique ». Le 429 n'a pas pu être provoqué depuis le navigateur (le débit compté par
  `curl` direct et celui passé par le proxy ne partagent pas la même clé) : couvert par les suites.
  À 375 px : `scrollWidth` 375, panneau 41–334 px, boutons contenus, dialogue 19–356 px. Couleurs :
  boutons `zinc-200` sur `zinc-800` (tableau du § 6), phrase `zinc-300` sur `zinc-900` (paire du
  synopsis de la fiche), dialogue aux classes de `GroupFormDialog`.
- Console : navigateur, seules les quatre réponses provoquées (« Failed to load resource » 409,
  422, 404, 502) ; API : 0 ligne `error`/`exception`.
- Verdict : **PASS** (runtime) ; un test de la tranche reste rouge (cf. journal). Corrigé depuis : la suite front est verte (2572 / 2572).

Tranche 9 (front). Surface déjà atteignable restructurée : section « Recettes du groupe »
(`GroupRecipes`, nouveau lien) et fenêtre d'ajout (`AddRecipeModalComponent` lit `groupe`,
`VisibleToField` présélectionne).

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon) ; `ng serve --port 4201` avec un proxy `/api`
  → 3001 (fichier temporaire hors dépôt) ; compte de test local (inscription, lien de vérification
  du journal de dev), groupes « Famille Martin » et « Les cousins » créés par l'API. Visiteur :
  `/recettes/nouvelle?groupe=<Famille Martin>` → connexion dans le navigateur → retour ; page
  `/groupes/<Famille Martin>` (état vide) → clic sur « Ajouter une recette » → fenêtre remplie à la
  main (titre, synopsis, deux ingrédients, une étape ; l'exemple Marmiton n'est pas utilisé pour ne
  pas appeler un site tiers) → « Publier sur RecetteFlix » → retour à la page du groupe ;
  paramètres `pas-un-uuid`, UUID non proposé, vide ; à 1280 puis 375 px (lien activé au clavier,
  Entrée) ; arrêt des groupes de processus, `ss -ltnp` sans écouteur sur 3000/3001/4200/4201, aucun
  process `tsx` / `ng serve` restant.
- Capture (relevés DOM et captures d'écran) : visiteur → `/connexion?returnUrl=%2Frecettes%2Fnouvelle%3Fgroupe%3D<id>`,
  après connexion `/recettes/nouvelle?groupe=<id>`, options `['Tout le monde', 'Famille Martin',
'Les cousins']`, sélection `['Famille Martin']`. Section vide : texte « Aucune recette n’est encore
  partagée avec ce groupe. » puis le lien, seul lien de la section, `href`
  `/recettes/nouvelle?groupe=<id>` ; clic → adresse gardée, sélection `['Famille Martin']` ; envoi →
  `POST /api/recipes` 201, toast « Succès : Recette « Tarte du groupe T9 » partagée avec « Famille
  Martin ». » ; page du groupe : carte « Tarte du groupe T9 », lien hors de la liste. Paramètres
  invalides (les trois cas) : sélection `['Tout le monde']`, aucune alerte dans la fenêtre, aucun
  statut, requêtes `/api/groups…` = `['/api/groups']` (Resource Timing), adresse gardée. À 375 px :
  `scrollWidth` 375, lien 16–185 px (36 px de haut), `zinc-200` sur `zinc-800` (paire des boutons
  secondaires du groupe) ; fenêtre ouverte au clavier, `scrollWidth` 375, « Visible par » 35–340 px,
  « Famille Martin » choisi.
- Console : navigateur sans erreur (`read_console_messages`, erreurs : aucune) ; API : 0 ligne
  `error`/`exception`. Constat hors tranche, préexistant : après l'envoi, la fenêtre ramène à
  l'accueil (`/`) et non à la page du groupe (navigation de sortie inchangée, hors périmètre T9).
- Verdict : **PASS**.

Tranche 9 bis (front). Surface déjà atteignable restructurée : sortie de la fenêtre d'ajout
(`AddRecipeModalComponent.close`, toutes les fermetures et la publication réussie) et lien de la
section « Recettes du groupe ».

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon) ; `ng serve --port 4201` avec un proxy `/api`
  → 3001 (fichier temporaire hors dépôt) ; compte de test local, groupe « Famille Martin » et
  recette de groupe « Soupe au pistou » créés par l'API ; connexion dans le navigateur. Page
  `/groupes/<id>` → « Ajouter une recette » → « Fermer » ; de nouveau → Échap ; de nouveau →
  fenêtre remplie à la main (sans l'exemple Marmiton) → « Publier sur RecetteFlix » ; menu « Créer
  Recette » → « Fermer » ; adresses piégées puis « Fermer » : `groupe=//evil.example`,
  `groupe=https://evil.example/groupes`, `groupe=<id>/../../admin`, `depuis=//evil.example`,
  `depuis` sans `groupe`, `groupe` sans `depuis`, `groupe=pas-un-uuid` ; arrêt des groupes de
  processus, `ss -ltnp` sans écouteur sur 3000/3001/4200/4201, aucun process `tsx` / `ng serve`.
- Capture (relevés DOM et capture d'écran) : lien `href`
  `/recettes/nouvelle?groupe=<id>&depuis=groupe` ; fenêtre ouverte, « Visible par » = « Famille
  Martin » ; « Fermer » → `/groupes/<id>`, fenêtre absente, « Soupe au pistou » affichée ; Échap →
  `/groupes/<id>`, fenêtre absente, focus sur le titre « Famille Martin » ; publication →
  `/groupes/<id>`, toast « Succès : Recette « Tarte du retour T9bis » partagée avec « Famille
  Martin ». », section `['Tarte du retour T9bis', 'Soupe au pistou']` (capture : page du groupe avec
  les deux cartes et le toast) ; menu « Créer Recette » → `/recettes/nouvelle` → « Fermer » → `/` ;
  les sept adresses piégées → `http://localhost:4201/`, fenêtre absente, aucune sortie du site.
- Console : navigateur sans erreur (`read_console_messages`, erreurs : aucune) ; API : 0 ligne
  `error`/`exception`.
- Verdict : **PASS**.

Tranche 10 (serveur seul, aucune surface UI). Surface déjà atteignable restructurée : `PUT
/api/recipes/:id/visibility` (limiteur `recipe-visibility` désormais construit une fois et partagé) ;
surface nouvelle : `POST /api/recipes/:id/copies`.

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon, aucun R2 : photos non configurées, adresse
  reprise) ; compte de test local (inscription, lien de vérification du journal de dev,
  connexion) ; groupe « Famille verif » ; recette publique « Tarte verif T10 » (photo externe) ;
  copie vers le groupe ; page du groupe ; originale sans session ; copie d'une recette de groupe ;
  groupe inconnu ; recette de démonstration ; sans session ; corps invalide ; copie lue sans
  session ; `PUT …/visibility` sur la copie ; arrêt du groupe de processus, `ss -ltnp` sans
  écouteur sur 3000/3001/4200/4201.
- Capture (sortie) : copie `201`, id nouveau, titre identique, `{'kind': 'group', …, 'groupName':
'Famille verif'}`, `canEdit` vrai, `hiddenAt` nul, photo externe reprise ; page du groupe
  `[('Tarte verif T10', 'group')]` ; originale sans session `200` `{'kind': 'public'}` ; recette de
  groupe `409 RECIPE_NOT_PUBLIC` ; groupe inconnu `422 GROUP_UNAVAILABLE` ; démonstration `403` ;
  sans session `401` ; `groupId` invalide `400` ; copie sans session `404` ; `PUT …/visibility`
  `200` `{'kind': 'public'}`.
- Console : `Store : mémoire`, requêtes `200` / `201` / `400` / `401` / `403` / `404` / `409` /
  `422` attendues ; 0 ligne `error`/`exception`.
- Verdict : **PASS**.

Tranche 10 bis (front). Surface déjà atteignable restructurée : la fiche de **toute** recette
publique non masquée de son auteur (panneau « Visibilité » désormais rendu), le panneau des recettes
privées et de groupe (boutons dérivés de `visibilityActions`, dialogue renommé `GroupPickerDialog`),
la facade (`change` généralisé en `perform`) et `RecipeService.createRecipe` (`addRecipe`).

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon, aucun R2 : photo externe reprise) ;
  `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier temporaire hors dépôt) ; compte de
  test local (inscription, lien de vérification du journal de dev), groupe « Famille Martin » et
  recette publique « Tarte verif T10bis » créés par l'API ; connexion dans le navigateur. Au
  clavier : carte focalisée → Entrée (fiche) → « Copier dans un groupe » → Entrée → Flèche bas
  (« Famille Martin ») → Tab → Entrée ; Échap (fiche fermée) : catalogue ; page `/groupes/<id>` ;
  422 réel : groupe « Groupe éphémère » créé, dialogue ouvert, groupe supprimé par l'API, puis
  « Copier » vers lui ; 409 `RECIPE_NOT_PUBLIC` : aucune recette non publique n'offre la copie dans
  l'interface (refus serveur couvert par la tranche 10), réponse 409 du serveur émulée dans la page
  au niveau `XMLHttpRequest` pour la seule adresse `…/copies` (corps calqué sur
  `recipe-copy-routes.ts`), puis restaurée ; dialogue ouvert à 375 px puis Échap ; dialogue à
  1280 px ; arrêt des groupes de processus, `ss -ltnp` sans écouteur sur 3000/3001/4200/4201, aucun
  process `tsx` / `ng serve` restant.
- Capture (relevés DOM et captures d'écran) : panneau `['Copier dans un groupe']`, « Visible de
  tous », bouton décrit par `recipe-detail-title` (« Tarte verif T10bis ») ; dialogue « Copier dans
  un groupe », description reliée = l'explication exacte, options `['Choisir un groupe', 'Famille
Martin']`, focus sur `group-picker-group`, boutons `['Copier', 'Annuler']` (capture : dialogue
  ouvert sur la fiche) ; après la copie : `POST …/copies` 201, dialogue fermé, statut « Succès :
  Recette copiée dans « Famille Martin ». », fiche toujours sur l'originale (« Visible de tous »,
  aucun badge), focus sur « Copier dans un groupe » (capture : fiche + toast) ; catalogue : copie
  en tête avec le badge « Groupe Famille Martin », originale ensuite sans badge ; page du groupe :
  « Tarte verif T10bis » dans « Recettes du groupe » ; 422 : `POST …/copies` 422, alerte « Erreur :
  Ce groupe n’est plus disponible. », dialogue fermé, focus sur « Copier dans un groupe » ; 409 :
  « Avertissement : Seule une recette publique peut être copiée dans un groupe. », dialogue fermé,
  focus sur « Copier dans un groupe ». À 375 px : `scrollWidth` 375, dialogue 24–351 px, bouton
  « Copier dans un groupe » 33–223 px (36 px de haut) ; Échap ferme le dialogue, fiche ouverte,
  focus rendu (capture : dialogue à 375 px). À 1280 px : `scrollWidth` 1280, dialogue 423–857 px.
  Écart de manipulation : une première tentative d'émulation du 409 par `fetch` n'a pas pris
  (l'application est en `withXhr()`), la requête est partie vers l'API et a créé une seconde copie
  (201, permis par CA13).
- Console : navigateur — seule erreur, la ligne réseau du 422 provoqué (`Failed to load resource …
422`), aucune erreur applicative ; API : `POST …/copies` 201 / 422 / 201, 0 ligne
  `error`/`exception`.
- Verdict : **PASS** (runtime) ; tests verts depuis la correction d’oracle (2674 / 2674).

Tranche 11 (serveur + front). Surfaces déjà atteignables restructurées : **toute** réponse `Recipe`
(champ `canCopy` produit par `toRecipeView`), la fiche de toute recette publique (panneau désormais
décidé par `canCopy`, plus par `canEdit`), la route `POST /api/recipes/:id/copies` (sans
`writeAsAuthor`).

- Étapes : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201 setsid pnpm exec tsx
server/index.ts` (store mémoire, aucune base Neon, aucun R2) ; `ng serve --port 4201` avec un
  proxy `/api` → 3001 (fichier temporaire hors dépôt) ; comptes de test locaux « Ana T11 » et
  « Sam T11 » (inscription et vérification par le journal de dev), groupe « Famille Martin » créé
  par l'API pour Ana ; connexion dans le navigateur par lien magique local. Visiteur : catalogue,
  fiche « Smash Burger Signature & Frites Maison » (démonstration `recette-1`). Ana à 1280 px :
  même fiche → « Copier dans un groupe » → Flèche bas (« Famille Martin ») → Tab → Entrée ; Échap ;
  catalogue ; `/compte/recettes` ; `/groupes/<id>`. Sam (sans groupe) à 375 px : même fiche →
  « Copier dans un groupe » → « Copier » sans choix → Échap ; rechargement à 1280 px, fiche
  rouverte, console relevée. Arrêt des groupes de processus.
- Capture (relevés DOM et captures d'écran) : API — catalogue visiteur `canCopy: false` sur les 9
  démonstrations, `canCopy: true` pour Ana et Sam, `POST …/recette-1/copies` sans session → 401 ;
  visiteur — fiche ouverte, aucun panneau, ni « Visibilité » ni « Visible de tous » dans la page
  (capture : fiche sans panneau). Ana — panneau `Visible de tous` + `['Copier dans un groupe']`,
  bouton décrit par `recipe-detail-title` (capture : fiche avec panneau) ; dialogue « Copier dans
  un groupe », options `['Choisir un groupe', 'Famille Martin']`, focus sur `group-picker-group`,
  boutons `['Copier', 'Annuler']`, 416–864 px (capture : dialogue ouvert) ; après la copie :
  `POST …/recette-1/copies` 201, dialogue fermé, statut « Succès : Recette copiée dans « Famille
  Martin ». », fiche restée sur la démonstration (« Visible de tous »), focus sur « Copier dans un
  groupe » (capture : fiche + toast) ; catalogue servi : copie en tête (`group`, `canEdit: true`,
  `canCopy: false`), puis la démonstration (`public`, `canEdit: false`, `canCopy: true`), clés de
  la vue = celles de `RecipeSchema` (aucun auteur), badge « Groupe Famille Martin » sur la carte de
  tête (capture : catalogue) ; « Mes recettes » : `Smash Burger … · Groupe Famille Martin ·
Supprimer` ; page du groupe : la copie dans « Recettes du groupe » (capture). Sam à 375 px —
  panneau offert, dialogue 24–351 px, `scrollWidth` 375, aide « Rejoignez ou créez un groupe pour
  partager une recette en privé. » avec lien `/groupes` (capture : dialogue à 375 px) ; « Copier »
  sans groupe : aucune requête `…/copies` (journal de l'API : un seul `POST …/copies` 201, celui
  d'Ana) ; Échap : dialogue fermé, fiche ouverte, focus rendu à « Copier dans un groupe ».
- Console : navigateur, dernier chargement (Sam, 1280 px, fiche ouverte) — aucune erreur (journal
  Angular / Vite seulement) ; plus tôt, un 404 provoqué par une sonde de vérification sur une
  adresse erronée (`/api/account/recipes`) et une ligne 422 absente du journal de l'API de cette
  session (tampon d'un onglet antérieur). API : 0 ligne `error` / `exception` ; refus observés :
  401 / 400 de la préparation par `curl`, 401 visiteur, 404 de la sonde. Fin : `ss -ltnp` sans
  écouteur sur 3000/3001/4200/4201, aucun process `tsx` / `ng serve` restant.
- Non vérifié au navigateur : démonstration masquée (404 / 409) et admin, couverts par les tests
  serveur verts de la tranche.
- Verdict : **PASS** (runtime) ; suite serveur 2804 / 2805, seul rouge l'oracle 200 au lieu de 204
  de la suppression admin (journal ci-dessus).

## Review code

Portée : branche `feat/copier-recette-demo` (`git diff main...HEAD`, 2 commits `1db2208`, `b1672c9`), **tranche 11 / CA14** seule : copie d'une recette de démonstration dans un groupe, droit `canCopy` dans la vue, second amendement d'ADR-0019. Remplace la revue T9–T10 bis (APPROVED, fusionnée par la PR #35).

**Verdict** : APPROVED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — `pnpm run check:quick` exit 0 (icônes, `prettier --check` vert, `tsc --noEmit` app + spec + server, `eslint .` muet, `ng test` 115 fichiers / 2692 tests, `test:server:quick` 2235 passés + 498 ignorés, `ng build` initial 602,49 kB, fonction Vercel `/api/health` 200) ; `pnpm run test:server` complet exit 0 : 86 fichiers / 2805 tests (PGlite compris).
**Checks mécaniques** : `aucun hit sur 17 fichier(s)` (lancé avec `--zoneless --immutability --archaeology <motif du profil> --page-suffix -page.ts`, seuils d'altitude = défauts universels, conformes au profil). Balayage manuel des lignes ajoutées : aucun `any`, `as unknown as`, `!` non-null, `eslint-disable`, `@ts-*`, `.only`/`.skip`, `console.log`, snapshot, `getByTestId`, `fireEvent`.
**Warnings de gate** : aucun (seule ligne informative : « Auth : secret éphémère » de `check-vercel-function`, préexistante, attendue hors production)
**Rendu compilé** : N/A (aucun fichier `shared/ui/**` ni page touché ; aucun composant modifié)
**Preuve de verify runtime** : ✅ (`## Verify` T11 : steps 3001/4201, store mémoire, aucune base Neon ni R2 ; PASS ; captures visiteur sans panneau, panneau d'Ana, dialogue, toast, catalogue, page du groupe, Sam sans groupe à 375 px ; console navigateur propre au dernier chargement, 0 `error` côté API ; `ss -ltnp` sans écouteur — cohérente avec le diff : vue `canCopy`, fiche d'une publique, route de copie. Aucun écouteur 3000/3001/4200/4201 constaté à la revue.)
**Score de mutation** : N/A (profil sans outil : commande de mutation non câblée)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅

**Constats par priorité de la demande** :

1. **Autorisation** — `recipe-copy-routes.ts:74-97` : ordre inchangé `visibilityLimit` (budget partagé avec `PUT …/visibility`, une instance) → `requireUser` (visiteur 401) → Zod param + corps → `getById(id, readScopeOf(viewer))` → `copyDecision`. `copyRefusal` (`recipe-copy.ts:673-678`) refuse `forbidden` à tout non-connecté et à tout non-auteur hors démonstration **avant** `not-public` puis `hidden` ; la lecture sous la portée du lecteur garde « 404 avant 403 » comme `writeAsAuthor`. Corps 404/403 produits par les mêmes fonctions (`recipeNotFound`, `authorOnly`, `write-as-author.ts:8-12`, deux consommateurs chacun) ; épinglé par « refuse 403 à Cléo / à l'admin, avec le refus des autres actions réservées » (corps égal à celui de `PUT`) et par les 404 de Bob égaux à une recette inconnue. Démonstration : `decideWrite` intact, `PUT`/`DELETE`/`PUT …/visibility` restent 403 (testés) ; masquée → 404 au membre (texte égal à l'inconnue), 409 `RECIPE_HIDDEN` à l'admin (lecture `unrestricted`). Prédicat `ownerId === null` sûr par `ON DELETE CASCADE` + `recipes_restricted_owner_check`. Sûr.
2. **`canCopy`** — `recipe-view.ts:13` : même fonction pure que la route, calculée par recette et par lecteur, sans E/S (aucun N+1 : `filter` + `map` en mémoire sur la liste déjà lue). Aucun auteur exposé : `RecipeSchema.parse` écarte `ownerId`, épinglé par « aucune clé hors `RecipeSchema.shape` ». Tous les producteurs de `Recipe` passent par `toRecipeView` (catalogue, fiche, création, édition, visibilité, copie, groupe, « Mes recettes », modération) ; catalogue et fiche en `no-store`.
3. **Photos** — `duplicate` rend `kept` sans stockage pour une adresse externe ou une adresse hébergée non possédée par le copieur (`photo-library.ts:240-244`, inchangé). Journal du stockage vide épinglé à la copie, à la suppression de la copie, à la suppression de la démonstration par l'admin (204) et à l'effacement du compte de Cléo (mémoire + Postgres). Sûr.
4. **Front** — `visibilityActions` exhaustive (`switch` sur `kind`), condition unique de la fiche (`recipe-detail-modal.ts:135`) inchangée. Visiteur : `canCopy` faux → aucun panneau ; membre sans groupe : bouton offert, aide + lien `/groupes`, aucun envoi. Changement de sens de `canEdit` sur une publique d'auteur : le panneau n'apparaît plus que si le serveur sert `canCopy: true`, ce qu'il fait pour l'autrice d'une publique non masquée — comportement observable identique à T10 bis, seules les fixtures `aRecipe({ canEdit: true })` perdent le panneau (balayage tracé au plan de test). Après publication / copie, la facade remplace la recette par la réponse serveur (`replaceRecipe`/`addRecipe`) : `canCopy` toujours frais, jamais déduit côté client.
5. **Tests** — Changements de contrat légitimes et tracés : 403 → 201 sur la démonstration (décision CA14), `canCopy: false` attendu sur la copie, lignes `visibility-actions` décrites par le droit, `TARTE` `...COPYABLE`. Adaptations mécaniques vérifiées contre le diff : `recipe.model.spec.ts` (ajout `canCopy: false` aux entrées, attentes `toEqual(response)`/`success: false` inchangées, sauf le test renommé « lit canEdit et canCopy », déclaré contrat) ; `recipe-copy.spec.ts` (7 appels repointés `(source, ana)`, attentes inchangées). Correction d'oracle 200 → 204 sur `DELETE /api/admin/recipes/:id` : contrat existant (`moderation-routes.ts`, épinglé par `content-removal.spec.ts`), route non touchée ; attente rapprochée de la réalité, pas relâchée — légitime. Builders : `COPYABLE` exporté (≥ 5 consommateurs), `aRecipe` refuse le droit par défaut, `aGroupRecipe`/`aPrivateRecipe` forcent `canCopy: false` ; les 3 lignes « `canCopy` ignoré sur groupe/privée » étalent `COPYABLE` sur un builder pour construire volontairement un état que le serveur ne sert pas — pas un littéral de domaine.
6. **Qualité** — rien de mort, aucune archéologie (0 hit du motif).

**Tests notables** :

- ✨ `server/recipes/recipe-copy.spec.ts:570-636` — table `copyRefusal` qui épingle l'**ordre** des refus (`forbidden` avant `not-public` avant `hidden`) : une inversion qui fuirait l'état d'une recette d'autrui serait rouge.
- ✨ `server/recipes/recipe-copy-right.spec.ts:177` — absence d'auteur prouvée par différence de clés avec `RecipeSchema.shape`, pas par une liste de champs interdits.
- ⚠️ `src/app/features/recipe-visibility/demo-recipe-copy.spec.ts:961-962` — `toBeGreaterThan(0)` + toutes les cartes badgées = `['Groupe Famille Martin']` : assertion « au moins une » acceptable (titre répété dans plusieurs rangées), la copie en tête est déjà épinglée par l'égalité stricte du catalogue juste au-dessus. Aucun changement exigé.

**Points mineurs (non bloquants)** :

1. `server/recipes/recipe-copy.ts:662-667` — la JSDoc de `copyRefusal` passe de 2 à 3 lignes ; le profil n'admet qu'**une** ligne de WHY. Contenu intemporel, sans archéologie (0 hit) ; à réduire à une ligne si l'occasion se présente (p. ex. « Le droit passe avant l'état : rien ne fuit d'une recette d'autrui. »), les deux autres WHY étant déjà portés par les noms `not-public`/`hidden` et par l'ADR.

**Risque résiduel** (advisory, § 8) :

- réversibilité : code seul, aucune migration (vérifié : aucun fichier `server/db/migrations/**` dans le diff) ; au repli, un onglet resté sur T11 ne lit plus les recettes (champ requis absent) jusqu'à son rechargement — consigné au plan · monitoring : Vercel Observability, à mettre en place.
- **Avant fusion (lecture seule, par l'utilisateur)** : `SELECT count(*) FROM recipes WHERE owner_id IS NULL` en production doit valoir 9 ; toute ligne sans auteur hors démonstrations deviendrait copiable par tout membre.
- non couvert par les gates : démonstration masquée et parcours admin non observés au navigateur (couverts par les tests serveur) ; Postgres réel de production non sondé.
