# 030 — Finitions du parcours visiteur

## Description

### Contexte

Ce sont les finitions relevées lors du parcours visiteur du 2026-12-12 :

- des quantités inutilisables quand on réduit les convives (« 0,3 (112,5 g) » de reblochon) ;
- un message hors sujet quand des filtres ne trouvent rien ;
- aucun lien d'évitement, et un logo qui est un bouton ;
- une rangée « Tendances » qui ne contient qu'une recette ;
- des boutons de convives de 32 px, et un titre d'ingrédients sur trois lignes en mobile.

### Décisions (2026-12-12)

- **Arrondi** :
  - Une quantité sans unité ou en cuillères s'arrondit au demi le plus proche, avec ½ au minimum
    (0,3 → ½, 1,6 → 1½).
  - Les grammes, millilitres et milligrammes gardent une décimale sous 10, passent à l'entier
    jusqu'à 100, et s'arrondissent à 5 au-delà (112,5 g → 115 g).
  - Les kg, l, dl et cl gardent une décimale.
  - Rien ne change pour le nombre de convives d'origine.
- **Accueil** : aucune règle de code pour la rangée « Tendances » (décision du 2026-12-12). Une
  règle de masquage viderait l'accueil d'un petit catalogue. La rangée se remplit par le contenu,
  en y rangeant d'autres recettes.
- **Filtres sans résultat** : le message dépend de la cause.
  - Une recherche : message actuel.
  - Des filtres seuls : « Aucune recette ne correspond à ces filtres ».
  - « Enregistrer cette recette » est réservé aux personnes connectées.
- **Libellé « pas encore assez de votes »** : il n'est lu que par les lecteurs d'écran
  (`sr-only`), il n'est pas visible. Il est gardé, car il explique « Nouveau » aux personnes qui
  ne voient pas l'écran.

### Critères d'acceptation

1. Tartiflette (4 personnes) ramenée à 1 personne : « ½ (115 g) » de reblochon et « ½ » oignon.
   Les étapes suivent les mêmes arrondis.
2. Avec seulement des filtres actifs, le message est « Aucune recette ne correspond à ces
   filtres ». Avec une recherche, il reste « …à votre recherche ». Un visiteur ne voit pas
   « Enregistrer cette recette », une personne connectée le voit.
3. Le premier Tab de toute page atteint « Aller au contenu ». L'activer place le focus sur le
   contenu principal sans changer d'adresse.
4. Le logo est un lien vers `/` : Ctrl+clic ouvre un onglet. Un clic simple ramène au
   catalogue, onglet « Accueil ».
5. Les boutons « Retirer / Ajouter un convive » font au moins 44 × 44 px. En mobile, la consigne
   « Cochez les ingrédients… » passe sous le titre.

### Hors périmètre

- Retrait du libellé lu par les lecteurs d'écran (voir décisions).
- Masquage de la rangée « Tendances » (voir décisions).

## Plan technique

- `features/recipes/domain/servings-scale.ts` : un arrondi « de cuisine » selon l'unité captée
  derrière chaque nombre (`scaleQuantity` et `scaleStepText`).
- `features/recipes/ui/no-matching-recipes.ts` reçoit trois entrées : `searching`, `canResetFilters`
  et `canCreate`. Elles sont fournies par `catalog-results` (`searchQuery`,
  `SessionStore.isAuthenticated`).
- `app.html` et `app.ts` : un lien d'évitement en tête de page, et `main#contenu`
  (`tabindex=-1`). Le focus est placé par code, parce que `<base href="/">` ferait naviguer un
  `href="#contenu"` vers `/#contenu`.
- `navbar.ts` : le logo devient `<a routerLink="/">`, et le clic simple garde
  `selectCategory('Tous')`.
- `recipe-detail-modal.ts` : `w-11 h-11` sur les boutons des convives, en-tête des ingrédients en
  colonne sous `sm`.

### Tests

- Unitaires sur l'arrondi. Deux attentes existantes changent sur décision :
  - `1 × 2/3` passe de « 0,7 » à « ½ » ;
  - `1/2 × 1,5` passe de « 0,8 » à « 1 ».
- Composants : message du filtre vide (3 cas), lien d'évitement, logo-lien.
- Taille des boutons des convives et en-tête des ingrédients : vérifiés au navigateur, car jsdom
  ne calcule pas la mise en page.

### Retour arrière

Revert du commit. Aucune migration.
