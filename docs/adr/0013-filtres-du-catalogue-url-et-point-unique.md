# ADR-0013 — Filtres du catalogue : l'URL comme seule source des critères, un point unique d'application

- Statut : proposé (spec 010)
- Date : 2026-11-10

## Context

La spec 010 ajoute trois sources de filtrage au catalogue en plus de l'onglet et de la recherche :
le profil actif (mémorisé en `localStorage`), et trois critères de panneau (temps total maximal,
difficultés, végétarien) **portés par l'URL** (lien partageable, Retour cohérent, rien en
stockage). Toutes se combinent en ET et s'appliquent à **toutes** les listes du catalogue :
carrousels, Top 10, bannière, « Ma Liste », onglets, recherche.

Trois contraintes du dépôt pèsent :

- `RecipeService` (`core/`) porte aujourd'hui `heroRecipe`, `top10Recipes`, `filteredRecipes`
  et dépend déjà de `features/auth` et `features/favorites`, en violation de la frontière
  « `src/app/core/**` ne dépend pas de `src/app/features/**` » (dette connue). Y composer les
  nouveaux filtres ajouterait une arête `core → features/recipes`.
- Le bouton « Filtres » vit dans la navbar (shell, présente sur toutes les pages) et le
  catalogue dans une page routée : l'état des critères est lu par deux composants non liés.
- ADR-0012 fixe deux régions vivantes de notification persistantes dans le shell ; le nombre de
  résultats doit être annoncé poliment (CA6) sans être une notification.

## Decision

1. **L'URL est l'unique source des critères du panneau.** Aucun signal inscriptible ne les
   double. `CatalogFacade.criteria` est un `computed` pur sur
   `router.lastSuccessfulNavigation()?.finalUrl?.queryParams` (le même signal que le
   `isActive()` du router), validé par un schéma Zod depuis `unknown`. Les commandes ne
   modifient jamais un état local : elles naviguent (`router.navigate(['/'], { queryParams,
replaceUrl })`), et l'affichage suit la navigation réussie. Il n'y a pas d'`effect()` entre
   le signal et l'URL, donc pas de boucle.
   - `replaceUrl: true` quand on est déjà sur le catalogue. Depuis une autre page, la navigation
     est normale : une entrée est ajoutée, et Retour ramène à la page d'origine.
   - La query est **réécrite entièrement** par nos trois clés (`queryParamsHandling` par
     défaut). Jamais `'merge'` ni `'preserve'` : depuis `/reinitialiser-mot-de-passe?token=…`,
     le jeton serait recopié dans l'URL partageable du catalogue.
   - Une commande part de l'URL **cible de la navigation en cours**
     (`currentNavigation()?.extractedUrl`), sinon de la dernière réussie. Deux clics rapprochés
     ne s'écrasent donc pas.
2. **Un seul point d'application, dans la feature.** `CatalogFacade`
   (`features/recipes/catalog.facade.ts`, racine) compose profil ∧ critères en
   `visibleRecipes`. Toutes les listes du catalogue en dérivent : bannière, Top 10, « Ma Liste »,
   résultats d'onglet et de recherche, carrousels de la page. `heroRecipe`, `top10Recipes` et
   `filteredRecipes` **quittent** `RecipeService`, sans copie. Les prédicats sont purs, dans
   `features/recipes/domain/catalog-filter.ts`. `RecipeService` garde les données, l'écriture,
   les modales, l'état de l'onglet et de la recherche, et `favoriteRecipes`, que la page compte
   lit sans filtre. Le déplacement de `RecipeService` vers `features/recipes` **reste hors
   périmètre**. Cette décision ne crée aucune nouvelle arête `core → features`.
3. **Le nombre de résultats a sa propre région polie**, persistante, possédée par la page
   catalogue (`<p role="status" class="sr-only">`). Ce n'est pas une notification : elle ne
   passe pas par `NotificationStore`. Elle n'écrase pas la dernière notice annoncée, et une
   notice ne l'écrase pas non plus. L'invariant d'ADR-0012 devient : **deux régions de
   notification dans le shell, plus une région de résultats sur le catalogue**.

## Consequences

- Recharger, partager ou revenir en arrière restitue exactement les critères. Rien n'est écrit
  dans `localStorage` (CA5).
- En quittant le catalogue par un lien qui ne reporte pas la query (`/compte`, « Créer
  Recette »), on perd les critères. C'est cohérent avec « portés par l'URL », et assumé.
- Les tests qui lisaient `RecipeService.heroRecipe`, `filteredRecipes` et `top10Recipes`
  migrent vers `CatalogFacade` sans changer de comportement attendu.
- `app.spec.ts` (« régions live partagées ») compte les régions `status` du shell sur `/`. Son
  périmètre se restreint à `app-toast-stack`. Ce changement de contrat est explicite et reste
  conforme à ce point 3.
- Avant la première navigation (`lastSuccessfulNavigation() === null`), aucun critère n'est
  actif. C'est sans effet visible, car le catalogue est encore en chargement.

## Alternatives considered

- **Signal de critères synchronisé avec l'URL par `effect()`** : deux sources de vérité. Une
  boucle est possible (un signal écrit l'URL, qui réécrit le signal), et il faut gérer l'ordre
  au retour arrière. Rejeté.
- **Liaison des query params en inputs de `CatalogPage` (`withComponentInputBinding`)** : la
  navbar, hors route, n'y a pas accès, alors qu'elle doit afficher le compteur. Rejeté.
- **Composer les filtres dans `RecipeService`** : cela ajoute l'arête `core → features/recipes`
  (ou impose de déplacer le service et ses 14 importeurs dans cette spec), et `RecipeService`
  dépendrait du `Router`. Rejeté (YAGNI). Le déplacement reste une dette tracée.
- **Annoncer le compte via la région polie de `NotificationStore`** : il faudrait une annonce
  sans toast dans la pile pure (`notice-stack.ts`), et le compte et les notices s'écraseraient
  mutuellement. Rejeté.
- **Mémoriser les critères en `localStorage`** : exclu par la décision produit (CA5).
