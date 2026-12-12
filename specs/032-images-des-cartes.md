# 032 — Images des cartes à la bonne taille

## Description

### Contexte

Cette spec vient du parcours visiteur du 2026-12-12. Mesures sur la prod, faites le jour même :

- 24 des 25 recettes publiques ont une photo Unsplash, demandée en `w=1600` : environ 200 Ko en
  JPEG.
- Une carte l'affiche sur 192 à 288 px de large. La même photo demandée en `w=640&auto=format`
  pèse environ 27 Ko en AVIF, soit 7 fois moins.
- L'accueil montre une trentaine de cartes, donc plusieurs mégaoctets d'images pour rien,
  surtout en mobile.
- Les photos envoyées sur le site (`/photos/recipes/<id>.webp`) sont stockées en une seule
  taille. Elles ne peuvent pas être redimensionnées sans traitement côté serveur.

### Décisions (2026-12-12)

- **Photos Unsplash** : une fonction pure réécrit leur adresse.
  - Elle fixe la largeur `w`, la qualité `q=75` et le format `auto=format` (AVIF ou WebP selon
    le navigateur).
  - Elle garde le chemin et les autres paramètres.
- **Cartes** : elles déclarent un `srcset` de 4 largeurs (320, 480, 640, 960) et un `sizes`
  adapté à leur largeur affichée. Le navigateur choisit selon l'écran et la densité de pixels.
  La photo de repli (`src`) est en 640.
- **Autres photos** (envoyées sur le site, autres sites, adresse invalide) : rien ne change, pas
  de `srcset`.
- **Pas de `NgOptimizedImage`**.
  - Son chargeur s'applique à toute l'application alors qu'un seul hôte est redimensionnable.
  - Son mode `fill` exige des réglages et des vérifications au chargement qui n'apportent rien
    ici : les cartes ont déjà un ratio fixe (`aspect-16/10`), donc pas de décalage de mise en
    page.
  - La fonction pure reste testable sans configuration.

### Critères d'acceptation

1. Une carte de carrousel, de grille ou de « Recettes similaires » d'une photo Unsplash
   affiche :
   - un `src` en `w=640` ;
   - un `srcset` de 4 largeurs ;
   - un `sizes`.
2. Une carte d'une photo envoyée sur le site garde son `src` d'origine, sans `srcset`.
3. Une adresse Unsplash qui porte déjà `w`, `h` ou `fit` garde `h` et `fit`, et voit `w`
   remplacé.
4. Une adresse invalide ou relative est rendue telle quelle.

## Plan technique

- `shared/images/photo-variants.ts` : `resizedPhoto(url, width)` et `photoSrcset(url)`.
- Liaisons `[src]`, `[attr.srcset]` et `sizes` dans :
  - `row-slider.ts`, avec `sizes` selon la carte, Top 10 ou non ;
  - `catalog-results.ts` ;
  - `similar-recipes.ts` ;
  - `my-recipes-page.ts` et `my-favorites-page.ts` ;
  - `group-recipes.ts` (vignette de 64 px).

### Tests

- Unitaires sur `photo-variants.ts` : hôte, paramètres gardés, `w` remplacé, adresse invalide,
  relative, autre hôte.
- Composants : la carte de carrousel et la carte de grille du catalogue, pour une photo
  Unsplash et pour une photo envoyée.

### Hors périmètre

- Plusieurs tailles des photos envoyées : il faudrait un traitement à l'envoi (par exemple
  `sharp`) et une migration du stockage.
- La bannière, la fiche et le mode cuisine, qui affichent la photo en grand.

### Retour arrière

Revert du commit. Aucune migration.
