---
name: angular-accessibility
description: Doctrine et footguns d'accessibilité (a11y) pour composants Angular — sémantique HTML native d'abord, puis **`@angular/aria`** (stable v22 — primitives headless pour les widgets composites : onglets, menu, combobox, listbox, arbre, grille, accordéon, toolbar) avant tout ARIA écrit à la main, structure/landmarks, gestion du focus (changement de route, modale, `:focus-visible`), noms accessibles et état (`aria-*`, `aria-live` pour l'async/erreurs), parité clavier/pointeur, `prefers-reduced-motion`, et test a11y (`axe` via `@axe-core/vitest`, requêtes par rôle/nom). Déclencher quand on implémente ou teste une UI interactive (bouton, lien, modale, menu, onglets, formulaire, toast/statut async), qu'on pose des `role`/`aria-*`, qu'on gère le focus ou le clavier, ou qu'on doute d'un pattern a11y. Couvre les footguns vécus (widget composite ARIA réécrit à la main alors qu'`@angular/aria` le fournit, ARIA redondant sur élément natif, `div` cliquable sans clavier, focus perdu au changement de vue, `aria-label` qui écrase le nom visible, bouton icône sans nom, `outline: none` sans `:focus-visible`, animation sans reduced-motion). Ne rejoue PAS ce qui est déjà tranché ailleurs : ownership des landmarks (`architect`), ratio de contraste calculé (`architect`), `:hover` sous `@media (hover: hover)` et host-vs-wrapper (`angular-expert`) — la skill y renvoie.
---

# Angular Accessibility — doctrine & footguns

Référence ciblée pour l'a11y d'un composant **Angular 22+** (signals, zoneless,
templates inline). Ce skill porte la **doctrine AAK** (quoi préférer, où le focus
va, quel `aria-*` est légitime) et les **footguns vécus** — pas la spec WCAG
exhaustive ni le catalogue ARIA (doc officielle WAI-ARIA Authoring Practices).

> **Frontière lintable / jugement.** Une partie de l'a11y est **déterministe** et
> relève d'un linter, pas de ce skill : `alt` manquant, `label` non associé,
> `(click)` sur non-interactif sans handler clavier, `role` invalide, `aria-*`
> inconnu, `tabindex` positif, `autofocus`. Ces règles sont **embarquées** par le
> préréglage ESLint AAK — export `aakTemplateA11yRules` de
> `.claude/eslint/aak-conventions.mjs` (`@angular-eslint/template/*` :
> `click-events-have-key-events`, `interactive-supports-focus`, `alt-text`,
> `label-has-associated-control`, `valid-aria`, `role-has-required-aria`,
> `no-autofocus`, `no-positive-tabindex`, …), à fusionner **une fois** dans le bloc
> template du client (`/aak-init-profile` / `/aak-sync` le proposent). Une fois
> câblé, ces défauts sont **tenus par le lint** — le skill ne les re-check pas. Ici :
> le **jugement** que le linter ne tranche pas — structure, focus (au routing, dans
> une modale), pertinence d'un `aria-*`, région live d'un statut async, parité
> clavier au-delà de la présence d'un handler.

> **Ce que ce skill ne rejoue pas** (renvoi, pas duplication) :
> - **Ownership des landmarks** (un seul `main`/`banner`/`contentinfo` par page,
>   shell **ou** page) → `architect` (invariant de landmarks a11y).
> - **Ratio de contraste** : un chiffre WCAG se **calcule**, ne s'affirme pas →
>   `architect` ; la valeur des tokens est décidée par la revue UI/design (profil).
> - **`:hover` sous `@media (hover: hover)`** et **host-vs-wrapper** (`role`/`aria`
>   via `host: {}` plutôt qu'un wrapper redondant) → `angular-expert`.

---

## Doctrine — la sémantique native d'abord

**Le meilleur ARIA est celui qu'on n'écrit pas.** Un élément HTML natif porte son
rôle, son état et son comportement clavier **gratuitement** :

- Action → `<button>` (pas `<div (click)>`). Focusable, activable Entrée/Espace,
  rôle `button` implicite.
- Navigation → `<a href>` (pas un `<span (click)>` qui « route »).
- Structure → `<nav>`, `<main>`, `<header>`, `<footer>`, `<ul>/<li>`, `<h1…h6>`,
  `<table>` — landmarks et hiérarchie sans un seul `role`.

Règle : **n'ajoute un `role`/`aria-*` que si aucun élément natif ne fait le job**,
ou pour porter un **état dynamique** qu'aucun natif n'exprime (`aria-expanded`,
`aria-current`, `aria-live`). Un `role="button"` sur un `<button>`, un
`role="list"` sur un `<ul>` = **bruit redondant** (et risque de divergence si le
natif et l'ARIA se contredisent). *No ARIA is better than bad ARIA.*

### L'échelle de décision (v22+)

1. **Élément HTML natif** (`<button>`, `<a href>`, `<dialog>`, `<details>`,
   `<select>`, `<input type="checkbox">`) — toujours d'abord.
2. **`@angular/aria`** (stable depuis v22) quand aucun natif ne couvre le pattern :
   widgets **composites** du guide WAI-ARIA APG — onglets, menu/menubar, combobox
   (autocomplete, select custom), listbox, arbre, grille, accordéon, toolbar. Ce sont
   des directives **headless** (aucun style imposé : le DS garde la main) qui portent
   rôles, états `aria-*`, **navigation clavier** (flèches, Home/End, typeahead) et
   **focus roving**. Compatible Signal Forms. Directives et inputs exacts → doc de la
   version installée.
3. **CDK a11y** (`@angular/cdk/a11y`) pour les briques transverses que `@angular/aria`
   ne couvre pas : `cdkTrapFocus`/`FocusTrap`, `LiveAnnouncer`, `FocusMonitor`.
4. **ARIA écrit à la main** — dernier recours, et alors l'état `aria-*` suit le
   même signal que l'affichage (Pattern C).

Réécrire à la main un menu, des onglets ou un combobox (rôles, `aria-activedescendant`,
flèches, typeahead) quand `@angular/aria` est disponible, c'est reprendre à zéro une
centaine de détails APG que la lib tient **et teste** — et en oublier. Si le projet
n'a pas `@angular/aria` et que le widget est composite, l'ajouter est une décision de
**dépendance** : la remonter au plan (`architect`), pas la contourner.

---

## Pattern A — structure & landmarks

- **Hiérarchie de titres continue** : un seul `<h1>` par page, pas de saut de
  niveau (`h2` → `h4`). Les niveaux décrivent la **structure**, pas la taille (la
  taille est du CSS / token).
- **Landmarks** : `<nav>`, `<main>`, `<header>`, `<footer>`. **Ownership unique** :
  cf. `architect` — quand une page s'imbrique dans un shell qui porte déjà son
  `banner`/`contentinfo`, la page **ne réémet pas** le sien.
- **Skip link** : un lien « Aller au contenu » en tête, visible au focus, ciblant
  le `<main>` — le premier pattern clavier attendu sur une app à navigation lourde.

---

## Pattern B — gestion du focus (le plus souvent oublié)

Le focus est un **état applicatif**, pas un détail de style.

- **Changement de route (SPA)** : une navigation ne recharge pas la page → le focus
  **reste sur le lien cliqué** et le lecteur d'écran n'annonce rien. À chaque
  navigation, **déplace le focus** vers le `<h1>`/`<main>` de la nouvelle vue
  (élément `tabindex="-1"` focusé par programme), ou annonce le changement via une
  région live. Sans ça, la navigation est muette à l'assistance.
- **Modale / dialog** : `<dialog>` natif quand possible (ou `Dialog` du CDK, qui
  porte piège et restauration du focus). Sinon : focus **piégé** (`cdkTrapFocus`)
  dans la modale à l'ouverture (premier élément focusable), **restauré** sur le
  déclencheur à la fermeture, `Échap` ferme, le fond est `inert`/`aria-hidden`.
  Perdre le focus « dans le vide » derrière la modale est un footgun classique.
- **Focus visible** : **jamais** `outline: none` sans remplacement. Style l'anneau
  sur **`:focus-visible`** (navigation clavier), pas `:focus` (cf. `angular-expert`
  pour la distinction). Retirer l'outline sans `:focus-visible` rend l'app
  inutilisable au clavier — régression a11y silencieuse.
- **`autofocus`** : à manier avec parcimonie (déplace le focus sans action de
  l'utilisateur, désoriente). Légitime sur le 1ᵉʳ champ d'un form dédié ; suspect
  ailleurs.

---

## Pattern C — nom accessible & état dynamique

- **Nom accessible** = ce que l'assistance annonce. Priorité au **contenu visible**
  (texte du bouton, `<label>` associé). `aria-label` **remplace** le nom visible :
  ne l'utilise que si l'élément n'a pas de texte, et **ne le fais pas diverger** du
  libellé visible (un `aria-label="Fermer"` sur un bouton dont le texte visible dit
  « Annuler » ment à l'assistance).
- **Bouton icône seule** : `<button aria-label="…">` avec l'icône `aria-hidden` —
  sinon annoncé « bouton » sans nom.
- **Label de formulaire** : `<label for>` ou label enveloppant, jamais un
  placeholder en guise de label (cf. skill `angular-signal-forms` pour le binding
  `[formField]`).
- **État dynamique** via `aria-*` réactif (signal) : `aria-expanded` (accordéon,
  menu), `aria-pressed` (toggle), `aria-current="page"` (lien actif), `aria-selected`
  (onglet). Lie-le au **même signal** qui pilote l'affichage — deux sources de
  vérité qui divergent = état annoncé faux.
- **Statut async & erreurs** : un contenu qui apparaît après coup (résultat de
  recherche, message d'erreur de soumission, toast) doit vivre dans une **région
  live** (`aria-live="polite"`, ou `role="alert"` = `assertive` pour une erreur) —
  sinon l'assistance ne l'annonce jamais. À relier au canal d'erreurs de
  `angular-signal-forms` (l'erreur serveur remonte dans une région annoncée, pas un
  `<span>` muet).

---

## Pattern D — parité clavier & pointeur

- **Tout ce qui se clique s'active au clavier.** Un `(click)` sur `<div>`/`<span>`
  exige `role`, `tabindex="0"` **et** un handler `(keydown.enter)`/`(keydown.space)`
  — trois dettes qu'un `<button>` t'évite. **Défaut : utilise l'élément natif.**
- **Pas de piège au clavier** : tout ce qu'on atteint en `Tab`, on doit pouvoir le
  quitter en `Tab`.
- **Ordre de tabulation = ordre visuel/logique.** Ne bricole pas de `tabindex`
  positif (`tabindex="1"+`) : il casse l'ordre naturel. Seuls `0` (focusable) et
  `-1` (focusable par programme, hors tab) sont légitimes.
- **Cible tactile** suffisante (l'invariant de taille de cible se mesure sur le DOM
  rendu — cf. `qa`, test de layout rendu, pas seulement statique).
- **`:hover`** : cf. `angular-expert` — sous `@media (hover: hover)` pour ne pas
  coller un état survol sur tactile.

---

## Motion

- **`prefers-reduced-motion`** : toute animation/transition non essentielle se
  neutralise sous `@media (prefers-reduced-motion: reduce)`. Un mouvement imposé
  peut déclencher malaise/vertige (troubles vestibulaires). Ce n'est pas optionnel.

---

## Footguns critiques

- **🔴 `div`/`span` cliquable** au lieu de `<button>`/`<a>` : non focusable, muet au
  clavier, sans rôle. Le natif règle les trois d'un coup.
- **🔴 Focus perdu au changement de route** : la SPA ne recharge pas → focus figé,
  navigation muette pour l'assistance. Déplace le focus à chaque navigation.
- **🔴 `outline: none` sans `:focus-visible`** : app inutilisable au clavier,
  régression invisible à l'œil et aux tests qui ne pilotent que la souris.
- **🔴 Statut/erreur async hors région live** : le message apparaît visuellement
  mais n'est **jamais annoncé** (`aria-live`/`role="alert"` obligatoire).
- **🟡 Widget composite réécrit à la main** (onglets, menu, combobox, listbox, arbre)
  alors qu'`@angular/aria` est disponible : rôles, focus roving et navigation
  flèches/typeahead à re-prouver un par un — et presque toujours incomplets.
- **🟡 ARIA redondant sur natif** : `role="button"` sur `<button>`, `role="list"`
  sur `<ul>`. Bruit, et risque de contradiction natif ↔ ARIA.
- **🟡 `aria-label` qui écrase/diverge du nom visible** : l'assistance annonce autre
  chose que ce qui est lu à l'écran.
- **🟡 Bouton icône sans nom accessible** (`aria-label` manquant, icône non
  `aria-hidden`).
- **🟡 État `aria-*` piloté par un second signal** qui diverge de l'affichage.
- **🟡 Modale sans focus trap / restauration / `Échap`.**
- **🟡 `tabindex` positif** qui casse l'ordre de tabulation naturel.
- **🟡 Animation sans `prefers-reduced-motion`.**

---

## Tests (cf. conventions `qa`)

- **Requête par rôle/nom, pas par testid.** `getByRole('button', { name: 'Créer' })`
  teste l'a11y **et** le comportement d'un coup. Un `getByTestId` là où un rôle +
  nom accessible aurait suffi est un défaut que `code-reviewer` relève : c'est le
  signe d'un élément mal nommé pour l'assistance.
- **`axe` via `@axe-core/vitest`** (dimension A11y de `qa`) sur le DOM rendu du
  composant : attrape les violations déterministes (rôle invalide, nom manquant,
  contraste si le DS est câblé). Complète — ne remplace pas — les assertions de
  comportement.
- **Matchers** : `toHaveAccessibleName`, `toHaveFocus`, `toBeVisible`
  (`@testing-library/jest-dom`).
- **Focus = assertion explicite.** Teste que le focus **atterrit** où il doit
  (première entrée d'une modale à l'ouverture, `<h1>` après navigation) et
  **revient** (déclencheur après fermeture). Le focus qui bouge est asynchrone ⇒
  applique le **régime zone** du projet via le skill `angular-async-testing`
  (`whenStable()` en zoneless).
- **Clavier** : pilote `keydown.enter`/`keydown.space`/`keydown.escape` et asserte
  l'effet — un test qui ne clique qu'à la souris laisse passer la panne clavier.
- **Widget `@angular/aria`** : ne re-teste pas la lib (flèches, typeahead, rôles —
  elle les tient). Teste **ta composition** : le bon libellé accessible, l'état
  initial (onglet actif, option sélectionnée), et que la sélection clavier
  **déclenche ton comportement** (le panneau affiché, la valeur du formulaire).
