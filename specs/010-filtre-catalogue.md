# 010 — Filtre du catalogue : profil « Qui cuisine ce soir ? » et panneau de filtres

## Description

### Contexte

Le menu de profils de la navbar (« Qui cuisine ce soir ? » : Chef de Famille, Atelier Sucré,
Cuisine Express, Les Petits Chefs) ne fait aujourd'hui que mémoriser le profil choisi en
`localStorage` et jouer un son (`core/services/profile.service.ts`). Rien d'autre ne change
dans l'app. Le catalogue (`features/recipes/ui/catalog-page.ts`, `RecipeService.filteredRecipes`)
se filtre par onglet de catégorie (Tous, Tendances, Express, …, Ma Liste) et par recherche
texte. Une recette porte une catégorie, une difficulté (`Facile` / `Moyen` / `Difficile`),
des temps de préparation et de cuisson, et des tags.

### Décisions de l'utilisateur (2026-11-10)

- **Correspondance des profils** :
  - Chef de Famille : tout, sans filtre ;
  - Atelier Sucré : catégorie « Desserts & Douceurs » ;
  - Cuisine Express : temps total (préparation + cuisson) ≤ 20 min ;
  - Les Petits Chefs : difficulté « Facile ».
- **Filtre de fond** : le profil restreint tout le catalogue (carrousels de l'accueil, onglets,
  résultats de recherche). Une pastille visible « Profil : Atelier Sucré ✕ » signale le filtre
  actif ; la croix revient à Chef de Famille.
- **Bouton « Filtres »** à côté de la recherche. Il ouvre un panneau avec trois critères :
  - temps total maximal ;
  - difficulté ;
  - végétarien uniquement.

  Ces critères se combinent avec le profil. Un compteur indique le nombre de filtres actifs, et
  « Réinitialiser » les efface.

- **Mémoire** :
  - le profil reste mémorisé sur l'appareil, comme aujourd'hui ;
  - les filtres du panneau ne sont pas mémorisés d'une visite à l'autre, mais portés par l'URL
    (lien partageable, bouton Retour cohérent).

### Critères d'acceptation

- **CA1 — Profil = filtre de fond** : choisir un profil restreint toutes les listes du catalogue
  selon la correspondance ci-dessus : carrousels, Top 10, bannière, onglets, « Ma Liste »,
  recherche. Chef de Famille ne filtre rien. Le choix reste mémorisé sur l'appareil, et un id
  inconnu en stockage retombe sur Chef de Famille.
- **CA2 — Pastille de profil** : quand le profil filtre, une pastille « Profil : {nom} »,
  accompagnée d'un bouton nommé « Retirer le filtre du profil {nom} », apparaît au-dessus du
  catalogue. Ce bouton remet Chef de Famille.
- **CA3 — Panneau de filtres** :
  - le bouton « Filtres » indique son état ouvert ou fermé (`aria-expanded`) et affiche le
    nombre de filtres actifs dans son nom accessible (« Filtres, 2 actifs ») ;
  - le panneau propose le temps total maximal (au choix : 15, 30, 45 ou 60 min, ou sans
    limite), la difficulté (Facile, Moyen, Difficile, choix multiples) et « Végétarien
    uniquement » ;
  - « Réinitialiser » efface ces trois critères, sans toucher au profil.
- **CA4 — Combinaison** : profil, panneau, onglet et recherche se combinent en **ET**. Le
  compteur de résultats et l'état vide reflètent la combinaison. L'état vide propose
  « Réinitialiser les filtres », et aussi « Retirer le filtre du profil » si le profil filtre.
- **CA5 — URL** : les critères du panneau vivent dans la query (`?temps=30&difficulte=facile,moyen&vegetarien=1`).
  - Ils sont lus à l'arrivée, validés, et une valeur inconnue est ignorée.
  - Ils sont mis à jour sans empiler d'entrée d'historique à chaque clic.
  - Ils ne sont pas stockés en `localStorage`.
  - Le profil, lui, n'est pas dans l'URL.
- **CA6 — Accessibilité** :
  - le panneau est utilisable au clavier ;
  - le focus revient au bouton « Filtres » à la fermeture, Échap ferme le panneau ;
  - les contrôles ont des noms ;
  - le nombre de résultats est annoncé poliment ;
  - axe ne relève aucune violation ;
  - le rendu est vérifié à 1280 et 375 px.
- **CA7 — Non-régression** : sans profil ni filtre, le catalogue est identique à aujourd'hui.

### Hors périmètre

- Tri des résultats.
- Profils personnalisables, et profil ou filtres enregistrés dans le compte.
- Filtres côté serveur : le catalogue complet est déjà chargé côté client.

## Plan technique

> Décisions structurantes (URL seule source des critères, point unique `visibleRecipes` dans la
> feature, région de résultats propre au catalogue) : cf. ADR-0013. Pas de `CLAUDE.md` à la racine
> du dépôt : le profil `.claude/project-profile.md` et la doctrine globale font foi.

### 1. Architecture

```
ProfileService (core, localStorage) ──activeProfile──┐
Router ──lastSuccessfulNavigation().finalUrl.queryParams──▶ parseCatalogQuery (domain, Zod)
                                                      │            │ criteria
RecipeService (core) ──recipes / activeCategory / searchQuery──┐   │
FavoritesStore ──ids──────────────────────────────────────────┐│   │
                                                              ▼▼   ▼
                         CatalogFacade (features/recipes, root, signaux natifs)
                           visibleRecipes = recipes ∧ profil ∧ critères   ← point unique
                           ├─ heroRecipe · top10 · favorites (visible ∩ favoris)
                           ├─ results = visible ∧ onglet ∧ recherche
                           └─ commandes : updateCriteria · resetCriteria · resetFilters · clearProfile
                                 └──▶ router.navigate(['/'], { queryParams, replaceUrl })
        ┌──────────────────────────────┴──────────────────────────────┐
  Navbar (shell)                                               CatalogPage (route '')
  └─ CatalogFilters (bouton + disclosure)                     ├─ ProfileFilterChip
       └─ CatalogFiltersPanel (fieldsets)                      ├─ <p role="status"> nombre de résultats
                                                               ├─ CatalogResults ─ NoMatchingRecipes
                                                               └─ HeroBanner · RowSlider ×N (home)
```

- **Point unique** : `CatalogFacade.visibleRecipes` est la **seule** liste filtrée par le profil
  et les critères. Bannière, Top 10, « Ma Liste », résultats d'onglet et de recherche, et les six
  carrousels de `CatalogPage` (`trendingRecipes`… `veggieRecipes`) en dérivent tous : aucun
  ne relit `RecipeService.recipes()`. `heroRecipe`, `top10Recipes` et `filteredRecipes`
  **quittent** `RecipeService` (déplacés, pas copiés : sinon deux consommateurs traiteraient
  la même valeur de deux façons).
- **Hors du filtre**, à dessein (ce ne sont pas des listes du catalogue au sens de CA1) :
  `RecipeService.favoriteRecipes`, lu par `/compte/favoris` (`my-favorites-page.ts`), et
  `similarRecipes` de la fiche détail. Cf. question Q6.
- **Dette `RecipeService` dans `core/`** : **hors périmètre**. La composition vit dans la
  feature (`CatalogFacade` → `RecipeService`, arête `features → core` légitime). Cette spec
  **n'ajoute aucune** arête `core → features`. Déplacer le service toucherait 14 importeurs
  (specs comprises) sans rien apporter aux critères d'acceptation. La dette reste tracée dans la
  mémoire du projet.
- **Landmarks** : aucun `banner`/`main`/`contentinfo` émis. Le panneau vit dans le `<header>` de
  la navbar, et la pastille et la région de statut dans `<main>` (shell). Aucune `<section>`
  nommée qui apparaît ou disparaît (pas de landmark `region` éphémère) : les groupes du panneau
  sont des `<fieldset>`/`<legend>`.
- **Pas de presenter dédié** : la dérivation non triviale (composition des prédicats, choix de la
  vue, libellé du compte) vit dans des fonctions pures du domaine (`catalog-filter.ts`,
  `catalog-query.ts`, `catalog-view.ts`). La facade les applique à des signaux. Les composants
  ne gardent que la glue d'interaction (ouverture, Échap, focus).

### 2. Fichiers à créer / modifier

| Fichier                                                            | Rôle                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/features/recipes/domain/catalog-filter.ts` (créé)         | Types `CatalogCriteria`/`TimeLimit`/`RecipePredicate`, `NO_CRITERIA`, table `PROFILE_FILTERS` (`satisfies Record<ProfileId, …>`), `totalMinutes`, `isVegetarian`, `matchesCriteria`, `matchesTab`, `matchesSearch` (extraits de `filteredRecipes`), `catalogPredicate`, `activeCriteriaCount`. |
| `src/app/features/recipes/domain/catalog-query.ts` (créé)          | `parseCatalogQuery(unknown): CatalogCriteria` (Zod, valeur inconnue ignorée clé par clé), `serializeCatalogQuery(CatalogCriteria)`, table `DIFFICULTY_SLUGS`, `isCatalogueUrl(url)` (idiome de `navbar.showCatalogue`, partagé).                                                               |
| `src/app/features/recipes/domain/catalog-view.ts` (créé)           | `catalogView(…)` : union discriminée de la vue (précédence actuelle conservée), `foundLabel(n)` (« N recette(s) trouvée(s) », formateur unique du compte visible **et** annoncé), `resultsAnnouncement(…)`.                                                                                    |
| `src/app/features/recipes/catalog.facade.ts` (créé)                | `CatalogFacade` (racine) : `criteria`, `activeCriteriaCount`, `profileFilter`, `visibleRecipes`, `heroRecipe`, `top10`, `favorites`, `results`, `refined`, et les commandes du § 5.                                                                                                            |
| `src/app/features/recipes/ui/profile-filter-chip.ts` (créé)        | Pastille « Profil : {nom} » et bouton icône `x`, nommé « Retirer le filtre du profil {nom} ».                                                                                                                                                                                                  |
| `src/app/features/recipes/ui/catalog-results.ts` (créé)            | Vue « résultats » extraite de `CatalogPage` : en-tête (h1, compte visible, bouton « Réinitialiser les filtres »), grille, état vide.                                                                                                                                                           |
| `src/app/features/recipes/ui/no-matching-recipes.ts` (créé)        | État vide filtré : texte et lien existants, plus « Réinitialiser les filtres » (si des critères sont actifs) et « Retirer le filtre du profil {nom} » (si le profil filtre).                                                                                                                   |
| `src/app/features/recipes/ui/catalog-filters.ts` (créé)            | Disclosure : bouton « Filtres » (`aria-expanded`, `aria-controls`, compte dans le nom), état ouvert local, Échap, retour du focus.                                                                                                                                                             |
| `src/app/features/recipes/ui/catalog-filters-panel.ts` (créé)      | Trois `<fieldset>` (temps : radios ; difficulté : cases ; végétarien : case) liés à `CatalogFacade`, bouton « Réinitialiser » (critères seuls).                                                                                                                                                |
| `src/app/core/models/profile.model.ts`                             | `ProfileId = (typeof DEFAULT_PROFILES)[number]['id']`, `KnownProfile = (typeof DEFAULT_PROFILES)[number]`, `DEFAULT_PROFILE`.                                                                                                                                                                  |
| `src/app/core/services/profile.service.ts`                         | `profiles: readonly KnownProfile[]`, `activeProfile: Signal<KnownProfile>`, `selectProfile(KnownProfile)`. La lecture du stockage est inchangée (un id inconnu retombe sur `DEFAULT_PROFILE`).                                                                                                 |
| `src/app/core/services/recipe.service.ts`                          | Retrait de `heroRecipe`, `top10Recipes` et `filteredRecipes` (déplacés vers la facade). Le reste est inchangé.                                                                                                                                                                                 |
| `src/app/features/recipes/ui/catalog-page.ts`                      | Consomme `CatalogFacade` ; vue choisie par `catalogView` ; pastille ; région `role="status"` persistante ; carrousels sur `visibleRecipes` ; vue résultats déléguée à `CatalogResults`.                                                                                                        |
| `src/app/components/navbar/navbar.ts`                              | `<app-catalog-filters />` après le bloc de recherche ; types `KnownProfile` ; `showCatalogue` réutilise `isCatalogueUrl`.                                                                                                                                                                      |
| `src/app/components/row-slider/row-slider.ts`                      | `recipes = input.required<readonly Recipe[]>()` (immutabilité stricte).                                                                                                                                                                                                                        |
| `src/app/shared/ui/icon/icons.manifest.json` (+ sprite généré)     | `"sliders": { "phosphor": "sliders-horizontal", "weight": "bold" }` (fichier vérifié présent dans `@phosphor-icons/core/assets/bold`), puis `pnpm icons:build`. `x` existe déjà.                                                                                                               |
| `docs/adr/0013-filtres-du-catalogue-url-et-point-unique.md` (créé) | ADR.                                                                                                                                                                                                                                                                                           |

Côté `qa` (tests, à titre indicatif) : `catalog-filter.spec.ts`, `catalog-query.spec.ts` et
`catalog-view.spec.ts` (carve-out « domaine pur »), `catalog.facade.spec.ts` (accueille les
assertions `heroRecipe`/`filteredRecipes`/`top10` migrées de `recipe.service.spec.ts`),
`catalog-page.spec.ts`, `catalog-filters.spec.ts`, `navbar.spec.ts`, `app.spec.ts` (harnais
routé `bootAppAt(url)`, seul exemple Router-en-test stable du dépôt) et `profile.service.spec.ts`.

### 3. Modèles de données

Tout est immuable (profil `Immutabilité : strict`). Les formes sont des `type`, et les tables sont
`as const satisfies …`.

```ts
// catalog-filter.ts — domaine pur : ni @angular/*, ni infra, ni ui
export const TIME_LIMITS = [15, 30, 45, 60] as const;
export type TimeLimit = (typeof TIME_LIMITS)[number];
type FilterableRecipe = Pick<
  Recipe,
  'category' | 'difficulty' | 'prepTimeMinutes' | 'cookTimeMinutes' | 'tags'
>;
export type RecipePredicate = (recipe: FilterableRecipe) => boolean;

export type CatalogCriteria = {
  readonly maxTotalMinutes: TimeLimit | null; // null = sans limite
  readonly difficulties: Readonly<Record<RecipeDifficulty, boolean>>; // aucun coché = pas de contrainte
  readonly vegetarianOnly: boolean;
};

export const PROFILE_FILTERS = {
  'chef-family': null, // null = ne filtre pas, pas de pastille
  patissier: (r) => r.category === 'Desserts & Douceurs',
  'express-runner': (r) => totalMinutes(r) <= 20,
  kids: (r) => r.difficulty === 'Facile',
} as const satisfies Record<ProfileId, RecipePredicate | null>;
```

- **Compile-time d'abord** : la table est indexée par `ProfileId`, une union dérivée de
  `DEFAULT_PROFILES`. Ajouter un profil sans correspondance ne compile pas. `null` encode « ne
  filtre pas » : la pastille s'affiche si `PROFILE_FILTERS[id] !== null`, sans comparer à
  `'chef-family'` dans le code. Les difficultés en `Record<RecipeDifficulty, boolean>` rendent
  les doublons et l'ordre non représentables. La sérialisation suit l'ordre de
  `RecipeDifficultySchema.options`.
- **Végétarien = catégorie OU tag** (vérifié dans les données) : la seule recette de catégorie
  `Végétarien` du seed (curry vert) porte aussi le tag. « Cacio e Pepe » est de catégorie
  `Express (<20m)`, mais porte le tag `Végétarien`. L'importeur (`server/importer.ts`) déduit la
  catégorie `Végétarien` du texte, et les tags viennent des mots-clés de la source ou de la
  saisie libre (`add-recipe-modal`). Une seule source raterait des recettes. Règle :
  `category === 'Végétarien' || tags.some(t => VEGETARIAN_TAGS.has(fold(t)))` avec `VEGETARIAN_TAGS = {'vegetarien', 'vegan', 'vegetalien'}`, où `fold` met en
  minuscules et retire les diacritiques (`normalize('NFD')`, puis suppression de `\p{M}`). La
  règle ne fait pas d'inférence par ingrédients ; `vegan` et `végétalien` sont inclus (Q2, décision de l'utilisateur).
- **`totalMinutes(r) = prepTimeMinutes + cookTimeMinutes`** est le seul calcul du temps total.
  Le carrousel Express de `CatalogPage` le réutilise.
- **Composition** :
  `catalogPredicate(profileId, criteria) = profil ∧ temps ∧ difficultés ∧ végétarien`, et
  `results = visible ∧ matchesTab(tab, favoriteIds) ∧ matchesSearch(query)`. Ces deux derniers
  reprennent la logique actuelle de `filteredRecipes` (« Tous », « Ma Liste », catégorie ;
  recherche sur titre, synopsis, catégorie, tags et ingrédients) sans la modifier.
- **`activeCriteriaCount`** compte **par critère** (0 à 3) : temps défini, au moins une
  difficulté, végétarien. Ainsi, `?temps=30&difficulte=facile,moyen` donne « Filtres, 2
  actifs ». Cf. Q3.
- **Frontière URL** (`catalog-query.ts`) : l'entrée est `unknown` (les `Params` du router valent
  `string | string[]`). Une valeur inconnue ou invalide est **ignorée clé par clé**, sans
  invalider les autres clés :

  ```ts
  const CatalogQuerySchema = z.object({
    temps: z.enum(['15', '30', '45', '60']).optional().catch(undefined),
    difficulte: z.string().optional().catch(undefined), // découpé sur ',', jetons filtrés par DIFFICULTY_SLUGS
    vegetarien: z.literal('1').optional().catch(undefined),
  });
  // safeParse échoue (entrée non objet) → NO_CRITERIA
  export const DIFFICULTY_SLUGS = {
    Facile: 'facile',
    Moyen: 'moyen',
    Difficile: 'difficile',
  } as const satisfies Record<RecipeDifficulty, string>;
  ```

  Un paramètre répété (`?temps=15&temps=30`, donc un tableau) est ignoré, et `difficulte=facile,zz`
  donne `Facile` seule. `serializeCatalogQuery` **omet** les clés absentes et ne rend jamais de
  chaîne vide. L'invariant `parse(serialize(c))` égal à `c` vaut pour tout `c`. Les tests par
  propriétés sont `off` au profil : on le teste par `it.each` sur un échantillon couvrant chaque
  `TimeLimit` et les 8 combinaisons de difficultés.

- **`catalogView`** (`catalog-view.ts`) :

  ```ts
  type CatalogView = {
    readonly kind: 'unavailable' | 'loading' | 'empty-catalogue' | 'results' | 'home';
  };
  ```

  Précédence : `unavailable`, puis `results` si la vue est affinée (recherche, onglet différent
  de « Tous », ou au moins un critère), puis `loading`, puis `empty-catalogue`, puis `results`
  si `visibleRecipes` est vide (le profil a tout exclu), sinon `home`. Les trois premiers
  rangs reproduisent l'ordre actuel du template (`catalogueUnavailable`, `isCustomFiltered`,
  puis le `@switch`) : sans profil ni critère, la vue choisie est identique à aujourd'hui (CA7).

- **Titre de la vue résultats** : « Résultats pour « q » », sinon le nom de l'onglet, sinon
  **« Toutes les recettes »** quand l'onglet est « Tous » (cas nouveau : critères ou profil seuls).

### 4. Réactivité

- Signaux natifs uniquement, sans RxJS ajouté ni `effect()`.
- `criteria` est un `computed` sur `router.lastSuccessfulNavigation()`, un signal public du
  router (`Signal<Navigation | null>`, `finalUrl?: UrlTree`). C'est la même source que la
  fonction `isActive()` du router, vérifiée dans `node_modules/@angular/router@22.2.4`.
- Pas de `toSignal(route.queryParamMap)` ni d'abonnement manuel.
- **Boucle signal ↔ URL** : impossible par construction, car il n'existe aucun signal de
  critères inscriptible. Un contrôle du panneau appelle une commande, la commande navigue, et
  l'affichage relit l'URL. Les contrôles sont liés en lecture (`[checked]`) et écrivent par
  `(change)`. Il n'y a pas de `model()` ni de `[(ngModel)]` sur les critères.
- **Coût** : chaque changement de profil, de critère, d'onglet ou de recherche refiltre le
  catalogue en O(n), plus le tri du Top 10 en O(n log n). Le catalogue fait quelques dizaines de
  recettes, chargées en entier côté client, ce qui reste négligeable. La recherche refiltre déjà
  à chaque frappe aujourd'hui. La pagination n'est pas requise : la liste est bornée par le
  catalogue déjà chargé, et le filtrage serveur est hors périmètre.

### 5. État partagé & coordination

- **`CatalogFacade`** (suffixe `Facade`, `providedIn: 'root'`, signaux natifs ; précédents :
  `features/uploads/image-upload.facade.ts`, `features/account/account-security.facade.ts`).
  - C'est une facade et pas un store : elle ne **possède** aucun état. Les critères sont dans
    l'URL, le profil dans `ProfileService`, l'onglet et la recherche dans `RecipeService`, les
    favoris dans `FavoritesStore`. Elle ré-expose des dérivations et coordonne le `Router`.
  - Elle est en portée racine, car la navbar (shell) et `CatalogPage` (route) la lisent tous
    deux.
  - Elle expose uniquement des `Signal<…>` en lecture : `readonly Recipe[]`, `CatalogCriteria`,
    `KnownProfile | null`.
- **Commandes** :
  - `updateCriteria(patch: Partial<CatalogCriteria>)`.
  - `resetCriteria()` : le bouton « Réinitialiser » du panneau (CA3), critères seuls.
  - `resetFilters()` : critères, recherche et onglet « Tous ». Le bouton de l'en-tête des
    résultats (« ✕ Réinitialiser les filtres », qui ne remettait que l'onglet et la recherche)
    et le bouton de l'état vide l'appellent. Sans critère, l'effet est identique à aujourd'hui
    (CA7). Cf. Q5.
  - `clearProfile()` : `profileService.selectProfile(DEFAULT_PROFILE)`. Elle garde le son
    « pop » et la persistance existante.
- **Écriture de l'URL** :
  - La base d'une commande est
    `router.currentNavigation()?.extractedUrl ?? router.lastSuccessfulNavigation()?.finalUrl`,
    pas `criteria()`. Sinon, deux clics avant la fin de la première navigation (asynchrone) en
    perdraient un.
  - L'appel est `void router.navigate(['/'], { queryParams: serializeCatalogQuery(next),
replaceUrl: isCatalogueUrl(base) })`. `void` suit le précédent `navbar.showCatalogue`.
  - Sur `/`, aucune entrée d'historique n'est ajoutée à chaque clic (CA5). Depuis une autre
    page, la première commande ajoute **une** entrée vers le catalogue, et les suivantes la
    remplacent : Retour ramène à la page d'origine.
  - On n'utilise jamais `queryParamsHandling: 'merge' | 'preserve'` : la query du catalogue est
    exactement nos trois clés. Cela évite de recopier un `token` ou un `returnUrl` d'une autre
    page dans un lien partageable.
  - **Depuis une autre page** : changer un critère dans le panneau (navbar, présente partout)
    ramène au catalogue filtré, comme la recherche et les onglets le font déjà
    (`showCatalogue`). L'onglet, la recherche et le clic sur le logo ne touchent pas la query :
    les critères survivent à un changement d'onglet (CA4).
- **Profil** : `ProfileService` reste le possesseur (`core`, `localStorage`) et ne change que de
  types. Le profil n'apparaît jamais dans l'URL (CA5).
- **Gateway** : aucune nouvelle frontière d'I/O. Le router est l'abstraction d'Angular, qu'on
  double en test par `provideRouter`. Le stockage du profil existe déjà, et les critères ne
  touchent pas le stockage.

### 6. Composants et accessibilité

- **`CatalogFilters`** (navbar, juste après la recherche) : un **disclosure**, pas une
  `<dialog>` ni l'API `popover`.
  - Le panneau n'est pas modal. La spec demande un `aria-expanded` testable, et jsdom
    n'implémente pas `popover`, dont l'état étendu est calculé par le navigateur, pas porté par
    l'attribut.
  - `@angular/aria` est **absent** de `node_modules/@angular` (vérifié) et n'est pas ajouté. Un
    disclosure n'est pas un widget composite : un `<button>` natif et l'ARIA d'état suffisent.
  - Bouton : `type="button"`, `[attr.aria-expanded]="open()"`,
    `[attr.aria-controls]="open() ? panelId : null"` (le panneau est rendu par `@if`).
  - Nom accessible : « Filtres », ou « Filtres, 1 actif », ou « Filtres, N actifs ». Le mot
    « Filtres » est en `sr-only sm:not-sr-only`, sur le précédent de « Créer Recette ». Le
    badge visible du compte est `aria-hidden` (le nom porte déjà le nombre) et masqué à 0.
    L'icône est `sliders`, décorative.
  - Panneau : rendu **juste après le bouton dans le DOM**, pour que le Tab y entre
    naturellement. Le focus reste sur le bouton à l'ouverture.
  - Échap (`keydown.escape` sur l'hôte, panneau ouvert) ferme le panneau et remet le focus sur
    le bouton, toujours rendu, donc sans `afterNextRender`. Le bouton bascule l'ouverture et la
    fermeture, et reste accessible au toucher (header fixe).
  - Il n'y a pas de fermeture au clic extérieur : la spec ne la demande pas, et un disclosure
    n'en a pas besoin.
- **`CatalogFiltersPanel`** :
  - `<fieldset><legend>Temps total maximal</legend>` : 5 radios natifs (« Sans limite », « 15
    min », « 30 min », « 45 min », « 60 min »). Les flèches changent la valeur, et chaque
    `change` navigue avec `replaceUrl`.
  - `<fieldset><legend>Difficulté</legend>` : 3 cases.
  - Case « Végétarien uniquement ».
  - Bouton « Réinitialiser » (`resetCriteria`).
  - Tous les contrôles sont nommés par un `<label>` qui les enveloppe.
  - Placement :
    - à partir de `sm`, `absolute right-0 top-full mt-3 w-72` ;
    - sous `sm` (375 px), `fixed inset-x-4 top-16 max-h-[calc(100dvh-5rem)] overflow-y-auto`.
  - `bg-zinc-950` est **opaque** : on n'utilise pas le `/95` du menu profil, pour que les
    ratios calculés plus bas restent valides au-dessus de n'importe quel contenu.
- **`ProfileFilterChip`** : `Profil : {{ name }}`, et un `<button>` icône `x`
  (`aria-label="Retirer le filtre du profil {nom}"`, sans texte visible à écraser).
  - Il est rendu par `CatalogPage` quand `profileFilter() !== null` : en tête de la vue
    résultats (au-dessus du h1) et, sur l'accueil, dans une bande `pt-20 px-4 md:px-12`
    au-dessus de la bannière.
  - Sans profil filtrant, la bande n'existe pas (CA7).
- **État vide** :
  - Le texte et le lien de l'état vide actuel sont conservés tels quels (« Aucune recette ne
    correspond à votre recherche », « + Enregistrer cette recette »).
  - S'y ajoutent « Réinitialiser les filtres » (`resetFilters`) si `activeCriteriaCount() > 0`,
    et « Retirer le filtre du profil {nom} » (`clearProfile`) si le profil filtre.
  - Une recherche seule qui ne donne rien produit donc un état vide identique à aujourd'hui
    (CA7).
  - Le cas « le profil exclut tout » sur l'accueil bascule en vue résultats (§ 3,
    `catalogView`). Il dispose ainsi d'un h1 (« Toutes les recettes »), d'un compte et de l'état
    vide.
- **Annonce polie** : un `<p role="status" class="sr-only">` **persistant** dans `CatalogPage`,
  hors de tous les `@if`. Une région vivante doit exister avant le changement de son texte.
  - Son texte, `resultsAnnouncement`, vaut `foundLabel(n)` si la vue est `results` ou `home` et
    qu'un filtre quelconque est actif (profil filtrant, critère, onglet, recherche). Il est vide
    sinon, donc sans profil ni filtre (CA7).
  - `n` est `results().length` en vue résultats, et `visibleRecipes().length` sur l'accueil.
  - Le `<p>` de compte visible actuel n'est **pas** une région vivante (pas de double annonce).
    Il utilise le même `foundLabel`.
  - La région polie de `NotificationStore` n'est **pas** réutilisée (ADR-0013, point 3).
- **Contraste AA, thème sombre** : ratios **calculés** depuis les valeurs OKLCH de
  `node_modules/tailwindcss/theme.css`, conversion OKLab vers sRGB linéaire puis luminance
  relative WCAG 2.x. Le script est dans le scratchpad de session. Fond de l'app : `#141414`.

  | Paire                                                                                                                                                   | Ratio | Exigence |
  | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- | -------- |
  | `white` sur `zinc-950` (libellés du panneau)                                                                                                            | 19.89 | 4.5 : OK |
  | `zinc-300` sur `zinc-950` (libellés secondaires)                                                                                                        | 13.45 | 4.5 : OK |
  | `zinc-400` sur `zinc-950` (`legend`)                                                                                                                    | 7.56  | 4.5 : OK |
  | `white` sur `zinc-800` (texte de la pastille)                                                                                                           | 14.89 | 4.5 : OK |
  | `zinc-300` sur `zinc-800` (icône `x` de la pastille)                                                                                                    | 10.07 | 3 : OK   |
  | `white` sur `red-600` (badge du compte, petit gras)                                                                                                     | 4.76  | 4.5 : OK |
  | `red-600` sur `zinc-950` (`accent-red-600` des cases et radios)                                                                                         | 4.17  | 3 : OK   |
  | `zinc-400` sur `#141414` (texte secondaire de l'état vide)                                                                                              | 7.01  | 4.5 : OK |
  | `zinc-500` sur `#141414` (bordure du bouton secondaire)                                                                                                 | 3.82  | 3 : OK   |
  | `white` (contour `focus-visible`) sur `#141414`                                                                                                         | 18.42 | 3 : OK   |
  | **À proscrire** : `white` sur `red-500` (3.82), `zinc-700` sur `zinc-950` en bordure porteuse de sens (1.90), `zinc-500` en texte sur `zinc-900` (3.67) | —     | —        |

  `color-scheme: dark` (`styles.css`) donne des contrôles natifs sombres. Chaque élément
  interactif nouveau porte `focus-visible:outline-2 focus-visible:outline-offset-2
focus-visible:outline-white`, comme ses voisins.

### 7. Bibliothèques

Aucune dépendance ajoutée. Zod 4 est déjà la librairie de validation aux frontières, et le
polyfill `zod-jitless` couvre la CSP sans `unsafe-eval`. Le router, les `computed` et l'HTML
natif suffisent. `@angular/aria` n'est pas installé et n'est pas nécessaire (§ 6). L'icône
`sliders-horizontal` vient de `@phosphor-icons/core@2.1.1`, déjà en devDependency.

### Tranches

- **Tranche 1 — le profil filtre tout le catalogue** (CA1, CA7).
  - Contenu :
    - `catalog-filter.ts` : profil, `totalMinutes`, `matchesTab`, `matchesSearch`,
      `catalogPredicate` (critères figés à `NO_CRITERIA`) ;
    - types `ProfileId`/`KnownProfile`/`DEFAULT_PROFILE` et `ProfileService` typé ;
    - `CatalogFacade` (`visibleRecipes`, `heroRecipe`, `top10`, `favorites`, `results`), avec
      le retrait des trois `computed` de `RecipeService` ;
    - `CatalogPage` et ses carrousels sur la facade, et `RowSlider` en `readonly`.
  - _Fini quand_ :
    - les tests du domaine sont verts (un cas par profil, bornes 20/21 min pour Express) ;
    - `catalog.facade.spec.ts` accueille les assertions migrées de `recipe.service.spec.ts`
      (même comportement attendu, migration de contrat explicite et non relâchée), avec un cas
      par profil sur la bannière, le Top 10, « Ma Liste » et la recherche ;
    - `catalog-page.spec.ts` couvre « Atelier Sucré » (seuls des desserts dans les carrousels,
      le Top 10 et la bannière) et « Chef de Famille » (catalogue identique) ;
    - `profile.service.spec.ts` couvre un id inconnu en stockage, qui retombe sur Chef de
      Famille ;
    - toutes les suites existantes sont vertes, et `pnpm check:quick` aussi.
- **Tranche 2 — la pastille, l'état vide et l'annonce** (CA2, la partie profil de CA4, et
  CA6 pour l'annonce).
  - Contenu :
    - `catalog-view.ts` (`catalogView`, `foundLabel`, `resultsAnnouncement`) ;
    - `ProfileFilterChip` ;
    - extraction de `CatalogResults` ;
    - `NoMatchingRecipes`, avec le bouton du profil seulement ;
    - région `role="status"` persistante ;
    - titre « Toutes les recettes ».
  - _Fini quand_ :
    - la pastille et le bouton « Retirer le filtre du profil {nom} » remettent Chef de Famille
      et le persistent ;
    - un profil qui exclut tout produit la vue résultats, avec un h1, « 0 recette trouvée » et
      le bouton du profil ;
    - la région annonce le compte au changement de profil et de recherche, et reste vide sans
      filtre ;
    - l'état vide d'une recherche seule est inchangé (le test existant « + Enregistrer cette
      recette » reste vert) ;
    - `app.spec.ts` « régions live partagées » est restreint à `app-toast-stack`. C'est un
      changement de contrat explicite, conforme à ADR-0013 ;
    - axe ne relève aucune violation sur la pastille et l'état vide, et `pnpm check:quick`
      est vert.
- **Tranche 3 — des critères lus depuis l'URL** (CA5 en lecture, CA4).
  - Contenu :
    - `catalog-query.ts` (`parseCatalogQuery`, `serializeCatalogQuery`, `isCatalogueUrl`) ;
    - `matchesCriteria`, `isVegetarian` et `activeCriteriaCount` ;
    - `CatalogFacade.criteria` sur `lastSuccessfulNavigation` ;
    - vue résultats quand un critère est actif ;
    - « Réinitialiser les filtres » dans l'état vide et `resetFilters` sur le bouton d'en-tête.
  - _Fini quand_ :
    - les tests du codec sont verts : valeurs valides, inconnues, répétées, vides, et
      aller-retour ;
    - `bootAppAt('/?temps=30&difficulte=facile,moyen&vegetarien=1')` n'affiche que les recettes
      qui satisfont les trois critères ;
    - `?temps=25&difficulte=zz` donne le catalogue non filtré ;
    - profil ∧ critère ∧ onglet ∧ recherche se combinent en ET, vérifié sur une combinaison ;
    - aucune clé de critère n'est écrite dans `localStorage` ;
    - « Réinitialiser les filtres » vide la query sans toucher au profil ;
    - `pnpm check:quick` est vert.
- **Tranche 4 — le panneau « Filtres »** (CA3, CA5 en écriture, CA6).
  - Contenu :
    - `updateCriteria`/`resetCriteria`, avec `replaceUrl` et une base prise sur la navigation
      en cours ;
    - `CatalogFilters` et `CatalogFiltersPanel` ;
    - icône `sliders` et `pnpm icons:build` ;
    - insertion dans la navbar, et `showCatalogue` sur `isCatalogueUrl`.
  - _Fini quand_ :
    - `aria-expanded` bascule, et le nom vaut « Filtres », puis « Filtres, 1 actif », puis
      « Filtres, 2 actifs » ;
    - chaque contrôle met l'URL à jour. Sur `/`, `Location.back()` (`provideLocationMocks`) ne
      revient pas d'un clic en arrière ; depuis `/compte`, un premier critère mène à
      `/?temps=…` et Retour ramène à `/compte` ;
    - deux cases cochées sans attendre entre les clics sont toutes deux dans l'URL ;
    - Échap ferme le panneau et remet le focus sur le bouton ;
    - « Réinitialiser » garde le profil ;
    - axe ne relève aucune violation, panneau ouvert ;
    - `pnpm check` est vert ;
    - la vérification au navigateur est faite à 1280 et 375 px, avec le contraste réel (règle
      axe `color-contrast` coupée sous jsdom).

### 8. Risques & retour arrière

- **Recalcul** : il est en O(n) par changement sur un catalogue de quelques dizaines de
  recettes, donc négligeable. Il devient à revoir seulement si le catalogue passe à un chargement
  paginé côté serveur, ce qui est hors périmètre.
- **Compatibilité avec la recherche et les onglets** :
  - Leur état et la navbar restent inchangés.
  - Le seul changement de comportement sans profil ni critère est l'extension de « ✕
    Réinitialiser les filtres », qui reste identique sans critère.
  - Ouvrir « Créer Recette » (`/recettes/nouvelle`) ou toute page hors catalogue perd la
    query : la fermeture de la fenêtre d'ajout fait `navigateByUrl('/')`. C'est assumé (cf.
    ADR-0013), et le report de la query relève d'un suivi éventuel.
  - Les filtres du panneau ouverts depuis `/recettes/nouvelle` ramènent à `/` et ferment la
    fenêtre, comme la recherche le fait déjà. La fenêtre n'a pas de piège à focus (dette
    connue).
- **Calibrations couplées à valider** :
  - « Cuisine Express », c'est un temps total ≤ 20, et **pas** la catégorie : une recette de
    catégorie `Express (<20m)` à 25 min est exclue. Aucune recette du seed n'est dans ce cas.
  - La règle végétarienne parie sur des tags fiables (« végétarien », « vegan », « végétalien », Q2).
  - `top10` : il est calculé sur la liste visible, donc il compte moins de 10 recettes si le
    profil en exclut. C'est voulu par CA1.
- **Router** :
  - `currentNavigation`/`lastSuccessfulNavigation` sont des signaux publics de la v22 (vérifiés
    dans les `.d.ts`). Les tests unitaires de la facade doivent naviguer (`provideRouter([])` +
    `navigateByUrl`), sinon `criteria()` vaut `NO_CRITERIA`.
  - Le header passe en `backdrop-blur` au défilement, ce qui crée un bloc conteneur pour les
    descendants `fixed`. Le panneau à 375 px se positionne donc par rapport au header. Comme ce
    dernier est collé en haut et à gauche du viewport, le résultat est identique, mais c'est à
    contrôler au navigateur.
- **Retour arrière** : il n'y a ni migration, ni nouvelle clé de stockage, ni changement d'API.
  Chaque tranche est un commit revertable dans l'ordre inverse, et le rollback Vercel est
  instantané.

### Décisions sur le plan (2026-11-10)

- **Q1 — Annonce du compte** : région `status` propre au catalogue, comme le plan le prévoit
  (décision de la session principale).
- **Q2 — Végétarien** (utilisateur) : une recette est végétarienne si elle a la catégorie
  `Végétarien`, **ou** l'un des tags « végétarien », « vegan » ou « végétalien ». La casse et
  les accents sont ignorés.
- **Q3 — Compteur** : compte par critère, de 0 à 3 (décision de la session principale).
- **Q4 — Vue** (utilisateur) : dès qu'un critère du panneau est actif, l'accueil passe en grille
  de résultats. Avec le profil seul, l'accueil garde ses carrousels, filtrés.
- **Q5 — Réinitialiser** : comportement du plan (décision de la session principale).
  - Le bouton « Réinitialiser les filtres » de l'état vide efface les critères, l'onglet et la
    recherche, mais garde le profil. Il n'apparaît que si un critère est actif.
  - Le bouton « Réinitialiser » du panneau n'efface que les critères.
- **Q6 — Portée** (utilisateur) : le profil et les critères filtrent seulement le catalogue
  (accueil, onglets, recherche, Ma Liste). `/compte/favoris` et les recettes similaires de la
  fiche détail ne sont pas filtrés.

### Questions ouvertes (tranchées ci-dessus)

- **Q1 — Annonce du compte** : une région `status` propre au catalogue (choix du plan,
  ADR-0013), ou une réutilisation de la région polie des notifications ? La réutilisation
  demanderait une annonce sans toast dans `notice-stack.ts`, et le compte et les notices
  s'écraseraient.
- **Q2 — Végétarien** : la règle est la catégorie `Végétarien` **ou** le tag « végétarien »
  (casse et accents ignorés). Faut-il inclure les tags `vegan`/`végétalien` ?
- **Q3 — Compteur** : le plan compte par critère (0 à 3). Faut-il plutôt compter par valeur
  cochée (« facile,moyen » = 2) ?
- **Q4 — Critères et vue** : avec un critère de panneau actif, l'accueil passe en **grille de
  résultats**, avec un compte et un état vide, et non en carrousels filtrés. Le profil seul
  garde les carrousels.
- **Q5 — « Réinitialiser les filtres »** :
  - Le bouton de l'état vide et le bouton de l'en-tête des résultats effacent critères,
    onglet et recherche, mais pas le profil.
  - Dans l'état vide, le bouton n'apparaît que si un critère est actif (CA7 pour la recherche
    seule).
  - Le « Réinitialiser » du panneau n'efface que les critères (CA3).
- **Q6 — Hors filtre** : les favoris de `/compte/favoris` et les « recettes similaires » de la
  fiche détail ne sont **pas** filtrés par le profil.

## Plan de test

### Tranche 1 — le profil filtre tout le catalogue

**Domaine pur** — `src/app/features/recipes/domain/catalog-filter.spec.ts` (carve-out « domaine pur », 26 tests) :

- `totalMinutes` additionne la préparation et la cuisson : 12 + 9 → `21`.
- `NO_CRITERIA` ne pose aucune contrainte : `toEqual` sur `{ maxTotalMinutes: null, difficulties: { Facile: false, Moyen: false, Difficile: false }, vegetarianOnly: false }`.
- `PROFILE_FILTERS['chef-family']` vaut `null` (le profil ne filtre pas).
- `catalogPredicate(profil, NO_CRITERIA)` : un cas par profil, sur 5 recettes (ids exacts, ordre conservé). Chef de Famille garde tout. Atelier Sucré garde `tatin` et `mousse` ; il exclut une recette « Tendances » qui porte le tag « Desserts & Douceurs », car c'est la catégorie qui compte. Cuisine Express garde `mousse` (20 min) et `pates-20`, et exclut `pates-21` (21 min) même s'il est de catégorie Express. Les Petits Chefs garde `mousse` et `pates-21` (Facile).
- Bornes de Cuisine Express : 20 + 0 et 10 + 10 sont gardées ; 0 + 21 et 11 + 10 sont exclues.
- Les Petits Chefs : `Facile` est gardée, `Moyen` et `Difficile` sont exclues.
- `matchesTab(tab, favoriteIds)` : « Tous » garde tout, « Ma Liste » garde les favoris seuls, un onglet de catégorie garde l'égalité de catégorie, et un onglet sans recette rend `[]`.
- `matchesSearch(query)` : une requête vide ou faite d'espaces garde tout. La requête est insensible à la casse et aux espaces autour. Elle porte sur le titre, le synopsis, la catégorie, un tag et un ingrédient. Une requête qui ne correspond à aucun champ rend `false`.

**Facade** — `src/app/features/recipes/catalog.facade.spec.ts` (35 tests ; `provideRouter([])`, HTTP via `HttpTestingController`, favoris invités et profil seedés en `localStorage` avant l'injection) :

- Assertions **migrées** depuis `recipe.service.spec.ts`, à l'identique (mêmes données, mêmes matchers). Seule la cible change : `service.X` devient `facade.Y`.
  - « devrait calculer le hero recipe » : `heroRecipe()` n'est pas `null` sur le catalogue de démonstration.
  - « devrait filtrer les recettes par recherche textuelle » : `results()` après `setSearchQuery('Burger')`. Il est non vide, et chaque recette contient « burger » dans le titre ou le synopsis.
  - « met en avant $cas » (4 lignes `it.each`) et « ne met rien en avant quand le catalogue est vide » : `heroRecipe()?.id`, puis `null`.
  - « Ma Liste », ajout et retrait : `results()` sur l'onglet « Ma Liste » vaut `['curry', 'tatin']`, puis `['curry']`.
- Top 10 de base (**nouveau** : `top10Recipes` n'avait aucune assertion dans `recipe.service.spec.ts`). Sur 12 recettes, la liste est classée par affinité décroissante et bornée à dix : `[71 … 62]`.
- Un cas par profil, sur le fixture partagé `testing/profile-catalogue.ts`, avec les favoris `mousse`, `curry` et `boeuf`. On vérifie `visibleRecipes`, `heroRecipe`, `top10`, `favorites` avec `results` sur « Ma Liste », la recherche « maison » et l'onglet « Desserts & Douceurs ». Ids exacts :

  | Profil           | visible       | bannière | Top 10                                     | Ma Liste             | « maison »           | onglet Desserts |
  | ---------------- | ------------- | -------- | ------------------------------------------ | -------------------- | -------------------- | --------------- |
  | Chef de Famille  | les 6         | `boeuf`  | burger, boeuf, cacio, tatin, curry, mousse | mousse, boeuf, curry | burger, tatin, curry | tatin, mousse   |
  | Atelier Sucré    | tatin, mousse | `tatin`  | tatin, mousse                              | mousse               | tatin                | tatin, mousse   |
  | Cuisine Express  | cacio, mousse | `cacio`  | cacio, mousse                              | mousse               | —                    | mousse          |
  | Les Petits Chefs | cacio, curry  | `cacio`  | cacio, curry                               | curry                | curry                | —               |

- Réactivité : on passe de Chef de Famille à Atelier Sucré par `ProfileService.selectProfile`. `visibleRecipes` passe alors de 6 recettes à `['tatin', 'mousse']`, et la bannière passe à `tatin`.

**Page** — `src/app/features/recipes/ui/catalog-page.spec.ts`, nouveau `describe('CatalogPage — profil actif')` (2 tests). Le profil et les favoris sont seedés avant `render`. L'assertion `toEqual` porte sur `{ hero: h1, rows: [titre de rangée, titres h3 des cartes] }` :

- Atelier Sucré : la bannière montre « Tarte Tatin ». Seules 4 rangées apparaissent, avec des desserts uniquement : Top 10 (Tatin, Mousse), Express (Mousse), Ma Liste (Mousse), Desserts (Tatin, Mousse). Les rangées Tendances, Terroir et Végétarien n'apparaissent pas.
- Chef de Famille (CA7) : la bannière et les 7 rangées sont épinglées à leur rendu actuel. Ce test est **vert à dessein** : c'est la garde de non-régression.

**Profil** — `src/app/core/services/profile.service.spec.ts` (2 tests) :

- Un id inconnu en stockage (`{ id: 'pirate' }`) retombe sur `DEFAULT_PROFILE`, nommé « Chef de Famille ». Le comportement existe déjà ; le RED vient de l'export `DEFAULT_PROFILE` absent.
- `profiles.map(p => p.id)` est typé `readonly ProfileId[]` et vaut les 4 ids. Ce RED est un RED de typecheck : avec `profiles: readonly UserProfile[]`, la sonde a rendu `TS2322 string[] → ProfileId[]`.

**Migration de contrat** (`recipe.service.spec.ts` → `catalog.facade.spec.ts`) :

- `recipe.service.spec.ts` passe de 72 à 65 `expect(`. Ses 7 assertions sur `heroRecipe` et `filteredRecipes` sont déplacées, pas copiées. Elles comptent 3 `expect` pour `heroRecipe` (6 exécutions avec l'`it.each`) et 4 pour `filteredRecipes`. Aucune ne portait sur `top10Recipes`.
- Les 7 assertions se retrouvent à l'identique dans `catalog.facade.spec.ts`.
- Dans les deux tests « Ma Liste », restés dans `RecipeService`, l'assertion `favoriteRecipes` reste. Seul le `setActiveCategory('Ma Liste')`, qui ne servait qu'à `filteredRecipes`, est retiré : ce n'est qu'une construction d'entrée.
- La fixture `risottoSansBanniere`, devenue inutilisée, est retirée, et le `describe` est renommé « RecipeService — « Ma Liste » ».

**Sweeps** :

- Symboles retirés (`heroRecipe`, `top10Recipes`, `filteredRecipes`) : `grep` sur `src` et `server`. Le seul consommateur restant est `catalog-page.ts`, du code applicatif.
- État seedé du profil (`recetteflix_active_profile_v1`, `selectProfile`) : aucune autre suite ne seede un profil filtrant. `local-favorites.storage.spec.ts` seede la clé comme témoin, sans monter le catalogue : la suite n'est pas impactée.

**Preuve RED** :

- RED confirmé via la commande test du profil le 2026-11-10 23:52, après `pnpm run ng cache clean`.
- `pnpm run typecheck` et `pnpm run test` échouent tous deux, uniquement sur des modules absents attendus au GREEN : `TS2307` (`./catalog.facade`, `./catalog-filter`), `TS2305`/`TS2724` (`ProfileId`, `DEFAULT_PROFILE`), et leurs cascades `TS18046`/`TS7006`.
- `pnpm run lint` échoue de même, avec 60 erreurs `no-unsafe-*` en cascade. Sous sonde, il est vert sur les 6 fichiers touchés. `format:check` est vert.
- La sonde jetable a installé des stubs typés : un domaine neutre et une facade qui délègue au `RecipeService` actuel. Ils ont ensuite été retirés fichier par fichier. Résultat de la sonde : **33 failed / 1349 total**, soit 3 fichiers en échec et 58 fichiers verts.
- Les 33 échecs sont tous des `AssertionError`, sans aucune erreur de harnais. Toutes les assertions migrées passent sur le comportement actuel, et les suites existantes restent vertes.

Scaffold dû au GREEN :

- `src/app/features/recipes/domain/catalog-filter.ts` : `NO_CRITERIA`, `PROFILE_FILTERS`, `totalMinutes`, `catalogPredicate`, `matchesTab(tab, favoriteIds)` (prédicat), `matchesSearch(query)` (prédicat).
- `src/app/features/recipes/catalog.facade.ts` : `CatalogFacade` avec `visibleRecipes`, `heroRecipe`, `top10`, `favorites` et `results`.
- `src/app/core/models/profile.model.ts` : `ProfileId`, `KnownProfile` et `DEFAULT_PROFILE`.
- `ProfileService.profiles: readonly KnownProfile[]`.

### Tranche 2 — la pastille, l'état vide et l'annonce

**Domaine pur** — `src/app/features/recipes/domain/catalog-view.spec.ts` (carve-out « domaine pur », 18 tests). Le plan laissait les signatures ouvertes (`catalogView(…)`, `resultsAnnouncement(…)`) ; le RED les fixe en objets nommés :
`catalogView({ catalogue: 'loading' | 'unavailable' | 'empty' | 'ready', refined, visibleCount }): CatalogView` et
`resultsAnnouncement({ view: CatalogView, filtering, resultCount, visibleCount }): string`.

- `foundLabel(n)` (4 lignes `it.each`) : 0 → « 0 recette trouvée », 1 → « 1 recette trouvée », 2 → « 2 recettes trouvées », 17 → « 17 recettes trouvées ».
- `catalogView` (7 lignes, `toEqual({ kind })`) : précédence `unavailable` (même affiné) → `results` si affiné (pendant le chargement et sur catalogue vide) → `loading` → `empty-catalogue` → `results` si `visibleCount` vaut 0 → `home`.
- `resultsAnnouncement` (7 lignes, `toBe`) : vue `results` filtrée → `foundLabel(resultCount)` ; vue `home` filtrée → `foundLabel(visibleCount)` ; zéro → « 0 recette trouvée » ; `home` sans filtre → `''` ; `loading`, `unavailable`, `empty-catalogue` → `''` même filtrés.

**Page** — `src/app/features/recipes/ui/catalog-page.spec.ts`, nouveau `describe('CatalogPage — pastille du profil, état vide et annonce')` (10 tests, harnais `openCatalog` existant, profil seedé avant `render`). Fixture : `PROFILE_CATALOGUE`, ou `[BURGER, CACIO, BOEUF]` (aucun dessert) pour « le profil exclut tout ».

- Pastille sur l'accueil (Atelier Sucré) : texte « Profil : Atelier Sucré », un seul bouton « Retirer le filtre du profil Atelier Sucré », placé avant le h1 « Tarte Tatin » dans le DOM.
- Clic sur la pastille : `activeProfile().id` vaut `chef-family`, le stockage aussi (`storedProfileId()`), plus aucun bouton « Retirer le filtre du profil… », h1 « Smash burger », et les titres de cartes forment l'ensemble des 6 recettes.
- Vue résultats (Atelier Sucré + recherche « maison ») : h1 « Résultats pour « maison » », bouton de la pastille avant ce h1.
- Le profil exclut tout : h1 exactement `['Toutes les recettes']`, `<p>` « 0 recette trouvée », h2 « Aucune recette ne correspond à votre recherche », 2 boutons « Retirer le filtre du profil Atelier Sucré » (pastille + état vide), lien « + Enregistrer cette recette » vers `/recettes/nouvelle`.
- Clic sur le bouton de l'état vide : stockage `chef-family`, h1 « Smash burger » (accueil), plus aucun bouton du profil.
- Accueil sans filtre : régions `status` de la page exactement `['']`.
- Même région au fil des changements : `['']` → (Atelier Sucré) `['2 recettes trouvées']` → (recherche « maison ») `['1 recette trouvée']`, et un seul élément sur les trois relevés (`Set` de taille 1) — la région préexiste au changement.
- Recherche seule (Chef de Famille, « maison ») : `['3 recettes trouvées']`, puis `['']` une fois la recherche effacée.
- axe (WCAG 2.2 AA, `color-contrast` coupée sous jsdom) : zéro violation avec la pastille sur l'accueil, et avec l'état vide du profil (2 lignes `it.each`). **Verts à ce stade** : garde a11y qui ne mord qu'une fois la pastille et l'état vide rendus.
- Inchangé et vert : « propose d'enregistrer une recette par un lien vers la fenêtre d'ajout » (état vide d'une recherche seule).

**Shell** — `src/app/app.spec.ts`, `describe('App — régions live partagées')` (2 tests ajoutés) :

- Sur `/`, les régions `status` hors de `app-toast-stack` sont exactement une, contenue dans `main`, de texte `''`.
- Recherche du titre servi puis notice info : région du catalogue `['1 recette trouvée']`, région polie de la pile `['Information : Recette enregistrée.']` — aucune ne recouvre l'autre.

**Changement de contrat explicite** (`app.spec.ts`, « régions live partagées », conforme au point 3 de l'ADR du catalogue) : les 4 tests existants lisaient les régions sur toute la racine (`liveRegions(root)`, 6 sites) ; ils lisent désormais `toastRegions(root)`, déjà utilisé par le `describe` voisin. Raison : la page catalogue ajoute sa propre région `status` sur `/`, que l'invariant « deux régions de notification » ne vise pas. Aucune valeur attendue ni assertion n'a bougé : 18 `expect(` dans le `describe` avant, les mêmes 18 après, plus 4 dans les 2 tests ajoutés (22). Le resserrement est compensé par le test qui épingle la région du catalogue (exactement une, dans `main`, vide).

**Builder étendu** : `testing/profile-catalogue.ts` gagne `storedProfileId()` (lecture du stockage `unknown`, sans cast).

**Sweeps** :

- Libellés touchés (« recette(s) trouvée(s) », « Réinitialiser les filtres », « Retirer le filtre », « Toutes les recettes », « Profil : ») : `grep` sur `src` et `server`. Seuls hits de test hors scope : « Aucune recette trouvée sur cette page. » (message d'import, sans rapport).
- Régions `status` comptées : `grep` de `ByRole('status')`, `[role="status"]`, `aria-live` sur tous les `*.spec.ts`. Seules `app.spec.ts` et `catalog-page.spec.ts` montent le catalogue ; `avatar-section` et `profile-info-page` montent l'app hors `/` et utilisent `toContain` ; `catalog-page` « montre seulement le chargement » cherche la région du squelette par `closest`, insensible à une région de plus.
- État seedé du profil : seule la tranche 1 (`catalog-page`, `catalog.facade`) seede un profil filtrant ; la pastille et la région n'y ajoutent ni titre h1/h2/h3 ni rangée, `shownCatalogue` reste inchangé.

**Preuve RED** :

- RED confirmé via la commande test du profil le 2026-11-11 00:09, après `pnpm run ng cache clean`.
- `pnpm run typecheck` échoue sur un seul diagnostic attendu au GREEN : `TS2307` `./catalog-view` (`catalog-view.spec.ts`). `pnpm run test` échoue au build sur ce même `TS2307`. `pnpm run lint` : 11 erreurs `no-unsafe-*`, toutes dans `catalog-view.spec.ts`, en cascade du module absent ; sous sonde, lint vert sur les 4 fichiers touchés. `format:check` est vert.
- Sonde jetable : un `catalog-view.ts` typé et neutre (`foundLabel` → nombre seul, `catalogView` → `results` si affiné sinon `home`, `resultsAnnouncement` → `'x'` si filtré), retiré ensuite. Résultat : **24 failed / 1379 total**, 3 fichiers en échec, 59 verts.
- Nature : 20 `AssertionError` et 4 `TestingLibraryElementError` (pastille ou bouton « Retirer le filtre du profil Atelier Sucré » introuvable) — aucune erreur de harnais. Les 6 nouveaux tests verts sous sonde : 2 axe (garde), 4 lignes du domaine que la sonde neutre satisfait par hasard. Toutes les suites existantes, dont les 4 tests adaptés et « + Enregistrer cette recette », restent vertes.

Adaptation mécanique : `src/app/app.spec.ts` — 6 sites `liveRegions(root)` repointés sur `toastRegions(root)`, aucune valeur attendue modifiée.

Corrections de tests relevées au GREEN (1376/1379 → 1379/1379, aucun fichier applicatif touché) :

- `catalog-page.spec.ts`, « le profil exclut tout » : la région annonce le même `foundLabel` que le `<p>` visible, d'où deux nœuds « 0 recette trouvée ». Le `<p>` visible est visé hors `role="status"` (`toEqual(['P'])`), et la région est vérifiée à part (`['0 recette trouvée']`). 5 → 6 `expect(`, rien de relâché.
- `catalog-page.spec.ts`, « même région au changement » : le test lisait le texte du même nœud en fin de test, donc trois fois le dernier. Le texte est désormais relevé à chaque étape ; l'identité reste prouvée par le `Set` de taille 1. 2 → 2 `expect(`, mêmes valeurs attendues.
- `security-page.spec.ts`, « déconnecte, ramène à l'accueil et annonce la suppression » : trou du sweep. Le test finit sur `/` et lisait `getByRole('status')` sur toute l'app. La requête est restreinte à la pile par `toastStackOf(root)` (nouvelle doublure partagée `core/notifications/testing/toast-stack.ts`). 2 → 2 `expect(`, même valeur attendue.
- Sweep refait : tous les `*.spec.ts` qui montent l'app routée et lisent `ByRole('status')`. Dans `app.spec.ts`, les lectures sur `/` passent déjà par `toastRegions` ou visent la région du catalogue. Dans `security-page.spec.ts`, seul le test ci-dessus finit sur `/` ; les autres lisent la région depuis `/compte/securite`. `avatar-section` et `profile-info-page` restent hors de `/` et utilisent `toContain`. `sign-in-page` et `reset-password-page` ne montent pas l'app routée.

Scaffold dû au GREEN :

- `src/app/features/recipes/domain/catalog-view.ts` : `CatalogView`, `foundLabel`, `catalogView`, `resultsAnnouncement` (signatures ci-dessus).
- `src/app/features/recipes/ui/profile-filter-chip.ts`, `catalog-results.ts`, `no-matching-recipes.ts` ; `<p role="status" class="sr-only">` persistant dans `CatalogPage`.

### Tranche 3 — des critères lus depuis l'URL

Le plan laissait quatre points ouverts ; le RED les fixe :

- `matchesCriteria(criteria)` rend un prédicat, sur le modèle de `matchesTab` et `matchesSearch`.
- `isCatalogueUrl(url: string)` prend une chaîne, car le domaine pur n'importe pas `@angular/*` ; la facade sérialise sa base (`UrlTree`).
- `serializeCatalogQuery` rend un objet de chaînes ne portant que les clés présentes.
- La casse est stricte : `difficulte=Facile` ou `FACILE` est ignoré, comme `temps=' 30 '`. Seuls les jetons de `DIFFICULTY_SLUGS` comptent.

Données de test : nouveau fixture partagé `testing/catalog-criteria.ts`. Il contient le builder `someCriteria({ maxTotalMinutes?, difficulties?: RecipeDifficulty[], vegetarianOnly? })` et `CRITERIA_CATALOGUE`, cinq recettes construites par `aRecipe` :

| Recette   | Catégorie  | Temps | Difficulté | Végétarienne          |
| --------- | ---------- | ----- | ---------- | --------------------- |
| `salade`  | Végétarien | 10    | Facile     | oui, par la catégorie |
| `pepe`    | Express    | 15    | Moyen      | oui, par le tag       |
| `gratin`  | —          | 60    | Moyen      | oui, par le tag       |
| `souffle` | —          | 30    | Difficile  | oui, par le tag       |
| `smash`   | —          | 25    | Facile     | non                   |

Il fournit aussi `ALL_THREE_CRITERIA_URL = '/?temps=30&difficulte=facile,moyen&vegetarien=1'`.

**Codec** — `src/app/features/recipes/domain/catalog-query.spec.ts` (carve-out « domaine pur », 139 tests) :

- `parseCatalogQuery` :
  - `null`, `undefined`, une chaîne, un nombre, un tableau ou `{}` donnent `NO_CRITERIA` (6 cas).
  - `temps` vaut 15, 30, 45 ou 60 (4 cas).
  - `temps` est ignoré pour `25`, `0`, `''`, `rapide`, `' 30 '` et un tableau `['15','30']` (6 cas).
  - `difficulte` (9 cas) : `facile`, `moyen`, `difficile`, `facile,moyen`, et `difficile,facile`, qui donne Facile et Difficile. S'y ajoutent les trois difficultés, `facile,zz` (Facile), le doublon `facile,facile` (Facile) et `moyen,,` (Moyen).
  - `difficulte` est ignoré pour `zz`, `''`, `,,`, `Facile`, `FACILE,MOYEN` et un tableau (6 cas).
  - `vegetarien=1` donne `true`. `0`, `true`, `oui`, `''` et `['1','1']` sont ignorés.
  - Les trois critères se lisent ensemble.
  - Une clé invalide n'invalide pas les autres (3 cas).
  - `token`, `returnUrl` et `tri` sont ignorés, et `temps` est gardé.
- `DIFFICULTY_SLUGS` est épinglé (`toEqual`).
- `serializeCatalogQuery` :
  - `NO_CRITERIA` donne `{}`.
  - Les trois critères donnent `{ temps: '30', difficulte: 'facile,moyen', vegetarien: '1' }`.
  - L'ordre suit Facile, Moyen, Difficile : `[Difficile, Facile]` donne `facile,difficile`.
  - Les clés absentes sont omises (3 cas).
  - Aller-retour `parse(serialize(c))` égal à `c`, en `it.each` sur 80 cas : 5 temps (dont `null`) × 8 combinaisons de difficultés × végétarien vrai ou faux.
  - Aucune valeur vide n'est produite sur ces 80 cas.
- `isCatalogueUrl` (9 cas) :
  - vrai pour `/`, `/?temps=30`, `/?…#haut` et `/#haut` ;
  - faux pour `/compte`, `/compte?temps=30`, `/recettes/nouvelle`, `/reinitialiser-mot-de-passe?token=…` et `/connexion#/`.

**Prédicats** — `src/app/features/recipes/domain/catalog-filter.spec.ts` (42 tests ajoutés) :

- `isVegetarian` (16 cas) :
  - vrai pour la catégorie `Végétarien` sans tag ;
  - vrai, hors de cette catégorie, pour les tags `Végétarien`, `végétarien`, `VÉGÉTARIEN`, `vegetarien`, `végétarien` en NFD, `vegan`, `Vegan`, `VEGAN`, `végétalien`, `Végétalien` et `VEGETALIEN` ;
  - faux sans tag, avec des tags sans rapport, avec `non végétarien` (tag exact, pas une sous-chaîne) et avec `Végé`.
- `matchesCriteria` (16 cas) :
  - Un cas par critère, sur 4 recettes : `NO_CRITERIA` garde tout ; 30 min ; Facile ; Moyen et Difficile ; les trois difficultés ; végétarien (catégorie ou tag `Vegan`).
  - Deux combinaisons : 45 min avec Moyen, puis 15 min avec Facile et végétarien.
  - Bornes de temps : pour chaque limite (15, 30, 45 et 60), la limite elle-même est gardée et la limite + 1 est exclue.
- `catalogPredicate`, profil et critères :
  - Les Petits Chefs avec 15 min ne garde que `cacio` ;
  - Chef de Famille avec végétarien ne garde que `salade`.
- `activeCriteriaCount` (8 cas, `toBe`) :
  - 0 sans critère ;
  - 1 pour le temps seul, une difficulté, **deux difficultés** ou végétarien seul ;
  - 2 pour le temps et deux difficultés, ou pour une difficulté et végétarien ;
  - 3 pour les trois critères.

**Facade** — `src/app/features/recipes/catalog.facade.spec.ts`, `describe('CatalogFacade — critères lus depuis l'adresse')` (8 tests) :

- Le harnais `startFacade` est inchangé. La navigation passe par le vrai routeur (`provideRouter([])` puis `navigateByUrl`).
- Avant toute navigation, `criteria()` vaut `NO_CRITERIA`, le compte vaut 0 et toutes les recettes sont visibles.
- `ALL_THREE_CRITERIA_URL` :
  - `criteria()` vaut `someCriteria(30, [Facile, Moyen], true)` et le compte vaut 3 ;
  - `visibleRecipes` et `results` valent `['salade', 'pepe']`.
- `/?temps=25&difficulte=zz` donne `NO_CRITERIA`, `refined()` vaut `false` et le catalogue est entier.
- Le filtre suit chaque navigation :
  - `/?vegetarien=1` donne `[salade, pepe, gratin, souffle]` avec un compte de 1 ;
  - `/?temps=15` donne `[salade, pepe]` avec un compte de 1 ;
  - `/` donne `NO_CRITERIA` et le catalogue entier.
- Un critère seul affine la vue : avec `/?difficulte=difficile`, `refined()` vaut `true` et `results` vaut `['souffle']`.
- **ET sur les quatre filtres** : profil Atelier Sucré, `/?temps=30&difficulte=facile&vegetarien=1`, onglet « Ma Liste » et recherche « chocolat ». Le fixture compte 7 recettes, et chacune des 6 recettes exclues ne rate qu'**un seul** filtre. On obtient `visibleRecipes` = `[fondant, hors-liste, sans-mot]` et `results` = `['fondant']`.
- `resetFilters()`, depuis Les Petits Chefs sur `/?temps=15&difficulte=difficile`, avec l'onglet Végétarien et la recherche « lentilles » :
  - `router.url` vaut `'/'` et les critères valent `NO_CRITERIA` ;
  - l'onglet revient à « Tous » et la recherche à `''` ;
  - le profil reste `kids` en mémoire et en stockage ;
  - les recettes visibles sont `['salade', 'smash']`.
- **Sécurité** : sur `/?vegetarien=1&token=jeton-7f3a9c&returnUrl=%2Fcompte`, `criteria()` ne retient que le végétarien. Après `resetFilters()`, `router.url` vaut exactement `'/'`.

**Page** — `src/app/features/recipes/ui/catalog-page.spec.ts`, `describe('CatalogPage — critères de l'adresse')` (8 tests). Le harnais `openCatalogAt(url)` monte la page, navigue, puis répond à la session et à la liste. Le profil est seedé avant `render`.

- **Q4, grille** : `ALL_THREE_CRITERIA_URL` donne :
  - le h1 `['Toutes les recettes']`, et aucun h2 (pas de carrousel) ;
  - les cartes `['Salade de lentilles', 'Spaghetti cacio e pepe']` ;
  - la région de statut `['2 recettes trouvées']`.
- Les Petits Chefs avec `/?vegetarien=1` : la pastille « Profil : Les Petits Chefs » reste, avec le h1 « Toutes les recettes » et la carte `['Salade de lentilles']`.
- Critères invalides : l'accueil reste (h1 `Salade de lentilles`), avec les 5 cartes et une région vide.
- L'état vide avec un critère (`/?temps=15&difficulte=difficile`) contient exactement les boutons `['Réinitialiser les filtres']`.
- L'état vide d'une recherche seule ne contient aucun bouton (`[]`).
- L'état vide d'un profil qui exclut tout ne contient que `['Retirer le filtre du profil Atelier Sucré']`.
- **Clic sur « Réinitialiser les filtres » de l'état vide**, avec Les Petits Chefs, des critères, l'onglet et la recherche :
  - `router.url` vaut `'/'`, l'onglet « Tous » et la recherche `''` ;
  - le profil `kids` reste en stockage et la pastille reste affichée ;
  - l'accueil revient, avec le h1 « Salade de lentilles ».
- **Clic sur « ✕ Réinitialiser les filtres » de l'en-tête** (`/?vegetarien=1` et la recherche « gratin ») : `router.url` vaut `'/'`, et l'accueil revient avec le h1 « Salade de lentilles ».
- Le T1 « Atelier Sucré » (rangées de carrousels avec le profil seul) couvre déjà « le profil seul garde ses carrousels » (Q4) ; il n'est pas dupliqué.

**Shell routé** — `src/app/app.spec.ts`, `describe('App — critères du catalogue portés par l'adresse')` (4 tests, `startAppAt(url, null, CRITERIA_CATALOGUE)`) :

- `ALL_THREE_CRITERIA_URL` donne, dans `main`, le h1 `['Toutes les recettes']` et les h3 `['Salade de lentilles', 'Spaghetti cacio e pepe']`.
- `/?temps=25&difficulte=zz` donne le catalogue non filtré : le h1 « Salade de lentilles » et les 5 titres.
- `browserStorageSnapshot()` ne contient ni `temps`, ni `difficulte`, ni `vegetarien`, ni `maxTotalMinutes`, ni `difficulties`, ni `vegetarianOnly`. C'est un invariant de CA5, pas de l'archéologie.
- **Sécurité** : on démarre sur `/reinitialiser-mot-de-passe?token=jeton-7f3a9c`, puis on appelle `resetFilters()`. `router.url` vaut exactement `'/'` : le jeton n'est pas recopié.

**Gardes vertes à dessein** (7 tests, qui ne mordent qu'après le GREEN) :

- facade : avant la première navigation, et critères invalides ;
- page : critères invalides, état vide d'une recherche seule, et état vide d'un profil qui exclut tout ;
- app : critères invalides, et stockage.

**Adaptations des suites existantes : aucune.** Aucun fichier existant n'a d'assertion modifiée. Les 4 suites touchées ne reçoivent que des `describe` ajoutés en fin de fichier et des imports. Le nombre d'`expect(` préexistants est inchangé.

**Sweeps** :

- Libellés et symboles (`Réinitialiser les filtres`, `temps=`, `difficulte`, `vegetarien`, `refined`, `CatalogFacade`) : `grep` sur tous les `*.spec.ts` de `src` et `server`. Aucune suite existante ne clique le bouton d'en-tête et n'interroge l'état vide avec des critères. `catalog-view.spec.ts` reçoit `refined` en booléen et n'est pas impacté.
- État seedé sémantiquement changé (la query de `/`) : seul `sign-in-welcome.spec.ts` navigue vers `/?…`, avec `tri` et `connexion`, qui ne sont pas des clés de critère. La sonde réaliste le confirme vert.
- Sous la **sonde réaliste**, une implémentation jetable complète de la tranche (domaine, codec Zod, facade sur `lastSuccessfulNavigation`, `resetFilters`, boutons) donne **1580 passed / 1580 total**. Les oracles ne se contredisent donc pas et sont atteignables ensemble.
- Mutant `queryParamsHandling: 'merge'` injecté dans la sonde : 3 tests le tuent (les 2 tests de sécurité et `resetFilters`).

**Preuve RED** :

- RED confirmé via la commande test du profil le 2026-11-11 00:38, après `pnpm run ng cache clean`.
- `pnpm run typecheck` échoue uniquement sur des symboles attendus au GREEN :
  - `tsconfig.app.json` : `TS2459` `CatalogCriteria`/`TimeLimit` non exportés (`testing/catalog-criteria.ts`, compilé aussi par l'app) ;
  - `tsconfig.spec.json` : 19 diagnostics, `TS2307` `./catalog-query`, `TS2305` (`isVegetarian`, `matchesCriteria`, `activeCriteriaCount`), `TS2339` (`criteria`, `activeCriteriaCount`, `resetFilters` sur `CatalogFacade`) et les mêmes `TS2459` ;
  - `tsconfig.server.json` est vert.
- `pnpm run test` échoue au build sur ces mêmes diagnostics.
- `pnpm run lint` : 66 erreurs `no-unsafe-*` et `no-redundant-type-constituents`, toutes en cascade des types absents, dans les 5 fichiers touchés. Sous sonde, le lint est vert sur ces fichiers.
- `format:check` est vert.
- Sonde neutre typée, retirée ensuite fichier par fichier :
  - stubs : `isVegetarian` → `false`, `matchesCriteria` → tout garder, `activeCriteriaCount` → 0, `parseCatalogQuery` → `NO_CRITERIA`, `serializeCatalogQuery` → `{}`, `DIFFICULTY_SLUGS` vide, `isCatalogueUrl` → `false` ;
  - facade : `criteria` vaut `NO_CRITERIA`, et `resetFilters` remet seulement l'onglet et la recherche.
  - Résultat : **152 failed / 1580 total**, 5 fichiers en échec et 58 verts.
- Nature des échecs : uniquement des `AssertionError`, sauf 1 `TestingLibraryElementError` (bouton « Réinitialiser les filtres » absent de l'état vide), sans aucune erreur de harnais.
- Les 49 nouveaux tests verts sous sonde sont les 7 gardes, plus 42 cas du domaine que la sonde neutre satisfait par construction (entrées ignorées → `NO_CRITERIA`, cas « faux », bornes gardées). Les 1379 tests existants restent verts.

Scaffold dû au GREEN :

- `src/app/features/recipes/domain/catalog-filter.ts` :
  - exporter `CatalogCriteria` et `TimeLimit` ;
  - `isVegetarian`, `matchesCriteria(criteria): RecipePredicate`, `activeCriteriaCount` ;
  - `catalogPredicate` applique les critères.
- `src/app/features/recipes/domain/catalog-query.ts` : `parseCatalogQuery(unknown)`, `serializeCatalogQuery`, `DIFFICULTY_SLUGS`, `isCatalogueUrl(url: string)`.
- `src/app/features/recipes/catalog.facade.ts` :
  - `criteria` (sur `lastSuccessfulNavigation`) et `activeCriteriaCount` ;
  - `refined` inclut les critères, et `visibleRecipes` applique `criteria()` ;
  - `resetFilters()` : critères, onglet et recherche, avec `navigate(['/'])` sans `queryParamsHandling`.
- `catalog-results.ts` : le bouton d'en-tête appelle `resetFilters`.
- `no-matching-recipes.ts` : bouton « Réinitialiser les filtres », rendu seulement si un critère est actif, et garder le h2 enfant direct du conteneur de l'état vide.

### Tranche 4 — le panneau « Filtres »

Le RED fixe deux points que le plan laissait ouverts :

- `updateCriteria(patch: CriteriaPatch)`, avec `CriteriaPatch = { maxTotalMinutes?: TimeLimit | null; difficulties?: Partial<Record<RecipeDifficulty, boolean>>; vegetarianOnly?: boolean }`. Les difficultés se fusionnent **une par une** sur la base de la commande. Avec `Partial<CatalogCriteria>`, le panneau devrait recalculer l'objet complet des difficultés depuis `criteria()`, qui n'est pas encore à jour au second clic rapproché : il en perdrait un.
- `resetFilters()` remplace aussi l'entrée d'historique sur le catalogue, ce qui ferme l'écart de la tranche 3.

Outillage : `provideLocationMocks()` (`SpyLocation.urlChanges` : `go` → `'/…'`, `replaceState` → `'replace: /…'`), `router.setUpLocationChangeListener()` pour que Retour navigue sous TestBed. La nouvelle doublure partagée `testing/history.ts` (`goBack`) attend le `NavigationEnd` du retour : le routeur traite le `popstate` dans un `setTimeout` que `whenStable` ne suit pas.

**Composant** — `src/app/features/recipes/ui/catalog-filters.spec.ts` (26 tests). Le harnais `openFiltersAt(url)` monte `CatalogFilters` seul, avec les routes `''`, `compte` et `reinitialiser-mot-de-passe`, puis navigue par le vrai routeur. `CRITERIA_CATALOGUE` est servi.

- Bouton :
  - fermé : `type="button"`, `aria-expanded="false"`, sans `aria-controls`, aucun `group` rendu ;
  - nom (7 lignes `it.each`, un seul bouton `/^Filtres/`) : `/` et `?temps=25&difficulte=zz` → « Filtres » ; `?temps=30`, `?difficulte=facile,moyen` (deux difficultés = 1 critère, Q3) et `?vegetarien=1` → « Filtres, 1 actif » ; `?temps=30&difficulte=facile,moyen` → « Filtres, 2 actifs » ; les trois critères → « Filtres, 3 actifs » ;
  - ouverture : `aria-expanded="true"`, `aria-controls` désigne l'élément qui contient le groupe « Temps total maximal », et le focus reste sur le bouton. Un second clic referme : `false`, plus d'`aria-controls`, plus de groupe ;
  - le nom suit les clics : « Filtres » → (30 min) « Filtres, 1 actif » → (Facile) « Filtres, 2 actifs » → (Moyen) « Filtres, 2 actifs ».
- Panneau :
  - contrôles nommés : radios du groupe « Temps total maximal » exactement `['Sans limite', '15 min', '30 min', '45 min', '60 min']`, partageant un même attribut `name` non vide ; cases du groupe « Difficulté » `['Facile', 'Moyen', 'Difficile']`, puis « Végétarien uniquement » ; un seul bouton, « Réinitialiser » ;
  - lecture de l'URL (3 lignes) : `/` → « Sans limite », aucune case ; les trois critères → « 30 min », Facile et Moyen, végétarien coché ; `?temps=60&difficulte=difficile` → « 60 min », Difficile ;
  - écriture, URL relevée après chaque clic : `/?temps=30` → `&difficulte=facile` → `facile,moyen` → `&vegetarien=1` → (Facile décochée) `difficulte=moyen` → (Sans limite) `/?difficulte=moyen&vegetarien=1` → `/?difficulte=moyen` ;
  - deux cases cochées dans la même tâche (`HTMLElement.click()`, sans attente) : `/?difficulte=facile,moyen` ;
  - aucun paramètre étranger (2 lignes) : depuis `/?vegetarien=1&token=…&returnUrl=…`, « 30 min » → `/?temps=30&vegetarien=1` ; depuis `/reinitialiser-mot-de-passe?token=…` → `/?temps=30` ;
  - depuis `/compte` : `urlChanges` vaut `['/?temps=30', 'replace: /?temps=30&difficulte=facile']`, puis Retour ramène à `/compte` ;
  - « Réinitialiser » (Les Petits Chefs, trois critères, onglet Végétarien, recherche « lentilles ») : `router.url` vaut `'/'`, le bouton redevient « Filtres », l'onglet et la recherche restent, et le profil `kids` reste en mémoire et en stockage ;
  - stockage : après trois choix (`/?temps=45&difficulte=difficile&vegetarien=1`), `browserStorageSnapshot()` ne contient aucune clé ni valeur de critère.
- Clavier :
  - Tab depuis le bouton : « Sans limite », Facile, Moyen, Difficile, « Végétarien uniquement », « Réinitialiser » (identité des éléments focalisés) ;
  - flèche bas sur « Sans limite » : le focus passe sur « 15 min » et l'URL vaut `/?temps=15` ;
  - Échap avec le focus dans le panneau : `aria-expanded="false"`, plus de groupe, focus sur le bouton, URL inchangée.
- axe (WCAG 2.2 AA, `color-contrast` coupée sous jsdom), sur les trois critères : zéro violation, panneau fermé et ouvert (2 lignes).

**Facade** — `src/app/features/recipes/catalog.facade.spec.ts`, `describe('CatalogFacade — critères écrits dans l’adresse')` (6 tests, `provideLocationMocks()` ajouté par un `beforeEach` avant `startFacade`) :

- `updateCriteria({ maxTotalMinutes: 30 })` sur `/?vegetarien=1&token=jeton-7f3a9c&returnUrl=%2Fcompte` : `router.url` vaut `'/?temps=30&vegetarien=1'`, et `criteria()` vaut `someCriteria({ maxTotalMinutes: 30, vegetarianOnly: true })`.
- Trois commandes enchaînées sans attente (Facile, Moyen, végétarien) : `/?difficulte=facile,moyen&vegetarien=1`.
- Retrait : sur `/?temps=30&difficulte=facile,moyen`, Facile à `false`, puis le temps à `null` → `['/?temps=30&difficulte=moyen', '/?difficulte=moyen']`.
- Historique sur `/` : `updateCriteria` ×2, `resetCriteria`, `updateCriteria`, `resetFilters` donnent exactement cinq `replace:` (`/?temps=30`, `/?temps=30&vegetarien=1`, `/`, `/?difficulte=difficile`, `/`).
- Depuis `/compte` (`resetConfig`) : `['/?temps=30', 'replace: /?temps=30&vegetarien=1']`, puis Retour ramène à `/compte`.
- `resetCriteria()` (Les Petits Chefs, trois critères, onglet Végétarien, recherche « lentilles ») : `router.url` vaut `'/'` et les critères `NO_CRITERIA` ; l'onglet, la recherche et le profil `kids` (mémoire et stockage) restent.

**Navbar** — `src/app/components/navbar/navbar.spec.ts`, `describe('NavbarComponent — panneau « Filtres »')` (5 tests) :

- Le bouton « Filtres » suit « Rechercher » et précède « Créer Recette » dans le DOM (`compareDocumentPosition`).
- Depuis `/compte`, « Filtres » puis « 30 min » mènent à `/?temps=30`.
- Gardes **vertes à dessein** (3) : sur `/?temps=30&vegetarien=1`, l'onglet « Tendances » et le logo gardent l'URL ; sur `/?difficulte=facile`, une recherche la garde aussi. Ces gardes protègent `showCatalogue` réécrit sur `isCatalogueUrl` : l'onglet, la recherche et le logo ne touchent pas la query (CA4).

**Shell routé** — `src/app/app.spec.ts`, `describe('App — critères du catalogue portés par l’adresse')` (1 test ajouté) : sur `ALL_THREE_CRITERIA_URL`, le panneau ouvert depuis « Filtres, 3 actifs » (`aria-expanded="true"`) ne produit aucune violation axe sur toute l'app. La garde axe « panneau fermé » sur `/` existe déjà (`App — shell routé`).

**Adaptations des suites existantes** :

- `catalog.facade.spec.ts` : le helper `arriveAt`, local au `describe` de la tranche 3, remonte au niveau du module pour être partagé avec le nouveau `describe`. Ce déplacement ne change ni corps ni appel. `expect(` : 45 avant, 45 dans les suites existantes après, plus 13 ajoutés (58).
- `navbar.spec.ts` : 30 `expect(` avant, mêmes 30 après, plus 4 ajoutés (34). Ajout d'un `describe` seulement.
- `app.spec.ts` : 127 `expect(` avant, mêmes 127 après, plus 2 ajoutés (129). Ajout d'un `it` en fin de `describe` seulement.
- Aucune valeur attendue ni assertion existante n'a bougé.

**Sweeps** :

- Symboles et libellés (`updateCriteria`, `resetCriteria`, `resetFilters`, `Filtres`, `Réinitialiser`, `replaceUrl`, `showCatalogue`) : `grep` sur les `*.spec.ts` de `src` et `server`. Aucune suite existante n'interroge un bouton « Filtres » ni l'historique des commandes. Le seul test qui appelle `resetFilters` hors catalogue (app, jeton) assert `router.url`, qui ne dépend pas de `replaceUrl`.
- Insertion dans la navbar : les suites qui montent la navbar ou l'app (`navbar`, `app`, `security-page`, `avatar-section`, `profile-info-page`) n'énumèrent pas tous les boutons du `banner`, et les tests axe de l'app couvrent le bouton fermé. Sous sonde réaliste, ils restent tous verts.
- Libellé « Réinitialiser » : les requêtes existantes visent « Réinitialiser les filtres » ou « ✕ Réinitialiser les filtres » en nom exact ; « Réinitialiser » du panneau ne les ambiguïse pas.

**Sonde réaliste** (jetable, retirée fichier par fichier) : facade avec `updateCriteria`/`resetCriteria`, base `currentNavigation()?.extractedUrl ?? lastSuccessfulNavigation()?.finalUrl`, `replaceUrl: isCatalogueUrl(base)` (aussi pour `resetFilters`), `CatalogFilters`, `CatalogFiltersPanel`, insertion dans la navbar et `showCatalogue` sur `isCatalogueUrl`. Résultat : **1618 passed / 1618 total** ; `typecheck`, `lint` et `format:check` verts. Les oracles sont donc atteignables ensemble. Mutants injectés dans la sonde, tous tués :

- `replaceUrl: false` → 3 tests (historique sur `/`, et Retour depuis `/compte` côté facade et côté composant) ;
- base prise sur `lastSuccessfulNavigation` seule → 2 tests (clics et commandes enchaînés) ;
- `queryParamsHandling: 'merge'` → 10 tests.

**Preuve RED** :

- RED confirmé via la commande test du profil le 2026-11-11 08:46, après `pnpm run ng cache clean`.
- `pnpm run typecheck` échoue uniquement sur des symboles attendus au GREEN : `TS2307` `./catalog-filters` (1), `TS2339` `updateCriteria` (11) et `resetCriteria` (2) sur `CatalogFacade`, tous dans `tsconfig.spec.json`. `tsconfig.app.json` et `tsconfig.server.json` sont verts.
- `pnpm run test` échoue au build sur ces mêmes diagnostics (`Could not resolve "./catalog-filters"`, `TS2339`).
- `pnpm run lint` : 14 erreurs (13 `no-unsafe-call`, 1 `no-unsafe-argument`), toutes en cascade des symboles absents, dans `catalog.facade.spec.ts` et `catalog-filters.spec.ts`. Sous sonde, le lint est vert.
- `format:check` est vert. Le motif d'archéologie du profil ne trouve rien dans les fichiers touchés.
- Sonde neutre typée, retirée ensuite : `CatalogFilters` réduit à `<button type="button">Filtres</button>`, et `updateCriteria`/`resetCriteria` vides. Résultat : **33 failed / 1618 total**, 4 fichiers en échec et 60 verts.
- Nature des 33 échecs : 16 `AssertionError`, 11 `TestingLibraryElementError` (contrôles du panneau ou bouton « Filtres » au nom compté introuvables) et 6 `Error: aucun panneau désigné par aria-controls`. Ce dernier est levé par le helper `panelOf` quand le bouton ne désigne aucun panneau : c'est le contrat `aria-controls`, pas une erreur de harnais. Aucune erreur de harnais, aucun délai dépassé.
- Les 5 nouveaux tests verts sous sonde neutre sont des gardes : le nom « Filtres » sur `/` et sur des critères invalides, et les 3 gardes de la navbar. Les 1580 tests existants restent verts.

Scaffold dû au GREEN :

- `src/app/features/recipes/catalog.facade.ts` : `CriteriaPatch` ; `updateCriteria(patch)`, avec fusion des difficultés une par une ; `resetCriteria()`. La base est `currentNavigation()?.extractedUrl ?? lastSuccessfulNavigation()?.finalUrl`, et la navigation `navigate(['/'], { queryParams: serializeCatalogQuery(next), replaceUrl: isCatalogueUrl(base) })`, sans `queryParamsHandling`. `resetFilters` passe par la même écriture.
- `src/app/features/recipes/ui/catalog-filters.ts` : `CatalogFilters` (export nommé, sélecteur `app-catalog-filters`) ; `src/app/features/recipes/ui/catalog-filters-panel.ts`.
- `src/app/components/navbar/navbar.ts` : `<app-catalog-filters />` entre la recherche et « Créer Recette » ; `showCatalogue` sur `isCatalogueUrl`.
- Icône `sliders` et `pnpm icons:build` : vérifiés par `icons:check`, sans test dédié.

### Tranche 4bis — corrective : revue de code, point 2

Origine : `## Review code`, point 2. `replaceUrl` est décidé sur la cible de la navigation en cours ; depuis `/compte`, deux changements enchaînés remplacent l'entrée de la page d'origine.

Contrat : `replaceUrl` se décide sur la page affichée, `lastSuccessfulNavigation()?.finalUrl` ; la base des critères reste `currentNavigation()?.extractedUrl ?? lastSuccessfulNavigation()?.finalUrl`.

**Facade** — `src/app/features/recipes/catalog.facade.spec.ts`, `describe('CatalogFacade — critères écrits dans l’adresse')`, 1 test ajouté :

- `Retour ramène encore à la page d’origine après deux changements enchaînés sans attendre` : routes `''` et `compte`, `setUpLocationChangeListener()`, arrivée sur `/compte`, puis `updateCriteria({ maxTotalMinutes: 30 })` et `updateCriteria({ vegetarianOnly: true })` dans la même tâche, un seul `whenStable`.
  - `urlChanges` depuis avant l'arrivée vaut `['/compte', '/?temps=30&vegetarien=1']` : la page d'origine, puis **une seule** entrée poussée pour le catalogue, sans `replace:`. La première navigation est annulée par la seconde avant d'avoir rien écrit : l'équivalent observable de « un `go` puis un `replace` » est donc un seul `go`.
  - `router.url` vaut `'/?temps=30&vegetarien=1'` : les deux critères, aucun clic perdu.
  - Après `goBack`, `router.url` vaut `'/compte'`.
- L'assertion d'historique précède `goBack` : sur le code actuel, le test échoue sur elle, sans attendre un `NavigationEnd` qui ne viendrait peut-être pas.

**Adaptations des suites existantes** : aucune. `expect(` existants inchangés ; 3 ajoutés.

**Sweep** : `replaceUrl`, `lastSuccessfulNavigation`, `currentNavigation`, `urlChanges` sur les `*.spec.ts`. Les tests d'historique existants (« remplace l'entrée d'historique du catalogue à chaque commande », « ajoute une seule entrée depuis une autre page, que Retour referme », et le test composant depuis `/compte`) attendent entre les commandes : la page affichée et la cible coïncident, leurs oracles ne bougent pas. Ils restent verts sous sonde.

**Sonde réaliste** (jetable, `catalog.facade.ts` restauré par `git checkout --`) : dans `writeCriteria`, `replaceUrl` calculé sur `this.router.lastSuccessfulNavigation()?.finalUrl` passé à `isCatalogueUrl`, la base de contenu inchangée. Résultat `pnpm run test` : **1619 passed / 1619 total**, 64 fichiers. L'oracle est donc atteignable sans casser les tests d'historique existants.

**Preuve RED** :

- RED confirmé via la commande test du profil le 2026-11-11 09:08, après `pnpm run ng cache clean` : **1 failed / 1619 total** (`pnpm run test`, 1 fichier en échec, 63 verts).
- Nature de l'échec : `AssertionError` sur `urlChanges` — attendu `'/?temps=30&vegetarien=1'`, reçu `'replace: /?temps=30&vegetarien=1'`. C'est le défaut décrit : l'entrée de `/compte` est remplacée. Aucune erreur de harnais, aucun délai dépassé.
- `pnpm run typecheck` vert ; `prettier --check` et `eslint` verts sur le fichier touché ; motif d'archéologie du profil : aucun résultat.
- `pnpm test:server` non relancé : aucun fichier serveur touché.

## Implémentation

### Tranche 1 — le profil filtre tout le catalogue

- `core/models/profile.model.ts` : `KnownProfile = (typeof DEFAULT_PROFILES)[number]`,
  `ProfileId = KnownProfile['id']`, `DEFAULT_PROFILE`. La forme `UserProfile` n'a plus de
  consommateur hors du fichier : elle n'est plus exportée et reste une `interface` (règle de lint
  `consistent-type-definitions` du dépôt), en champs `readonly`.
- `ProfileService` et `Navbar.selectProfile` passent sur `KnownProfile` ; la lecture du stockage
  est inchangée et retombe sur `DEFAULT_PROFILE`.
- `domain/catalog-filter.ts` : `NO_CRITERIA`, `PROFILE_FILTERS`, `totalMinutes`,
  `catalogPredicate`, `matchesTab`, `matchesSearch` (logique de `filteredRecipes` reprise telle
  quelle). `CatalogCriteria`, `TimeLimit` et `RecipePredicate` restent privés au fichier tant
  qu'aucun autre module ne les importe ; `TIME_LIMITS` n'est pas encore posé (consommé par le
  panneau, tranche 4).
- **Écart** : `catalogPredicate` est déclaré avec la signature du plan
  `(profileId, criteria) => RecipePredicate`, mais son implémentation de tranche 1 n'utilise que
  le profil (`(profileId) => …`, assignable par TypeScript). Seul `NO_CRITERIA` existe à ce stade ;
  appliquer les critères maintenant serait du code non couvert. La tranche 3 ajoutera
  `matchesCriteria` dans ce corps.
- `catalog.facade.ts` : `CatalogFacade` (racine) ; `visibleRecipes` est le seul filtre profil ;
  `heroRecipe`, `top10`, `favorites` et `results` en dérivent. `heroRecipe`, `top10Recipes` et
  `filteredRecipes` sont retirés de `RecipeService` (déplacés, pas copiés).
- `CatalogPage` : bannière, Top 10, « Ma Liste » et résultats lus sur la facade ; les six
  carrousels dérivent de `visibleRecipes` ; le carrousel Express réutilise `totalMinutes`.
  `RowSlider.recipes` passe en `readonly Recipe[]`.
- Le temps affiché sur une carte de la grille de résultats (`prepTimeMinutes + cookTimeMinutes`
  dans le template) n'est pas touché : la grille quitte `CatalogPage` en tranche 2
  (`CatalogResults`).

### Tranche 2 — la pastille, l'état vide et l'annonce

- `domain/catalog-view.ts` : `CatalogView`, `foundLabel`, `catalogView` et `resultsAnnouncement`,
  avec les signatures en objets nommés fixées par le RED. `resultsAnnouncement` est un `switch`
  exhaustif sur `view.kind`.
- `CatalogFacade` gagne `profileFilter` (le profil actif si `PROFILE_FILTERS[id] !== null`,
  sinon `null`), `refined` (recherche non vide ou onglet différent de « Tous ») et
  `clearProfile()` (`selectProfile(DEFAULT_PROFILE)` : son et persistance existants).
- `CatalogPage` : un seul `@switch (view().kind)` sur `catalogView` remplace `isCustomFiltered`
  et l'ancien enchaînement `@if` / `@switch`. La précédence est inchangée sans profil filtrant
  (`catalogueState` place déjà `unavailable` en tête). La région
  `<p role="status" class="sr-only">` est persistante, hors de tout bloc conditionnel. Son texte
  `resultsAnnouncement` reçoit `filtering = refined || profileFilter !== null`.
- `ProfileFilterChip` : classes portées par `host` (pas d'élément enveloppe), texte
  « Profil : {nom} » en `white` sur `zinc-800`, bouton icône `x` en `zinc-300`, nommé par
  `aria-label`, contour `focus-visible` blanc. Sur l'accueil, la pastille est dans une bande
  `pt-20 px-4 md:px-12` au-dessus de la bannière. En vue résultats, elle est projetée
  (`<ng-content />`) en tête de `CatalogResults`, avant le h1.
- `CatalogResults` : en-tête, grille et état vide extraits de la page. Le titre vaut « Résultats
  pour « q » », sinon le nom de l'onglet, sinon « Toutes les recettes ». Le compte visible
  passe par `foundLabel`, et la durée des cartes par `totalMinutes`, comme annoncé en tranche 1.
  Le bouton « ✕ Réinitialiser les filtres » est inchangé : `resetFilters` arrive en tranche 3.
- `NoMatchingRecipes` : le texte et le lien « + Enregistrer cette recette » de l'état vide sont
  repris tels quels. Le bouton secondaire « Retirer le filtre du profil {nom} »
  (`border-zinc-500`) est rendu si `profileName` n'est pas `null`, avec la sortie
  `removeProfile`.
- **Écarts validés** :
  - `CatalogView` est une `interface` et non un `type` (règle de lint
    `consistent-type-definitions` du dépôt).
  - La pastille de la vue résultats est rendue par `CatalogPage`, puis projetée dans
    `CatalogResults`.
  - `refined` ne couvre pas encore les critères (tranche 3).
- Le RED contenait trois défauts de test, signalés puis corrigés par `qa` :
  - un `getByText` ambigu entre le compte visible et la région ;
  - des textes relevés après coup sur un même nœud ;
  - `security-page.spec.ts` interrogeait toutes les régions `status` sur `/`.

### Tranche 3 — des critères lus depuis l'URL

- `domain/catalog-filter.ts` : `TIME_LIMITS` (source de `TimeLimit`), `CatalogCriteria` et
  `TimeLimit` exportés (importés par le codec et le fixture). `isVegetarian` replie casse et
  diacritiques (`NFD`, puis retrait de `\p{M}`) et compare le tag entier à
  `vegetarien`/`vegan`/`vegetalien`. `matchesCriteria(criteria)` rend un prédicat (temps total ≤
  limite, difficulté cochée si au moins une l'est, végétarien). `activeCriteriaCount` compte par
  critère (0 à 3). `catalogPredicate` compose désormais profil ∧ critères.
- `domain/catalog-query.ts` : `parseCatalogQuery(unknown)` valide la forme par Zod (`safeParse`
  en échec → `NO_CRITERIA`, chaque clé en `.catch(undefined)`), puis lit `temps` par recherche
  exacte dans `TIME_LIMITS` et `difficulte` par jetons de `DIFFICULTY_SLUGS`. Casse stricte,
  paramètre répété ignoré. `serializeCatalogQuery` omet les clés absentes et suit l'ordre de
  `RecipeDifficultySchema.options`. `isCatalogueUrl` compare le chemin (avant `?`/`#`) à `/`.
  Aucun import `@angular/*`.
- `CatalogFacade` : `criteria` est un `computed` sur
  `router.lastSuccessfulNavigation()?.finalUrl?.queryParams` (ni `effect()`, ni signal
  inscriptible) ; `activeCriteriaCount` ; `refined` inclut les critères ; `visibleRecipes`
  applique `criteria()`. `resetFilters()` remet l'onglet « Tous », vide la recherche et appelle
  `router.navigate(['/'])`, sans `queryParamsHandling` : aucun paramètre étranger n'est recopié.
- `CatalogResults` : le bouton « ✕ Réinitialiser les filtres » de l'en-tête appelle
  `resetFilters`. Il passe à l'état vide `canResetFilters` (`activeCriteriaCount() > 0`).
- `NoMatchingRecipes` : bouton secondaire « Réinitialiser les filtres » (sortie `resetFilters`),
  rendu avant celui du profil, seulement si `canResetFilters`. Le h2 reste enfant direct de
  l'hôte.
- **Écarts au plan** :
  - Le schéma Zod lit `temps` en `z.string()`, puis le valide par recherche exacte dans
    `TIME_LIMITS`, au lieu de `z.enum(['15', '30', '45', '60'])`. Le résultat est identique
    (`' 30 '`, `25` et `''` ignorés), et on obtient un `TimeLimit` sans cast ni seconde liste
    des durées. `TIME_LIMITS` est posé dès cette tranche, car le codec le consomme.
  - `resetFilters` navigue sans `replaceUrl`. Le calcul de la base (`currentNavigation` /
    `lastSuccessfulNavigation`) et `replaceUrl: isCatalogueUrl(base)` arrivent avec
    `updateCriteria`, en tranche 4. Aucun test de cette tranche ne fixe l'historique de
    `resetFilters`.
  - `serializeCatalogQuery` et `isCatalogueUrl` n'ont pas encore de consommateur applicatif :
    le panneau (`updateCriteria`) et la navbar (`showCatalogue`) les consomment en tranche 4.

### Tranche 4 — le panneau « Filtres »

- `CatalogFacade` :
  - `updateCriteria(patch: CriteriaPatch)`, avec `CriteriaPatch` (interface privée au fichier :
    aucun autre module ne l'importe) = `maxTotalMinutes?`, `difficulties?` partiel,
    `vegetarianOnly?`. La base est lue sur
    `currentNavigation()?.extractedUrl ?? lastSuccessfulNavigation()?.finalUrl`, décodée par
    `parseCatalogQuery`, puis le patch y est fusionné, **difficulté par difficulté**.
  - `resetCriteria()` écrit `NO_CRITERIA` ; `resetFilters()` remet l'onglet et la recherche, puis
    appelle `resetCriteria()`.
  - Une seule écriture privée : `navigate(['/'], { queryParams: serializeCatalogQuery(next),
replaceUrl: isCatalogueUrl(base) })`, sans `queryParamsHandling`. Avant toute navigation
    (base absente), `replaceUrl` vaut `false`.
- `CatalogFilters` (`app-catalog-filters`) : bouton disclosure natif (`aria-expanded`,
  `aria-controls` seulement panneau ouvert), état ouvert local en `signal`. Le nom accessible est
  « Filtres » suivi d'un suffixe `sr-only` (« , 1 actif », « , N actifs ») ; le badge visible du
  compte est `aria-hidden` et masqué à 0. Échap est écouté par `host` (`keydown.escape`), ferme le
  panneau et rend le focus au bouton, toujours rendu.
- `CatalogFiltersPanel` (`app-catalog-filters-panel`) : classes de placement portées par `host`
  (fixe sous `sm`, absolu à partir de `sm`, fond `bg-zinc-950` opaque). Radios du temps sous un même
  `name`, cases des difficultés dans l'ordre de `RecipeDifficultySchema.options`, case
  « Végétarien uniquement », bouton « Réinitialiser » (`resetCriteria`). Contrôles liés en lecture
  par `[checked]`, écriture par `(change)` vers la facade ; aucun `model()`, aucun `effect()`.
- Navbar : `<app-catalog-filters />` entre la recherche et « Créer Recette » ; `showCatalogue`
  s'appuie sur `isCatalogueUrl`.
- Icône `sliders` (Phosphor `sliders-horizontal`, `bold`) ajoutée au manifeste, sprite régénéré
  par `pnpm run icons:build` (`public/icons/sprite.0f54427efb82.svg` remplace
  `sprite.22f47eb5acc3.svg`).
- **Décisions du RED validées par l'utilisateur** :
  - `CriteriaPatch` remplace `Partial<CatalogCriteria>`, et les difficultés sont fusionnées une par
    une : sinon deux clics rapprochés perdent une case.
  - Sur le catalogue, `resetFilters` remplace l'entrée d'historique (`replaceUrl`), ce qui ferme
    l'écart laissé en tranche 3.
- **Écarts au plan** :
  - La case « Végétarien uniquement » n'est pas dans un `<fieldset>` : un groupe à une seule case
    exigerait une légende sans contenu propre. Le § 6 ne liste d'ailleurs que deux `fieldset`.
  - `## Verify` non produit : le brief interdit de lancer un serveur dans cette invocation. La
    vérification au navigateur (1280 et 375 px, contraste réel) reste due avant fusion.

## Journal des tranches

- **Tranche 1 — le profil filtre tout le catalogue** : GREEN 1349 passed / 1349 total · refactor : les cinq carrousels par catégorie de `CatalogPage` passent par un `visibleIn(category)` privé (5 sites d'appel dans le même fichier) ; `matchesSearch` factorise le test d'inclusion insensible à la casse
- **Tranche 2 — la pastille, l'état vide et l'annonce** : GREEN 1379 passed / 1379 total · refactor : aucun (passe manuelle sur le diff, `simplify` indisponible en sous-agent : ni nom cryptique, ni wrapper redondant, ni dérivation restée dans un composant)
- **Tranche 3 — des critères lus depuis l'URL** : GREEN 1580 passed / 1580 total · refactor : renommage du prédicat de critères local à `catalogPredicate` (`matches` → `meetsCriteria`) ; passe manuelle sur le diff (`simplify` indisponible en sous-agent) : ni wrapper redondant, ni dérivation restée dans un composant, ni export sans consommateur hors des deux symboles du codec attendus par la tranche 4
- **Tranche 4 — le panneau « Filtres »** : GREEN 1618 passed / 1618 total · refactor : aucun (passe manuelle sur le diff, `simplify` indisponible en sous-agent : écriture de l'URL déjà factorisée en un seul `writeCriteria` privé, `resetFilters` réutilise `resetCriteria`, placement du panneau porté par `host`, ni nom cryptique ni export sans consommateur)
- **Tranche 4bis — corrective** : GREEN 1619 passed / 1619 total · refactor : `writeCriteria` ne prend plus la base en paramètre (la décision `replaceUrl` lit la page affichée)

## Verify

### Revue de PR

Vérification exécutée par `code-reviewer` le 2026-11-11, sur le front seul :
`pnpm exec ng serve --port 4201 --proxy-config proxy.conf.json`. L'API n'a pas été lancée, car
elle pointe vers une vraie base Neon.

- **Conditions** :
  - les appels `/api` répondent 502, comme attendu ;
  - le catalogue affiche donc « Catalogue indisponible » ;
  - les carrousels, la grille, la pastille et l'état vide n'ont **pas** pu être observés au
    navigateur ;
  - l'état connecté (avatar dans le header) n'a pas été observé non plus.
- **Étapes et résultats** :
  1. **1280 px, `/`** : le bouton « Filtres » est visible après la recherche. Au clic,
     `aria-expanded` passe à `true`, `aria-controls="catalog-filters-panel"` est posé, et le
     panneau s'ouvre en `absolute` sous le bouton (288 px de large), sans débordement. PASS.
  2. **Clics réels** sur « 30 min », puis « Facile », puis « Moyen » :
     - l'URL suit, avec `/?temps=30`, puis `/?temps=30&difficulte=facile`, puis
       `/?temps=30&difficulte=facile,moyen` ;
     - `history.length` reste inchangé (`replaceUrl`) ;
     - le nom du bouton vaut « Filtres, 2 actifs », et le badge visible « 2 » est
       `aria-hidden` ;
     - `localStorage` ne contient que `theme`, et `sessionStorage` est vide.

     PASS.

  3. **Échap**, focus sur la case « Moyen » : le panneau se ferme, `aria-expanded` vaut
     `false`, `aria-controls` est retiré, et le focus revient au bouton (`:focus-visible`).
     L'URL est inchangée. PASS.
  4. **Depuis `/connexion?returnUrl=%2Fcompte`** :
     - « 30 min » mène à `/?temps=30`, avec **une** entrée d'historique ajoutée ;
     - « Végétarien uniquement » mène à `/?temps=30&vegetarien=1`, sans nouvelle entrée ;
     - `returnUrl` n'est pas recopié ;
     - `history.back()` ramène à `/connexion?returnUrl=%2Fcompte`.

     PASS.

  5. **Contraste réel** (couleurs calculées dans le navigateur, fond du panneau
     `oklch(0.141 0.005 285.823)`) : tous les ratios atteignent le seuil, conformes au tableau
     du § 6. PASS.

     | Élément                      | Ratio | Seuil |
     | ---------------------------- | ----- | ----- |
     | Libellés                     | 19.90 | 4.5   |
     | `legend`                     | 7.59  | 4.5   |
     | Badge (blanc sur `red-600`)  | 4.77  | 4.5   |
     | `accent` des contrôles       | 4.17  | 3     |
     | Bordure de « Réinitialiser » | 4.12  | 3     |

  6. **375 px, panneau ouvert, superposition sous le header** (risque § 8) :
     - le panneau est `fixed`, à `left 16 / right 359 / top 64`, 396 px de haut, sans
       défilement horizontal (`scrollWidth` 375) ;
     - avec un `backdrop-filter` forcé sur le header (état « défilé », impossible à atteindre
       sur une page courte), le rectangle est **identique** ;
     - le header est en `overflow: visible`.

     PASS.

  7. **375 px, header** : FAIL.
     - **Sans critère** : le bouton « Rechercher » (x 169–189) chevauche le logo
       « RECETTEFLIX », dont le texte finit à x 189.5. La loupe se dessine sur « FLIX ».
     - **Avec critères** : le bouton « Filtres » (x 181–235) chevauche aussi le logo.
     - **Contre-épreuve** (hôte `app-catalog-filters` masqué pour la mesure) : la recherche
       revient à x 205, sans chevauchement. La régression vient donc de l'insertion du bouton
       « Filtres » dans le header.
- **Console** :
  - aucune erreur JavaScript ni warning applicatif ;
  - seules erreurs, attendues : `Failed to load resource: 502 (Bad Gateway)` sur `/api`, car
    l'API est absente ;
  - un warning Canvas2D a été émis par le script de mesure du contraste du reviewer, pas par
    l'app.
- **Captures** (pane navigateur de la session, sous
  `~/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/`) :
  - panneau ouvert à 1280 px : `mcp-Claude_Browser-blob-1794384125549-dmg2um.jpg` ;
  - panneau ouvert à 375 px : `mcp-Claude_Browser-blob-1794384183640-hjt0lv.jpg` ;
  - logo chevauché à 375 px, avec critères : `mcp-Claude_Browser-blob-1794384188474-1xzyd9.png` ;
  - logo chevauché à 375 px, sans critère : `mcp-Claude_Browser-blob-1794384205459-f2tele.jpg`.
- **Serveur** :
  - groupe de processus `29981` tué ;
  - `ss -ltnp` indique que le port 4201 est libre ;
  - les ports 3000 et 4200 n'ont pas été touchés, et aucun n'était en écoute.
- **Verdict verify** : **FAIL**. Le comportement est conforme (étapes 1 à 6 en PASS), mais le
  rendu à 375 px régresse (étape 7).

### Correctifs de revue (tranche 4bis) — session principale, 2026-11-11

- **Point 1 (bloquant) — barre mobile** : sous `sm`, le libellé du logo passe en
  `sr-only sm:not-sr-only` (pastille « R » seule, nom accessible inchangé) et la rangée
  d'actions passe de `gap-2` à `gap-1`. Mesuré au navigateur (front seul, 4201) par
  `getBoundingClientRect` : 0 chevauchement à 375 et 320 px, anonyme et connecté (simulé),
  avec et sans badge, header défilé ; `scrollWidth` = viewport ; desktop inchangé (1280 px).
- **Point 2 — historique** : `replaceUrl` se décide sur la page affichée
  (`lastSuccessfulNavigation()?.finalUrl`), la base des critères reste `commandBase()`.
  Test de régression « Retour ramène encore à la page d'origine après deux changements
  enchaînés sans attendre » : rouge avant, vert après.
- **Point 3** : `focus-visible` sur « ✕ Réinitialiser les filtres » (`catalog-results.ts`).

### Re-revue de PR (`b99ecea`)

Vérification exécutée par `code-reviewer` le 2026-11-11, front seul :
`pnpm exec ng serve --port 4201 --proxy-config proxy.conf.json`, sans API (502 attendus sur
`/api`). La mesure passe par `getBoundingClientRect` sur les `a`/`button`/`input` du header,
hors barre d'onglets. La contre-épreuve masque l'hôte `app-catalog-filters` le temps de la
mesure.

- **Étapes et résultats** :
  1. **375 px, `/`, sans critère** : aucun chevauchement, `scrollWidth` 375. Le logo est
     réduit à la pastille « R », avec un nom accessible inchangé (« R RECETTEFLIX »). PASS.
  2. **375 px, `/?temps=30&difficulte=facile&vegetarien=1`** (badge « 3 ») : aucun
     chevauchement. Positions : Rechercher x 159–179, Filtres x 193–247, avatar jusqu'à
     x 363. PASS.
  3. **320 px, même URL** : aucun chevauchement. Positions : Rechercher x 104–124, dernier
     élément à x 308, `scrollWidth` 320. PASS.
  4. **1280 px** : rangée et logo **identiques** à l'état d'avant le correctif (classes
     d'origine restaurées pour la mesure, toutes les boîtes égales, `column-gap` 20 px). Le
     desktop n'a pas changé. PASS.
  5. **640 px** (bande `sm`, où le logo réapparaît) : FAIL.
     - **Sans critère** : « Rechercher » (x 175) recouvre la fin de « RECETTEFLIX »
       (x 193.5), soit 18 px.
     - **Avec le badge** : 44 px de chevauchement.
     - **Contre-épreuve** : sans le bouton « Filtres », la recherche est à x 261, sans
       chevauchement.
     - **Capture** : `mcp-Claude_Browser-blob-1794385136637-xpio34.png`.
  6. **768 px** (`md`, tablette portrait), avec le badge : FAIL.
     - « Rechercher » (x 213) recouvre le logo (x 257), soit 44 px.
     - La barre d'onglets de catégories tombe à **0 px** de large : les onglets ne sont plus
       visibles du tout. Sans le bouton, elle fait 42 px et la recherche est à x 333.
     - **Capture** : `mcp-Claude_Browser-blob-1794385167277-rbqd01.png`.
  7. **880 px** avec le badge : aucun chevauchement. La barre d'onglets ne garde que 34 px
     (154 px sans le bouton). **1024 px** : aucun chevauchement, onglets sur 162 px
     (282 px sans le bouton).
  8. **Recherche dépliée** (advisory) :
     - à 375 px, l'avatar dépasse de 3 px à droite (x 346–378) ;
     - à 320 px, « Se connecter » et l'avatar sortent entièrement de l'écran tant que la
       recherche est ouverte ;
     - sans le bouton « Filtres », le dernier élément finit à x 363 (375 px) et x 332
       (320 px) : le débordement existait déjà à 320 px, mais le diff l'aggrave ;
     - **Capture** : `mcp-Claude_Browser-blob-1794385055777-70dly3.jpg`.
- **Console** : aucune erreur JavaScript ni warning applicatif. Seules erreurs, attendues :
  `Failed to load resource: 502 (Bad Gateway)` sur `/api`, l'API étant absente.
- **Captures** : dossier `tool-results/` de la session (cf. « Revue de PR »). En plus des
  trois captures citées, la barre à 375 px avec le badge est dans
  `mcp-Claude_Browser-blob-1794385016046-5jgmix.jpg`, et à 320 px dans
  `mcp-Claude_Browser-blob-1794385016046-apw9qb.jpg`.
- **Non observé** : l'état connecté (sans API, je ne l'ai pas simulé). L'avatar connecté fait
  4 px de plus que l'icône « Se connecter » : à 375 et 320 px, il reste 60 px de marge.
- **Serveur** :
  - groupe `44874` tué (`TERM`, puis `KILL` pour le `ng serve` restant) ;
  - aucun processus restant ;
  - `ss -ltnp | grep -E ":(3000|4200|4201)\b"` ne renvoie aucune ligne : 4201 est libre, et
    3000 et 4200 n'étaient pas en écoute.
- **Verdict verify** : **FAIL**. Les étapes 1 à 4 et 7 sont en PASS : 375 et 320 px corrigés,
  desktop inchangé. Les étapes 5 et 6 échouent : le même chevauchement réapparaît entre 640 et
  environ 810 px.

### Correctif de la re-revue (barre de 320 à 1280 px) — session principale, 2026-11-11

Décision de l'utilisateur : les trois changements visuels suivants sont acceptés.

- « Filtres » s'affiche en icône seule à toutes les largeurs. Le libellé passe en `sr-only`, le
  badge se pose dans le coin de l'icône, et le bouton fait 28 px avec ou sans badge.
- « Créer Recette » devient « + Créer » à l'écran. « Recette » passe en `sr-only` : le nom
  accessible ne change pas (WCAG 2.5.3).
- Sous `sm`, le logo se réduit à la pastille « R », comme dans `b99ecea`.

Mesures au navigateur (front seul, port 4201), à 320, 375, 480, 640, 700, 768, 810, 900, 1024 et
1280 px, sans critère et avec badge, anonyme et connecté (simulé) :

- aucun chevauchement ;
- la barre d'onglets est au moins aussi large que sur `main` : 51.6 contre 42 px à 768 px, 291.6
  contre 282 px à 1024 px, 541.6 contre 538 px à 1280 px.

Dette, recherche dépliée sous 400 px : le champ recouvre la pastille et, à 320 px, l'avatar sort
de l'écran. Le défaut existait déjà sur `main` et il est atténué ici. Le corriger demande un choix
de design (masquer des éléments pendant la recherche).

### Seconde re-revue de PR (`5f9e2b5`)

Vérification exécutée par `code-reviewer` le 2026-11-11, sur le front seul :
`pnpm exec ng serve --port 4201 --proxy-config proxy.conf.json`, sans API (502 attendus sur
`/api`).

- **Méthode** :
  - mesure par `getBoundingClientRect` des `a`/`button` du header, plus la barre d'onglets
    et le badge ;
  - **référence `main` reconstruite dans la même page**, en rétablissant le balisage de
    `main` pour la mesure : hôte `app-catalog-filters` masqué, `gap-2`, libellé du logo et
    « Recette » visibles ;
  - « Chevauchement » = intersection de deux boîtes.
- **Barre fermée, balayage** : aucun chevauchement à toutes les largeurs mesurées, et
  `scrollWidth` égal au viewport. PASS.
  - Largeurs : 320, 375, 420, 520, 640, 700, 736, 768, 810, 900, 1024, 1152 et 1280 px.
  - URLs : `/` et `/?temps=30&difficulte=facile&vegetarien=1` (badge « 3 »).
  - Le badge déborde de 2 px du bouton, sans toucher de voisin.
  - À 320 px, `main` chevauchait déjà : le logo recouvrait « Rechercher » et « Créer ». Ce
    chevauchement disparaît.
- **Barre d'onglets** : jamais plus étroite que sur `main`. PASS.

  | Largeur | Ce diff | `main` |
  | ------- | ------- | ------ |
  | 768     | 51 px   | 42 px  |
  | 810     | 93 px   | 84 px  |
  | 900     | 183 px  | 174 px |
  | 1024    | 291 px  | 282 px |
  | 1152    | 419 px  | 410 px |
  | 1280    | 542 px  | 538 px |

  Sous 768 px, la barre est masquée dans les deux cas (`hidden md:flex`).

- **Noms accessibles** : PASS.
  - « Créer Recette » : le texte visible est « + Créer », ce qui respecte WCAG 2.5.3 (le nom
    commence par le libellé visible). Les tests `navbar.spec.ts` épinglent ce nom.
  - Le nom du bouton vaut « Filtres, 3 actifs », et le badge reste `aria-hidden`.
  - Nom calculé en excluant `aria-hidden`.
- **Recherche dépliée** : FAIL à 320 px, comparé à `main`.

  | Largeur | Bord droit, ce diff | Bord droit, `main` |
  | ------- | ------------------- | ------------------ |
  | 375 px  | x 363               | x 363              |
  | 320 px  | x 352               | x 332              |
  - **375 px** : identique à `main`, l'avatar tient dans l'écran.
  - **320 px** : sur `main`, l'avatar (x 300–332) restait visible sur 20 px, donc cliquable.
    Ici, il sort **entièrement** de l'écran (x 320–352). Le menu « Qui cuisine ce soir ? »
    devient inaccessible tant que la recherche est ouverte.
  - La mention « atténué » de la section précédente est donc exacte à 375 px, mais pas à
    320 px.
  - **Captures** : `mcp-Claude_Browser-blob-1794386369104-nwlgoz.png` (375 px) et
    `mcp-Claude_Browser-blob-1794386369105-uvswcq.png` (320 px), dans le dossier
    `tool-results/` de la session.

- **Rendu desktop** : 768 px avec badge, `mcp-Claude_Browser-blob-1794386362168-oh57eo.png`.
  On y voit le logo complet, « Accueil », la loupe, l'icône Filtres avec la pastille « 3 »,
  « + Créer », « Se connecter » et l'avatar.
- **Console** :
  - aucune erreur JavaScript ni warning applicatif ;
  - seules erreurs : `Failed to load resource: 502 (Bad Gateway)` sur `/api`, attendues ;
  - un warning Canvas2D vient du script de contraste du reviewer (revue initiale).
- **Non observé** : l'état connecté, faute d'API.
- **Serveur** : groupe `66061` tué (`TERM` puis `KILL`), aucun processus restant.
  `ss -ltnp | grep -E ":(3000|4200|4201)\b"` ne renvoie aucune ligne : 4201 est libre, et
  3000 et 4200 n'étaient pas en écoute.
- **Verdict verify** : **FAIL**, limité à la recherche dépliée à 320 px. La barre fermée est
  en PASS de 320 à 1280 px, la barre d'onglets aussi, et les noms accessibles aussi.

### Correctif de la seconde re-revue (recherche dépliée à 320 px) — session principale, 2026-11-11

- Sous `sm`, `app-catalog-filters` est masqué (`max-sm:hidden`) pendant que la recherche est
  dépliée ou porte un texte. La place libérée garde l'avatar à l'écran.
- Mesure au navigateur (front seul, 4201), à 320 px, recherche ouverte, avec badge : bord droit
  maximal à x 320, avatar en 288–320, entièrement visible. Sur `main`, il était en 300–332. À
  700 px, « Filtres » reste visible (380–408). Pas de débordement horizontal.
- Point non bloquant 2 : `title="Filtres"` ajouté sur le bouton icône (info-bulle pour un
  utilisateur voyant). Le nom accessible ne change pas.

### Troisième re-revue de PR (`6a6f883`)

Vérification exécutée par `code-reviewer` le 2026-11-11, sur le front seul :
`pnpm exec ng serve --port 4201 --proxy-config proxy.conf.json`, sans API (502 attendus sur
`/api`). URL : `/?temps=30&difficulte=facile&vegetarien=1` (badge « 3 »).

- **Méthode** :
  - mesure par `getBoundingClientRect` après **1.3 s** d'attente, car le champ de recherche a
    une transition de largeur ;
  - à 500 ms, une mesure prise en pleine animation donne des positions fausses (constat fait
    pendant cette revue) ;
  - référence `main` reconstruite dans la même page, comme lors de la seconde re-revue.
- **Mesures** : la barre d'onglets n'est jamais plus étroite que sur `main`, et `scrollWidth`
  est toujours égal au viewport. Résultat : PASS.

  | Largeur | Recherche | Filtres | Avatar    | Avatar, `main` | Onglets ce diff / `main` | Chevauchements      |
  | ------- | --------- | ------- | --------- | -------------- | ------------------------ | ------------------- |
  | 320     | fermée    | visible | 276–308   | 276–308        | — / —                    | aucun (`main` : 2)  |
  | 320     | ouverte   | masqué  | 288–320   | 300–332        | — / —                    | identiques à `main` |
  | 375     | fermée    | visible | 331–363   | 331–363        | — / —                    | aucun               |
  | 375     | ouverte   | masqué  | 331–363   | 331–363        | — / —                    | aucun (`main` : 2)  |
  | 640     | fermée    | visible | 572–624   | 572–624        | — / —                    | aucun               |
  | 640     | ouverte   | visible | 572–624   | 572–624        | — / —                    | identiques à `main` |
  | 700     | fermée    | visible | 632–684   | 632–684        | — / —                    | aucun               |
  | 768     | fermée    | visible | 668–720   | 668–720        | 51 / 42                  | aucun               |
  | 768     | ouverte   | visible | 668–720   | 668–720        | 0 / 0                    | identiques à `main` |
  | 1024    | fermée    | visible | 924–976   | 924–976        | 291 / 282                | aucun               |
  | 1024    | ouverte   | visible | 924–976   | 924–976        | 75 / 66                  | aucun               |
  | 1280    | fermée    | visible | 1180–1232 | 1180–1232      | 542 / 538                | aucun               |
  | 1280    | ouverte   | visible | 1180–1232 | 1180–1232      | 331 / 322                | aucun               |
  - À 320 px, recherche ouverte, il reste un seul chevauchement : la pastille « R » sous le
    champ. Sur `main`, il y en avait deux (logo × loupe et logo × champ).
  - Aux autres largeurs « ouverte », les chevauchements logo × recherche sont **identiques**
    à `main` : ils sont préexistants, ni introduits ni aggravés.

- **Capture** : `mcp-Claude_Browser-blob-1794386825418-h6vqxd.png` (320 px, recherche ouverte),
  dans le dossier `tool-results/` de la session. On y voit le champ, « + », « Se connecter »
  et l'avatar entièrement visible.
- **Nom et info-bulle** : le bouton a pour nom « Filtres, 3 actifs » (texte `sr-only`) et
  pour `title` « Filtres », qui devient la description et n'écrase pas le nom.
- **Console** : aucune erreur JavaScript ni warning applicatif. Seules erreurs :
  `Failed to load resource: 502 (Bad Gateway)` sur `/api`, attendues.
- **Non observé** : l'état connecté, faute d'API.
- **Serveur** :
  - groupe `75414` tué (`TERM` puis `KILL`), aucun processus restant ;
  - `ss -ltnp | grep -E ":(3000|4200|4201)\b"` ne renvoie aucune ligne ;
  - 4201 est libre, et 3000 et 4200 n'étaient pas en écoute.
- **Verdict verify** : **PASS**.
  - 320 et 375 px : recherche ouverte et fermée, sans régression par rapport à `main`.
  - Aucune régression au-dessus de `sm`.

## Review code

### Troisième re-revue — `git diff 5f9e2b5..6a6f883` (2026-11-11)

**Verdict** : APPROVED

**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Toutes les gates sortent en exit 0,
après `pnpm ng cache clean` (exit 0).

| Commande                     | Exit | Résultat                |
| ---------------------------- | ---- | ----------------------- |
| `pnpm run icons:check`       | 0    | —                       |
| `pnpm run format:check`      | 0    | —                       |
| `pnpm run typecheck`         | 0    | —                       |
| `pnpm run lint`              | 0    | —                       |
| `pnpm run test`              | 0    | **1619 passed / 1619**  |
| `pnpm run test:server:quick` | 0    | 942 passed, 240 skipped |
| `pnpm run build`             | 0    | —                       |

**Checks mécaniques** : `aak-checks.sh --diff 5f9e2b5..HEAD` (mêmes options). Résumé :
`1 hit(s) — altitude` (`navbar.ts`, advisory, déjà connu). Aucun hit d'archéologie. Le
commentaire de template est un WHY d'une ligne.

**Warnings de gate** : aucun (0 occurrence de `warn` sur les huit journaux).

**Rendu compilé** : N/A

**Preuve de verify runtime** : ✅ — PASS. Cf. `## Verify` › « Troisième re-revue de PR ».

**Score de mutation** : N/A (profil sans outil)

**Conventions Angular 20+** : ✅

- `[class.max-sm:hidden]` est une liaison de classe sur l'hôte, sans wrapper, et la classe est
  bien générée : `display: none` est mesuré sous `sm`.
- La condition reprend exactement celle qui affiche le champ (`isSearchOpen() ||
recipeService.searchQuery()`).

**Cross-platform** : ✅

**Tests** : ✅ — aucune assertion modifiée, et les noms accessibles restent épinglés.

**Sécurité** : ✅

**Alignement spec** : ✅

- Le bloquant de la seconde re-revue est levé : à 320 px, recherche ouverte, l'avatar est en
  x 288–320, entièrement visible (x 300–332 sur `main`).
- Les changements visuels sont validés par l'utilisateur et consignés.

**Risque résiduel** (advisory, § 8) :

- Réversibilité `continu`, sans migration ni état persistant.
- **Non couvert au navigateur** faute d'API : l'état connecté, les carrousels, la pastille, la
  grille filtrée et la région de statut. Ces points ne sont couverts qu'en jsdom, avec la règle
  axe `color-contrast` coupée.
- **Compromis assumé sous `sm`** : tant qu'une recherche porte un texte, le bouton « Filtres »
  et son badge sont masqués. On ne peut donc pas modifier les critères, ni voir leur nombre,
  sans vider la recherche. Les critères restent appliqués, et l'en-tête des résultats ainsi que
  la région de statut le reflètent. À tracer si un retour utilisateur le signale.
- **Dette préexistante, non aggravée** : de 640 à 1023 px, recherche ouverte, le champ
  recouvre le logo comme sur `main`.

### Seconde re-revue — `git diff b99ecea..5f9e2b5` (2026-11-11)

**Verdict** : REJECTED (remplacé par la troisième re-revue ci-dessus)

**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Toutes les gates sortent en exit 0,
après `pnpm ng cache clean` (exit 0), avec une sortie relue.

| Commande                     | Exit | Résultat                |
| ---------------------------- | ---- | ----------------------- |
| `pnpm run icons:check`       | 0    | —                       |
| `pnpm run format:check`      | 0    | —                       |
| `pnpm run typecheck`         | 0    | —                       |
| `pnpm run lint`              | 0    | —                       |
| `pnpm run test`              | 0    | **1619 passed / 1619**  |
| `pnpm run test:server:quick` | 0    | 942 passed, 240 skipped |
| `pnpm run build`             | 0    | —                       |

**Checks mécaniques** : `aak-checks.sh --diff b99ecea..5f9e2b5` (mêmes options). Résumé :
`1 hit(s) — altitude` (`navbar.ts`, advisory, déjà connu). Aucun hit d'archéologie.

**Warnings de gate** : aucun (`grep -ci warn` vaut 0 sur les huit journaux).

**Rendu compilé** : N/A

**Preuve de verify runtime** : ❌ — FAIL limité à la recherche dépliée à 320 px. Le reste est
en PASS. Cf. `## Verify` › « Seconde re-revue de PR ».

**Score de mutation** : N/A (profil sans outil)

**Conventions Angular 20+** : ✅ — badge `absolute` positionné par l'hôte `relative`, pas de
wrapper ajouté.

**Cross-platform** : ✅

**Tests** : ✅ — les noms « Créer Recette » et « Filtres, N actifs » restent épinglés par
`navbar.spec.ts` et `catalog-filters.spec.ts`, verts.

**Sécurité** : ✅

**Alignement spec** : ✅ — les trois changements visuels sont validés par l'utilisateur et
consignés.

- Le bloquant de la re-revue (chevauchement entre 640 et 810 px) est **levé** : aucun
  chevauchement de 320 à 1280 px, et une barre d'onglets au moins aussi large que sur `main`.

**Points à corriger** :

_Bloquant_ (critère fixé par la session principale : « bloquant si régression par rapport à
`main` »)

1. **`src/app/components/navbar/navbar.ts:116`** (`<app-catalog-filters />`). Gravité :
   **bloquante au sens du critère donné, mineure par l'impact** (état transitoire, 320 px
   seulement).
   - **Défaut** : sur `main`, à 320 px avec la recherche dépliée, l'avatar restait visible sur
     20 px. Ici, il sort entièrement de l'écran (dernier élément à x 352 au lieu de x 332),
     car le bouton « Filtres » ajoute 28 px et un écart. Le menu de profil n'est plus
     atteignable tant que la recherche est ouverte. À 375 px, l'état est identique à `main`.
   - **Correction attendue** :
     - soit masquer `app-catalog-filters` sous `sm` pendant que la recherche est dépliée
       (l'état est déjà connu de la navbar) ;
     - soit réduire la largeur du champ sous `sm`.

     Puis remesurer à 320 et 375 px, recherche dépliée : le bord droit doit rester ≤ 332 px
     à 320 px (≤ largeur sur `main`), sans nouveau chevauchement.

   - **Alternative** : si l'utilisateur accepte ce cas comme dette en connaissance de cause,
     consigner dans la spec la mesure exacte. Aujourd'hui, la spec le décrit comme
     « atténué », ce qui est inexact à 320 px. Cette acceptation lève le blocage : c'est une
     décision de l'utilisateur, pas du reviewer.

_Non bloquant_

2. Le libellé visible « Filtres » disparaît à toutes les largeurs (icône seule, validée par
   l'utilisateur). Il n'y a ni `title` ni info-bulle pour l'utilisateur voyant. L'icône
   `sliders` est conventionnelle, mais un `title="Filtres"` serait un appoint peu coûteux. À
   tracer si non retenu.

### Re-revue — `git diff 115123e..b99ecea` (2026-11-11)

**Verdict** : REJECTED (remplacé par la seconde re-revue ci-dessus)

**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Toutes les gates sortent en exit 0,
après `pnpm ng cache clean` (exit 0), avec une sortie relue en entier.

| Commande                     | Exit | Résultat                            |
| ---------------------------- | ---- | ----------------------------------- |
| `pnpm run icons:check`       | 0    | —                                   |
| `pnpm run format:check`      | 0    | —                                   |
| `pnpm run typecheck`         | 0    | —                                   |
| `pnpm run lint`              | 0    | —                                   |
| `pnpm run test`              | 0    | 64 fichiers, **1619 passed / 1619** |
| `pnpm run test:server:quick` | 0    | 942 passed, 240 skipped             |
| `pnpm run build`             | 0    | —                                   |

**Checks mécaniques** : `aak-checks.sh --diff 115123e..b99ecea` (mêmes options). Résumé :
`2 hit(s) — immutabilite altitude`, les mêmes que lors de la revue initiale.

- `[immutabilite]` sur `catalog.facade.ts:69` : copie locale triée, déjà levé.
- `[altitude]` sur `navbar.ts` : advisory.
- `[archeologie]` : aucun hit. Le commentaire de `writeCriteria` est un WHY d'une ligne.

**Warnings de gate** : aucun (`grep -ci warn` vaut 0 sur les huit journaux).

**Rendu compilé** : N/A (aucun sélecteur attribut, aucun `shared/ui/**`).

**Preuve de verify runtime** : ❌ — FAIL à 640 et 768 px. Cf. `## Verify` › « Re-revue de
PR », étapes 5 et 6.

**Score de mutation** : N/A (profil sans outil, commande à câbler).

**Conventions Angular 20+** : ✅

**Cross-platform** : ✅

**Tests** : ✅

- Le test de régression du point 2
  (`catalog.facade.spec.ts`, « Retour ramène encore à la page d'origine… ») épingle
  `['/compte', '/?temps=30&vegetarien=1']`, sans `replace:`, puis le retour à `/compte`.
- Le rouge avant le correctif est déclaré par qa ; je ne l'ai pas rejoué.
- Aucune assertion existante n'a bougé.

**Sécurité** : ✅ — pas de `queryParamsHandling`, la base des critères est inchangée.

**Alignement spec** : ✅

- Point 2 corrigé comme prescrit : `replaceUrl` est décidé sur
  `lastSuccessfulNavigation()?.finalUrl`, et le contenu reste sur `commandBase()`.
- Point 3 corrigé : `focus-visible` est posé.

**Points à corriger** :

_Bloquant_

1. **`src/app/components/navbar/navbar.ts:46`** (libellé du logo `sr-only sm:not-sr-only`) et
   **`:116`** (`<app-catalog-filters />`), avec `catalog-filters.ts:23` (libellé « Filtres »
   en `sm:not-sr-only`). Gravité : **bloquante**.
   - **Défaut** : la correction du point 1 ne couvre que la bande `< sm`. Dès 640 px, le logo
     réapparaît et le bouton « Filtres » montre son libellé (74 px, ou 100 px avec le badge).
     Le chevauchement revient alors :
     - **640 px** : « Rechercher » recouvre « FLIX » de 18 px sans critère, 44 px avec le
       badge ;
     - **768 px** (tablette portrait) : 44 px avec le badge, et la barre d'onglets de
       catégories est réduite à **0 px**, donc invisible ;
     - **880 px et 1024 px** : plus de chevauchement.

     La contre-épreuve sans le bouton ne montre aucun chevauchement à ces largeurs. Le défaut
     est donc bien introduit par le diff. Ma prescription initiale ne demandait de vérifier
     qu'à 375 et 320 px, et la vérification a donc manqué ces bandes : le balayage doit
     couvrir **toute** la plage.

   - **Correction attendue** : que la rangée d'actions ne recouvre jamais le logo, quelle que
     soit la largeur. Pistes possibles :
     - garder « Filtres » en icône seule jusqu'à `lg` ;
     - garder le libellé du logo masqué jusqu'à `md` ou `lg` ;
     - `min-w-0` et troncature sur le bloc logo.
   - **À vérifier ensuite par balayage**, de 320 à 1280 px par pas de 16 à 32 px :
     - avec 0 critère et avec le badge « 3 » ;
     - critère d'acceptation : chevauchement nul, et barre d'onglets ≥ sa largeur sur `main`
       (ou tout débordement de la barre d'onglets explicitement accepté par l'utilisateur).

_Non bloquants_

2. **`navbar.ts`, recherche dépliée sous `sm`**. Gravité : **mineure**.
   - **Défaut** : à 320 px, tant que la recherche est ouverte, « Se connecter » et l'avatar
     (menu « Qui cuisine ce soir ? ») sortent de l'écran. Le dernier élément finit à x 378,
     contre x 332 sans le bouton. Le débordement existait déjà, mais le diff l'aggrave. À
     375 px, l'avatar dépasse de 3 px.
   - **Correction attendue** : masquer « Filtres » pendant que la recherche est dépliée sous
     `sm`, ou réduire la largeur du champ. Sinon, tracer la dette.
3. **Choix visuel à faire valider par l'utilisateur** : sous `sm`, le header ne montre plus le
   nom « RECETTEFLIX », seulement la pastille « R ». Le nom accessible est conservé, et le
   choix est cohérent avec le rebranding prévu, mais c'est un changement de marque visible.

### Revue initiale — `git diff main...115123e`

**Verdict** : REJECTED (remplacé par la re-revue ci-dessus)

**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Sortie complète relue pour chaque gate,
après `pnpm ng cache clean` (exit 0).

| Commande                     | Exit | Résultat                                        |
| ---------------------------- | ---- | ----------------------------------------------- |
| `pnpm run icons:check`       | 0    | sprite `0f54427efb82` à jour                    |
| `pnpm run format:check`      | 0    | —                                               |
| `pnpm run typecheck`         | 0    | app, spec et server                             |
| `pnpm run lint`              | 0    | —                                               |
| `pnpm run test`              | 0    | 64 fichiers, **1618 passed / 1618**             |
| `pnpm run test:server:quick` | 0    | 39 fichiers, 942 passed, 240 skipped (Postgres) |
| `pnpm run build`             | 0    | initial 974.92 kB                               |

**Checks mécaniques** : `aak-checks.sh --diff main...HEAD --zoneless --immutability --archaeology <motif du profil> --page-suffix -page.ts`. Résumé : `3 hit(s) — immutabilite altitude`, tous triés ci-dessous.

- `[immutabilite]` `catalog.facade.ts:69` : `[...visibleRecipes()].sort(…)` trie une copie locale,
  pas une structure partagée. Levée motivée ; `toSorted` serait plus lisible (facultatif).
- `[altitude]` × 2 : voir « Altitude composant ».

Seuils d'altitude par défaut (le profil les fixe aux défauts universels).

**Warnings de gate** : aucun. Sorties relues en entier : aucun `warning` dans le build, le lint,
le typecheck ou les tests ; aucun bruit stderr dans `ng test`.

**Rendu compilé** : N/A. Aucun composant à sélecteur attribut, ni `shared/ui/**` touché hors
manifeste d'icônes.

**Preuve de verify runtime** : ❌ — FAIL au rendu à 375 px. Cf. `## Verify` › « Revue de PR »,
étape 7.

**Score de mutation** : N/A (profil sans outil : « Commande de mutation : à câbler »).

**Conventions Angular 20+** : ✅ — standalone, `inject()`, `input()`/`output()`, control flow
moderne, aucun `effect()`, aucun `subscribe()`. `CatalogFacade` est une facade au bon nom :
elle ne possède aucun état et n'expose que des `Signal`. Aucune arête `core → features`
ajoutée (`core/**` n'importe rien de `features/**` de nouveau). Domaine sans `@angular/*`.
Zod depuis `unknown`. Aucun `queryParamsHandling`.

**Cross-platform** : ✅ (profil `aucun`, aucun import plateforme).

**Tests** : ✅

- Fixtures par `aRecipe` et `someCriteria`.
- Aucun snapshot, aucun `getByTestId`, aucun `fireEvent`, aucun helper zone.
- `it.each` pour les cas paramétrés.
- Migration des `computed` retirés vérifiée ligne à ligne :
  - les 7 assertions de `heroRecipe` et `filteredRecipes` se retrouvent à l'identique dans
    `catalog.facade.spec.ts:76-178`, avec les mêmes données et les mêmes matchers ;
  - dans `recipe.service.spec.ts`, seuls des `setActiveCategory('Ma Liste')` de construction
    sont retirés.
- Adaptations `app.spec.ts` et `security-page.spec.ts` : seul le sélecteur de région change
  (`liveRegions` devient `toastRegions` ou `toastStackOf`), sans aucune valeur attendue
  modifiée.

**Sécurité** : ✅

- `parseCatalogQuery` part de `unknown`, et une clé inconnue est ignorée.
- Pas de recopie de `token` ni de `returnUrl` : tests et navigateur, étape 4.
- Aucun critère en stockage.

**Alignement spec** : ✅ — les fichiers du § 2 sont tous présents.

- CA1 : un seul point d'application. Bannière, Top 10, « Ma Liste », onglets, recherche et
  six carrousels dérivent de `visibleRecipes`. Seuls `favoriteRecipes`
  (`/compte/favoris`) et `recipe-detail-modal` (recettes similaires) lisent encore
  `recipes()`, conformément à Q6.
- Végétarien : catégorie, ou tag replié (NFD, retrait de `\p{M}`, minuscules) dans
  `{vegetarien, vegan, vegetalien}`.
- Écarts tracés en `## Implémentation` : `fieldset` absent pour la case seule, et `interface`
  imposée par le lint.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/components/navbar/navbar.ts` : 300 LOC et 200 lignes de template, déjà au-dessus
  des seuils (296 et 198 sur `main`). Le diff y ajoute encore. Candidats à la découpe :
  - le menu de profil (`<app-profile-menu>`) ;
  - le bloc de recherche (`<app-navbar-search>`) ;
  - la barre d'onglets.
- `row-slider.ts` : changement de type seul (`readonly Recipe[]`), qui n'aggrave rien. Non
  retenu.

**Risque résiduel** (advisory, § 8) :

- Réversibilité `continu` pour le code (rollback Vercel). Aucune migration, aucune nouvelle clé
  de stockage (check `[irreversible]` sans hit). Monitoring : « Vercel Observability (à mettre
  en place) ». Une régression visuelle qui franchirait les gates ne serait signalée que par un
  utilisateur.
- Non couvert au navigateur, faute d'API : carrousels, pastille, état vide, grille filtrée,
  région `status` du catalogue, et header **connecté** à 375 et 320 px. Ces points ne sont
  couverts qu'en jsdom, avec la règle axe `color-contrast` coupée.

**Points à corriger** :

_Bloquant_

1. **`src/app/components/navbar/navbar.ts:116`** (`<app-catalog-filters />` dans la rangée
   d'actions), avec `src/app/features/recipes/ui/catalog-filters.ts:15-20`. Gravité :
   **bloquante**.
   - **Défaut** : régression visuelle à 375 px, le viewport de référence du profil. L'insertion
     du bouton élargit la rangée de droite de 36 px, si bien que « Rechercher » (x 169–189)
     recouvre la fin du logo « RECETTEFLIX » (x 189.5). Avec un critère actif, le bouton
     « Filtres » et son badge (x 181–235) le recouvrent aussi. Sans ce bouton, la recherche est
     à x 205 et rien ne se chevauche.
   - **Correction attendue** : rendre au header sa place sous `sm`, sans retirer le bouton.
     Pistes possibles :
     - logo compacté sous `sm` ;
     - écarts ou paddings réduits de la rangée d'actions ;
     - `min-w-0` et troncature sur le bloc logo.
   - **À vérifier ensuite au navigateur**, à 375 **et** 320 px :
     - non connecté **et** connecté (avatar) ;
     - avec 0 critère **et** avec le badge ;
     - après le défilement (header `backdrop-blur`).

_Non bloquants (à traiter dans la même boucle de préférence, sinon à tracer)_

2. **`src/app/features/recipes/catalog.facade.ts:115-120`** (`writeCriteria`). Gravité :
   **mineure**, défaut de **plan** (§ 5, prescription `replaceUrl: isCatalogueUrl(base)`), à
   remonter à `architect`.
   - **Défaut** : `replaceUrl` est calculé sur la base de la commande, c'est-à-dire la cible de
     la navigation **en cours**. Depuis une autre page, deux changements faits avant la fin de la
     première navigation suffisent : le second voit une base `/?…` et part en
     `replaceUrl: true`. Il annule la première navigation, qui n'a encore rien poussé, puis
     **remplace** l'entrée de la page d'origine. Retour ne ramène alors plus à `/compte`
     (`router` : `isCurrentPathEqualTo(path) || replaceUrl ? replaceState : pushState`).
     Non reproduit par un test : il s'agit d'une analyse de code.
   - **Correction attendue** : garder la base de **contenu** sur
     `currentNavigation()?.extractedUrl ?? lastSuccessfulNavigation()?.finalUrl`, mais
     décider `replaceUrl` sur l'URL réellement affichée
     (`lastSuccessfulNavigation()?.finalUrl`).
   - **Test de régression** : deux `HTMLElement.click()` dans la même tâche depuis `/compte`
     doivent donner une entrée poussée, puis Retour doit ramener à `/compte`.
3. **`src/app/features/recipes/ui/catalog-results.ts:31-37`**. Gravité : **informative**.
   - **Défaut** : le bouton « ✕ Réinitialiser les filtres » de l'en-tête n'a pas de style
     `focus-visible`, et son texte est en `zinc-400`. Ce défaut existait sur `main` : il est
     déplacé, pas introduit. Le bouton porte désormais plus de responsabilités (il efface aussi
     les critères), d'où l'intérêt d'un contour cohérent avec ses voisins.
   - **Correction attendue** : facultative dans cette PR. Sinon, la tracer.
