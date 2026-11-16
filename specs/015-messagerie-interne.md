# 015 — Messagerie interne

## Description

### Contexte

Les specs 013 et 014 ont créé les groupes (famille, amis) et le partage de recettes entre leurs
membres. Le découpage initial prévoyait une spec 015 de **chat de groupe en direct** ; l'utilisateur
l'a abandonnée le 2026-11-16 (Vercel ne garde pas de connexion ouverte, un service temps réel tiers
ajoutait coût et dépendance pour peu d'usage) au profit d'une **messagerie interne** : des messages
privés, sans temps réel, entre personnes qui partagent un groupe.

### Décisions de l'utilisateur (2026-11-16)

- **Pas de chat en direct** : une messagerie asynchrone, relue à l'ouverture et de temps en temps.
- **Entre co-membres seulement** : on écrit en privé à une personne avec qui on partage au moins
  un groupe ; aucun contact avec un inconnu.
- **Contenu** : du texte simple ; un message peut citer une recette que le destinataire peut lire
  (carte cliquable vers la fiche).
- **Alerte** : une **pastille** de messages non lus dans le menu, relue à l'ouverture de l'app et de
  temps en temps ; pas d'email.
- **Conservation** : **1 an** ; les messages plus anciens sont effacés automatiquement, et la
  politique de confidentialité le déclare.
- **Plus aucun groupe en commun** : la conversation reste lisible en **lecture seule** ; on ne peut
  plus y écrire.
- **Modération** : chacun peut supprimer ses propres messages ; pas d'accès de l'administration aux
  conversations privées.

### Critères d'acceptation

- **CA1 — Écrire** : depuis la page d'un groupe (liste des membres) ou depuis une conversation, une
  personne connectée écrit à un co-membre ; le serveur refuse un destinataire avec qui elle ne
  partage aucun groupe, et un message vide ou trop long (bornes à fixer au plan, ordre de 1 000
  caractères), sans révéler si la personne existe.
- **CA2 — Mes messages** : une page « Messages » liste les conversations de la personne connectée,
  la plus récente en tête (nom du correspondant, début du dernier message, date, non lu), avec un
  état vide ; un visiteur est redirigé vers la connexion puis ramené.
- **CA3 — Conversation** : une page par conversation, réservée à ses deux participants (404 pour
  les autres, sans révéler son existence), affiche les messages du plus ancien au plus récent,
  paginés, et un champ d'envoi ; ouverte, elle marque les messages reçus comme lus.
- **CA4 — Citer une recette** : un message peut citer une recette ; la carte n'est montrée au
  destinataire que s'il peut lire la recette (règles de visibilité des specs 004 bis et 014),
  sinon une mention neutre (« recette indisponible ») sans titre ni photo.
- **CA5 — Non lus** : le menu affiche le nombre de messages non lus, relu à l'ouverture de l'app, au
  retour sur l'onglet et périodiquement (fréquence à fixer au plan, sobre) ; il s'actualise à la
  lecture.
- **CA6 — Lecture seule** : quand les deux personnes ne partagent plus aucun groupe, la
  conversation reste lisible mais le champ d'envoi est remplacé par une explication ; le serveur
  refuse l'envoi.
- **CA7 — Supprimer** : chacun supprime un de ses messages (confirmation, modale maison spec 011,
  toast spec 009) ; il disparaît pour les deux.
- **CA8 — Conservation et comptes** : les messages de plus d'un an sont effacés par une tâche
  planifiée ; la suppression d'un compte (spec 003, et par l'administration, spec 004) efface ses
  messages ; la politique de confidentialité mentionne la messagerie et sa durée.
- **CA9 — Serveur et base** : routes Hono validées par Zod, erreurs RFC 9457, authentification
  requise, autorisation vérifiée à chaque requête, limite de débit sur l'envoi ; pas de N+1 sur la
  liste des conversations ; migration **additive**, répétée sur une branche Neon jetable puis
  appliquée en production **avant** la fusion, avec l'accord de l'utilisateur.
- **CA10 — Accessibilité, rendu, poids** : aucune violation axe, contraste AA, parcours clavier,
  rendu à 1280 et 375 px ; les pages de messagerie sont chargées à la demande et le bundle initial
  (602,49 kB, avertissement à 750 kB) n'augmente que du strict nécessaire (pastille).

### Hors périmètre

- Chat en direct, indicateur « en train d'écrire », accusés de lecture visibles par l'autre.
- Conversations de groupe à plusieurs, fil par groupe.
- Photos ou pièces jointes, emojis riches, modification d'un message envoyé.
- Notifications par email ou push.
- Blocage ou signalement d'un correspondant, accès de l'administration aux messages.
