# 011 — Modales maison à la place des boîtes natives du navigateur

## Description

### Contexte

L'app ouvre encore trois boîtes natives du navigateur, qui cassent l'ambiance RecetteFlix et dont
le titre affiche le domaine (« recetteflix.nedellec-julien.fr ») :

- `alert('Félicitations ! Bon appétit avec votre chef-d'œuvre RecetteFlix ! 🍽️✨')` à la fin du
  mode cuisine (`components/cooking-mode/cooking-mode.ts`) ;
- `confirm('Êtes-vous sûr de vouloir supprimer cette recette de votre catalogue ?')` dans la fiche
  recette (`components/recipe-detail-modal/recipe-detail-modal.ts`) et dans « Mes recettes »
  (`features/account/ui/my-recipes-page.ts`).

Les modales existantes (fiche recette, « Créer Recette », mode cuisine) ne sont pas concernées :
leur passage à `<dialog>` est une dette notée à part.

### Décisions de l'utilisateur (2026-11-11)

- **Périmètre** : les 3 boîtes natives, remplacées par une modale maison réutilisable au style
  RecetteFlix (thème sombre).
- **Fin du mode cuisine** : un écran de fin de célébration (« Bon appétit ! », nom et photo de la
  recette), avec deux boutons, « Terminer », qui ferme le mode cuisine, et « Recommencer », qui
  revient à la première étape. L'animation est légère et coupée sous `prefers-reduced-motion`.
- **Suppression** : une modale de confirmation qui nomme la recette (« Supprimer « {titre} » ?
  Cette action est définitive. »), avec un bouton rouge « Supprimer » et un bouton « Annuler ».
  Le focus initial est sur « Annuler », et Échap annule.

### Critères d'acceptation

- **CA1 — Plus aucune boîte native** : aucun appel à `alert`, `confirm` ni `prompt` dans
  `src/app`, et une garde automatisée l'interdit (règle de lint ou test).
- **CA2 — Modale accessible** :
  - rôle `dialog` (ou `alertdialog` pour la confirmation), `aria-modal`, nommée par son titre et
    décrite par son message ;
  - le focus va dans la modale à l'ouverture, Tab et Maj+Tab restent dedans, et à la fermeture il
    revient à l'élément qui l'a ouverte ;
  - Échap ferme la modale (annule pour la confirmation) ;
  - le fond est inerte et ne défile pas ;
  - contraste AA, aucune violation axe.
- **CA3 — Confirmation de suppression** :
  - la suppression n'a lieu qu'après « Supprimer » ;
  - « Annuler », Échap ou un clic sur le fond n'effacent rien ;
  - le comportement après suppression ne change pas (toast « Recette supprimée. », fermeture de la
    fiche, liste mise à jour) ;
  - les deux points d'entrée, la fiche et « Mes recettes », utilisent la même modale.
- **CA4 — Écran de fin du mode cuisine** :
  - il s'affiche à la place de l'alert quand on termine la dernière étape ;
  - il montre le titre et la photo de la recette ;
  - « Terminer » ferme le mode cuisine, « Recommencer » revient à l'étape 1, et Échap équivaut à
    « Terminer ».
- **CA5 — Mouvement** : l'apparition est animée, sans animation sous
  `prefers-reduced-motion: reduce`.
- **CA6 — Non-régression** : rendu vérifié au navigateur à 1280 et 375 px, les modales existantes
  ne changent pas, et les toasts restent au-dessus.

### Hors périmètre

- Migration des modales existantes (fiche recette, « Créer Recette », mode cuisine) vers
  `<dialog>`.
- Annulation d'une suppression après coup.

## Plan technique

Décision structurante : cf. ADR-0014 (`docs/adr/0014-modales-natives-dialog-et-confirmation-par-promesse.md`).

### 1. Architecture

```
Fiche recette ──┐                                    app.html (hôte racine, hors sous-arbre de la fiche)
                ├─ await ConfirmationFacade.ask(req) ──► request() ──► <app-confirm-dialog>
Mes recettes ───┘        ▲  Promise<boolean>                            <dialog appModalDialog role="alertdialog">
                         └──────────── answer(bool) ◄──── Annuler / Supprimer / dismissed (Échap, fond)

CookingModeComponent ── finished() ──► @if ──► <app-cooking-celebration> ──► <dialog appModalDialog>
                     ◄── (finish) / (restart) ─┘
```

- **Primitive** : directive `ModalDialog` sur `<dialog>` natif, ouvert par `showModal()` au premier
  rendu (`afterNextRender`). Top layer, fond inerte et requête de fermeture (Échap) viennent de la
  plateforme. La directive porte : focus initial (input `initialFocus`, élément natif via
  variable de template — `autofocus` est interdit par `@angular-eslint/template/no-autofocus`),
  bouclage Tab / Maj+Tab sur les éléments focalisables de la modale (`keydown`), clic sur le fond
  (`pointerdown` **et** `click` ciblant l'élément `<dialog>` lui-même — un glisser commencé dans le
  panneau ne ferme pas), retour du focus à l'ouvreur (`document.activeElement` capturé à la
  construction, rendu au `DestroyRef` s'il est encore connecté — précédent `add-recipe-modal.ts`
  l. 470-482).
- **Une seule sortie** `dismissed` : émise sur l'événement natif `close` (Échap, ou toute requête
  de fermeture plateforme) et sur le clic fond, seulement si l'hôte est encore connecté. On
  n'écoute **pas** `cancel` (Chrome ignore son `preventDefault` sans activation utilisateur) et on
  n'appelle **jamais** `close()` : la fermeture voulue est le retrait de l'élément par le
  consommateur (`@if`), ce qui le sort du top layer sans événement. Pas d'animation de sortie :
  la modale quitte le top layer immédiatement (cf. § 4).
- **Confirmation** : `ConfirmationFacade.ask(request)` publie une demande en attente ; `ConfirmDialog`,
  posé **une fois** dans `app.html`, la rend et répond par `answer(true|false)`. L'hôte racine sort
  la modale du sous-arbre de la fiche, dont le `(keydown.escape)` posé sur le fond la fermerait
  sinon par bulle.
- **Fin du mode cuisine** : composant déclaratif rendu par `CookingModeComponent` sous `@if
(finished())`, sans passer par le service (un seul consommateur, issue à deux voies).
- **Landmarks** : aucun ajout ; `<dialog>` n'est pas un landmark. `app.html` garde l'ownership de
  `banner` / `main` / `contentinfo`.
- Feature non view-heavy : pas de presenter.

### 2. Fichiers à créer / modifier

| Fichier                                                         | Action   | Rôle                                                                                            |
| --------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------- |
| `src/testing/dialog-polyfill.ts`                                | créer    | Émulation de test de la plateforme absente de jsdom (cf. § 9) + helper `openedAsModal(dialog)`. |
| `angular.json`                                                  | modifier | `projects.app-recette.architect.test.options.setupFiles: ["src/testing/dialog-polyfill.ts"]`.   |
| `src/app/shared/ui/dialog/modal-dialog.ts`                      | créer    | Directive `ModalDialog` (`dialog[appModalDialog]`).                                             |
| `src/app/core/dialogs/confirmation-request.ts`                  | créer    | Type pur `ConfirmationRequest` (sans `@angular/*`).                                             |
| `src/app/core/dialogs/confirmation.facade.ts`                   | créer    | `ConfirmationFacade` (root) : `request`, `ask`, `answer`.                                       |
| `src/app/shared/ui/dialog/confirm-dialog.ts`                    | créer    | `ConfirmDialog` (`app-confirm-dialog`) : rend la demande en attente.                            |
| `src/app/features/recipes/domain/recipe-deletion.ts`            | créer    | `recipeDeletionRequest(title)` : libellés uniques des deux points d'entrée.                     |
| `src/app/features/recipes/ui/cooking-celebration.ts`            | créer    | `CookingCelebration` (`app-cooking-celebration`) : écran « Bon appétit ! ».                     |
| `src/app/app.html` / `src/app/app.ts`                           | modifier | Poser `<app-confirm-dialog />` près de `<app-toast-stack />` ; importer `ConfirmDialog`.        |
| `src/app/components/recipe-detail-modal/recipe-detail-modal.ts` | modifier | `confirmDelete(recipe)` passe par `ask`.                                                        |
| `src/app/features/account/ui/my-recipes-page.ts`                | modifier | `remove(recipe)` passe par `ask`.                                                               |
| `src/app/components/cooking-mode/cooking-mode.ts`               | modifier | `finished` + rendu de la célébration ; `finish` / `restart` ; titre d'étape focalisable.        |
| `src/styles.css`                                                | modifier | Blocage du défilement, keyframes d'apparition sous `prefers-reduced-motion: no-preference`.     |
| `eslint.config.js`                                              | modifier | `'no-alert': 'error'` dans le bloc `src/**/*.ts`.                                               |

Specs touchées par `qa` (indicatif) : `my-recipes-page.spec.ts` (les `vi.spyOn(window, 'confirm')`
disparaissent au profit de clics dans l'`alertdialog`), `recipe-detail-modal.spec.ts`, nouveaux
`confirm-dialog.spec.ts`, `cooking-mode.spec.ts` (aucun test du mode cuisine à ce jour),
`recipe-deletion.spec.ts` (domaine pur, carve-out unitaire).

### 3. Modèles de données

Pas de frontière d'I/O : pas de schéma Zod. Immutabilité `strict`.

```ts
// core/dialogs/confirmation-request.ts
export type ConfirmationRequest = Readonly<{
  title: string; // nom accessible (aria-labelledby)
  message: string; // description (aria-describedby)
  confirmLabel: string; // bouton d'action, toujours destructif (rouge)
}>;
```

- Pas de champ `tone` : les deux usages sont destructifs ; un ton neutre s'ajoutera en union
  discriminée quand un usage l'exigera.
- `recipeDeletionRequest(title: string): ConfirmationRequest` →
  `{ title: 'Supprimer « {title} » ?', message: 'Cette action est définitive.', confirmLabel: 'Supprimer' }`
  (guillemets français suivis/précédés d'une espace simple, comme les 141 occurrences de
  `src/app`).
- Interne à la facade : `type PendingConfirmation = Readonly<{ request: ConfirmationRequest; resolve: (confirmed: boolean) => void }>`.
- `CookingCelebration` reçoit `recipe = input.required<Pick<Recipe, 'title' | 'imageUrl'>>()`.

### 4. Réactivité et comportements

- `ConfirmationFacade` : `private readonly pending = signal<PendingConfirmation | null>(null)` ;
  exposé `readonly request: Signal<ConfirmationRequest | null>` (`computed`, jamais le
  `WritableSignal`).
  - `ask(request)` : si une demande est déjà en attente, la résout à `false` ; publie la nouvelle ;
    rend sa promesse.
  - `answer(confirmed)` : sans demande en attente, ne fait rien (idempotent : protège d'un
    `dismissed` tardif) ; sinon vide `pending` **puis** résout.
  - Une promesse en attente ne retient pas `whenStable` (zoneless).
- `ConfirmDialog` : `@if (facade.request(); as request)` → `<dialog appModalDialog role="alertdialog"
aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby="confirm-dialog-message"
[initialFocus]="cancel" (dismissed)="facade.answer(false)">` ; boutons, dans l'ordre DOM,
  `#cancel` « Annuler » → `answer(false)`, « {confirmLabel} » → `answer(true)`.
- Sites de suppression (comportement **inchangé** après confirmation — toast « Recette supprimée. »,
  fermeture de la fiche et retrait du catalogue restent dans `RecipeService.deleteRecipe`) :
  - fiche : `protected async confirmDelete(recipe: Recipe)` → `if (!(await
this.confirmations.ask(recipeDeletionRequest(recipe.title)))) return; await
this.recipeService.deleteRecipe(recipe.id);` (template : `confirmDelete(r)`) ;
  - « Mes recettes » : `remove(recipe)` remplace seulement la ligne `confirm(...)` ; le
    `reload()` conditionnel au succès reste.
- `CookingModeComponent` :
  - `protected readonly finished = signal(false)` ;
  - `finishCooking()` → `resetTimer()` puis `finished.set(true)` (n'appelle plus `exitCookingMode`) ;
  - `finish()` (« Terminer », Échap, fond) → `finished.set(false)`, `currentStepIndex.set(0)`,
    `resetTimer()`, `recipeService.exitCookingMode()` — exactement la suite actuelle de `alert` ;
  - `restart()` (« Recommencer ») → `finished.set(false)`, `currentStepIndex.set(0)`,
    `resetTimer()`, puis `afterNextRender` focalise le titre d'étape (`h3`, `#stepHeading`,
    `tabindex="-1"`, `focus:outline-none`) : l'ouvreur (« Recette terminée ! ») disparaît dès que
    l'étape 1 n'est pas la dernière, et le focus se pose après la restauration de la directive.
  - Rendu : `@if (finished()) { <app-cooking-celebration [recipe]="r" (finish)="finish()"
(restart)="restart()" /> }` dans le conteneur existant.
- `CookingCelebration` : `<dialog appModalDialog aria-modal="true" aria-labelledby="celebration-title"
aria-describedby="celebration-recipe" [initialFocus]="finishButton" (dismissed)="finish.emit()">` —
  **pas** de `role="dialog"` explicite (redondant sur `<dialog>`). Contenu : photo `imageUrl`
  (`alt=""`, le titre est juste à côté), `h2#celebration-title` « Bon appétit ! »,
  `p#celebration-recipe` « Vous avez terminé « {title} ». », boutons, dans l'ordre DOM,
  `#finishButton` « Terminer » → `finish`, « Recommencer » → `restart`. Fond cliqué = Échap =
  « Terminer ».
- Retour du focus après coup (inchangé par rapport à aujourd'hui) : après une suppression, le
  bouton ouvreur disparaît (fiche fermée ou liste rechargée), le focus retombe sur `body` ; après
  « Terminer », le mode cuisine disparaît, idem. Après « Annuler » / Échap / fond, le focus
  revient à l'ouvreur.

### 5. État partagé & coordination

- **`ConfirmationFacade`** (root, `core/dialogs/`) : **facade**, pas store — son API principale
  rend une `Promise` à l'appelant (critère (c) du store non rempli) et son seul état est une
  demande transitoire. Suffixe `Facade` (profil). Ne fait aucune I/O, donc pas de gateway.
- `ModalDialog`, `ConfirmDialog`, `CookingCelebration` : signals locaux / inputs-outputs.
- Frontières respectées : `shared/ui/dialog/**` n'accède ni au HTTP ni au storage ;
  `features/recipes/domain/recipe-deletion.ts` n'importe que le type pur de `core/dialogs`.

### 6. Accessibilité, styles, empilement

- **Rôles et noms** : confirmation `role="alertdialog"` (autorisé sur `<dialog>`) ; célébration
  rôle implicite `dialog`. `aria-modal="true"` explicite sur les deux (CA2 ; redondant avec
  `showModal` mais lu par les lecteurs d'écran plus anciens). Ids statiques : une seule instance
  de chaque à la fois.
- **Focus initial** : « Annuler » (confirmation), « Terminer » (célébration), via `initialFocus`.
- **Bouclage** : Tab sur le dernier focalisable → premier ; Maj+Tab sur le premier → dernier
  (`preventDefault` + `focus()`). Couvre aussi Firefox / Safari, qui laissent sinon sortir le focus
  vers l'interface du navigateur.
- **Défilement du fond** (CSS seul, aucun état à restaurer) dans `styles.css` :
  `:root:has(dialog:modal) { overflow: hidden; }`. Sans `scrollbar-gutter` : un décalage
  horizontal de la largeur de la barre de défilement est possible à 1280 px sur les pages qui
  défilent, à constater en CA6.
- **Gabarit du `<dialog>`** (classes Tailwind) : `app-dialog m-auto p-0 border-0 bg-transparent text-white
w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] backdrop:bg-black/80` ; panneau intérieur
  `bg-zinc-900 border border-zinc-800 rounded-xl p-6` (la célébration : `w-[min(32rem,calc(100vw-2rem))]`,
  photo `aspect-video object-cover`). À 375 px, largeur 343 px ; boutons `flex flex-col-reverse
sm:flex-row sm:justify-end gap-3` pour garder l'action principale accessible au pouce.
- **Boutons** : confirmer `bg-red-600 hover:bg-red-700 text-white` (en Tailwind v4, `hover:` est
  déjà limité à `@media (hover: hover)`) ; annuler / recommencer `bg-zinc-800 hover:bg-zinc-700
text-white` ; terminer `bg-white hover:bg-zinc-200 text-black` (précédent « Cuisiner en direct ») ;
  tous `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white`.
- **Contraste AA** — calculé (formule WCAG 2.x, luminance relative sRGB ; hex obtenus par
  conversion OKLCH → sRGB des tokens de `tailwindcss/theme.css` ; `zinc-100`, `zinc-300`, `red-400`
  retombent sur les valeurs publiées en spec 009, ce qui valide la conversion) :

  | Élément                             | Avant-plan           | Fond                 | Ratio   | Seuil | OK  |
  | ----------------------------------- | -------------------- | -------------------- | ------- | ----- | --- |
  | Texte « Supprimer »                 | `white` `#ffffff`    | `red-600` `#e7000b`  | 4.77:1  | 4.5   | oui |
  | idem, survol                        | `white`              | `red-700` `#c10007`  | 6.42:1  | 4.5   | oui |
  | Texte « Annuler » / « Recommencer » | `white`              | `zinc-800` `#27272a` | 14.89:1 | 4.5   | oui |
  | idem, survol                        | `white`              | `zinc-700` `#3f3f46` | 10.44:1 | 4.5   | oui |
  | Texte « Terminer »                  | `black`              | `white`              | 21:1    | 4.5   | oui |
  | Titre                               | `white`              | `zinc-900` `#18181b` | 17.72:1 | 4.5   | oui |
  | Message                             | `zinc-300` `#d4d4d8` | `zinc-900`           | 11.99:1 | 4.5   | oui |
  | Anneau de focus                     | `white`              | `zinc-900`           | 17.72:1 | 3     | oui |
  | Bord du bouton rouge                | `red-600`            | `zinc-900`           | 3.71:1  | 3     | oui |

  Marge faible sur « Supprimer » (4.77) : ne pas descendre en `red-500` (texte blanc sur
  `#fb2c36` non calculé ici — à calculer avant tout changement), ne pas réduire l'opacité.

- **Mouvement** (CA5) dans `styles.css`, uniquement sous `@media (prefers-reduced-motion:
no-preference)` : `dialog.app-dialog[open]` → `dialog-in` 200 ms ease-out (opacité 0 →1,
  translation 0.5 rem, échelle 0.97 → 1) et `dialog.app-dialog[open]::backdrop` → `backdrop-in`
  200 ms (opacité). Célébration : `celebration-pop` 600 ms sur l'emoji « 🎉 » (`aria-hidden`).
  L'animation CSS part au passage de `display: none` à affiché (au `showModal`) — pas
  d'`animate.enter` (la classe serait posée pendant que le `<dialog>` est encore fermé). Aucune
  animation de sortie.
- **Empilement (CA6)** : le `<dialog>` modal est en top layer, au-dessus de la fiche (`z-50`) et du
  mode cuisine (`z-50`) sans z-index. Les toasts (`z-[60]`, hors top layer) passent **sous** le
  `::backdrop` et sont inertes pendant qu'une modale est ouverte : limite acceptée (ADR-0014,
  décision 4). Les toasts des flux de la spec naissent après la fermeture (« Recette supprimée. »
  part après la réponse HTTP qui suit « Supprimer ») et restent donc au-dessus de la fiche comme
  aujourd'hui. Les modales existantes ne changent pas.
- **axe** : `axe.run` sur le `<dialog>` ouvert, options du précédent `my-recipes-page.spec.ts`
  (WCAG 2.2 AA, `color-contrast` coupé dans jsdom, contraste couvert par le tableau ci-dessus et
  la vérification navigateur).

### 7. Garde CA1

`'no-alert': 'error'` ajouté au bloc `files: ['src/**/*.ts']` d'`eslint.config.js` (règle cœur
ESLint 10.14.0 : signale `alert` / `confirm` / `prompt`, nus ou via `window` / `globalThis` —
vérifié dans `eslint/lib/rules/no-alert.js`). Pas de `no-restricted-syntax` (le préréglage AAK en
fusionne déjà une liste, footgun de surcharge). Les templates Angular ne peuvent pas appeler de
globale : pas de règle template. Les `vi.spyOn(window, 'confirm')` des specs ne sont pas des
appels et disparaissent de toute façon avec la migration. La règle n'est activée qu'en dernière
tranche, quand les trois sites sont migrés.

### 8. Bibliothèques

Aucune dépendance ajoutée. `@angular/cdk` et `@angular/aria` absents de `node_modules` ;
`<dialog>` natif suffit (ADR-0014, alternatives). Aucune icône nouvelle.

### 9. Stratégie de test (contrat pour `qa`)

- **Polyfill** `src/testing/dialog-polyfill.ts`, chargé globalement par `setupFiles` ; ne
  s'installe que si `HTMLDialogElement.prototype.showModal` manque. Émule :
  - `showModal()` → attribut `open`, mémorise la modale (pile) ;
  - `close(returnValue?)` → retire `open`, fixe `returnValue`, dispatch `close` ;
  - `keydown` Échap sur `document` avec une modale ouverte → dispatch `cancel` (annulable) sur la
    dernière modale puis, s'il n'est pas annulé, `close()` ;
  - `returnValue` (accesseur) ;
  - exporte `openedAsModal(dialog)` (état mémorisé ; `dialog.matches(':modal')` quand la plateforme
    est native).

  Ce n'est pas une doublure de collaborateur : c'est l'émulation d'une API de plateforme absente
  de l'environnement, au même titre qu'un environnement jsdom.

- **Ce que les tests jsdom prouvent** (par l'utilisateur, `userEvent`, requêtes par rôle/nom) :
  - ouverture modale : `getByRole('alertdialog', { name: 'Supprimer « Tarte aux pommes » ?' })`,
    description « Cette action est définitive. », `aria-modal="true"`, `openedAsModal` vrai ;
  - focus initial : `document.activeElement` = « Annuler » / « Terminer » ;
  - piège : Tab depuis le dernier bouton → premier ; Maj+Tab depuis le premier → dernier (le
    `keydown` annulé empêche `user-event` de déplacer le focus) ;
  - retour du focus : clic sur l'ouvreur, puis « Annuler » / Échap / fond → `activeElement` est
    l'ouvreur ;
  - fond : `userEvent.click(dialogElement)` (cible = le `<dialog>` lui-même) ;
  - suppression seulement après « Supprimer » : `httpMock.expectNone(deletion(id))` pour
    Annuler / Échap / fond, `expectOne` après « Supprimer », puis toast et liste (précédents de
    `my-recipes-page.spec.ts`) ;
  - célébration : titre, `img` de la recette dans le dialogue, « Terminer » / Échap / fond ferment le
    mode cuisine, « Recommencer » ramène « ÉPISODE 1 SUR n » et focalise le titre d'étape.
- **Ce qui reste prouvé au navigateur** (CA6, 1280 et 375 px) : inertie réelle du fond, défilement
  bloqué, contraste rendu, animation et sa coupure sous `prefers-reduced-motion: reduce`, toasts
  au-dessus de la fiche après suppression.
- Rendu de la fiche dans ses tests : la fiche est rendue seule aujourd'hui ; pour la
  confirmation, rendre aussi `ConfirmDialog` (template de test `<app-recipe-detail-modal /><app-confirm-dialog />`)
  ou passer par le harnais `openAccountApp` (qui rend `App`).

### Tranches

- **Tranche 1 — « Mes recettes » demande confirmation dans une modale maison** : polyfill +
  `setupFiles`, `ModalDialog`, `ConfirmationRequest`, `ConfirmationFacade`, `ConfirmDialog` dans
  `app.html`, `recipeDeletionRequest`, styles (défilement, apparition), migration de
  `my-recipes-page.ts`. **Fin** : via `openAccountApp`, CA2 (rôle, nom, description,
  `aria-modal`, focus initial, piège, Échap, fond, retour du focus, axe sans violation) et CA3 pour
  ce point d'entrée (rien n'est supprimé sans « Supprimer » ; après « Supprimer », requête
  `DELETE`, toast et liste rechargée) verts ; plus aucun `confirm(` dans `my-recipes-page.ts`.
- **Tranche 2 — la fiche recette utilise la même modale** : migration de
  `recipe-detail-modal.ts` (`confirmDelete(recipe)`). **Fin** : depuis la fiche, la même
  `alertdialog` s'ouvre au-dessus d'elle ; Échap annule **sans fermer la fiche** ; « Supprimer »
  supprime, ferme la fiche et affiche le toast ; tests de la tranche 1 toujours verts.
- **Tranche 3 — écran de fin du mode cuisine, puis garde CA1** : `CookingCelebration`,
  modifications de `cooking-mode.ts`, `no-alert` dans `eslint.config.js`. **Fin** : CA4 vert
  (`cooking-mode.spec.ts`) ; `pnpm lint` vert avec la règle active, et
  `printf "alert('x');\n" | pnpm exec eslint --stdin --stdin-filename src/app/garde.ts` en échec
  `no-alert` (sortie collée) ; `grep -rnE '\b(alert|confirm|prompt)\(' src/app --include='*.ts'`
  ne renvoie que des specs ou des chaînes ; vérification navigateur CA5/CA6 à 1280 et 375 px.

### 10. Risques & retour arrière

- **Polyfill ≠ navigateur** : l'inertie, le défilement bloqué et l'ordre réel `cancel` → `close`
  ne sont prouvés qu'au navigateur ; un écart de comportement d'Échap (Safari) passerait les
  tests. Couvert par la vérification CA6, à faire sur Chrome **et** Safari/Firefox si possible.
- **Toast émis pendant une modale** (tâche de fond, ex. échec de rechargement du catalogue) :
  invisible au premier plan et non annoncé avant fermeture (limite acceptée, ADR-0014).
- **Retour arrière** : revert des commits de la branche ; aucune donnée, migration ni stockage
  touché. Retirer la règle `no-alert` si l'on revient aux boîtes natives.

### Décisions sur le plan (2026-11-11)

- **Toasts pendant une modale** (utilisateur) : la limite est acceptée. Un toast déjà affiché passe
  sous le fond de la modale jusqu'à sa fermeture.
- **Clic sur le fond de l'écran de fin** (utilisateur) : il est **ignoré**. On ne sort du mode
  cuisine que par « Terminer » ou par Échap. Cette décision remplace l'équivalence avec
  « Terminer » prévue au plan.
- **Focus après une action qui fait disparaître le bouton d'origine** (session principale) : le
  comportement actuel est conservé. Aucune amélioration dans cette spec.
- **Tab qui boucle dans la modale, émulation de test globale par `setupFiles`, nom
  `ConfirmationFacade`** (session principale) : acceptés, comme le plan les décrit.

## Plan de test

### Tranche 1 — « Mes recettes » demande confirmation dans une modale maison

**Infrastructure de test** (classée ainsi par le § 2 et le § 9 du plan, et par la décision
« émulation de test globale par `setupFiles` ») :

- `src/testing/dialog-polyfill.ts` : émulation de `showModal()`, `close(returnValue?)`, `returnValue`
  et d'Échap (`cancel` annulable, puis `close`) sur la modale du dessus. Elle ne s'installe que si
  `'showModal' in HTMLDialogElement.prototype` est faux. Elle exporte `openedAsModal(dialog)`, qui
  bascule sur `dialog.matches(':modal')` quand la plateforme est native.
- L'événement `close` est émis **synchrone**. Le navigateur, lui, le met en file : c'est une
  simplification assumée, sans effet sur une directive qui réagit à `close`, et elle reste neutre
  sous les fake timers de la tranche 3.
- Une modale retirée du DOM sort de la pile, sans événement, comme au top layer.
- `angular.json` : `test.options.setupFiles: ["src/testing/dialog-polyfill.ts"]`. Ce câblage
  ne produit aucun avertissement de compilation.

**Domaine pur** — `src/app/features/recipes/domain/recipe-deletion.spec.ts` (carve-out, 2 tests,
`it.each`) :

- `recipeDeletionRequest(titre)` vaut exactement `{ title: 'Supprimer « {titre} » ?', message:
'Cette action est définitive.', confirmLabel: 'Supprimer' }`. Le test porte sur deux titres, pour
  qu'un libellé codé en dur échoue.

**Facade** — `src/app/core/dialogs/confirmation.facade.spec.ts` (7 tests, `TestBed.inject`) :

- Au démarrage, `request()` vaut `null`.
- `ask(req)` publie `req` dans `request()`, et sa promesse reste en attente (course contre
  `Promise.resolve`).
- `answer(true)` résout `true`, `answer(false)` résout `false`, et `request()` repasse à `null`
  (`it.each`).
- La demande est vidée **avant** la reprise de l'appelant : dans le `then`, `request()` vaut `null`.
- Deux demandes successives sont indépendantes : `[true, false]`, et la seconde est visible entre
  les deux.
- Une demande qui en remplace une autre résout la précédente à `false`. La nouvelle est publiée et
  reste en attente.
- `answer` sans demande en attente ne fait rien : la demande suivante est publiée et reste en
  attente.

**Page** — `src/app/features/account/ui/my-recipes-page.spec.ts` (via `openAccountApp`, qui rend
`App`, donc l'hôte racine `ConfirmDialog`). Le helper `askToDelete(titre)` clique l'ouvreur, attend
la stabilité, puis exige `getByRole('alertdialog', { name: 'Supprimer « titre » ?' })` et un vrai
`HTMLDialogElement`.

- **Rôle, nom et description** : `getByRole('alertdialog', { name: 'Supprimer « Tarte aux pommes » ?',
description: 'Cette action est définitive.' })` désigne le dialogue ouvert. On vérifie aussi
  `aria-modal="true"` et `openedAsModal(dialog)` vrai.
- **Boutons et focus initial** : les boutons sont, dans l'ordre, `['Annuler', 'Supprimer']`, et
  `document.activeElement` est « Annuler ».
- **Bouclage** : depuis « Annuler », on enchaîne de vrais `userEvent.tab()`, `tab()`,
  `tab({ shift: true })` et `tab({ shift: true })`. Le focus passe par Supprimer, Annuler,
  Supprimer, puis Annuler.
- **Annulation** (`it.each` sur « Annuler », Échap et un clic sur le fond, cible = le `<dialog>`) :
  aucun `DELETE` (`httpMock.expectNone(deletion('tarte'))`), plus aucune `alertdialog`, et la
  liste est inchangée.
- **Retour du focus** (`it.each`, mêmes trois voies) : `document.activeElement` est le bouton
  « Supprimer Tarte aux pommes » qui a ouvert la confirmation.
- **Glisser** : on appuie sur le message, puis on relâche sur le fond. `user-event` émet alors
  `click` sur l'ancêtre commun, le `<dialog>`. La confirmation reste ouverte et modale, et aucun
  `DELETE` ne part.
- **Suppression** : on vérifie une seule confirmation, celle de la recette, puis « Supprimer »
  envoie `DELETE /api/recipes/tarte` et le rechargement de la liste. Ensuite, plus aucune
  `alertdialog`, et la liste vaut `['Soupe au pistou']`.
- **Toast** : après « Supprimer », la pile « Notifications » vaut `['Succès : Recette supprimée.']`.
- **Focus après suppression** : la carte disparaît, et `document.activeElement` est `body`
  (comportement actuel conservé, décision du 2026-11-11).
- **Échec** : si `DELETE` répond 500, la liste n'est pas rechargée et reste inchangée.
- **Deux demandes** : la première (Tarte) est annulée, la seconde (Soupe) est confirmée. Seul
  `DELETE /api/recipes/soupe` part, et la liste vaut `['Tarte aux pommes']`.
- **axe** : `axe.run(dialog)`, avec les options WCAG 2.2 AA du fichier, ne relève aucune violation.

**Adaptations de `my-recipes-page.spec.ts`** : il ne s'agit pas d'adaptations mécaniques. C'est
un changement de contrat, puisque `confirm` laisse place à l'`alertdialog`. Chaque test devient
rouge par une assertion.

- « supprime une recette après confirmation… » devient « …après « Supprimer » dans la
  confirmation… ». Le `vi.spyOn(window, 'confirm')` est remplacé par des clics dans la modale.
  `toHaveBeenCalledTimes(1)` devient `confirmations()` égal à `[dialog]` : une seule confirmation,
  celle de la recette, ce qui est plus fort. On ajoute `confirmations()` égal à `[]` après
  « Supprimer ». L'assertion `titles()` est inchangée.
- « garde la recette… quand la suppression échoue » : on remplace seulement le spy par un clic sur
  « Supprimer ». `expectNone(MY_RECIPES)` et `titles()` sont inchangés.
- « ne supprime rien quand la confirmation est refusée » devient un `it.each` sur les trois voies
  d'annulation. `expectNone(deletion('tarte'))` et `titles()` sont inchangés, et on ajoute
  `confirmations()` égal à `[]`.
- Comptage `expect(` : **27 → 42**. Les trois tests adaptés passent de 4 à 6 (+1 pour le premier,
  +1 pour le dernier) ; les 13 autres viennent des tests neufs. `httpMock.expectNone` : 2 → 4
  (les 2 nouveaux viennent des tests « glisser » et « deux demandes »). Aucune assertion relâchée
  ni retirée. L'`afterEach` garde `vi.restoreAllMocks()`.

**Sweeps** :

- `window.confirm` et `spyOn(window` : seuls les 3 tests ci-dessus. `recipe-detail-modal.spec.ts`
  ne simule pas `confirm`, et la fiche relève de la tranche 2.
- Le libellé « Êtes-vous sûr… » n'est asserté par aucun test.
- Pour l'état seedé, `ConfirmationFacade.request` vaut `null` par défaut, et l'hôte ne rend alors
  rien. Sous la sonde réaliste, avec `<app-confirm-dialog />` posé dans `app.html`, les 66 fichiers
  front sont verts (1646 tests). Aucune suite du shell n'est impactée.

**Sonde réaliste jetable** :

- Contenu : `ModalDialog`, `ConfirmationFacade`, `ConfirmDialog`, `recipeDeletionRequest`,
  `app.html`/`app.ts` et la migration de `my-recipes-page.ts`, tels que décrits au § 4.
- Avec la sonde, `pnpm run test` est vert : 66/66 fichiers, 1646/1646 tests. Les oracles ne se
  contredisent pas.
- Mutations de la directive :
  - sans la garde `pointerdown`, le test « glisser » tombe ;
  - sans le bouclage, le test Tab/Maj+Tab tombe ;
  - sans la restauration du focus, les 3 tests de retour du focus tombent ;
  - sans le focus initial, 2 tests tombent ;
  - avec `open` au lieu de `showModal()`, 4 tests tombent (Échap, modale, glisser).
- La sonde a ensuite été retirée fichier par fichier : `app.html`, `app.ts` et `my-recipes-page.ts`
  restaurés depuis leur copie, et les 5 fichiers créés supprimés.

**Preuve RED** :

- Prise le 2026-11-11 10:49, après `pnpm run ng cache clean`, avec un scaffold **inerte** posé le
  temps de la preuve : `ConfirmationRequest`, une `ConfirmationFacade` dont `request` reste `null`
  et `ask` rend `false`, et un `recipeDeletionRequest` qui rend des libellés vides. Le scaffold a
  été retiré ensuite.
- `pnpm run typecheck` est vert. `pnpm run test` : **23 failed / 1646 total** (3 fichiers en échec,
  63 verts). `pnpm run test:server` est vert (40 fichiers, 1202 tests). `pnpm run format:check` est
  vert.
- Nature des échecs : 7 `AssertionError`, côté facade et domaine, et 16
  `TestingLibraryElementError` : « Unable to find role "alertdialog" » (comportement absent).
  Aucune erreur de harnais.
- `pnpm run lint` : nos fichiers de test sont sans erreur. Les seules erreurs relevées venaient des
  paramètres `void` du scaffold jetable.
- Sans scaffold (état rendu) :
  - `pnpm run typecheck` échoue uniquement sur `TS2307` (`./confirmation-request`,
    `./confirmation.facade`, `./recipe-deletion`) et sur sa cascade `TS2571` ;
  - `pnpm run lint` échoue de même, avec 38 erreurs `no-unsafe-*` en cascade sur les deux specs
    concernées ;
  - `format:check` est vert.

Scaffold dû au GREEN :

- `src/app/core/dialogs/confirmation-request.ts` : `ConfirmationRequest`.
- `src/app/core/dialogs/confirmation.facade.ts` : `ConfirmationFacade`, avec `request: Signal<ConfirmationRequest | null>`,
  `ask(request): Promise<boolean>` et `answer(confirmed: boolean): void`.
- `src/app/features/recipes/domain/recipe-deletion.ts` : `recipeDeletionRequest(title: string): ConfirmationRequest`.
- `ModalDialog` et `ConfirmDialog` dans `src/app/shared/ui/dialog/`, `<app-confirm-dialog />` dans
  `app.html`, et la migration de `my-recipes-page.ts`, qui n'aura plus de `confirm(`.
- Les styles du § 6 ne sont pas couverts en jsdom (défilement et apparition) : ils sont prouvés au
  navigateur (CA6).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 10:49, 23 failed / 1646 total — assertions comportementales, scaffold inerte posé ; typecheck, test:server et format verts).

### Tranche 2 — la fiche recette utilise la même modale

**Montage** — `src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts`. `openDetailOf`
rend `<app-recipe-detail-modal /><app-confirm-dialog /><app-toast-stack />`, trois sœurs comme dans
`app.html` : la confirmation est hors du sous-arbre de la fiche, comme en production. Le helper
`openDeletionOfMine()` ouvre la fiche « Gratin de la maison » (`r-1`, `canEdit`) dans un catalogue
`[r-1, r-2]`. `askToDelete()` clique « Supprimer cette recette », attend la stabilité et exige
`getByRole('alertdialog', { name: 'Supprimer « Gratin de la maison » ?' })`, qui doit être un vrai
`HTMLDialogElement`.

Tests (11, dans `describe('RecipeDetailModalComponent — confirmation de suppression')`) :

- **Ouverture au-dessus de la fiche** : l'`alertdialog` nommée `Supprimer « Gratin de la maison » ?`
  et décrite par `Cette action est définitive.`, avec `aria-modal="true"` et `openedAsModal` vrai.
  Ses boutons valent `['Annuler', 'Supprimer']`, `document.activeElement` est « Annuler », et le
  titre `h2` de la fiche est toujours présent.
- **Annulation sans fermer la fiche** (`it.each`, 3 tests : Échap, « Annuler », clic sur le fond
  de la confirmation) : `httpMock.expectNone(deletion('r-1'))`, plus aucune `alertdialog`, et le
  titre de la fiche est toujours présent.
- **Retour du focus** (`it.each`, 3 tests, mêmes voies) : `document.activeElement` est le bouton
  « Supprimer cette recette » de la fiche.
- **Second Échap** : le premier Échap ferme la confirmation et la fiche reste ouverte. Le second
  ferme la fiche (titre absent). Aucune `alertdialog` et aucun `DELETE`.
- **Suppression** : « Supprimer » envoie `DELETE /api/recipes/r-1`. Ensuite, plus aucune
  `alertdialog`, la fiche est fermée et `RecipeService.recipes()` vaut `['r-2']`.
- **Toast** : après « Supprimer », la pile « Notifications » vaut `['Succès : Recette supprimée.']`.
- **axe** : `axe.run` sur tout le montage (fiche + confirmation ouverte), avec les options
  WCAG 2.2 AA du fichier. Aucune violation n'est relevée.

**Adaptations** (aucune valeur attendue modifiée, aucune assertion retirée) :

- `recipe-detail-modal.spec.ts` : les 4 tests existants ne simulent pas `window.confirm`. Seule la
  construction de `openDetailOf` change : elle rend le montage à trois sœurs au lieu du composant
  seul, et prend un 3ᵉ paramètre optionnel `otherRecipes` (défaut `[]`, liste servie inchangée
  pour eux). Ces tests restent verts sans implémentation.
- `asDialog` passe de `my-recipes-page.spec.ts` à `src/testing/dialog-polyfill.ts`, qui exporte
  déjà `openedAsModal`. Corps identique, partagé par les deux specs au lieu d'être dupliqué.
- Comptage `expect(` : `recipe-detail-modal.spec.ts` **6 → 23** (+17, tous dans les tests neufs) ;
  `httpMock.expectNone` 0 → 2. `my-recipes-page.spec.ts` inchangé : 42 `expect(`, 5 `expectNone`.

Adaptation mécanique : `recipe-detail-modal.spec.ts`, `my-recipes-page.spec.ts`, `src/testing/dialog-polyfill.ts` — 1 montage repointé, 1 helper déplacé, aucune valeur attendue modifiée

**Sweeps** :

- `confirm(`, `'confirm'`, `spyOn(window` et le libellé « Êtes-vous sûr… » dans `src` : seul
  l'appel applicatif de `recipe-detail-modal.ts` subsiste. Aucun test ne le simule ni ne
  l'asserte.
- « Supprimer cette recette » : les seuls tests qui l'utilisent sont les 2 tests existants de
  `recipe-detail-modal.spec.ts` (bouton réservé à l'auteur). Le nom du bouton ne change pas.
- La suppression par la fiche passe aussi par `RecipeService.deleteRecipe` (tests du service et
  de `catalog-page.spec.ts`), dont le contrat ne change pas.

**Sonde réaliste jetable** :

- Contenu : la migration de `recipe-detail-modal.ts` décrite au § 4 du plan, c'est-à-dire
  `confirmDelete(r)` et `async confirmDelete(recipe)` qui attend
  `confirmations.ask(recipeDeletionRequest(recipe.title))` puis appelle `deleteRecipe(recipe.id)`.
- Avec la sonde, `pnpm run test` passe : 66/66 fichiers et **1657/1657** tests. `typecheck`, `lint`
  et `format:check` sont verts. Les oracles ne se contredisent pas, et axe ne relève aucune
  violation sur la fiche avec la confirmation ouverte.
- Mutations de la sonde :
  - Échap écouté sur `document` par la fiche (bulle jusqu'à elle) : 3 tests tombent, les deux
    voies Échap et le second Échap ;
  - fiche fermée sur un refus : 7 tests tombent ;
  - suppression sans attendre la réponse : 4 tests tombent ;
  - libellé construit sur l'id : 11 tests tombent.
- La sonde a été retirée : `recipe-detail-modal.ts` a été restauré depuis sa copie, puis
  `git diff --quiet` a confirmé qu'il est identique à `HEAD`.

**Preuve RED** :

- Prise le 2026-11-11 11:08, après `pnpm run ng cache clean`, sans scaffold. Tous les symboles
  utilisés existent depuis la tranche 1.
- `pnpm run typecheck` est vert. `pnpm run test` : **11 failed / 1657 total** (1 fichier en échec,
  65 verts). `pnpm run test:server` est vert (40 fichiers, 1202 tests). `pnpm run lint` et
  `pnpm run format:check` sont verts.
- Nature des échecs : 11 `TestingLibraryElementError` : « Unable to find an accessible element
  with the role "alertdialog" and name "Supprimer « Gratin de la maison » ? ». C'est le
  comportement absent : la fiche appelle encore `window.confirm`, que jsdom n'implémente pas
  (« Not implemented: Window's confirm() method »). Aucune erreur de harnais. Les 4 tests existants
  de la fiche et toutes les suites de la tranche 1 restent verts.

Scaffold dû au GREEN : aucun nouveau symbole. Il reste la migration de
`src/app/components/recipe-detail-modal/recipe-detail-modal.ts`. Le template appelle
`confirmDelete(r)`, et `protected async confirmDelete(recipe: Recipe): Promise<void>` passe par
`ConfirmationFacade.ask(recipeDeletionRequest(recipe.title))`. Ensuite, il ne reste plus de
`confirm(` dans ce fichier.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 11:08, 11 failed / 1657 total — assertions comportementales, sans scaffold ; typecheck, lint, test:server et format verts).

### Tranche 3 — écran de fin du mode cuisine, puis garde CA1

**Montage** — `src/app/components/cooking-mode/cooking-mode.spec.ts` (nouveau ; aucun test du mode
cuisine n'existait). `openCookingMode()` rend `CookingModeComponent` avec les providers HTTP de la
fiche (session, catalogue et favoris répondus, sinon `whenStable` attend les requêtes), puis
`RecipeService.startCookingMode(recette)`. La recette (`aRecipe`) a 3 étapes titrées, la première
« Préparer les légumes », et la photo `https://images.example.com/gratin.jpg`. `finishLastStep()`
clique deux fois « Étape suivante → », vérifie « ÉPISODE 3 SUR 3 », clique « 🎉 Recette terminée ! »
et exige `getByRole('dialog', { name: 'Bon appétit !' })`, vrai `HTMLDialogElement`.
`CookingCelebration` n'a pas de spec isolé : composant présentationnel, couvert par son parent.

Tests (9, dans `describe('CookingModeComponent — écran de fin')`) :

- **Ouverture** : la `dialog` nommée « Bon appétit ! » et décrite par « Vous avez terminé « Gratin
  de la maison ». », aucune `alertdialog`, `aria-modal="true"`, `openedAsModal` vrai ; ses `img`
  valent exactement `[[src de la recette, alt ""]]` (photo décorative, le titre est à côté) ; ses
  boutons valent `['Terminer', 'Recommencer']`.
- **Plus d'alert** : `vi.spyOn(window, 'alert')` n'est jamais appelé quand on termine la recette.
- **Focus et bouclage** : `document.activeElement` est « Terminer » ; `tab()`, `tab()`,
  `tab({ shift: true })`, `tab({ shift: true })` visitent Recommencer, Terminer, Recommencer,
  Terminer.
- **Sortie** (`it.each`, 2 tests : « Terminer », Échap) : plus de `dialog`, plus de titre `h2` du
  mode cuisine, `RecipeService.cookingModeRecipe()` vaut `null` ; à la réouverture, « ÉPISODE 1
  SUR 3 » et aucune `dialog`.
- **Minuteur** : à la dernière étape, `vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })`
  (seul le minuteur est simulé, l'ordonnanceur zoneless garde ses vrais `setTimeout`), « Start »,
  3 s → « 00:03 » ; puis fin, « Terminer », réouverture et 5 s de plus → « 00:00 » et bouton
  « Start » (minuteur remis à zéro **et** arrêté).
- **Fond ignoré** (décision du 2026-11-11) : `userEvent.click(dialog)` laisse la `dialog`
  connectée et modale, le mode cuisine ouvert sur la même recette, « ÉPISODE 3 SUR 3 ».
- **Recommencer** : plus de `dialog`, « ÉPISODE 1 SUR 3 », mode cuisine ouvert, et
  `document.activeElement` est le titre `h3` « Préparer les légumes ».
- **axe** : `axe.run(dialog)` avec les options WCAG 2.2 AA des tranches 1-2 : aucune violation.

**Garde CA1** — `scripts/lint-guards.spec.ts` (nouveau, Vitest Node via `pnpm test:server`, qui
inclut déjà `scripts/**/*.spec.ts`) : l'API `ESLint` (`cwd` = racine du dépôt, donc
`eslint.config.js`) lint un échantillon contenant `alert(`, `confirm(` et `window.prompt(` avec
`lintText(…, { filePath: 'src/main.ts' })`. On attend `fatalErrorCount` 0 et exactement trois
messages `no-alert`, lignes 2, 3, 4, sévérité 2.

- Pourquoi `src/main.ts` : le lint typé (`projectService`) refuse un fichier inconnu du projet
  TypeScript (« Parsing error: … was not found by the project service », vérifié). Le contenu est
  remplacé par l'échantillon, le fichier sur disque n'est pas touché ; le point d'entrée est le
  chemin le plus stable du bloc `src/**/*.ts`.
- `fatalErrorCount` 0 garantit que l'échec vient de la règle absente, pas d'un parsing raté.

**Adaptations** : aucune. Aucun test ne simule `window.alert` ni n'exerce la fin du mode cuisine.
Comptage `expect(` : `cooking-mode.spec.ts` 0 → 29, `scripts/lint-guards.spec.ts` 0 → 2 ; aucun
autre fichier de test modifié.

**Sweeps** :

- `spyOn(window`, `window.alert`, `'alert'` dans les specs : seul le nouveau test ; les autres
  occurrences sont des rôles ARIA `alert`, sans rapport.
- `Recette terminée`, `startCookingMode`, `cookingModeRecipe`, `exitCookingMode`, `ÉPISODE`,
  `Quitter le lecteur` dans les specs : aucun autre test. `app-icons.spec.ts` ne touche que l'icône
  du bouton « Cuisiner en direct » de la fiche, inchangé.
- Le libellé « Félicitations ! Bon appétit… » n'est asserté par aucun test.
- État seedé : `finished` vaut `false` par défaut, le mode cuisine fermé ne rend rien ; `App`
  rend `CookingModeComponent` sans recette, donc aucune suite du shell n'est impactée (vérifié par
  la sonde : 67/67 fichiers verts).
- `grep -rnE '\b(alert|confirm|prompt)\(' src/app --include='*.ts'` hors specs, après sonde : seuls
  des méthodes ou signals homonymes (`this.confirm(…)`, `alert()`, `prompt()` en template), que
  `no-alert` ne signale pas (`pnpm lint` vert avec la règle active).

**Sonde réaliste jetable** :

- Contenu : `CookingCelebration` (`features/recipes/ui/cooking-celebration.ts`) conforme au § 4,
  `cooking-mode.ts` migré (`finished`, `finishCooking`, `finish`, `restart` + `afterNextRender`
  sur `#stepHeading` `tabindex="-1"`), `ModalDialog` avec un input `closeOnBackdrop` (défaut
  `true`, `false` pour la célébration), `'no-alert': 'error'` dans le bloc `src/**/*.ts`.
- Avec la sonde : `pnpm run test` 67/67 fichiers, **1666/1666** ; `pnpm run test:server` 41/41,
  **1203/1203** ; `typecheck`, `lint`, `format:check` verts. `printf "alert('x');\n" | pnpm exec
eslint --stdin --stdin-filename src/main.ts` → `1:1 error Unexpected alert no-alert`.
- Mutations (chacune isolée, sonde restaurée entre deux) :
  - fond non ignoré (`closeOnBackdrop` à `true`) : le test « fond » tombe ;
  - sans focus du titre après « Recommencer » : le test « Recommencer » tombe ;
  - `finish` sans retour à l'étape 1 ni remise à zéro : 3 tests tombent (2 sorties, minuteur) ;
  - remise à zéro du minuteur seule retirée : le test minuteur tombe ;
  - `window.alert` conservé dans `finishCooking` : le test « plus d'alert » tombe ;
  - focus initial sur « Recommencer » : le test focus tombe ;
  - `alt` = titre de la recette : le test d'ouverture tombe ;
  - `dismissed` non relié (Échap ignoré) : le test Échap tombe.
- Retrait fichier par fichier : `modal-dialog.ts`, `cooking-mode.ts`, `eslint.config.js` restaurés
  depuis leur copie, `cooking-celebration.ts` supprimé ; `git diff --quiet` confirme les fichiers
  suivis identiques à `HEAD`.

**Preuve RED** :

- Prise le 2026-11-11 11:24, après `pnpm run ng cache clean`, sans scaffold : le spec n'importe
  aucun symbole nouveau.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run format:check` verts.
- `pnpm run test` : **9 failed / 1666 total** (1 fichier en échec, 66 verts). Les 9 échecs sont
  `TestingLibraryElementError: Unable to find an accessible element with the role "dialog" and
name "Bon appétit !"` (comportement absent : la fin appelle encore `alert`). Aucune erreur de
  harnais ; le test minuteur franchit « 00:03 » avant d'échouer sur la modale.
- `pnpm run test:server` : **1 failed / 1203 total** : `lint-guards.spec.ts`, `AssertionError`,
  messages `no-alert` attendus 3, reçus `[]` (règle absente).
- Tranches 1 et 2 vertes : `my-recipes-page.spec.ts` et `recipe-detail-modal.spec.ts` passent.

Scaffold dû au GREEN (aucun symbole référencé par les tests) :

- `src/app/features/recipes/ui/cooking-celebration.ts` : `CookingCelebration`
  (`app-cooking-celebration`), `recipe = input.required<Pick<Recipe, 'title' | 'imageUrl'>>()`,
  sorties `finish` et `restart`.
- `src/app/components/cooking-mode/cooking-mode.ts` : `finished`, `finish()`, `restart()`, titre
  d'étape `h3` focalisable, plus d'`alert(`.
- `src/app/shared/ui/dialog/modal-dialog.ts` : un moyen d'ignorer le clic sur le fond pour la
  célébration (la décision du 2026-11-11 remplace « fond = Terminer » ; la sonde a pris un input
  `closeOnBackdrop`, défaut `true`, sans effet sur la confirmation). Choix laissé au GREEN.
- `eslint.config.js` : `'no-alert': 'error'` dans le bloc `files: ['src/**/*.ts']`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-11 11:24, 9 failed / 1666 total côté front, et 1 failed / 1203 total côté serveur ; assertions comportementales, sans scaffold ; typecheck, lint et format verts).

## Journal des tranches

- **Tranche 1 — « Mes recettes » demande confirmation dans une modale maison** : GREEN 1646 passed / 1646 total · refactor : bouclage Tab de `ModalDialog` réécrit sans ternaire imbriqué (paire bord / cible)
- **Tranche 2 — la fiche recette utilise la même modale** : GREEN 1657 passed / 1657 total · refactor : aucun (migration de trois lignes, aucun doublon à factoriser)
- **Tranche 3 — écran de fin du mode cuisine, puis garde CA1** : GREEN 1666 passed / 1666 total (serveur : `lint-guards` vert) · refactor : remise à l'étape 1 commune à `finish` et `restart` sortie dans `backToFirstStep()`

## Implémentation

### Tranche 1

- `ConfirmationFacade` est déclarée par `@Injectable({ providedIn: 'root' })`. La première
  version utilisait `@Service()`, qui existe dans Angular 22 mais n'apparaît nulle part ailleurs
  dans le dépôt ; la session principale l'a remplacé par `@Injectable` pour garder le code
  homogène.
- `ModalDialog` : `initialFocus` est un `input.required<HTMLElement>()` (les deux consommateurs le
  fournissent). Les écoutes `keydown` / `pointerdown` / `click` / `close` passent par `host`.
  L'appui de départ est mémorisé sur `pointerdown` (cible = le `<dialog>`) et le `click` ne ferme
  que si l'appui est parti du fond. `dismissed` n'est émis que si l'hôte est encore connecté.
- Ensemble des éléments focalisables du bouclage : liens, boutons, champs et `[tabindex]` non
  négatif, hors `disabled`.
- Styles dans `src/styles.css` : `:root:has(dialog:modal) { overflow: hidden }`, keyframes
  `dialog-in` / `backdrop-in` appliquées à `dialog.app-dialog[open]` et à son `::backdrop`, sous
  `prefers-reduced-motion: no-preference` uniquement.
- Vérification navigateur (inertie, défilement bloqué, animation, contraste) non jouée dans cette
  tranche : aucun serveur autorisé par le brief. Elle reste due au CA6 (tranche 3) et porte sur une
  surface déjà atteignable (« Mes recettes »).

### Tranche 2

Implémentée par la session principale :

- `recipe-detail-modal.ts` : `confirmDelete(recipe)` attend
  `ConfirmationFacade.ask(recipeDeletionRequest(recipe.title))`, puis appelle
  `deleteRecipe(recipe.id)`. Le fichier ne contient plus de `confirm(`.
- Le template passe la recette (`confirmDelete(r)`) au lieu de son id.
- Aucun changement dans la fiche elle-même : la confirmation vit dans l'hôte unique du shell.
  Échap la ferme donc sans remonter jusqu'au fond de la fiche.

### Tranche 3

- `ModalDialog` gagne `closeOnBackdrop = input(true)` : le clic sur le fond n'émet `dismissed`
  que si l'input est vrai. La confirmation ne le passe pas et garde son comportement ;
  `CookingCelebration` le met à `false` (décision du 2026-11-11). Échap passe toujours par
  l'événement natif `close`, donc équivaut à « Terminer ».
- `CookingCelebration` (`features/recipes/ui/cooking-celebration.ts`) : `<dialog appModalDialog>`
  sans `role` explicite, `aria-modal`, nommé par `h2#celebration-title`, décrit par
  `p#celebration-recipe` ; photo `alt=""` ; emoji « 🎉 » `aria-hidden` animé par
  `celebration-pop` (600 ms, dans `styles.css`, sous `prefers-reduced-motion: no-preference`) ;
  boutons « Terminer » (focus initial) puis « Recommencer ».
- `CookingModeComponent` : `finished` (signal), `finishCooking()` arrête et remet le minuteur à
  zéro puis ouvre l'écran de fin ; `finish()` et `restart()` partagent `backToFirstStep()`
  (`finished` à faux, étape 1, minuteur remis à zéro) ; `finish()` sort ensuite du mode cuisine.
  `restart()` focalise le `h3` d'étape (`#stepHeading`, `tabindex="-1"`, `focus:outline-none`)
  par `afterNextRender`, après la restitution du focus par `ModalDialog` à sa destruction.
- `eslint.config.js` : `'no-alert': 'error'` dans le bloc `src/**/*.ts`.
  `printf "alert('x');\n" | pnpm exec eslint --stdin --stdin-filename src/main.ts` →
  `1:1 error Unexpected alert no-alert`. Le `grep` des appels `alert(` / `confirm(` / `prompt(`
  hors specs ne renvoie que des méthodes ou signals homonymes, que la règle ne signale pas
  (`pnpm run lint` vert).
- Vérification navigateur CA5/CA6 (1280 et 375 px) non jouée : aucun serveur autorisé par le
  brief. Elle reste due, et porte sur des surfaces atteignables (mode cuisine, « Mes recettes »,
  fiche).

## Verify

### Revue de PR (2026-11-11, code-reviewer)

**Verdict : PASS**, console propre (seuls les 502 attendus de `/api`, l'API n'étant pas lancée).

Environnement : front seul, `pnpm exec ng serve --port 4201 --proxy-config proxy.conf.json`,
Chromium du panneau navigateur. Sans API, pas de recette : les modales sont ouvertes par la
console (`ng.getComponent(app-confirm-dialog).confirmations.ask(…)` et
`ng.getComponent(app-cooking-mode).recipeService.startCookingMode(recette de démo à 1–2 étapes)`),
les interactions passent par de vrais clics et de vraies touches.

Steps et constats :

1. Route `/`, 1280×800. Focus sur un bouton de la barre, puis `ask(Supprimer « Tarte aux pommes » ?)` :
   `dialog.matches(':modal')` vrai (top layer), `role="alertdialog"`, `aria-modal="true"`,
   focus initial sur « Annuler », `:root` en `overflow: hidden`, animations `dialog-in` 200 ms et
   `backdrop-in` actives. Fond inerte : `elementFromPoint` sur l'ouvreur rend le backdrop,
   `opener.focus()` est sans effet, et l'arbre d'accessibilité ne contient plus que la modale.
2. Tab, Tab, Maj+Tab, Maj+Tab (touches réelles) : Supprimer, Annuler, Supprimer, Annuler.
3. Échap : promesse résolue à `false`, modale retirée, focus rendu à l'ouvreur, défilement rétabli.
4. Clic réel sur le fond : `false`, focus rendu à l'ouvreur. Glisser du message vers le fond :
   la modale reste ouverte et modale.
5. Deux `ask` successifs : la première promesse est résolue à `false`, la seconde est publiée
   (titre « B ? ») et reste en attente. Clic réel sur « Supprimer » : `true`, modale retirée.
6. Contraste mesuré sur le rendu (pixel canvas sRGB) : blanc sur `red-600` `rgb(231,0,11)`
   **4.77:1**, survol `red-700` 6.42:1, « Annuler » 14.89:1, titre 17.72:1, message 11.99:1,
   bord rouge sur `zinc-900` 3.71:1. Identique au tableau du plan.
7. 375×812 : modale de 327 px, boutons pleine largeur empilés (« Supprimer » au-dessus,
   « Annuler » dessous). Page rendue artificiellement haute (div temporaire, retirée ensuite) :
   la molette ne fait pas défiler le fond tant que la modale est ouverte.
8. Mode cuisine, 375 px : « Recette terminée ! » ouvre « Bon appétit ! » (`:modal`, pas de `role`
   explicite, nom « Bon appétit ! », description « Vous avez terminé « Gratin de la maison ». »),
   focus sur « Terminer », emoji animé `celebration-pop`. Clic réel sur le fond : ignoré, la modale
   reste ouverte, le mode cuisine aussi (le focus passe sur le `<dialog>`, reste dans la modale).
   « Recommencer » : écran retiré, « ÉPISODE 1 SUR 2 », focus sur le `h3` « Préparer les légumes ».
   Nouvelle fin puis Échap : mode cuisine fermé, étape 0, minuteur 0 et arrêté.
9. Mode cuisine, 1280 px : écran de 497 px centré, « Terminer » (anneau de focus visible) puis
   « Recommencer ». Clic réel sur « Terminer » : mode cuisine fermé, étape 0, minuteur 0.
10. `prefers-reduced-motion` : le panneau ne sait pas l'émuler. Vérification structurelle par le
    CSSOM : les trois règles d'animation (`dialog.app-dialog[open]`, son `::backdrop`,
    `.celebration-pop`) n'existent que sous `@media (prefers-reduced-motion: no-preference)`.

Captures d'écran (fichiers locaux de la session) :

- confirmation à 1280 px : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794393944309-64x3uc.jpg`
- confirmation à 375 px : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794393984345-g6oyya.jpg`
- écran de fin à 375 px : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794394015465-cmsf7j.jpg`
- écran de fin à 1280 px : `/home/j-ned/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794394048793-j3togo.jpg`

Console : 4 erreurs « 502 (Bad Gateway) » sur `/api` (attendues sans API), aucune autre erreur ni
warning applicatif. Le seul warning restant (« Canvas2D … willReadFrequently ») vient du script de
mesure du contraste de la revue, pas de l'app.

Serveur arrêté ensuite : groupe de processus tué (`kill -TERM -- -<pgid>`), aucun processus
restant, `ss -ltnp` ne montre plus d'écoute sur 4201 (ni sur 3000 et 4200).

Non vérifié au navigateur : Safari et Firefox (Chromium seul), coupure réelle de l'animation sous
`reduce` (vérifiée par le CSSOM seulement), toast « Recette supprimée. » au-dessus de la fiche après
une vraie suppression (pas d'API ; couvert par les tests jsdom), blocage du défilement tactile iOS.

## Review code

**Verdict** : APPROVED
**Gates CI locaux** : après `pnpm ng cache clean` — `pnpm run icons:check` exit 0 · `pnpm run format:check` exit 0 · `pnpm run typecheck` exit 0 (app + spec + server) · `pnpm run lint` exit 0 · `pnpm run test` exit 0 (67/67 fichiers, 1666/1666) · `pnpm run test:server` exit 0 (41/41, 1203/1203, `scripts/lint-guards.spec.ts` inclus) · `pnpm run build` exit 0 ✅
**Checks mécaniques** : `5 hit(s) — immutabilite altitude presenter`. `immutabilite` × 3 (`src/testing/dialog-polyfill.ts:8,38,49`, `splice`/`push` sur `modals`) levé : pile privée au module, non exportée, qui émule l'état mutable du top layer dans l'infrastructure de test, pas une structure partagée de l'app. `altitude` et `presenter` : advisory (cf. plus bas).
**Warnings de gate** : aucun (sorties entières lues : ni warning de compilation, ni stderr de test, ni warning de build).
**Rendu compilé** : ✅ — `styles-*.css` contient `:root:has(dialog:modal){overflow:hidden}`, les règles `dialog.app-dialog[open]…` sous `prefers-reduced-motion:no-preference`, `.backdrop\:bg-black\/80::backdrop`, les largeurs `w-[min(28rem|32rem,…)]` et `.bg-red-600`. Composants à sélecteur élément ; la directive `dialog[appModalDialog]` ne porte aucun style.
**Preuve de verify runtime** : ✅ (exécutée par la revue, PASS, console propre hors 502 attendus — cf. `## Verify` › « Revue de PR »)
**Score de mutation** : N/A (profil incomplet : commande de mutation absente — Stryker non câblé). Les mutations manuelles des sondes `qa` (T1 à T3) sont documentées au plan de test, sans valeur de score.
**Conventions Angular 20+** : ✅ — composants standalone, `inject()`, `input()`/`output()`, `@if`, `host: {}` pour les écoutes de la directive, `viewChild` signal, OnPush par défaut (Angular 22 neuf, pas de `changeDetection` explicite, conforme au profil). `ConfirmationFacade` : `@Injectable({ providedIn: 'root' })`, nom en `Facade` justifié (rend une `Promise`, état transitoire), n'expose que `computed` (`request`), jamais le `WritableSignal`.
**Cross-platform** : ✅
**Tests** : ✅ — assertions non relâchées : `my-recipes-page.spec.ts` 27 → 42 `expect(`, seule ligne retirée `expect(confirm).toHaveBeenCalledTimes(1)` remplacée par `confirmations()` égal à `[dialog]`, plus forte ; `recipe-detail-modal.spec.ts` 6 → 23, lignes retirées limitées au montage (`render` de la fiche seule, `flush([recipe])` → `flush([recipe, ...otherRecipes])`, défaut `[]`). Builder `aRecipe` partout, `it.each` pour les voies d'annulation et de sortie, `userEvent`, requêtes par rôle et nom, pas de snapshot, `vi.useRealTimers()` + `vi.restoreAllMocks()` en `afterEach`. Garde CA1 réelle : `lint-guards.spec.ts` exige exactement trois messages `no-alert` de sévérité 2 (lignes 2, 3, 4) avec `fatalErrorCount` 0 ; règle retirée ou passée en `warn` ⇒ rouge (RED du 11:24 : reçu `[]`). Émulation `<dialog>` fidèle sur ce qu'elle couvre (`InvalidStateError`, `cancel` annulable puis `close`, retrait du DOM sans événement) ; ses écarts (pas d'inertie, `close` synchrone, Échap écouté en bulle sur `document`) rendent les tests plus stricts ou laissent la preuve au navigateur, ils ne masquent pas de défaut : inertie, top layer et Échap réel vérifiés au navigateur.
**Sécurité** : ✅ — aucun secret, aucune injection HTML (interpolations Angular seulement), `[src]` d'image lié par le sanitizer Angular, aucune frontière d'I/O nouvelle.
**Alignement spec** : ✅ — tous les fichiers du § 2 présents, aucun fichier hors plan ; CA1 (aucun `alert`/`confirm`/`prompt` hors homonymes, garde lint + test Node), CA2 à CA6 couverts par les tests et le navigateur ; décision « fond ignoré pour la célébration » tenue (`closeOnBackdrop` à `false`) ; Échap annule la confirmation sans fermer la fiche (hôte racine, test « second Échap ») ; « Terminer » = ancien chemin (sortie, étape 0, minuteur 0 et arrêté) ; « Recommencer » focalise le `h3` d'étape.

**Tests notables** :

- ✨ `src/app/components/recipe-detail-modal/recipe-detail-modal.spec.ts` — montage à trois sœurs comme `app.html` : le test « second Échap » prouve l'absence de double fermeture par bulle, le vrai risque du design.
- ✨ `scripts/lint-guards.spec.ts:25` — `fatalErrorCount` à 0 empêche un faux vert par erreur de parsing du lint typé.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/components/recipe-detail-modal/recipe-detail-modal.ts` — 385 LOC / 295 l. de template, dette antérieure ; le diff n'ajoute que 2 lignes nettes (injection et `confirmDelete`). Candidats de découpe inchangés : sous-composants (ingrédients, étapes, similaires) et presenter de dérivation. Relève de l'`intake-auditor`.

**Duplication / dérivation** (advisory, non bloquant) :

- ⚠️ `src/app/shared/ui/dialog/confirm-dialog.ts:18,32,39` et `src/app/features/recipes/ui/cooking-celebration.ts:17,32,39` — gabarit du `<dialog>` (`app-dialog m-auto … backdrop:bg-black/80`, seule la largeur diffère) et classes des boutons secondaires répétés à 2 sites. Sous le seuil bloquant (3 sites). Remède le jour d'une troisième modale : porter le gabarit commun par `host: { class: … }` de `ModalDialog`.

**Risque résiduel** (advisory) :

- réversibilité : continue (code, rollback Vercel) · monitoring : Vercel Observability, « à mettre en place »
- aucun état persistant touché (`[irreversible]` sans hit) : un revert suffit.
- non couvert par les gates : Safari et Firefox (ordre `cancel` → `close`, sortie du focus vers l'interface du navigateur), coupure réelle de l'animation sous `reduce`, défilement tactile iOS, toast après une vraie suppression au navigateur.

**Points non bloquants** (à traiter avant fusion, ou à noter) :

1. `specs/011-modales-perso.md:719-720` — phrase incohérente en section Implémentation T1 (« déclarée par `@Injectable(…)` … plutôt que `@Injectable(…)` », reste de la version `@Service()`). Réécrire en une phrase : `@Injectable({ providedIn: 'root' })`, choisi par homogénéité avec le dépôt.
2. `docs/adr/0014-modales-natives-dialog-et-confirmation-par-promesse.md:3` — statut « proposé » : passer à « accepté » avec la fusion.
3. `src/app/shared/ui/dialog/confirm-dialog.ts:27` et `src/app/features/recipes/ui/cooking-celebration.ts:27` — `flex-col-reverse` sous `sm` : à 375 px l'ordre visuel (action principale en haut) est l'inverse de l'ordre de tabulation (« Annuler » puis « Supprimer », qui remonte). Choix prescrit par le plan et séquence restant logique (WCAG 2.4.3 tenu, deux boutons) : à garder en tête si une modale gagne des champs.
4. Vérification Safari/Firefox prévue au § 10 du plan, non jouée (Chromium seul) : à faire sur la preview Vercel avant de clore la spec.
