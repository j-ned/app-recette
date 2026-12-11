# 022 — Un Top réservé aux recettes notées

## Description

### Contexte

Parcours visiteur sur la prod (2026-12-11) : les 25 recettes sont toutes « Nouveau » (moins de
5 votes), et pourtant le « Top 10 des recettes aujourd'hui » affiche dix cartes numérotées de
1 à 10. Ce sont simplement les plus récentes. Le classement promis n'existe pas, et le grand
numéro « 1 » sur une recette sans aucun vote trompe le visiteur.

La spec 017 avait choisi de compléter le Top avec les « Nouveau », de la plus récente à la plus
ancienne. Décision produit du 2026-12-11 : le Top ne montre que des recettes notées.

### Critères d'acceptation

1. Le Top ne contient que des recettes notées (5 votes ou plus), dans l'ordre de la spec 017 :
   pourcentage décroissant, puis nombre de votes, puis la plus récente, puis l'identifiant. Au
   plus 10.
2. Les recettes « Nouveau » n'y entrent jamais, même pour compléter la rangée.
3. Sans aucune recette notée (dans le catalogue filtré par le profil actif), la rangée n'est pas
   affichée.
4. Le titre annonce le nombre réel de recettes classées : « Top 3 des recettes » ; « aujourd'hui »
   disparaît (le classement n'est pas quotidien).

### Hors périmètre

- Une rangée « Nouveautés » pour mettre en avant les recettes récentes.
- Le seuil de 5 votes (`RATING_MIN_VOTES`), inchangé.

## Plan technique

- `features/recipes/domain/top-recipes.ts` : `topRecipes` filtre `rating.kind === 'rated'` avant
  de trier ; le tri devient interne aux recettes notées.
- `catalog-page.ts` : titre `Top {n} des recettes` calculé depuis `catalog.top10().length` ; la
  rangée se masque déjà seule quand sa liste est vide (`row-slider`).
- Tests dont le contrat change (réécrits, pas relâchés) :
  - `top-recipes.spec.ts` : les cas « Nouveau classées après les notées » deviennent « Nouveau
    exclues » ;
  - `catalog.facade.spec.ts` : Top borné à dix, Top par profil (sans `burger` ni `tatin`) ;
  - `catalog-page.spec.ts` : titre de la rangée et contenu par profil ; le test d'ordre accueil
    puis rangées s'appuie sur une rangée toujours présente.

### Risques & retour arrière

- En prod aujourd'hui, la rangée disparaît jusqu'à la première recette à 5 votes : voulu.
- Retour arrière : revert du commit ; aucune migration ni changement d'API.

### Tranches

1. Domaine et page (critères 1 à 4).

## Verify

### Tranche 1 (2026-12-11)

- Contrat de la spec 017 réécrit dans les tests, pas relâché : 10 tests du domaine et de la
  facade, et 3 de la page (titre, contenu par profil, rangée absente sans recette notée), vus
  rouges avant le code.
- 5 tests de la page qui comptaient les cartes d'une recette « Nouveau » sur toute la page
  (favoris, badges, axe) perdent exactement la carte qu'elle avait dans le Top ; ordre des badges
  relu dans le diff du test.
- `pnpm check:quick` : exit 0 (3 327 tests front, 2 701 tests serveur hors Postgres, build).
- Navigateur (catalogue de prod en lecture, 25 recettes toutes « Nouveau ») : plus de rangée
  Top ; les 6 autres rangées restent. Non vu au navigateur : une rangée Top remplie (aucune
  recette notée en prod), couverte par les tests.
