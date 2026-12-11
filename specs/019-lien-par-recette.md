# 019 — Une adresse par recette

## Description

### Contexte

Parcours d'un visiteur sur la prod (2026-12-11) : la fiche d'une recette s'ouvre dans la
modale globale (`app-recipe-detail-modal`, pilotée par `RecipeService.selectedRecipe`) et
l'adresse reste `/`. Conséquences :

- impossible de partager une recette (« Invitez votre famille » sans lien à envoyer) ;
- impossible de la garder en favori du navigateur ou de la rouvrir après un rechargement ;
- le bouton « Précédent » du navigateur ne ferme pas la fiche, il quitte la page ;
- les cartes sont des `button` / `div role="button"` : pas de clic molette ni « ouvrir dans un
  nouvel onglet ».

L'API sait déjà lire une recette seule, visibilité comprise : `GET /api/recipes/:id`
(`readScopeOf(viewer)`, 404 si absente ou invisible) et `RecipeGateway.getById`.

### Critères d'acceptation

1. Ouvrir `/recettes/<id>` affiche la fiche de cette recette par-dessus le catalogue ; l'onglet
   s'intitule « <titre> | RecetteFlix ».
2. Dans le catalogue (rangées, résultats de recherche, bannière « Détails »), une recette est un
   **lien** vers `/recettes/<id>` ; le suivre ouvre la fiche sans relire la recette au serveur
   quand le catalogue la contient déjà.
3. Fermer la fiche (✕, Échap, clic sur le fond) ramène l'adresse à `/` et le titre d'accueil.
4. « Précédent » du navigateur, fiche ouverte, ferme la fiche.
5. Ouvrir une recette « similaire » depuis la fiche remplace l'adresse par la sienne, sans
   empiler d'entrée d'historique.
6. Une adresse dont la recette est absente ou invisible ramène à `/` avec un message : « Recette
   introuvable. » ; un visiteur non connecté lit en plus qu'il doit se connecter si on la lui a
   partagée (une recette de groupe ne se distingue pas d'une recette absente, par conception).
7. `/recettes/nouvelle` reste la fenêtre de création.

Tranche 2 — « Partager » (demandée le 2026-12-11) :

8. La fiche d'une recette publique ou de groupe propose un bouton « Partager la recette » ; une
   recette privée (visible de son auteur seul) n'en a pas.
9. Navigateur avec partage natif (`navigator.share`, surtout mobile) : la feuille de partage
   s'ouvre avec le titre et l'adresse absolue `…/recettes/<id>` ; annuler n'affiche rien.
10. Sans partage natif, ou s'il échoue autrement que par une annulation : l'adresse est copiée et
    un message le confirme : « Lien de la recette copié. » ; pour une recette de groupe :
    « Lien copié : seuls les membres de « <groupe> » pourront l'ouvrir. »
11. Copie impossible (presse-papiers absent ou refusé) : un avertissement donne le lien à copier à
    la main : « Copie impossible. Lien de la recette : <adresse> ». Le lien est construit depuis
    l'identifiant, pas depuis la barre d'adresse : la fiche peut être ouverte hors catalogue.

### Hors périmètre (tranches suivantes, à proposer)

- Adresse pour les fiches ouvertes hors catalogue (groupes, messages, mon compte, modération) :
  elles gardent l'ouverture sans adresse.
- SEO par recette (balises `og:*`, rendu serveur) : l'app n'a pas de SSR.
- Mode cuisine : il ferme la fiche, donc l'adresse revient à `/`.

## Plan technique

### Architecture

- Route enfant de `''` (`CatalogPage` reste monté derrière), déclarée **après**
  `recettes/nouvelle` : `{ path: 'recettes/:id', resolve: { recipe: recipeResolver },
children: [{ path: '', title: recipeTitle, component: RecipeLink }] }`.
  Le titre lit la recette résolue par le parent (les résolveurs d'un même niveau tournent en
  parallèle ; ceux du parent passent avant les enfants).
- `recipeResolver` (`features/recipes/ui/recipe-link.ts`) : cherche d'abord dans
  `RecipeService.recipes()`, sinon `RecipeGateway.getById`. Échec → notification + `RedirectCommand`
  vers `/`. 404/400 → « Recette introuvable. » (+ indice de connexion pour un anonyme) ; autre
  échec → `failureNotice`.
- `RecipeLink` (composant sans rendu) : reçoit `recipe` (input lié par
  `withComponentInputBinding`), l'ouvre dans la modale, puis synchronise :
  - fiche fermée (`selectedRecipe() === null`) → retour : `Location.back()` si la fiche a été
    ouverte depuis une carte du catalogue, sinon `navigateByUrl('/', { replaceUrl: true })`.
    « Depuis une carte » est un marqueur d'état d'historique (`FROM_CATALOGUE_STATE`, posé par
    `[state]` sur les liens) : « une navigation précédente existe » ne suffit pas, l'app en fait
    une vers `/` au démarrage, et `back()` sur un lien reçu ferait quitter le site. Le marqueur
    survit au rechargement de la page et est absent d'un onglet ouvert au clic molette ;
  - autre recette ouverte (similaire) → `navigate(['/recettes', id], { replaceUrl: true })` ;
  - destruction (Précédent) → ferme la fiche si c'est encore la sienne.
- Cartes du catalogue : `routerLink` à la place des `(click)` (`row-slider`, `catalog-results`,
  bouton « Détails » de `hero-banner`). `similar-recipes` ne change pas : la synchro d'adresse
  couvre le cas catalogue, et la fiche ouverte ailleurs garde son comportement.

### Risques & retour arrière

- Risque : boucle entre la synchro d'adresse et l'ouverture de la fiche → couvert par les tests
  « similaire » et « Précédent ».
- Retour arrière : revert du commit, aucune migration, aucun changement d'API.

### Tranches

1. Route, résolveur, synchro modale ↔ adresse, cartes en liens (critères 1 à 7).
2. Bouton « Partager » de la fiche (critères 8 à 11) :
   - `copyText` quitte `features/groups/infra/clipboard.ts` pour `core/browser/clipboard.ts`
     (deux features l'utilisent désormais) ;
   - `core/browser/share-link.ts` : `shareLink({ title, url })` rend une issue
     `'shared' | 'cancelled' | 'copied' | 'failed'` (partage natif d'abord, `AbortError` =
     annulé, autre échec ou absence = copie) ;
   - `features/recipes/domain/recipe-share.ts` (pur) : visibilité → bouton proposé ou non,
     issue → message ;
   - fiche : bouton icône `share-network` (sprite Phosphor) à côté d'« Imprimer », adresse
     construite par le routeur (`createUrlTree`) et rendue absolue sur `document.baseURI`.

## Verify

### Tranche 1 (2026-12-11)

- `src/app/recipe-link.spec.ts` (12 tests, App entière + vraies routes) : vus rouges avant le code
  (11/11 au départ, puis le test « Détails » rouge sans le changement de la bannière), verts
  après ; ordre aléatoire (`describe.shuffle`, 3 tirages) vert.
- Contrat changé dans 4 specs existantes : la carte et « Détails » sont des liens, plus des
  boutons (`getByRole('button')` → `getByRole('link')`, mêmes noms et mêmes assertions) ; le
  test des titres de routes accepte un titre calculé (`ResolveFn`), vérifié par le test de la fiche.
- `pnpm check:quick` : exit 0 (format, typecheck, lint, 3 267 tests front, tests serveur hors
  Postgres, build, bundle serveur).
- Navigateur (front local, API de prod en lecture) : carte → `/recettes/<id>` et titre d'onglet ;
  Échap → `/`, défilement conservé ; lien direct → fiche, fermeture → `/` sans quitter le site ;
  similaire → adresse remplacée, historique non empilé ; Précédent/Suivant ferment/rouvrent ;
  adresse inconnue → `/` + message.
- Non vérifié : clic molette réel, mode cuisine lancé depuis une fiche à adresse (ferme la fiche,
  donc revient à `/`), parcours connecté avec une recette de groupe partagée.

### Tranche 2 — « Partager » (2026-12-11)

- 7 tests ajoutés à `src/app/recipe-link.spec.ts` (application complète) : 6 vus rouges avant le
  code ; le 7e (« pas de bouton sur une recette privée ») passait à vide avant le bouton, il est
  rendu significatif par mutation (`isShareable` → `true` le fait échouer). Mutation de
  l'annulation (`AbortError`) : le test « annule » échoue. Code restauré, 19/19 verts.
- `pnpm check:quick` : exit 0 (3 274 tests front, sprite d'icônes à jour).
- Navigateur (front local, API de prod en lecture) : bouton « Partager la recette » présent ;
  sans partage natif et presse-papiers refusé par le navigateur intégré, l'avertissement donne
  le lien complet, affiché au-dessus de la fiche.
- Non vérifié en vrai : feuille de partage native (mobile), copie réussie dans un navigateur qui
  accorde le presse-papiers (couverte par les tests seulement).
