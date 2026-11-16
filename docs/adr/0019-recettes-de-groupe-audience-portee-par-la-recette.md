# ADR-0019 — Recettes de groupe : audience portée par la recette, adhésion de l'auteur garantie par la base, portée de liste distincte de la portée par identifiant

- Statut : proposé (spec 014) — amende ADR-0017, décision 2 (portée de l'admin dans les listes) ;
  amendé le 2026-11-15 (copie d'une recette publique dans un groupe, ci-dessous)
- Date : 2026-11-14

## Context

La spec 014 permet à un auteur de réserver une recette à **un** de ses groupes (spec 013,
ADR-0018), puis de la rendre publique — définitivement. Quand l'auteur quitte le groupe, en est
retiré, quand le groupe est supprimé ou que le compte de l'auteur l'est, la recette devient
**privée** à son auteur, dans la même transaction que le changement d'adhésion. Une recette de
groupe n'est lue (fiche, catalogue, recherche, similaires, commentaires, votes, favoris) que de son
auteur, des membres du groupe et de l'admin ; les règles de masquage (ADR-0017) se cumulent.

État du code (vérifié sur `feat/recettes-de-groupe` à `eb80d6a`) :

- Toute lecture publique passe par un port qui exige une `ReadScope` (`public | member(userId) |
unrestricted`) ; la règle tient en un prédicat par table, traduit deux fois : `isVisibleTo`
  (mémoire) et `recipeVisibleTo` / `commentVisibleTo` (SQL, `server/db/visibility.ts`). Les stores
  Drizzle de commentaires, votes et favoris conjoignent `recipeVisibleTo` ; leurs jumeaux mémoire
  passent par `recipes.getById(scope)` / `getAll(scope)`.
- `recipes.owner_id` est nullable (recettes de démonstration), `ON DELETE CASCADE`.
- Les écritures de groupe sont des transactions interactives (`Transact`, pool WebSocket Neon par
  transaction) verrouillées dans un ordre fixe : verrou consultatif de quota, puis groupe
  `FOR UPDATE` (ADR-0018, décision 4). Les lectures restent sur le driver HTTP.
- Les photos sont servies par `/photos/:key` sans contrôle d'accès, en cache `immutable` d'un an
  (ADR-0010, ADR-0011).
- Le code se déploie et se replie instantanément (Vercel) ; une migration appliquée en production
  ne se replie pas.

## Decision

1. **L'audience est une propriété de la recette** (migration `0011`, additive) :
   `visibility text NOT NULL DEFAULT 'public'` et `group_id text NULL` sur `recipes`, avec
   - `CHECK (visibility IN ('public', 'group', 'private'))` ;
   - `CHECK ((visibility = 'group') = (group_id IS NOT NULL))` ;
   - `CHECK (visibility = 'public' OR owner_id IS NOT NULL)` (une recette de démonstration reste
     publique) ;
   - **clé étrangère composite** `(group_id, owner_id) → group_members(group_id, user_id)`,
     `MATCH SIMPLE`, `ON DELETE NO ACTION` : une recette de groupe dont l'auteur n'est pas membre
     est non représentable ;
   - index partiel `(group_id, created_at DESC, id DESC) WHERE group_id IS NOT NULL` (page du
     groupe et contrôle de la clé).
     Les recettes existantes prennent le défaut `public`.
2. **Portée de lecture étendue sans changer de forme** : `ReadScope` reste tel quel ; le prédicat de
   recette devient
   - `public` : `hidden_at IS NULL AND visibility = 'public'` ;
   - `member(u)` : `owner_id = u OR (hidden_at IS NULL AND (visibility = 'public' OR (visibility =
'group' AND group_id IN (SELECT group_id FROM group_members WHERE user_id = u))))` ;
   - `unrestricted` : tout.
     Les groupes du lecteur sont lus **dans la même instruction** par une sous-requête non corrélée
     (sous-plan haché, index `group_members_user_id_idx`, ≤ 10 lignes). Traduction mémoire unique :
     `canReadRecipe(scope, recette, isMember)`. Le prédicat de commentaire reste
     `commentVisibleTo ∧ recipeVisibleTo` : commentaires, votes, favoris et vérifications
     d'existence par l'écriture (ADR-0015) héritent sans modification.
3. **Le retrait d'une adhésion privatise dans sa transaction** : `leave` (départ, transfert,
   dernier membre), `removeMember` et `remove` exécutent, après le verrou du groupe et avant le
   `DELETE`, `UPDATE recipes SET visibility = 'private', group_id = NULL WHERE group_id = $g [AND
owner_id = $u]`. Ordre des verrous : quota → groupe `FOR UPDATE` → lignes de `recipes` →
   adhésions. `eraseAccountData` en hérite par `leaveAll`. Le retour dans le groupe ne restaure rien.
4. **Écrire vers un groupe passe par le verrou du groupe** : créer une recette pour un groupe et
   réserver une recette privée s'exécutent dans `transact` (groupe `FOR UPDATE`, relecture de
   l'adhésion, écriture conditionnelle). Publier est une instruction unique sur le driver HTTP
   (`public` est un état terminal : aucune transition vers `group`).
5. **Aucune existence de groupe révélée** : un groupe inconnu, d'un autre, ou supprimé entre-temps
   donne la même réponse (422 `GROUP_UNAVAILABLE`) ; une recette invisible donne 404 (ADR-0004).
6. **Portée de liste distincte de la portée par identifiant** (décision de l'utilisateur,
   2026-11-14) : l'admin ne doit pas voir les recettes de groupe et privées des autres dans ses
   listes, mais garde l'accès complet par identifiant et dans les écrans de modération.
   - `AudienceScope = public | member(u)` ; `ReadScope = AudienceScope | unrestricted` (lectures par
     identifiant : fiche, commentaires, votes, existence pour écrire, autorisation d'auteur,
     modération) ; `ListScope = AudienceScope | moderator(u)` (lectures de liste : catalogue et
     recherche `getAll`, page du groupe `pageInGroup`, favoris `list` / `merge`).
   - `moderator(u)` : l'audience d'un membre (`owner_id = u`, publiques, groupes de `u`), masquage
     ignoré — l'admin continue de voir dans son catalogue les recettes publiques masquées
     (comportement d'ADR-0017 conservé) mais plus aucune recette de groupe ou privée d'autrui.
   - `readScopeOf(viewer)` est inchangé ; `listScopeOf(viewer)` rend `moderator(viewer.id)` pour
     l'admin, la même portée que `readScopeOf` pour les autres. Les méthodes de liste des ports
     prennent `ListScope` : leur passer `UNRESTRICTED_SCOPE` ne compile pas.
7. **Photos** : l'adresse R2 non devinable reste la seule protection d'une photo de recette de
   groupe ou privée ; le risque (une adresse transmise reste lisible, cache long) est accepté par
   l'utilisateur.

## Consequences

- Un oubli de privatisation sur un chemin futur qui retire une adhésion échoue bruyamment
  (violation de clé, 500) au lieu de fuiter ; la cascade de suppression d'un compte (`users →
recipes` et `users → group_members` dans la même instruction) reste admise, le contrôle se faisant
  en fin d'instruction.
- Le contrat de lecture reste un prédicat unique : la matrice de visibilité des suites de contrat
  (mémoire + PGlite) gagne les audiences et les lecteurs « membre du groupe » / « ex-membre » ; un
  balayage transverse des routes et une garde d'inventaire sur `app.routes` font échouer la suite si
  une nouvelle lecture n'y est pas déclarée.
- Une requête de catalogue d'un membre coûte un sous-plan haché de plus ; aucun aller-retour
  supplémentaire. Une réservation ou une création pour un groupe coûte une poignée de main WebSocket
  (action rare).
- L'admin lit toute recette par identifiant (fiche, commentaires, votes) et la modère ; ses listes
  (catalogue, recherche, similaires, héros, favoris — tous dérivés de `GET /api/recipes` ou de
  `GET /api/me/favorites`) se comportent comme celles d'un membre. Un favori qu'il pose sur une
  recette de groupe dont il n'est pas membre n'apparaît pas dans ses favoris. Le test de type
  d'ADR-0017 épingle désormais `ListScope` sur les méthodes de liste.
- Les commentaires et votes posés par les membres deviennent publics avec la recette ; la
  confirmation de publication le dit.
- **Retour arrière** : la migration est sûre en avant (l'ancien code ne voit que des recettes
  publiques tant qu'aucune n'est réservée). En revanche, **replier le code** après la première
  recette non publique **rend publiques** les recettes de groupe et privées (l'ancien prédicat ignore
  `visibility`) et fait échouer les départs d'auteurs de recettes de groupe (clé composite). Le
  repli instantané Vercel vers un déploiement antérieur est donc **proscrit** (décision de
  l'utilisateur, 2026-11-14) ; un repli, s'il le faut, suit cette procédure :
  1. `UPDATE recipes SET hidden_at = '2000-01-01T00:00:00Z' WHERE visibility <> 'public' AND
hidden_at IS NULL;` (horodatage sentinelle, distinct de toute date de modération réelle) ;
  2. repli du code ; l'admin ne « rétablit » aucune de ces recettes pendant la fenêtre ;
  3. après correction en avant : `UPDATE recipes SET hidden_at = NULL WHERE hidden_at =
'2000-01-01T00:00:00Z' AND visibility <> 'public';`.
     Retirer les colonnes exige une migration dédiée, destructive.

## Alternatives considered

- **Table d'association `recipe_groups(recipe_id, group_id)`** : prépare le partage à plusieurs
  groupes, explicitement hors périmètre ; l'état « privée » n'y est pas représentable sans colonne
  supplémentaire, et la règle « un seul groupe » demanderait une contrainte unique qui rend la table
  équivalente à une colonne. Rejeté (YAGNI).
- **`group_id` seul, sans discriminant** : `NULL` ne distingue pas « publique » de « privée » ; un
  `ON DELETE SET NULL` rendrait publique la recette d'un groupe supprimé. Rejeté.
- **`ON DELETE SET NULL (group_id)` sur la clé composite** (Postgres 15+) : privatisation par la base
  elle-même, mais non générée par drizzle-kit (SQL écrit à la main, instantané divergent) et laisse
  `visibility = 'group'` sans groupe (contraire au `CHECK`). Rejeté au profit d'une privatisation
  explicite dans la transaction, la clé servant de garde.
- **Déclencheurs** (`AFTER DELETE ON group_members`) : hors drizzle-kit, invisibles des
  implémentations mémoire (divergence de contrat). Rejeté.
- **Liste des groupes du lecteur chargée par requête dans `ReadScope`** : un aller-retour Neon de
  plus sur chaque requête connectée, `readScopeOf` asynchrone, liste périmée face aux écritures
  transactionnelles. Rejeté au profit de la sous-requête dans l'instruction.
- **`EXISTS` corrélé** : équivalent sur une fiche, réévalué par ligne sur le catalogue. Rejeté.
- **Paramètre d'audience optionnel sur `RecipeStore.create`** (défaut public) : un appelant qui
  l'oublie publierait une recette destinée à un groupe. Rejeté au profit d'une méthode
  `createInGroup` distincte.
- **Portée `unrestricted` pour l'admin partout** (lecture littérale de CA2) : son catalogue
  mêlerait les recettes privées de toutes les familles. Rejeté par l'utilisateur.
- **Filtrer les listes de l'admin dans les handlers** (`if (admin) …`) : un oubli par route, rien
  ne force un futur appelant à choisir. Rejeté au profit d'un type de portée de liste vérifié par le
  compilateur.
- **Retirer l'admin de `unrestricted` pour toutes les lectures** : il ne pourrait plus ouvrir une
  recette signalée pour la modérer. Rejeté.
- **Photos servies par l'API après contrôle d'accès** : hors périmètre (décision de l'utilisateur) ;
  à reprendre si une photo de groupe doit cesser d'être lisible par une adresse transmise.

## Amendement — 2026-11-15 : copie d'une recette publique dans un groupe (spec 014, CA13)

### Context

L'utilisateur veut mettre dans un groupe ses recettes existantes, toutes publiques ; « publier est
définitif » reste vrai. Il choisit la **copie** : une nouvelle recette réservée au groupe,
l'originale reste publique avec ses avis et favoris. Aujourd'hui, supprimer ou remplacer la photo
d'une recette supprime l'objet R2 et sa ligne `uploads` dès que l'auteur la possède
(`PhotoLibrary.discard`, ADR-0011) : deux recettes qui citeraient le même objet se le feraient
perdre l'une l'autre.

### Decision

1. **Copie côté serveur** : `POST /api/recipes/:id/copies { groupId }`, réservée à l'**auteur**
   d'une recette **publique non masquée** (404 avant 403 par `writeAsAuthor` ; 409
   `RECIPE_NOT_PUBLIC` / `RECIPE_HIDDEN`). La copie est une création pour un groupe
   (`createInGroup`, verrou du groupe puis adhésion relue) : aucune nouvelle méthode de store,
   **aucune migration**. Commentaires, votes, favoris, masquage et date ne sont pas copiés.
2. **Photo dupliquée par le stockage** : `PhotoLibrary.duplicate` copie l'objet (`ImageStorage.copy`
   avec `if-match` sur l'ETag lu par `head`, déjà utilisé par `attach`) vers une **nouvelle clé**,
   inventoriée au nom de l'auteur **avant** l'écriture de l'objet. Invariant d'ADR-0011 conservé :
   **un objet inventorié ⇔ une recette**. Une adresse externe, non canonique ou non inventoriée pour
   l'auteur est reprise telle quelle (aucun chemin de l'auteur ne la supprime).
3. **Débit** : la copie partage le seau `recipe-visibility` (10/min) avec `PUT …/visibility` ; les
   deux routes sondent un `groupId`.

### Consequences

- Suppression, remplacement de photo et effacement de compte restent inchangés et justes : chaque
  recette a son objet ; les deux appartiennent à l'auteur et sont effacés avec son compte (RGPD).
- Coût : un `HEAD` et un `CopyObject` par copie, puis une photo stockée de plus (au plus 1,5 Mio).
- Plusieurs copies d'une même recette vers un même groupe sont possibles (aucune unicité sans
  colonne `copied_from`).
- Retour arrière : code seul ; une copie est une recette de groupe ordinaire.

### Alternatives considered

- **Référence partagée et suppression conditionnelle** (compter les recettes qui citent l'adresse
  avant `discard`) : change un chemin critique, compte non atomique avec la suppression sur le
  driver HTTP, la ligne `uploads` ne dit plus qui possède l'objet. Rejeté.
- **Copie sans photo** : `imageUrl` est requis ; la copie perdrait son repère visuel. Rejeté.
- **Copie côté client** (`GET` puis `POST /api/recipes`) : l'adresse hébergée de l'originale n'est
  pas un envoi `pending` (refusée par `attachImageUrl`), et le client choisirait le contenu copié.
  Rejeté.
- **Copie par tout lecteur d'une recette publique** : le contenu et la photo d'un auteur
  survivraient sous un autre compte à l'effacement du sien. Rejeté.
- **Partager l'originale avec le groupe** (la rendre « publique et de groupe ») : contraire à
  « une recette a une seule audience » et à « publier est définitif ». Rejeté.

## Amendement — 2026-11-16 : copie d'une recette de démonstration (spec 014, CA14)

### Context

En production, les 9 recettes du catalogue sont des démonstrations sans auteur (`owner_id` nul) :
réservée à l'auteur, la copie de CA13 n'était offerte à personne. L'utilisateur décide que **toute
personne connectée** copie une démonstration publique non masquée dans l'un de ses groupes, la
copie lui appartenant ; les recettes publiques des autres membres restent non copiables (RGPD,
alternative « copie par tout lecteur » rejetée ci-dessus, maintenue).

### Decision

1. **Autorisation propre à la copie** : `POST /api/recipes/:id/copies` ne passe plus par
   `writeAsAuthor` ; une fonction pure `copyRefusal(recette, lecteur)` refuse (`forbidden`) tout
   lecteur non connecté, ou qui n'est ni l'auteur ni devant une démonstration (`ownerId === null`),
   puis applique `not-public` et `hidden` comme avant. `decideWrite` (modifier, supprimer, changer
   la visibilité) reste réservé à l'auteur : une démonstration y reste refusée à tous. Les corps
   404 / 403 sont partagés avec `writeAsAuthor`.
2. **La copie appartient au copieur** (`createInGroup(contenu, copieur, groupe)`, inchangé) ; la
   photo externe d'une démonstration est reprise telle quelle (`duplicate` → `kept`, aucune
   opération de stockage).
3. **Droit exposé dans la vue** : `canCopy` (booléen requis de `RecipeSchema`), calculé par
   `copyRefusal(…) === null` dans `toRecipeView`. Le front offre « Copier dans un groupe » selon ce
   seul champ ; il ne connaît ni l'auteur ni la règle.

### Consequences

- Démonstration ⇔ `owner_id` nul reste sûr : FK en `ON DELETE CASCADE` (aucune recette de membre
  orpheline) et contrainte `recipes_restricted_owner_check` (une recette sans auteur est publique).
- Aucun chemin de suppression ne touche la photo d'une démonstration ou de sa copie : `discard` ne
  supprime que ce que le compte désigné possède, `removeRecipe` ne l'appelle pas sans auteur, et
  la modération refuse toute photo hébergée sur une démonstration.
- Toute réponse `Recipe` porte `canCopy` ; producteur unique `toRecipeView`.
- Retour arrière : code seul ; les copies sont des recettes de groupe ordinaires.

### Alternatives considered

- **Élargir `decideWrite` aux démonstrations** : les rendrait modifiables, supprimables et
  publiables par n'importe qui. Rejeté.
- **Exposer `isDemo`** : le front croiserait ce fait avec la session et le masquage ; deux juges
  pour un droit. Rejeté.
- **Exposer l'auteur (`ownerId`)** : fuite d'identité (ADR-0017). Rejeté.
