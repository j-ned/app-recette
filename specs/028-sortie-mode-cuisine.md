# 028 — Sortie du mode cuisine

## Description

### Contexte

Parcours visiteur du 2026-12-12 sur la prod : lancer « Cuisiner en direct » depuis une fiche ferme
la fiche. En quittant le lecteur, on retombe sur l'accueil (l'adresse `/recettes/:id` est quittée),
le nombre de convives choisi est perdu et le focus part sur la page. Deux défauts voisins :
« Pour 1 personnes » (pluriel en dur, fiche et lecteur) et le chrono remis à zéro à chaque étape,
alors qu'une cuisson chevauche souvent l'étape suivante.

### Critères d'acceptation

1. Lancé depuis une fiche, le mode cuisine la masque sans la fermer : l'adresse de la recette reste.
2. « Quitter le lecteur », Échap ou « Terminer » rendent la fiche telle qu'on l'avait laissée
   (même recette, mêmes convives) et le focus revient sur « Cuisiner en direct ».
3. Lancé depuis une carte du catalogue (aucune fiche ouverte), quitter ramène au catalogue, comme
   avant.
4. Le nombre de convives s'accorde : « 1 personne », « 2 personnes », dans la fiche et le lecteur.
5. Le chrono continue de tourner (ou reste en pause) en changeant d'étape ; seul « ↺ », « Quitter »
   ou la fin de la recette le remettent à zéro.

### Hors périmètre

- Arrondi des quantités à petit nombre de convives (« 0,3 reblochon ») : tranche à part.

## Plan technique

- `features/recipes/domain/servings-scale.ts` : `servingsLabel(n)` pur, utilisé par la fiche et le
  lecteur.
- `RecipeService.startCookingMode` ne vide plus la fiche ouverte. `RecipeDetailModalComponent`
  masque sa surface (`hidden`) tant que le lecteur est ouvert : le DOM, les convives et l'ouvreur
  du focus restent, `ModalSurface` du lecteur rend le focus à « Cuisiner en direct » en se
  détruisant.
- `CookingModeComponent.nextStep/previousStep` ne remettent plus le chrono à zéro.

### Tests

- Unitaires `servingsLabel` (1, 2, 12).
- Fiche + lecteur rendus ensemble : fiche masquée pendant la cuisson, rendue avec ses convives et le
  focus sur « Cuisiner en direct » en quittant.
- Lecteur : « Pour 1 personne » ; chrono qui continue à l'étape suivante.

### Retour arrière

Revert du commit : aucun état persistant, aucune migration.
