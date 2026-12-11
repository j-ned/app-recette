# 025 — Les recettes s'ouvrent par de vrais liens

## Description

### Contexte

Depuis la spec 019, chaque recette a une adresse `/recettes/:id`, et les cartes du catalogue, des
rangées et de la bannière sont des liens. Trois endroits ouvrent encore une recette par un
bouton, sans adresse :

- les « Titres Similaires » de la fiche : un `div role="button"` qui simule clavier et clic ;
- les recettes d'un groupe (`/groupes/:id`) ;
- « Mes recettes » (`/compte/recettes`).

Sur ces boutons, le clic du milieu, « Ouvrir dans un nouvel onglet » et « Copier l'adresse du
lien » ne font rien, et un lecteur d'écran annonce un bouton là où l'on va vers une recette.

### Critères d'acceptation

1. Ces trois endroits ouvrent la recette par un lien dont l'adresse est `/recettes/<id>`.
2. Un clic simple ouvre la fiche **sur place**, comme aujourd'hui : on reste sur la page du
   groupe ou de « Mes recettes » ; depuis une fiche à adresse, un titre similaire remplace
   l'adresse (spec 019, critère 6).
3. Un clic avec Ctrl, Cmd, Maj ou Alt, ou un clic du milieu, laisse faire le navigateur (nouvel
   onglet, nouvelle fenêtre) : la fiche ne s'ouvre pas sur place.
4. Entrée sur le lien l'ouvre ; Espace ne l'active plus (comportement standard d'un lien, qui fait
   défiler la page).
5. Les noms accessibles ne changent pas : le titre de la recette.

### Hors périmètre

- Les recettes épinglées dans la messagerie et la modération (contenus masqués), qui ouvrent la
  fiche depuis une conversation ou un tableau d'administration.

## Plan technique

- `features/recipes/ui/recipe-fiche-link.ts` (nouveau) : directive `a[appRecipeFicheLink]`,
  entrée l'identifiant, sortie `openInPlace`. Elle pose `href` (`router.createUrlTree`, donc
  `/recettes/<id>`) et, sur un clic principal sans touche de modification, empêche la navigation
  et émet `openInPlace`.
- `similar-recipes.ts` : le `div role="button"` devient `<a appRecipeFicheLink>` (plus de
  gestion clavier à la main).
- `group-recipes.ts` et `my-recipes-page.ts` : le bouton du titre devient `<a appRecipeFicheLink>`,
  avec les mêmes classes ; le focus posé après « Afficher plus » vise toujours ce lien.
- Tests dont le contrat change (bouton → lien) : requêtes par rôle `link`, mêmes noms ; Espace
  retiré des façons d'ouvrir un titre similaire (critère 4).

### Risques & retour arrière

- Retour arrière : revert du commit ; aucune migration ni changement d'API.

### Tranches

1. Directive et trois emplacements (critères 1 à 5).

## Verify

- RED : sans le code, 29 tests en échec (bouton attendu → lien introuvable, adresse absente).
- GREEN : `pnpm check:quick` → exit 0 (3 334 tests front, 2 701 serveur hors Postgres, build,
  bundle serveur `/api/health` 200).
- Mutation manuelle : la directive qui ignore les touches de modification fait échouer
  « laisse le navigateur ouvrir un titre similaire dans un nouvel onglet sur Ctrl+clic ».
- Navigateur (front local, API de prod en lecture) sur une fiche à adresse : trois titres
  similaires en `<a href="/recettes/<id>">`, sans `role` ; Ctrl+clic laissé au navigateur, l'adresse
  ne bouge pas ; clic simple → l'adresse et le titre de l'onglet passent à la recette choisie.
- Non vu dans le navigateur : groupes et « Mes recettes » (connexion requise) ; couverts par leurs
  tests de page.
