# 031 — Menu de profil et recette introuvable

## Description

### Contexte

Ces deux défauts ont été relevés lors du parcours visiteur du 2026-12-12, sur la prod :

- **Menu de profil** (« Qui cuisine ce soir ? »).
  - Ni Échap ni un clic à côté ne le ferment : seul un nouveau clic sur le bouton le referme.
  - Un lecteur d'écran n'entend pas quel profil est actif : seul un point rouge le montre.
- **Recette introuvable**. Un lien vers une recette inexistante ou réservée ramène à l'accueil
  avec un message d'erreur. Ce message dit « connectez-vous pour la voir », sans bouton de
  connexion ni retour à la recette.

### Décisions (2026-12-12)

- **Menu de profil** : on garde le motif « bouton qui déplie » (`aria-expanded`), qui ne demande
  pas de navigation aux flèches.
  - Échap ferme le menu et remet le focus sur le bouton.
  - Un clic hors du menu le ferme.
  - Chaque profil est un bouton avec `aria-pressed`, `true` pour le profil actif. Le point rouge
    reste un repère visuel, masqué aux lecteurs d'écran.
- **Recette introuvable** : une page `/recette-introuvable?recette=<id>` remplace le retour à
  l'accueil avec un message temporaire.
  - Le serveur répond 404 aussi pour une recette de groupe qu'on ne peut pas voir : la page ne
    peut pas distinguer « inexistante » de « réservée ».
  - **Visiteur** : la page explique que la recette n'existe pas ou n'est visible que par ses
    membres. Elle propose « Se connecter », qui ramène à `/recettes/<id>` après la connexion.
  - **Personne connectée** : la page explique que la recette n'existe pas, a été supprimée ou
    n'est pas partagée avec elle. Pas de bouton de connexion.
  - Les deux cas ont un lien « Voir toutes les recettes » vers `/`.
  - Les autres échecs (réseau, serveur) gardent le comportement actuel : message d'erreur et
    retour à l'accueil.

### Critères d'acceptation

1. Menu ouvert : Échap le ferme et le focus revient sur « Profil de cuisine : … ».
2. Menu ouvert : un clic ailleurs dans la page le ferme. Un clic dans le menu ne le ferme pas,
   sauf le choix d'un profil.
3. Dans le menu, le profil actif est annoncé enfoncé (`aria-pressed="true"`) et les autres non.
4. Un visiteur qui ouvre `/recettes/<id inconnu>` arrive sur la page « Recette introuvable »,
   titrée « Recette introuvable | RecetteFlix ». Il y trouve « Se connecter » vers
   `/connexion?returnUrl=%2Frecettes%2F<id>` et « Voir toutes les recettes » vers `/`. Aucun
   message temporaire n'est affiché.
5. Une personne connectée arrive sur la même page, sans « Se connecter » dans le contenu.
6. Une erreur serveur (500) ramène toujours à l'accueil avec le message d'erreur.

## Plan technique

- `navbar.ts` :
  - écoute `keydown.escape` et les clics du document tant que le menu est ouvert, via les
    `host` listeners ;
  - ajoute `aria-pressed` sur les profils, `aria-controls` sur le bouton et `aria-hidden` sur le
    point.
- `recipe-link.ts` : sur `not-found` et `invalid`, le résolveur renvoie un `RedirectCommand` vers
  `/recette-introuvable`, avec l'id en paramètre `recette`.
- Nouvelle page `features/recipes/ui/unreached-recipe-page.ts`, chargée à la demande.
  - Elle construit le lien de retour avec `router.createUrlTree(['/recettes', id])` : l'id est
    encodé comme un segment et ne peut pas sortir du chemin.
  - La page de connexion repasse de toute façon `returnUrl` dans `safeReturnUrl`.
- `app.routes.ts` : route `recette-introuvable`, avant `**`.

### Tests

- `navbar.spec.ts` : Échap, clic dehors, clic dedans, `aria-pressed`.
- `recipe-link.spec.ts` :
  - les deux tests « introuvable » changent de contrat (page au lieu du message) ;
  - un nouveau test vérifie qu'un 500 garde le message ;
  - un test sans paramètre `recette` vérifie que « Se connecter » mène à `/connexion` seul.

### Hors périmètre

- Un statut HTTP 404 côté serveur pour cette page : c'est une application sans rendu serveur.
- Une page 404 générale pour les adresses inconnues.

### Retour arrière

Revert du commit. Aucune migration.
