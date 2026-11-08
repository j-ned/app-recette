# ADR-0007 — Ré-authentification des actions sensibles

- Statut : proposé (spec 003) — règle à valider par l'utilisateur
- Date : 2026-11-07

## Context

La spec 003 ouvre des actions qui, exécutées depuis une session volée (poste partagé, cookie
exfiltré), permettent de prendre ou de détruire un compte : changer ou définir le mot de passe,
changer l'email, activer/désactiver la 2FA, délier une méthode de connexion, supprimer le compte.
Les comptes RecetteFlix n'ont pas tous un mot de passe : un compte ouvert par lien magique n'a
aucune ligne `account`, un compte Google n'a qu'une ligne `google`.

Vérifié sur better-auth 1.7.18 :

- `change-password`, `two-factor/enable|disable|generate-backup-codes` exigent le mot de passe
  actuel (sauf `allowPasswordless` pour la 2FA) ;
- `delete-user` accepte le mot de passe, sinon exige une session « fraîche » ;
- `unlink-account` et `list-sessions` exigent une session fraîche ;
- « fraîche » = `now − session.createdAt < session.freshAge` (défaut 86 400 s) ;
- `set-password` n'a **pas** de route HTTP (`serverOnly`) et ne contrôle pas la fraîcheur ;
- `change-email` avec `sendChangeEmailConfirmation` envoie d'abord un lien à l'**ancienne**
  adresse, qui seul déclenche la vérification de la nouvelle ;
- aucun endpoint sensible n'accepte un code TOTP comme preuve ;
- la suppression par lien email exige d'ouvrir le lien dans le navigateur de la session, et
  l'email part systématiquement dès que l'option est configurée.

## Decision

1. **Compte avec mot de passe** : la preuve est le mot de passe actuel, là où Better Auth
   l'accepte (changement de mot de passe, 2FA, suppression).
2. **Compte sans mot de passe** : la preuve est une **session fraîche**, `session.freshAge = 600`
   (10 minutes), obtenue en se reconnectant par lien magique ou Google depuis l'espace personnel
   (`ReauthPanel`). S'applique à la suppression (contrôle natif) et à la définition du mot de
   passe (route maison `POST /api/me/password`, qui contrôle la fraîcheur avant
   `auth.api.setPassword` et répond 403 `REAUTH_REQUIRED`).
3. **Délier une méthode** : session fraîche pour tous (contrôle natif de Better Auth).
4. **Double authentification** : réservée aux comptes à mot de passe (`allowPasswordless: false`) ;
   l'activer, la désactiver ou regénérer les codes exige le mot de passe.
5. **Changement d'email** : confirmé par un lien envoyé à l'ancienne adresse, puis par la
   vérification de la nouvelle ; aucune autre preuve.
6. **Sans preuve supplémentaire** (actions défensives ou bornées) : modifier son nom, révoquer
   une ou toutes ses autres sessions, lier Google (Better Auth refuse une adresse Google
   différente de celle du compte).
7. Le front ne calcule pas la fraîcheur : il tente l'action et, sur `SESSION_NOT_FRESH`,
   `SESSION_EXPIRED` ou `REAUTH_REQUIRED`, affiche le panneau de ré-authentification.

## Consequences

- Une seule règle lisible : « votre mot de passe, ou reconnectez-vous ».
- `freshAge` est global : `list-sessions` de Better Auth deviendrait inutilisable au-delà de
  10 minutes — d'où la route maison `GET /api/me/sessions` (qui n'en dépend pas).
- Un compte à mot de passe qui veut délier Google doit aussi s'être connecté depuis moins de
  10 minutes (règle native, non contournée).
- Se reconnecter par lien magique depuis l'espace remplace le cookie : l'ancienne session reste
  listée jusqu'à expiration ou révocation.
- La valeur de 10 minutes parie qu'un aller-retour par la boîte mail tient dans la fenêtre ; à
  revoir si les retours utilisateurs disent le contraire.

## Alternatives considered

- **Code TOTP comme preuve** : rejeté — n'existe que pour les comptes 2FA et aucun endpoint
  sensible ne l'accepte ; il faudrait réécrire leurs gardes.
- **Lien de confirmation par email pour la suppression** (`sendDeleteAccountVerification`) :
  rejeté — le lien ne fonctionne que dans le navigateur de la session et l'email part même
  quand le mot de passe a été fourni.
- **Session fraîche pour tout le monde** : rejeté — imposerait une reconnexion aux comptes à mot
  de passe pour chaque action, alors que le mot de passe est une preuve plus forte et immédiate.
- **Garder `freshAge` à 24 h** : rejeté — « connecté aujourd'hui » n'est pas une ré-authentification.
