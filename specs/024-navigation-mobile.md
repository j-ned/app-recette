# 024 — Navigation sur mobile

## Description

### Contexte

Parcours visiteur sur la prod (2026-12-11), sur un écran de téléphone : la barre du haut ne
montre que le logo, la recherche, les filtres, « Créer Recette », la connexion et le profil. La
navigation « Principale » (Accueil, Tendances, Express, Terroir, Monde, Desserts, Ma Liste) est
masquée sous 768 px (`hidden md:flex`), sans aucune autre entrée. Sur mobile, on ne peut pas
ouvrir « Ma Liste » ni une catégorie, sauf en cherchant.

### Critères d'acceptation

1. Sous 768 px, la navigation « Principale » est affichée sur une seconde ligne de la barre du
   haut, sous le logo et les actions, avec les mêmes onglets que sur grand écran.
2. Cette ligne défile horizontalement quand les onglets dépassent la largeur, sans faire déborder
   la page.
3. Les onglets gardent leur comportement (catégorie choisie, onglet actif en gras).
4. Le contenu sous la barre (bannière, grille de résultats) n'est pas recouvert par la ligne
   ajoutée.
5. À partir de 768 px, la barre ne change pas.

### Hors périmètre

- Une barre d'onglets en bas d'écran ou un menu « hamburger ».
- Le découpage du composant `navbar` (déjà au-dessus du seuil de taille).

## Plan technique

- `navbar.ts` : `header` en `flex-wrap` ; le bloc gauche passe en `max-md:contents`, ce qui rend
  le logo et la navigation enfants directs de la barre sans changer l'ordre du DOM (ordre du
  focus inchangé : logo, onglets, actions) ; la navigation perd `hidden md:flex` et prend
  `max-md:order-last max-md:basis-full` pour occuper la seconde ligne.
- Décalage du contenu : vérifié au navigateur à 375 px ; marges du haut ajustées sous `md`
  seulement si la ligne recouvre le contenu.
- Test : même procédé que « ajout de recette sous la largeur sm » (`navbar.spec.ts`) : les
  utilitaires sans préfixe sont appliqués comme sous `md`, et la navigation doit rester
  accessible et utilisable.

### Risques & retour arrière

- Hauteur de la barre plus grande sur mobile : moins de place pour le contenu, contrepartie
  assumée.
- Retour arrière : revert du commit ; aucune migration ni changement d'API.

### Tranches

1. Seconde ligne d'onglets sous `md` (critères 1 à 5).

## Verify

### Tranche 1 (2026-12-11)

- RED vus : « garde la navigation Principale et tous ses onglets sur petit écran » et « ouvre Ma
  Liste depuis son onglet sur petit écran » (navigation masquée par `hidden`), même procédé que
  le test « ajout de recette sous la largeur sm ».
- `pnpm check:quick` : exit 0 (3 332 tests front, 2 701 tests serveur hors Postgres, build).
- Navigateur, 375 × 812 (front local, API de prod en lecture) :
  - accueil : onglets sur la seconde ligne, défilement horizontal (518 px de contenu pour 351 px
    visibles), page sans débordement ; barre jusqu'à 92 px, titre de l'accueil à 96 px ;
  - onglet « Ma Liste » : actif en gras, titre de la grille à 96 px, sous la barre ;
  - recherche ouverte : la première ligne tient dans l'écran ;
  - /connexion : la carte commence sous la barre.
- Navigateur, 1 280 × 800 : barre sur une ligne, onglets à côté du logo, hauteur 72 px
  (inchangée).
- Non vu : la bannière de recette d'un utilisateur connecté sur mobile (pas de session en
  lecture seule) ; la marge sous la barre est faible (4 px) sur l'accueil et la grille.
