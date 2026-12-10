# ADR-0014 — Modales maison : `<dialog>` natif en top layer, confirmation par promesse servie par un hôte racine

- Statut : accepté (spec 011, revue APPROVED le 2026-11-11)
- Date : 2026-11-11

## Context

La spec 011 remplace les trois boîtes natives du navigateur (`alert` en fin de mode cuisine,
`confirm` de suppression dans la fiche recette et dans « Mes recettes ») par des modales maison
accessibles (CA2) : focus piégé, retour du focus à l'ouvreur, Échap, fond inerte et qui ne
défile pas. C'est la **première** modale réutilisable du projet ; les modales existantes (fiche,
« Créer Recette », mode cuisine) sont des `div fixed z-50` sans `inert` (dette notée à part).

Contraintes vérifiées dans le dépôt :

- jsdom 30.1.3 (`node_modules/.pnpm/jsdom@30.1.3…/lib/jsdom/living/nodes/HTMLDialogElement-impl.js`)
  n'expose sur `HTMLDialogElement` que l'attribut `open` : ni `showModal()`, ni `close()`, ni
  `returnValue`, ni `cancel` sur Échap, ni `inert`, ni `popover`. `@testing-library/user-event`
  14.6.8 ignore `inert`.
- `@angular/cdk` et `@angular/aria` **ne sont pas installés** (`node_modules/@angular` : build,
  cli, common, compiler, compiler-cli, core, forms, platform-browser, router).
- La fiche recette ferme sur `(keydown.escape)` posé sur son propre fond : une modale rendue dans
  son sous-arbre DOM la fermerait aussi par bulle.
- La pile de toasts (ADR-0012) est un `fixed z-[60]` hors top layer.
- La règle `@angular-eslint/template/no-autofocus` est active (préréglage accessibilité).

## Decision

1. **Primitive = `<dialog>` natif ouvert par `showModal()`**, enveloppé dans une directive
   `ModalDialog` (`dialog[appModalDialog]`). La plateforme fournit le top layer (au-dessus de la
   fiche z-50 sans négociation de z-index), le fond inerte et la requête de fermeture (Échap,
   bouton Retour Android). La directive ajoute ce que la plateforme ne garantit pas de façon
   déterministe et testable : focus initial explicite (input, pas d'`autofocus`), bouclage
   Tab/Maj+Tab dans la modale, clic sur le fond, retour du focus à l'ouvreur (précédent
   `add-recipe-modal` : ouvreur capturé à la construction, rendu au `DestroyRef` s'il est encore
   connecté). Une seule sortie, `dismissed`, émise sur fermeture native (`close`) ou clic fond ;
   la fermeture voulue se fait **en retirant l'élément** (`@if`), jamais par `close()`.
2. **Confirmation = service à promesse + hôte racine** : `ConfirmationFacade.ask(request):
Promise<boolean>` (root), consommée par `ConfirmDialog` posé une fois dans `app.html` (comme
   `NotificationStore` + `ToastStack`). L'hôte racine sort la modale du sous-arbre de la fiche
   (pas de double fermeture par Échap) ; les deux points d'entrée gardent leur flux linéaire
   (`if (!(await ask(...))) return;`). Une demande en remplace une autre en résolvant la
   précédente à `false`.
3. **Fin du mode cuisine = composant déclaratif** `CookingCelebration` qui réutilise la directive,
   rendu par `CookingModeComponent` sous `@if`.
4. **Toasts et top layer : limite acceptée.** Pendant qu'une modale `<dialog>` est ouverte, la
   pile de toasts est sous le `::backdrop` et inerte (non cliquable, régions vivantes non
   annoncées). Les toasts des flux concernés naissent **après** la fermeture (la suppression part
   après « Supprimer ») ; la modale n'a pas d'animation de sortie, elle quitte le top layer
   immédiatement. Aucune pile en `popover` : un popover ouvert après une modale reste inerte
   (bloqué par la modale), le gain serait visuel seulement, au prix d'un ré-ordonnancement du
   top layer à chaque ouverture.
5. **Tests** : un polyfill de test (`src/testing/dialog-polyfill.ts`, chargé par `setupFiles` du
   builder `@angular/build:unit-test`) émule la plateforme absente de jsdom — `showModal`,
   `close(returnValue)`, `returnValue`, Échap → `cancel` annulable → `close` — et ne s'installe
   que si `showModal` manque. L'inertie du fond et le blocage du défilement restent prouvés au
   navigateur (CA6).
6. **Garde CA1** : règle ESLint native `no-alert` (couvre `alert`/`confirm`/`prompt`, nus ou via
   `window`/`globalThis`) en `error` sur `src/**/*.ts`.

## Consequences

- Les futures modales (migration de la fiche, « Créer Recette », mode cuisine) disposent d'une
  primitive ; toute nouvelle confirmation passe par `ConfirmationFacade.ask`.
- Le polyfill de test est un contrat d'émulation : il doit suivre la plateforme (ordre
  `cancel` → `close`, `returnValue`). Quand jsdom implémentera `showModal`, il s'efface seul ;
  les tests qui lisent l'état modal passent par son helper `openedAsModal`, qui bascule alors
  sur `:modal`.
- Un toast émis par une tâche de fond pendant qu'une modale est ouverte n'est ni visible au
  premier plan ni annoncé avant la fermeture.
- Retour arrière : revert du commit ; aucune donnée ni migration touchée. Revenir aux boîtes
  natives impose de retirer la règle `no-alert`.

## Complément du 2026-12-10 — la fiche recette reste hors top layer

La fiche recette n'est pas portée sur `<dialog>` : c'est un écran long, depuis lequel on vote,
commente et met en favori, et le point 4 ferait passer tous ces toasts sous le `::backdrop`,
invisibles et non annoncés tant que la fiche est ouverte. Elle garde son `div fixed z-50` et
reçoit la directive `ModalSurface` (`[appModalSurface]`) : `role="dialog"`, `aria-modal`, nom par
`aria-labelledby`, focus initial explicite, bouclage Tab/Maj+Tab, retour du focus à l'ouvreur.

Limite acceptée : le fond n'est pas inerte pour le navigateur (un pointeur peut encore y
défiler, un lecteur d'écran qui ignore `aria-modal` peut en sortir). `ModalSurface` est réservée
aux trois écrans hérités en `div fixed z-50` : la fiche, le Studio (page routée qui envoie des
photos) et le mode cuisine (plein écran qui héberge déjà le `<dialog>` de fin). Toute nouvelle
modale reste sur `dialog[appModalDialog]`.

## Alternatives considered

- **Modale maison en `div role="dialog"`** (focus trap + `inert` posé à la main sur les frères de
  l'hôte + `z-[55]`) : testable entièrement dans jsdom pour le piège, mais `inert` n'y a aucun
  effet non plus, l'empilement repose sur une échelle de z-index à tenir à la main, et elle
  ajouterait un deuxième modèle de modale au moment où la dette vise `<dialog>`.
- **`@angular/cdk/dialog`** : dépendance nouvelle (CDK absent) pour deux modales à deux boutons ;
  overlay en `div` hors top layer, même question d'empilement avec la fiche.
- **Composant de confirmation déclaratif dans chaque site** : dupliquerait l'état « ouvert » et le
  câblage dans la fiche et dans « Mes recettes », et placerait la modale dans le sous-arbre de la
  fiche (Échap fermerait aussi la fiche).
- **Toasts en `popover="manual"` ré-ouverts au-dessus de chaque modale** : rejeté (cf. décision 4).
