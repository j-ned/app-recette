# 018 — Hero d'accueil pour les visiteurs non connectés

## Description

### Contexte

Un visiteur non connecté qui ouvre RecetteFlix arrive sur `CatalogPage` (route `''`) :

- une bannière (`app-hero-banner`) qui met en avant **une recette** du catalogue ;
- puis les rangées « Tendances actuelles », « Top 10 des recettes aujourd'hui », « Prêt en
  20 minutes ».

C'est l'écran d'un habitué. Rien ne dit au nouveau venu ce qu'est l'application, à qui elle
s'adresse, ni pourquoi créer un compte. Les vidéos TikTok et Reels envoient du trafic vers cette
page : un visiteur qui ne comprend pas la promesse en quelques secondes repart.

Le `<title>` et la meta description de `src/index.html` portent un autre message (« Le Streaming
de vos Meilleures Recettes », « l'expérience visuelle Netflix ») : ils ne disent rien de la
famille et citent une marque tierce, alors qu'un rebranding est prévu (profil projet).

Le produit a déjà tout ce que la promesse annonce :

- import d'une recette depuis un site (`/recettes/nouvelle?import=1`) ;
- groupes privés rejoints par lien d'invitation (spec 013) ;
- recettes de groupe visibles des seuls membres (spec 014) ;
- suppression du compte et de ses données (spec 003).

### Cible et message (validés par l'utilisateur le 2026-12-04)

**Avatar** : un parent de 30 à 45 ans, qui cuisine en semaine et qui « garde » les recettes de la
famille. Elles sont éparpillées : carnet manuscrit, photos floues, captures d'écran, messages
WhatsApp.

**Situations vécues** :

- 18 h 30, le frigo ouvert : « on mange quoi ce soir ? » ;
- il rappelle sa mère pour la quatrième fois : « tu mettais combien de beurre déjà ? » ;
- la recette vue en vidéo et enregistrée il y a trois semaines est introuvable ;
- sa grand-mère vieillit et ses recettes ne sont écrites nulle part (douleur principale).

**Ce qu'il ressent** : charge mentale, agacement de chercher, peur de perdre ce qui ne se remplace
pas.

**Proposition de valeur** : toutes les recettes de la famille au même endroit, partagées avec ses
proches.

**Objections à lever** :

| Objection                           | Réponse portée par la page                                               |
| ----------------------------------- | ------------------------------------------------------------------------ |
| « Encore une app »                  | Gratuit ; une recette s'importe depuis un lien                           |
| « J'ai déjà les sites de recettes » | Ici ce sont vos recettes et celles de vos proches, pas celles d'inconnus |
| « Ma famille ne s'inscrira pas »    | On l'invite par un lien dans un groupe privé                             |
| « Et mes données ? »                | Groupes privés ; compte supprimable à tout moment                        |

**Une fois le problème résolu** : la recette de mamie est sur le téléphone, et toute la famille
complète le carnet.

### Texte du hero (validé par l'utilisateur le 2026-12-04)

Vouvoiement, comme le reste de l'interface.

> **Titre** : Les recettes de votre famille méritent mieux qu'un carnet qui jaunit.
>
> **Sous-titre** : Importez une recette depuis un lien, partagez-la avec vos proches dans un
> groupe privé, et ne demandez plus jamais « tu mettais combien de beurre déjà ? ».
>
> **Action principale** : Créer mon carnet de famille — c'est gratuit
>
> **Action secondaire** : Explorer les recettes
>
> **Trois arguments courts sous les actions** (une ligne chacun) :
>
> - Importez en un clic une recette trouvée sur un site.
> - Invitez votre famille par un simple lien, dans un groupe privé.
> - Vos recettes restent les vôtres : compte supprimable à tout moment.

Contraintes de rédaction :

- aucun concurrent cité nommément (risque de publicité comparative, déjà appliqué aux vidéos) ;
- aucun chiffre non mesuré (nombre d'utilisateurs, de recettes, note) — même règle que la
  spec 017 ;
- pas de reprise du vocabulaire ni de la mise en page de la page d'accueil Netflix pour les
  non-abonnés.

### Critères d'acceptation

- **CA1 — Visiteur** : un visiteur non connecté (`SessionStore` à `anonymous`) qui ouvre `/` voit
  le hero avec le titre, le sous-titre, les deux actions et les trois arguments.
- **CA2 — Connecté** : un utilisateur connecté (`authenticated`) ne voit jamais le hero ; son
  accueil est identique à aujourd'hui (bannière de recette puis rangées).
- **CA3 — Pas de flash** : tant que la session est en `loading`, le hero ne s'affiche pas. Un
  utilisateur connecté ne le voit à aucun moment, même brièvement, au chargement de la page. Le
  passage de `loading` à `anonymous` ne provoque pas de saut de mise en page visible sous le
  pli (le plan technique dit comment).
- **CA4 — Action principale** : « Créer mon carnet de famille » mène à `/inscription`. Le retour
  après inscription est fixé par le plan technique, sans open redirect (valeur interne figée,
  jamais lue depuis l'URL telle quelle).
- **CA5 — Action secondaire** : « Explorer les recettes » amène le visiteur aux rangées du
  catalogue sur la même page, sans rechargement ; le focus clavier suit.
- **CA6 — Catalogue toujours public** : le visiteur voit toujours les rangées du catalogue sous
  le hero, sans avoir à se connecter (décision de la spec 002 : lecture publique).
- **CA7 — États du catalogue** : le hero ne s'affiche que dans l'état `home` du catalogue. Les
  états `results` (filtres, spec 010), `empty-catalogue`, `unavailable` et `loading` restent
  inchangés pour tout le monde.
- **CA8 — Mobile** : sur un écran de 375 px de large, le titre, le sous-titre et l'action
  principale tiennent dans le premier écran, sans défilement horizontal ni texte coupé.
- **CA9 — Accessibilité** :
  - le hero est une `section` nommée par son titre ; le titre est l'unique `h1` de la page pour
    un visiteur ;
  - les deux actions sont des liens (navigation), avec un nom visible et `:focus-visible` ;
  - toute animation respecte `prefers-reduced-motion` ;
  - contraste AA du texte sur le fond ;
  - axe ne relève aucune violation sur le composant.
- **CA10 — Métadonnées** : le `<title>` et la meta description de `src/index.html` portent la même
  promesse que le hero et ne citent plus Netflix. Texte proposé :
  - titre : « RecetteFlix — Les recettes de votre famille, au même endroit » ;
  - description : « Rassemblez les recettes de votre famille, importez-les depuis un lien et
    partagez-les avec vos proches dans un groupe privé. Gratuit. »
- **CA11 — Non-régression** : bannière de recette, rangées, favoris locaux du visiteur
  (localStorage), filtre « Qui cuisine ce soir ? » et ouverture d'une fiche fonctionnent comme
  avant pour les deux types de session.

### Hors périmètre

- Rendu serveur ou prerender de la page (l'application est rendue côté client) ; SEO au-delà du
  `<title>` et de la meta description.
- Page d'atterrissage séparée (`/bienvenue` ou autre) : le hero vit sur `/`.
- Tests A/B, mesure du taux de conversion (relève de la spec 005 analytics).
- Hero personnalisé selon la source du trafic (TikTok, Instagram).
- Mise à jour des vidéos et légendes déjà programmées dans Metricool ; l'alignement des prochains
  posts sur ce message se fait hors code.
- Rebranding (nom, logo) : le hero utilise le nom et le logo actuels.

### Questions ouvertes (tranchées par l'utilisateur le 2026-12-04 : recommandations retenues, voir § 10 du plan)

1. **Place du hero** : remplace-t-il la bannière de recette pour le visiteur, ou s'empile-t-il
   au-dessus ? Recommandation : il la **remplace** — deux blocs de 70–80 vh à la suite repoussent
   le catalogue trop loin, surtout sur mobile.
2. **Retour après inscription** : `/` (le catalogue) ou `/groupes` (créer tout de suite le groupe
   de famille) ? Recommandation : `/groupes`, cohérent avec la promesse « invitez votre famille ».
3. **Visuel** : photo de fond (laquelle, quelle licence) ou fond uni avec le logo cocotte ? Une
   photo de famille Unsplash pose la même question de licence que les photos des recettes.
4. **Fermeture** : le visiteur peut-il masquer le hero (mémorisé en localStorage) ?
   Recommandation : non dans cette spec — la bannière disparaît dès qu'il est connecté.

## Plan technique

Aucun ADR : pas de nouvelle abstraction transverse, pas de dépendance, pas de changement de
stratégie de rendu. Les décisions ci-dessous sont locales à l'accueil.

Vérifié dans le code :

- `SessionStore.state()` part de `loading` et ne quitte cet état qu'une fois, au premier
  `refresh()` (`anonymous` ou `authenticated`) ; `markSignedOut()`/`signOut()` passent directement
  à `anonymous`. `loading` n'existe donc qu'au démarrage de l'application.
- Un échec de `getSession` (réseau, réponse invalide) donne `anonymous` (`session.store.ts`).
- `/inscription` lit `returnUrl` via `safeReturnUrl` puis `withoutSignInMarker`
  (`sign-up-page.ts`) : chemin interne seulement, `//x`, `/\x`, tabulations refusés → `/`. La
  valeur part en `callbackURL` du lien de vérification ; le serveur a `requireEmailVerification`
  et `autoSignInAfterVerification` (`server/auth/auth.ts`) : le clic sur le lien connecte puis
  amène sur la valeur. Le lien « Se connecter » de la page d'inscription conserve `returnUrl`.
- Précédent du lien d'inscription avec retour figé : dans `EmptyCatalogue`,
  `publishReturn = { returnUrl: '/recettes/nouvelle' } as const`. Le hero suit ce précédent.
- Les titres des rangées (`row-slider.ts`) sont des `h2`. La bannière porte l'unique `h1` de
  l'accueil aujourd'hui ; la navbar n'a pas de titre.
- Landmarks : `app.html` porte `header` (navbar), `main`, `footer`. Le hero ne réémet aucun
  landmark de page (ni `header`, ni `main`, ni `footer`) ; c'est une `section` nommée (région).
- Router sans `withInMemoryScrolling` : un `routerLink` avec `fragment` ne fait défiler ni ne
  déplace le focus. Pas de `withInMemoryScrolling` ajouté (portée globale, hors besoin).
- Directive existante `FocusOnArrival` (`features/account/ui/focus-on-arrival.ts`) : focus au
  premier rendu, ne sert pas ici (focus sur action, pas à l'arrivée).

### 1. Architecture

```
SessionStore.state().status ─┐
RecipeService.catalogueState ├─► catalogView({ catalogue, refined, visibleCount, session })  [domaine pur]
CatalogFacade.refined/visible┘        │
                                       ▼
CatalogPage  @switch (view().kind)
  'loading'         → <app-catalogue-skeleton />            (inchangé ; couvre aussi « session inconnue »)
  'home' + visitor  → <app-visitor-hero (explore)="focusCatalogue()" />
                      <h2 #catalogueStart id="catalogue" tabindex="-1" class="sr-only …">Recettes du catalogue</h2>
                      rangées (inchangées)
  'home' + member   → <app-hero-banner …/> + rangées       (strictement identique à aujourd'hui)
  autres états      → inchangés
```

**Décision CA3 (pas de flash, pas de saut)** : la session inconnue est traitée comme un catalogue
pas encore prêt. `catalogView` reçoit le statut de session ; quand l'issue serait `home` et que la
session est `loading`, la vue est `loading` (squelette existant, inchangé). Conséquences :

- un connecté ne voit jamais le hero : le hero n'est rendu que pour `home` + `anonymous` ;
- aucune rangée, ni bannière, ni hero n'est peinte avant que la session soit connue : rien ne
  peut sauter, on passe du squelette au contenu comme aujourd'hui au chargement du catalogue ;
- le hero reprend la hauteur minimale du bloc haut du squelette et de la bannière
  (`clamp(500px, 70vh, 850px)`, `clamp(500px, 80vh, 850px)` dès `sm`) en `min-h`, pas en `h` :
  à hauteur égale au squelette, les rangées arrivent au même endroit ; le hero ne grandit que si
  son texte l'exige (écrans étroits), sans jamais couper le texte (CA8) ;
- `results`, `empty-catalogue`, `unavailable` ne dépendent pas de la session (CA7) : l'ordre des
  tests de `catalogView` reste celui d'aujourd'hui, la session n'intervient qu'en dernier, juste
  avant `home`.

Rejeté : un emplacement vide de hauteur fixe pendant `loading`. La bannière (connecté) et le hero
(visiteur, texte plus long) n'ont pas la même hauteur de contenu sur mobile ; la réserve
tomberait juste pour l'un des deux seulement et les rangées bougeraient pour l'autre, de façon
visible à 375 px où elles commencent dans le premier écran.

**Décision CA5 (Explorer les recettes)** : lien `<a href="#catalogue">` (vrai lien : nom visible,
clic milieu, Entrée au clavier). Le hero émet `explore` et annule la navigation par défaut ;
`CatalogPage` focalise son `h2` `#catalogueStart` (`tabindex="-1"`, `sr-only`,
`scroll-mt-24` pour ne pas finir sous la navbar fixe). `focus()` fait défiler instantanément :
pas de défilement animé, donc rien à faire pour `prefers-reduced-motion`. Pas de navigation du
router, pas de changement d'URL, pas de rechargement. Le `h2` n'existe que pour le visiteur
(CA2 : l'arbre d'accessibilité du connecté reste identique) ; le tabulateur suivant mène à la
première carte de la première rangée.

Pourquoi une sortie plutôt qu'une référence d'élément passée au hero : la cible vit dans le gabarit
de la page, le hero n'a pas à connaître la structure de la page ; `viewChild` dans la page est le
seul lien.

**Pas de presenter** : `VisitorHero` est purement présentationnel (texte fixe, deux liens, une
sortie), zéro dérivation. La seule dérivation (quel accueil montrer) est dans `catalogView`,
fonction pure déjà testée unitairement.

**Pas de sous-composants** : un seul bloc de ~60 lignes de gabarit, trois arguments en `@for` sur
une constante `readonly`. Le découper serait de l'indirection.

### 2. Fichiers à créer / modifier

| Fichier                                                | Rôle                                                                                                                                                                                                                             |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/features/recipes/domain/catalog-view.ts`      | `CatalogView` devient une union discriminée ; `catalogView` prend `session` (§ 3).                                                                                                                                               |
| `src/app/features/recipes/domain/catalog-view.spec.ts` | Nouveaux cas session ; cas `home` existants complétés par `audience` (contrat changé, § 8).                                                                                                                                      |
| `src/app/features/recipes/ui/visitor-hero.ts` (créé)   | `VisitorHero`, sélecteur `app-visitor-hero` : section, `h1`, sous-titre, deux liens, trois arguments, sortie `explore`.                                                                                                          |
| `src/app/features/recipes/ui/action-classes.ts` (créé) | `PRIMARY_ACTION_CLASS`, `SECONDARY_ACTION_CLASS` : classes sorties de `EmptyCatalogue`, partagées avec le hero (précédent : `groups/ui/secondary-button.ts`). Ajout de `text-center` (libellé du hero sur deux lignes à 375 px). |
| `src/app/features/recipes/ui/empty-catalogue.ts`       | Consomme les deux constantes (refactor sous vert, aucun changement visible).                                                                                                                                                     |
| `src/app/features/recipes/ui/catalog-page.ts`          | Passe `session` à `catalogView` ; branche `home` en `@if (view().audience === 'visitor')` hero + `h2` cible / sinon bannière ; `viewChild('catalogueStart')` + `focusCatalogue()`.                                               |
| `src/app/features/recipes/ui/catalog-page.spec.ts`     | Tests des tranches ; tests existants de la bannière passés en session connectée (T0).                                                                                                                                            |
| `src/app/app.spec.ts`, `src/app/app-icons.spec.ts`     | Tests existants qui attendent la bannière avec une session visiteur : passés en session connectée (T0).                                                                                                                          |
| `src/index.html`                                       | `<title>` et meta description (CA10, texte exact de la spec).                                                                                                                                                                    |

Non modifiés : `hero-banner.ts`, `session.store.ts`, `sign-up-page.ts`, `app.routes.ts`,
`app.config.ts`, `catalogue-skeleton.ts`.

### 3. Modèles de données

```ts
type SessionStatus = 'loading' | 'anonymous' | 'authenticated'; // local à catalog-view.ts, pas d'import Angular dans domain/
export type CatalogView =
  | { readonly kind: 'unavailable' | 'loading' | 'empty-catalogue' | 'results' }
  | { readonly kind: 'home'; readonly audience: 'visitor' | 'member' };
```

`catalogView({ catalogue, refined, visibleCount, session })` : ordre actuel inchangé, puis
`session === 'loading'` → `{ kind: 'loading' }`, `anonymous` → `home/visitor`,
`authenticated` → `home/member`. Le littéral de `SessionStore.state().status` est assignable sans
cast. `resultsAnnouncement` ne lit que `kind` : inchangé. Contrainte « hero seulement en `home` »
encodée dans le type (pas d'`audience` hors `home`), pas en garde runtime.

Retour d'inscription : constante `{ returnUrl: '/groupes' } as const` dans `VisitorHero`, jamais
lue depuis l'URL (CA4). Le lien rendu est `/inscription?returnUrl=%2Fgroupes`.

Arguments : `readonly` tableau `as const` de trois chaînes dans le composant.

Textes exacts (apostrophe typographique `’`, comme le reste de l'interface ; `qa` interroge ces
chaînes telles quelles) :

- `h1` : « Les recettes de votre famille méritent mieux qu’un carnet qui jaunit. »
- sous-titre : « Importez une recette depuis un lien, partagez-la avec vos proches dans un groupe
  privé, et ne demandez plus jamais « tu mettais combien de beurre déjà ? ». » (guillemets
  français avec espaces insécables, comme dans la spec)
- action principale : « Créer mon carnet de famille — c’est gratuit »
- action secondaire : « Explorer les recettes »
- arguments : les trois lignes de la Description, apostrophes en `’`.
- cible du focus : `h2` « Recettes du catalogue ».

### 4. Réactivité

Aucun nouvel état. `CatalogPage.view` (`computed`) lit en plus `session.state().status`. Le hero
ne lit aucun signal : ses entrées sont fixes. `viewChild<ElementRef<HTMLElement>>('catalogueStart')`
lu au clic seulement (pas d'`effect`).

### 5. État partagé & coordination

Signals locaux. `SessionStore` (existant, root) est lu par la page, pas par le hero : le hero ne
connaît pas la session, la page décide (comme `EmptyCatalogue` reçoit `session` en entrée). Aucun
store, facade ni gateway créé.

### 6. Présentation, a11y, mobile

- **Structure** : `<section aria-labelledby="visitor-hero-title">` → `<h1 id="visitor-hero-title">`.
  Pour le visiteur, l'unique `h1` de la page est celui du hero (la bannière n'est pas rendue).
- **Liens** : `<a routerLink="/inscription" [queryParams]>` et `<a href="#catalogue" (click)>`,
  classes `PRIMARY_ACTION_CLASS` / `SECONDARY_ACTION_CLASS` (portent déjà
  `focus-visible:outline-2 outline-white`). Les `hover:` de Tailwind v4 sont déjà sous
  `@media (hover: hover)`.
- **Fond (choix provisoire, décision 3)** : aucune photo. Couche décorative unique, `aria-hidden`,
  isolée dans un seul `div` en tête du gabarit pour être remplaçable :
  `bg-zinc-950` + dégradé `from-red-950/60` vers `zinc-950`. Logo `logo-cocotte.svg` en filigrane,
  `alt=""`, `hidden lg:block`, à droite, **hors** de la colonne de texte (`max-w-2xl`), donc sans
  effet sur le contraste.
- **Contraste (calculé, oklch Tailwind v4 → sRGB, formule WCAG 2.x, composition alpha en sRGB
  encodé)** — script : conversion `oklch → OKLab → sRGB linéaire`,
  `L = 0,2126 R + 0,7152 G + 0,0722 B`, ratio `(L1 + 0,05) / (L2 + 0,05)` :

  | Texte                                | Fond le plus clair du dégradé | Ratio | Seuil    |
  | ------------------------------------ | ----------------------------- | ----- | -------- |
  | blanc (`h1`)                         | `red-950` pur `#460809`       | 16,14 | 4,5 (AA) |
  | `zinc-300` (sous-titre)              | `red-950` pur                 | 10,92 | 4,5      |
  | `zinc-400` (arguments)               | `red-950` pur                 | 6,14  | 4,5      |
  | blanc sur bouton `red-600` `#e7000b` | —                             | 4,76  | 4,5      |
  | blanc sur bouton `red-700` (survol)  | —                             | 6,42  | 4,5      |

  Calcul fait sur `red-950` opaque, plus clair que `red-950/60` sur `zinc-950` (18,17 / 12,29 /
  6,91) : la marge couvre toute position dans le dégradé. Un changement de fond (photo) invalide
  ce tableau : à recalculer sur le pixel le plus clair derrière le texte.

- **Mouvement** : aucune animation ni transition de mouvement dans le hero. Les liens gardent les
  transitions de couleur des classes partagées (pas de mouvement).
- **Mobile (CA8)** : colonne unique `px-4`, `pt-24` (navbar fixe), `pb-20 sm:pb-32 md:pb-40`
  (les rangées remontent de `-mt-8`…`-mt-24` sur le hero) ; `h1` `text-3xl sm:text-5xl
text-balance`, sous-titre `text-base` ; actions en `flex-col sm:flex-row`, liens pleine largeur
  sous `sm` (`items-stretch`), libellés autorisés à passer à la ligne (aucun `whitespace-nowrap`,
  aucun `overflow-hidden` ni `line-clamp` sur le texte) ; ordre : titre, sous-titre, actions,
  arguments. Que titre + sous-titre + action principale tiennent dans 667 px n'est **pas**
  démontrable en jsdom : preuve exigée de `angular-expert` par capture navigateur à 375×667 (et
  `document.documentElement.scrollWidth <= 375`), pas par estimation.

### 7. Bibliothèques

Aucun ajout.

### 8. Stratégie de test (contrat pour `qa`)

Harnais existants : `openCatalog`/`mountCatalog` et `answerSession(httpMock, null | aSessionBody())`
dans `catalog-page.spec.ts` ; `startAppAt` dans `app.spec.ts`. Requêtes par rôle et nom ; axe via
`axe-core` comme les tests existants de la page.

**Contrat changé (à traiter explicitement, jamais en relâchant une assertion)** : aujourd'hui la
plupart des tests de l'accueil répondent `answerSession(httpMock, null)` (visiteur) et attendent la
bannière (`h1` = titre de recette, boutons « Cuisiner », « Détails », bouton favori du héros). Après
ce changement, la bannière est réservée au connecté. Règle :

- un test qui vérifie la **bannière** passe en session connectée (`aSessionBody()`, et répondre
  aux favoris de compte comme `openCatalog(..., aSessionBody(), [])` le fait déjà) ; ses assertions
  ne changent pas ;
- un test qui vérifie les **favoris locaux du visiteur via le bouton du héros**
  (`heroButtonOf`, `app-icons.spec.ts` cas `favorites: null`) n'a plus d'objet sous cette forme :
  il est réécrit sur le bouton favori d'une **carte de rangée** pour le visiteur (CA11 : favoris
  locaux toujours fonctionnels), et le cas bannière est gardé en session connectée ;
- un test qui détecte l'état « rempli » par le `h1` de la recette (`visibleStates`, `level1Titles`)
  en visiteur s'appuie désormais sur le `h1` du hero, ou passe en connecté — au choix de `qa`,
  tracé dans le journal de la tranche.

Fichiers concernés connus : `catalog-page.spec.ts`, `app.spec.ts`, `app-icons.spec.ts`. `qa`
confirme la liste exhaustive par une exécution (les tests rouges après T1 sans T0 sont la liste).

### Tranches

- **Tranche 0 — préalable, sans changement de comportement** : les tests existants qui attendent
  la bannière passent en session connectée selon la règle ci-dessus. Vert avant et après (la
  bannière s'affiche aujourd'hui pour les deux sessions) ; c'est la seule tranche qui n'est pas
  vue rouge, et c'est voulu : elle déplace un contrat, elle n'en ajoute pas. Les tests de favoris
  du visiteur via le héros sont réécrits sur les cartes de rangée dans la même tranche.
- **Tranche 1 — le visiteur voit le hero, le connecté la bannière, personne ne voit rien tant que
  la session est inconnue** : `catalogView` (session, union) + `VisitorHero` (section, `h1`,
  sous-titre, deux liens, trois arguments) + branchement dans `CatalogPage`. Tests :
  `catalog-view.spec.ts` (session `loading` → `loading` ; `anonymous` → `home/visitor` ;
  `authenticated` → `home/member` ; `unavailable`, `results`, `empty-catalogue` identiques quelle
  que soit la session) ; `catalog-page.spec.ts` : visiteur → région nommée par le titre, unique
  `h1`, deux liens par nom, trois arguments, pas de bannière ; connecté → bannière, pas de région
  hero, pas de `h2` « Recettes du catalogue » ; catalogue répondu mais session sans réponse →
  statut de chargement, ni hero ni bannière, puis réponse `null` → hero ; filtre affiné visiteur →
  résultats sans hero ; axe sans violation sur l'accueil visiteur. Refactor sous vert : extraction
  de `action-classes.ts` et consommation par `EmptyCatalogue`.
- **Tranche 2 — retour après inscription** : le lien « Créer mon carnet de famille — c’est
  gratuit » a pour `href` `/inscription?returnUrl=%2Fgroupes` ; dans `app.spec.ts`, le clic mène
  à la page d'inscription (titre de la page) et son lien « Se connecter » conserve
  `returnUrl=%2Fgroupes`. Rouge si T1 a rendu un lien sans retour.
- **Tranche 3 — « Explorer les recettes » amène au catalogue, le focus suit** : clic souris et
  Entrée au clavier → `document.activeElement` est le `h2` « Recettes du catalogue » ;
  `router.url` reste `/`, aucune navigation (pas de `NavigationStart` observé), le lien a toujours
  le nom visible « Explorer les recettes ».
- **Tranche 4 — métadonnées** : `<title>` et meta description de `src/index.html` (CA10). Pas de
  test unitaire possible : TestBed ne rend pas `index.html`. Preuve : `pnpm build` puis lecture du
  `<title>` et de la meta dans `dist/app-recette/browser/index.html` (sortie collée), et
  `grep -i netflix` vide sur ce fichier.

CA8 (375 px) et rendu visuel : capture navigateur par `angular-expert` en fin de T1 (§ 6), hors
Vitest. Mutation : commande non câblée au profil, étape tracée comme sautée.

### 9. Risques & retour arrière

- Si `get-session` reste pendant (pas de délai côté client), l'accueil reste sur le squelette.
  Ce n'est pas un risque nouveau : le catalogue (`RecipeService.catalogue`, `rxResource`) attend
  déjà la session avant de partir, donc `GET /api/recipes` suit `get-session` (corrigé le
  2026-12-04 après le RED de T1 ; le plan disait à tort que les deux requêtes partaient en
  parallèle). Un échec de `get-session` donne `anonymous` : un connecté dont la session ne se lit pas
  verra le hero (cohérent avec le reste de l'app qui le traite déjà en visiteur).
- T0 touche beaucoup de tests existants : risque de relâcher une assertion en passant. Revue :
  le diff de T0 ne doit changer que la session et les cibles des favoris visiteur, jamais une
  valeur attendue.
- Retour arrière : revert de la PR. Ni migration, ni clé `localStorage`, ni route ajoutée.

### 10. Décisions de l'utilisateur

Les quatre hypothèses ci-dessous ont été validées telles quelles par l'utilisateur le 2026-12-04,
ainsi que le texte du hero. Les variantes restent notées pour un changement ultérieur.

1. **Le hero remplace la bannière pour le visiteur.** Si la réponse est « il s'empile au-dessus » :
   la bannière est rendue aussi pour le visiteur sous le hero ; son titre doit alors passer en
   `h2` pour le visiteur (CA9 : un seul `h1`), donc `HeroBannerComponent` reçoit un niveau de titre
   en entrée ; T0 disparaît (les tests de bannière visiteur restent valides) ; la décision CA3 et
   le hero inchangés ; le catalogue descend d'environ deux écrans sur mobile.
2. **Retour après inscription : `/groupes`.** Si `/` : la constante devient `{}` (pas de
   `returnUrl`, `returnUrlQuery` omet déjà `/`) et le `href` attendu en T2 devient `/inscription`.
   Toute autre valeur interne : changer la seule constante et l'attendu de T2.
3. **Visuel : fond sans photo (dégradé zinc/rouge + logo cocotte en filigrane ≥ `lg`).** Si une
   photo est choisie : remplacer la couche décorative (un seul `div`) par une `<img alt="">` sous
   un voile sombre ; fournir la licence ; **recalculer** le contraste du § 6 sur la zone la plus
   claire derrière le texte ; ajouter `width`/`height` ou `aspect-ratio` pour ne pas créer de saut
   au chargement de l'image (CA3).
4. **Pas de fermeture du hero.** Si oui : ajouter une clé `localStorage` validée par Zod (profil :
   frontière doublable), lue par la page en plus de la session ; nouvelle tranche « le visiteur
   masque le hero » avec focus déplacé sur le `h2` cible après fermeture ; une valeur de plus dans
   la liste des clés `localStorage` du profil.

## Plan de test

### Préalable (tranche 0) — tests de la bannière passés en session connectée

Aucun test neuf, aucun rouge attendu : le contrat « bannière » est déplacé vers le connecté avant
que la tranche 1 le retire au visiteur. Liste établie par lecture de chaque test qui ouvre l'accueil
en visiteur (`answerSession(…, null)`, `openCatalog(reply)` sans session, `startAppAt('/')`,
`openCatalogue(null)`) et y lit la bannière : `h1` = titre de recette, `app-hero-banner`, bouton
favori du héros, badges comptant celui de la bannière. Une sonde (rendre la bannière au seul
connecté le temps d'un run, puis revenir) a été refusée par les permissions de la session ; la
liste n'est donc pas confirmée par exécution : un rouge hors liste au GREEN de la tranche 1
relève de ce balayage, à rendre à `qa`.

Passés en session connectée (`aSessionBody()`), assertions et valeurs attendues inchangées :

- `catalog-page.spec.ts` :
  - « recharge le catalogue quand … clique « Réessayer » » (titre : « le visiteur » devient
    « l’utilisateur », le test tournant désormais en connecté) et « affiche le catalogue quand le
    rechargement réussit après « Réessayer » » ;
  - « montre seulement l’état « $state » après $cas » (`it.each`, 3 cas : l'état « rempli » se lit
    au `h1` de la bannière ; choix tracé : connecté plutôt que `h1` du hero, pour garder les
    valeurs attendues) ;
  - « passe du chargement au catalogue rempli sans afficher l’écran vide entre les deux » (+
    `answerAccountFavorites` après la session, sinon la lecture des favoris du compte reste en vol
    et bloque `whenStable`) ;
  - « profil actif » (2 tests) : favoris servis par le compte
    (`PROFILE_CATALOGUE_FAVORITES` en 3ᵉ argument de `openCatalog`) au lieu du `localStorage`, retiré
    du `beforeEach` (en connecté, des favoris d'appareil déclenchent une fusion `POST` non répondue) ;
    mêmes favoris, même bannière, mêmes rangées attendues ;
  - « signale le profil filtrant par une pastille au-dessus de la bannière », « remet « Chef de
    Famille », le mémorise … depuis la pastille », « remet « Chef de Famille » et rend l’accueil
    depuis le bouton de l’état vide » ;
  - critères de l'adresse : `openCatalogAt` prend la session en 3ᵉ paramètre (défaut `null`) ;
    connectés : « garde l’accueil et tout le catalogue pour une adresse aux critères invalides »,
    « efface critères, onglet et recherche depuis l’état vide … », « efface aussi les critères
    depuis « ✕ Réinitialiser les filtres » de l’en-tête » ;
  - score dans la bannière (2 tests) et « ne présente aucune violation axe avec une bannière et
    des cartes notées et nouvelles » (la liste des badges lus compte celui de la bannière) ;
  - « fait entendre le même score sur la carte du carrousel et dans la fiche qu’elle ouvre » (les
    trois « 80% Recommandé » du carrousel comptent la bannière).
- `app.spec.ts` : « affiche le catalogue dans la région principale sur / » et « montre le
  catalogue non filtré pour des critères invalides ».
- `app-icons.spec.ts` : « remplit l’icône de lecture des boutons qui lancent le mode cuisine »
  (`openCatalogue([])` : membre sans favori). Le cas `favorites: null` cité au plan n'existe pas
  dans ce fichier (les deux cas du `it.each` « Ma liste » sont déjà connectés).

Favoris du visiteur réécrits sur les cartes de rangée (`catalog-page.spec.ts`, bloc « Ma liste ») :
`rowCardButtons`/`rowCardStates` ne gardent que les boutons rendus dans `app-row-slider`.

- « ajoute une recette à « Ma Liste » depuis une carte de rangée et toutes ses cartes
  l’indiquent » (ex « ajoute la recette du héros … ») : clic sur la première carte « Tarte Tatin ».
- « retire la recette de « Ma Liste » depuis une carte … » : même scénario, lu sur les cartes.
- **Écart à la règle « aucune valeur attendue ne change », à relire** : la cible n'étant plus la
  même, les tableaux attendus perdent l'entrée du bouton de la bannière — Tatin
  `['false', 'false', 'false']` → `['false', 'false']` et `['true' ×4]` → `['true' ×3]` (deux
  tests). Chaque bouton restant garde sa valeur ; Curry (`['false', 'false']`, sans bannière) et
  `storedFavoriteIds()` (`['tatin']`) sont inchangés.
- Le cas bannière est gardé en connecté par le test existant, inchangé, « montre les favoris du
  compte et annule l’ajout que le serveur refuse » (`heroButtonOf`). Les tests visiteur qui ne lisent
  pas la bannière (axe avec favoris, région de statut, axe pastille, icônes du catalogue visiteur,
  axe des écrans `/`) restent en visiteur : ils jugeront l'accueil avec le hero.

Preuve : `pnpm test` (hors `catalog-view.spec.ts`, voir tranche 1) avec `--filter` excluant le
bloc neuf « accueil du visiteur » : **1 failed / 3105 total**, 3096 passed, 8 skipped (le bloc
filtré) ; l'échec est un dépassement de 5 s de `conversations-page.spec.ts` (fichier non touché),
vert relancé seul (34 / 34) et vert dans le run complet suivant. Les trois fichiers touchés seuls :
157 passed / 157 total.

### Tranche 1 — le visiteur voit le hero, le connecté la bannière, personne ne voit rien tant que la session est inconnue

**Domaine** — `src/app/features/recipes/domain/catalog-view.spec.ts` :

- `choisit « $kind » quand $cas, session « $session »` (`it.each`, 8 cas × 3 sessions = 24) —
  `unavailable` (affiné ou non), `results` (affiné pendant le chargement, sur catalogue vide, sur
  recettes visibles ; profil qui exclut tout), `loading` (catalogue en chargement), `empty-catalogue`
  → `{ kind }` exact, identique pour `loading`, `anonymous`, `authenticated`. Deux cas neufs
  (indisponible sans affinage, affiné sur recettes visibles) : la session ne passe jamais avant ces
  états.
- `choisit « loading » … session « loading »` → `{ kind: 'loading' }` ;
  `« home / visitor » … « anonymous »` → `{ kind: 'home', audience: 'visitor' }` ;
  `« home / member » … « authenticated »` → `{ kind: 'home', audience: 'member' }`
  (catalogue prêt, non affiné, 1 recette visible).
- `resultsAnnouncement` : les deux cas `home` construisent `{ kind: 'home', audience: 'visitor' }`
  (adaptation de type : `view()` n'accepte plus que les autres sortes) ; aucune valeur attendue
  changée.

**Page** — `catalog-page.spec.ts`, bloc « CatalogPage — accueil du visiteur » (8 tests) :

- `présente au visiteur une région nommée par son titre, seul titre de niveau 1 de la page` —
  région « Les recettes de votre famille méritent mieux qu’un carnet qui jaunit. », `SECTION`,
  `h1` de ce nom dedans, `level1Titles` = `[ce titre]` (donc pas de bannière).
- `dit au visiteur la promesse, les deux actions et les trois arguments, dans cet ordre` —
  sous-titre au texte exact (blancs normalisés : espace simple ou insécable acceptés, la spec et le
  plan divergeant sur ce point), liens « Créer mon carnet de famille — c’est gratuit » et
  « Explorer les recettes » (nom et texte visible), les trois arguments exacts, ordre du document
  titre → sous-titre → actions → arguments (§ 6). Les `href` relèvent des tranches 2 et 3.
- `montre au visiteur les rangées du catalogue sous l’accueil` — la région précède la rangée
  « Top 10 … », la carte de la recette servie est rendue (CA6).
- `montre à l’utilisateur connecté la bannière de recette, sans l’accueil du visiteur` —
  `level1Titles` = titre de la recette, aucune région hero, aucun titre « Recettes du catalogue ».
- `reste sur le chargement tant que la session est inconnue, puis montre l’accueil du visiteur` —
  session non répondue : 1 statut « Chargement des recettes… », aucun `h1`, aucune région hero ;
  puis `null` et catalogue servi → `level1Titles` = `[titre du hero]`.
- `ne montre à aucun moment l’accueil du visiteur à l’utilisateur connecté qui arrive` — aucun
  nœud ajouté au DOM ne contient le titre du hero de la montée à la fin ; bannière à l'arrivée.
- `montre au visiteur les résultats d’une recherche, sans l’accueil` — recherche « risotto » :
  seul `h1` « Résultats pour « risotto » », aucune région hero (CA7).
- `ne présente aucune violation axe sur l’accueil du visiteur` — une région hero présente, zéro
  violation WCAG 2.2 AA (contraste coupé, jsdom).

**Écart au plan, constaté dans le code** : le § 8 demande « catalogue répondu mais session sans
réponse » et le § 9 dit que les deux requêtes partent en parallèle. Ce n'est pas le cas : le
catalogue attend la session (`rxResource` dont les `params` valent `undefined` tant que la session
est `loading`, `src/app/core/services/recipe.service.ts`) ; `GET /api/recipes` n'est émis qu'après
`get-session`. L'état est donc inatteignable par la page ; le test de page part de la session
inconnue (catalogue non demandé) et la règle `session === 'loading'` → `loading` n'est épinglée
qu'au domaine. Le risque du § 9 (« squelette si `get-session` reste pendant ») existe déjà
aujourd'hui pour les deux publics : la tranche ne l'ajoute pas.

**Scaffold de type dû au GREEN** (exception du contrat `qa`) : `pnpm typecheck` et la compilation
de `ng test` échouent sur `catalog-view.spec.ts` seul, qui anticipe la forme actée au § 3 :

- `src/app/features/recipes/domain/catalog-view.ts` : `catalogView({ catalogue, refined,
visibleCount, session })` avec `session: 'loading' | 'anonymous' | 'authenticated'` (TS2345 l. 63,
  TS2353 l. 77) ;
- même fichier : `CatalogView = { readonly kind: 'unavailable' | 'loading' | 'empty-catalogue' |
'results' } | { readonly kind: 'home'; readonly audience: 'visitor' | 'member' }` (TS2353 l. 86).

`VisitorHero` n'est référencé par aucun test (la page est jugée par son DOM) : aucun symbole à
créer côté test pour lui.

Sortie :

- `pnpm test --exclude app/features/recipes/domain/catalog-view.spec.ts` (cache Angular purgé) :
  **5 failed / 3105 total**, 3100 passed. Nature : uniquement l'absence du hero —
  `TestingLibraryElementError: Unable to find an accessible element with the role "region" and
name "Les recettes de votre famille …"` (2), `Error: Aucune région d’accueil du visiteur` (garde
  du test), `AssertionError: expected [] to have a length of 1` (axe),
  `AssertionError: expected [ 'Risotto aux cèpes du serveur' ] to deeply equal [ Array(1) ]`
  (chargement puis visiteur). Aucune erreur de harnais, d'injection ni de requête.
- `catalog-view.spec.ts`, runner seul en transpilation (`pnpm exec vitest run --globals <fichier>`,
  la compilation Angular étant bloquée par le scaffold) : **3 failed / 38 total** —
  `expected { kind: 'home' } to deeply equal { kind: 'loading' }`, `… { kind: 'home', audience:
'visitor' }`, `… { kind: 'home', audience: 'member' }`.
- Verts par construction (3 + 35) : page — connecté sans hero, connecté jamais exposé au hero,
  résultats du visiteur ; domaine — les 24 cas sans session et les cas existants. Ils tueront au
  GREEN un hero montré au connecté, hors de `home`, ou une session qui passerait avant
  `unavailable`/`results`/`empty-catalogue`.
- `prettier --check` et `eslint` verts sur les 4 fichiers de test ; grep d'archéologie vide.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-12-04 17:59, 5 failed / 3105 total côté page et 3 failed / 38 total côté domaine — assertions comportementales uniquement ; typecheck rouge sur le seul scaffold dû au GREEN ci-dessus).

### Tranche 2 — retour après inscription

- `catalog-page.spec.ts`, bloc « accueil du visiteur » : `envoie le visiteur s’inscrire avec un
retour vers ses groupes` — visiteur, catalogue servi ; dans la région du hero, le lien « Créer
  mon carnet de famille — c’est gratuit » a pour `href` exact `/inscription?returnUrl=%2Fgroupes`.
- `app.spec.ts`, bloc « App — un visiteur qui crée son carnet de famille » : `ouvre l’inscription
depuis l’accueil, en gardant le retour vers les groupes jusqu’à la connexion` — `startAppAt('/')`
  visiteur, clic sur le lien dans `main`, attente du `h1` « Créer un compte » ; puis `router.url`
  = `/inscription?returnUrl=%2Fgroupes` et `href` du lien « Se connecter » (dans `main`) =
  `/connexion?returnUrl=%2Fgroupes`, en une seule égalité d'objet.

Échecs constatés (assertions uniquement) : `expected '/inscription' to be
'/inscription?returnUrl=%2Fgroupes'` ; `{ url: '/inscription', signIn: '/connexion' }` au lieu de
`{ url: '/inscription?returnUrl=%2Fgroupes', signIn: '/connexion?returnUrl=%2Fgroupes' }`. Le clic
mène bien à la page d'inscription aujourd'hui : seul le retour manque.

Aucun symbole applicatif nouveau référencé : `pnpm typecheck` vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-12-04 18:31, 5 failed / 3148 total pour les tranches 2 et 3 réunies, dont 2 pour cette tranche — assertions comportementales uniquement ; `pnpm typecheck`, `prettier --check` et `eslint` verts sur les fichiers touchés).

### Tranche 3 — « Explorer les recettes » amène au catalogue, le focus suit

`catalog-page.spec.ts`, bloc imbriqué « « Explorer les recettes » » dans « accueil du visiteur »
(l'URL jsdom est restaurée après chaque test : sans cela, un `#catalogue` laissé par un test rouge
rendrait le cas suivant vert à tort) :

- `amène le focus sur « Recettes du catalogue » $geste, sans quitter la page` (`it.each`, 2 cas :
  `au clic` via `userEvent.click`, `à la touche Entrée` via `focus()` + `{Enter}`) — une seule
  égalité d'objet : élément focalisé = `H2 Recettes du catalogue`, `router.url` = `/`, aucune
  `NavigationStart`, `location.href` jsdom inchangé (navigation par défaut annulée), texte du lien
  = « Explorer les recettes » ; puis `document.activeElement` est l'élément du `heading` niveau 2
  « Recettes du catalogue » et le lien est toujours trouvable par ce nom accessible.
- `place « Recettes du catalogue » entre l’accueil et la première rangée` — la région du hero
  précède le `h2` cible, qui précède le `h2` « Tendances actuelles sur RecetteFlix ».

Échecs constatés : `focused: 'A Explorer les recettes'` au lieu de `H2 Recettes du catalogue`, et
`href: 'http://localhost:3000/#catalogue'` au lieu de `http://localhost:3000/` (les deux cas) ;
`TestingLibraryElementError: Unable to find … heading … "Recettes du catalogue"` (placement). Aucune
erreur de harnais.

Portée des assertions du routeur : TestBed fournit un `PlatformLocation` simulé, le routeur
n'écoute donc pas le `hashchange` de jsdom. `router.url` et l'absence de `NavigationStart` sont
verts aujourd'hui ; ils tueront une implémentation qui passerait par `router.navigate` (avec
`fragment`). C'est `location.href` qui juge l'annulation de la navigation par défaut.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-12-04 18:31, 5 failed / 3148 total pour les tranches 2 et 3 réunies, dont 3 pour cette tranche — assertions comportementales uniquement ; les 3143 tests existants verts).

Sortie condensée (`pnpm ng cache clean` puis `pnpm test`, run complet) :

```
× ouvre l’inscription depuis l’accueil, en gardant le retour vers les groupes jusqu’à la connexion
× envoie le visiteur s’inscrire avec un retour vers ses groupes
× amène le focus sur « Recettes du catalogue » au clic, sans quitter la page
× amène le focus sur « Recettes du catalogue » à la touche Entrée, sans quitter la page
× place « Recettes du catalogue » entre l’accueil et la première rangée
Test Files  2 failed | 135 passed (137)
     Tests  5 failed | 3143 passed (3148)
```

## Journal des tranches

- **Tranche 0 — préalable, sans changement de comportement** : GREEN 3096 passed / 3105 total (bloc neuf de la tranche 1 filtré, 8 skipped ; 1 dépassement de délai sur `conversations-page.spec.ts`, non touché, vert relancé seul) · refactor : aucun (déplacement de contrat, aucun code applicatif). Écart à relire : deux tests de favoris visiteur ont des tableaux attendus raccourcis de l'entrée de la bannière (voir `## Plan de test`, préalable).
- **Tranche 1 — le visiteur voit le hero, le connecté la bannière, personne ne voit rien tant que la session est inconnue** : GREEN 3143 passed / 3143 total (`pnpm test` complet, sans exclusion) · refactor : classes d'action sorties de `EmptyCatalogue` dans `action-classes.ts`, importées par `EmptyCatalogue` et `VisitorHero` (2 consommateurs, `aak-checks.sh symbol-usage`), `text-center` ajouté ; aucun fichier de test modifié. Le lien principal pointe sur `/inscription` sans `returnUrl` (tranche 2) ; « Explorer les recettes » est un `href="#catalogue"` sans cible ni sortie (tranche 3).
- **Tranche 2 — retour après inscription** : GREEN 3148 passed / 3148 total (`pnpm test` complet, sans exclusion, run commun T2–T4) · refactor : aucun (constante `signUpReturn = { returnUrl: '/groupes' } as const` en `[queryParams]`, précédent `publishReturn` d'`EmptyCatalogue` ; une seule occurrence, rien à factoriser) ; aucun fichier de test modifié.
- **Tranche 3 — « Explorer les recettes » amène au catalogue, le focus suit** : GREEN 3148 passed / 3148 total · refactor : `focusCatalogue()` en retour anticipé ; aucun fichier de test modifié. Écart au plan, tracé : `focus()` seul ne défilait pas quand la cible était déjà dans l'écran (à 375 px, la rangée restait en bas de l'écran, rien ne bougeait au clic). La page fait donc `scrollIntoView({ block: 'start' })` instantané (aucune animation, donc `prefers-reduced-motion` respecté d'office, précédent `message-thread.ts`) puis `focus({ preventScroll: true })`. Le `h2` cible est le premier enfant (sous `@if` visiteur) du conteneur des rangées plutôt que son frère précédent : en `sr-only` (absolu), sa position statique tombe ainsi en haut des rangées et non au bas du hero (79 px plus bas sur desktop à cause du `-mt-24`) ; il reste entre le hero et la première rangée dans l'ordre du document. Le défilement n'est pas observable en jsdom : prouvé au navigateur seulement (`## Verify`).
- **Tranche 4 — métadonnées** : GREEN 3148 passed / 3148 total (aucun test propre à la tranche) ; `pnpm build` vert, `<title>` et meta description du CA10 lus dans `dist/app-recette/browser/index.html`, `grep -i netflix` vide · refactor : aucun (deux chaînes dans `src/index.html`) ; aucun test (TestBed ne rend pas `index.html`).

## Verify

### Tranche 1 — accueil du visiteur (2026-12-04)

**Verdict : PASS.** Surface atteignable restructurée : l'accueil `/` (bannière réservée au
connecté, hero pour le visiteur, squelette tant que la session est inconnue).

Steps reproductibles : API `DATABASE_URL= PORT=3000 ALLOWED_ORIGINS=http://localhost:4200
BETTER_AUTH_URL=http://localhost:3000 RESEND_API_KEY= pnpm exec tsx server/index.ts`
(« Store : mémoire ») et `pnpm exec ng serve --proxy-config proxy.conf.json --port 4300` (port
4200 déjà occupé sur le poste), navigateur intégré, visiteur non connecté.

1. `http://localhost:4300/` à 375 × 667 → hero : titre, sous-titre, deux liens, trois arguments ;
   un seul `h1` (titre du hero) ; bas du lien « Créer mon carnet de famille — c’est gratuit » à
   400,5 px, bas du sous-titre à 332,5 px (< 667 : titre, sous-titre et action principale dans le
   premier écran, CA8) ; `document.documentElement.scrollWidth` = 375 (aucun défilement
   horizontal) ; aucun texte coupé à l'œil ; `« tu` et `? »` insécables.
2. Même page à 1280 × 800 → hero en colonne `max-w-2xl`, logo cocotte en filigrane à droite
   (`display: block` dès `lg`), rangée « Tendances actuelles » sous le hero ; un seul `h1`.

Captures : 375 × 667 et 1280 × 800 (session, hors dépôt). Console navigateur : aucune erreur aux
deux tailles ; journal API sans erreur. Serveurs arrêtés, ports 3000/4300 libres.

Non vérifié au runtime : le connecté (bannière sans hero) et le passage squelette → contenu —
prouvés par `catalog-page.spec.ts` (bloc « accueil du visiteur ») ; création d'un compte non
jouée. Contraste : non remesuré sur les pixels peints (tableau calculé du § 6 du plan, fond
conforme : `red-950/60` → `zinc-950`) — à confirmer par la revue UI.

### Tranches 2 et 3 — inscription avec retour, « Explorer les recettes » (2026-12-04)

**Verdict : PASS.** Surface atteignable restructurée : l'accueil `/` du visiteur (lien principal
du hero, lien secondaire, cible de focus ajoutée au conteneur des rangées).

Steps reproductibles : API `DATABASE_URL= PORT=3000 ALLOWED_ORIGINS=http://localhost:4300
BETTER_AUTH_URL=http://localhost:3000 RESEND_API_KEY= pnpm exec tsx server/index.ts`
(« Store : mémoire ») et `pnpm exec ng serve --proxy-config proxy.conf.json --port 4300`,
navigateur intégré, visiteur non connecté.

1. `http://localhost:4300/` à 1280 × 800 → `href` du lien « Créer mon carnet de famille — c’est
   gratuit » = `/inscription?returnUrl=%2Fgroupes`.
2. Clic sur « Explorer les recettes » → élément focalisé `H2 Recettes du catalogue`,
   `location.href` = `http://localhost:4300/` (pas de `#catalogue`, pas de rechargement),
   `scrollY` 0 → 521, cible à 95,75 px du haut, titre « Tendances actuelles sur RecetteFlix » à
   112,75 px (sous la navbar, haute de 64 px). Tab suivant → bouton « Défiler vers la gauche » de
   la première rangée (contrôle existant de `row-slider`, pas la première carte comme l'annonçait
   le plan).
3. Même parcours à 375 × 667 → focus `H2 Recettes du catalogue`, URL inchangée, `scrollY` 0 → 546,
   titre de la première rangée à 112,5 px, navbar bas à 64 px,
   `document.documentElement.scrollWidth` = 375.

Captures : 1280 × 800 et 375 × 667 après clic (session, hors dépôt) — rangée « Tendances
actuelles » en haut de l'écran sous la navbar. Console navigateur : aucune erreur aux deux tailles.
Serveurs arrêtés, ports 3000/4300 libres.

Non vérifié au runtime : la touche Entrée (prouvée par `catalog-page.spec.ts`) ; le parcours
d'inscription jusqu'à la vérification d'e-mail puis l'arrivée sur `/groupes` (`app.spec.ts` prouve
`returnUrl` conservé jusqu'au lien « Se connecter », pas le retour effectif après vérification) ;
`prefers-reduced-motion` activé (le saut est instantané par construction, pas d'émulation jouée) ;
Ctrl/Cmd + clic sur « Explorer les recettes » est aussi annulé (`preventDefault` sans condition),
donc pas d'ouverture dans un nouvel onglet par ce geste.

### Tranche 4 — métadonnées (2026-12-04)

**Verdict : PASS.** `pnpm build` puis lecture de `dist/app-recette/browser/index.html` :

```
<title>RecetteFlix — Les recettes de votre famille, au même endroit</title>
<meta name="description" content="Rassemblez les recettes de votre famille, importez-les depuis un lien et partagez-les avec vos proches dans un groupe privé. Gratuit."/>
$ grep -i netflix dist/app-recette/browser/index.html
(sortie vide)
```

Onglet du navigateur intégré au `ng serve` : titre « RecetteFlix — Les recettes de votre famille,
au même endroit ». Pas de capture (métadonnées non rendues dans la page).

## Review code

**Verdict** : APPROVED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — `pnpm ng cache clean` puis `pnpm check` (icônes, `prettier --check`, `pnpm typecheck` specs incluses, `eslint .`, `ng test` 3148 / 3148, `test:server` 3302 / 3302, `ng build`, fonction Vercel), exit 0.
**Checks mécaniques** : `aak-checks.sh --diff origin/main --zoneless --immutability --archaeology <motif profil> --page-suffix -page.ts` : « aucun hit sur 7 fichier(s) » ; fichiers non suivis (`visitor-hero.ts`, `action-classes.ts`) passés par `--scope src/app/features/recipes/ui` : « aucun hit sur 15 fichier(s) » ; `symbol-usage` : `PRIMARY_ACTION_CLASS` et `SECONDARY_ACTION_CLASS` ont 2 consommateurs chacun (`EmptyCatalogue`, `VisitorHero`). Seuils d'altitude : défauts universels (profil).
**Warnings de gate** : (b) pré-existant — `Not implemented: HTMLCanvasElement's getContext()` (jsdom sous axe, 63 appels `axe.run` déjà sur `origin/main`) ; (b) pré-existant — « Auth : secret éphémère » de `check:vercel-function` (sans rapport avec le diff). Aucun warning de typecheck, lint ni build.
**Rendu compilé** : ✅ — page modifiée (`catalog-page.ts`), aucun composant à sélecteur attribut ; rendu observé au navigateur à 375 × 667.
**Preuve de verify runtime** : ✅ — preuve de `## Verify` (T1–T4) cohérente avec le diff, et rejouée par la revue le 2026-12-04 : API mémoire + `ng serve --port 4300`, visiteur sur `/` à 375 × 667 → un seul `h1` (titre du hero), `href` principal `/inscription?returnUrl=%2Fgroupes`, bas du lien principal à 400,5 px, `scrollWidth` 375, 7 rangées ; clic sur « Explorer les recettes » → focus `H2 Recettes du catalogue`, `location.href` inchangé, `scrollY` 546, rangée « Tendances actuelles » sous la navbar ; console : aucune erreur ni warning (debug Vite et « development mode » seulement). Serveurs arrêtés, ports 3000/4300 libres. Non rejoué : parcours connecté (couvert par `catalog-page.spec.ts`).
**Score de mutation** : N/A (profil incomplet : commande de mutation absente)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅

Points jugés à la demande :

- **T0** : aucune assertion relâchée au-delà du changement de contrat. Les seules valeurs attendues modifiées sont les deux tableaux de favoris Tatin (`×3 → ×2`, `×4 → ×3`) : la case retirée est celle de la bannière, qui n'est plus rendue au visiteur ; chaque case restante garde sa valeur, Curry et `storedFavoriteIds()` inchangés, et `rowCardButtons` filtre explicitement sur `app-row-slider` (plus strict, pas plus lâche). Le cas bannière reste épinglé en connecté (« montre les favoris du compte… », `heroButtonOf`, `['false','false','false']` inchangé). Les autres tests ne changent que la session (et `answerAccountFavorites` pour débloquer `whenStable`) ; aucun `it` supprimé.
- **T3** : `scrollIntoView({ block: 'start' })` + `focus({ preventScroll: true })` est un saut instantané (pas d'animation, `prefers-reduced-motion` tenu par construction) ; `scroll-mt-24` est bien respecté (rangée à 112 px sous une navbar de 64 px). Le `h2` premier enfant du conteneur des rangées reste entre le hero et la première rangée dans l'ordre du document (test de placement). `preventDefault` sans condition : voir advisory ci-dessous.
- **`returnUrl`** : constante `{ returnUrl: '/groupes' } as const` dans `VisitorHero`, jamais lue depuis l'URL ; `sign-up-page.ts` (`safeReturnUrl`) non modifié ; `app.spec.ts` prouve la valeur conservée jusqu'au lien « Se connecter ». Pas d'open redirect introduit.
- **CA9** : `section aria-labelledby` → `h1` unique (test + navigateur), liens natifs avec nom visible et `focus-visible:outline-*` (classes partagées), aucune animation de mouvement, axe sans violation (contraste coupé en jsdom ; tableau calculé au plan, fond conforme au plan). **CA3** : `session === 'loading'` → `loading` épinglé au domaine (3 cas) ; à la page, test MutationObserver « jamais le hero au connecté » ; `min-h` du hero = hauteurs du squelette et de la bannière (`h-[70vh] sm:h-[80vh] min-h-[500px] max-h-[850px]`). **CA7** : 8 cas × 3 sessions au domaine, `results` visiteur sans hero à la page.

**Tests notables** :

- ⚠️ `catalog-page.spec.ts:584-630` (« profil actif », 2 tests) — le passage en connecté change aussi la source des favoris (`localStorage` → compte) : l'intersection profil × favoris locaux du visiteur n'est plus épinglée par ce bloc. Contrat déplacé légitimement (règle T0), mais trou de couverture à noter : un test visiteur sur la rangée « Ma Liste » filtrée par profil (sans lire la bannière) le refermerait.
- ✨ `catalog-page.spec.ts` (« « Explorer les recettes » ») — `location.href` juge l'annulation de la navigation par défaut et l'URL jsdom est restaurée après chaque test : pas de vert par fuite d'état entre cas.

**Risque résiduel** (advisory, § 8) :

- réversibilité : `continu` (code, revert de PR) · monitoring : Vercel Observability, à mettre en place.
- aucun état persistant touché (pas de migration, pas de clé `localStorage`).
- ⚠️ `visitor-hero.ts` `exploreCatalogue` — `preventDefault()` sans condition : Ctrl/Cmd/Maj + clic sur « Explorer les recettes » ne fait rien (ni nouvel onglet, ni défilement). Le clic milieu (`auxclick`) n'est pas touché. Non bloquant (un nouvel onglet sur `/#catalogue` ne défilerait de toute façon pas, faute de `withInMemoryScrolling`), mais l'usage d'un lien veut qu'on n'intercepte que le clic principal sans modificateur (`event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey` → laisser faire).
- non couvert par les gates : arrivée effective sur `/groupes` après vérification d'e-mail (seule la conservation de `returnUrl` est prouvée) ; contraste mesuré sur pixels peints (calculé seulement) ; aucune revue UI/design n'apparaît dans la spec (optionnelle au profil, outil `aucun`).

### Suites données aux remarques (2026-12-04)

- **Clic avec modificateur** : corrigé dans `visitor-hero.ts` (`exploreCatalogue` laisse faire le
  navigateur si `ctrlKey`, `metaKey`, `shiftKey` ou `altKey`). Test `catalog-page.spec.ts`
  « laisse au navigateur le clic avec %s… » (4 cas), vu rouge avant le correctif
  (`prevented: true`). Le test passe par `dispatchEvent` : seul un `MouseEvent` construit donne
  accès à `defaultPrevented`. `event.button` n'est pas testé : les navigateurs n'émettent `click`
  que pour le bouton principal (`auxclick` pour les autres).
- **Trou de couverture profil × favoris du visiteur** : refermé par « filtre selon le profil
  « $profile » la « Ma Liste » du visiteur, lue sur l'appareil » (2 cas, favoris en
  `localStorage`, session visiteur). Comportement existant, donc vert d'emblée ; sa capacité à
  échouer est prouvée par mutation : `CatalogFacade.favorites` sans filtre de profil fait échouer
  le cas « patissier ».
