# 007 — Icônes : sprite SVG Phosphor (Bold + Fill)

## Description

### Contexte

L'interface dessine ses icônes en SVG écrits à la main dans les gabarits : environ 25 icônes
dans 9 composants (navbar, bannière, carrousels, fiche recette, espace `/compte`), aux styles
hétérogènes (Heroicons, tracés maison). Chaque icône répète son tracé, le style n'est pas
cohérent et ajouter une icône demande de copier un `path`.

### Décision de l'utilisateur (2026-11-09)

Jeu d'icônes **Phosphor**, graisse **Bold** pour l'état normal et **Fill** pour l'état actif
(rubrique courante, recette dans « Ma liste », lecture), dans l'esprit de l'interface Netflix.

### Critères d'acceptation

- **CA1 — Sprite** : un seul fichier SVG statique de symboles (`<symbol id="…">`), généré à partir
  d'une liste explicite d'icônes (seules les icônes utilisées sont embarquées), servi par
  l'application et mis en cache longtemps (nom de fichier versionné par empreinte de contenu).
- **CA2 — Génération reproductible** : une commande régénère le sprite et le type des noms
  d'icônes ; une vérification intégrée à `pnpm check` échoue si les fichiers générés ne
  correspondent pas à la liste (sprite oublié, nom inconnu).
- **CA3 — Composant** : `<app-icon name="…">` typé (nom inconnu = erreur de compilation),
  `currentColor`, taille par classes ; **décoratif par défaut** (`aria-hidden="true"`,
  `focusable="false"`) ; avec un libellé, il devient une image nommée (`role="img"` +
  `aria-label`).
- **CA4 — Migration** : toutes les icônes SVG écrites à la main sont remplacées par
  `<app-icon>`, sauf le QR code de la double authentification (généré, pas une icône). Les noms
  accessibles des boutons et liens ne changent pas.
- **CA5 — États** : la variante Fill marque l'état actif là où l'interface en a un (rubrique
  courante du menu `/compte`, recette présente dans « Ma liste », bouton de lecture).
- **CA6 — Non-régression** : aucun comportement ne change ; axe sans violation ; contraste et
  rendu vérifiés au navigateur à 1280 et 375 px.

### Hors périmètre

- Favicon et icônes d'application (PWA).
- Changement de mise en page.

## Plan technique (décidé par la session principale)

- **Dépendance de développement** : `@phosphor-icons/core` **2.1.1** (exacte, MIT, SVG bruts par
  graisse), utilisée seulement par le script de génération : rien n'entre dans le bundle.
- **Liste** : `src/app/shared/ui/icon/icons.manifest.json` — `{ "<nom>": { "phosphor": "<icône>",
"weight": "bold" | "fill" } }`, noms en kebab-case de l'app (`search`, `heart-fill`, …).
- **Script** `scripts/build-icon-sprite.mjs` (`pnpm icons:build`) : lit la liste, extrait le
  contenu de chaque SVG Phosphor (viewBox 256), écrit `public/icons/sprite.<empreinte>.svg`
  (supprime l'ancien) et `src/app/shared/ui/icon/icon-sprite.generated.ts` (union `IconName`,
  constante `ICON_SPRITE_URL`). Sortie déterministe (ordre trié, sans horodatage).
- **Vérification** `pnpm icons:check` (régénère en mémoire et compare) ajoutée à `check` et
  `check:quick`.
- **Composant** `src/app/shared/ui/icon/icon.ts` : `name = input.required<IconName>()`,
  `label = input<string>()` ; `<svg viewBox="0 0 256 256"><use [attr.href]="url"/></svg>`.
- **Cache** : `vercel.json`, la règle `immutable` couvre aussi les `.svg` à empreinte.
- **CSP** : `<use>` vers un fichier de même origine, compatible avec la CSP actuelle.

## Plan de test

`plan sans tranches` : le `## Plan technique` n'a pas de sous-section `### Tranches`, la spec est
traitée comme une tranche unique.

### Tranche 1 — sprite, composant `Icon`, migration et états Fill

Placement : specs front sous `ng test` (jsdom) ; specs Node du script sous `scripts/`, ajoutées à
`vitest.server.config.ts` (`include: [..., 'scripts/**/*.spec.ts']`) et à `tsconfig.server.json`
(`include: [..., 'scripts/**/*.ts']`) pour être exécutées par `pnpm test:server[:quick]` et
type-checkées par `pnpm typecheck`.

**`src/app/shared/ui/icon/icon.spec.ts`** (TestBed + `inputBinding` sur signaux) :

- `pointe vers le symbole du sprite qui porte son nom` — `name='heart-fill'` ; un seul `svg > use`,
  `href` = `ICON_SPRITE_URL + '#heart-fill'`.
- `dessine dans la grille 256 × 256 …, à la couleur du texte` — `viewBox="0 0 256 256"`,
  `fill="currentColor"`.
- `reste décorative sans libellé …` — `aria-hidden="true"`, `focusable="false"`, ni `role` ni
  `aria-label`, aucun `img` exposé.
- `devient une image nommée par son libellé …` — `getByRole('img', { name: 'Dans ma liste' })` est
  le `svg`, sans `aria-hidden`, `focusable="false"`.
- `suit le changement de nom` — `name.set('heart-fill')` met à jour le `href`.
- `passe de décorative à nommée, puis l’inverse …` — libellé posé puis retiré : `img` nommé, puis
  plus aucun `img` et `aria-hidden="true"`.

**`src/app/app-icons.spec.ts`** (application complète via `openAccountApp`, rendu réel) —
CA4 par **rendu** (approche retenue, plutôt qu'un grep du source) : chaque `svg` rendu doit être
l'unique enfant `use` d'un `app-icon` pointant vers `ICON_SPRITE_URL#…`, ou appartenir à
`app-totp-qr-code`. Helper partagé `src/app/shared/ui/icon/testing/sprite-icons.ts`
(`handDrawnSvgsIn`, `spriteIconsIn`).

- `ne dessine aucune icône à la main sur $screen` (`it.each`, 5 écrans : catalogue visiteur ;
  catalogue membre avec fiche d'une recette éditable ouverte ; `/compte/informations` ;
  `/compte/securite` ; `/compte/favoris`) — `handDrawnSvgsIn(root)` = `[]` et au moins une icône
  du sprite. Couvre navbar (connecté et anonyme), bannière, carrousels, fiche (dont « Supprimer »),
  menu `/compte`, synthèse sécurité, cartes repliables, Mes favoris.
- `remplit l’icône de la rubrique courante du compte, et d’elle seule` — sur
  `/compte/informations` : `[['user-fill'], ['shield-check'], ['book-open'], ['heart']]`.
- `déplace l’icône pleine vers la rubrique choisie …` — clic « Mes favoris » :
  `[['user'], ['shield-check'], ['book-open'], ['heart-fill']]`.
- `remplit les boutons « Ma liste » des seules recettes de la liste` (`it.each`) — bannière
  (Soupe) : `check-fill` si dans la liste, `plus` sinon ; carrousels : `heart-fill` pour la recette
  de la liste, `heart` pour l'autre, sur chaque bouton.
- `vide l’icône « Ma liste » de la fiche quand le membre retire la recette …` — `check-fill`, clic,
  `DELETE` 204, puis `plus`.
- `remplit l’icône de lecture des boutons qui lancent le mode cuisine` — bannière « Cuisiner »,
  fiche « Cuisiner en direct », chaque « Cuisiner » des carrousels : `play-fill`.
- `remplit l’icône « Ma liste » de chaque recette de la rubrique Mes favoris` — `check-fill`.

**`scripts/build-icon-sprite.spec.ts`** (Node ; `readIcon` en doublure, aucun accès à
`node_modules`) — contrat retenu : `buildSprite(manifest: unknown, readIcon: (phosphor, weight) =>
string | undefined) → { svg, typesSource, fileName }`, synchrone.

- un `<symbol id viewBox="0 0 256 256">` par entrée, corps = contenu du SVG Phosphor de la bonne
  graisse, triés par nom ; tous les éléments d'un dessin conservés.
- mêmes octets à chaque appel ; indépendant de l'ordre des entrées.
- `fileName` ~ `/^sprite\.[0-9a-f]{8,}\.svg$/`, change si un dessin change ou si une icône s'ajoute.
- `typesSource` : union `IconName` = noms triés ; `ICON_SPRITE_URL` = `/icons/<fileName>`
  (lecture tolérante au formatage Prettier).
- erreurs explicites : icône Phosphor inconnue (message contient le nom Phosphor) ; graisse hors
  bold/fill, entrée sans graisse, nom hors kebab-case (message contient l'entrée) ; liste vide ou
  non objet.

**`scripts/icon-sprite.coherence.spec.ts`** (Node, fichiers réels) :

- `ICON_SPRITE_URL` ~ `/^\/icons\/sprite\.[0-9a-f]{8,}\.svg$/` ;
- `public/icons/` ne contient que ce fichier ;
- union `IconName` du fichier généré = clés triées de `icons.manifest.json` ;
- symboles du sprite = noms `IconName`, tous en `viewBox="0 0 256 256"`, aucun vide ;
- suffixe `-fill` ⇔ graisse `fill`, `bold` sinon.

**Noms d'icônes fixés par les tests** (doivent exister dans le manifeste) : `heart`, `heart-fill`,
`user`, `user-fill`, `shield-check`, `shield-check-fill`, `book-open`, `book-open-fill`,
`check-fill`, `plus`, `play-fill`. Les autres icônes migrées (recherche, déconnexion, chevrons,
info, impression, corbeille, cadenas, mobile, lien, écran…) restent au choix du GREEN, sous la seule
contrainte CA4 et la règle de suffixe.

**Scaffolds dus au GREEN** (seuls échecs de typecheck/lint/build) :
`src/app/shared/ui/icon/icon.ts` (`Icon`), `src/app/shared/ui/icon/icon-sprite.generated.ts`
(`IconName`, `ICON_SPRITE_URL`), `src/app/shared/ui/icon/icons.manifest.json`,
`public/icons/sprite.<empreinte>.svg`, `scripts/build-icon-sprite.mjs` (`buildSprite`) **avec ses
types** pour `tsconfig.server.json` (déclaration `scripts/build-icon-sprite.d.mts`, ou
`allowJs` + `checkJs`) — sans eux, TS2307/TS7016 et 36 erreurs `no-unsafe-*` dans la spec.

**Preuve RED** (2026-11-09 16:50, cache Angular invalidé par `pnpm ng cache clean`) :

- Sans scaffold : `pnpm typecheck` rouge uniquement sur TS2307 des modules ci-dessus ; `pnpm lint`
  39 erreurs, toutes `no-unsafe-*` dues aux mêmes modules absents ; `pnpm test` ne compile pas le
  bundle (mêmes imports non résolus) ; `pnpm test:server:quick` : 2 fichiers en échec au chargement
  (`build-icon-sprite.mjs`, `icon-sprite.generated.js` introuvables), 567 passed / 199 skipped.
- Avec un scaffold **neutre temporaire** (`Icon` rendant un `<svg>` vide, fichier généré factice,
  `buildSprite` renvoyant des chaînes vides), retiré ensuite, pour prouver des échecs d'assertion :
  `pnpm test` → 18 failed / 936 total (les 918 tests existants verts ; 18 `AssertionError` ou
  « Unable to find role img ») ; `vitest scripts/build-icon-sprite.spec.ts` → 12 failed / 14 total
  (les 2 verts : déterminisme et ordre, verts par construction sur un stub constant) ;
  `icon-sprite.coherence.spec.ts` → 4 failed / 5 total, échecs ENOENT sur manifeste et sprite
  absents (le format d'URL passait sur l'URL factice).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le
2026-11-09 16:50, 18 failed / 936 total).

## Implémentation

- `scripts/build-icon-sprite.mjs` : `buildSprite` pur (validation de la liste, extraction du corps
  du SVG Phosphor `viewBox="0 0 256 256"`, symboles triés, empreinte SHA-256 tronquée à 12 hex) ;
  en CLI, lecture de `node_modules/@phosphor-icons/core/assets/<weight>/<icône>-<weight>.svg`,
  écriture du sprite (suppression des anciens) et du `.generated.ts` formaté Prettier ; `--check`
  compare en mémoire (sprite absent/différent, fichier en trop dans `public/icons`, types
  désynchronisés). Types : `scripts/build-icon-sprite.d.mts`.
- `Icon` : hôte `display: block` (comme le `svg` du preflight Tailwind, qui est `block`) avec taille
  par défaut `1em`, déclaré en `@layer components` pour que les utilitaires posés sur l'hôte
  (`w-5 h-5`, `hidden sm:block`, `rotate-180`) gagnent ; un premier jet en `inline-flex` ajoutait
  la hauteur de ligne dans les contextes non-flex (+6 px), corrigé après mesure.
- Choix Phosphor : `check-fill` = `check-fat` (le `check` Fill de Phosphor est une case cochée,
  pas une coche) ; l'ancien bouton « Imprimer » dessinait une ampoule, remplacé par `printer`.
- `vercel.json` : la règle `immutable` couvre `(js|css|woff2|svg)`.

## Journal des tranches

- **Tranche 1 — sprite, composant `Icon`, migration et états Fill** : GREEN 936 passed / 936 total
  (front) + 586 passed / 199 skipped (serveur rapide, dont 19 `scripts/`) · refactor : lecture
  « fichier absent » factorisée (`unlessMissing`), nom Phosphor validé en kebab-case (chemin de
  fichier), référence de gabarit `#rla` renommée `#activeLink`, hôte `inline-flex` → `block`
  (géométrie identique à `main`, mesurée).

## Verify

Steps (API mémoire `PORT=3001 DATABASE_URL=` + `ng serve --port 4201` avec proxy vers 3001 ;
compte de test vérifié, recette `recette-1` dans « Ma liste » ; Chromium headless piloté en CDP) :

1. `/` à 1280 et 375 ; `/` à 1280 puis « Détails » de la bannière (fiche ouverte) ;
   `/compte/securite` à 1280 ; `/compte/favoris` à 1280.
2. Sur chaque écran : chaque `app-icon` pointe vers un symbole présent dans le sprite servi, et
   chaque icône visible a une boîte de dessin non vide ; aucun `svg` hors `app-icon` /
   `app-totp-qr-code` ; axe-core 4.14.
3. Géométrie (x, y, largeur, hauteur) de 26 à 98 boutons/liens par écran comparée à `main`
   servi en parallèle (4202) : 0 différence sur les 6 combinaisons écran × largeur.

Résultat : **PASS**.

- Sprite `/icons/sprite.a3022b7e783b.svg` : 200 (puis 304), `image/svg+xml` ; 7 372 o (2 602 o gzip).
- Icônes : 64 (catalogue), 67 (fiche), 18 (sécurité), 10 (favoris) ; 0 vide, 0 hors sprite,
  0 `svg` dessiné à la main. Sécurité : `shield-check-fill` sur la rubrique courante.
- axe : aucune violation sur `/compte/securite` et `/compte/favoris` ; sur le catalogue et la
  fiche, `color-contrast` (7 / 9 nœuds, textes `text-zinc-500`) et `region` (9 nœuds, contenu de
  la fiche) **identiques sur `main`** (mêmes nombres), sans lien avec les icônes.
- Console : propre (aucune erreur ni avertissement).
- Captures : `scratchpad/icons/catalogue-1280.png`, `catalogue-375.png`, `fiche-recette-1280.png`,
  `compte-securite-1280.png`, `compte-favoris-1280.png` (session de vérification, hors dépôt).
