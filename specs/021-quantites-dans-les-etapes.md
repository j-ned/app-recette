# 021 — Quantités ajustées dans les étapes

## Description

### Contexte

Parcours visiteur sur la prod (2026-12-11) : passer une recette de 4 à 8 convives double la
liste d'ingrédients, mais les étapes gardent « Ajouter les lentilles, les tomates et 60 cl
d'eau ». Le cuisinier suit les étapes, pas la liste : il met la moitié de l'eau. Sur les
25 recettes de prod, les étapes citent des quantités (« 15 g de beurre », « 60 cl d'eau »,
« 1 c. à soupe ») au milieu de durées (« 10 min », « 1 h »), de températures (« 200 °C ») et de
nombres d'ustensiles (« 4 ramequins »).

Le calcul actuel vit dans le composant de la fiche, sans test, et multiplie chaque nombre
séparément : « 1/2 » × 1,5 donne « 1,5/3 ».

### Critères d'acceptation

1. Dans la fiche, le texte des étapes multiplie par (convives choisis ÷ convives de la recette)
   tout nombre suivi d'une unité de poids ou de volume (`mg`, `g`, `kg`, `ml`, `cl`, `dl`, `l`)
   ou de cuillère (`c.`, `c. à soupe`, `c. à café`, `cuillère(s)`) : « 60 cl d'eau » pour 4 devient
   « 120 cl d'eau » pour 8.
2. Les durées, températures, nombres d'ustensiles et autres nombres des étapes ne changent pas.
3. Les quantités d'ingrédients gardent leur comportement, et une fraction est traitée comme un
   nombre : « 1/2 » pour 2 devient « 0,8 » pour 3 et « 1 » pour 4.
4. Les nombres affichés sont arrondis à une décimale au plus, virgule décimale (« 7,5 g »).
5. Ouvrir une autre recette (titre similaire, adresse) repart de son propre nombre de convives.
6. Les boutons « - » et « + » ont un nom accessible (« Retirer un convive », « Ajouter un
   convive ») et la note sous le compteur annonce que les étapes s'ajustent aussi.

7. « Cuisiner en direct » depuis la fiche ouvre le mode cuisine pour le nombre de convives
   choisi : il l'affiche (« Pour 8 personnes ») et ajuste les étapes selon la règle du
   critère 1.
8. Lancé hors de la fiche (bannière, rangées), le mode cuisine utilise le nombre de convives de
   la recette.

### Hors périmètre

- Quantités sans unité dans les étapes (« 2 œufs », « 4 ramequins ») : ambiguës (« 2 min » n'en
  est pas une), laissées telles quelles.
- Conversion d'unités (« 1000 g » → « 1 kg »).

## Plan technique

- `features/recipes/domain/servings-scale.ts` (pur) :
  - `scaleQuantity(amount, ratio)` : chaque nombre ou fraction `a/b` de la quantité multiplié ;
  - `scaleStepText(text, ratio)` : seuls les nombres suivis d'une unité du critère 1 ;
  - arrondi et virgule partagés.
- `recipe-detail-modal.ts` : `scaledIngredients` et un `scaledSteps` en `computed` qui appellent
  ces fonctions ; `userServings` devient un `linkedSignal` remis à `null` quand l'identifiant de
  la recette ouverte change.
- Tests : domaine par l'exemple et par propriétés (ratio 1 = texte inchangé ; durées et
  températures jamais modifiées), plus un test de la fiche (« + » puis lecture des étapes).

### Risques & retour arrière

- Faux positif d'unité (« 2 l’un », « 2 gâteaux ») : l'unité ne doit être suivie ni d'une
  lettre (accentuée comprise), ni d'un chiffre, ni d'une apostrophe ; testé.
- Retour arrière : revert du commit, aucune migration ni changement d'API.

### Tranches

1. Domaine + fiche (critères 1 à 6).
2. Mode cuisine (critères 7 et 8) : `RecipeService` garde une séance `{ recipe, servings }` en
   un seul signal (recette et convives ne peuvent pas se désynchroniser) ;
   `startCookingMode(recipe, servings = recipe.servings)` ; `cookingModeRecipe` et
   `cookingModeServings` en dérivent. Le lecteur applique `scaleStepText` à l'étape courante.

## Verify

### Tranche 1 (2026-12-11)

- RED vus : 16 tests du domaine (fonctions encore neutres) ; 3 tests de la fiche, d'abord sur le
  nom accessible manquant, puis, `aria-label` posés, sur le comportement (étape restée à
  « 60 cl », recette suivante héritant de 5 convives au lieu de 2).
- Mutations : sans la garde d'apostrophe → « Remplir 2 l’un après l’autre » rouge ; `linkedSignal`
  sans lien à la recette → « repart du nombre de convives » rouge. Code restauré.
- Balayage des 25 recettes de prod (lecture publique) dans `scaleStepText` : seuls « 15 g de
  beurre » et « 60 cl d'eau » changeaient ; il a révélé « 1 c. de sauce soja » (cuillère abrégée
  seule), ajouté en test rouge puis couvert : 3 étapes ajustées, aucun faux positif sur les
  durées et températures.
- Navigateur (front local, API de prod en lecture) : Dal de lentilles corail, 4 → 8 personnes,
  « 60 cl d'eau » → « 120 cl d'eau », « 1 min », « 15 min », « 5 min » inchangés.
- Auto-revue : `\b` ne reconnaît que l'ASCII (« 2 gâteaux » aurait été lu en grammes) et
  « 1/0 » aurait affiché « Infinity » ; 3 tests rouges ajoutés, corrigés par une fin de mot
  Unicode et une valeur finie exigée.
- `pnpm check:quick` : exit 0 après ces corrections.

### Tranche 2 (2026-12-11)

- RED vus : 2 tests du lecteur (« 120 cl » et « Pour 8 personnes » absents ; « Pour 4
  personnes » absent) et 1 test de la fiche (convives transmis `null` au lieu de 6), une fois
  la signature et `cookingModeServings` posées à vide pour compiler.
- Les 17 tests existants du lecteur restent verts : `cookingModeRecipe` garde son contrat.
- `pnpm check:quick` : exit 0 (3 311 tests front, 2 698 tests serveur hors Postgres, build).
- Navigateur (Dal de lentilles corail, API de prod en lecture) : fiche 4 → 8 personnes,
  « Cuisiner en direct » → « Pour 8 personnes », épisode 3 « 120 cl d'eau », « 15 min »
  inchangé.
