# 002 — Accueil : catalogue vide et chargement

## Description

### Contexte

En production, la base démarre sans recette. L'accueil (`/`, `CatalogPage`) affiche alors une page
noire entre la navbar et le footer : `HeroBanner` ne rend rien sans recette et chaque `RowSlider`
se masque quand sa liste est vide. Le **chargement** du catalogue produit exactement le même écran
vide : un visiteur ne distingue ni « rien n'existe » de « ça arrive », ni l'un de l'autre d'une panne.

### Décisions de l'utilisateur (2026-11-07)

- **Catalogue public partagé** (modèle actuel) : l'état vide signifie que personne n'a encore publié.
- **État vide = écran d'accueil + actions** (pas de recettes de démo injectées pour masquer le vide).
- **Chargement = squelettes de cartes**, sobres et respectueux de `prefers-reduced-motion`.

### Critères d'acceptation

- **CA1** — Quatre états mutuellement exclusifs sur `/` sans filtre ni recherche : _chargement_,
  _indisponible_ (existant, inchangé), _vide_ (chargé, zéro recette), _rempli_ (héros + rangées,
  inchangé).
- **CA2** — _Vide_, utilisateur **connecté** : un titre de niveau 1 qui dit que le catalogue attend
  sa première recette, une phrase d'invitation, une action principale « Créer ma première recette »
  vers `/recettes/nouvelle`, et une action secondaire « Importer depuis un site » qui ouvre la même
  fenêtre avec le champ d'import directement focalisé.
- **CA3** — _Vide_, **visiteur** : même titre et invitation ; actions « Se connecter pour publier »
  (vers `/connexion?returnUrl=%2Frecettes%2Fnouvelle`) et « Créer un compte » (vers `/inscription`
  avec le même `returnUrl`). Aucune action qui mènerait à un refus 401.
- **CA4** — _Vide_ pendant que la session est encore inconnue : aucune action affichée tant que la
  session n'est pas connue (pas de clignotement d'actions fausses).
- **CA5** — _Chargement_ : squelette d'un héros et d'au moins deux rangées de cartes, région
  principale marquée `aria-busy="true"`, une annonce accessible « Chargement des recettes… »
  (statut), les blocs décoratifs masqués des technologies d'assistance ; animation désactivée sous
  `prefers-reduced-motion: reduce`.
- **CA6** — Passage _chargement → vide_ ou _chargement → rempli_ sans état intermédiaire vide ni
  double titre de niveau 1 ; une seule région `main`.
- **CA7** — _Vide_ après une suppression ou un rechargement (changement de session) : même écran.
- **CA8** — axe sans violation (WCAG 2.2 AA, contraste vérifié au navigateur) dans les états
  _chargement_ et _vide_ (connecté et visiteur), à 375 et 1024 px sans débordement horizontal.

### Hors périmètre

- Recettes de démonstration (seed) : décision de l'utilisateur, pas un comportement de l'app.
- Accueil personnalisé, recettes privées par famille.
- États vides des filtres/catégories/recherche (déjà gérés par l'écran filtré existant).

## Plan technique

- `RecipeService` expose l'état du catalogue sous forme d'**union discriminée** dérivée de la
  ressource existante (`loading | unavailable | empty | ready`), en conservant `catalogueUnavailable`
  et `catalogueRetrying` pour leurs consommateurs actuels.
- `CatalogPage` aiguille sur cet état (`@switch`) ; deux composants de présentation sans I/O :
  `features/recipes/ui/catalogue-skeleton.ts` et `features/recipes/ui/empty-catalogue.ts` (entrées :
  état de session, rien d'autre). Les actions sont des liens (`routerLink`) : la logique de
  redirection reste dans les gardes existantes.
- Focus du champ d'import : la fenêtre d'ajout lit un paramètre de query (`?import=1`) et focalise le
  champ « Importer depuis un lien » au lieu du dialogue.
- Tests (qa) : état du service (4 états + transitions), page par rôle (titres, liens, `aria-busy`,
  statut), CA4 sans clignotement, axe, fenêtre d'ajout ouverte en mode import. Chargement observé en
  ne répondant pas encore à `GET /api/recipes`.
- Risque : `whenStable()` attend la ressource ; les tests de l'état _chargement_ ne doivent pas
  l'appeler avant d'asserter (cf. harnais existants).

## Plan de test

Plan sans sous-section `### Tranches` : spec traitée comme une tranche unique (choix de la session
principale).

### Tranche 1 — accueil : chargement, catalogue vide et import focalisé

Harnais : vrais `SessionStore`/`HttpAuthGateway`, `RecipeService`/`HttpRecipeGateway`,
`FavoritesStore`/`HttpFavoritesGateway` ; seule frontière doublée : HTTP (`HttpTestingController`).
Zoneless : l'état _chargement_ s'observe après `TestBed.tick()` sans `whenStable()`, la requête
`GET /api/recipes` est servie en fin de test. Builders : `aRecipe`, `aCreateRecipeInput`,
`aSessionBody`. Harnais existants recomposés sans toucher une assertion : `openCatalog` =
`mountCatalog` (rendu seul) + réponses ; `startAppAt` = `bootAppAt` (démarrage + navigation) +
réponse au catalogue, avec un 3ᵉ paramètre optionnel `served` (catalogue servi, défaut inchangé).

**API attendue (dû au GREEN)** :

- `RecipeService.catalogueState: Signal<CatalogueState>`, union discriminée sur `status` :
  `'loading' | 'unavailable' | 'empty' | 'ready'`. `loading` tant que la session est inconnue et
  pendant tout chargement (y compris le rechargement sur changement de lecteur) ; `unavailable` après
  un échec **et pendant « Réessayer »** (cohérent avec `catalogueUnavailable`/`catalogueRetrying`,
  inchangés) ; `empty`/`ready` selon la liste chargée, mise à jour par création/suppression.
- Libellés exacts : h1 « Le catalogue attend sa première recette » ; invitation (`<p>`) « Personne
  n’a encore publié de recette. Partagez la vôtre pour ouvrir le catalogue. » ; statut « Chargement
  des recettes… » (U+2026) dans un `role="status"`.
- Liens, dans cet ordre et seuls liens de la page vide — connecté : « Créer ma première recette »
  → `/recettes/nouvelle`, « Importer depuis un site » → `/recettes/nouvelle?import=1` ; visiteur :
  « Se connecter pour publier » → `/connexion?returnUrl=%2Frecettes%2Fnouvelle`, « Créer un compte »
  → `/inscription?returnUrl=%2Frecettes%2Fnouvelle`.
- Squelette : le statut est contenu dans un élément `aria-busy="true"` situé dans (ou égal à) la
  `main` du shell, plus aucun `aria-busy="true"` dans la `main` une fois chargé ; seul texte de la
  `main` = le statut ; au moins un bloc `aria-hidden="true"`, le statut hors de tout `aria-hidden` ;
  aucun titre ; au moins un élément animé, et toute classe `animate-*` non conditionnelle
  accompagnée de `motion-reduce:animate-none` (ou animation portée par `motion-safe:animate-*`).
- Fenêtre d'ajout : le champ d'URL porte un nom accessible commençant par « Importer depuis un
  lien » (rôle `textbox`) ; avec `?import=1` il reçoit le focus, sans paramètre le focus reste sur le
  dialogue.

Non testable en jsdom (revue au navigateur) : « au moins deux rangées de cartes » (forme visuelle du
squelette), contraste, absence de débordement horizontal à 375 et 1024 px.

`src/app/core/services/recipe.service.spec.ts` — `RecipeService — état du catalogue`

| Test                                                                                | Scénario                                                               | Assertions clés                                                                             |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| reste « loading » jusqu’à la réponse puis passe à « empty » / « ready » (`it.each`) | session inconnue → requête en attente → réponse `[]` ou `[OWN_RECIPE]` | `['loading','loading','empty' \| 'ready']`                                                  |
| passe à « unavailable » … et le reste pendant « Réessayer »                         | panne réseau, `reloadCatalogue()`, réponse `[]`                        | `unavailable` ; pendant : `['unavailable', true, true]` ; après : `['empty', false, false]` |
| passe de « ready » à « empty » quand la dernière recette est supprimée              | connecté, `deleteRecipe` 200                                           | `['ready','empty']`                                                                         |
| passe de « empty » à « ready » quand une première recette est créée                 | connecté, `createRecipe` 201                                           | `['empty','ready']`                                                                         |
| repasse par « loading » puis « empty » quand la session change                      | visiteur rempli → connexion → rechargement `[]`                        | `['ready','loading','empty']`                                                               |

`src/app/features/recipes/ui/catalog-page.spec.ts`

| Test                                                                                                   | Scénario                                          | Assertions clés                                                                                         |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| montre seulement le chargement tant que le catalogue n’a pas répondu (CA1, CA5)                        | session connue, liste en attente                  | états visibles `['chargement']`, texte dans un `role="status"`, aucun h1                                |
| montre seulement l’état « $state » après $cas (`it.each`, CA1)                                         | `[]` / liste / panne                              | `['vide']` (RED) ; `['rempli']` et `['indisponible']` : garde-fous de non-régression, verts             |
| invite un utilisateur connecté à créer ou importer la première recette (CA2)                           | connecté, `[]`                                    | h1 exact, invitation en `<p>`, hrefs exacts, liens = `CONNECTED_HREFS`                                  |
| invite un visiteur à se connecter ou créer un compte, sans action de création (CA3)                    | visiteur, `[]`                                    | h1, invitation, hrefs exacts, liens = `VISITOR_HREFS` (aucun vers `/recettes/nouvelle`)                 |
| n’affiche aucune action tant que la session est inconnue (CA4)                                         | session en attente                                | `['chargement']`, aucun lien                                                                            |
| montre l’écran vide quand la dernière recette est supprimée (CA7)                                      | connecté, `[OWN_RECIPE]`, suppression 200         | h1 avant `[titre]`, après `[EMPTY_TITLE]`, liens connectés                                              |
| remplace les actions du visiteur par celles du compte après la connexion, sans clignotement (CA4, CA7) | visiteur vide → connexion → rechargement `[]`     | pendant `[['chargement'], []]`, après h1 + liens connectés                                              |
| passe du chargement au catalogue rempli sans afficher l’écran vide entre les deux (CA6)                | `MutationObserver` sur la page pendant la réponse | avant `['chargement']`, juste après `['rempli']`, aucun nœud ajouté contenant le titre vide, un seul h1 |
| passe du chargement à l’écran vide sans double titre de niveau 1 (CA6)                                 | réponse `[]`                                      | juste après `[['vide'], [EMPTY_TITLE]]`                                                                 |

`src/app/app.spec.ts`

| Test                                                                                               | Scénario              | Assertions clés                                                                                  |
| -------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------ |
| marque la région principale occupée et annonce le chargement dans un statut (CA5, CA6)             | `/`, liste en attente | une `main`, statut présent, ancêtre `aria-busy="true"` dans la `main` ; après réponse aucun busy |
| ne donne aux technologies d’assistance que le statut, le squelette restant décoratif (CA5)         | idem                  | texte de la `main` = statut, ≥ 1 `aria-hidden`, statut hors `aria-hidden`, aucun titre           |
| n’anime le squelette que hors préférence de mouvement réduit (CA5)                                 | idem                  | ≥ 1 élément animé, aucun `animate-*` non gardé                                                   |
| aucune violation axe pendant le chargement (visiteur / connecté) (CA8)                             | idem                  | statut affiché, `violations = []`                                                                |
| une seule région main et un seul titre de niveau 1 (visiteur / connecté) (CA6)                     | `/`, `[]`             | 1 `main`, h1 = `[EMPTY_TITLE]`                                                                   |
| aucune violation axe (visiteur / connecté) (CA8)                                                   | `/`, `[]`             | titre vide présent, `violations = []`                                                            |
| ouvre la fenêtre d’ajout quand on clique « Créer ma première recette » (CA2)                       | connecté, clic        | URL `/recettes/nouvelle`, focus dans le dialogue                                                 |
| ouvre la fenêtre d’ajout champ d’import focalisé quand on clique « Importer depuis un site » (CA2) | connecté, clic        | URL `/recettes/nouvelle?import=1`, `activeElement` = champ d’import                              |
| mène le visiteur qui clique « Se connecter pour publier » / « Créer un compte » (CA3)              | visiteur, clic        | URL avec `returnUrl`, h1 « Connexion » / « Créer un compte »                                     |
| focalise le champ « Importer depuis un lien » à l’ouverture par `?import=1`                        | accès direct          | `activeElement` = champ d’import                                                                 |
| nomme le champ d’import par son libellé dans la fenêtre ouverte normalement                        | `/recettes/nouvelle`  | un `textbox` nommé, focus sur le dialogue                                                        |

Tests existants rendus faux : **aucun** — sweep des seeds de catalogue vide (`flush([])` dans
`app.spec.ts` « logo » et `navbar.spec.ts`) : ni l'un ni l'autre ne rend `CatalogPage`.
Adaptation mécanique : `catalog-page.spec.ts` et `app.spec.ts` — 2 harnais recomposés (extraction
`mountCatalog` / `bootAppAt`), aucune valeur attendue modifiée, aucune assertion ajoutée ou retirée
dans les tests existants.

Preuve RED — `pnpm ng cache clean` puis `pnpm test` avec un squelette jetable
(`catalogueState = computed(() => ({ status: 'loading' }))`, constante neutre : chaque test d'état
asserte une séquence) ; `pnpm typecheck` et `pnpm lint` verts avec ce squelette ; squelette retiré
ensuite (md5 de `recipe.service.ts` identique à l'original, `b770088f…`).

```
 Test Files  3 failed | 25 passed (28)
      Tests  30 failed | 542 passed (572)
```

Tous les tests de cette tranche échouent à ce stade, hors les 2 garde-fous `rempli`/`indisponible`
(RED confirmé via la commande test du profil le 2026-11-07 19:48, 30 failed / 572 total). Nature :
30 échecs d'assertion comportementale (`AssertionError` sur valeurs comparées, ou
`TestingLibraryElementError` « Unable to find » sur titre/lien/texte absents) ; aucune erreur de
harnais. Baseline intacte : 540 anciens + 2 garde-fous = 542 verts. `pnpm test:server` : 366/366.

Squelette retiré, l'état rendu à `angular-expert` est : `pnpm typecheck` rouge sur le seul symbole
dû au GREEN `RecipeService.catalogueState` (`src/app/core/services/recipe.service.ts`), et
`pnpm lint` rouge (10 erreurs `no-unsafe-*` dérivées de ce même symbole manquant, toutes dans
`recipe.service.spec.ts`).

#### Recalibrage après GREEN (2026-11-07)

- Harnais « CatalogPage — sortie du chargement » (2 tests) : une ressource Angular ne passe à
  `resolved` qu'une microtâche après `req.flush()`. Les tests capturaient l'état après
  `flush` + `TestBed.tick()`, soit un instant où la ressource est encore légitimement en chargement.
  Correction : capture `untilResolved` (après `flush` + `tick`), puis `await Promise.resolve()` +
  `TestBed.tick()` avant la capture `right`. Aucune assertion relâchée : les assertions `before`,
  `right`, le `MutationObserver` (aucun nœud ajouté contenant le titre vide) et le h1 unique restent
  identiques. Une assertion est ajoutée : `untilResolved` vaut `['chargement']` (resp.
  `[['chargement'], []]`). Elle prouve que l'instant intermédiaire montre encore le squelette, sans
  écran vide ni h1.
- Nouveau `src/app/features/recipes/ui/empty-catalogue.spec.ts` : test direct du composant de
  présentation, parce que le cas `session = 'loading'` avec catalogue vide est inatteignable via
  la page.

| Test                                                                         | Scénario                                       | Assertions clés                                                                 |
| ---------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------- |
| propose exactement les actions de la session « $session » (`it.each`, 3 cas) | entrée `session` liée par `inputBinding`       | h1 = `[EMPTY_TITLE]` ; liens `[nom, href]` exacts (`[]` pour `loading`)         |
| fait apparaître les actions du visiteur seulement une fois la session connue | signal `loading` → `anonymous`, `whenStable()` | `[]` pendant `loading`, puis `['Se connecter pour publier', 'Créer un compte']` |

Preuve de discriminance, par mutant temporaire de `empty-catalogue.ts` (`@case ('anonymous')` →
`@default` : liens visiteur affichés pendant `loading`), sauvegarde/restauration
`command cp -f`, md5 `91dcd1e9604243459a58c8493246f8b1` avant et après : RED confirmé via la
commande test du profil (runner ciblé `pnpm ng test --no-watch --include
'src/app/features/recipes/ui/*.spec.ts'`) le 2026-11-07 20:05, 2 failed / 28 total. Les 2 échecs
sont des `AssertionError` du type « expected [ [ …(2) ], …(1) ] to deeply equal [] ».

Gate finale, fichier restauré : `DATABASE_URL= pnpm check` vert. Format, typecheck et lint
propres ; `ng test` 576/576 ; serveur 366/366 ; `ng build` OK ; `check:vercel-function` répond
« /api/health → 200 ».

## Implémentation

- Arbitrage `aria-busy` : porté par l'hôte de `CatalogueSkeleton` (conteneur de la page, rendu dans la
  `main` du shell) ; le shell ne lit pas l'état du catalogue et l'attribut disparaît avec le squelette.
- `RecipeService.catalogueState` : union discriminée dérivée de la ressource — `unavailable` prime
  (même source que `catalogueUnavailable`, donc aussi pendant « Réessayer »), puis `loading` tant que
  la ressource charge ou n'a pas de valeur (session inconnue ⇒ ressource `idle`), puis `empty`/`ready`.
- `CatalogPage` : l'écran indisponible et l'écran filtré gardent leur priorité ; `@switch` sur l'état
  dans la branche sans filtre (`loading` → squelette, `empty` → `EmptyCatalogue`, sinon héros + rangées).
- Fenêtre d'ajout : le texte « Importer depuis un lien … » devient le `<label>` du champ ; `?import=1`
  (lu sur `ActivatedRoute.snapshot` à la création) dirige le focus initial vers ce champ.
- **Écart bloquant (contrat de test)** : les 2 tests « CatalogPage — sortie du chargement » assertent
  l'état rendu juste après `req.flush()` + `TestBed.tick()`, sans microtâche. Sonde jetable (fichier
  retiré) : la ressource `rxResource` passe à `resolved` **une microtâche après** le flush
  (`['loading' après flush, 'loading' après tick, 'empty' après 1 await]`). Aucune ressource Angular
  (rxResource/httpResource) ne résout de façon synchrone ; dériver de la ressource existante (Plan)
  rend ces 2 tests inatteignables. Calibration à reprendre par `qa` (p. ex. `await Promise.resolve()`
  avant `TestBed.tick()`), non modifiée ici.

## Journal des tranches

- **Tranche 1 — accueil : chargement, catalogue vide et import focalisé** : RED 30 failed / 572 · GREEN 576 passed / 576 (après recalibrage microtâche de 2 tests par qa) · refactor : `returnUrl` inliné, `CatalogueState` en union d'objets, marge basse du squelette de héros agrandie.

## Verify

Environnement : `ng serve --port 4300` avec proxy de scratchpad (`GET /api/recipes` → `[]`, délai
réglable ; le reste relayé vers `pnpm server` sur 3100, store mémoire, `BETTER_AUTH_URL=http://localhost:4300`).
Aucun code modifié pour l'environnement ; serveurs 3000/4200 non touchés.

1. Visiteur, 1024×800, `/` : écran vide, h1 « Le catalogue attend sa première recette », liens
   `/connexion?returnUrl=%2Frecettes%2Fnouvelle` et `/inscription?returnUrl=%2Frecettes%2Fnouvelle`,
   débordement horizontal 0. Capture : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794077884711-4dr4n6.jpg`.
2. Délai API 15 s, 1024 puis 375 : squelette héros + rangées de cartes, `main` = « Chargement des
   recettes… » seul texte, 1 `aria-busy="true"`, `animation-name: pulse`, débordement 0. Captures :
   `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794077896629-670slo.jpg`, `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794077907512-w6za90.jpg`.
3. À la réponse (375) : passage direct à l'écran vide visiteur, plus aucun `aria-busy`, débordement 0.
   Capture : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794077931093-idg1e6.jpg`.
4. Compte de test local créé et vérifié, 375 : actions « Créer ma première recette » `/recettes/nouvelle`
   et « Importer depuis un site » `/recettes/nouvelle?import=1`. Capture :
   `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794078004001-3ov7vx.jpg`. Clic « Importer depuis un site » : URL
   `?import=1`, `activeElement` = champ `add-recipe-importUrl` (label « Importer depuis un lien
   (Marmiton, 750g, blogs...) »). Capture : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794078010339-s5pp9q.jpg`.
5. Connecté, 1024 : écran vide connecté, débordement 0. Capture :
   `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794078018797-jt01io.jpg`.

Contraste (œil + valeurs Tailwind) : blanc sur fond `#141414`, `zinc-300` sur `#141414`, blanc sur
`red-600` (≈ 4,8:1, même couple que « Réessayer »). Non observé : rendu sous
`prefers-reduced-motion: reduce` (non émulable dans le panneau ; garanti par la classe
`motion-reduce:animate-none`, testée).

Console : aucune erreur applicative ; seules erreurs = 403 (1ʳᵉ inscription refusée avant
`BETTER_AUTH_URL`) et 502 (pendant le redémarrage de l'API), artefacts de l'environnement de verify.

**Verdict : PASS** (runtime) — la gate de tests reste rouge sur 2 tests, cf. `## Implémentation`.
