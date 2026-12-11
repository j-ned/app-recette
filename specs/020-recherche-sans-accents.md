# 020 — Recherche sans accents

## Description

### Contexte

Parcours d'un visiteur sur la prod (2026-12-11) : « creme » et « Crepes » ne trouvent rien,
alors que « crème » renvoie 5 recettes et que « Crêpes inratables » existe. Sur mobile,
presque personne ne tape les accents. Le français ajoute deux pièges : les ligatures (« œuf »,
« bœuf » : la décomposition Unicode ne les sépare pas, « oeuf » ne les trouve donc pas) et
l'apostrophe typographique (« flocons d’avoine » contre « d'avoine » tapé au clavier).

`fold` (suppression des diacritiques + minuscules) existe déjà dans
`features/recipes/domain/catalog-filter.ts` ; il sert au filtre végétarien et au sélecteur de
recette de la messagerie, mais pas à la recherche (`matchesSearch` ne fait que `toLowerCase`).
Côté API, `GET /api/recipes?q=` a la même faiblesse (`matchesQuery`).

### Critères d'acceptation

1. La recherche du catalogue ignore la casse, les accents, les ligatures œ/æ et la forme de
   l'apostrophe, dans la requête comme dans les champs cherchés (titre, synopsis, catégorie,
   tags, ingrédients) : « creme » trouve « Crème », « CRÊPES » trouve « crêpes », « oeuf »
   trouve « Œuf », « d'avoine » trouve « d’avoine ».
2. `GET /api/recipes?q=` applique la même règle (même fonction).
3. Le sélecteur de recette de la messagerie et le filtre végétarien, qui utilisent déjà `fold`,
   gagnent les ligatures et l'apostrophe sans autre changement.

### Hors périmètre

- Tolérance aux fautes de frappe (« tiramissu ») : `pg_trgm` ou distance d'édition, à proposer.
- Recherche multi-mots où chaque mot peut être dans un champ différent (« pâtes citron »).
- Recherche dans l'adresse (`?q=`) du catalogue côté front.

## Plan technique

- `fold` quitte `catalog-filter.ts` pour `src/app/core/text/fold.ts` (TypeScript pur, sans
  Angular) : le serveur l'importe comme il importe déjà `core/models` et `core/data`.
  Ordre : apostrophes `’ ‘ ʼ` → `'`, ligatures `œ Œ æ Æ` → `oe OE ae AE`, NFD, suppression
  des marques `\p{M}`, minuscules.
- `matchesSearch` : `fold` sur la requête et sur chaque champ.
- API : `ListQuerySchema.q` passe de `.toLowerCase()` à `.transform(fold)` (la longueur max
  reste vérifiée avant) ; `matchesQuery` compare des champs pliés.
- Imports mis à jour : `catalog-filter.ts` (végétarien) et `messages/domain/recipe-picker.ts`.

### Risques & retour arrière

- Coût : `fold` par champ et par recette à chaque frappe, sur un catalogue de quelques dizaines
  de recettes chargé en mémoire : négligeable. À revoir si le catalogue grossit (pliage
  pré-calculé).
- Retour arrière : revert du commit ; aucune migration, contrat d'API inchangé (seuls des
  résultats en plus).

### Tranches

1. `fold` partagé et étendu, recherche front et API (critères 1 à 3).

## Verify

### Tranche 1 (2026-12-11)

- Déplacement de `fold` vers `core/text/fold.ts` d'abord, sous tests verts (534 tests des
  domaines recettes et messagerie inchangés).
- Tests ajoutés : `core/text/fold.spec.ts` (casse, accents, œ/æ, apostrophes, texte vide,
  idempotence), `matchesSearch` (7 cas sur une recette accentuée), `server/app.spec.ts`
  (`?q=boeuf`, `CREMEUSES`, `venitien`). 11 vus rouges avant le code (les cas déjà couverts
  par `toLowerCase` passaient, attendu), tous verts après.
- `pnpm check:quick` : exit 0 (3 286 tests front, 2 701 tests serveur hors Postgres, build,
  bundle serveur chargé en ESM avec l'import partagé).
- Navigateur (catalogue réel de prod via proxy en lecture) : « creme » 0 → 7 résultats,
  « Crepes » 0 → 1 (Crêpes inratables), « oeuf », « boeuf », « d'avoine » trouvent leurs
  recettes.
