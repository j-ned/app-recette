# 023 — Message de « Ma Liste » vide

## Description

### Contexte

Parcours visiteur sur la prod (2026-12-11) : l'onglet « Ma Liste », sans aucun favori, affiche
« Aucune recette ne correspond à votre recherche », « Essayez un autre mot-clé » et
« + Enregistrer cette recette ». Le visiteur n'a rien cherché : il n'a simplement encore rien
ajouté, et la page ne lui dit pas comment faire.

### Critères d'acceptation

1. Onglet « Ma Liste » et aucune recette du catalogue en favori : le titre de l'état vide est
   « Votre liste est vide », le texte explique d'utiliser le bouton « Ma liste » d'une carte ou
   d'une fiche, et un bouton « Parcourir les recettes » ramène à l'onglet « Tous ».
2. Dans ce cas, ni « Aucune recette ne correspond à votre recherche », ni « + Enregistrer cette
   recette ».
3. Onglet « Ma Liste » avec des favoris masqués par une recherche, un critère ou le profil :
   l'état vide actuel reste (« Aucune recette ne correspond… » et ses actions), car c'est bien le
   filtrage qui vide la liste.
4. Les autres onglets et la recherche gardent leur état vide actuel.

### Hors périmètre

- Le bouton « ✕ Réinitialiser les filtres » de l'en-tête, qui ramène aussi à « Tous ».
- La page de compte « Mes favoris », qui a déjà son propre message.

## Plan technique

- `features/recipes/ui/empty-favorites.ts` (nouveau) : état vide de « Ma Liste », sortie
  `browse`.
- `catalog-results.ts` : `@if` sur « onglet Ma Liste et `recipeService.favoriteRecipes()` vide »
  avant `app-no-matching-recipes` ; `browse` appelle `setActiveCategory('Tous')`.
- `favoriteRecipes` compte les favoris présents dans le catalogue, sans profil ni recherche : il
  distingue « rien ajouté » de « filtré ».

### Risques & retour arrière

- Retour arrière : revert du commit ; aucune migration ni changement d'API.

### Tranches

1. État vide de « Ma Liste » (critères 1 à 4).

## Verify

### Tranche 1 (2026-12-11)

- RED vus : « explique comment remplir la liste » et « Parcourir les recettes » (absents). Le test
  « garde Aucune recette ne correspond quand une recherche masque les favoris » protège le
  comportement conservé (critère 3) : vert avant et après, rendu significatif par mutation
  (condition réduite à l'onglet → rouge ; code restauré).
- `pnpm check:quick` : exit 0 (3 333 tests front, 2 701 tests serveur hors Postgres, build).
- Navigateur (catalogue de prod en lecture, visiteur sans favori) : onglet « Ma Liste » →
  « Votre liste est vide » et son explication ; « Parcourir les recettes » → retour aux rangées.
- Non traité : le focus après « Parcourir les recettes » (le bouton disparaît), comme pour
  « Réinitialiser les filtres » existant.
