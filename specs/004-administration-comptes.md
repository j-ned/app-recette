# 004 — Administration des comptes

## Description

### Contexte

RecetteFlix est une application publique (Better Auth : email + mot de passe, Google, lien
magique, 2FA TOTP). Aucun rôle n'existe aujourd'hui : l'autorisation repose seulement sur
l'auteur (ADR-0004). Plusieurs specs renvoient des recours à « l'administration de la spec 004 » :

- ADR-0008 : un compte qui a perdu son authenticator et ses codes de secours est inaccessible ;
- spec 003 : un compte dont l'utilisateur n'a plus accès à l'adresse ne peut pas en changer ;
- ADR-0009 : pas de contenu orphelin que personne ne peut retirer.

La modération des contenus (commentaires, recettes, recettes de démonstration, masquage) fait
l'objet d'une spec suivante, **004 bis**, qui s'appuiera sur le rôle posé ici.

### Décisions de l'utilisateur

- 2026-11-07 : rôle stocké **en base** via le plugin admin de Better Auth ; le compte de
  l'utilisateur est **promu par un script**, jamais par l'API ; l'admin liste les inscrits,
  bannit et débannit, révoque les sessions.
- 2026-11-11 :
  - deux specs et deux PR : 004 (comptes) puis 004 bis (modération) ;
  - recours inclus dans la 004 : **retirer la 2FA** d'un compte et **supprimer un compte** ;
  - un compte banni ne peut plus se connecter, mais ses contenus publics **restent visibles** ;
  - l'espace admin est une **route `/admin`** chargée à la demande, protégée par un guard, avec un
    lien dans le menu du compte visible des seuls admins.

### Critères d'acceptation

- **CA1 — Rôle** :
  - un compte a le rôle `user` (par défaut) ou `admin`, stocké en base ;
  - un script (`pnpm` + confirmation explicite, utilisable contre une branche Neon jetable puis
    la prod) promeut ou rétrograde un compte par son email ;
  - aucune route de l'API ne permet de changer un rôle ;
  - toute route admin répond 401 sans session et 403 sans le rôle `admin`, vérifié côté serveur
    à chaque requête (le rôle n'est jamais lu depuis le client).
- **CA2 — Accès à l'espace** :
  - `/admin` n'est atteignable que par un admin (guard) ; un non-admin est redirigé sans fuite
    d'information ;
  - le lien « Administration » apparaît dans le menu du compte pour un admin seulement ;
  - la route est chargée à la demande (aucun impact sur le bundle initial).
- **CA3 — Liste des inscrits** : `/admin` liste les comptes, paginée et bornée, avec recherche par
  email ou nom. Chaque ligne affiche le nom, l'email, la date d'inscription, le rôle, l'état
  (actif ou banni, avec motif et échéance) et si la 2FA est active.
- **CA4 — Bannir et débannir** :
  - l'admin bannit un compte avec un motif et une durée (ou sans limite) ;
  - le bannissement révoque toutes ses sessions et bloque toute nouvelle connexion, quelle que
    soit la méthode (mot de passe, Google, lien magique), avec un message clair ;
  - ses recettes et commentaires restent visibles ;
  - débannir rétablit la connexion ;
  - un admin ne peut pas se bannir lui-même ni bannir un autre admin.
- **CA5 — Sessions** : l'admin voit le nombre de sessions actives d'un compte et peut toutes les
  révoquer ; le compte est déconnecté à sa prochaine requête.
- **CA6 — Retirer la 2FA** : l'admin retire le second facteur d'un compte (secret et codes de
  secours effacés) ; ses sessions sont révoquées ; il se reconnecte avec son seul mot de passe et
  peut réactiver la 2FA.
- **CA7 — Supprimer un compte** : l'admin supprime un compte (sauf le sien et ceux des admins) ;
  la suppression suit **la même cascade** que l'auto-suppression de la spec 003 (recettes, photos
  R2, favoris, commentaires, votes, second facteur).
- **CA8 — Confirmation et retour** : toute action destructrice (bannir, révoquer, retirer la 2FA,
  supprimer) passe par la modale de confirmation maison (spec 011) et se conclut par un toast
  (spec 009) ; la liste reflète le nouvel état.
- **CA9 — Traçabilité** : chaque action admin est journalisée côté serveur (qui, quoi, sur qui,
  quand), sans PII superflue dans les logs.
- **CA10 — Sécurité** :
  - routes Hono validées par Zod, erreurs RFC 9457 sans fuite ;
  - limite de débit sur les routes admin ;
  - CSRF par l'en-tête `Origin` comme les autres écritures ;
  - toute migration est additive, répétée sur une branche Neon jetable puis appliquée en
    production **avant** la fusion, avec l'accord de l'utilisateur.
- **CA11 — Accessibilité et rendu** : aucune violation axe, contraste AA, parcours complet au
  clavier, tableau lisible à 1280 et 375 px.

### Hors périmètre

- Modération des contenus : supprimer un commentaire ou une recette d'autrui, modifier les
  recettes de démonstration, masquer sans supprimer (spec 004 bis).
- Changement d'email d'un compte par l'admin, usurpation d'identité (« impersonate »).
- Statistiques produit (spec 005).
- Gestion des rôles par l'interface.
