# 034 — Menu de partage sur ordinateur

## Description

### Contexte

Remarque du user le 2026-12-12 : sur ordinateur, « Partager la recette » copie seulement le lien,
sans choix de plateforme.

- Le bouton ouvre la feuille de partage du système quand le navigateur en a une
  (`navigator.share`), c'est-à-dire surtout sur téléphone.
- Sinon (Firefox, Chrome sous Linux, beaucoup de navigateurs de bureau), il copie le lien.
- Les recettes publiques ont déjà un aperçu (titre, description, photo) depuis la spec 029 : un
  lien partagé sur une plateforme s'affiche en carte.

### Décisions (2026-12-12)

- **Avec feuille de partage du système** : rien ne change (partage natif, annulation silencieuse,
  copie si le partage échoue autrement).
- **Sans feuille de partage** : le bouton ouvre un menu de partage au lieu de copier.
  - Recette **publique** : WhatsApp, Facebook, Pinterest, E-mail, Copier le lien.
  - Recette **de groupe** : WhatsApp, E-mail, Copier le lien. Seuls les membres du groupe ouvrent
    le lien et la recette n'a pas d'aperçu : la publier sur Facebook ou Pinterest n'a pas de sens.
  - Recette **privée** : pas de bouton, comme avant.
- **Liens simples** vers chaque plateforme, construits par une fonction pure : aucun script
  tiers, aucun pistage.
  - WhatsApp : `https://wa.me/?text=<titre> <adresse>`.
  - Facebook : `https://www.facebook.com/sharer/sharer.php?u=<adresse>`.
  - Pinterest : `https://www.pinterest.com/pin/create/button/?url=<adresse>&media=<photo>&description=<titre>`.
  - E-mail : `mailto:?subject=<titre>&body=<titre> <adresse>`.
  - Les plateformes s'ouvrent dans un nouvel onglet (`target="_blank"`, `rel="noopener noreferrer"`) ;
    l'e-mail ouvre la messagerie.
- **Copier le lien** : même copie et mêmes messages qu'avant (« Lien de la recette copié. »,
  avertissement de groupe, lien à copier à la main si le presse-papiers refuse).
- **Menu** : motif « disclosure » (bouton `aria-expanded` + `aria-controls`, groupe nommé
  « Partager « <titre> » »), pas un `role="menu"` ARIA. Échap et un clic à côté le ferment, Échap
  rend le focus au bouton. Choisir une plateforme ou copier ferme le menu.
- `@angular/aria` n'est pas une dépendance du projet ; un menu de liens n'en justifie pas l'ajout.
- **Échap** est écouté sur le composant et ne remonte pas quand le menu est ouvert : sinon il
  atteindrait la fiche et la fermerait.
- **En-tête de la fiche** : son `overflow-hidden` coupait le menu, qui s'ouvre sous le bouton. Il est
  retiré. L'image et le dégradé remplissent exactement l'en-tête, et la carte de la fiche garde son
  propre `overflow-hidden` pour les coins arrondis : rien d'autre ne déborde.

### Critères d'acceptation

1. Sans `navigator.share`, cliquer « Partager la recette » ouvre le groupe « Partager « <titre> » »
   avec, pour une recette publique, les liens WhatsApp, Facebook, Pinterest, E-mail et le bouton
   « Copier le lien », dans cet ordre ; le bouton passe `aria-expanded="true"`.
2. Les liens portent les adresses ci-dessus, adresse de la recette et textes encodés.
3. Une recette de groupe ne propose que WhatsApp, E-mail et Copier le lien.
4. « Copier le lien » copie l'adresse, affiche le même message qu'avant et ferme le menu.
5. Échap ferme le menu et rend le focus au bouton ; un clic à côté le ferme.
6. Avec `navigator.share`, le comportement est inchangé et aucun menu ne s'ouvre.

### Changement de contrat

Les tests « sans partage natif, copie l'adresse… », « prévient que seuls les membres du groupe… » et
« donne le lien à copier à la main… » copiaient au clic sur « Partager la recette ». Ils passent
désormais par « Copier le lien » du menu : c'est la décision de cette spec, pas un relâchement.

### Retour arrière

Revenir au commit précédent : le bouton recopie directement le lien.
