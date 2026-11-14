# 013 — Groupes

## Description

### Contexte

RecetteFlix est une application publique : chaque recette appartient à son auteur et le
catalogue est commun. L'utilisateur veut que des personnes (une famille, des amis) puissent
se regrouper pour échanger des recettes entre elles et décider ensuite de les rendre publiques,
puis, plus tard, discuter en direct.

Le chantier est découpé en trois specs :

- **013 (ce document)** : créer un groupe, inviter, rejoindre, quitter, gérer les membres ;
- **014** : recettes de groupe (visibles des seuls membres, que l'auteur peut rendre publiques),
  appuyées sur la visibilité par lecteur posée par la spec 004 bis (ADR-0017) ;
- **015** : chat privé de groupe en direct, plus tard (choix d'un service temps réel, Vercel
  n'offrant pas de WebSocket ; modération ; conservation des messages).

### Décisions de l'utilisateur (2026-11-14)

- On rejoint un groupe par un **lien d'invitation** secret, que le propriétaire peut faire
  expirer et révoquer ; pas d'invitation par email.
- Deux rôles : **propriétaire** (il invite, retire des membres, renomme, supprime le groupe) et
  **membre**.
- Quand le propriétaire quitte le groupe ou supprime son compte, la propriété passe au **membre
  le plus ancien** ; le groupe disparaît quand il n'a plus aucun membre.
- **Petits groupes** : 30 membres au plus par groupe, 10 groupes au plus par utilisateur.
- Les groupes vivent sur une **page `/groupes`** (« Mes groupes ») et une page par groupe,
  chargées à la demande, avec un lien dans le menu du compte.
- Un groupe a un **nom** (obligatoire, 60 caractères au plus) et une **description** courte
  facultative ; pas d'image.

### Critères d'acceptation

- **CA1 — Créer** : une personne connectée crée un groupe (nom, description) ; elle en devient
  propriétaire et seule membre ; refus au-delà de 10 groupes.
- **CA2 — Mes groupes** : `/groupes` liste les groupes de la personne connectée (nom, nombre de
  membres, son rôle), avec un état vide et l'action « Créer un groupe » ; un visiteur est
  redirigé vers la connexion puis ramené.
- **CA3 — Page d'un groupe** : réservée à ses membres (404 pour les autres, sans révéler
  l'existence du groupe) ; elle montre le nom, la description et la liste des membres (nom
  affiché, rôle, date d'arrivée).
- **CA4 — Inviter** : le propriétaire crée un lien d'invitation (durée de validité au choix, par
  exemple 1, 7 ou 30 jours), le copie, et peut le révoquer ; un seul lien actif à la fois. Le
  jeton est imprévisible, n'est stocké qu'haché, et n'apparaît jamais dans les journaux.
- **CA5 — Rejoindre** : une personne connectée qui ouvre un lien valide voit le nom du groupe et
  confirme ; elle devient membre. Un visiteur passe par la connexion puis revient au lien. Lien
  expiré, révoqué ou inconnu : message clair, sans rien révéler du groupe. Déjà membre : aucun
  doublon. Refus si le groupe a 30 membres ou si la personne a déjà 10 groupes.
- **CA6 — Quitter et retirer** : un membre quitte le groupe ; le propriétaire retire un membre ;
  confirmation par la modale maison (spec 011) et toast (spec 009). Le propriétaire qui quitte
  transmet la propriété au plus ancien membre ; s'il était seul, le groupe est supprimé.
- **CA7 — Modifier et supprimer** : le propriétaire renomme le groupe et change sa description ;
  il le supprime après confirmation (le groupe et ses adhésions disparaissent).
- **CA8 — Compte supprimé** : la suppression d'un compte (spec 003, et par l'admin, spec 004)
  retire ses adhésions et transmet ou supprime ses groupes selon CA6.
- **CA9 — Serveur et base** :
  - routes Hono validées par Zod, erreurs RFC 9457, authentification requise, autorisation
    vérifiée par groupe à chaque requête, limite de débit (création, invitation, adhésion) ;
  - unicité (groupe, membre), un seul propriétaire par groupe, contraintes de longueur ;
  - migration **additive**, répétée sur une branche Neon jetable puis appliquée en production
    **avant** la fusion, avec l'accord de l'utilisateur.
- **CA10 — Accessibilité, rendu, poids** : aucune violation axe, contraste AA, parcours clavier,
  rendu à 1280 et 375 px ; les pages des groupes sont chargées à la demande et n'alourdissent pas
  le bundle initial (668,90 kB, avertissement à 750 kB).

### Hors périmètre

- Recettes partagées dans un groupe et passage en public (spec 014).
- Chat de groupe (spec 015).
- Invitation par email, co-gestionnaires, image de groupe, groupes publics ou découvrables.
- Modération des groupes par l'administration.
