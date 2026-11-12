# 004 bis — Modération des contenus

## Description

### Contexte

La spec 004 a posé le rôle `admin` en base (ADR-0016) et l'espace `/admin` pour gérer les
comptes. Aucun contenu n'est encore modérable :

- un commentaire ne peut être retiré que par son auteur ou par le propriétaire de la recette
  (spec 012) ; sous une recette de démonstration, sans propriétaire, personne ne peut le
  retirer (ADR-0015) ;
- une recette ne peut être modifiée ou supprimée que par son auteur (ADR-0004) ; les recettes de
  démonstration, sans propriétaire, sont en lecture seule pour tout le monde.

Cette spec donne à l'admin les moyens de modérer recettes et commentaires.

### Décisions de l'utilisateur

- 2026-11-11 (cadrage de la 004) : l'admin peut supprimer tout commentaire, supprimer toute
  recette, modifier les recettes de démonstration et masquer un contenu sans le supprimer ; la
  modération fait l'objet de cette spec distincte de la 004.
- 2026-11-12 :
  - le masquage s'applique aux **recettes et aux commentaires** ; un contenu masqué peut être
    **rétabli** ;
  - un contenu masqué n'est plus visible du public ; son **auteur** le voit encore, avec un
    bandeau « masqué par la modération » ; l'**admin** le voit aussi, pour le rétablir ;
  - l'admin modère **depuis la fiche recette** (boutons sur la recette et sur chaque
    commentaire) ; `/admin` gagne une liste « Contenus masqués » pour les retrouver et les
    rétablir ;
  - l'admin ne modifie que les **recettes de démonstration** ; les recettes des utilisateurs
    restent à leur auteur (l'admin peut les masquer ou les supprimer, pas les réécrire).

### Critères d'acceptation

- **CA1 — Supprimer un commentaire** : l'admin supprime n'importe quel commentaire, sous
  n'importe quelle recette (démonstration comprise), après la modale de confirmation maison
  (spec 011) ; toast de résultat (spec 009) ; la liste se met à jour.
- **CA2 — Supprimer une recette** : l'admin supprime n'importe quelle recette (démonstration ou
  recette d'un utilisateur), après confirmation ; la suppression emporte ce qu'emporte déjà la
  suppression par l'auteur (photo R2, favoris, commentaires, votes) ; toast ; la fiche se ferme
  et le catalogue se met à jour.
- **CA3 — Modifier une recette de démonstration** : l'admin modifie une recette sans
  propriétaire avec le même formulaire que l'auteur ; la recette reste sans propriétaire ;
  l'admin ne peut **pas** modifier la recette d'un utilisateur (403 côté serveur, aucune action
  proposée côté interface).
- **CA4 — Masquer et rétablir** :
  - l'admin masque une recette ou un commentaire, puis peut le rétablir ;
  - un contenu masqué disparaît de toutes les lectures publiques : catalogue, recherche, filtres,
    fiche (lien direct compris : « introuvable » pour le public), « Titres similaires »,
    commentaires, compteurs ;
  - son auteur le voit encore là où il voit ses contenus (fiche, « Mes recettes », ses
    commentaires), avec le bandeau « Masqué par la modération » ; il ne peut pas le rétablir
    lui-même ;
  - l'admin le voit partout, avec le même bandeau et l'action « Rétablir » ;
  - masquer ne supprime rien : votes, favoris et commentaires sont conservés et réapparaissent
    au rétablissement.
- **CA5 — Liste des contenus masqués** : `/admin` affiche une liste paginée des contenus
  masqués (type, titre ou extrait, auteur, date du masquage), avec « Rétablir » et un lien vers
  le contenu.
- **CA6 — Autorisation** : toutes les actions de modération sont vérifiées côté serveur à chaque
  requête (rôle `admin` relu en base, ADR-0016) : 401 sans session, 403 sans le rôle, 404 pour
  un contenu inconnu ; les droits existants de l'auteur et du propriétaire sont inchangés.
- **CA7 — Traçabilité** : chaque action de modération est journalisée côté serveur (qui, quoi,
  sur quel contenu, quand), sans le texte du contenu ni PII superflue, comme les actions admin
  de la 004.
- **CA8 — Serveur et base** :
  - routes Hono validées par Zod, erreurs RFC 9457, limite de débit, CSRF par `Origin` ;
  - migration **additive** (marque de masquage sur `recipes` et `recipe_comments`), répétée sur
    une branche Neon jetable puis appliquée en production **avant** la fusion, avec l'accord de
    l'utilisateur ; l'ancien code doit rester correct sur le nouveau schéma ;
  - aucune lecture publique non filtrée : le filtrage du masquage est garanti au niveau des
    stores, pas seulement de l'interface.
- **CA9 — Accessibilité, rendu, poids** : aucune violation axe, contraste AA, parcours clavier,
  rendu à 1280 et 375 px ; le bundle initial (994,81 kB pour 1 MB) n'est pas relevé : le code
  propre à l'admin reste dans des chunks chargés à la demande.

### Hors périmètre

- Signalement d'un contenu par les utilisateurs, file de signalements.
- Notification de l'auteur (email ou toast) lors d'un masquage ou d'une suppression.
- Motif de masquage visible de l'auteur.
- Modification par l'admin des recettes appartenant à un utilisateur, ou des commentaires.
