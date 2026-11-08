# 006 — Refonte visuelle de l'espace personnel (/compte)

## Description

### Contexte

La spec 003 a livré l'espace `/compte` (Informations, Sécurité, Mes recettes, Mes favoris). Il
est fonctionnel et accessible, mais l'utilisateur le trouve fade : une colonne de formulaires
empilés, sans hiérarchie visuelle, et une rubrique Sécurité très longue. Cette spec ne change
aucun comportement serveur ni aucune règle métier : elle réorganise et habille l'interface.

### Décisions de l'utilisateur (2026-11-08)

1. **Menu latéral + cartes** : sur grand écran (≥ 1024 px), les rubriques sont un menu vertical à
   gauche, avec une icône par rubrique, et le contenu est présenté en cartes ; sur petit écran,
   le menu redevient une rangée d'onglets défilante en haut.
2. **Sécurité : résumé + blocs repliables** : en tête, l'état de sécurité en un coup d'œil ;
   chaque bloc (mot de passe, méthodes de connexion, double authentification, adresse email,
   appareils connectés) est une carte avec un bouton qui déplie son contenu ; la suppression du
   compte est isolée en bas, dans une « zone de danger ».

### Parcours utilisateur

- J'arrive sur `/compte` : je vois mon nom, mes initiales dans une pastille et depuis quand je
  suis membre, puis le menu des rubriques et le contenu de la rubrique active.
- Dans Sécurité, je lis d'abord l'état de mon compte (mot de passe défini ou non, double
  authentification active ou non, Google lié ou non, nombre d'appareils connectés), puis
  j'ouvre uniquement le bloc qui m'intéresse.
- Mes recettes et Mes favoris montrent mes recettes en cartes avec leur photo.

### Critères d'acceptation

- **CA1 — En-tête** : `h1` « Mon compte » conservé ; sous lui, le nom de l'utilisateur et
  « Membre depuis <mois année> » ; pastille d'initiales décorative (`aria-hidden`).
- **CA2 — Menu** : la `nav` « Rubriques du compte » garde ses liens, leurs noms accessibles et
  `aria-current="page"` ; icônes décoratives (`aria-hidden`) ; ≥ 1024 px vertical à gauche,
  < 1024 px horizontal défilant sans débordement de page à 375 px.
- **CA3 — Cartes** : chaque bloc est une `section` nommée par son titre (les noms de région
  existants sont conservés : « Informations », « Changer mon mot de passe » / « Définir un mot de
  passe », « Méthodes de connexion », « Double authentification », « Adresse email »,
  « Appareils connectés », « Supprimer mon compte », « Mes recettes », « Mes favoris »).
- **CA4 — Résumé de sécurité** : liste « État de la sécurité » en tête de Sécurité, en texte
  (pas seulement en couleur) : mot de passe défini / non défini ; double authentification
  activée / désactivée ; Google lié / non lié ; nombre d'appareils connectés.
- **CA5 — Blocs repliables** : chaque bloc de Sécurité (sauf la zone de danger) a un bouton de
  dépliage avec `aria-expanded` et `aria-controls`, dont le nom visible contient l'objet du bloc
  (WCAG 2.5.3) ; replié par défaut ; le contenu replié n'est pas dans l'arbre d'accessibilité ;
  le focus reste sur le bouton au dépliage. Un bloc s'ouvre seul quand il porte une alerte à
  lire (ex. retour `?error=` concernant les méthodes de connexion n'est pas concerné : il reste
  en tête de page).
- **CA6 — Zone de danger** : « Supprimer mon compte » en bas, carte distinguée (bordure et titre
  rouges), comportement inchangé.
- **CA7 — Mes recettes / Mes favoris** : grille de cartes (photo décorative avec `alt=""`,
  titre en `h3`, actions existantes inchangées) ; une colonne à 375 px.
- **CA8 — Accessibilité** : WCAG 2.2 AA, contraste mesuré au navigateur (texte ≥ 4.5:1,
  composants ≥ 3:1), focus visible, `prefers-reduced-motion` respecté pour les animations
  d'ouverture ; axe sans violation.
- **CA9 — Non-régression** : aucun comportement des specs 003 ne change (mêmes requêtes, mêmes
  messages, mêmes règles) ; seuls les tests qui interagissent avec un bloc replié l'ouvrent
  d'abord (adaptation mécanique, aucune assertion relâchée).

### Hors périmètre

- Autres pages (catalogue, connexion), navbar et pied de page.
- Toute modification serveur.

## Plan de test

> `plan sans tranches` : la spec n'a pas encore de `## Plan technique` ni de `### Tranches` ;
> elle est traitée comme une tranche unique. Couche de test : intégration par l'application
> réelle (`openAccountApp` / `openSecurity`, `HttpTestingController` à la frontière), comme la
> spec 003. Aucun projet de test visuel : la mise en page (menu vertical ≥ 1024 px, onglets
> défilants et une colonne à 375 px, bordure rouge de la zone de danger, contraste, focus
> visible, `prefers-reduced-motion`) n'est pas observable en jsdom et reste à vérifier au
> navigateur en revue.

### Tranche 1 — en-tête, menu, résumé de sécurité, blocs repliables, cartes

**Libellés fixés par les tests** (exacts, texte normalisé sur les espaces) :

- En-tête : nom de l'utilisateur (`session.user.name`) et `Membre depuis <mois> <année>` au
  format `fr-FR`, fuseau `Europe/Paris` (`2026-02-28T23:30:00.000Z` ⇒ `Membre depuis mars
2026`) ; pastille d'initiales = initiale du premier et du dernier mot, en capitales
  (`Ana Lefèvre` ⇒ `AL`, `ana` ⇒ `A`, `Marie Anne Dupont` ⇒ `MD`), hors de l'arbre
  d'accessibilité.
- Menu : une icône `svg` `aria-hidden="true"` par lien ; noms accessibles inchangés.
- Résumé : `list` nommée `État de la sécurité`, 4 éléments dans cet ordre :
  `Mot de passe : défini|non défini`, `Double authentification : activée|désactivée`,
  `Google : lié|non lié`, `Appareils connectés : <n>`. Placé avant le premier bloc ; l'alerte
  `?error=` reste l'élément qui suit immédiatement le `h2` « Sécurité » (test 003 inchangé).
- Boutons de dépliage (nom constant, ouvert ou fermé ; état porté par `aria-expanded`) :
  `Gérer le mot de passe` (régions « Changer mon mot de passe » et « Définir un mot de passe »),
  `Gérer les méthodes de connexion`, `Gérer la double authentification`,
  `Gérer l’adresse email` (apostrophe typographique U+2019), `Gérer les appareils connectés`.
  Le bouton est **dans** la région du bloc ; `aria-controls` désigne le panneau, qui est absent
  ou hors de l'arbre d'accessibilité tant que c'est replié. Le bloc des appareils s'ouvre seul
  quand leur lecture a échoué.
- Cartes Mes recettes / Mes favoris : une `img` par `listitem`, `src` = `imageUrl`, `alt=""`.

**Helper de harnais ajouté** : `openBlock(nomDuBouton)` dans `account-app.harness.ts` (clic
sur le bouton du bloc dans `main`, puis `TestBed.tick()`).

| Fichier                     | Test                                                                                                       | Scénario                                                     | Assertions clés                                                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `account-page.spec.ts`      | présente entre le titre et les rubriques le nom du membre et le mois de son inscription à l’heure de Paris | inscription le 28/02 23:30 UTC                               | ordre h1 < nom < « Membre depuis mars 2026 » < nav                                                                                    |
| idem                        | montre les initiales de « %s » dans une pastille absente de l’arbre d’accessibilité (×3)                   | 3 noms                                                       | `isInaccessible(pastille)`                                                                                                            |
| idem                        | accompagne chaque rubrique d’une icône décorative sans changer le nom des liens                            | /compte/informations                                         | 4 liens par nom exact, `href` inchangés, un `svg aria-hidden="true"` chacun                                                           |
| `security-page.spec.ts`     | résume en texte l’état de la sécurité pour %s (×3)                                                         | mdp + 2 appareils ; Google seul + 1 ; mdp + Google + 2FA + 3 | liste exacte des 4 libellés                                                                                                           |
| idem                        | place le résumé avant le premier bloc de la rubrique                                                       | arrivée                                                      | résumé avant « Gérer le mot de passe »                                                                                                |
| idem                        | met à jour le nombre d’appareils du résumé après une déconnexion                                           | révocation du téléphone                                      | `Appareils connectés : 1`                                                                                                             |
| idem                        | replie « %s » à l’arrivée derrière un bouton « %s » qui en masque le contenu (×5)                          | arrivée                                                      | `aria-expanded="false"`, `aria-controls` non vide, panneau absent/inaccessible, seul bouton de la région                              |
| idem                        | déplie « %s » avec « %s », contenu exposé et focus gardé sur le bouton (×5)                                | clic                                                         | `aria-expanded="true"`, contenu existant présent (compte exact), panneau accessible, focus sur le bouton                              |
| idem                        | replie un bloc ouvert d’un second clic sur son bouton                                                      | ouvrir puis recliquer                                        | `aria-expanded="false"`, panneau masqué                                                                                               |
| idem                        | n’ouvre que le bloc demandé                                                                                | ouvrir la 2FA                                                | `['false','false','true','false','false']`                                                                                            |
| idem                        | replie aussi le bloc de définition d’un mot de passe, derrière le même bouton                              | compte sans mdp                                              | bouton `Gérer le mot de passe` replié dans « Définir un mot de passe »                                                                |
| idem                        | ouvre de lui-même le bloc des appareils quand leur lecture a échoué                                        | 500 sur `/api/me/sessions`                                   | `aria-expanded="true"`, panneau accessible                                                                                            |
| idem                        | garde la suppression du compte en dernière région, visible sans bouton de dépliage                         | arrivée                                                      | dernière `region`, boutons = `['Supprimer mon compte']` sans `aria-expanded` — **garde de non-régression (CA6), vert dès maintenant** |
| idem                        | ne présente aucune violation axe avec tous les blocs repliés / dépliés (×2)                                | arrivée ; 5 blocs ouverts                                    | états `aria-expanded`, `violations = []`                                                                                              |
| `my-recipes-page.spec.ts`   | présente chaque recette en carte avec sa photo décorative, titre et actions conservés                      | 2 recettes à photo distincte                                 | `[[src, '']]` par carte, aucune `img` exposée, `h3` et boutons inchangés                                                              |
| `my-favorites-page.spec.ts` | présente chaque favori en carte avec sa photo décorative, titre et retrait conservés                       | 2 favoris                                                    | idem, bouton de retrait inchangé                                                                                                      |

Adaptation mécanique : `security-page.spec.ts` — 53 sites (51 tests + `openTwoFactor` +
`leaveAndComeBack`) reçoivent `await openBlock('Gérer …')` avant la première interaction avec le
bloc, et `openBlock` dans la déstructuration ; import `isInaccessible` dans deux specs. Aucune
valeur attendue, assertion ni nom de test modifié : liste des `fullName` avant (889) / après
(918) identique hors les 29 tests ajoutés (0 retiré) ; `git diff -U0` n'enlève que des lignes de
déstructuration, des arguments reformatés par prettier et deux imports. Tests 003 volontairement
**non** adaptés : ceux qui n'agissent pas dans un bloc (arrivée, `?error=` avec méthodes
illisibles, relance des méthodes, lecture unique, suppression) et la relance des appareils
(le bloc s'ouvre seul sur alerte).

Sortie (`pnpm typecheck` vert, `pnpm lint` vert, `pnpm format:check` vert, `pnpm ng cache clean`
puis `pnpm test`) :

```
Test Files  4 failed | 35 passed (39)
Tests       145 failed | 773 passed (918)
— 28 nouveaux tests rouges (1 garde verte), 117 tests 003 rouges, tous dans security-page.spec.ts,
  tous sur « Unable to find an accessible element with the role "button" and name "Gérer … " »
  (bloc pas encore livré) ; 4 sur la liste « État de la sécurité » absente ; nouveaux tests
  en-tête/menu/cartes sur assertion (texte, initiales, svg, img absents). 0 timeout, durée max
  d'un test rouge 0,9 s. `pnpm test:server` non lancé (aucune spec serveur concernée).
```

Tous les tests de cette tranche échouent à ce stade, hors la garde CA6 (RED confirmé via la
commande test du profil le 2026-11-08 22:12, 145 failed / 918 total).

## Implémentation

- `CollapsibleCard` (`ui/collapsible-card.ts`) : carte `section` nommée par son `h3`, description
  courte, bouton natif de dépliage (`aria-expanded`, `aria-controls` → `<titre>-panel`) ; le panneau
  n'est rendu que déplié (`@if`), le contenu projeté garde son état d'un pliage à l'autre.
  Utilisée par les 5 blocs de Sécurité ; l'état ouvert vit dans chaque section (le bloc mot de
  passe garde le sien au passage Définir → Changer ; celui des appareils est un `linkedSignal`
  qui s'ouvre sur échec de lecture et le reste après une relance réussie).
- `SecuritySummary` (`ui/security-summary.ts`) : 4 tuiles dérivées de la facade, statut en texte +
  pastille décorative ; affiché quand les méthodes de connexion sont lues.
- En-tête : `initialsOf` (`domain/initials.ts`) et `formatMonthYear` (`domain/format-date.ts`).
- Zone de danger : carte à bordure et titre rouges, sur-titre « Zone de danger ».
- Mes recettes / Mes favoris : grille de cartes, photo 16:9 `object-cover`, `alt=""`, les trois
  premières images en `eager` (LCP), les suivantes en `lazy`.

## Journal des tranches

- **Tranche 1 — en-tête, menu, résumé de sécurité, blocs repliables, cartes** : GREEN 918 passed / 918 total · refactor : séparateur de la carte Informations porté par la liste (pleine largeur) plutôt que par le formulaire ; images des trois premières cartes en `eager` (avertissement LCP NG0913 vu au verify)

- **Correctif — onglet actif visible à 375 px** : GREEN 918 passed / 918 total · refactor : aucun

## Verify

Exécuté le 2026-11-08 sur le code du diff : API mémoire (`DATABASE_URL` vide) sur le port 3001,
`ng serve --port 4201` avec un proxy `/api` → 3001 (scratchpad). Compte de test créé par
`/api/auth/sign-up/email`, email confirmé par le lien affiché sur la sortie du serveur, 2 recettes
publiées (`POST /api/recipes`), 1 favori (`PUT /api/me/favorites/recette-1`). Navigation et
captures pleine page par Chromium headless (CDP, cookie de session posé), viewports 1280×900 et
375×812 (mobile émulé).

1. `/compte/informations`, `/compte/securite`, `/compte/recettes`, `/compte/favoris` à 1280 et 375 px.
2. `/compte/securite` puis clic sur « Gérer le mot de passe » (bloc ouvert), puis ouverture des
   4 autres blocs pour l'audit.
3. axe-core (WCAG 2 A/AA, 2.1, 2.2 AA, `color-contrast` actif) sur `main` à chaque étape.

Verdict : **PASS**.

- Captures : `/tmp/claude-1000/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/scratchpad/design/`
  (`informations-1280.png`, `informations-375.png`, `securite-1280.png`, `securite-375.png`,
  `securite-ouvert-1280.png`, `securite-ouvert-375.png`, `recettes-1280.png`, `recettes-375.png`,
  `favoris-1280.png`, `favoris-375.png`).
- axe : 0 violation sur les 10 audits (4 rubriques × 2 largeurs + Sécurité tous blocs ouverts × 2) ; `color-contrast` : 7 à 61 nœuds conformes par audit ; « incomplete » : la pastille
  d'initiales (fond en dégradé, `aria-hidden`, blanc gras 30 px sur rouge-600 à rouge-900 ≥ 4.8:1)
  et, à 375 px, les onglets « Mes recettes »/« Mes favoris » hors de la zone défilante (mêmes
  couleurs que les onglets mesurés conformes).
- Débordement horizontal de page : 0 px aux deux largeurs.
- `prefers-reduced-motion: reduce` : `transition-property: none` mesuré sur le chevron du bouton
  et sur les liens du menu.
- Console : aucune erreur ni avertissement (après correctif LCP).
- Correctif onglet actif (rejoué le 2026-11-08, même montage, données recréées) : à 375 px,
  `/compte/recettes` puis `/compte/favoris` à l'arrivée montrent l'onglet actif en entier
  (« Mes recettes » 115–260 px, « Mes favoris » 223–359 px, viewport 375 px) ; après clics
  successifs Informations → Mes favoris → Sécurité → Mes recettes, l'onglet actif reste dans
  la fenêtre à chaque fois (`scrollLeft` 0 / 212 / 38 / 171, `scroll-behavior: auto`) ; à
  1280 px `scrollLeft` reste 0. axe : 0 violation ; console propre. Captures remplacées :
  `recettes-375.png`, `favoris-375.png`.
