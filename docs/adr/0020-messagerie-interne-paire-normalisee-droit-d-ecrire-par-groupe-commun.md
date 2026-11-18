# ADR-0020 — Messagerie interne : conversation par paire normalisée, droit d'écrire recalculé à chaque envoi, citation filtrée par le lecteur, conservation par tâche planifiée GitHub

- Statut : accepté (spec 015)
- Date : 2026-11-16
- Réglages validés par l'utilisateur le 2026-11-16 : 1 000 caractères, extrait 120, pages de 20
  conversations et 30 messages, relecture des non-lus toutes les 10 min (onglet visible) et au plus
  une fois par minute au retour sur l'onglet, 30 envois par minute et par IP, « 99+ », « 1 an » =
  date anniversaire, conversation vide purgée après 24 h, citation depuis le formulaire d'envoi
  seulement, suppression de ses propres messages possible en lecture seule.

## Context

La spec 015 remplace le chat de groupe en direct (abandonné : Vercel ne garde pas de connexion
ouverte, un service temps réel tiers coûterait pour peu d'usage) par une **messagerie privée
asynchrone** entre deux personnes qui partagent au moins un groupe (spec 013, ADR-0018). Un
message est un texte borné qui peut citer une recette ; la carte n'est montrée qu'à un lecteur
qui peut lire la recette (ADR-0017, ADR-0019). Quand les deux personnes ne partagent plus aucun
groupe, la conversation reste lisible mais on ne peut plus y écrire. Les messages de plus d'un an
sont effacés automatiquement ; la suppression d'un compte efface ses messages ; l'administration
n'a aucun accès aux conversations.

État du code (vérifié sur `feat/messagerie` à `3770c02`) :

- Lectures sur le driver HTTP Neon (une instruction par aller-retour, pas de transaction
  interactive) ; écritures de groupe dans `Transact` (pool WebSocket par transaction, ADR-0018).
- Adhésions : `group_members(group_id, user_id)` (clé primaire composite, index
  `group_members_user_id_idx`, ≤ 10 groupes par compte, ≤ 30 membres par groupe). L'identifiant
  de chaque membre est déjà exposé aux co-membres par `GET /api/groups/:id`.
- Toute lecture de recette passe par une portée obligatoire ; les listes prennent `ListScope`,
  les lectures par identifiant `ReadScope` ; une garde d'inventaire sur `app.routes` (spec 014)
  échoue si une route qui lit une recette n'est pas déclarée.
- `eraseAccountData` (ADR-0009) efface un compte par étapes idempotentes, pour l'utilisateur et
  pour l'admin (ADR-0016).
- Aucune tâche planifiée n'existe : ni Vercel Cron (`vercel.json`), ni `schedule:` GitHub. Le
  dépôt est privé ; l'environnement GitHub `production` porte déjà `DATABASE_URL_UNPOOLED`
  (workflows manuels `db-migrate`, `db-seed`).

## Decision

1. **Une conversation par paire de comptes, normalisée** (migration `0012`, additive) :
   `conversations(id, user_low, user_high, low_read_at, high_read_at, created_at)` avec
   `CHECK (user_low COLLATE "C" < user_high COLLATE "C")` (ordre octet, indépendant de la
   collation de la base, identique à la comparaison de chaînes ASCII en TypeScript ; exclut aussi
   la conversation avec soi-même) et un index unique `(user_low, user_high)`. L'état de lecture
   (« dernier lu ») est une colonne par participant : exactement deux participants, représentés
   par construction, sans table d'association à tenir cohérente.
   `messages(id, conversation_id, sender_id, body, recipe_id, created_at)`,
   `CHECK (char_length(body) BETWEEN 1 AND 1000)`. Les clés étrangères vers `users` et
   `conversations` sont en `ON DELETE CASCADE`.
2. **Aucune colonne dérivée** : le dernier message d'une conversation (tri de la liste, extrait)
   est lu par une jointure `LATERAL … ORDER BY created_at DESC, id DESC LIMIT 1` sur l'index
   `(conversation_id, created_at DESC, id DESC)`, dans la même instruction que la liste. Une
   suppression ou une purge ne laisse donc jamais de `last_message_at` périmé ; la liste d'une
   personne est bornée en pratique par ses co-membres (≤ 10 × 29) et ses anciennes conversations,
   et paginée par curseur.
3. **Le droit d'écrire est recalculé à chaque écriture, dans l'instruction** : ouvrir une
   conversation (`INSERT … SELECT … WHERE EXISTS (groupe commun) ON CONFLICT DO NOTHING`, puis
   relecture de la paire) et envoyer un message (`INSERT … SELECT … FROM conversations WHERE
participant AND EXISTS (groupe commun)`) portent la condition
   `EXISTS (SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id
WHERE a.user_id = $1 AND b.user_id = $2)`. **Aucune transaction interactive** : aucune règle
   ne compte ni ne lie deux instructions ; un envoi concurrent d'un départ de groupe est décidé
   par l'instantané de l'instruction, ce qui est acceptable (pas d'invariant de base à
   protéger). La « lecture seule » est ce même prédicat, calculé côté serveur à chaque lecture de
   la conversation et exposé à la vue (`canWrite`).
4. **Aucune existence révélée** : un destinataire inconnu, soi-même ou sans groupe commun donne
   la même réponse (422 `RECIPIENT_UNAVAILABLE`) ; une conversation inconnue, d'autrui ou un
   identifiant mal formé donne la même 404. Le destinataire est désigné par l'identifiant de
   membre déjà visible dans le détail d'un groupe partagé : aucun annuaire n'est créé.
5. **Citation filtrée par le lecteur, au moment de la lecture** : `messages.recipe_id` est un
   identifiant **sans clé étrangère** (une recette supprimée laisse une mention neutre au lieu de
   faire disparaître la citation). Les cartes d'une page sont résolues en une lecture groupée par
   un nouveau port de liste `RecipeStore.listVisibleAmong(ids, scope: ListScope)` avec
   `listScopeOf(lecteur)` : le prédicat unique d'ADR-0017/0019 s'applique tel quel, l'admin y est
   un membre comme les autres (aucun accès privilégié aux conversations). Une citation illisible
   sort sous la forme `{ kind: 'unavailable' }`, sans identifiant, titre ni photo. À l'envoi,
   seule une recette lisible par l'expéditeur (même portée) peut être citée.
6. **Conservation : tâche planifiée GitHub Actions**, quotidienne, sur la branche par défaut,
   dans l'environnement `production` existant (`DATABASE_URL_UNPOOLED`, aucun nouveau secret) :
   un script appelle `MessageStore.purge` (messages de plus d'un an civil, puis conversations
   restées sans message depuis plus d'un jour). Idempotente, rejouable à la main
   (`workflow_dispatch`), un échec rend le job rouge (notification GitHub du propriétaire).
7. **Effacement du compte** : `eraseAccountData` gagne une étape `messages.eraseParticipant(u)`
   (conversations du compte et tous leurs messages, des deux participants) ; la cascade
   `users → conversations → messages` reste la défense en profondeur.
8. **Non-lus par relecture sobre**, sans temps réel : `GET /api/messages/unread` rend un compte
   plafonné (`LIMIT 100`, « 99+ »), relu à l'ouverture de l'app, au retour sur l'onglet (au plus
   une fois par minute) et toutes les 10 minutes tant que l'onglet est visible ; la lecture d'une
   conversation renvoie le nouveau compte.

## Consequences

- Une conversation ne peut exister qu'entre deux comptes distincts, une seule fois ; l'état de
  lecture ne peut pas viser un tiers. Le contenu d'un message reste un texte en clair en base :
  l'administration de l'application n'y a aucun accès par l'interface ni l'API, mais l'exploitant
  qui détient l'accès à la base le peut (à dire honnêtement dans la politique de confidentialité).
- Une conversation entre deux personnes qui ne partagent plus de groupe reste lisible des deux ;
  elle redevient inscriptible dès qu'elles partagent de nouveau un groupe.
- La suppression d'un compte efface aussi les messages que l'autre participant lui avait
  envoyés (la conversation disparaît pour les deux) : décision de l'utilisateur du 2026-11-16,
  préférée à la conservation de ses messages sous « Compte supprimé ».
- La politique de confidentialité (spec 015, CA11) déclare ces règles ; elle est générée depuis
  les constantes du code pour ne pas diverger.
- La tâche planifiée ne s'exécute qu'après fusion (un `schedule:` ne tourne que sur la branche
  par défaut) ; GitHub peut la retarder en cas de charge : un message peut survivre quelques
  heures au-delà d'un an. Un dépôt public désactiverait la tâche après 60 jours sans activité :
  ce dépôt est privé (vérifié le 2026-11-16), à revoir s'il devient public.
- Coût de la relecture : par personne connectée, `6 × h` invocations Vercel par jour (`h` =
  heures d'onglet visible), chacune lisant la session et le compte ; une relecture toutes les
  10 minutes laisse le calcul Neon se mettre en veille entre deux relectures si le délai de mise
  en veille du projet est plus court (5 minutes par défaut, à vérifier dans la console Neon).
- La garde d'inventaire des lectures de recettes s'étend aux routes de messagerie qui lisent une
  recette ; un futur affichage de citation hors de ces routes doit passer par
  `listVisibleAmong`.
- **Retour arrière** : migration additive (deux tables nouvelles), l'ancien code les ignore ;
  replier le code est sûr (la messagerie disparaît, les données restent et sont purgées par la
  tâche si elle reste active, sinon à supprimer par une migration dédiée, destructive). Désactiver
  la tâche : désactiver le workflow dans GitHub.

## Alternatives considered

- **Table de participants** (`conversation_participants(conversation_id, user_id, last_read_at)`) :
  requêtes symétriques, mais deux participants exactement ne sont plus garantis par la base et
  l'unicité d'une paire demande quand même les colonnes `user_low` / `user_high`. Création en
  trois écritures (conversation + deux participants) : transaction interactive nécessaire. Rejeté.
- **Colonne `last_message_at` dénormalisée** : tri indexable, mais trois chemins à maintenir
  (envoi, suppression du dernier message, purge) et une valeur périmée au moindre oubli. Rejeté au
  profit de la jointure `LATERAL` sur un ensemble borné.
- **Clé étrangère `recipe_id → recipes ON DELETE SET NULL`** : la citation d'une recette supprimée
  disparaîtrait au lieu d'afficher « recette indisponible » (CA4). Rejeté.
- **Résolution des citations dans le store des messages** (jointure sur `recipes` avec
  `recipeVisibleTo`) : une instruction de moins, mais une seconde traduction de la règle de
  lecture côté mémoire. Rejeté au profit du port de recettes, déjà soumis à la matrice.
- **Vercel Cron vers une route protégée par `CRON_SECRET`** : un nouveau secret à poser par
  l'utilisateur, une route publique de plus (surface d'attaque, garde d'inventaire, journal de
  chemin), une fréquence limitée à une fois par jour sur l'offre Hobby. Rejeté.
- **Purge paresseuse à la lecture** : une conversation que personne ne rouvre n'est jamais
  effacée ; contraire à « effacés automatiquement ». Rejeté.
- **Temps réel** (WebSocket, SSE, service tiers) : abandonné par l'utilisateur (spec 015,
  Contexte).
- **Compte des non-lus non plafonné** : coût proportionnel au retard de lecture. Rejeté au profit
  d'un plafond à 99.
