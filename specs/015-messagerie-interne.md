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

**2026-11-16, après le plan technique** (réponses aux questions ouvertes du plan) :

- **Politique de confidentialité complète, maintenant** : une page `/confidentialite`, chargée à la
  demande et liée depuis le pied de page, décrit **tous** les traitements réels de l'application,
  inventoriés depuis le code et la configuration ; les informations que seul l'utilisateur détient
  (responsable de traitement, contact…) sont des valeurs qu'il fournit, jamais inventées (CA11).
- **Compte supprimé** : la conversation disparaît pour les deux participants, messages de l'autre
  compris.
- **Citer une recette** : seulement depuis le formulaire d'envoi (aucun bouton sur la fiche).
- **Réglages validés** : 1 000 caractères par message ; extrait de 120 ; pages de 20
  conversations et 30 messages ; pastille relue toutes les 10 min onglet visible et au plus une
  fois par minute au retour sur l'onglet ; 30 envois par minute et par IP ; « 99+ » ; « 1 an » =
  date anniversaire ; conversation vide purgée après 24 h ; suppression de ses propres messages
  possible en lecture seule ; rubrique « Messages » aussi dans l'espace compte.
- 2026-11-17, après la revue de code :
  - la messagerie est livrée **avant** la page `/confidentialite` (tranche 1, toujours en attente
    des informations de l'utilisateur), avec une **mention d'information** sur la page « Messages »
    (CA12) ; la page complète, section « Messagerie interne » comprise, suivra ;
  - l'écart de bundle initial au-delà de la tolérance du § 6 est **accepté** : 605,82 kB contre
    602,55 kB sur `main` (+3,27 kB pour une tolérance de 3 kB), dû au menu compact à 1280 px ;
  - les erreurs de base journalisées ne contiennent plus les paramètres des requêtes (correctif de
    revue, point 2).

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
  messages, et les conversations disparaissent pour les deux participants ; la politique de
  confidentialité (CA11) mentionne la messagerie et sa durée.
- **CA9 — Serveur et base** : routes Hono validées par Zod, erreurs RFC 9457, authentification
  requise, autorisation vérifiée à chaque requête, limite de débit sur l'envoi ; pas de N+1 sur la
  liste des conversations ; migration **additive**, répétée sur une branche Neon jetable puis
  appliquée en production **avant** la fusion, avec l'accord de l'utilisateur.
- **CA10 — Accessibilité, rendu, poids** : aucune violation axe, contraste AA, parcours clavier,
  rendu à 1280 et 375 px ; les pages de messagerie sont chargées à la demande et le bundle initial
  (602,49 kB, avertissement à 750 kB) n'augmente que du strict nécessaire (pastille).
- **CA11 — Politique de confidentialité** : une page `/confidentialite`, chargée à la demande et
  liée depuis le pied de page (à la place du texte simple actuel), décrit chaque traitement réel de
  l'application tel qu'il ressort du code et de la configuration (données, finalité, destinataires,
  sous-traitants et régions connues, durée de conservation, cookies et stockage du navigateur),
  les droits des personnes et la façon de les exercer ; elle précise qu'elle n'est pas un avis
  juridique ; toute information que le code ne permet pas d'établir (responsable de traitement,
  contact, éditeur, hébergeur légal…) est fournie par l'utilisateur, jamais inventée. Aucune
  violation axe, rendu à 1280 et 375 px.
- **CA12 — Mention d'information** (2026-11-17, étendue le 2026-11-18 à la conversation, où l'on
  écrit réellement) : tant que la page `/confidentialite` n'existe pas, la page « Messages » affiche,
  sous son titre, et la page d'une conversation affiche, juste au-dessus du formulaire d'envoi, une mention lisible par tous, non masquable,
  au texte exact : « Vos messages sont privés : seuls vous et votre correspondant pouvez les lire.
  Ils sont conservés un an puis effacés automatiquement, et supprimés avec votre compte.
  L’administration du site n’y a pas accès depuis l’application. Ils ne sont pas chiffrés de bout
  en bout : la personne qui exploite le site peut techniquement y accéder en base. » Pas de lien
  tant que la page n'existe pas ; la mention sera remplacée par un lien vers la section dédiée
  quand la tranche 1 sera livrée.

### Hors périmètre

- Chat en direct, indicateur « en train d'écrire », accusés de lecture visibles par l'autre.
- Conversations de groupe à plusieurs, fil par groupe.
- Photos ou pièces jointes, emojis riches, modification d'un message envoyé.
- Notifications par email ou push.
- Blocage ou signalement d'un correspondant, accès de l'administration aux messages.

## Plan technique

Décision structurante : cf. ADR-0020
(`docs/adr/0020-messagerie-interne-paire-normalisee-droit-d-ecrire-par-groupe-commun.md`, statut
« proposé »). S'appuie sur ADR-0004 (404 avant 403), ADR-0009 (`eraseAccountData`, étapes
idempotentes), ADR-0014 (`ModalDialog`, `ConfirmationFacade`), ADR-0015 (existence vérifiée par
l'écriture), ADR-0016 (suppression par l'admin), ADR-0017 / ADR-0019 (portée obligatoire,
`ListScope`, garde d'inventaire), ADR-0018 (adhésions ; ici **aucune** transaction interactive).

**Contradiction relevée dans la `## Description`** : CA8 suppose une politique de confidentialité
existante. Il n'y en a pas : le pied de page (`src/app/app.html`) affiche « Confidentialité &
Données » en texte mort (`<p class="cursor-pointer">`, ni lien ni route). Résolu par l'utilisateur
le 2026-11-16 : politique **complète** (CA11), § 11 et tranche 1.

### 1. Architecture

```
Front
  Navbar (initial) ── MessagesLink ── UnreadMessagesStore (root) ── UnreadMessagesGateway → GET /api/messages/unread
                                          ▲ accept(count) après lecture
  /messages (lazy, requireSession) ── messages.routes.ts ── MessagesGateway → HttpMessagesGateway
     ''                 ConversationsPage ── ConversationsFacade ── ConversationList
     'ecrire/:memberId' NewConversationPage ── NewConversationFacade ── open(memberId) → /messages/:id
     ':id'              ConversationPage ── ConversationFacade ── MessageThread · MessageItem · CitedRecipe
                                                               └─ MessageComposer ── RecipePickerDialog (RecipeService.recipes)
  /groupes/:id ── GroupMembers : lien « Écrire » → /messages/ecrire/:memberId (aucune dépendance au chunk messages)
  /confidentialite (lazy) ── PrivacyPage ; pied de page du shell : lien

API Hono  app.route('/api', messageRoutes(deps))
  POST /conversations · GET /conversations · GET|POST /conversations/:id/messages
  DELETE /conversations/:id/messages/:messageId · PUT /conversations/:id/read · GET /messages/unread
     │ règles pures (message-rules.ts) · vues (message-view.ts)
     ▼
MessageStore ── mémoire (CoMembership du store de groupes) │ Drizzle : driver HTTP, une instruction par écriture
RecipeStore.listVisibleAmong(ids, ListScope) ── cartes citées (prédicat unique ADR-0017/0019)
     ▼
conversations · messages (0012, additive)
eraseAccountData ── messages.eraseParticipant(userId)
GitHub Actions (planifié, quotidien) ── scripts/purge-expired-messages.mts ── MessageStore.purge
```

- **Serveur** : sous-routeur `messageRoutes(deps)` (`server/messages/message-routes.ts`) monté sur
  `/api` (précédent `groupRoutes`). Chaîne : débit → `signedIn` → `validate(param|query|json)` →
  store → vue. Les handlers traduisent des issues typées (`assertNever` par `switch` exhaustif).
- **Autorisation, une seule règle** : « partagent au moins un groupe » =
  `EXISTS (SELECT 1 FROM group_members a JOIN group_members b ON a.group_id = b.group_id WHERE
a.user_id = $1 AND b.user_id = $2)` (clé primaire `(group_id, user_id)` et
  `group_members_user_id_idx` : au plus 10 lignes de chaque côté). Évaluée **dans l'instruction**
  qui ouvre une conversation et dans celle qui insère un message ; calculée à chaque lecture d'une
  conversation pour exposer `canWrite`. Traduction mémoire unique : `CoMembership.shareGroup(a, b)`
  exposé par le store mémoire des groupes (précédent `GroupDirectory`). Lecture et suppression :
  réservées aux deux participants (`user_low = $u OR user_high = $u`), 404 identique sinon.
- **Pas de transaction** (point 7 du brief, tranché) : ouvrir = `INSERT … SELECT … WHERE EXISTS
(groupe commun) ON CONFLICT (user_low, user_high) DO NOTHING` puis relecture de la paire
  (idempotent : deux ouvertures simultanées convergent sur la même ligne) ; envoyer, supprimer,
  marquer lu = **une** instruction chacune. Aucune règle ne compte ni ne lie deux instructions
  (contrairement aux quotas d'ADR-0018) ; un envoi concurrent du départ du dernier groupe commun
  est tranché par l'instantané de l'instruction, sans invariant de base à protéger. Aucun
  `Transact`, aucune poignée de main WebSocket.
- **Citations** : stockage de l'identifiant seul (`messages.recipe_id`, sans clé étrangère, cf.
  ADR-0020) ; à la lecture d'une page, la route collecte les identifiants cités, appelle
  `RecipeStore.listVisibleAmong(ids, listScopeOf(lecteur))` (une requête par page, aucun N+1) et
  la vue rend `{ kind: 'recipe', recipeId }` (carte, recette jointe dans `recipes`) ou
  `{ kind: 'unavailable' }` (sans identifiant, titre ni photo). L'admin est lu en `moderator` :
  aucun accès privilégié (« pas d'accès de l'administration aux conversations privées »).
- **Non-lus** : compte plafonné (`LIMIT 100` dans une sous-requête, « 99+ »), relu par un store
  racine au démarrage de la session, au retour sur l'onglet (au plus une fois par 60 s) et toutes
  les 10 min onglet visible ; `PUT …/read` renvoie le nouveau compte (aucune relecture de plus).
- **Conservation** : tâche planifiée GitHub Actions quotidienne (environnement `production`
  existant, secret `DATABASE_URL_UNPOOLED` déjà posé par l'utilisateur : **aucun nouveau secret**),
  qui exécute `scripts/purge-expired-messages.mts` → `runRetention({ store, clock })`. Rejetés
  (ADR-0020) : Vercel Cron (nouveau secret `CRON_SECRET` à poser, route publique de plus, Hobby
  limité à un passage par jour), purge paresseuse (une conversation jamais rouverte ne serait
  jamais effacée).
- **Front** : tout est lazy sauf `MessagesLink` + `UnreadMessagesStore` + son gateway minimal et
  leur schéma (`unread-messages.model.ts`, fichier séparé pour qu'aucun autre schéma de messagerie
  n'entre dans le bundle initial). Le lien « Écrire » des groupes est un simple `routerLink` vers
  `/messages/ecrire/:memberId` : le chunk des groupes n'importe rien de la messagerie.
- **Frontière presenter / view-model** (précédent specs 013/014, fonctions pures, pas de classe
  presenter) : `features/messages/domain/` — `toConversationRow` (extrait, « Vous : », date
  relative, libellé non lu), `toMessageRow` (expéditeur, date, citation résolue), état du fil
  `withOlderPage` / `withSent` / `withoutMessage` / `chronological`, `pickableRecipes` (recherche
  du sélecteur), `unreadBadge` (`'3'` / `'99+'`, texte lu), `messageDeletionRequest`. Les facades
  portent les `computed` d'écran ; les composants ne gardent que la glue DOM (focus, défilement,
  dialogue).
- **Décomposition** : `ConversationsPage` = `h1` + `ConversationList` (présentationnelle) +
  « Afficher plus » ; `ConversationPage` = `h1` (correspondant) + `MessageThread` (liste, « Messages
  précédents ») + `MessageItem` (bulle, date, « Supprimer ») + `CitedRecipe` (carte ou mention) +
  `MessageComposer` (formulaire) ou `ReadOnlyNotice` ; `RecipePickerDialog` ; `NewConversationPage`
  (état « impossible d'écrire ») ; `MessagesLink`. Aucun composant ne mêle dérivation et
  interaction DOM.
- **Landmarks** : le shell porte `header` (navbar), `main` et `footer` ; les nouvelles pages
  rendent une `<section aria-labelledby>` avec `h1`, sans `header` / `main` / `footer` (précédent
  `GroupPage`). `MessagesLink` vit dans le `header` existant, sans nouveau `nav`.

### 2. Fichiers à créer / modifier

Serveur :

| Fichier                                                                              | Action                | Rôle                                                                                                                                                       |
| ------------------------------------------------------------------------------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/db/schema.ts`                                                                | modifier              | `conversations`, `messages` (§ 3).                                                                                                                         |
| `server/db/migrations/0012_*.sql` + `meta/0012_snapshot.json` + `meta/_journal.json` | générer               | `pnpm db:generate`, jamais écrits à la main ; SQL relu contre le contrat § 3.                                                                              |
| `server/db/migrations.spec.ts`                                                       | modifier (qa)         | Tables, clés, cascades, `CHECK`, index, 0000 → 0012 sans perte.                                                                                            |
| `server/messages/message-store.ts`                                                   | créer                 | `ConversationIdSchema`, `MessageIdSchema`, schémas `Stored*`, issues, port `MessageStore`, `CoMembership`, `createInMemoryMessageStore(co: CoMembership)`. |
| `server/messages/message-rules.ts`                                                   | créer                 | Pur : `pairOf(a, b)` (`null` si égaux), `retentionCutoffs(nowMs)`, `clampReadMark(through, now)`.                                                          |
| `server/messages/message-view.ts`                                                    | créer                 | `toConversationSummaryView`, `toMessageView(stored, viewerId, readable)`, `toThreadPageView`, extrait (espaces repliés).                                   |
| `server/messages/message-routes.ts`                                                  | créer                 | Les 7 routes (§ 4).                                                                                                                                        |
| `server/messages/retention.ts`                                                       | créer                 | `runRetention({ store, clock })` : seuils purs → `store.purge` → rapport `{ messages, conversations }`.                                                    |
| `server/db/drizzle-message-store.ts`                                                 | créer                 | `createDrizzleMessageStore(db)` : driver HTTP, instructions du § 4.                                                                                        |
| `server/groups/group-store.ts`                                                       | modifier              | Le store mémoire expose `CoMembership` (`shareGroup`, `knownName`, registre des noms vus à la création et à l'adhésion).                                   |
| `server/groups/in-memory-recipes-and-groups.ts`                                      | modifier              | Type de retour `groups: GroupStore & CoMembership`.                                                                                                        |
| `server/store.ts`, `server/db/drizzle-store.ts`                                      | modifier              | `RecipeStore.listVisibleAmong(ids, scope: ListScope)` (mémoire : `canReadRecipe` ; Drizzle : `id IN (…) AND recipeVisibleTo(scope)`).                      |
| `server/account/account-erasure.ts`                                                  | modifier              | Port `messages: Pick<MessageStore, 'eraseParticipant'>`, étape après `groups.leaveAll`.                                                                    |
| `server/app.ts`                                                                      | modifier              | `AppDeps.messages` ; montage ; budget `message` 30/min.                                                                                                    |
| `server/compose.ts`                                                                  | modifier              | Drizzle : `createDrizzleMessageStore(db)` ; mémoire : `createInMemoryMessageStore(groups)` ; passé à `createApp` et `eraseAccountData`.                    |
| `server/testing/test-app.ts`, `server/testing/messages.ts`                           | modifier / créer (qa) | Store mémoire par défaut ; scène PGlite (auth + groupes + messages Drizzle), `openConversation`, `sendMessage`.                                            |
| `server/recipes/group-recipe-reads.spec.ts`                                          | modifier (qa)         | Garde d'inventaire : `READS_RECIPES` couvre `api/conversations/:id/messages` ; deux entrées `swept: false` renvoyant à `message-citations.spec.ts`.        |
| `server/moderation/read-scope.spec.ts`                                               | modifier (qa)         | `expectTypeOf` : `listVisibleAmong` prend `ListScope`.                                                                                                     |
| Specs (qa)                                                                           | créer                 | `server/message-store.spec.ts` (contrat), `server/messages/*.spec.ts`.                                                                                     |

Partagé :

| Fichier                                                       | Action | Rôle                                                                             |
| ------------------------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| `src/app/core/models/message.model.ts` (+ `.spec.ts`)         | créer  | Schémas et constantes § 3.                                                       |
| `src/app/core/models/unread-messages.model.ts` (+ `.spec.ts`) | créer  | `UNREAD_CAP`, `UnreadCountSchema` (seul schéma de messagerie du bundle initial). |

Front :

| Fichier                                                                                                                                                    | Action              | Rôle                                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/app.routes.ts`                                                                                                                                    | modifier            | `messages` (`canActivate: [requireSession]`, `loadChildren`) ; `confidentialite` (`loadComponent`).                                       |
| `src/app/app.config.ts`                                                                                                                                    | modifier            | `{ provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway }` (racine : consommé par le menu).                                |
| `src/app/core/time/relative-time.ts` (+ spec)                                                                                                              | déplacer (`git mv`) | Depuis `features/recipe-feedback/domain/` : second consommateur ; import de `comment-row.ts` mis à jour, sans changement de comportement. |
| `src/app/features/messages/messages.routes.ts`                                                                                                             | créer               | `''`, `'ecrire/:memberId'`, `':id'` ; fournisseur `MessagesGateway`.                                                                      |
| `src/app/features/messages/domain/messages.gateway.ts`                                                                                                     | créer               | Port `MessagesGateway` (§ 5).                                                                                                             |
| `src/app/features/messages/domain/unread-messages.gateway.ts`                                                                                              | créer               | Port `UnreadMessagesGateway.count(): Observable<UnreadCount>`.                                                                            |
| `src/app/features/messages/infra/http-messages.gateway.ts` (+ spec)                                                                                        | créer               | Zod sur chaque réponse, ids par `encodeURIComponent`.                                                                                     |
| `src/app/features/messages/infra/http-unread-messages.gateway.ts` (+ spec)                                                                                 | créer               | `GET /api/messages/unread`, Zod.                                                                                                          |
| `src/app/features/messages/domain/unread-badge.ts` (+ spec)                                                                                                | créer               | `unreadBadge(count) → { text, label } \| null`.                                                                                           |
| `src/app/features/messages/domain/conversation-row.ts` (+ spec)                                                                                            | créer               | `toConversationRow(summary, nowMs)`, `mergeConversationPages` (dédoublonnage par id).                                                     |
| `src/app/features/messages/domain/message-thread.ts` (+ spec)                                                                                              | créer               | État du fil et ses transitions pures, `chronological`, `toMessageRow`.                                                                    |
| `src/app/features/messages/domain/recipe-picker.ts` (+ spec)                                                                                               | créer               | `pickableRecipes(recipes, query, limit = 20)` (titre, insensible à la casse et aux accents, `localeCompare('fr')`).                       |
| `src/app/features/messages/domain/message-confirmations.ts` (+ spec)                                                                                       | créer               | `messageDeletionRequest(row)` (`ConfirmationRequest`, type seul).                                                                         |
| `src/app/features/messages/messages-notices.ts` (+ spec)                                                                                                   | créer               | Toasts, `messageFailureNotice(cause)` (codes § 4, puis `failureNotice`).                                                                  |
| `src/app/features/messages/unread-messages.store.ts` (+ spec)                                                                                              | créer               | `UnreadMessagesStore` (racine, § 4).                                                                                                      |
| `src/app/features/messages/conversations.facade.ts`                                                                                                        | créer               | `ConversationsFacade` (pages cumulées, précédent `GroupRecipesFacade`).                                                                   |
| `src/app/features/messages/conversation.facade.ts`                                                                                                         | créer               | `ConversationFacade` (fil, envoi, suppression, lecture).                                                                                  |
| `src/app/features/messages/new-conversation.facade.ts`                                                                                                     | créer               | `NewConversationFacade` (ouverture puis navigation).                                                                                      |
| `src/app/features/messages/ui/messages-link.ts` (+ spec)                                                                                                   | créer               | Lien du menu + pastille.                                                                                                                  |
| `src/app/features/messages/ui/conversations-page.ts` (+ spec), `ui/conversation-list.ts`                                                                   | créer               | « Messages ».                                                                                                                             |
| `src/app/features/messages/ui/conversation-page.ts` (+ spec), `ui/message-thread.ts`, `ui/message-item.ts`, `ui/cited-recipe.ts`, `ui/read-only-notice.ts` | créer               | Conversation.                                                                                                                             |
| `src/app/features/messages/ui/message-composer.ts` (+ spec)                                                                                                | créer               | Signal Forms (`form`, `[formRoot]`, `[formField]`, `validateStandardSchema`), précédent `CommentForm`.                                    |
| `src/app/features/messages/ui/recipe-picker-dialog.ts` (+ spec)                                                                                            | créer               | `dialog[appModalDialog]`, précédent `GroupPickerDialog`.                                                                                  |
| `src/app/features/messages/ui/new-conversation-page.ts` (+ spec)                                                                                           | créer               | `/messages/ecrire/:memberId`.                                                                                                             |
| `src/app/features/messages/testing/messages-http.ts`                                                                                                       | créer (qa)          | `aConversationSummary`, `aMessage`, `aThreadPage`, matchers.                                                                              |
| `src/app/components/navbar/navbar.ts`                                                                                                                      | modifier            | `<app-messages-link />` dans le bloc connecté, avant le lien du compte.                                                                   |
| `src/app/features/account/ui/account-page.ts`                                                                                                              | modifier            | Rubrique « Messages » (`/messages`) après « Mes groupes ».                                                                                |
| `src/app/features/groups/domain/group-view.ts`, `ui/group-members.ts`                                                                                      | modifier            | `MemberRow.canWrite` (`!isViewer`) ; lien « Écrire » (`aria-describedby` vers le nom).                                                    |
| `src/app/features/legal/ui/privacy-page.ts` (+ spec)                                                                                                       | créer               | `/confidentialite` : politique complète (§ 11), section « Messagerie interne » ajoutée en tranche 9.                                      |
| `src/app/features/legal/domain/privacy-policy.ts` (+ spec)                                                                                                 | créer               | Contenu structuré pur (sections, tableaux de traitements, durées, sous-traitants) et `CONTROLLER` (valeurs fournies par l'utilisateur).   |
| `src/app/app.html`, `src/app/app.ts`                                                                                                                       | modifier            | « Confidentialité & Données » devient un `routerLink` (import `RouterLink`).                                                              |
| `src/app/shared/ui/icon/icons.manifest.json` + sprite généré                                                                                               | modifier            | `chat-circle`, `chat-circle-fill` ; `pnpm icons:build`.                                                                                   |

Exploitation :

| Fichier                                    | Action | Rôle                                                                                                                                                                                                                                                                 |
| ------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/purge-expired-messages.mts`       | créer  | `DATABASE_URL` requis (refus explicite sinon), `createDatabase` + `createDrizzleMessageStore`, `runRetention`, une ligne JSON de comptes (aucun contenu), code de sortie non nul sur erreur.                                                                         |
| `.github/workflows/messages-retention.yml` | créer  | `schedule: '17 3 * * *'` + `workflow_dispatch` ; `environment: production` ; `DATABASE_URL: secrets.DATABASE_URL_UNPOOLED` ; actions épinglées par SHA (précédent `ci.yml`) ; `permissions: contents: read` ; `concurrency` sans annulation ; `timeout-minutes: 10`. |

### 3. Modèles de données

**Base (`server/db/schema.ts`)** :

```ts
export const conversations = pgTable(
  'conversations',
  {
    id: text('id').primaryKey(), // randomUUID()
    userLow: text('user_low')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    userHigh: text('user_high')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lowReadAt: timestamp('low_read_at', { withTimezone: true, precision: 3 }),
    highReadAt: timestamp('high_read_at', { withTimezone: true, precision: 3 }),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('conversations_pair_idx').on(t.userLow, t.userHigh),
    index('conversations_user_high_idx').on(t.userHigh),
    check(
      'conversations_pair_order_check',
      sql`${t.userLow} COLLATE "C" < ${t.userHigh} COLLATE "C"`,
    ),
  ],
);

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(), // randomUUID()
    conversationId: text('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: text('sender_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    recipeId: text('recipe_id'), // sans clé étrangère : voulu (ADR-0020, décision 5)
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    index('messages_thread_idx').on(
      t.conversationId,
      t.createdAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index('messages_sender_id_idx').on(t.senderId),
    index('messages_created_at_idx').on(t.createdAt),
    check('messages_body_check', sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
  ],
);
```

- **Contrat SQL attendu de `0012`** : deux `CREATE TABLE`, trois clés étrangères `ON DELETE
CASCADE`, un index unique, quatre index simples, deux `CHECK` (dont `COLLATE "C"` conservé tel
  quel par drizzle-kit — à vérifier dans le SQL généré). **Aucun** `ALTER` ni `DROP` sur une table
  existante. Expand pur : l'ancien code ignore les tables.
- **Paire** : `user_low` / `user_high` = les deux comptes triés par ordre de code (`pairOf`, `<` sur
  des chaînes). Les identifiants Better Auth sont ASCII : l'ordre TypeScript et l'ordre `"C"` de la
  base coïncident ; un identifiant non ASCII ferait refuser la ligne par le `CHECK` (bruyant, pas
  silencieux). La conversation avec soi-même est non représentable (`<` strict).
- **Index** : `messages_thread_idx` sert la page du fil, le dernier message (`LATERAL … LIMIT 1`),
  le non-lu par conversation (`created_at > read_at`) ; `conversations_pair_idx` (préfixe
  `user_low`) et `conversations_user_high_idx` servent « mes conversations » (`BitmapOr`) ;
  `messages_sender_id_idx` évite un balayage à la cascade d'une suppression de compte ;
  `messages_created_at_idx` sert la purge. Horodatages en précision 3, écrits par la `Clock`.
- **Cascade** : supprimer un compte supprime ses conversations (des deux côtés) et tous leurs
  messages ; `messages.sender_id` en cascade est redondant par construction (l'expéditeur est
  toujours participant), gardé comme défense en profondeur.

**Schémas partagés** (`src/app/core/models/message.model.ts`, `.readonly()` sur les sorties) :

- `MESSAGE_BODY_MAX = 1000`, `MESSAGE_EXCERPT_MAX = 120`, `CONVERSATION_PAGE_DEFAULT = 20`,
  `THREAD_PAGE_DEFAULT = 30`, `PAGE_MAX = 50`.
- `MessageBodySchema` : `trim`, `min(1, 'Écrivez votre message.')`, `max(1000, 'Le message ne doit
pas dépasser 1 000 caractères.')`, refus de `\u0000` (précédent `CommentBodySchema` ; retours à la
  ligne admis). `max` compte en unités UTF-16, `char_length` en points de code : l'API n'accepte
  jamais ce que la base refuse.
- `SendMessageSchema = z.object({ body: MessageBodySchema, recipeId: z.string().min(1).max(128).nullable().default(null) }).readonly()`.
- `OpenConversationSchema = z.object({ recipientId: z.string().min(1).max(128) })` ;
  `ConversationRefSchema = { id: z.uuid() }`.
- `CitationSchema = z.discriminatedUnion('kind', [{ kind: 'recipe', recipeId: z.string() }, { kind:
'unavailable' }]).nullable()` — l'identifiant n'existe que dans la variante lisible (contrainte
  structurelle encodée dans le type).
- `MessageSchema = { id: z.uuid(), body, sentAt: z.iso.datetime(), fromViewer: boolean, citation }`.
- `ConversationHeaderSchema = { id: z.uuid(), correspondentName: z.string(), canWrite: boolean }`.
- `ThreadPageSchema = { conversation: ConversationHeaderSchema, items: array(MessageSchema).max(50)
(du plus récent au plus ancien), recipes: array(RecipeSchema) (distinctes, lisibles par le
lecteur), nextCursor: string | null }`.
- `SentMessageSchema = { item: MessageSchema, recipes: array(RecipeSchema).max(1) }`.
- `ConversationSummarySchema = { id, correspondentName, lastMessage: { excerpt: string.max(120),
sentAt, fromViewer }, unread: boolean }` ; `ConversationListPageSchema = { items, nextCursor }`.
- `ConversationListQuerySchema`, `ThreadQuerySchema` : `{ cursor?: string 1..200, limit: coerce int
1..50 }`, défauts 20 et 30 (calque de `CommentPageQuerySchema`).
- `MarkReadSchema = z.object({ through: z.iso.datetime() })`.
- `unread-messages.model.ts` : `UNREAD_CAP = 99`, `UnreadCountSchema = { count: int 0..99, more:
boolean }` (`more` : au moins 100 non lus).

**Serveur** (`server/messages/message-store.ts`) :

- `ConversationIdSchema = z.uuid().brand<'ConversationId'>()`, `MessageIdSchema` idem : un
  paramètre qui ne les satisfait pas vaut 404 (même réponse qu'un inconnu).
- `StoredMessage = { id, conversationId, senderId: UserId, body, recipeId: string | null, createdAt }` ;
  `StoredConversationHeader = { id, correspondent: { id: UserId; name }, canWrite }` ;
  `StoredConversationSummary = { id, correspondent, lastMessage: { excerpt, sentAt, senderId },
unread }` (extrait : `left(body, 120)` en SQL, mêmes 120 points de code en mémoire).
- `CoMembership` (mémoire seulement) : `shareGroup(a: UserId, b: UserId): boolean`,
  `knownName(id: UserId): string | null`.
- Port :

```ts
interface MessageStore {
  /** Retrouve ou crée la conversation de la paire ; créer exige un groupe commun. */
  open(viewer: UserId, recipient: UserId, at: Date): Promise<OpenOutcome>;
  /** `null` : conversation inconnue ou dont `viewer` n'est pas participant. */
  header(id: ConversationId, viewer: UserId): Promise<StoredConversationHeader | null>;
  /** Du plus récent au plus ancien ; page vide pour un non-participant. */
  page(
    id: ConversationId,
    viewer: UserId,
    request: KeysetPageRequest,
  ): Promise<KeysetPage<StoredMessage>>;
  /** Par dernier message décroissant puis id décroissant ; une conversation sans message n'apparaît pas. */
  list(viewer: UserId, request: KeysetPageRequest): Promise<KeysetPage<StoredConversationSummary>>;
  /** `null` : non-participant, ou plus aucun groupe commun — rien n'est écrit. */
  send(
    id: ConversationId,
    sender: UserId,
    input: SendMessageInput,
    at: Date,
  ): Promise<StoredMessage | null>;
  remove(id: ConversationId, messageId: MessageId, actor: UserId): Promise<MessageRemovalOutcome>;
  /** Avance seulement (jamais en arrière) ; `false` pour un non-participant. */
  markRead(id: ConversationId, viewer: UserId, through: Date): Promise<boolean>;
  unreadCount(viewer: UserId): Promise<UnreadCount>;
  /** Idempotent : conversations du compte et tous leurs messages. */
  eraseParticipant(userId: UserId): Promise<void>;
  purge(cutoffs: RetentionCutoffs): Promise<PurgeReport>;
}
```

- Issues : `OpenOutcome = { kind: 'opened'; id: ConversationId } | { kind: 'unavailable' }` ;
  `MessageRemovalOutcome = { kind: 'removed' | 'not-found' | 'not-author' }` ;
  `PurgeReport = { messages: number; conversations: number }`.
- `open` : `pairOf(viewer, recipient) === null` → `unavailable` ; conversation existante →
  `opened` (le lecteur en est participant par construction, groupe commun ou non) ; sinon
  insertion conditionnée au groupe commun → `opened` ou `unavailable`. Un identifiant inconnu n'a
  aucune adhésion : `unavailable`, sans erreur de clé étrangère (rien n'est inséré).
- **Non-lu** : message du correspondant dont `created_at > read_at` du lecteur (`NULL` = jamais
  lu). `unreadCount` : `SELECT count(*) FROM (… LIMIT 100)` → `{ count: min(n, 99), more: n >= 100 }`.
- **Règles pures** (`message-rules.ts`, carve-out unitaire) :
  - `pairOf(a, b)` → `{ low, high } | null` ;
  - `retentionCutoffs(nowMs)` → `{ messagesBefore: même instant un an civil plus tôt (UTC,
setUTCFullYear ; le 29 février donne le 1ᵉʳ mars de l'année précédente), emptyConversationsBefore:
nowMs − 86 400 000 }` ;
  - `clampReadMark(through, now)` → `min(through, now)` (une marque future ne masque pas les
    messages à venir).
- **Calibrations** (paris explicites, § 10) : 1 000 caractères ; extrait de 120 ; pages de 20
  conversations et 30 messages (max 50) ; « 1 an » = année civile ; conversation vide purgée après
  24 h.

**Immutabilité** : types `readonly` / `ReadonlyArray`, sorties Zod `.readonly()` ; état du fil
transformé par nouvelles valeurs (`withSent`, `withOlderPage`, `withoutMessage`) ; facades et store
exposés en `Signal<T>` (`computed` / `.asReadonly()`), jamais `WritableSignal`.

### 4. API, réactivité et comportements

Toutes les lectures : `cache-control: no-store`. Erreurs RFC 9457 (`problem()`).

| Route                                               | Débit            | Réponses                                                                                                                         |
| --------------------------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/conversations`                           | `message` 30/min | 200 `ConversationRef` ; 400 ; 401 ; 422 `RECIPIENT_UNAVAILABLE` (inconnu, soi-même, sans groupe commun : corps identique) ; 429. |
| `GET /api/conversations`                            | —                | 200 `ConversationListPage` ; 400 (`INVALID_CURSOR`) ; 401.                                                                       |
| `GET /api/conversations/:id/messages`               | —                | 200 `ThreadPage` ; 400 ; 401 ; 404 (inconnue, non-participant, id non UUID).                                                     |
| `POST /api/conversations/:id/messages`              | `message`        | 201 `SentMessage` ; 400 ; 401 ; 404 ; 409 `CONVERSATION_READ_ONLY` ; 422 `RECIPE_UNAVAILABLE` ; 429.                             |
| `DELETE /api/conversations/:id/messages/:messageId` | `write`          | 204 ; 401 ; 403 `MESSAGE_AUTHOR_ONLY` ; 404 ; 429.                                                                               |
| `PUT /api/conversations/:id/read`                   | `write`          | 200 `UnreadCount` ; 400 ; 401 ; 404 ; 429.                                                                                       |
| `GET /api/messages/unread`                          | —                | 200 `UnreadCount` ; 401.                                                                                                         |

- **Désignation du destinataire** (point 2) : `recipientId` = `GroupMember.id`, déjà exposé aux
  seuls co-membres par `GET /api/groups/:id`. Aucun annuaire, aucune recherche de compte : un
  identifiant n'est obtenu que d'un groupe partagé. Le 422 identique et le débit `message` bornent
  le sondage.
- **Envoi** : `header(id, viewer)` → `null` : 404 ; `canWrite` faux : 409 ; `recipeId` non nul et
  absent de `listVisibleAmong([recipeId], listScopeOf(viewer))` : 422 ; puis `send` (conditions
  relues dans l'instruction) → `null` : 409 (le dernier groupe commun a disparu entre-temps).
  Réponse : le message en vue, la recette citée jointe.
- **Fil** : `header` → 404 ; `page` ; `listVisibleAmong(ids cités distincts, listScopeOf(viewer))` ;
  `toThreadPageView`. Trois requêtes au plus par page, quel que soit le nombre de citations.
- **Lecture** : `markRead(id, viewer, clampReadMark(through, now))` → `false` : 404 ; puis
  `unreadCount(viewer)` rendu (la pastille se met à jour sans relecture).
- **Suppression** : participant + expéditeur → 204 ; participant non expéditeur → 403 ;
  sinon 404. Permise aussi en lecture seule (retirer ses propres propos reste un droit).
- **Débit** : `message` 30/min **par IP**, partagé par l'ouverture et l'envoi (deux seaux
  doubleraient le sondage d'identifiants, précédent `recipe-visibility`).
- **Journaux** : aucun événement d'audit ; aucun contenu de message dans un chemin, une chaîne de
  requête ou un journal applicatif ; le script de purge n'écrit que des comptes.
- **Inventaire des lectures de recettes** (spec 014, § 4, étendu) : ligne 14 —
  `GET` et `POST /api/conversations/:id/messages`, `listVisibleAmong`, **liste** (`listScopeOf`),
  balayées par `message-citations.spec.ts`.
- **Conservation** : `runRetention` lit `clock.now()`, calcule `retentionCutoffs`, appelle
  `purge` : `DELETE FROM messages WHERE created_at < $messagesBefore`, puis `DELETE FROM
conversations c WHERE c.created_at < $emptyBefore AND NOT EXISTS (SELECT 1 FROM messages m WHERE
m.conversation_id = c.id)`. Deux instructions idempotentes : une panne entre elles est rattrapée
  au passage suivant.

**Front — réactivité et comportements** (signals d'abord ; gateways en `Observable`, `rxResource`

- `firstValueFrom`, précédent `GroupRecipesFacade`) :

* `UnreadMessagesStore` (`providedIn: 'root'`) : `count = signal<UnreadCount | null>(null)`
  exposé en lecture seule, `badge = computed(unreadBadge)`. Un `effect` sur
  `SessionStore.isAuthenticated()` : connecté → `refresh()` et intervalle de 600 000 ms
  (`setInterval`, effacé au `DestroyRef` et à la déconnexion) qui ne relit que si
  `document.visibilityState === 'visible'` ; déconnecté → `null`, intervalle arrêté. Écouteur
  `visibilitychange` : retour visible et dernière tentative il y a ≥ 60 000 ms (`Clock`) →
  `refresh()`. `refresh()` exclusif ; en échec, **décision** : la valeur précédente est gardée,
  sans toast (lecture de fond ; la suivante la rattrape ; un 401 passe déjà par
  `sessionExpiredInterceptor`). `accept(count)` pour la réponse de `PUT …/read`. Aucune
  `PendingTasks` ouverte par la relecture de fond.
* `ConversationsFacade` (`@Injectable()`, fournie par `ConversationsPage`) : première page par
  `rxResource`, suivantes cumulées dans un `linkedSignal` (`mergeConversationPages`, dédoublonnage
  par id : une conversation qui remonte en tête pendant la pagination n'apparaît qu'une fois) ;
  `rows` (`toConversationRow`, horloge `Clock`) ; états `loading | failed | empty | ready` ;
  `loadMore()` exclusif ; `retry()`.
* `ConversationFacade` (`@Injectable()`, fournie par `ConversationPage`, `id` par
  `withComponentInputBinding`) : première page par `rxResource({ params: id })` ; `header`,
  `notFound` (404), `readFailed` ; état du fil en `linkedSignal` (remis à zéro au changement d'id) ;
  `rows = computed(chronological → toMessageRow)` ; `loadOlder()` exclusif.
  - À chaque première page reçue contenant un message du correspondant : `markRead(id, sentAt du
plus récent)` → `UnreadMessagesStore.accept(count)` ; en échec, **décision** : rien
    (le compteur se recale à la relecture suivante).
  - `send(draft)` : exclusif, `PendingTasks`, requête → `withSent` ; 409 → `header.canWrite`
    devient faux (la page bascule en lecture seule) + toast `warning` ; 422 → erreur rattachée au
    champ de citation ; 404 → état introuvable ; autre échec → toast `failureNotice`, brouillon
    conservé.
  - `remove(row)` : `ConfirmationFacade.ask(messageDeletionRequest(row))` → `PendingTasks` ouverte
    **après** la confirmation (précédent `ModerationFacade`) → requête → `withoutMessage` → toast ;
    404 → toast `warning` + rechargement du fil.
* `NewConversationFacade` : à l'arrivée, `open(memberId)` → `router.navigate(['/messages', id],
{ replaceUrl: true })` ; 422 → état `unavailable` ; autre échec → `failed` + « Réessayer ».
* `MessageComposer` : brouillon `{ body: string; recipe: { id; title } | null }` en Signal Forms
  (`validateStandardSchema` sur un schéma de brouillon dérivé de `MessageBodySchema`), `[formRoot]`,
  action de soumission asynchrone confiée à la facade ; succès → brouillon vidé, focus sur la zone
  de texte, statut « Message envoyé. ». Compteur `n/1000`.
* `RecipePickerDialog` : recherche locale dans `RecipeService.recipes()` (le catalogue déjà chargé
  est exactement l'audience du lecteur, même portée que le contrôle serveur), 20 résultats au plus ;
  catalogue indisponible → message et seule action « Fermer ».
* Clic sur une carte citée → `RecipeService.openRecipeDetail(recipe)` (fiche du shell).
* `/messages` d'un visiteur : `requireSession` → `/connexion?returnUrl=…` puis retour (CA2).

### 5. État partagé & coordination

- **`UnreadMessagesStore`** : **store** (seuil atteint) — il possède l'état exposé (le compte), le
  partage entre deux composants non liés (`MessagesLink` du menu, `ConversationFacade` qui le met à
  jour) et ses mutations sont des commandes internes (`refresh`, `accept`). Signals Angular nus
  (précédents `SessionStore`, `NotificationStore` ; `@ngrx/signals` non installé, rien ne justifie
  de l'ajouter pour un compteur).
- **`ConversationsFacade`**, **`ConversationFacade`**, **`NewConversationFacade`** : facades
  instance-scopées à leur page (gateway, confirmation, notifications, routeur, store des non-lus).
  Jamais suffixées `Store`.
- **Gateways** : `MessagesGateway` (port, `features/messages/domain`) — `list(cursor)`,
  `open(recipientId) → Observable<ConversationRef>`, `thread(id, cursor) → Observable<ThreadPage>`,
  `send(id, input) → Observable<SentMessage>`, `remove(id, messageId) → Observable<void>`,
  `markRead(id, through) → Observable<UnreadCount>` ; fourni au niveau des routes `messages`.
  `UnreadMessagesGateway` (port séparé, une méthode) fourni à la racine : le bundle initial n'emporte
  que lui.
- **Serveur** : `MessageStore` est le gateway de persistance injecté dans `createApp` ;
  `CoMembership` est un port **mémoire seulement** (Drizzle l'exprime en SQL dans l'instruction) ;
  `RecipeStore.listVisibleAmong` est la seule voie de lecture d'une recette citée.
- **Frontières** : `domain/**` n'importe ni `@angular/*` ni `core/http` (`message-confirmations.ts`
  n'importe que le type `ConfirmationRequest`) ; `messages-notices.ts` à la racine de la feature ;
  `features/groups/**` n'importe rien de `features/messages/**` ; `core/**` n'importe aucune
  feature (`relative-time.ts` déplacé est pur).

### 6. Accessibilité, sécurité, rendu

- **Lien du menu** (`MessagesLink`) : `<a routerLink="/messages">`, icône `chat-circle`
  `aria-hidden`, texte « Messages » (`sr-only sm:not-sr-only`, précédent des liens du menu) ;
  pastille `aria-hidden` (« 3 », « 99+ ») doublée d'un texte `sr-only` « , 3 messages non lus »
  (« , plus de 99 messages non lus ») — nom accessible complet sans `aria-label` qui écraserait le
  nom visible. Aucune annonce `aria-live` du compte (bruit à chaque relecture).
- **« Messages »** : `h1` « Messages », statut `role="status"` pendant la lecture, liste `<ul>` de
  liens (nom du correspondant, extrait préfixé « Vous : » pour ses propres messages, date relative
  avec date exacte en `title` et `<time datetime>`), non lu = texte « Non lu » + graisse (jamais la
  seule couleur). État vide : « Vous n’avez encore aucune conversation. Écrivez à un membre depuis la
  page d’un de vos groupes. » + lien `/groupes`. Erreur inline + « Réessayer ». « Afficher plus de
  conversations », focus sur la première ajoutée.
- **Conversation** : `h1` « Conversation avec {nom} » (`appFocusOnArrival`) ; fil `<ol
aria-label="Messages">` du plus ancien au plus récent ; chaque message : « Vous » / nom, texte
  (`whitespace-pre-line break-words`, interpolé, jamais `[innerHTML]`), `<time>` ; « Supprimer » sur
  ses messages (`aria-describedby` vers le message). « Afficher les messages précédents » en tête,
  focus sur le premier message ajouté. À l'ouverture, le dernier message est amené à l'écran
  (`scrollIntoView`, `behavior: 'auto'` si `prefers-reduced-motion`). Introuvable : `h1`
  « Conversation introuvable », lien vers `/messages`.
- **Carte citée** : `<button>` « Voir la recette {titre} » (titre, catégorie, durée — `totalMinutes`
  réutilisé), photo décorative `alt=""`. Indisponible : texte « Recette indisponible », sans
  bouton, titre ni photo.
- **Composeur** : `<label for>` « Votre message », `textarea` (`aria-invalid`, `aria-describedby`
  vers compteur et erreur), « Citer une recette » (ouvre le dialogue), puce « Recette citée :
  {titre} » + « Retirer la recette » ; bouton « Envoyer » (`aria-busy`) ; erreurs par champ,
  `focusFirstInvalidField` ; statut `sr-only` `role="status"` « Message envoyé. ».
- **Lecture seule** (CA6) : à la place du composeur, « Vous ne partagez plus de groupe avec {nom} :
  vous pouvez relire cette conversation, mais plus y écrire. »
- **Dialogue de citation** : `dialog[appModalDialog]`, `aria-labelledby` « Citer une recette »,
  champ « Rechercher une recette » (focus initial), `fieldset` / `legend` de boutons radio
  (20 au plus), erreur « Choisissez une recette. », « Citer » / « Annuler », retour du focus à
  l'ouvreur.
- **Écrire impossible** (`/messages/ecrire/:id`, 422) : `h1` « Écrire un message », « Vous ne pouvez
  pas écrire à cette personne : vous ne partagez aucun groupe avec elle. », lien `/groupes`.
- **Confirmation** : « Supprimer ce message ? » / « Il disparaîtra pour vous deux. Cette action est
  définitive. » / « Supprimer ». **Toasts** : « Message supprimé. » (`success`) ; échecs
  (`messageFailureNotice`) : `RECIPIENT_UNAVAILABLE` « Vous ne pouvez pas écrire à cette
  personne. », `CONVERSATION_READ_ONLY` « Vous ne partagez plus de groupe avec cette personne : la
  conversation est en lecture seule. » (`warning`), `RECIPE_UNAVAILABLE` « Cette recette n’est plus
  disponible. », 404 « Cette conversation n’existe plus. » (`warning`), sinon `failureNotice`.
- **Groupe** : « Écrire » par membre autre que soi (`<a>`, `aria-describedby` vers le nom, précédent
  « Retirer »).
- **Politique de confidentialité** : contenu et structure au § 11 (CA11). Section « Messagerie
  interne » ajoutée en tranche 9 : messages privés entre membres d'un groupe commun ; contenu
  conservé **un an** (date anniversaire) puis effacé automatiquement (dans les 24 h suivantes en
  fonctionnement normal) ; conversation effacée pour les deux participants à la suppression du
  compte de l'un d'eux ; suppression d'un message par son auteur, y compris en lecture seule ;
  aucun accès de l'administration de l'application ; messages non chiffrés de bout en bout,
  techniquement accessibles à l'exploitant de la base ; aucun email ni notification externe.
- **Contrastes** — paires **reprises** des tableaux calculés des specs 004 § 6 / 013 § 6 / 014 § 6
  (OKLCH de `node_modules/tailwindcss/theme.css` → sRGB → luminance WCAG,
  `(L1 + 0,05) / (L2 + 0,05)`) ; aucune nouvelle paire :

  | Usage                                         | Couleurs                            | Ratio        | Seuil |
  | --------------------------------------------- | ----------------------------------- | ------------ | ----- |
  | Pastille, bouton « Envoyer »                  | `white` / `red-600`                 | 4,77         | 4,5   |
  | Bulles, puce de citation, boutons secondaires | `zinc-200` / `zinc-800`             | 11,74        | 4,5   |
  | Noms, extraits, dates, textes d'état          | `zinc-300` · `zinc-400` / `#141414` | 12,46 · 7,02 | 4,5   |

  La pastille pose son propre fond opaque `red-600` (indépendant du fond dégradé du menu). Toute
  autre paire introduite au GREEN se calcule par la même formule et s'ajoute ici.

- `focus-visible:outline-2 outline-white` ; nouveaux `:hover` sous `@media (hover: hover)`.
- **Sécurité** : identité du `Viewer` serveur seule (expéditeur jamais lu d'un corps) ; 404 sans
  fuite (conversation d'autrui = inconnue) ; 422 identique pour tout destinataire refusé ; CSRF
  `Origin` et `bodyLimit` 64 Ko inchangés ; `no-store` ; textes de tiers interpolés ; aucune route
  d'administration ne lit `conversations` / `messages` (vérifié par un test qui énumère
  `/api/admin/**`).
- **Poids** : bundle initial mesuré avant / après chaque tranche front (`pnpm build`) ; tolérance :
  **≤ 3 kB** au-dessus de 602,49 kB pour lien + store + gateway + schéma des non-lus ; au-delà,
  remonter avant de continuer. Avertissement à 750 kB inchangé ; chunk `messages` absent du
  chargement initial.

### 7. Bibliothèques

Aucune dépendance ajoutée. Réutilisés : Drizzle (`uniqueIndex`, `check`, `sql` pour `LATERAL` et
`INSERT … SELECT … ON CONFLICT DO NOTHING`), driver HTTP Neon, Zod 4, Hono, `KeysetCursor` /
`toKeysetPage` / `invalidCursor` (`server/pagination`), `listScopeOf`, `canReadRecipe`,
`recipeVisibleTo`, `@angular/forms/signals`, `rxResource`, `linkedSignal`, `ModalDialog`,
`ConfirmationFacade`, `NotificationStore`, `FocusOnArrival`, `focusFirstInvalidField`,
`relativeTime` / `exactDateTime` (déplacés), `totalMinutes`, `requireSession`, `Clock` (front et
serveur), `tsx` (script, précédent `groups-transactions-smoke.mts`), actions GitHub déjà épinglées
dans `ci.yml`.

### 8. Stratégie de test (contrat pour `qa`)

- **Contrat `MessageStore`** (`server/message-store.spec.ts`, mémoire + PGlite migré, horloge
  figée) : ouverture (crée avec groupe commun, retrouve l'existante dans les deux sens, refuse
  soi-même / inconnu / sans groupe commun, deux ouvertures simultanées → même id) ; `header` (`canWrite`
  vrai, puis faux après départ du dernier groupe commun, vrai de nouveau après réadhésion ;
  non-participant → `null`) ; envoi (refus lecture seule et non-participant, rien d'écrit) ; page
  (ordre, bornes, curseur) ; liste (ordre par dernier message, conversation sans message absente,
  extrait 120, non-lu par lecteur, pagination) ; `markRead` (avance seulement) ; `unreadCount`
  (plafond 99 / `more` aux bornes 99, 100, 101) ; `remove` (trois issues) ; `eraseParticipant` ;
  `purge` (bornes exactes : un message à `messagesBefore` reste, une milliseconde avant part ;
  conversation vide de plus de 24 h purgée, plus récente gardée ; conversations non vides
  intactes). Ensembles attendus écrits en clair. Renommage du correspondant reflété : PGlite seul
  (le registre mémoire des noms ne suit pas un renommage — divergence assumée, mémoire réservée au
  développement).
- **Citations** (`server/messages/message-citations.spec.ts`, `app.request()`, sessions réelles,
  scène PGlite) : matrice audience de la recette citée (publique, publique masquée, de groupe G,
  privée de l'expéditeur, privée du destinataire, supprimée après envoi) × lecteur (destinataire
  membre de G ou non, auteur, admin participant en `moderator`) : carte et recette jointe si et
  seulement si lisible ; sinon `{ kind: 'unavailable' }` et **aucun** titre ni URL de photo dans le
  corps (recherche de chaînes) ; à l'envoi, citation d'une recette illisible par l'expéditeur → 422.
- **Garde d'inventaire** (`group-recipe-reads.spec.ts`) : les deux routes du fil déclarées ; une
  route de messagerie non déclarée qui lirait une recette casse la suite. **Test de type** :
  `listVisibleAmong` épinglé sur `ListScope` (`UNRESTRICTED_SCOPE` refusé).
- **Routes** (`app.request()`, scène PGlite) : chaque code du tableau § 4 ; 401 sur chaque route
  (`it.each`) ; 422 `RECIPIENT_UNAVAILABLE` identiques (corps comparés) pour inconnu, soi-même,
  non co-membre ; 404 identiques pour conversation inconnue, d'autrui, id non UUID ; corps vide,
  espaces seuls, 1 000 et 1 001 caractères, caractère NUL ; débit `message` partagé par ouverture et
  envoi ; `PUT …/read` rend le compte ; aucune route `/api/admin/**` ne répond avec un contenu de
  message.
- **Effacement** : suppression de compte par l'utilisateur **et** par l'admin (scènes existantes)
  → conversations et messages des deux côtés effacés, l'autre participant n'en voit plus rien ;
  cascade seule (sans l'étape) prouvée par un `DELETE` brut en PGlite.
- **Conservation** : `retentionCutoffs` (pur : bornes, 29 février, passage d'année) ;
  `runRetention` avec store mémoire et horloge figée (rapport exact). Le script et le workflow ne
  sont pas exerçables en CI (cf. § 9).
- **Pur** (carve-out) : `pairOf`, `clampReadMark`, schémas partagés (bornes, `recipeId` par défaut
  `null`, `CitationSchema` sans identifiant pour `unavailable`, `UnreadCountSchema`), domaine front
  (`unreadBadge` aux bornes 0, 1, 99, `more`, `toConversationRow`, `mergeConversationPages`,
  transitions et ordre du fil, `toMessageRow`, `pickableRecipes`, `messageDeletionRequest`,
  `messageFailureNotice`).
- **Migrations** : tables, cascades, `CHECK` (paire inversée ou égale refusée, corps vide ou de
  1 001 caractères refusé), index, unicité de la paire, 0000 → 0012.
- **UI** (Testing Library, `HttpTestingController`, `ConfirmDialog` et `ToastStack` rendus à côté,
  sessions par le builder ; régime zoneless) : `UnreadMessagesStore` sous `vi.useFakeTimers` (horloge
  et timers sont des frontières de la liste fermée du profil ; poser les faux timers **avant** la
  création du store) — relecture au démarrage connecté, aucune requête anonyme, intervalle de
  10 min onglet visible seulement, retour d'onglet borné à 60 s, arrêt à la déconnexion, échec
  conservant la valeur ; `MessagesLink` (pastille, texte lu) ; pages (états vide / erreur /
  introuvable / lecture seule / impossible d'écrire), envoi, citation, suppression confirmée et
  annulée, marquage lu et mise à jour de la pastille, focus ; « Écrire » sur la page du groupe ;
  axe. **Attention harnais** : tout test du shell ou de la navbar en session connectée voit
  désormais `GET /api/messages/unread` (requête HTTP en attente = tâche en attente, `whenStable`
  bloqué tant qu'elle n'est pas servie) — à servir explicitement.
- **Politique de confidentialité** (T1, Testing Library + axe) : route lazy chargée, lien du pied de
  page (un `<a>` nommé « Confidentialité et données », plus aucun `<p class="cursor-pointer">`) ;
  chaque traitement du tableau § 11 rendu (une section par ligne, `it.each` sur le contenu pur de
  `privacy-policy.ts`) ; mention « pas un avis juridique » ; tant qu'une valeur fournie par
  l'utilisateur manque, la page ne s'affiche pas avec un texte inventé : `CONTROLLER` est un type
  dont les champs sont requis (le build échoue sans eux — contrainte encodée dans le type, pas de
  valeur de repli). Test de cohérence : les clés `localStorage` citées sont exactement celles des
  constantes du code (import des constantes, pas de recopie), les durées citées viennent des
  constantes du code (invitation en attente 1 h, ticket d'envoi 3 h, lien magique 10 min, session 7 jours).
- **Hors suite** (fin T9) : clavier, 1280 et 375 px, bundle (≤ 3 kB), chunk `messages` absent du
  chargement initial ; `0012` répétée sur branche Neon jetable (workflow `db-migrate`, cible
  `repetition` ; purger d'abord les branches `preview/*` des PR fusionnées), puis appliquée en
  production **avec l'accord de l'utilisateur et avant fusion** ; après fusion, premier passage de
  `messages-retention` lancé à la main (`workflow_dispatch`) et sa sortie relue.

### Tranches

Ordre : la tranche 1 (politique de confidentialité) est **indépendante** de la messagerie — ni
migration, ni serveur, ni dépendance aux tranches suivantes — et part **en premier** : elle comble
un manque existant (traitements déjà en production sans politique) et peut être livrée seule, dans
sa propre PR si l'utilisateur le souhaite. Elle ne décrit que l'existant ; la section « Messagerie
interne » n'est ajoutée qu'en tranche 9, quand la messagerie est livrée (une politique ne décrit
pas un traitement qui n'existe pas encore). Elle est **bloquée** par les valeurs que seul
l'utilisateur peut fournir (§ 10).

- **Tranche 1 — politique de confidentialité (front, sans migration)** : `privacy-policy.ts`
  (contenu pur, `CONTROLLER` fourni par l'utilisateur), `PrivacyPage`, route `confidentialite`
  (`loadComponent`), lien du pied de page (`app.html`, `RouterLink` dans `app.ts`). **Fin** : CA11
  (hors section messagerie) ; axe, 1280 / 375 px ; bundle initial inchangé à ± 1 kB (route lazy,
  lien seul dans le shell).
- **Tranche 2 — écrire à un co-membre et relire la conversation (serveur)** : `0012` (les deux
  tables, une seule migration), `message.model.ts` (ouverture, envoi, fil sans citation résolue),
  `MessageStore` (`open`, `header`, `page`, `send`) mémoire + Drizzle, `CoMembership`, `pairOf`,
  vues, `POST /api/conversations`, `GET` / `POST /api/conversations/:id/messages`, budget
  `message`, branchement `compose.ts` / `test-app.ts`. **Fin** : CA1 et CA6 côté serveur (refus
  identiques, bornes, lecture seule calculée), CA3 côté serveur hors lecture ; `pnpm check:quick`
  vert.
- **Tranche 3 — mes conversations et les non-lus (serveur)** : `list` (`LATERAL`, curseur),
  `markRead`, `unreadCount`, `clampReadMark`, `unread-messages.model.ts`, `GET /api/conversations`,
  `PUT /api/conversations/:id/read`, `GET /api/messages/unread`. **Fin** : CA2, CA3 (marqué lu) et
  CA5 côté serveur ; aucun N+1 (une instruction pour la liste).
- **Tranche 4 — citer une recette (serveur)** : `RecipeStore.listVisibleAmong` (mémoire + Drizzle,
  test de type), contrôle à l'envoi, `CitationSchema`, `recipes` du fil, garde d'inventaire,
  `message-citations.spec.ts`. **Fin** : CA4 côté serveur.
- **Tranche 5 — supprimer, effacement du compte, conservation (serveur + exploitation)** : `remove`,
  `DELETE …/messages/:messageId`, `eraseParticipant` + étape d'`eraseAccountData`,
  `retentionCutoffs`, `purge`, `runRetention`, `scripts/purge-expired-messages.mts`,
  `.github/workflows/messages-retention.yml`. **Fin** : CA7 et CA8 côté serveur (utilisateur et
  admin) ; CA9 complet côté serveur.
- **Tranche 6 — « Messages » et la pastille (front)** : `UnreadMessagesGateway` + HTTP (racine),
  `unreadBadge`, `UnreadMessagesStore`, `MessagesLink` dans la navbar, icônes, routes `/messages`
  lazy + garde, `MessagesGateway` (`list`), `toConversationRow`, `ConversationsFacade`,
  `ConversationsPage`, `ConversationList`, rubrique du compte, déplacement de `relative-time.ts`.
  **Fin** : CA2 et CA5 côté UI (visiteur redirigé puis ramené) ; bundle initial mesuré.
- **Tranche 7 — ouvrir, lire et écrire une conversation (front)** : `open`, `thread`, `send`,
  `markRead`, `NewConversationFacade` / `NewConversationPage`, état du fil, `ConversationFacade`,
  `ConversationPage`, `MessageThread`, `MessageItem`, `MessageComposer`, `ReadOnlyNotice`, mise à
  jour de la pastille à la lecture, lien « Écrire » des groupes. **Fin** : CA1, CA3 et CA6 côté UI.
- **Tranche 8 — citer une recette (front)** : `pickableRecipes`, `RecipePickerDialog`, puce du
  composeur, `CitedRecipe` (carte → fiche, mention neutre), erreur 422 rattachée au champ. **Fin** :
  CA4 côté UI.
- **Tranche 9 — supprimer, section messagerie de la politique et finitions (front)** : `remove`,
  `messageDeletionRequest`, confirmation, toasts, section « Messagerie interne » de
  `privacy-policy.ts` (et ligne « Messagerie » des tableaux de conservation du § 11) ; axe et
  clavier de bout en bout, 1280 / 375 px, bundle. **Fin** : CA7 côté UI, CA8 (texte), CA10, CA11
  complet ;
  `pnpm check` complet vert ; puis, **avec l'accord de l'utilisateur et avant fusion**, `0012`
  répétée sur branche Neon jetable et appliquée en production (CA9) ; premier passage de la purge
  lancé à la main après fusion — étapes d'exploitation, hors agents.

### 9. Risques & retour arrière

- **Tâche planifiée hors CI** : le script et le workflow ne tournent ni en CI (PGlite) ni avant
  fusion (`schedule:` et `workflow_dispatch` d'un nouveau fichier n'existent que sur la branche par
  défaut) ; preuve par `runRetention` testé, puis premier passage manuel après fusion. GitHub peut
  retarder un `schedule:` ; un dépôt rendu public désactiverait la tâche après 60 jours sans
  activité (dépôt privé vérifié le 2026-11-16). Coût de la relecture : `6 × h` invocations Vercel
  par personne et par jour (`h` = heures d'onglet visible), chacune lisant session et compte en
  base. Relecture en échec silencieuse par décision (pastille possiblement périmée jusqu'à 10 min).
- **Journal d'erreur** : `onError` journalise l'erreur complète ; une erreur Drizzle porte les
  paramètres de la requête, donc potentiellement le texte d'un message (dette existante, déjà vraie
  pour les commentaires) ; les bornes Zod rendent une violation de `CHECK` improbable. Non traité
  ici. **Retour arrière** : migration additive, sûre en avant ; replier le code fait disparaître la
  messagerie sans fuite (tables ignorées) ; désactiver le workflow si l'on replie durablement ;
  retirer les tables exige une migration dédiée, destructive. Migration annoncée et appliquée
  **avant** fusion (incident PR #11).
- **Calibrations validées par l'utilisateur le 2026-11-16** ; pari restant : le débit `message` est
  **par IP** (limiteur existant) : un foyer derrière une même box partage 30
  ouvertures + envois par minute. La marque de lecture vient du client (`through`, bornée par
  l'horloge serveur) : deux messages dans la même milliseconde que la marque peuvent être comptés
  lus sans avoir été affichés (négligeable).

### 10. Questions ouvertes pour l'utilisateur

Réponses du 2026-11-16 intégrées (Décisions, CA8, CA11, § 4, § 6, tranches) : politique complète,
conversation effacée pour les deux à la suppression d'un compte, citation depuis le formulaire
d'envoi seulement, réglages validés, suppression de ses messages en lecture seule, rubrique
« Messages » dans l'espace compte.

**Valeurs que seul l'utilisateur peut fournir** (bloquantes pour la tranche 1 ; aucune n'est
inventée, aucune valeur de repli) :

1. **Responsable de traitement** : nom (personne physique ou morale), statut (particulier,
   association, entreprise), et, pour une personne morale, forme et numéro d'immatriculation.
2. **Adresse postale** du responsable de traitement (ou décision explicite de ne publier qu'une
   adresse électronique, à assumer au regard de vos obligations).
3. **Contact pour exercer ses droits** : adresse électronique (et, si vous le souhaitez, un
   formulaire) ; délai de réponse que vous vous engagez à tenir (le RGPD fixe un mois au plus).
4. **Délégué à la protection des données** : en avez-vous désigné un ? Si oui, ses coordonnées.
5. **Éditeur et hébergeur** (mentions légales, si vous les placez sur la même page) : nom et
   coordonnées de l'éditeur, directeur de la publication ; hébergeur (Vercel Inc. : adresse à
   confirmer par vous depuis vos documents contractuels).
6. **Régions effectives** des sous-traitants, non établies par le dépôt : région du projet Neon
   (l'exemple `eu-central-1` de `.env.example` n'est qu'un exemple) ; région d'envoi Resend ;
   juridiction du bucket R2 en production (le dépôt la suggère européenne, cf. § 11 — à confirmer).
7. **Durée de conservation des journaux Vercel** de votre offre (journaux de requêtes, journal de
   sécurité JSON) — dépend du plan souscrit.
8. **Base légale** retenue pour chaque traitement (proposition à valider : exécution du service
   pour compte, recettes, groupes, messagerie ; intérêt légitime pour journaux de sécurité et
   limitation de débit).
9. **Encadrement des transferts hors UE** (Resend, Google, Vercel si applicable) : mécanisme que
   vous invoquez (clauses contractuelles types, Data Privacy Framework…) d'après vos contrats.
10. **Autorité de contrôle** à citer (CNIL si vous êtes établi en France) et pays d'établissement.
11. **Date d'entrée en vigueur** et numéro de version de la politique.
12. **Décisions sur trois écarts relevés dans le code** (§ 11) : conservation sans limite des
    lignes de `rate_limits` (IP en clair dans la clé) ; absence d'export des données (droit à la
    portabilité non outillé — déclarer « sur demande au contact » ?) ; jetons OAuth Google stockés
    en base (`accounts.access_token`, `refresh_token`, `id_token`, comportement par défaut de
    Better Auth). Chacun peut rester tel quel (déclaré honnêtement) ou faire l'objet d'une spec.

### 11. Politique de confidentialité (CA11, tranches 1 et 9)

**Texte informatif, pas un avis juridique** : la page le dit en tête ; le contenu ci-dessous est un
inventaire **technique** établi depuis le code et la configuration au 2026-11-16 (`3770c02`), que
l'utilisateur valide et complète (§ 10).

**Architecture** : `src/app/features/legal/domain/privacy-policy.ts` porte le contenu en données
pures (`readonly`, sections, lignes de traitement `{ données, finalité, destinataires, durée }`) et
`CONTROLLER` (type à champs requis, valeurs fournies par l'utilisateur : la page ne compile pas
sans elles). `PrivacyPage` (présentationnelle, `<section aria-labelledby>` + `h1` « Confidentialité
et données », `h2` par section, tableaux `<table>` avec `<caption>` et `<th scope>` ; sous 640 px,
une liste de définitions par traitement plutôt qu'un tableau qui déborderait). Les clés de
stockage et les durées sont importées des constantes du code, jamais recopiées (le test de
cohérence du § 8 casse si le code change sans la politique). Aucun HTTP, aucun stockage :
`features/legal` reste sans `infra/`.

**Inventaire des traitements** (sources vérifiées entre parenthèses) :

| Traitement                                           | Données                                                                                                                                                                                                                                                        | Destinataires / sous-traitants                                                                                                                     | Conservation établie par le code                                                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Compte (Better Auth, `server/auth/auth.ts`)          | nom, email, vérification de l'email, photo de profil, rôle, dates de création / mise à jour ; mot de passe haché (email + mot de passe)                                                                                                                        | Neon (base)                                                                                                                                        | jusqu'à la suppression du compte                                                                                                              |
| Connexion Google (si `GOOGLE_CLIENT_ID` configuré)   | identifiant du compte Google, jetons OAuth (accès, rafraîchissement, identité) et portée, stockés dans `accounts`                                                                                                                                              | Google (fournisseur d'identité), Neon                                                                                                              | jusqu'à la suppression du compte ou de la liaison                                                                                             |
| Lien magique, vérification d'email, réinitialisation | adresse email ; jeton (lien magique haché, 10 min ; réinitialisation 1 h, défaut Better Auth)                                                                                                                                                                  | Resend (envoi), Neon                                                                                                                               | durée de validité du jeton ; purge des lignes expirées non établie (à vérifier au GREEN)                                                      |
| Double authentification (TOTP)                       | secret et codes de secours chiffrés, compteur d'échecs                                                                                                                                                                                                         | Neon                                                                                                                                               | jusqu'à désactivation ou suppression du compte                                                                                                |
| Sessions                                             | jeton (cookie `HttpOnly`, préfixe `rf`, `Secure` hors local), adresse IP, agent utilisateur, dates                                                                                                                                                             | Neon                                                                                                                                               | 7 jours (défaut Better Auth, `session.expiresIn` non configuré) ; révocables depuis « Sécurité »                                              |
| Envois d'emails limités                              | empreinte SHA-256 de l'adresse (jamais l'adresse en clair), compteur                                                                                                                                                                                           | Neon (`rate_limits`)                                                                                                                               | **sans limite** (ligne réécrite, jamais purgée) — écart § 10                                                                                  |
| Limitation de débit des requêtes                     | adresse IP dans la clé `bucket:IP`, compteur, fenêtre                                                                                                                                                                                                          | Neon (`rate_limits`)                                                                                                                               | **sans limite** — écart § 10                                                                                                                  |
| Recettes                                             | contenu saisi ou importé depuis une URL, auteur, visibilité (publique, groupe, privée), masquage                                                                                                                                                               | Neon ; membres du groupe, auteur ou public selon la visibilité ; administration (modération)                                                       | jusqu'à suppression de la recette ou du compte                                                                                                |
| Photos (recettes, profil)                            | fichier image, inventaire des envois (propriétaire, type, taille)                                                                                                                                                                                              | Cloudflare R2 (stockage ; bucket en juridiction UE d'après la CSP `connect-src *.eu.r2.cloudflarestorage.com` de `vercel.json`, à confirmer), Neon | jusqu'à suppression ; envoi non associé expiré après 3 h ; une photo est lisible par quiconque détient son adresse (risque accepté, ADR-0019) |
| Images externes                                      | une recette importée peut afficher une image hébergée par un site tiers : le navigateur la charge depuis ce site (CSP `img-src https:`)                                                                                                                        | site tiers concerné                                                                                                                                | —                                                                                                                                             |
| Commentaires, votes, favoris                         | texte et type du commentaire, vote ±1, favoris                                                                                                                                                                                                                 | Neon ; lecteurs de la recette                                                                                                                      | jusqu'à suppression ou suppression du compte                                                                                                  |
| Groupes et invitations                               | nom, description, membres, rôle, date d'adhésion ; empreinte SHA-256 du jeton d'invitation                                                                                                                                                                     | Neon ; membres du groupe                                                                                                                           | jusqu'à départ, suppression du groupe ou du compte ; lien d'invitation 1, 7 ou 30 jours                                                       |
| Administration                                       | rôle, suspension (motif, échéance), masquage de contenus ; journal d'audit (action, identifiants opaques)                                                                                                                                                      | Neon ; journaux Vercel                                                                                                                             | compte : jusqu'à suppression ; journaux : durée Vercel (§ 10)                                                                                 |
| Journaux serveur                                     | méthode et chemin de chaque requête, erreurs ; journal de sécurité JSON (action, issue, identifiant opaque du compte, jamais email ni IP)                                                                                                                      | Vercel (journaux)                                                                                                                                  | durée de votre offre Vercel (§ 10)                                                                                                            |
| Messagerie (tranche 9)                               | messages, recette citée, dates, état de lecture                                                                                                                                                                                                                | Neon ; le correspondant                                                                                                                            | 1 an (date anniversaire), effacée avec le compte de l'un des participants                                                                     |
| Stockage du navigateur                               | `localStorage` : favoris d'un visiteur (`recetteflix_favorites_v1`), profil « Qui cuisine ce soir ? » (`recetteflix_active_profile_v1`), jeton d'invitation en attente (`recetteflix_pending_invitation_v1`, 1 h au plus) ; cookie de session seul cookie posé | navigateur de la personne                                                                                                                          | jusqu'à effacement par la personne ; invitation 1 h                                                                                           |

- **Ce qui n'existe pas** (vérifié, à dire) : aucun cookie ni outil de mesure d'audience, aucune
  police ni script tiers (CSP `script-src 'self'`, `font-src 'self'`), aucune publicité, aucune
  notification par email hors comptes (vérification, réinitialisation, lien magique, changement
  d'adresse).
- **Hébergement** : fonctions Vercel en région `fra1` (`vercel.json`) ; régions Neon et Resend :
  valeurs utilisateur (§ 10).
- **Droits** (sections de la page) : accès et rectification (espace « Mon compte » : nom, email,
  photo) ; effacement (suppression du compte, « Sécurité », effacement complet décrit par
  ADR-0009 : recettes, photos, favoris, votes, commentaires, groupes transmis ou supprimés,
  messages) ; opposition / limitation / portabilité : par le contact fourni (aucun export
  automatique, § 10) ; réclamation auprès de l'autorité de contrôle (§ 10).
- **Liens** : depuis le pied de page (toutes les pages) ; la page n'exige pas de session.

## Plan de test

Conventions : noms de tests en français, comportement observable. Contrat `MessageStore` sur
`mémoire` (`createInMemoryRecipesAndGroups()` + `createInMemoryMessageStore(groups)`) et `Postgres
(Drizzle + migrations)` (PGlite migré, comptes en base). Routes par `app.request()` sur
`messagesScene` (PGlite : authentification, groupes et messagerie Drizzle sur la même base,
sessions réelles, horloge figée à 09:00:30). Personnes : Ana (propriétaire de « Famille Martin »),
Cléo (membre), Ève (partie), Bob (propriétaire d'« Amis du jeudi », sans Ana).

### Tranche 2 — écrire à un co-membre et relire la conversation (serveur)

Contrat fixé (types attendus du GREEN) : `open(viewer, recipient, at)` → `{ kind: 'opened', id }`
| `{ kind: 'unavailable' }` ; `header(id, viewer)` → `{ id, correspondent: { id, name }, canWrite }`
| `null` ; `send(id, sender, { body, recipeId }, at)` → `StoredMessage` (`createdAt` ISO à la
milliseconde de `at`) | `null` ; `page(id, viewer, { after, limit })` → `{ items, next }` (forme
`KeysetPage`, `next` = position du dernier rendu). Vues T2 sans citation : `MessageSchema = { id,
body, sentAt, fromViewer }`, `ThreadPage = { conversation: { id, correspondentName, canWrite },
items, nextCursor }`, `SentMessage = { item }` — `citation` et `recipes` s'ajoutent en tranche 4
(recalibration de ces attendus à sa charge). `POST /api/conversations` → 200 `{ id }`.

**Pur** — `server/messages/message-rules.spec.ts` (+5) : `pairOf` rangé, inversé, préfixe, ordre
de code (`'user-B' < 'user-a'`, ce que `localeCompare` inverserait) ; `null` pour soi-même.

**Contrat** — `server/message-store.spec.ts` (+26 × mémoire / Postgres) : ouverture (crée avec un
co-membre, même id dans les deux sens, deux ouvertures simultanées convergent, refus `unavailable`
pour soi-même / compte inconnu / sans groupe commun / ancienne co-membre, ouverture permise dès
qu'un groupe est partagé, conversation existante rendue sans plus de groupe commun) ; en-tête
(correspondant et nom de chaque côté, `canWrite` vrai tant qu'un autre groupe est partagé, faux
pour les deux au départ du dernier, vrai de nouveau à la réadhésion, `null` pour un
non-participant et une conversation inconnue) ; envoi (message stocké exact, `recipeId` gardé tel
quel, `null` sans écriture pour un non-participant, une conversation inconnue, la lecture seule
des deux côtés) ; page (plus récent d'abord, ex æquo par id décroissant, curseur 7 / 3 →
`[3, 3, 1]` sans doublon ni trou et curseurs exacts, aucune autre conversation mêlée, page vide
pour un non-participant et une conversation inconnue alors qu'un message existe).

**Routes** — `server/messages/message-routes.spec.ts` (+40) :

- `POST /api/conversations` : 200 `{ id }` UUID ; même id à la réouverture et dans l'autre sens,
  une seule ligne ; 422 `RECIPIENT_UNAVAILABLE` aux **corps identiques** (texte comparé) pour
  inconnu, soi-même, non co-membre, aucune ligne créée, aucun nom ; ancienne co-membre idem ;
  400 × 4 (absent, vide, 129 caractères, non textuel).
- `GET /api/conversations/:id/messages` : 200 `application/json`, `no-store`, corps exact (en-tête,
  `canWrite`, `items`, `nextCursor`) ; `fromViewer` et `correspondentName` selon le lecteur ;
  30 par défaut (32 → 30 + 2, curseur nul à la fin, concaténation exacte) ; `limit=3` sur 7 →
  `[3, 3, 1]` ; 400 × 10 (limites 0, 51, -1, 2.5, « dix » ; curseurs hors base64url, pas du
  JSON, sans date, vide, 201 caractères) ; lecture seule lisible avec `canWrite: false` ; 404
  **identiques** (inconnue, d'autrui, id non UUID), sans texte ni nom.
- `POST /api/conversations/:id/messages` : 201 `{ item }` exact (texte rogné, retours à la ligne
  gardés, `senderId` du corps ignoré), relu `fromViewer: false` par le correspondant ; 1 000
  caractères acceptés ; 400 × 6 sans écriture (vide, espaces seuls, 1 001 caractères, 501 émojis =
  1 002 unités UTF-16, NUL, absent) ; 409 `CONVERSATION_READ_ONLY` sans écriture ; 201 après
  réadhésion ; 404 identiques (inconnue, d'autrui, non UUID) sans écriture.
- 401 sur les trois routes (`it.each`) ; débit `message` : 30 ouvertures puis un envoi → 429
  (`RateLimit-Limit: 30`, `Retry-After: 30`), autre IP 201, lecture du fil 200 (non limitée) ;
  30 envois puis une ouverture → 429.

**Migrations** — `server/db/migrations.spec.ts` (+11) : colonnes, clés primaires, trois clés
étrangères `CASCADE`, précision 3, cinq index (définitions exactes, dont `messages_thread_idx`
`DESC NULLS FIRST`), deux `CHECK` (définition avec `COLLATE "C"`, bornes 1..1000) ; SQL de
`0012_*` : `CREATE TABLE` des deux seules tables, `ALTER TABLE` limités à elles, aucun `DROP` ;
paire `('user-B', 'user-a')` acceptée, inversée / ordre de code inversé / égale refusées, paire en
double refusée, corps vide et 1 001 caractères refusés, 1 et 1 000 acceptés ; cascade compte →
conversations des deux côtés → messages, conversation → messages ; `0000 → 0011` puis `0012` :
données intactes, tables vides.

**Partagé** — `src/app/core/models/message.model.spec.ts` (+19, `ng test`) : `MessageBodySchema`
(rognage, retours à la ligne, 1 000 acceptés, messages d'erreur exacts pour vide / espaces /
1 001 / 501 émojis, NUL refusé) ; `SendMessageSchema` (`recipeId` nul par défaut, expéditeur du
corps écarté) ; `OpenConversationSchema` (1..128) ; `ConversationRefSchema` (UUID) ;
`ThreadQuerySchema` (défaut 30, 50 accepté, 0 / 51 / curseur vide / 201 refusés).

Harnais (qa) : `server/testing/messages.ts` — `messageHarnesses` (mémoire / Postgres),
`seedMessaging`, `joinGroup` (lien neuf par adhésion), `leaveGroup`, `aSendMessageInput`,
`messagesScene`, `conversationsPath`, `conversationMessagesPath`, `openConversation`,
`sendMessage`.

Garde d'inventaire (`group-recipe-reads.spec.ts`) : **inchangée** en tranche 2 — son motif
`READS_RECIPES` ne couvre pas `/api/conversations` et aucune route de T2 ne lit de recette ; les
deux routes du fil y entrent en tranche 4 (citations).

Sweeps : aucun contrat existant ne change de valeur ; aucun état seedé ne change de sens ; les
assertions `publicTables` existantes sont en `arrayContaining` (deux tables de plus sans effet).

Adaptation mécanique **due au GREEN** (qa, non faite au RED : importer des modules absents
empêcherait de charger les suites existantes) : `AppDeps.messages` rendu obligatoire →
`server/testing/test-app.ts` (défaut `createInMemoryMessageStore(memory.groups)`),
`server/testing/auth-spec-harness.ts` et `server/account/account-deletion.spec.ts` (appels
directs de `createApp`) — aucune valeur attendue modifiée.

À faire au GREEN : `server/messages/message-rules.ts` (`pairOf`), `message-store.ts`
(`ConversationIdSchema`, `MessageIdSchema`, port, `CoMembership`, `createInMemoryMessageStore`),
`message-view.ts`, `message-routes.ts`, `server/db/drizzle-message-store.ts`, `schema.ts` +
`0012` par `pnpm db:generate`, `CoMembership` du store mémoire des groupes, `message.model.ts`,
montage et budget `message` (30/min) dans `app.ts`, `compose.ts`. Scaffold attendu au typecheck
(`tsconfig.server.json`, 8 erreurs, aucune autre) : `TS2307` × 5 (`message-store.js` × 3,
`message-rules.js`, `drizzle-message-store.js`), `TS2353` `messages` absent d'`AppDeps`, `TS7022` /
`TS7006` en cascade ; `tsconfig.spec.json` : `TS2307` `./message.model` ; `tsconfig.app.json`
vert. Lint : 207 `no-unsafe-*` + 1 `no-generated-empty-object-type` en cascade des types absents,
dans les seuls fichiers neufs ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-17 13:00, après `pnpm ng cache clean`, 11 failed / 2816 total ; fichiers en échec de
chargement : 3). Nature : `AssertionError` / `relation "conversations" does not exist` sur les 11
tests de migration (`expected [] to deeply equal […]`, `expected [Function] to throw …
conversations_pair_order_check but got 'relation "conversations" does not exist'`, journal sans
`0012_`) ; échec de chargement attendu, module sous test absent, de `message-rules.spec.ts`
(`./message-rules.js`), `message-store.spec.ts` (`./messages/message-store.js`) et
`message-routes.spec.ts` (`../db/drizzle-message-store.js`, par le harnais) : 5 + 52 + 40 tests
hors décompte jusqu'au GREEN. `ng test --include src/app/core/models/message.model.spec.ts` :
échec de construction attendu, `Could not resolve "./message.model"`. Aucune erreur de harnais.
Tests existants : 2805 / 2805 verts, identique à la référence prise avant RED (2805 passés, 86
fichiers).

Correction / adaptation (au GREEN) : deux oracles de `migrations.spec.ts` corrigés sur la forme que
Postgres rend réellement, sans relâcher le contrat — `messages_thread_idx` accepte `DESC` avec ou
sans ` NULLS FIRST` (`pg_get_indexdef` omet le défaut, comme pour `recipes_group_page_idx`), colonnes
et ordre `DESC` toujours exigés ; les deux `CHECK` sont désormais comparés à leur définition
**exacte** (`CHECK (((user_low COLLATE "C") < (user_high COLLATE "C")))`, `CHECK
(((char_length(body) >= 1) AND (char_length(body) <= 1000)))`), plus strict que la regex initiale
qui supposait un transtypage `::text` absent. Adaptation mécanique : `server/testing/test-app.ts`,
`server/testing/auth-spec-harness.ts`, `server/account/account-deletion.spec.ts` — 8 sites
repointés (store de messages mémoire, ou Drizzle dans les harnais Postgres de la suppression de
compte), aucune valeur attendue modifiée. Après coup : `pnpm typecheck` vert ; `pnpm run
test:server` le 2026-11-17 13:30 (après `pnpm ng cache clean`) : 2913 / 2913 verts, 89 fichiers.

### Tranche 3 — mes conversations et les non-lus (serveur)

Contrat fixé (types attendus du GREEN) : `list(viewer, { after, limit })` →
`KeysetPage<StoredConversationSummary>`, item `{ id, correspondent: { id, name }, lastMessage: {
excerpt, sentAt, senderId }, unread }` (sans `canWrite` : le plan ne l'expose pas dans la liste),
`next` = `{ createdAt: lastMessage.sentAt, id: <id de la conversation> }` du dernier item rendu ;
`markRead(id, viewer, through: Date)` → `boolean` ; `unreadCount(viewer)` → `{ count, more }` ;
`clampReadMark(through: Date, now: Date)` → `Date`. Extrait du store = 120 **points de code**
(`left(body, 120)` ; `'😀'.repeat(130)` → 120 émojis, pas 60) ; espaces repliés par la vue
(`'Ligne 1\n\n   Ligne 2'` → `'Ligne 1 Ligne 2'`). Non-lu = message du correspondant postérieur
strictement à la marque du lecteur (message à l'instant de la marque = lu). Vues :
`ConversationListPage = { items: [{ id, correspondentName, lastMessage: { excerpt, sentAt,
fromViewer }, unread }], nextCursor }` ; `PUT …/read` et `GET /api/messages/unread` → 200
`{ count, more }` (compte **global** du lecteur, toutes conversations).

**Pur** — `server/messages/message-rules.spec.ts` (+4) : `clampReadMark` passée, à l'instant
même, future d'une milliseconde et lointaine ramenées à maintenant.

**Contrat** — `server/message-store.spec.ts` (+21 × mémoire / Postgres, +4 Postgres seul) :
liste (vide sans conversation ; conversation sans message absente pour les deux ; item exact de
chaque côté, `unread` faux pour l'expéditeur, vrai pour le destinataire ; tri par dernier message,
une relance remonte en tête ; ex æquo par id de conversation décroissant ; curseur `limit=2` sur 3
→ `[2, 1]`, `next` exact, item final exact ; conversations d'autrui absentes ; extrait × 3 : 120
entier, 121 coupé, émojis en points de code ; lecture seule gardée avec son non-lu) ; marquer lu
(borne inclusive : 1 ms avant → 2, à l'instant → 1, au dernier → 0 et `unread` faux ; jamais en
arrière, nouveau message après la marque compté ; pour le seul lecteur, côté `low` puis côté
`high` ; `false` sans effet pour non-participant et conversation inconnue ; permis en lecture
seule) ; compte (0 ; ses propres messages jamais ; somme de toutes les conversations, lecteur
`high` dans l'une et `low` dans l'autre ; lecture seule comptée ; plafond 99 / `more` aux bornes
99, 100, 101). Postgres seul (journal des requêtes Drizzle) : **une** instruction pour une page de
liste (3 conversations, 6 messages : pas de N+1), une pour le compte, une pour le marquage ;
renommage du correspondant reflété dans la liste.

**Routes** — `server/messages/inbox-routes.spec.ts` (+37, `messagesScene`, horloge 09:00:30) :

- `GET /api/conversations` : 200 `application/json` `no-store`, liste vide pour Bob alors qu'une
  conversation Ana–Cléo existe ; conversation sans message absente ; corps exact pour Ana
  (`fromViewer: true`, `unread: false`) et Cléo (`fromViewer: false`, `unread: true`) ; extrait
  × 2 (130 → 120, espaces repliés) ; tri par dernier message ; 20 par défaut (22 conversations
  posées en base → 20 + 2, curseur nul à la fin, concaténation exacte) ; `limit=3` sur 7 →
  `[3, 3, 1]` sans doublon ni trou ; 400 × 10 (limites 0, 51, -1, 2.5, « dix » ; curseurs hors
  base64url, pas du JSON, sans date, vide, 201 caractères) ; lecture seule gardée, non-lu compris.
- `PUT /api/conversations/:id/read` : marque partielle → 200 `{ count: 2 }` (une autre
  conversation non lue comprise), complète → `{ count: 1 }`, la liste passe `unread: false` pour
  cette seule conversation ; marque future ramenée à l'horloge serveur (message à +5 s resté non
  lu) ; le compte de l'autre participant inchangé ; marque répétée puis plus ancienne → trois fois
  200 `{ count: 0 }` ; lecture seule → 200 ; 404 **identiques** (inconnue, d'autrui, non UUID),
  sans texte ni nom, compte de Cléo inchangé ; 400 × 4 (sans instant, « hier », date sans heure,
  nombre) ; budget `write` : une écriture `DELETE /api/me/favorites/:id` puis 59 marquages
  → 200, le suivant 429 (`RateLimit-Limit: 60`), autre IP 200.
- `GET /api/messages/unread` : 200 `application/json` `no-store` `{ count: 0, more: false }` ;
  reçus comptés, siens jamais (Ana 1, Cléo 2) ; lecture seule comptée ; 100 non lus →
  `{ count: 99, more: true }`.
- 401 sur les trois routes (`it.each`).

**Partagé** (`ng test`) — `src/app/core/models/message.model.spec.ts` (+13) :
`ConversationListQuerySchema` (défaut 20, 50 accepté, 0 / 51 / curseur vide / 201 refusés),
`ConversationSummarySchema` (ligne exacte, extrait 120 accepté / 121 refusé),
`ConversationListPageSchema`, `MarkReadSchema` (ISO à la milliseconde ; absent, « hier », date sans
heure refusés). `src/app/core/models/unread-messages.model.spec.ts` (+7, neuf) : `UNREAD_CAP = 99`,
`UnreadCountSchema` (0 / 99 + `more` acceptés ; 100, -1, 2.5, `more` absent refusés).

Harnais (qa) : `server/testing/messages.ts` — `pgliteMessageHarness` exporté, avec `db` et
`statements` (journal Drizzle des instructions) ; `conversationListPath`, `conversationReadPath`,
`unreadMessagesPath` ; `seedCorrespondences(db, viewerId, count, newestAt)` (comptes,
conversations et un message du correspondant posés en base, du plus récent au plus ancien).

Sweeps : aucun contrat existant ne change de valeur ; aucun état seedé ne change de sens
(`low_read_at` / `high_read_at` existent depuis `0012`, jamais lus jusqu'ici) ; garde d'inventaire
`group-recipe-reads.spec.ts` inchangée (aucune route de T3 ne lit de recette, motif
`READS_RECIPES` sans `/api/conversations` ni `/api/messages`) ; aucune doublure de `MessageStore`
écrite à la main dans les suites (mémoire et Drizzle seulement) ; aucune migration (index de `0012`
suffisants), donc aucun oracle `pg_get_indexdef` / `pg_get_constraintdef` neuf.

À faire au GREEN : `clampReadMark` ; `list`, `markRead`, `unreadCount` du port, mémoire (extrait
en points de code) et Drizzle (`LATERAL … LIMIT 1`, compte `LIMIT 100`) ; `toConversationSummaryView`
(espaces repliés) ; `ConversationSummarySchema`, `ConversationListPageSchema`,
`ConversationListQuerySchema`, `MarkReadSchema` dans `message.model.ts` ;
`src/app/core/models/unread-messages.model.ts` ; les trois routes, `writeLimit` passé à
`messageRoutes`. Scaffold attendu au typecheck : `tsconfig.server.json` 52 erreurs, toutes
`TS2339` `list` / `markRead` / `unreadCount` absents de `MessageStore`, `TS7006` en cascade et
`TS2305` `clampReadMark` ; `tsconfig.spec.json` : `TS2724` / `TS2305` × 4 (`message.model`),
`TS2307` `./unread-messages.model` ; `tsconfig.app.json` vert. Lint : 125 `no-unsafe-*` en cascade
des types absents, dans les seules suites touchées ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-17 14:13, après `pnpm ng cache clean`, 87 failed / 3000 total ; 3 fichiers en échec, 87
réussis). Nature : routes absentes → `AssertionError` (404 reçu au lieu de 200 / 400 / 401, corps
problème au lieu de `{ count, more }` ou de la liste) ou `ZodError` du harnais en lisant une liste
dans un corps 404 (37) ; méthodes du port absentes → `TypeError: messages.list | markRead |
unreadCount is not a function` (46) ; `TypeError: clampReadMark is not a function` (4). Aucune
erreur de harnais. Tests existants : 2913 / 2913 verts, identique à la référence de la tranche 2.
`ng test --include` des deux specs partagées : échec de construction attendu (`TS2724` / `TS2305`
sur `message.model`, `TS2307` `./unread-messages.model`).

Correction (au GREEN) : schéma de lecture `ListSchema` de `inbox-routes.spec.ts` passé de
`z.object` à `z.looseObject` pour ses items (`z.object` retirait `correspondentName`, `lastMessage`
et `unread`, que deux tests comparent) ; aucune valeur attendue modifiée. Les autres schémas de
lecture des harnais T2 / T3 n'extraient que `id` ou un compte, sans perte pour une assertion.
`pnpm run test:server` le 2026-11-17 14:37 (après `pnpm ng cache clean`) : 3000 / 3000 verts,
90 fichiers.

### Tranche 4 — citer une recette (serveur)

Contrat fixé (types attendus du GREEN) : `RecipeStore.listVisibleAmong(ids: readonly string[],
scope: ListScope)` → `StoredRecipe[]`, **une** instruction SQL quel que soit le nombre d'ids, recettes
lisibles dans `scope` (prédicat unique `canReadRecipe` / `recipeVisibleTo`), **dans l'ordre de
première apparition dans `ids`**, chacune une fois, ids inconnus ignorés, chaque recette identique à
`getById(id, scope)` (nom courant du groupe compris). Admin lu par `listScopeOf` → `moderator` :
comme un membre pour l'audience (ni privée d'autrui, ni groupe dont il n'est pas membre), masquage
ignoré comme dans son propre catalogue (prédicat appliqué tel quel, ADR-0020 décision 5 ; aucune
lecture `unrestricted`). Vues : `CitationSchema = { kind: 'recipe', recipeId } | { kind:
'unavailable' } | null` (variante `unavailable` sans aucun autre champ en sortie) ; `MessageSchema`
gagne `citation` (requis, `null` sans citation) ; `ThreadPage` gagne `recipes` (recettes citées
lisibles par le **lecteur**, distinctes, chacune = son entrée de `GET /api/recipes` pour ce lecteur)
; `SentMessage = { item, recipes }` (`recipes.max(1)`). Envoi : `404 → 409 → 422
RECIPE_UNAVAILABLE` (corps identique pour inconnue, privée d'autrui, groupe non partagé, masquée
d'autrui, groupe quitté), rien d'écrit.

**Changement de contrat de T2 (annoncé au plan, recalibration des attendus)** —
`server/messages/message-routes.spec.ts`, 5 tests : chaque `items[]` attendu gagne `citation: null`,
chaque fil attendu gagne `recipes: []`, la réponse d'envoi attendue gagne `citation: null` et
`recipes: []`. Aucune autre valeur modifiée, aucune assertion ajoutée ni retirée ; ce n'est pas une
adaptation mécanique : ces 5 tests rougissent pour la bonne raison (vue T2 sans `citation` /
`recipes`).

**Contrat** — `server/group-audience.spec.ts` (+12 × mémoire / Postgres, +1 Postgres seul) :
matrice des 7 lecteurs × 4 recettes (publique, publique masquée, de groupe, de groupe masquée) en
ordre exact ; ordre de la demande, doublons et id inconnu ; égalité avec `getById` après renommage du
groupe ; liste vide ; recette devenue privée au départ de son autrice (rendue à Cléo seule, ni à Ana
ni à Admin Martin en `moderator`) ; recette d'un autre groupe (Bob oui, Cléo non). Postgres seul :
5 ids → **une** instruction (journal Drizzle). **Type** — `server/moderation/read-scope.spec.ts`
(+1) : `listVisibleAmong` épinglé sur `ListScope` (`UNRESTRICTED_SCOPE` déjà exclu de `ListScope`).

**Citations** — `server/messages/message-citations.spec.ts` (+22, `citationScene` : PGlite,
auth + groupes + messagerie + recettes Drizzle sur la même base, horloge 09:00:30). Ana (Famille
Martin avec Cléo et Admin Martin, administrateur ; Voisins avec Bob), Bob (Amis du jeudi) ;
conversations Ana–Cléo, Ana–Bob, Ana–Admin Martin.

- Lecture du fil (17, `it.each`) : publique × 3 conversations ; publique masquée × 3 (Admin Martin
  la voit, Cléo et Bob non) ; de « Famille Martin » × 3 (Bob non) ; privée de l'expéditrice × 2 ;
  privée de Cléo citée par Cléo ; supprimée après l'envoi ; de groupe devenue privée ; groupe quitté
  par Cléo ; masquée après l'envoi × 2. Pour **chaque** participant : `items` exact (`citation`
  `{ kind: 'recipe', recipeId }` ou `{ kind: 'unavailable' }`), `recipes` = `[entrée du catalogue
du lecteur]` ou `[]` ; si illisible, le texte de la réponse ne contient ni l'id, ni le titre, ni
  l'URL de photo.
- Pas de N+1 : 5 messages (tarte, gratin, tarte, privée d'Ana, sans citation) → lecture du fil par
  Cléo : **une** instruction `from "recipes"` (journal Drizzle), `recipes` = {tarte, gratin} sans
  doublon, citations attendues.
- Envoi : 201 exact (`citation` + recette jointe = entrée du catalogue d'Ana) ; 422
  `RECIPE_UNAVAILABLE` aux corps identiques pour inconnue / privée de Cléo / du groupe de Bob /
  publique masquée de Cléo, sans titre ni photo, 0 message en base ; Admin Martin citant une recette
  privée d'Ana → 422, 0 message ; recette d'un groupe quitté (Admin Martin, conversation avec Bob) →
  422, 0 message.

**Garde d'inventaire** — `server/recipes/group-recipe-reads.spec.ts` : `READS_RECIPES` couvre
`/api/conversations/:id/messages` (ancré, la future route de suppression d'un message n'y entre pas)
; `GET` et `POST` déclarés ligne 14, `swept: false`, balayage renvoyé à `message-citations.spec.ts`.
Test vert au RED comme après (les deux routes existent depuis T2) : c'est un piège à routes futures,
pas un comportement de T4.

**Partagé** (`ng test`) — `src/app/core/models/message.model.spec.ts` (+10) : `CitationSchema`
(lisible, indisponible dépouillée de `recipeId` / `title` / `imageUrl`, `null`, refus sans
identifiant et genre inconnu), `MessageSchema` (citation portée, champ requis),
`ThreadPageSchema` (`recipes` joint, requis), `SentMessageSchema` (1 recette acceptée, 2 refusées).

Harnais (qa) : `server/testing/messages.ts` — `citationScene` (journal `statements`),
`sendMessage(session, id, body, recipeId = null)` ; `server/testing/group-audience.ts` —
`statements` sur `pgliteAudienceHarness`.

Sweeps : contrat changé (`MessageSchema`, `ThreadPageSchema`, `SentMessageSchema`) cherché dans
`server/**` et `src/**` (`MessageSchema|ThreadPage|SentMessage|fromViewer|CitationSchema`) :
`message-routes.spec.ts` recalibré ci-dessus ; `inbox-routes.spec.ts` (résumés de liste,
`fromViewer` de `lastMessage`, non concernés) et `message-store.spec.ts` (`StoredMessage.recipeId`
inchangé) intacts ; aucun consommateur front encore. État seedé dont le sens change :
`messages.recipe_id` stocké sans contrôle en T2 — seules les suites qui l'écrivent non nul
(`message-store.spec.ts`, « `recipeId` gardé tel quel ») portent sur le store, dont le contrat ne
change pas. Aucune constante recalibrée.

À faire au GREEN : `listVisibleAmong` (port, mémoire, Drizzle) ; `CitationSchema`, `citation`,
`recipes` dans `message.model.ts` ; `toMessageView` / `toThreadPageView` avec citations ; contrôle à
l'envoi et réponse `{ item, recipes }` dans `message-routes.ts` (`listScopeOf` du `Viewer`). Scaffold
attendu au typecheck : `tsconfig.server.json` 14 erreurs (`TS2339` `listVisibleAmong` × 9, `TS7006`
× 5 en cascade) ; `tsconfig.spec.json` : `TS2305` `CitationSchema` ; `tsconfig.app.json` vert. Lint
: `no-unsafe-*` en cascade dans `group-audience.spec.ts`, `read-scope.spec.ts`,
`message.model.spec.ts` ; fichiers neufs et harnais sans erreur ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-17 15:06, après `pnpm ng cache clean`, 52 failed / 3047 total ; 3 fichiers en échec, 88
réussis). Nature : `TypeError: harness.recipes.listVisibleAmong is not a function` (25,
`group-audience.spec.ts`) ; `AssertionError` (27) — fils sans `citation` / `recipes` (17 + 5
recalibrés), réponse d'envoi sans `citation` / `recipes` (1), 201 reçu au lieu de 422 (3), aucune
lecture `from "recipes"` au lieu d'une (1). Aucune
erreur de harnais. Tests existants : 2995 / 2995 verts = référence T3 (3000) moins les 5 recalibrés.
`ng test --include src/app/core/models/message.model.spec.ts` : échec de construction attendu
(`TS2305` `CitationSchema`).

Adaptation (au GREEN) : `server/images/recipe-photo-lifecycle.spec.ts` (`storeWithFailingWrite`) et
`server/images/uploads.spec.ts` (`storeFailingOnCreate`) — 2 doublures de `RecipeStore` complétées
par `listVisibleAmong: (ids, scope) => healthy.listVisibleAmong(ids, scope)` (délégation au store
sain, `TS2741` levé), aucune valeur attendue modifiée ; aucune autre doublure du port (recherche
`implements` / `: RecipeStore = {` / `satisfies` / `Pick` / `Partial` sur `server/` et `scripts/`).
`pnpm typecheck` vert ; `pnpm run test:server` le 2026-11-17 15:22 (après `pnpm ng cache clean`) :
3047 / 3047 verts, 91 fichiers.

### Tranche 5 — supprimer, effacement du compte, conservation (serveur + exploitation)

Contrat fixé (types attendus du GREEN) : `MessageIdSchema` **exporté** de `message-store.ts` ;
`remove(id, messageId, actor)` → `{ kind: 'removed' | 'not-found' | 'not-author' }` (`not-found` pour
non-participant, message inconnu, message d'une **autre** conversation, conversation inconnue, message
déjà retiré ; permis en lecture seule) ; `eraseParticipant(userId)` → `void`, idempotent, conversations
du compte et tous leurs messages, des deux côtés ; `retentionCutoffs(nowMs: number)` →
`{ messagesBefore: Date, emptyConversationsBefore: Date }` (année civile UTC par `setUTCFullYear`,
milliseconde gardée ; `nowMs − 86 400 000`) ; `purge(cutoffs)` → `{ messages, conversations }`, seuils
**stricts** (`created_at < seuil` : un message ou une conversation vide posés au seuil même restent),
messages d'abord puis conversations vides (une conversation ancienne dont tous les messages expirent
part au même passage) ; la conversation mémoire garde l'instant `at` de son ouverture ;
`runRetention({ store: Pick<MessageStore, 'purge'>, clock: Clock })` (`server/messages/retention.ts`)
→ le rapport, exactement deux comptes ; `ErasurePorts.messages: Pick<MessageStore, 'eraseParticipant'>`.
Route `DELETE /api/conversations/:id/messages/:messageId` (budget `write`) : 204 corps vide ; 403
`problemResponse(403, 'MESSAGE_AUTHOR_ONLY')` sans le texte ; 404 **identiques** (corps comparés) ; 401.

**Pur** — `server/messages/message-rules.spec.ts` (+4, `it.each`) : `retentionCutoffs` à la
milliseconde ; 2028-03-01 → 2027-03-01 (année civile, 365 jours donneraient le 2) ; 29 février →
1ᵉʳ mars de l'année précédente ; passage d'année.

**Contrat** — `server/message-store.spec.ts` (+17 × mémoire / Postgres, +3 Postgres seul) :
supprimer (auteur → retiré des deux fils ; correspondant → `not-author`, rien retiré ; auteur en lecture
seule ; `not-found` × 4 en `it.each` — non-participant, message inconnu, message d'une autre
conversation, conversation inconnue — les deux fils intacts ; déjà retiré ; liste revenue au message
précédent, non-lu décompté ; seul message retiré → conversation absente des deux listes, 0 non-lu) ;
effacer un participant (conversations du compte effacées pour les deux, en-tête `null`, pages vides ;
conversation Cléo–Bob et non-lus des autres intacts — Cléo 2 → 1, Bob 1 → 0 ; relance et compte sans
conversation sans erreur) ; purger (message à `messagesBefore − 1 ms` parti, au seuil gardé ;
conversation vide ouverte 1 ms avant `emptyConversationsBefore` partie, au seuil gardée, ancienne active
intacte ; conversation ancienne aux messages tous expirés partie au même passage `{ 2, 1 }` ; second
passage `{ 0, 0 }`). Postgres seul : suppression en **une** instruction ; `eraseParticipant` relu en
base (`conversations` = [Cléo–Bob], `messages` = [« Bob à Cléo »]) ; purge en **deux** instructions
(`{ messages: 3, conversations: 1 }`).

**Conservation** — `server/messages/retention.spec.ts` (+2, neuf) : horloge figée en 2031 (une purge
lisant l'horloge système ne trouverait rien) ; store mémoire ; rapport exact `{ messages: 1,
conversations: 1 }`, message anniversaire gardé, conversation vide de 24 h pile gardée ; rien d'expiré
→ `{ 0, 0 }`.

**Routes** — `server/messages/message-removal-routes.spec.ts` (+9, neuf, `messagesScene`, horloge
09:00:30) : 204 vide, disparu des deux fils ; auteur en lecture seule 204 ; 403 `MESSAGE_AUTHOR_ONLY`
sans texte, rien retiré ; 404 identiques × 6 (message inconnu, d'une autre conversation, conversation
inconnue, d'autrui, conversation non UUID, message non UUID), sans texte ni nom, trois fils intacts ;
404 au second `DELETE` ; liste du correspondant revenue à « Un », non-lus 1 ; seul message → listes
vides, non-lus 0 ; 401 sans rien retirer ; budget `write` : une écriture favoris + un 204 + 58 × 404,
puis 429 (`RateLimit-Limit: 60`), autre IP 404.

**Administration (CA9)** — `server/messages/admin-message-access.spec.ts` (+2, neuf) : énumère
`app.routes` sous `/api/admin/` : aucune ne porte sur conversations / messages ; chaque `GET`
appelée par un admin **participant** d'une conversation (deux secrets échangés) ne rend aucun des deux
textes.

**Effacement du compte** — `server/account/account-erasure.spec.ts` (+4 × mémoire / Postgres,
appel direct sans suppression du compte, donc sans cascade) : conversations d'Ana effacées pour Cléo et
Bob ; Cléo–Bob et non-lus intacts ; relance ; reprise après `eraseParticipant` seul (favoris effacés
ensuite). `server/account/account-deletion.spec.ts` (+1 × mémoire / Postgres, `DELETE /api/auth/delete-user`) :
liste de Cléo = [Cléo–Bob], fil Ana–Cléo 404, non-lus 1. `server/admin/admin-account-delete.spec.ts`
(+1, `DELETE /api/admin/accounts/:id`) : liste de Carl = [Carl–Dora], fil 404, lignes relues en base.

Harnais (qa) : `server/testing/messages.ts` — `conversationMessagePath(id, messageId)`.

Garde d'inventaire `group-recipe-reads.spec.ts` : **inchangée** — `READS_RECIPES` est ancré
(`conversations\/:id\/messages$`), la route de suppression n'y entre pas et ne lit aucune recette.

Garde statique du workflow : **non écrite** — le plan (§ 2, § 8, § 9) ne la prévoit pas ; script et
workflow restent hors suite (premier passage manuel après fusion, § 8 « Hors suite »).

Verts au RED, par construction (5) : les 404 identiques de la suppression (aucune route : 404
générique — piège à route future qui fuirait) ; les deux tests CA9 (piège à route d'administration
future) ; suppression de compte Postgres par l'utilisateur et par l'admin (la cascade de `0012` efface
déjà ; le comportement est porté par les variantes mémoire et l'appel direct d'`eraseAccountData`, qui
échouent).

Sweeps : contrat changé (`MessageStore` + 3 méthodes, `ErasurePorts.messages`) cherché sur `server/`
et `scripts/` (`implements | : MessageStore = { | satisfies | Pick<MessageStore | Partial<MessageStore |
eraseAccountData(`) : aucune doublure du port ; appels d'`eraseAccountData` — `account-erasure.spec.ts`
(harnais adapté), `account-deletion.spec.ts` (`AccountData.messages` déjà passé), `admin-account-delete.spec.ts`
(adapté), `compose.ts` (GREEN). État seedé dont le sens change : `conversations.created_at` et
`messages.created_at` deviennent des seuils de purge, mais seule une purge explicite les lit : aucune
suite existante ne l'appelle. Aucune constante recalibrée.

Adaptation mécanique : `server/account/account-erasure.spec.ts` (`ErasureHarness.messages`, mémoire et
Drizzle), `server/admin/admin-account-delete.spec.ts` (`erasureScene` : `createDrizzleMessageStore(db)`
passé à `buildTestApp` et à `eraseAccountData`, au lieu du store mémoire par défaut que nul test n'y
lisait) — 4 sites repointés, aucune valeur attendue modifiée.

À faire au GREEN : `retentionCutoffs` ; `remove`, `eraseParticipant`, `purge` (port, mémoire avec
`createdAt` de conversation, Drizzle) ; `MessageIdSchema` exporté ; `server/messages/retention.ts`
(`runRetention`) ; route `DELETE` (`writeLimit`, 204 / 403 / 404) ; étape `messages.eraseParticipant`
dans `eraseAccountData` + `compose.ts` ; `scripts/purge-expired-messages.mts`,
`.github/workflows/messages-retention.yml` (hors suite). Scaffold attendu au typecheck :
`tsconfig.server.json` 29 erreurs, aucune autre — `TS2339` `remove` × 12 / `eraseParticipant` × 7 /
`purge` × 6, `TS2459` `MessageIdSchema` non exporté, `TS2353` `messages` absent d'`ErasurePorts`,
`TS2307` `./retention.js`, `TS2305` `retentionCutoffs` ; `tsconfig.spec.json` et `tsconfig.app.json`
verts. Lint : 37 `no-unsafe-*` en cascade des types absents, dans les seules suites touchées ; format
vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-17 15:59, après `pnpm ng cache clean`, 58 failed / 3110 total ; 6 fichiers en échec, 88
réussis). Nature : méthodes du port absentes → `TypeError: messages.remove | purge | eraseParticipant
is not a function` (37, `message-store.spec.ts` et 2 reprises d'`account-erasure.spec.ts`) dont 2
`Cannot read properties of undefined (reading 'parse')` (`MessageIdSchema` non exporté, lu dans le
test, pas au chargement) ; `TypeError: retentionCutoffs is not a function` (4) ; `AssertionError` (15)
— route absente, 404 reçu au lieu de 204 / 403 / 401 / 429 (8), conversations d'Ana encore présentes
après `eraseAccountData` (6) et après suppression de compte en mémoire (1). Échec de chargement attendu,
module sous test absent : `retention.spec.ts` (`./retention.js`), 2 tests hors décompte. Aucune erreur
de harnais. Tests existants : 3047 / 3047 verts = référence T4 (3052 passés = 3047 + 5 verts par
construction).

### Tranche 6 — « Messages » et la pastille (front)

Contrat fixé ici (le plan laisse ouverts ces détails) :

- `unreadBadge(count: UnreadCount | null)` → `{ text, label } | null` : `null` pour `null` et 0 ;
  `{ '1', ', 1 message non lu' }`, `{ '3', ', 3 messages non lus' }`, `{ '99', ', 99 messages non
lus' }`, `more` → `{ '99+', ', plus de 99 messages non lus' }`.
- `toConversationRow(summary, nowMs)` → `{ id, correspondentName, excerpt, sentAt, sentAgo,
sentAtExact, unreadLabel }` : `excerpt` préfixé « Vous : » si `fromViewer` ; `sentAgo` =
  `relativeTime`, `sentAtExact` = `exactDateTime` ; `unreadLabel` = « Non lu » si et seulement si
  `unread` (indépendant de `fromViewer`), sinon `null`. `mergeConversationPages(shown, page)` :
  page ajoutée à la suite, une conversation déjà affichée garde sa place et sa version.
- `UnreadMessagesGateway.count()` → `GET /api/messages/unread` (Zod) ; `MessagesGateway.list(cursor:
string | null)` → `GET /api/conversations?limit=20[&cursor=…]` (Zod).
- `UnreadMessagesStore` (`features/messages/unread-messages.store.ts`) : `count: Signal<UnreadCount
| null>`, `badge: Signal<… | null>`, `refresh(): Promise<void>` (exclusif), `accept(count)`.
  « Retour sur l'onglet » = événement `visibilitychange` avec `document.visibilityState ===
'visible'`, relu si la dernière **tentative** date d'au moins 60 000 ms (horloge `Date.now`, donc
  `Clock` par défaut ; les faux timers la pilotent).
- Menu : lien `/messages` du bloc connecté, avant « Mon compte », icône `chat-circle` décorative ;
  pastille `aria-hidden` ; nom accessible exact « Messages » + texte lu (« Messages, 3 messages non
  lus ») ; aucun `aria-live` ni `role="status"` dans ou autour du lien.
- Page `/messages` : `<section>` nommée par son `h1` « Messages » (région) ; statut « Chargement des
  conversations… » ; une `<li>` par conversation, un seul lien `/messages/:id` par ligne, nom du
  correspondant, extrait et « Non lu » chacun en nœud texte direct d'un élément, `<time datetime
title>` au texte relatif ; vide : « Vous n’avez encore aucune conversation. Écrivez à un membre
  depuis la page d’un de vos groupes. » (un seul élément) + lien « Mes groupes » → `/groupes` ;
  échec : `role="alert"` « Vos conversations n’ont pas pu être chargées. » + « Réessayer », sans
  toast ; « Afficher plus de conversations » (curseur, exclusif, focus sur le premier lien ajouté,
  échec → toast `failureNotice`, liste gardée). Rubrique du compte « Messages » → `/messages`, icône
  `chat-circle`, après « Mes groupes ».

**Pur** (carve-out) — `features/messages/domain/unread-badge.spec.ts` (+6) : bornes `null`, 0, 1,
3, 99, `more`. `domain/conversation-row.spec.ts` (+6) : ligne exacte d'un reçu non lu (« il y a 5
minutes », « 17 novembre 2026 à 09:55 ») ; « Vous : » et lu (« hier ») ; « Non lu » gardé quand le
dernier message est le sien ; fusion à la suite, doublon écarté (version affichée gardée), première
page.

**Gateways** — `infra/http-unread-messages.gateway.spec.ts` (+3) : adresse exacte, `{ 99, more }`
rendu ; rejet Zod × 2 (100, `more` absent). `infra/http-messages.gateway.spec.ts` (+3) : première
page `{ cursor: null, limit: '20' }`, page suivante au curseur, rejet Zod.

**Store** — `features/messages/unread-messages.store.spec.ts` (+17, `vi.useFakeTimers` posé avant
toute création, `document.visibilityState` piloté, `HttpTestingController`) : lecture unique au
démarrage connecté (compte et pastille), rien avant la réponse ; aucune lecture anonyme (échéance,
retour d'onglet) ; lecture à la connexion suivante ; échéance 10 min (599 999 ms : rien, 600 000 :
une, puis la suivante), rien onglet caché ; retour d'onglet borné (59 999 ms : rien, 60 000 : une ;
deux retours rapprochés : une ; passage en arrière-plan : rien) ; déconnexion (`null`, plus aucune
lecture) ; échec × 2 (500, réseau) : compte et pastille gardés, aucune notification ; rattrapage à
l'échéance suivante (`99+`) ; exclusivité (une seule requête en vol malgré `refresh()` + échéance) ;
`refresh()` après réponse ; `accept` sans relecture ; aucune `PendingTasks` propre (`add` appelé une
seule fois = la tâche de `HttpClient`, `run` jamais).

**Menu** — `ui/messages-link.spec.ts` (+11, shell complet par `openAccountApp`) : pastille × 4
(`it.each` 1, 3, 99, 99 + `more`, nom accessible exact) ; 0 → aucune pastille, nom « Messages » ;
`href`, icône, ordre avant « Mon compte » ; aucune région live ; clic → `/messages` et son `h1` ;
visiteur : ni lien ni lecture (journal `HttpBackend`) ; déconnexion → lien retiré ; axe.

**Page** — `ui/conversations-page.spec.ts` (+27, shell complet, `Clock` figée à 09:00:30) : visiteur
→ `/connexion?returnUrl=%2Fmessages`, puis ramené ; `h1` unique dans sa région ; landmarks du
shell seuls ; première page `limit=20` sans curseur ; chargement (statut, sans liste) ; ordre servi
; un lien par ligne vers `/messages/:id` ; ligne reçue non lue (nom, extrait, « Non lu »,
`datetime`, `title`, « il y a 5 minutes ») ; « Vous : » + lue (« hier ») ; « Non lu » des seules
non lues ; clic → navigation vers `/messages/:id` (`navigateByUrl` espionné : la page de
conversation n'existe qu'en tranche 7) ; vide (texte, lien « Mes groupes » et son aboutissement) ;
échec × 2 (alerte, sans toast) puis « Réessayer » ; « Afficher plus » (deux pages puis fin, curseur
et `limit`, doublon écarté, focus, double clic, échec puis reprise) ; axe sur chargement, liste,
vide, échec.

**Routes** — `app.routes.spec.ts` (+2) : `messages` en `loadChildren`, `canActivate:
[requireSession]`, avant `**`.

**Changement de contrat (rubrique « Messages » du compte)** — sweep `Rubriques du compte` / `'Mes
groupes'` / `users-three` sur `src/**` : `account-page.spec.ts` (2 recalibrés : liste admin + 6
liens, `href`, icônes ; +1 aboutissement vers `/messages`) et `app-icons.spec.ts` (2 recalibrés :
`['chat-circle']` en sixième rubrique). Les autres suites ne lisent que la rubrique active
(`aria-current`) : intactes.

**Adaptation mécanique (servir `GET /api/messages/unread`)** : `account/testing/account-app.harness.ts`
(`answerBackground` : `{ count: 0, more: false }` par défaut ; un test qui veut un autre compte le
sert en arrivée), `app.spec.ts` (3 sites : `startAppAt`, connexion depuis la fenêtre d'ajout,
`startLoading`), `components/navbar/navbar.spec.ts` (`answerCatalogue`) — 5 sites, aucune valeur
attendue modifiée, aucune assertion ajoutée ni retirée. **Due au GREEN** (import de modules absents) :
`{ provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway }` dans les fournisseurs de
`navbar.spec.ts` (`renderNavbar`) et `app.spec.ts` (`describe('App')` et `bootAppAt`), qui rendent
le menu hors `appConfig` ; le déplacement `git mv` de `relative-time.ts` **et** de son spec vers
`core/time/` (aucun test de T6 ne l'importe).

Sweeps : contrat changé — rubriques du compte (ci-dessus). État seedé dont le sens change : toute
session connectée seedée dans une suite qui rend le shell ou la navbar émet désormais une lecture
des non-lus — couvert par l'adaptation des trois harnais (toutes les suites `openAccountApp`,
`startAppAt`, `renderNavbar`) ; `auth-page.harness.ts` (`RouterTestingHarness`, sans shell) et les
journaux `recordRequests` (filtrés par prédicat) non concernés. Aucune constante recalibrée.

Vert au RED, par construction (1) : visiteur sans lien ni lecture (piège à régression).

Scaffold dû au GREEN : `tsconfig.spec.json` 28 erreurs, toutes dans les 5 specs neuves de modules
absents — `TS2307` × 7 (`./unread-badge`, `./conversation-row`, `./http-messages.gateway`,
`./http-unread-messages.gateway` × 2, `./domain/unread-messages.gateway`, `./unread-messages.store`),
`TS18046` × 21 en cascade ; `tsconfig.app.json` vert ; lint : 53 `no-unsafe-*` en cascade dans ces
5 specs seules ; format vert. Ces 5 specs (35 tests) sont exclues du run jusqu'au GREEN (le
constructeur Angular type-checke les specs). À faire au GREEN : les modules ci-dessus,
`messages.routes.ts` (`''` au moins, fournisseur `MessagesGateway`), `ConversationsFacade`,
`ConversationsPage`, `ConversationList`, `MessagesLink` dans la navbar, rubrique du compte,
fournisseur racine dans `app.config.ts`, icônes `chat-circle` / `chat-circle-fill` (`pnpm
icons:build`), route `messages` ; bundle initial mesuré.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude` des
5 specs ci-dessus le 2026-11-17 16:44, après `pnpm ng cache clean` : front 44 failed / 2782 total ;
5 fichiers en échec, 114 réussis). Nature : 35 × `Expected one matching request for criteria
"Match by function: isUnreadMessagesRead" | "Match by function: ", found none` (assertion de
`HttpTestingController` : ni lecture des non-lus, ni lecture des conversations) ; 1 ×
`expected '/' to be '/connexion?returnUrl=%2Fmessages'` et 1 × titre « Connexion » introuvable
(route absente, repli `**`) ; 2 × `AssertionError` sur la route `messages` absente ; rubriques
recalibrées × 4 — liste admin (5 liens au lieu de 6), lien « Messages » introuvable, icônes de
rubriques × 2 (5 au lieu de 6) ; 1 × lien « Messages » introuvable (aboutissement). Aucune erreur de harnais.
Tests existants : tous verts (2738 passés = 2741 de la tranche 5 − 4 recalibrés + 1 vert par
construction). Serveur : `pnpm run test:server` le 2026-11-17 16:45 : 3112 / 3112 verts, 94 fichiers (= référence T5) ; `tsconfig.server.json` vert.

Correction / adaptation (au GREEN) : adaptation mécanique due — `{ provide: UnreadMessagesGateway,
useClass: HttpUnreadMessagesGateway }` ajouté à `renderNavbar` (`navbar.spec.ts`), à `describe('App')`
et à `bootAppAt` (`app.spec.ts`), 3 sites, aucune valeur attendue modifiée (8 NG0201 et 48 erreurs non
gérées levés). Correction d'oracle dans `unread-messages.store.spec.ts` (« n’ouvre aucune tâche en
attente pour la relecture de fond ») : `[add, run]` attendu `[0, 0]` au lieu de `[1, 0]` —
`provideHttpClientTesting()` fournit `REQUESTS_CONTRIBUTE_TO_STABILITY: false`, `HttpClient` n'ouvre donc
aucune tâche en test ; toute tâche observée viendrait du store. Discriminance prouvée par mutation
temporaire du store (`PendingTasks.add()` autour de la lecture) : `expected [ 1, +0 ] to deeply equal
[ +0, +0 ]`, store restauré à l'identique (SHA-256 `5cf94686…7f06cc` vérifié). `pnpm run test` complet
le 2026-11-17 17:16 (après `pnpm ng cache clean`) : 2817 / 2817 verts, 124 fichiers, aucune erreur non
gérée ; `tsconfig.spec.json` vert, lint et format verts sur les fichiers touchés.

### Tranche 7 — ouvrir, lire et écrire une conversation (front)

Contrat fixé ici (le plan laisse ouverts ces détails) :

- `MessagesGateway` gagne `open(recipientId) → Observable<{ id }>` (`POST /api/conversations`, corps
  `{ recipientId }`), `thread(id, cursor: string | null) → Observable<ThreadPage>` (`GET
/api/conversations/:id/messages?limit=30[&cursor=…]`, id par `encodeURIComponent`), `send(id,
SendMessageInput) → Observable<SentMessage>` (corps `{ body, recipeId }`), `markRead(id, through:
string) → Observable<UnreadCount>` (`PUT …/read`, corps `{ through }`) ; Zod sur chaque réponse.
- `domain/message-thread.ts` : `threadOf(page)`, `withOlderPage(state, page)`, `withSent(state,
message)`, `chronological(state) → readonly Message[]` ; seul `state.nextCursor` est lu hors de ces
  fonctions (forme interne libre). Fil = ordre servi inversé, sans retri ; page plus ancienne placée
  avant, doublon écarté, curseur adopté ; message envoyé à la fin, curseur inchangé ; jamais de
  mutation. `toMessageRow(message, correspondentName, nowMs)` → `{ id, author ('Vous' | nom), body,
fromViewer, sentAt, sentAgo, sentAtExact }` (`toEqual` : la tranche 8 recalibre en y ajoutant la
  citation).
- `/messages/:id` : `<section>` nommée par son `h1` « Conversation avec {nom} » (focalisé à
  l'arrivée) ; statut « Chargement de la conversation… » ; `<ol aria-label="Messages">` du plus
  ancien au plus récent, une `<li>` par message dont les seuls nœuds texte hors `<time>` et boutons
  sont l'auteur (« Vous » / nom) et le corps (nœud texte direct, interpolé) ; `<time datetime
title>` au texte relatif ; vide : « Aucun message pour l’instant. » sans liste ; « Afficher les
  messages précédents » (curseur, exclusif, focus dans la première `<li>` ajoutée, échec → toast
  `failureNotice`, fil gardé) ; 404 : région réduite à `h1` « Conversation introuvable » focalisé +
  lien « Mes messages » → `/messages`, sans toast ; échec : `role="alert"` « Cette conversation n’a
  pas pu être chargée. » + « Réessayer », sans toast ni champ ; lecture seule : « Vous ne partagez
  plus de groupe avec {nom} : vous pouvez relire cette conversation, mais plus y écrire. » à la place
  du champ et du bouton.
- Marquage lu : à la première page reçue contenant un message du correspondant, **un** `PUT …/read`
  avec `through` = `sentAt` du plus récent message **reçu** ; réponse → `UnreadMessagesStore.accept`
  (pastille du menu à jour) ; en échec, pastille gardée, aucune notification ; aucun marquage pour
  un fil sans message reçu, une 404, une page précédente, un envoi.
- Composeur : `textarea` « Votre message », `aria-describedby` = compteur `n/1000` (unités UTF-16)
  - erreur ; bouton `submit` « Envoyer » (`aria-busy="true"` en vol) ; erreurs « Écrivez votre
    message. » (vide, espaces) et « Le message ne doit pas dépasser 1 000 caractères. » (1 001,
    501 émojis), `aria-invalid`, focus sur le champ, rien d'envoyé ; corps `{ body, recipeId: null }` ;
    succès → message à la fin du fil, champ vidé, compteur `0/1000`, focus sur le champ, région
    `role="status"` présente **dès l'arrivée** (vide) puis « Message envoyé. », aucun toast ; 409 →
    toast « Avertissement : Vous ne partagez plus de groupe avec cette personne : la conversation est
    en lecture seule. » + bascule en lecture seule ; 400 → « Erreur : La demande a été refusée par le
    serveur. » ; 429 → « Avertissement : Trop de requêtes. Réessayez dans 30 secondes. » / « … dans
    quelques instants. » ; 500 / réseau → `failureNotice` ; saisie et fil gardés, statut vide ; 404 →
    état « Conversation introuvable ».
- `/messages/ecrire/:memberId` : `h1` « Écrire un message » ; statut « Ouverture de la
  conversation… » ; **un** `POST` `{ recipientId }` → navigation `/messages/:id` en `replaceUrl`
  (prouvé par les entrées de `PlatformNavigation` : groupe puis conversation, sans étape
  d'écriture) ; 422 : région exacte « Écrire un
  message · Vous ne pouvez pas écrire à cette personne : vous ne partagez aucun groupe avec elle. ·
  Mes groupes » (lien `/groupes`), URL gardée, aucun toast, aucune lecture ; échec : `role="alert"`
  « La conversation n’a pas pu être ouverte. » + « Réessayer ».
- Groupe : `MemberRow.canWrite` (`!isViewer`) ; lien « Écrire » par membre autre que soi, nom
  accessible **et** texte exacts « Écrire à {nom} » (« à {nom} » peut être `sr-only`, sans
  `aria-label`), `href` `/messages/ecrire/:memberId`, placé avant « Retirer ».

**Pur** (carve-out) — `features/messages/domain/message-thread.spec.ts` (+12) : premier fil
chronologique et curseur, ordre servi sans retri, fil vide ; page précédente avant, fin sans curseur,
doublon écarté, original intact ; envoi à la fin, envoi puis page précédente, original intact ; bulle
reçue exacte (« il y a 5 minutes », « 17 novembre 2026 à 09:55 »), « Vous » et « hier ».

**Gateway** — `infra/http-messages.gateway.spec.ts` (+10) : ouverture (corps, `{ id }`, rejet Zod
d'un id non UUID) ; fil (première page `{ id, cursor: null, limit: '30' }`, page au curseur, id
encodé `a%2Fb%3Fc`, rejet Zod) ; envoi (corps, réponse 201, rejet Zod) ; marquage (corps
`{ through }`, compte rendu, rejet Zod de 100).

**Page** — `ui/conversation-page.spec.ts` (+35, shell complet, `Clock` figée à 09:00:30, pastille
servie en arrivée) : visiteur → `/connexion?returnUrl=%2Fmessages%2F<id>` ; `h1` unique, région,
focus ; landmarks du shell seuls ; première page `limit=30` ; chargement ; ordre chronologique ;
auteur, corps, `<time>` × 2 ; HTML non interprété ; vide ; précédents × 6 (absent sur une page, trois
pages `[30, 30, 2]` puis bouton retiré, curseur et `limit`, focus, double clic, échec puis reprise) ;
introuvable × 3 (contenu exact sans marquage ni toast, aboutissement vers `/messages`, axe) ; échec
× 4 (500, réseau, « Réessayer », axe) ; lecture seule × 2 ; marquage × 7 (`through` exact et
pastille 3 → 1, pastille retirée, rien sans message reçu × 2, échec sans notification, rien sur page
précédente, rien sur 404) ; changement de conversation (relecture au nouvel id) ; axe sur
chargement, fil, vide.

**Composeur** — `ui/message-composer.spec.ts` (+25, par la page) : champ, compteur × 3 (dont
émojis) ; validation × 6 (`it.each` vide / espaces / 1 001 / 501 émojis, 1 000 accepté, axe) ;
envoi × 8 (corps exact, ajout en fin + champ vidé + focus + statut sans toast, région de statut
préexistante, premier message d'un fil vide, aucun marquage, `aria-busy`, double clic, axe) ; refus
× 8 (409 lecture seule, `it.each` 400 / 429 × 2 / 500 / réseau avec saisie gardée, renvoi du
brouillon, 404 introuvable).

**Écrire** — `ui/new-conversation-page.spec.ts` (+12) : visiteur ramené ; un seul `POST` au bon
destinataire ; arrivée dans la conversation ; depuis le groupe, entrées de navigation `[groupe,
conversation]` ; statut
d'ouverture ; 422 × 3 (région exacte sans fuite ni lecture, aboutissement `/groupes`, axe) ; échec
× 4 (500, réseau, « Réessayer » puis conversation, axe).

**Groupe** — `groups/ui/group-page.spec.ts` (+2) : liens « Écrire à » nommés, `href`, aucun sur
sa propre ligne ; clic → `/messages/ecrire/user-bob` et `POST { recipientId: 'user-bob' }`.
`groups/domain/group-view.spec.ts` (+3) : `canWrite` (autre membre, propriétaire, soi-même).
**Frontière** — `scripts/feature-boundaries.spec.ts` (+2, `test:server`, vert par construction,
piège à régression) : aucun import relatif de `features/groups/**` (hors specs) vers
`features/messages/**` ; contrôle du motif d'extraction sur un échantillon (import, ré-export,
`import()` dynamique, import nu).

**Changement de contrat (lien « Écrire » des membres)** — sweep `rowTexts` / `toMemberRow` /
`getAllByRole('link')` sur `src/**` : `group-page.spec.ts`, 4 tests recalibrés (textes de ligne
gagnant « Écrire à {nom} » sur chaque ligne autre que la sienne, avant « Retirer ») ;
`group-view.spec.ts`, 1 test recalibré (ligne exacte gagnant `canWrite: false`). Aucune autre
suite ne compte les liens ou boutons de la liste des membres (« seulement Quitter le groupe » compte
des **boutons** : intact ; `group-recipes.spec.ts` compte les liens de sa seule région : intact).

Harnais (qa) : `testing/messages-http.ts` — `isConversationOpen`, `threadReadOf`, `isThreadRead`,
`isMessageSend`, `isMarkRead`, `aMessage`, `aThreadPage`, `aSentMessage`, `threadPage`,
`conversationOpened`, `messageSent`, `threadArrival`, `markReadArrival` ;
`testing/conversation-app.harness.ts` (neuf) — `openConversation(At)`, `startConversation`,
`numbered` / `newestFirst` / `bodiesFrom`, `bodyOf`, `describedTexts`, `axeViolations`, région,
fil, champ, envoi, précédents, toasts, `messagesLink(nom)`.

Sweeps : contrat changé — ligne de membre (ci-dessus). État seedé dont le sens change : aucun (les
suites qui seedent un groupe ne servent aucune requête de messagerie ; le lien est un `href`).
Aucune constante recalibrée. Tranches 8 et 9 non écrites (citation, suppression).

Scaffold dû au GREEN : `tsconfig.spec.json` 11 erreurs, toutes dans 2 specs de modules absents —
`TS2307` `./message-thread`, `TS2339` × 10 (`open`, `thread`, `send`, `markRead` absents de
`HttpMessagesGateway`) ; `tsconfig.app.json` et `tsconfig.server.json` verts ; lint : 81
`no-unsafe-*` en cascade dans ces 2 specs seules ; format vert. Ces 2 specs (22 tests neufs + les 3
de la liste des conversations, qui ne tournent donc pas au RED) sont exclues du run jusqu'au GREEN.
À faire au GREEN : `message-thread.ts`, méthodes du port et de `HttpMessagesGateway`,
`ConversationFacade`, `NewConversationFacade`, `ConversationPage`, `MessageThread`, `MessageItem`,
`MessageComposer`, `ReadOnlyNotice`, `NewConversationPage`, routes `'ecrire/:memberId'` et `':id'`,
`messageFailureNotice` (409 au moins), `MemberRow.canWrite`, lien « Écrire » de `GroupMembers`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude` des
2 specs ci-dessus le 2026-11-17 17:40, après `pnpm ng cache clean`, 82 failed / 2891 total ; 5
fichiers en échec, 121 réussis). Nature : 69 × `Expected one matching request for criteria "Match by
function: " | "isConversationOpen", found none` (assertion de `HttpTestingController` : ni lecture
du fil ni ouverture, routes absentes) ; 2 × `expected '/' to be '/connexion?returnUrl=…'` (route
absente, repli `**`) ; 3 × `TestingLibraryElementError` lien « Écrire à … » introuvable ; 4 ×
`AssertionError` sur les textes de ligne recalibrés ; 4 × `AssertionError` sur `canWrite` absent de
`MemberRow`. Aucune erreur de harnais, aucune erreur non gérée. Tests existants : tous verts (2809
passés = 2817 de la tranche 6 − 3 exclus − 5 recalibrés). Serveur : `pnpm run test:server` le 2026-11-17 17:43 : 3114 / 3114
verts, 95 fichiers (= 3112 de la tranche 6 + 2 de `feature-boundaries.spec.ts`, verts par
construction). `pnpm run test --include` des 2 specs exclues : échec de construction attendu
(`Could not resolve "./message-thread"`, `TS2339` sur `HttpMessagesGateway`).

Correction (au GREEN) : oracle de `new-conversation-page.spec.ts` « remplace l’étape d’écriture dans
l’historique » — il lisait `window.history.length`, que le routeur n'écrit jamais sous TestBed
(`FakeNavigationPlatformLocation`) : `expected +0 to be 1` quel que soit le code. Il lit désormais
les entrées de `PlatformNavigation` depuis la page du groupe : `[groupe, conversation]` exactement ;
aucune autre assertion touchée. Discriminance prouvée par mutation temporaire de
`new-conversation.facade.ts` (`replaceUrl: true` retiré) : `expected [ …(3) ] to deeply equal
[ …(2) ]`, entrée `/messages/ecrire/user-cleo` en trop ; fichier restauré à l'identique (SHA-256
`1a0565ec…69dd8617` vérifié). Aucun autre oracle de T6 / T7 ne lit `window.history` ni
`window.location` (grep sur `features/messages` et `features/groups`). `pnpm run test` complet le
2026-11-17 18:12 (après `pnpm ng cache clean`) : 2916 / 2916 verts, 128 fichiers.

### Tranche 8 — citer une recette (front)

Contrat fixé ici (le plan laisse ouverts ces détails) :

- `domain/recipe-picker.ts` : `pickableRecipes(recipes, query, limit = 20)` →
  `readonly { id, title }[]` ; recherche dans le titre, requête rognée, insensible à la casse et aux
  accents (dans les deux sens), tri `localeCompare(…, 'fr')` **puis** borne ; entrée intacte.
- `domain/message-thread.ts` : l'état du fil garde les recettes jointes. `citedRecipes(state) →
readonly Recipe[]` (première page, puis nouvelles d'une page précédente, puis celles d'un envoi ;
  un id déjà connu garde sa version affichée, jamais répété) ; `withSent(state, sent)` prend
  désormais la réponse d'envoi `{ item, recipes }` (`SentMessage`) ; `toMessageRow(message,
correspondentName, nowMs, recipes)` gagne `citation` : `null` sans citation ; `{ kind: 'recipe',
recipeId, title, imageUrl, category, minutesLabel }` (`totalMinutes` + « min ») si la recette est
  jointe ; `{ kind: 'unavailable' }` pour une citation indisponible **ou** une recette non jointe.
- Composeur : bouton `type="button"` « Citer une recette » ; une fois cité, il laisse place à la
  puce « Recette citée : {titre} » (nœuds texte directs d'un seul élément) et au bouton « Retirer la
  recette » ; focus sur « Votre message » après la citation, sur « Citer une recette » après le
  retrait ; corps `{ body, recipeId }` (`null` sans citation) ; succès → citation vidée avec le
  brouillon. Absent en lecture seule.
- `RecipePickerDialog` : `dialog[appModalDialog]` nommé « Citer une recette », ouvert en modale
  (clic ou clavier), focus initial sur le `searchbox` « Rechercher une recette » ; recettes =
  `RecipeService.recipes()` passées par `pickableRecipes` ; radios dans un groupe (`fieldset`)
  nommé « Recette à citer », nom = titre (label), aucune cochée ; aucune correspondance → « Aucune
  recette ne correspond à votre recherche. » sans radio ; « Citer » sans choix → « Choisissez une
  recette. » référencé par `aria-describedby` du groupe, focus dans le groupe, dialogue ouvert ;
  « Annuler », Échap, clic sur le fond → rien de cité, focus rendu à l'ouvreur ; « Citer » n'envoie
  aucune requête. Catalogue en échec → « Les recettes n’ont pas pu être chargées. », seule action
  « Fermer » (focalisée), ni recherche ni radio.
- 422 `RECIPE_UNAVAILABLE` : **erreur rattachée à la citation, pas de toast** (le § 4 tranche ; le
  libellé du § 6 est repris) — « Cette recette n’est plus disponible. » référencé par
  `aria-describedby` de « Retirer la recette », focalisé ; puce, texte et fil gardés, statut vide ;
  le retrait efface l'erreur, l'envoi suivant part avec `recipeId: null`. Autre échec (500) : toast
  `failureNotice`, citation gardée et renvoyée.
- Fil : citation lisible → bouton de nom accessible exact « Voir la recette {titre} » dans la `<li>`
  du message (reçu ou envoyé), catégorie et « {n} min » en texte, une seule `<img>` (`src` de la
  recette, `alt=""`) ; clic → `RecipeService.openRecipeDetail(recette jointe complète)`, fiche du
  shell (titre `h2`, synopsis, « Fermer »), URL inchangée. Indisponible (ou non jointe) → texte
  « Recette indisponible », aucun bouton, aucune image, aucun titre. Page précédente : ses recettes
  jointes résolvent ses citations et ouvrent leur fiche.

**Pur** (carve-out) — `domain/recipe-picker.spec.ts` (+10) : catalogue entier trié (accents, casse) ;
`it.each` × 5 (casse, accent dans la requête, accent dans le titre, partie du titre, espaces) ; aucun
résultat ; 20 par défaut sur 25 ; borne explicite après tri ; entrée intacte.
`domain/message-thread.spec.ts` (+7) : carte résolue exacte (« 75 min ») ; indisponible ; recette non
jointe → indisponible ; `citedRecipes` première page, page précédente sans doublon (version affichée
gardée), envoi sans doublon, fil d'origine intact.

**Composeur et dialogue** — `ui/recipe-picker-dialog.spec.ts` (+27, par la page, catalogue servi en
arrivée) : ouverture × 8 (bouton, modale + focus + aucun envoi, clavier, groupe et ordre, 20 au plus,
filtre, aucune correspondance, axe) ; choix × 6 (choix exigé, citation exacte, citation après
recherche, fermeture `it.each` × 3) ; retrait × 2 (focus, envoi `recipeId: null`) ; catalogue
indisponible × 3 (contenu et focus, « Fermer », axe) ; envoi × 7 (corps avec `recipeId`, carte
ajoutée + brouillon et citation vidés + statut sans toast, texte vide refusé citation gardée, 422
rattaché, retrait puis renvoi, 500 citation gardée et renvoyée, axe) ; lecture seule × 1.

**Fil** — `ui/conversation-citations.spec.ts` (+10) : carte (bouton, catégorie, durée, corps
inchangé) ; photo décorative ; carte sous son propre message ; fiche ouverte sans navigation ;
indisponible ; recette non jointe ; carte sous le seul message qui cite ; page précédente × 2
(cartes résolues par ses recettes, fiche ouverte) ; axe (carte + mention).

**Changement de contrat (`toMessageRow`, annoncé en tranche 7)** — `domain/message-thread.spec.ts`,
1 test recalibré : la bulle reçue exacte gagne `citation: null` (et l'argument `[]`) ; elle rougit pour
la bonne raison (ligne sans `citation`). Aucune autre valeur attendue modifiée.

Adaptation mécanique : `domain/message-thread.spec.ts` — 4 sites repointés (`withSent(first,
aSentMessage(…))` × 3, `toMessageRow(…, [])` du test « Vous »), aucune valeur attendue modifiée.
Harnais (qa) : `testing/messages-http.ts` — `aSentMessage(item, recipes = [])`, `messageSent(item,
recipes = [])` (paramètre ajouté par défaut, appelants existants inchangés), `isCatalogueRead`,
`catalogueArrival` ; `testing/conversation-app.harness.ts` — `recipeUnavailable`, `CITE`,
`REMOVE_CITATION`, `citeButton`, `removeCitationButton`, `citedChip`, `pickers` / `picker`,
`openPicker`, `searchField`, `choices` / `choiceNames`, `search`, `confirmCitation`, `cite`.

Sweeps : contrat changé — `toMessageRow` / `MessageRow` / `withSent` / `aSentMessage` /
`messageSent` / `citation` cherchés sur `src/**` : seul `message-thread.spec.ts` appelle
`toMessageRow` et `withSent` (traité ci-dessus) ; `message-composer.spec.ts` et
`conversation-page.spec.ts` n'appellent `messageSent` / `aSentMessage` qu'avec un message (défaut
`[]`, intacts) ; aucune suite UI ne compte les boutons ou le texte complet de la région de
conversation (le bouton « Citer une recette » n'y change rien) ; `citation` n'apparaît hors T8 que
dans `message.model.spec.ts` (schéma, intact). État seedé dont le sens change : aucun (`aMessage`
seede `citation: null`, `aThreadPage` `recipes: []` : sans citation avant comme après ; le catalogue
servi `[]` par `answerBackground` ne sert qu'au dialogue, absent des suites existantes). Aucune
constante recalibrée. Tranche 9 non écrite.

Vert au RED, par construction (1) : lecture seule sans « Citer une recette » (piège à régression).

Scaffold dû au GREEN : `tsconfig.spec.json` 16 erreurs, toutes dans les 2 specs pures — `TS2307`
`./recipe-picker`, `TS2305` `citedRecipes`, `TS2345` × 6 (`withSent` reçoit `SentMessage`), `TS2554`
× 5 (`toMessageRow` à 4 arguments), `TS2339` × 3 (`citation` absent de `MessageRow`) ;
`tsconfig.app.json` et `tsconfig.server.json` verts ; lint : 15 `no-unsafe-*` en cascade dans ces 2
specs seules, harnais et specs UI sans erreur ; format vert. Ces 2 specs (17 tests neufs + les 12 du
fil de T7, qui ne tournent donc pas au RED) sont exclues du run jusqu'au GREEN. À faire au GREEN :
`recipe-picker.ts`, recettes dans l'état du fil (`citedRecipes`, `withSent(state, sent)`,
`toMessageRow` à 4 arguments), port `MessagesGateway.send` typé `SentMessage`, `ConversationFacade`
(lignes avec citation, ouverture de fiche, 422 rattaché), `MessageComposer` (puce, retrait, erreur de
citation, `recipeId`), `RecipePickerDialog`, `CitedRecipe` dans `MessageItem`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude` des
2 specs ci-dessus le 2026-11-17 18:35, après `pnpm ng cache clean`, 36 failed / 2941 total ; 2
fichiers en échec, 127 réussis). Nature : `AssertionError` « bouton « Citer une recette » attendu »
(assertion du harnais, bouton absent) pour les tests du dialogue et du composeur ; `expected undefined
to be 'button'` ; `TestingLibraryElementError` bouton « Voir la recette … » introuvable × 3 et texte
« Recette indisponible » introuvable × 2 ; `AssertionError` sur les cartes du fil (`[null, …]`), la
photo (`[]`) et l'ouverture au clavier (aucun dialogue). Aucune erreur de harnais, aucune erreur non
gérée. Tests existants : tous verts (2905 passés = 2916 de la tranche 7 − 12 exclus + 1 vert par
construction). `pnpm run test --include` des 2 specs exclues : échec de construction attendu (`Could
not resolve "./recipe-picker"`, `TS2305` / `TS2345` / `TS2554`). Serveur non touché
(`tsconfig.server.json` vert).

### Tranche 9 — supprimer un message et finitions (front)

**Périmètre** (décision de la session principale) : la section « Messagerie interne » de la politique
de confidentialité (et la ligne « Messagerie » des tableaux du § 11) est **reportée avec la tranche
1**, bloquée en attente des valeurs de l'utilisateur (§ 10) ; aucun test de `privacy-policy.ts` ni de
`PrivacyPage` ici. CA8 (texte) et CA11 restent ouverts.

Contrat fixé ici (le plan laisse ouverts ces détails) :

- `MessagesGateway.remove(id, messageId) → Observable<void>` : `DELETE
/api/conversations/:id/messages/:messageId`, deux identifiants par `encodeURIComponent`, émet
  `undefined` sur 204.
- `domain/message-thread.ts` : `withoutMessage(state, messageId)` — message retiré, ordre, curseur
  et recettes connues gardés ; identifiant absent → même contenu ; jamais de mutation.
- `domain/message-confirmations.ts` : `messageDeletionRequest()` **sans argument** (le texte ne
  dépend d'aucun message, précédent `linkReplacementRequest()` ; un paramètre inutilisé serait
  refusé par le lint) → `{ title: 'Supprimer ce message ?', message: 'Il disparaîtra pour vous deux.
Cette action est définitive.', confirmLabel: 'Supprimer' }`.
- Fil : bouton « Supprimer » (nom exact) dans la `<li>` de **chacun de ses messages**, jamais sur ceux
  du correspondant, description accessible = texte du message ; présent aussi en lecture seule.
  Clic → `alertdialog` modal de `ConfirmDialog` ; aucune requête avant confirmation ; « Annuler » /
  Échap → rien, focus rendu au bouton. Confirmé → **un** `DELETE` (re-clic pendant la requête : ni
  nouvelle confirmation ni seconde requête) ; 204 → message retiré, toast « Succès : Message
  supprimé. », aucune relecture du fil ni marquage lu ; focus sur la `<li>` du message qui suivait,
  sinon celle du précédent, sinon (fil vidé) « Aucun message pour l’instant. » et focus sur « Votre
  message ».
- Échecs : 403 `MESSAGE_AUTHOR_ONLY` « Erreur : Cette action ne vous est pas autorisée. », 429
  « Avertissement : Trop de requêtes. Réessayez dans quelques instants. », 500 `failureNotice`,
  réseau « Erreur : Connexion au serveur impossible. Vérifiez votre réseau. » — message gardé, focus
  sur le bouton, fil non relu, suppression redemandable. 404 → toast « Avertissement : Ce message
  n’existe plus. » (le § 6 « Cette conversation n’existe plus. » serait faux quand seul le message a
  disparu) puis relecture de la première page (§ 4) ; conversation disparue → relecture 404 → état
  « Conversation introuvable ».
- Liste des conversations / pastille : le plan ne prévoit aucune mise à jour (la liste est relue à
  chaque arrivée sur `/messages`, T6 ; un message de soi n'est jamais un non-lu du lecteur) : rien
  de neuf à tester.
- Déconnexion sur `/messages` ou `/messages/:id` → `/connexion?returnUrl=%2Fmessages`, page
  « Connexion », ni liste ni fil. Alignement : `/groupes` **ne fait rien** à la déconnexion (aucun
  effet de session dans `features/groups`, même trou, hors périmètre — à signaler) ; le précédent
  suivi est l'espace compte (`account-page.ts`, `/connexion?returnUrl=%2Fcompte`, racine de
  l'espace et non la sous-page : un autre compte qui se reconnecte n'est pas renvoyé vers la
  conversation d'autrui).
- Ouverture d'une conversation : **un** `scrollIntoView` sur la dernière `<li>` du fil (ou un de ses
  descendants), **sans** `behavior: 'smooth'` (saut immédiat, qui respecte par construction
  `prefers-reduced-motion` sans `matchMedia`, absent de jsdom) ; aucun nouveau défilement en
  chargeant les messages précédents.
- Bascule en lecture seule (409 à l'envoi) : focus sur l'élément qui porte l'explication (rendu
  focalisable, `tabindex="-1"`).
- Rangée d'onglets du menu à 1280 px (constat T6) : **non testée sous jsdom** (aucune mise en page :
  `scrollWidth` / `clientWidth` valent 0) — un test serait vert ou rouge sans rapport avec le rendu.
  Vérification au navigateur au `## Verify` : à 1280 px, connecté, chaque onglet du menu est visible
  ou atteignable (défilement de la rangée au clavier et au pointeur), le lien « Messages » et sa
  pastille compris, `scrollWidth` de la page = 1280.

**Pur** (carve-out) — `domain/message-thread.spec.ts` (+3) : retrait (ordre, curseur, recettes),
message absent, fil d'origine intact. `domain/message-confirmations.spec.ts` (+1, neuf) : texte
exact.

**Gateway** — `infra/http-messages.gateway.spec.ts` (+2) : `DELETE` à l'adresse exacte, résolu
`undefined` sur 204 ; deux identifiants encodés (`a%2Fb%3Fc`, `d%20e%2Ff`).

**Suppression** — `ui/message-removal.spec.ts` (+20, neuf, par la page) : bouton × 2 (sur ses seuls
messages, décrit par leur texte ; en lecture seule) ; confirmation × 4 (modale nommée et décrite,
boutons « Annuler » / « Supprimer », aucune requête ; annulation `it.each` Annuler / Échap ; axe) ;
suppression × 7 (requête au bon message, retiré du fil, toast, sans relecture ni marquage ; focus
suivant ; focus précédent ; fil vidé + focus sur le champ ; en lecture seule ; re-clic pendant la
requête ; axe) ; échecs × 7 (`it.each` 403 / 429 / 500 / réseau ; nouvelle tentative ; 404 relu ;
404 + conversation disparue).

**Finitions** — `ui/conversations-page.spec.ts` (+1) et `ui/conversation-page.spec.ts` (+1) :
déconnexion ; `ui/conversation-page.spec.ts` (+2) : dernier message amené à l'écran sans animation,
rien de plus au chargement des précédents ; `ui/message-composer.spec.ts` (1 recalibré) : le test
409 exige désormais le focus sur l'explication (`getByText(READ_ONLY)` passe de la présence seule à
l'égalité avec `document.activeElement` ; titre complété) — changement de contrat annoncé, rouge pour
la bonne raison.

Harnais (qa) : `testing/messages-http.ts` — `isMessageRemoval`, `isAnyMessageRemoval`,
`messageRemoved` ; `testing/conversation-app.harness.ts` — `REMOVE`, `removeButton`,
`removeButtonsPerItem`, `confirmations`, `askToRemove`, `removals`. Configuration de test :
`src/testing/scroll-into-view-stub.ts` (neuf, ajouté aux `setupFiles` de `angular.json`) —
`Element.prototype.scrollIntoView` sans effet quand jsdom ne le fournit pas, pour que le GREEN
n'ait aucune garde de plateforme dans le code ni de plantage dans les suites existantes qui ouvrent
une conversation ; les tests l'espionnent par `vi.spyOn`.

Sweeps : contrat changé — message de soi désormais porteur d'un bouton : `AllByRole('button'` /
`textContent` / `bodyOf` cherchés sur `features/messages/**` : `bodyOf` exclut déjà les boutons ;
le seul comptage de boutons dans une `<li>` (`conversation-citations.spec.ts`, « Recette
indisponible ») porte sur un message **reçu** : intact ; `recipe-picker-dialog.spec.ts` compte les
boutons du dialogue : intact. Lecture seule — le seul test de bascule 409 est recalibré (ci-dessus) ;
l'arrivée sur une conversation déjà en lecture seule garde le focus sur le `h1` (test T7 intact).
`scrollIntoView` : aucune suite existante ne l'espionne ni ne le définit. Déconnexion : aucune
suite de messagerie ne se déconnecte hors `messages-link.spec.ts` (depuis `/`, intact). État seedé
dont le sens change : aucun (`aMessage` / `numbered` gardent leur sens ; un message `fromViewer`
gagne un bouton, couvert par le sweep). Aucune constante recalibrée.

Scaffold dû au GREEN : `tsconfig.spec.json` 4 erreurs, toutes dans 3 specs pures / gateway —
`TS2307` `./message-confirmations`, `TS2305` `withoutMessage`, `TS2339` `remove` × 2 ;
`tsconfig.app.json` et `tsconfig.server.json` verts ; lint : 15 `no-unsafe-*` en cascade dans ces 3
specs seules, harnais et specs UI sans erreur ; format vert ; grep d'archéologie vide. Ces 3 specs (6
tests neufs + 32 existants : 19 de `message-thread.spec.ts`, 13 de `http-messages.gateway.spec.ts`)
sont exclues du run jusqu'au GREEN. À faire au GREEN : `withoutMessage`, `message-confirmations.ts`,
`remove` (port + HTTP), `ConversationFacade.remove` (confirmation, `PendingTasks` après
confirmation, 404 relu), bouton dans `MessageItem` (`aria-describedby` vers le corps), focus après
suppression, `scrollIntoView` à l'ouverture, `ReadOnlyNotice` focalisable et focalisé après le 409,
départ vers la connexion à la déconnexion depuis `/messages/**`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test --exclude` des
3 specs ci-dessus le 2026-11-17 19:18, après `pnpm ng cache clean`, 25 failed / 2962 total ; 4
fichiers en échec, 126 réussis). Nature : 25 × `AssertionError` — « bouton « Supprimer » attendu
pour « Message n°… » » (assertion du harnais, bouton absent) et `[0, 0, 0]` au lieu de `[1, 0, 1]`
boutons par message ; `expected '/messages' | '/messages/<id>' to be
'/connexion?returnUrl=%2Fmessages'` × 2 ; `[0, 0]` au lieu de `[1, 1]` et `expected false to be
true` (aucun défilement du fil) ; focus sur `<body>` au lieu de l'explication de lecture seule. Aucune
erreur de harnais, aucune erreur non gérée. Tests existants : tous verts (2937 passés = 2970 de la
tranche 8 − 32 exclus − 1 recalibré). `pnpm run test --include` d'une spec exclue : échec de
construction attendu (`Could not resolve "./message-confirmations"`). Serveur non touché.

### Tranche 9bis — corrective : revue de code, points 2 et 3 (journal des erreurs, mention d'information)

#### Point 2 — journal des erreurs non gérées

Correctif de revue : `onError` journalise l'erreur entière ; un `DrizzleQueryError` porte
`Failed query: <sql>\nparams: <valeurs>` dans son `message` (donc dans sa `stack`) et `params` en
propriété, et sa `cause` (erreur du pilote) peut porter la ligne fautive dans `detail` (« Failing
row contains (…) » pour un `CHECK`, « Key (…)=(…) » pour une unicité). Formes vérifiées dans
`node_modules` : `DrizzleQueryError(query, params, cause)` de `drizzle-orm` 0.45.4 (aucun `name`
posé : `error.name === 'Error'`), `NeonDbError` de `@neondatabase/serverless` (`name`, `code`,
`detail`, `constraint`, `sourceError`…, message réel d'une connexion perdue :
`Error connecting to database: TypeError: fetch failed`). Doublures : store de messagerie / de
commentaires en mémoire dont `send` / `create` rejettent un vrai `DrizzleQueryError` construit
avec les arguments reçus et un vrai `NeonDbError` en `cause`.

Fichier : `server/unhandled-error-log.spec.ts` (`app.request()` via `buildTestApp`, groupes et
conversation ouverts par les routes, `console.error` espionné après la mise en place).

- **ne journalise pas les paramètres d'une requête SQL en échec sur une contrainte violée / une
  connexion Neon perdue** (`it.each`) — `POST /api/conversations/:id/messages` dont l'insertion
  échoue. Assertions : réponse exacte `500` `application/problem+json`
  `{ type: 'about:blank', title: 'Erreur interne', status: 500 }` ; un seul appel à
  `console.error` ; sérialisation profonde de tous ses arguments (propriétés non énumérables,
  `stack` et `cause` comprises) sans le texte du message, ni l'id de ligne, ni l'id de
  l'expéditeur, ni l'horodatage passés en `params`.
- **journalise le nom de l'erreur, la requête sans ses paramètres et la cause du pilote sans son
  détail** — contrat exact (`toEqual`) des arguments : `['Erreur non gérée', { method, path,
error: { name: 'DrizzleQueryError', query: <sql>, cause: { name: 'NeonDbError', code: '23514',
message: 'new row for relation "messages" violates check constraint "messages_body_check"' } } }]`.
- **journalise une connexion perdue par le message du pilote, sans code** — même contrat, `cause`
  = `{ name: 'NeonDbError', message: 'Error connecting to database: TypeError: fetch failed' }`.
- **ne journalise ni le texte ni l'auteur d'un commentaire dont l'enregistrement échoue** —
  `POST /api/recipes/:id/comments` : même 500 exact, un seul appel, ni texte, ni nom ni id de
  l'auteur, ni id de ligne, ni horodatage dans le journal.

Contrat fixé et pourquoi : `name` = nom de la classe (`DrizzleQueryError`), pas `error.name`
(qui vaut `Error`) ; `query` = la requête paramétrée seule (`$1…$n`), lisible et sans valeur ;
`cause` réduite à `name`, `code` (SQLSTATE, absent sur une panne réseau) et `message` du pilote —
utile au diagnostic (contrainte, connexion) — sans `detail`, `sourceError` ni `stack` ; pas de
`stack` du `DrizzleQueryError`, qui recopie son `message`. `path` et `method` inchangés (le chemin
n'expose que des identifiants). Risque résiduel, hors contrat : certains messages Postgres citent
la valeur fautive (`22P02 invalid input syntax for type …: "…"`) ; les entrées étant validées par
Zod avant le store, ce cas ne porte pas de texte libre. Les erreurs non Drizzle ne sont pas
couvertes par cette tranche (test existant `app.spec.ts` « masque le détail… » inchangé).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-17 20:23, 5 failed / 3119 total ; 1 fichier en échec, 95 réussis ; 3114 existants verts).
Nature : 5 × `AssertionError` — `expected '…' not to contain 'code du portail : 4471'` /
`'allergie sévère aux arachides'` (le `message`, la `stack` et `params` du `DrizzleQueryError`
journalisé contiennent les valeurs) et `expected [ [ 'Erreur non gérée', { …(3) } ] ] to deeply
equal …` (l'erreur brute est journalisée) ; la réponse 500 exacte passe déjà. Aucune erreur de
harnais. Typecheck serveur, `eslint` et `prettier --check` du fichier verts ; grep d'archéologie
vide.

#### Point 3 — mention d'information (CA12)

Correctif de revue, décision du 2026-11-17 : la messagerie part avant `/confidentialite`, avec la
mention de CA12 sur la page « Messages » (la page d'une conversation suit au sous-bloc « seconde
revue »). Fichier : `src/app/features/messages/ui/conversations-page.spec.ts`, nouveau
`describe('mention d’information')` (constante `PRIVACY_NOTICE` de
`src/app/features/messages/testing/privacy-notice.ts` = texte exact de CA12, apostrophes
typographiques `’`, espaces simples avant les deux-points). La mention est cherchée par son texte normalisé (espaces repliés),
sur l'élément le plus profond qui le porte entier : le découpage en balises reste libre.

- **affiche la mention au texte exact sous le titre, avant le contenu : liste affichée / aucune
  conversation / échec de lecture** (`it.each`) — texte normalisé égal à `PRIVACY_NOTICE` ; la mention suit
  le `h1` « Messages » et précède la région de statut, donc tout le contenu d'état.
- **affiche la mention sous le titre dès le chargement** — même placement avant la réponse, statut
  « Chargement des conversations… ».
- **ne porte ni lien ni bouton de fermeture, et ne se cache ni à l’écran ni aux lecteurs d’écran** —
  aucun lien dans la mention ; aucun bouton dans la section (liste sans page suivante) ; ni elle ni
  un ancêtre ne porte `aria-hidden="true"`, `hidden` ou `.sr-only`.
- **n’a aucune violation axe avec la mention, liste affichée** — mention présente, `axe` (WCAG 2.2
  AA, contraste exclu comme ailleurs) sans violation ; les 4 tests axe existants (chargement, liste,
  vide, échec) couvriront la mention dès qu'elle existe.

Sweeps : aucun test existant n'énumère les paragraphes ni le texte complet de la section ; seul
comptage de boutons de la section : « Afficher plus » via `more()`, intact. Aucun état seedé ni
constante touchés.

Tous les tests de ce point échouent à ce stade (RED confirmé via `pnpm run test` le 2026-11-17
20:32, 6 failed / 3006 total ; 1 fichier en échec, 132 réussis ; 3000 existants verts). Nature :
6 × `TestingLibraryElementError` « Unable to find an element with the text » sur la mention
absente, levée par la requête de la mention avant toute autre assertion ; aucune erreur de
harnais. `tsc -p tsconfig.spec.json`, `eslint` et `prettier` du fichier verts ; grep d'archéologie
vide.

#### Seconde revue — erreur imbriquée (journal)

Correctif de revue : `carriesQueryError`, `nestedErrors` et la projection de `loggable`
(`server/app.ts`) n'avaient aucun test ; le cas est atteignable par `withPhotoReleasedOnFailure`,
qui lève un `AggregateError` contenant l'erreur d'écriture. Ajouts à
`server/unhandled-error-log.spec.ts`, `describe('requête en échec imbriquée dans une autre
erreur')`, sur `POST /api/conversations/:id/messages`, pour `AggregateError([DrizzleQueryError,
Error], …, { cause })` et pour `Error` de `cause` `DrizzleQueryError` (`it.each`, 2 × 2 tests) :

- **ne journalise ni paramètres, ni détail du pilote, ni stack porteuse depuis $enveloppe** — 500
  exact, un seul appel, sérialisation profonde sans texte, id de ligne, id d'expéditeur, horodatage,
  `Failed query` ni `Failing row contains`.
- **journalise la requête par ses seuls champs choisis depuis $enveloppe** — égalité exacte :
  enveloppe réduite à `name`, `message`, `errors` / `cause`, requête projetée comme au point 2,
  erreur sans requête (`releaseFailure`) conservée telle quelle.

Ces 4 tests sont **verts sur le code actuel, qui est correct** : leur discriminance est prouvée par
mutation temporaire de `loggable` (garde remplacée par `return error;`), 4 failed / 9 total sur le
fichier, les 5 tests du point 2 restant verts ; `server/app.ts` restauré, SHA-256 `684014f2…1da53f9`
identique avant, après et à `HEAD`.

#### Seconde revue — mention sur la page d'une conversation (CA12 étendu)

Fichier : `src/app/features/messages/ui/conversation-page.spec.ts`, `describe('mention
d’information')`. Texte et recherche partagés avec la page « Messages » par
`testing/privacy-notice.ts` (adaptation mécanique de `conversations-page.spec.ts` : constante et
recherche déplacées, aucune valeur attendue modifiée).

- **affiche le texte exact juste au-dessus du formulaire : fil affiché / conversation vide**
  (`it.each`) — le premier élément qui suit la mention contient le `<form>` du champ d'envoi.
- **place la mention après le fil** — ordre du document.
- **ne porte aucun lien, ne s’accompagne d’aucun bouton de fermeture et reste exposée à tous** —
  boutons de la section exactement `['Citer une recette', 'Envoyer']`, aucun lien, ni
  `aria-hidden="true"`, ni `hidden`, ni `.sr-only`.
- **n’a aucune violation axe avec la mention**.
- **n’apparaît qu’une fois le formulaire affiché, après le chargement** et **n’apparaît qu’une fois
  le formulaire rendu par « Réessayer » après un échec** — absente puis présente.
- **disparaît avec le formulaire quand l’envoi révèle la lecture seule (409)** — présente puis
  absente.
- **est absente sur une conversation ouverte en lecture seule / une conversation introuvable, faute
  de formulaire** (`it.each`) — 2 gardes d'absence, **vertes dès maintenant** : rien à afficher
  aujourd'hui, leur discriminance se verra au GREEN.

Sweeps : `normalized(app.region())` n'est comparé qu'à l'état introuvable (sans formulaire, intact) ;
`app-message-composer` n'est rendu que par la page d'une conversation. Aucun état seedé ni constante
touchés.

RED confirmé via `pnpm run test` le 2026-11-18 19:45, 8 failed / 3016 total ; 1 fichier en échec,
132 réussis ; 3008 verts (3006 précédents + les 2 gardes d'absence). Nature : 8 ×
`TestingLibraryElementError` « Unable to find an element with the text » sur la mention absente ;
aucune erreur de harnais. `pnpm run test:server` le 2026-11-18 19:46 : 3123 passed / 3123 total, 96
fichiers. `tsc` spec et serveur, `eslint`, `prettier` verts ; grep d'archéologie vide.

## Journal des tranches

- **Tranche 2 — écrire à un co-membre et relire la conversation (serveur)** : GREEN 2913 passed / 2913 total · refactor : aucun.
  Serveur, PGlite compris ; front 2711 / 2711, après deux corrections d'oracle par qa
  (`messages_thread_idx` sans `NULLS FIRST` relu par Postgres, `CHECK` comparés en égalité exacte)
  et l'adaptation mécanique des harnais à `AppDeps.messages`. Écarts : corps borné à 1 000 unités
  UTF-16 par une règle dédiée (le `max` de Zod compte en points de code) ; `recipeId` stocké sans
  contrôle de lecture, contrôle dû en tranche 4 avant toute exposition.
- **Tranche 3 — mes conversations et les non-lus (serveur)** : GREEN 3000 passed / 3000 total (vert ensuite) · refactor : `advancedMark` prend les colonnes (`SQLWrapper`) au lieu de les envelopper dans `sql` ; position de liste (`positionOf`) partagée par le curseur et le tri mémoire.
  Vert après correction par qa du schéma de lecture `ListSchema` (`z.looseObject`) : serveur
  3000 / 3000 et front 2731 / 2731. Au premier passage : GREEN non atteint, 2998 passed / 3000
  total (serveur, PGlite compris) ; les 2 rouges (`inbox-routes.spec.ts` : « 20 conversations par
  défaut… », « marque lus les messages reçus… ») viennent du harnais du test, pas du code : leur
  `ListSchema` (`z.object`) retire tout champ autre que `id` des items, puis l'assertion exige
  `correspondentName` / `lastMessage` / `unread` — inatteignable quelle que soit la réponse ; ordre
  des identifiants conforme dans les deux cas. Renvoyé à qa. Écarts : aucun sur le contrat ;
  `toSummaryPage` et `toUnreadCount` exportés de `message-store.ts` pour les deux adapters
  (mémoire, Drizzle).
- **Tranche 4 — citer une recette (serveur)** : GREEN 3047 passed / 3047 total · refactor : `citedRecipeIds` inliné dans la route ; court-circuit en double retiré.
  Serveur, PGlite compris ; `message.model.spec.ts` 42 / 42 côté front, après l'adaptation
  mécanique par qa des doublures `RecipeStore` de `uploads.spec.ts` et
  `recipe-photo-lifecycle.spec.ts` (méthode `listVisibleAmong` ajoutée au port). La liste vide est
  traitée par le store Drizzle seul, sans requête. Écarts : aucun sur le contrat ; `inRequestOrder`
  exporté de `store.ts` pour les deux adapters (mémoire, Drizzle) ; recettes jointes rendues par
  `toRecipeView` avec la portée `listScopeOf(lecteur)`, donc identiques à `GET /api/recipes`.
- **Tranche 5 — supprimer, effacement du compte, conservation (serveur + exploitation)** : GREEN 3112 passed / 3112 total · refactor : `MessageId` et `MessageRemovalOutcome` gardés privés à `message-store.ts` (aucun consommateur hors du fichier).
  Serveur, PGlite compris ; `pnpm check:quick` vert (front 2741 / 2741, build, bundle initial
  602,55 kB). Aucun test ni harnais modifié (empreintes SHA-256 vérifiées). Drizzle : `remove` en
  une instruction (CTE `target` + `DELETE … RETURNING` lus dans le même instantané : `not-author`
  sans écrire, `not-found` sans révéler) ; `eraseParticipant` = un `DELETE` de conversations,
  messages par cascade ; `purge` = deux instructions comptées côté base (`count()` sur le
  `DELETE … RETURNING`, aucun identifiant rapatrié). Écarts : script en `import { z } from 'zod'`
  (style de `scripts/` et `server/db/*`, la règle locale `zod-namespace-import` ne vise que
  `src/**`) ; `redacted` recopié de `groups-transactions-smoke.mts` (deux sites, non mutualisé
  pour ne pas toucher au script de répétition) ; ADR-0020 inchangé (décisions 6 et 7 conformes).
  Script et workflow non exécutés (premier passage manuel après fusion, § 8).
- **Tranche 6 — « Messages » et la pastille (front)** : GREEN non atteint, 2808 passed / 2817 total (front ; serveur 3112 / 3112) · refactor : écouteur `visibilitychange` porté par l'effet de session (posé à la connexion, retiré au nettoyage, plus de `DestroyRef`) ; pastille alignée sur le badge du bouton « Filtres » (aucun utilitaire Tailwind nouveau).
  Les 9 rouges ne viennent pas du code : 8 dans `navbar.spec.ts` (`renderNavbar` sans fournisseur
  `UnreadMessagesGateway`, NG0201) et 48 erreurs non gérées NG0201 de `navbar.spec.ts` (19) et
  `app.spec.ts` (29) — fournisseur dû par qa, prévu au plan de test ; 1 oracle intenable dans
  `unread-messages.store.spec.ts` (« n’ouvre aucune tâche en attente en plus de la requête
  elle-même » attend `PendingTasks.add` × 1, or `provideHttpClientTesting()` fournit
  `REQUESTS_CONTRIBUTE_TO_STABILITY: false` : `HttpClient` n’ouvre aucune tâche en test, l’oracle
  juste est `[0, 0]`, observé). Aucun test ni harnais modifié (empreintes SHA-256 identiques, spec de
  `relative-time` déplacé par `git mv` sans changement). Bundle initial 605,53 kB (HEAD 602,55 :
  +2,98 kB) ; chunk `messages-routes` 8,03 kB, lazy. Écarts : `SECONDARY_BUTTON_CLASS` recopié dans
  `conversations-page.ts` (la messagerie n’importe rien de `features/groups/ui`) ; pastille placée
  à droite du libellé (pas en exposant sur l’icône : positionnement absolu = utilitaires CSS
  nouveaux, hors tolérance).
- **Tranche 7 — ouvrir, lire et écrire une conversation (front)** : **vert ensuite** — oracle d’historique porté sur `PlatformNavigation` par qa, front 2916 / 2916, serveur 3114 / 3114 ; au premier passage : GREEN non atteint, 2915 passed / 2916 total (front) · refactor : `SECONDARY_BUTTON_CLASS` de la messagerie sorti dans `ui/secondary-button.ts` (quatre consommateurs : `ConversationsPage`, `ConversationPage`, `MessageThread`, `NewConversationPage`) ; utilitaires Tailwind ramenés à ceux déjà générés (`max-w-md`, `outline-offset-2`, `items-center gap-2`, coins de bulle uniformes).
  Le seul rouge ne vient pas du code : « remplace l’étape d’écriture dans l’historique »
  (`new-conversation-page.spec.ts`) compare `history.length` de jsdom, or TestBed fournit
  `FakeNavigationPlatformLocation` : le routeur n’écrit jamais dans `window.history`, la différence
  vaut 0 quel que soit le code (mesuré par une spec jetable supprimée ensuite : `history.length` 1 et
  `location.pathname` `/` avant, pendant et après la navigation, alors que `router.url` change).
  Le comportement est prouvé au navigateur (`## Verify`, `history.length` + 1 du groupe à la
  conversation). Renvoyé à qa (oracle à porter sur l’historique du `PlatformLocation` de test).
  Aucun test ni harnais modifié (empreintes SHA-256 identiques). Bundle initial 605,32 kB (HEAD
  605,53 kB) ; chunk `messages-routes` 22,16 kB, lazy. Écarts : `scrollIntoView` du dernier message
  à l’ouverture (§ 6) non implémenté — aucun test ne le couvre et jsdom ne l’implémente pas ; lien
  « Écrire » sans `aria-describedby` (le nom « Écrire à {nom} » porte déjà le nom, contrat qa) ;
  après la bascule en lecture seule (409), le champ disparu, le focus revient au document ;
  identifiant de conversation lu par `ActivatedRoute` (précédent `GroupFacade`) plutôt que par
  `withComponentInputBinding`.
- **Tranche 8 — citer une recette (front)** : GREEN 2970 passed / 2970 total (front ; serveur 3114 / 3114) · refactor : aucun (passe manuelle sur le diff : noms, wrappers, dérivation déjà dans `domain/`, rien à reprendre).
  Vert au premier passage, aucun test ni harnais modifié (empreintes SHA-256 des 27 fichiers
  identiques). `pnpm run check:quick` vert ; bundle initial 605,45 kB (HEAD 605,36 kB : + 0,09 kB,
  utilitaires Tailwind de la carte) ; chunk `messages-routes` 32,48 kB, lazy. Décisions : la facade
  rend une issue d'envoi `SendOutcome` (`sent` | `recipe-unavailable` | `failed`), le 422 devient
  une erreur de soumission Signal Forms rattachée au champ `recipe` du brouillon (effacée par le
  retrait, sans toast) ; nom de la carte « Voir la recette {titre} » par `aria-labelledby`
  (préfixe `sr-only` + titre), catégorie et durée par `aria-describedby`, tout dans le bouton ;
  dialogue rendu hors du `<form>` du composeur, deux `<dialog>` (catalogue en échec / recherche)
  pour que chacun porte sa cible de focus initial. Écarts : `fold` exporté de
  `recipes/domain/catalog-filter.ts` (second consommateur : `pickableRecipes`) ; type `SentMessage`
  ajouté à `message.model.ts` ; catalogue encore en chargement non distingué dans le dialogue
  (« Aucune recette ne correspond… », aucun test ne le couvre) ; la fiche du shell ouverte depuis
  une carte ne s'est pas fermée sur Échap au navigateur (comportement de la fiche, hors T8).

- **Tranche 9 — supprimer un message et finitions (front)** : GREEN 3000 passed / 3000 total (front ; serveur 3114 / 3114) · refactor : `ConversationFacade.remove` scindé (exclusivité et confirmation / requête sous `PendingTasks` dans `deleteMessage`) ; issue de refus d'envoi calculée une fois (`readOnly`) ; `MessageComposer.cite` réutilise `focus()`.
  Vert au premier passage, aucun test, harnais ni configuration de test modifié (empreintes SHA-256
  des 12 fichiers de qa identiques avant les gates). `pnpm run check:quick` vert ; bundle initial
  605,82 kB (HEAD 605,45 kB : + 0,37 kB, utilitaires Tailwind du menu compact) ; chunk
  `messages-routes` 35,44 kB, lazy. Décisions : `SendOutcome` gagne `read-only` (la page porte le
  focus sur l'explication, rendue focalisable par `tabindex="-1"` sur l'hôte de `ReadOnlyNotice`) ;
  `ConversationFacade.remove(messageId)` rend `true` quand le message est retiré, la page calcule le
  focus (suivant, précédent, sinon champ ou explication de lecture seule) ; 404 → toast
  `MESSAGE_NOTICES.messageGone` puis `firstPage.reload()` (une conversation disparue retombe dans
  l'état introuvable) ; défilement par `afterNextRender` à la création de `MessageThread`
  (`scrollIntoView({ block: 'end' })`, sans `behavior`) ; départ à la déconnexion factorisé dans
  `leave-when-signed-out.ts` (deux pages). Menu (constat T6, sans test) : de `md` à `2xl` exclu, la
  barre d'actions passe en icônes (« Créer Recette », « Messages », « Se déconnecter », nom du
  compte : texte en `sr-only`, nom accessible inchangé), écarts resserrés (`gap-6` / `gap-4` /
  `sm:gap-3`) ; à 1280 px les 7 onglets sont visibles. Écarts : à 1536 px (libellés rendus), 6
  onglets visibles, « Ma Liste » atteignable par défilement de la rangée ; de 768 à 1023 px la rangée
  reste défilante (état antérieur, non aggravé) ; section « Messagerie interne » de la politique non
  écrite (reportée avec la tranche 1) ; `/groupes` ne réagit toujours pas à la déconnexion (hors
  périmètre, signalé par qa).
- **Correctifs de revue (tranche 9bis, points 1 à 3)** : GREEN front 3006 passed / 3006 total, serveur 3119 passed / 3119 total · refactor : aucun.
  Aucun test, harnais ni configuration de test modifié (empreintes SHA-256 de 284 fichiers identiques
  avant et après les gates). Point 1 : `OpenOutcome` et `UnreadBadge` privés (aucun import hors de
  leur fichier, `grep -rlw` sur `src`, `server`, `scripts`). Point 2 : `onError` journalise
  `{ method, path, error: loggable(error) }` ; un `DrizzleQueryError` (import `drizzle-orm`) est
  réduit à `{ name, query, cause: { name, code?, message } }` ; une erreur qui en porte un dans sa
  `cause` ou ses `errors` (`AggregateError`) est projetée en `{ name, message, errors?, cause? }`
  sans `stack`, récursivement ; toute autre erreur reste journalisée telle quelle (stack et
  propriétés utiles au diagnostic — `uploads.spec.ts` « signale l’échec de la libération… » exige
  les erreurs d’origine dans `errors`, rouge au premier passage avec une projection générale).
  Risque résiduel : un `NeonDbError` levé hors de Drizzle garderait son `detail` (aucun appel direct
  au pilote dans `server/`) ; un message Postgres peut citer une valeur (cas noté par qa). Point 3 :
  mention de CA12 en `<p>` sous le `h1`, avant la région de statut, hors du `@switch`, `text-zinc-300`
  sur fond `#141414` (contraste ≈ 13:1). `pnpm run check:quick` vert ; bundle initial 605,82 kB
  (inchangé) ; chunk `messages-routes` 35,85 kB (+0,41 kB, la mention), lazy.
- **Correctif de seconde revue (mention CA12 sur la conversation)** : GREEN front 3016 passed / 3016 total, serveur 3123 passed / 3123 total · refactor : aucun au-delà de l'extraction demandée (passe manuelle sur le diff, rien à reprendre).
  `ui/privacy-notice.ts` (`PrivacyNotice`, sans dépendance, classes sur l'hôte) porte seul le texte,
  rendu par `/messages` sous le titre et par `/messages/:id` dans la branche `header.canWrite`, juste
  avant `app-message-composer` : la mention suit donc le formulaire dans tous ses états. Aucun test
  ni harnais modifié (empreintes SHA-256 identiques avant et après les gates), `server/app.ts` non
  touché. `pnpm run check:quick` vert ; bundle initial 605,82 kB (inchangé) ; chunk `messages-routes`
  36,06 kB (+0,21 kB), lazy.

## Verify

### Seconde revue — mention d’information sur la conversation (2026-11-18)

**Verdict : PASS** (rendu et console). Surfaces restructurées : `/messages/:id` (mention au-dessus du
formulaire) et `/messages` (mention extraite dans un composant).

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; front `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier temporaire
hors dépôt) ; peuplement par l'API : Ana, Cléo, Bob vérifiés ; un groupe commun Ana / Cléo, une
conversation ouverte ; un groupe Ana / Bob quitté par Bob, conversation en lecture seule. Navigateur
intégré, Ana connectée.

| #   | Action                                | Attendu                                  | Observé                                                                                                                                                            |
| --- | ------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Conversation avec Cléo, 1280 px       | mention après le fil, au-dessus du champ | élément suivant = `app-message-composer` ; après `app-message-thread` ; 341 caractères, texte exact ; 0 lien ; ni `aria-hidden`, ni `hidden`, ni `sr-only` ; 14 px |
| 2   | Même page, 375 px                     | mention lisible, aucun débordement       | mention de 16 à 359 px, `scrollWidth` 375, toujours juste avant le formulaire                                                                                      |
| 3   | Conversation avec Bob, 375 et 1280 px | mention absente, faute de formulaire     | 0 `app-privacy-notice`, 0 `app-message-composer`, explication de lecture seule affichée ; à 375 px `scrollWidth` 375                                               |
| 4   | `/messages`, 1280 px                  | mention inchangée sous le titre          | 1 mention, précédée du `h1`, suivie de la région `status`, 341 caractères                                                                                          |

Captures : conversation à 1280 px et à 375 px (mention puis formulaire), lecture seule à 375 px. Non
rejoués au navigateur, couverts par les tests : chargement, échec puis « Réessayer », introuvable,
bascule après un 409. Console : navigateur, 0 erreur ; API : 0 ligne `error` / `exception`. Arrêt :
groupes de processus tués, `ss -ltnp` sans écouteur sur 3000 / 3001 / 4200 / 4201.

### Correctifs de revue — mention d’information (2026-11-17)

**Verdict : PASS** (rendu et console). Surface restructurée : `/messages` (mention CA12).

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; front `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier temporaire
hors dépôt) ; compte de test créé par `POST /api/auth/sign-up/email`, vérifié par le lien journalisé ;
navigateur intégré sur `/messages` (aucune conversation).

| #   | Action               | Attendu                                        | Observé                                                                                                                                                                |
| --- | -------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `/messages`, 1280 px | mention sous le titre, avant l’état, sans lien | `<p>` suivant le `h1`, suivi de la région `status` ; 0 lien ; ni `aria-hidden`, ni `hidden`, ni `sr-only` ; 14 px, zinc-300 sur `rgb(20, 20, 20)` ; `scrollWidth` 1280 |
| 2   | `/messages`, 375 px  | mention lisible, aucun débordement             | `<p>` de 16 à 359 px, `scrollWidth` 375, texte normalisé de 341 caractères                                                                                             |

Captures : `/messages` à 1280 px et à 375 px (mention puis « Vous n’avez encore aucune
conversation… »). Console : navigateur, 0 message ; API : 0 ligne `error` / `exception`. Arrêt :
groupes de processus tués, `ss -ltnp` sans écouteur sur 3000 / 3001 / 4200 / 4201.

### Tranche 9 — supprimer un message et finitions (2026-11-17)

**Verdict : PASS** (rendu, clavier et console). Surfaces déjà atteignables restructurées : menu
connecté (barre d'actions compacte de `md` à `2xl`), fil de `/messages/:id` (bouton « Supprimer »,
défilement à l'ouverture), bascule en lecture seule, `/messages` et `/messages/:id` à la
déconnexion.

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; front `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier
temporaire hors dépôt) ; peuplement par l'API : Ana, Cléo, Bob vérifiés ; « Famille Martin » (Ana,
Cléo), « Voisins » (Ana, Bob) ; 12 messages alternés Cléo / Ana, 2 messages Bob / Ana. Navigateur
intégré, Ana connectée, parcours au clavier.

| #   | Action                                                  | Attendu                                      | Observé                                                                                                                                                                           |
| --- | ------------------------------------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Accueil connecté, 1280 px                               | chaque onglet visible ou atteignable         | 7 / 7 onglets entièrement visibles (rangée 518 px, `scrollWidth` = `clientWidth`) ; « Messages » + pastille, compte, déconnexion en icônes ; aucun débordement de la page         |
| 2   | Même page à 375, 768, 1024, 1536 px                     | aucune régression                            | 375 : actions 12–363 px, `scrollWidth` 375 ; 768 et 1024 : rangée défilante (0 et 3 onglets visibles), page sans débordement ; 1536 : 6 onglets, « Ma Liste » par défilement      |
| 3   | `/messages`, ouverture de la conversation avec Cléo     | un saut au dernier message, sans animation   | un seul `scrollIntoView` du code sur la dernière `<li>` (`{ block: 'end' }`), dernier message en bas du viewport ; focus sur le `h1`                                              |
| 4   | Boutons du fil                                          | sur ses seuls messages, décrits par le texte | `010101010101` boutons par message ; description = texte du message                                                                                                               |
| 5   | Entrée sur « Supprimer » du dernier message, puis Échap | modale, rien supprimé, focus rendu           | `alertdialog` modal « Supprimer ce message ? », focus sur « Annuler » ; Échap → fermé, 12 messages, focus sur le bouton                                                           |
| 6   | Entrée, Tab, Entrée                                     | une requête, retrait, toast, focus           | un `DELETE …/messages/:id` 204, aucune relecture ni `PUT …/read` ; 11 messages ; toast « Succès : Message supprimé. » ; focus sur la `<li>` précédente ; aucun défilement de plus |
| 7   | Message reçu                                            | 403 impossible depuis l'UI                   | aucun bouton sur les messages de Cléo ; par l'API, `DELETE` du message de Cléo par Ana → 403 `MESSAGE_AUTHOR_ONLY`                                                                |
| 8   | Bob quitte « Voisins », Ana envoie au clavier           | lecture seule, focus sur l'explication       | toast d'avertissement 409, champ retiré, focus sur `app-read-only-notice` (`tabindex="-1"`) ; « Supprimer » toujours proposé                                                      |
| 9   | Supprimer son message en lecture seule                  | retrait, explication gardée                  | 1 message restant, explication affichée, focus sur la `<li>` précédente ; à 375 px `scrollWidth` 375, aucun élément de `main` hors écran                                          |
| 10  | « Se déconnecter » (Entrée) sur la conversation         | connexion, retour `/messages`, fil retiré    | `/connexion?returnUrl=%2Fmessages`, `h1` « Connexion », ni fil ni nom du correspondant                                                                                            |

Captures : menu à 1280 px (7 onglets), menu à 375 px, fil à 1280 px arrivé en bas, confirmation
modale, toast après suppression, lecture seule focalisée à 1280 px, lecture seule après suppression
à 375 px.

Console : navigateur, 0 erreur JavaScript ; entrées d'erreur réseau : la réponse 409 provoquée
exprès, plus une 422 et un `ERR_CONNECTION_REFUSED` restés dans le tampon de l'onglet depuis le
parcours T8 (aucune 422 ni API arrêtée dans ce parcours). API : 0 ligne `error` / `exception`.
Arrêt : groupes de processus tués, `ss -ltnp` sans écouteur sur 3000 / 3001 / 4200 / 4201, aucun
processus `ng serve` / `tsx` du dépôt restant.

### Tranche 8 — citer une recette (2026-11-17)

**Verdict : PASS** (rendu, clavier et console). Surfaces déjà atteignables restructurées : fil et
composeur de `/messages/:id` (bulle étendue, envoi typé `SentMessage`, issue d'envoi) ; surfaces
nouvelles : bouton « Citer une recette », dialogue, puce, carte citée.

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; front `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier
temporaire hors dépôt) ; peuplement par l'API : Ana et Cléo vérifiées, groupe commun ; Cléo crée
« Tarte aux poireaux » et « Gratin éphémère », envoie deux messages citant chacune, puis supprime le
gratin ; Ana crée « Clafoutis aux cerises ». Navigateur intégré, Ana connectée.

| #   | Action                                              | Attendu                                | Observé                                                                                                                                             |
| --- | --------------------------------------------------- | -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `/messages/:id` (1280 px)                           | carte et mention                       | carte « Tarte aux poireaux · Classiques & Terroir · 75 min » avec photo ; sous le 2ᵉ message, « Recette indisponible » sans bouton, photo ni titre  |
| 2   | Focus sur la carte, Entrée                          | fiche du shell, URL inchangée          | nom calculé « Voir la recette Tarte aux poireaux », description « Classiques & Terroir · 75 min » ; fiche ouverte (`h2`), URL `/messages/:id`       |
| 3   | « Citer une recette » au clavier (Entrée)           | dialogue modal, focus sur la recherche | `dialog:modal` nommé « Citer une recette », focus sur `recipe-picker-search`, radios triées                                                         |
| 4   | Saisie « POÎRE », Tab, Espace, Tab, Entrée          | filtre, choix, citation                | 2 choix (« Tarte aux poireaux », « … et aux lardons ») ; dialogue fermé ; puce « Recette citée : Tarte aux poireaux » ; focus sur « Votre message » |
| 5   | Saisie, Tab × 2, Entrée                             | envoi avec carte                       | 3ᵉ message « Vous » avec sa carte ; champ vidé et focalisé ; « Citer une recette » rendu ; statut « Message envoyé. »                               |
| 6   | Citer le clafoutis, le supprimer par l'API, envoyer | 422 rattaché, sans toast               | focus sur « Retirer la recette », `aria-describedby` → « Cette recette n’est plus disponible. » ; puce et texte gardés ; statut vide ; 0 toast      |
| 7   | Entrée sur « Retirer la recette », puis « Envoyer » | erreur effacée, envoi sans citation    | erreur retirée, focus sur « Citer une recette » ; 4ᵉ message sans carte, statut « Message envoyé. »                                                 |
| 8   | Même page à 375 px, dialogue ouvert puis Échap      | sans débordement, focus rendu          | `scrollWidth` 375, aucun élément de `main` hors écran ; dialogue 19–356 px ; Échap → dialogue fermé, focus sur « Citer une recette »                |

Captures : fil à 1280 px (carte et mention), fiche ouverte depuis la carte, dialogue filtré, puce
citée, message envoyé avec carte, refus 422 rattaché, fil et dialogue à 375 px.

Console : navigateur, 0 erreur JavaScript ; seule entrée d'erreur liée au parcours : la réponse 422
provoquée exprès (une entrée `ERR_CONNECTION_REFUSED` plus ancienne date du redémarrage de l'API
avant le peuplement). API : 0 ligne `error` / `exception`. Arrêt : groupes de processus tués,
`ss -ltnp` sans écouteur sur 3000 / 3001 / 4200 / 4201, aucun processus `ng serve` / `tsx` restant.

### Tranche 7 — conversation, envoi, lecture seule (2026-11-17)

**Verdict : PASS** (rendu et console) — la gate de tests garde un rouge d’oracle, cf. journal.
Surfaces déjà atteignables restructurées : page d’un groupe (lien « Écrire à {nom} ») et pastille
du menu ; surfaces nouvelles : `/messages/ecrire/:memberId`, `/messages/:id`.

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; front `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier temporaire
hors dépôt) ; peuplement par l’API : Ana et Cléo inscrites et vérifiées, Ana crée « Famille Martin »,
Cléo y adhère, ouvre la conversation et envoie deux messages (pastille d’Ana : 2). Navigateur
intégré, Ana connectée, parcours au clavier (Tab / Entrée).

| #   | Action                                             | Attendu                                          | Observé                                                                                                 |
| --- | -------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| 1   | `/groupes/:id` (1280 px), Tab                      | lien nommé « Écrire à Cléo Durand », pas sur soi | focus sur « Écrire à Cléo Durand » (`href` `/messages/ecrire/…`, sans `aria-label`), aucun lien sur Ana |
| 2   | Entrée                                             | conversation, URL remplacée                      | `/messages/:id`, `history.length` + 1 depuis le groupe, `h1` « Conversation avec Cléo Durand » focalisé |
| 3   | Lecture                                            | fil chronologique, pastille à jour               | 2 messages dans l’ordre ; `PUT …/read` 200 ; lien du menu « Messages » sans pastille (2 → 0)            |
| 4   | Tab, saisie, Tab, Entrée                           | message en fin de fil, champ vidé, statut        | 3ᵉ message « Vous · à l’instant », champ vide et focalisé, `0/1000`, statut « Message envoyé. »         |
| 5   | Cléo quitte le groupe (API), Ana envoie au clavier | 409 → lecture seule + toast                      | explication « Vous ne partagez plus de groupe avec Cléo Durand… », champ retiré, toast d’avertissement  |
| 6   | Même page à 375 px                                 | sans débordement                                 | `scrollWidth` 375, aucun élément de `main` hors écran                                                   |
| 7   | `/messages/<uuid inconnu>` (navigation interne)    | introuvable                                      | région « Conversation introuvable Mes messages », `h1` focalisé                                         |
| 8   | `/messages/ecrire/compte-inconnu`                  | 422 sans fuite                                   | « Écrire un message · Vous ne pouvez pas écrire à cette personne… · Mes groupes », URL gardée           |

Captures : conversation à 1280 px (deux messages reçus, champ et compteur), après envoi (bulle
« Vous » à droite, champ focalisé), lecture seule à 1280 px, lecture seule et toast à 375 px, refus
d’écrire à 375 px.

Console : navigateur, 0 erreur JavaScript ; seules entrées d’erreur, les trois réponses provoquées
exprès (409, 404, 422) journalisées par le navigateur. API : 0 ligne `error` / `exception` ; requêtes
de messagerie servies : `POST /api/conversations` 200 × 2 et 422 × 1, `GET …/messages?limit=30` 200
et 404, `POST …/messages` 201 × 3 et 409 × 1, `PUT …/read` 200, `GET /api/messages/unread` 200 × 4.
Arrêt : groupes de processus tués, `ss -ltnp` sans écouteur sur 3000 / 3001 / 4200 / 4201.

### Tranche 6 — « Messages », pastille et rubrique du compte (2026-11-17)

**Verdict : PASS** (rendu et console) — la gate de tests reste rouge pour les raisons du journal,
hors code applicatif. Surfaces déjà atteignables restructurées : menu connecté (lien inséré avant
« Mon compte ») et `/compte/*` (sixième rubrique) ; surface nouvelle : `/messages`.

Steps reproductibles : API `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= setsid pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; front `ng serve --port 4201` avec un proxy `/api` → 3001 (fichier
temporaire hors dépôt) ; peuplement par l’API (une adresse locale par compte pour le débit) : Ana,
21 co-membres de « Famille Martin », chacun lui écrit, Ana répond à Bob ; Sam, sans groupe.

| #   | Action                                                    | Attendu                                        | Observé                                                                                    |
| --- | --------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 1   | Visiteur ouvre `/messages`                                | connexion avec retour                          | `/connexion?returnUrl=%2Fmessages`                                                         |
| 2   | Ana se connecte                                           | ramenée sur Messages                           | `/messages`, `h1` « Messages », 20 lignes, la plus récente en tête                         |
| 3   | Pastille du menu (1280 px)                                | « 21 », nom lu complet                         | pastille « 21 », texte du lien « Messages21, 21 messages non lus » (« 21 » `aria-hidden`)  |
| 4   | Ligne de Bob                                              | « Vous : », « Non lu »                         | « Vous : Merci pour la recette du gratin ! » + « Non lu » ; `<time datetime title>`        |
| 5   | « Afficher plus de conversations »                        | 21ᵉ ajoutée, bouton retiré, focus              | 21 lignes, bouton absent, focus sur le lien de la 21ᵉ                                      |
| 6   | `/compte/informations` → rubrique « Messages »            | 6ᵉ rubrique, icône `chat-circle`, `/messages`  | rubriques […, « Mes groupes », « Messages »], icône `chat-circle`, `/messages` et son `h1` |
| 7   | `/messages` à 375 px                                      | sans débordement                               | `scrollWidth` 375, aucune ligne hors écran, lien du menu 201–263 px, extraits tronqués     |
| 8   | Se déconnecter                                            | lien Messages retiré                           | lien absent du menu                                                                        |
| 9   | Sam se connecte depuis `/connexion?returnUrl=%2Fmessages` | état vide, lien « Mes groupes », sans pastille | texte de l’état vide, lien `/groupes`, nom du lien « Messages » seul, `scrollWidth` 375    |

Captures : liste à 1280 px (pastille « 21 », lignes « Non lu »), fin de liste après « Afficher plus »
(21ᵉ ligne focalisée), espace compte avec la rubrique « Messages », liste à 375 px (icône + « 21 »
dans le menu), état vide de Sam à 375 px. Constat hors tranche : à 1280 px, la rangée d’onglets
du menu (défilante) ne montre plus qu’« Accueil » et « Tendances » sans défilement.

Console : navigateur, 0 erreur (`read_console_messages`, erreurs seules : aucune) ; API, 0 ligne
`error` / `exception` ; lectures servies : `GET /api/messages/unread` × 5 et
`GET /api/conversations?limit=20` × 5 (+ 1 au curseur), toutes 200. Arrêt : groupes de processus
tués, `ss -ltnp` sans écouteur sur 3000 / 3001 / 4200 / 4201, aucun process `tsx` / `ng serve`
restant.

### Tranche 5 — API serveur et conservation (2026-11-17)

**Verdict : PASS.** Surface : API seule, store mémoire ; le chemin déjà atteignable restructuré
(fil, liste, non-lus après suppression) est exercé. Aucune base Neon ni Postgres réel : `runRetention`
exercé contre le store mémoire seulement ; script et workflow non lancés.

Steps reproductibles : serveur lancé comme en tranche 2 (`DATABASE_URL= PORT=3001
ALLOWED_ORIGINS=http://localhost:4201 BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= pnpm
exec tsx server/index.ts`, journal « Store : mémoire (aucune DATABASE_URL) ») ; Ana et Cléo
inscrites et vérifiées par le lien du journal ; Ana crée « Famille Martin », Cléo y adhère ; Ana
ouvre la conversation, envoie « Un » puis « Deux », Cléo répond ; puis, avec `Origin:
http://localhost:4201` :

| #   | Requête                                                                                                                                                       | Attendu                                  | Observé                                                                                |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Cléo `GET /api/messages/unread`                                                                                                                               | `{ count: 2 }`                           | 200 `{"count":2,"more":false}`                                                         |
| 2   | Cléo `DELETE …/messages/:deux` (message d'Ana)                                                                                                                | 403 `MESSAGE_AUTHOR_ONLY`, sans le texte | 403 `{"…","code":"MESSAGE_AUTHOR_ONLY"}`, « Deux » absent                              |
| 3   | Ana `DELETE …/messages/:deux`                                                                                                                                 | 204 sans corps                           | 204, corps vide                                                                        |
| 4   | Ana rejoue la suppression ; message `pas-un-uuid`                                                                                                             | 404 identiques                           | 2 × `{"type":"about:blank","title":"Ressource introuvable","status":404}`              |
| 5   | `DELETE` sans session                                                                                                                                         | 401                                      | 401 « Authentification requise »                                                       |
| 6   | Cléo relit le fil                                                                                                                                             | « Deux » disparu, « Un » et sa réponse   | 200, items = [« Réponse de Cléo », « Un »]                                             |
| 7   | Cléo relit liste et non-lus                                                                                                                                   | non-lus 1                                | liste 200 (dernier : sa réponse), `{"count":1,"more":false}`                           |
| 8   | Cléo `DELETE` de son propre message                                                                                                                           | 204                                      | 204                                                                                    |
| 9   | `runRetention` (store mémoire, horloge 2031-06-15) : conversation de 400 j avec un message de 366 j et un d'un jour, conversation vide de 2 j ; deux passages | `{ 1, 1 }` puis `{ 0, 0 }`               | `{"first":{"messages":1,"conversations":1},"second":{"messages":0,"conversations":0}}` |

Capture (sortie de 6, telle que reçue) :

```
200 {"conversation":{"id":"7073935e-6446-4c5e-8f82-d3ac89d1e232","correspondentName":"Ana","canWrite":true},"items":[{"id":"3200165e-2d00-4d05-b070-5b6f3a9479ee","body":"Réponse de Cléo","sentAt":"2026-11-17T15:15:46.828Z","fromViewer":true,"citation":null},{"id":"a1d4ced1-0d93-425f-adb2-6ed18bf9491b","body":"Un","sentAt":"2026-11-17T15:15:46.765Z","fromViewer":false,"citation":null}],"recipes":[],"nextCursor":null}
```

Console serveur propre : 0 ligne `error` / `exception` / « Erreur non gérée » dans le journal du
processus ; les chemins journalisés ne portent que des identifiants. Serveur arrêté ensuite
(SIGTERM au groupe de processus, `tsx` enfants compris), ports 3000 / 3001 / 4200 / 4201 libres et
aucun processus `tsx server/index` restant (`ss -ltnp`, `ps`).

### Tranche 4 — API serveur (2026-11-17)

**Verdict : PASS.** Surface : API seule (aucune UI en tranche 4), store mémoire. Le chemin déjà
atteignable restructuré (`GET` / `POST /api/conversations/:id/messages`, vues `citation` /
`recipes`) est exercé.

Steps reproductibles : serveur lancé comme en tranche 2 (`DATABASE_URL= PORT=3001
ALLOWED_ORIGINS=http://localhost:4201 BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= pnpm
exec tsx server/index.ts`, journal « Store : mémoire (aucune DATABASE_URL) ») ; Ana et Cléo
inscrites et vérifiées par le lien du journal ; Ana crée « Famille Martin », Cléo y adhère ; Cléo
crée « Carnet de Cléo » (elle seule) ; Ana ouvre la conversation ; Cléo publie « Gratin de Cléo »
dans « Famille Martin » et « Secret de Cléo » dans « Carnet de Cléo » ; puis, avec `Origin:
http://localhost:4201` :

| #   | Requête                                                   | Attendu                                                                         | Observé                                                                                                 |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 1   | Cléo `POST …/:id/messages` citant le gratin (lisible)     | 201, `citation: { kind: 'recipe' }`, recette jointe                             | 201, `citation` `{"kind":"recipe","recipeId":"cf4c…"}`, `recipes` = [gratin, groupe « Famille Martin »] |
| 2   | Ana cite « Secret de Cléo » ; puis `recette-inconnue`     | 422 `RECIPE_UNAVAILABLE`, corps identiques, sans titre                          | 2 × 422, corps identiques (`true`), « Secret » absent (`true`)                                          |
| 3   | Ana relit le fil                                          | 200 `no-store`, carte + gratin dans `recipes`, 1 seul message (422 sans écrire) | 200, `cache-control: no-store`, citation `recipe`, `recipes` = [gratin], 1 message                      |
| 4   | Cléo quitte « Famille Martin » (son gratin devient privé) | 200                                                                             | 200 `{"outcome":"left"}`                                                                                |
| 5   | Ana relit le fil                                          | `citation: { kind: 'unavailable' }`, `recipes: []`, ni id, ni titre, ni photo   | conforme (capture) ; id, « Gratin », `images.example` absents (`true` × 3)                              |
| 6   | Cléo (autrice) relit le fil                               | carte gardée, recette jointe désormais privée                                   | citation `recipe`, `recipes` = [gratin, `visibility: {"kind":"private"}`]                               |

Capture (sortie de 5, telle que reçue) :

```
200 {"conversation":{"id":"718a03f6-4a82-4699-aabb-1243d966754c","correspondentName":"Cléo","canWrite":false},"items":[{"id":"46f3aa57-6360-4f5d-b116-a0ac4a0d7dcc","body":"Regarde celle-ci","sentAt":"2026-11-17T14:30:01.645Z","fromViewer":false,"citation":{"kind":"unavailable"}}],"recipes":[],"nextCursor":null}
```

Console serveur propre : 0 ligne `error` / `exception` / « Erreur non gérée » dans le journal du
processus. Serveur arrêté ensuite (SIGTERM, processus `tsx` enfants compris), ports 3000 / 3001 /
4200 / 4201 libres et aucun processus `tsx server/index` restant (`ss -ltnp`, `pgrep`).

### Tranche 3 — API serveur (2026-11-17)

**Verdict : PASS** (surface runtime ; la suite garde 2 rouges de harnais, cf. journal). Surface : API
seule, store mémoire.

Steps reproductibles : serveur lancé comme en tranche 2 (`DATABASE_URL= PORT=3001 … pnpm exec tsx
server/index.ts`, journal « Store : mémoire (aucune DATABASE_URL) ») ; Ana, Cléo, Bob inscrits et
vérifiés par le lien du journal ; Ana crée « Famille Martin », Cléo y adhère ; Ana ouvre la
conversation et envoie deux messages ; puis, avec `Origin: http://localhost:4201` :

| #   | Requête                                                     | Attendu                                              | Observé                                                                   |
| --- | ----------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Cléo `GET /api/messages/unread`                             | 200 `no-store` `{ count: 2, more: false }`           | 200, `cache-control: no-store`, `{"count":2,"more":false}`                |
| 2   | Cléo `GET /api/conversations`                               | 200 `no-store`, Ana, dernier message, `unread: true` | conforme (capture)                                                        |
| 3   | Ana `GET /api/conversations`                                | `fromViewer: true`, `unread: false`                  | conforme                                                                  |
| 4   | Bob `GET /api/conversations`                                | liste vide                                           | `{"items":[],"nextCursor":null}`                                          |
| 5   | Cléo `PUT …/:id/read` `through` = dernier message           | 200 `{ count: 0, more: false }`                      | 200 `{"count":0,"more":false}`                                            |
| 6   | Cléo relit la liste                                         | `unread: false`                                      | `unread: false`                                                           |
| 7   | Bob `PUT …/:id/read` ; Cléo `PUT …/pas-un-uuid/read`        | 404 identiques                                       | 2 × `{"type":"about:blank","title":"Ressource introuvable","status":404}` |
| 8   | `PUT …/read` `{ through: "hier" }` ; curseur hors base64url | 400                                                  | 400 ; 400                                                                 |
| 9   | les trois routes sans session                               | 401                                                  | 401 × 3                                                                   |

Capture (sortie de 2, telle que reçue) :

```
HTTP/1.1 200 OK
cache-control: no-store
content-type: application/json
{"items":[{"id":"35e65ee5-83bb-455b-abef-7420e8818da3","correspondentName":"Ana","lastMessage":{"excerpt":"Réponds-moi vite","sentAt":"2026-11-17T13:30:05.497Z","fromViewer":false},"unread":true}],"nextCursor":null}
```

Console serveur propre : 0 ligne `error` / `exception` / « Erreur non gérée » dans le journal du
processus. Serveur arrêté ensuite, ports 3000 / 3001 / 4200 / 4201 libres et aucun processus
`tsx server/index` restant (`ss -ltnp`, `pgrep`).

### Tranche 2 — API serveur (2026-11-17)

**Verdict : PASS.** Surface : API seule (aucune UI en tranche 2), store mémoire.

Steps reproductibles : `DATABASE_URL= PORT=3001 ALLOWED_ORIGINS=http://localhost:4201
BETTER_AUTH_URL=http://localhost:3001 RESEND_API_KEY= pnpm exec tsx server/index.ts` (journal :
« Store : mémoire (aucune DATABASE_URL) ») ; trois comptes (Ana, Cléo, Bob) inscrits et vérifiés par
le lien du journal de développement ; Ana crée « Famille Martin », Cléo y adhère, Bob n'y est pas ;
puis, avec `Origin: http://localhost:4201` :

| #   | Requête                                                                   | Attendu                                                                           | Observé                                                                                |
| --- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1   | Ana `POST /api/conversations` `{ recipientId: Cléo }`                     | 200 `{ id }`                                                                      | 200 `{"id":"5b59471f-…"}`                                                              |
| 2   | Cléo `POST /api/conversations` `{ recipientId: Ana }`                     | même id                                                                           | 200, même id                                                                           |
| 3   | Ana `POST …/:id/messages` `"  Tu viens dimanche ?\nJe fais un gratin.  "` | 201, texte rogné, `fromViewer: true`                                              | 201 `{"item":{…,"body":"Tu viens dimanche ?\nJe fais un gratin.","fromViewer":true}}`  |
| 4   | Cléo `GET …/:id/messages`                                                 | 200 `no-store`, `correspondentName: "Ana"`, `canWrite: true`, `fromViewer: false` | 200, `cache-control: no-store`, `application/json`, corps conforme, `nextCursor: null` |
| 5   | Ana ouvre vers Bob / elle-même / `user-inconnu`                           | 422 `RECIPIENT_UNAVAILABLE`, corps identiques                                     | 3 × 422, corps octet pour octet identiques                                             |
| 6   | Bob lit la conversation ; Ana lit `pas-un-uuid`                           | 404 identiques                                                                    | 2 × 404 `{"type":"about:blank","title":"Ressource introuvable","status":404}`          |
| 7   | Ana envoie `"   "` ; 1 001 caractères                                     | 400                                                                               | 400 « Écrivez votre message. » ; 400                                                   |
| 8   | Cléo quitte le groupe, Ana envoie puis relit                              | 409 `CONVERSATION_READ_ONLY` ; fil lisible, `canWrite: false`                     | 409 ; 200 `canWrite: false`, message conservé                                          |
| 9   | `POST /api/conversations` sans session                                    | 401                                                                               | 401 « Authentification requise »                                                       |

Capture (sortie de 4, telle que reçue) :

```
HTTP/1.1 200 OK
cache-control: no-store
content-type: application/json
{"conversation":{"id":"5b59471f-1050-4efa-a465-10b2bb256ac0","correspondentName":"Ana","canWrite":true},"items":[{"id":"a2ccb03d-011f-43a7-bfa4-1dc6730a71eb","body":"Tu viens dimanche ?\nJe fais un gratin.","sentAt":"2026-11-17T12:21:35.932Z","fromViewer":false}],"nextCursor":null}
```

Console serveur propre : 0 ligne `error` / `exception` / « Erreur non gérée » dans le journal du
processus. Serveur arrêté ensuite, ports 3000 / 3001 / 4200 / 4201 libres (`ss -ltnp`).

## Review code

Seconde revue de gate du 2026-11-18, diff `main...HEAD` à `8f8d24f` (tranches 2 à 9 et correctifs de
la première revue). Les quatre points de la première revue sont soldés, un point neuf reste.

**Verdict** : REJECTED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — `pnpm run check:quick` exit 0 (icônes, format, `tsc` app + spec + serveur, `eslint .` sans sortie, `ng test` 3006 / 3006 sur 133 fichiers, `test:server:quick` 2449 passés + 587 ignorés, `ng build`, fonction Vercel) ; `pnpm run test:server` complet exit 0, 3119 / 3119 sur 96 fichiers (PGlite compris, 390 s). Le diff ne touche aucun système de cache.
**Checks mécaniques** : `22 hit(s) — securite immutabilite altitude presenter` (`--zoneless --immutability --archaeology <motif du profil> --page-suffix -page.ts`). `securite` : `server/app.ts:210`, journal de requêtes existant, porteur d'un `guardrail-allow` → levé. `immutabilite` : tableaux neufs ou locaux à un harnais → levés. `altitude` / `presenter` : advisory.
**Warnings de gate** : (b) « Not implemented: HTMLCanvasElement's getContext() » (jsdom, fichiers hors diff) — pré-existant, informatif.
**Rendu compilé** : ✅ — aucun composant à sélecteur attribut créé ni modifié ; bundle initial 605,82 kB, `messages-routes` 35,85 kB, lazy.
**Preuve de verify runtime** : ✅ — `## Verify` T2 à T9 et 9bis (mention CA12 à 1280 et 375 px, console propre) cohérentes avec le diff ; non rejouées. `ss -ltnp` : aucun écouteur 3000 / 3001 / 4200 / 4201.
**Score de mutation** : N/A (profil sans outil — `Commande de mutation` à câbler)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ❌ (point 1)
**Sécurité** : ✅
**Alignement spec** : ✅ — CA12 tenu ; livraison avant `/confidentialite` et écart de bundle (+3,27 kB) décidés par l'utilisateur et consignés dans les Décisions ; CA8 (texte) et CA11 restent dus à la tranche 1.

**Erreurs du pilote hors `DrizzleQueryError` — non bloquant.** Aucun chemin de l'application ne
porte de donnée de ligne jusqu'à `onError` sous une erreur brute. Preuve par lecture de
`drizzle-orm` 0.45.4 et par exécution du vrai code avec un client qui échoue :

| Chemin                                                     | Erreur reçue par l'appelant            | Donnée exposée au journal                 |
| ---------------------------------------------------------- | -------------------------------------- | ----------------------------------------- |
| HTTP : `select`, `insert`, `execute`, `$count`             | `DrizzleQueryError` (`queryWithCache`) | réduite par `loggable`                    |
| WebSocket : requête, `begin`, `commit`, `rollback` en `tx` | `DrizzleQueryError` (`tx.execute`)     | réduite par `loggable`                    |
| WebSocket : `pool.connect()` avant `begin`                 | erreur brute de connexion              | aucune requête envoyée, donc aucune ligne |
| HTTP : `batch`, `session.all`, `query`, `queryObjects`     | `NeonDbError` brut, `detail` compris   | **non appelés par `server/`**             |

- `session.all` ne sert qu'au migrateur (`pg-core/dialect.js:56`, `server/db/migrate.ts`) : script
  hors `onError`, sans donnée utilisateur. `seed.ts` non plus ne passe pas par `onError`.
- Le store de messages n'utilise que le driver HTTP, sans `Transact`.
- Le bundle Vercel ne contient qu'une classe `DrizzleQueryError` (esbuild, configuration de
  `scripts/build-vercel-function.mjs`) : `instanceof` y est fiable.
- Un `ZodError` de relecture d'une ligne ne recopie aucune valeur (essayé sur `StoredMessageSchema`).
- Garde-fou à connaître : un futur `db.batch()` contournerait `loggable` ; `loggable` laisse alors
  passer `detail` (constaté sur un `NeonDbError` brut).

**Tests notables** :

- ⚠️ `server/unhandled-error-log.spec.ts` — aucun cas imbriqué : voir point 1.
- ✨ `server/unhandled-error-log.spec.ts` — sérialisation profonde du journal (propriétés non énumérables, `stack`, `cause`) et contrat exact des champs : résiste à une fuite par un champ oublié.
- ✨ `src/app/features/messages/ui/conversations-page.spec.ts` — mention CA12 épinglée au texte exact dans chaque état de la page, axe compris.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/components/navbar/navbar.ts` — 306 LOC / 205 l. de template, déjà au-dessus avant le diff — candidat découpe : barre d'actions connectée.

**Duplication / dérivation** (advisory) :

- ⚠️ `src/app/features/messages/ui/message-composer.ts:31` `BODY_MAX = 1000` recopie `MESSAGE_BODY_MAX` de `message.model.ts:4` — exporter la constante du modèle.
- ⚠️ `src/app/features/messages/ui/secondary-button.ts` identique à celui de `features/groups/ui` — candidat `shared/ui`.

**Risque résiduel** (advisory, § 8) :

- réversibilité : code `continu` (Vercel) ; `0012` et la purge **irréversibles** en production · monitoring : Vercel Observability « à mettre en place ».
- ⚠️ `src/app/features/messages/ui/conversations-page.ts:23` — la mention CA12 n'apparaît que sur `/messages` : le parcours « Écrire » depuis un groupe mène à `/messages/ecrire/:id` puis à la conversation sans jamais l'afficher. CA12 est tenu tel qu'écrit, mais l'information au moment de la collecte (RGPD art. 13) manque sur ce parcours, jusqu'à la tranche 1. À soumettre à l'utilisateur.
- ⚠️ `node_modules/better-auth/dist/api/index.mjs:211-219` — hors diff, pré-existant : sur `/api/auth/**`, Better Auth journalise lui-même une erreur non-API (`e.message` ou l'erreur entière), donc les `params` d'une requête en échec (email, jetons), sans passer par `onError`. Aucun texte de message concerné ; lu, non exécuté. À traiter par une spec dédiée (`logger` / `onAPIError`).
- ⚠️ Fusion avant application de `0012` ⇒ routes de messagerie en 500 et cron rouge chaque nuit.
- non couvert par les gates : script de purge et envoi réels par le driver HTTP Neon (PGlite seulement).

**Points à corriger** :

1. `server/app.ts:120-150` (`carriesQueryError`, `nestedErrors`, projection de `loggable`) — la protection d'un `DrizzleQueryError` imbriqué n'a aucun test, alors qu'elle est atteignable : `withPhotoReleasedOnFailure` (`server/images/photo-usage.ts:43`) lève un `AggregateError` contenant l'erreur d'écriture quand la libération de la photo échoue aussi (recette, copie de recette, profil). Mutation dans une copie jetable (`return error;` à la place de la garde) : `unhandled-error-log.spec.ts` et `app.spec.ts` restent verts (81 / 81), et aucun autre test ne cite `DrizzleQueryError`. Le code est correct aujourd'hui (exécuté : aucune fuite pour `AggregateError` et `cause`), mais il n'a jamais été vu rouge et une régression passerait inaperçue. Correction attendue, sans changer le code applicatif : ajouter à `server/unhandled-error-log.spec.ts` un cas `AggregateError([DrizzleQueryError, Error])` et un cas `Error` avec `cause: DrizzleQueryError` levés par une route, avec la même sérialisation profonde, et les voir rouges sous cette mutation.

**Reste avant fusion, hors code** : `ADR-0020` à passer à « accepté » ; `0012` répétée sur branche Neon
jetable (`db-migrate`, cible `repetition`, après purge des `preview/*` des PR fusionnées), puis
appliquée en production **avec l'accord de l'utilisateur et avant fusion** ; après fusion, premier
`workflow_dispatch` de `messages-retention` et sortie relue.
