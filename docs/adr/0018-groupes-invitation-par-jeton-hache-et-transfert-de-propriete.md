# ADR-0018 — Groupes : adhésions à rôle, invitation par jeton haché transmis en fragment, écritures transactionnelles verrouillées par groupe

- Statut : accepté (spec 013, revue APPROVED le 2026-11-14, en production)
- Date : 2026-11-14

## Context

La spec 013 introduit des groupes privés : un propriétaire et des membres, une adhésion par
**lien d'invitation secret** (expirable, révocable, un seul actif), la transmission de la
propriété au **membre le plus ancien** quand le propriétaire part ou supprime son compte, la
suppression du groupe vide, et deux plafonds : **30 membres par groupe**, **10 groupes par
utilisateur**. La spec 014 rendra des recettes visibles des seuls membres d'un groupe, en
s'appuyant sur la portée de lecture d'ADR-0017.

État du code (vérifié sur `feat/groupes` à `56de47a`) :

- **Driver** : `server/db/client.ts` crée la base par `drizzle-orm/neon-http`. Dans
  `drizzle-orm@0.45.4`, `neon-http/session.js` lève `No transactions support in neon-http driver`
  sur `transaction()` ; seul `batch()` (liste de requêtes fixée d'avance, sans logique entre
  elles) est atomique. Les tests tournent sur PGlite (`drizzle-orm/pglite`), qui implémente
  `transaction()`. `AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>` couvre les deux.
  `@neondatabase/serverless@1.2.0` (déjà installé) exporte aussi `Pool` (WebSocket, transactions
  interactives) ; `drizzle-orm/neon-serverless` est présent. Node 24 fournit `WebSocket` global.
- **Concurrence** : en `READ COMMITTED`, une instruction unique lit un instantané pris à son
  début ; un plafond vérifié par `count(*)` dans la même instruction que l'insertion laisse
  passer deux adhésions simultanées (30 + 1). Il faut un verrou pris **avant** la relecture, donc
  plusieurs instructions dans une transaction.
- **Journaux** : `app.use('*', logger())` journalise méthode et chemin de chaque requête ;
  `vercel.json` réécrit `/api/(.*)` en `/api?__path=$1` (le chemin devient une chaîne de requête,
  journalisée par la plateforme) ; `onError` journalise `path`. Le `returnUrl` de connexion
  part dans le `callbackURL` de Better Auth (lien magique par email, retour Google).
- **Suppression de compte** : l'utilisateur (`beforeDelete`) et l'admin
  (`better-auth-administration.ts`) passent tous deux par `eraseAccountData` (ADR-0009, ADR-0016),
  sans transaction, étapes idempotentes.

## Decision

1. **Modèle** (migration `0010`, additive, trois tables) :
   - `groups(id, name, description, created_at)` — `CHECK` de longueur ; aucune colonne de
     propriétaire.
   - `group_members(group_id → groups ON DELETE CASCADE, user_id → users ON DELETE CASCADE,
role, joined_at, seq)` — clé primaire `(group_id, user_id)` (aucun doublon) ; `role IN
('owner', 'member')` ; **index unique partiel** `(group_id) WHERE role = 'owner'` (au plus un
     propriétaire) ; `seq bigint GENERATED ALWAYS AS IDENTITY` donne l'**ordre d'arrivée** sans
     ex æquo ni dépendance à la collation ; index `(user_id)`.
   - `group_invitations(group_id PK → groups ON DELETE CASCADE, token_hash UNIQUE, expires_at,
created_at)` — la clé primaire sur le groupe **est** la règle « un seul lien actif » :
     créer un lien remplace le précédent (`ON CONFLICT (group_id) DO UPDATE`), révoquer supprime
     la ligne.
2. **Jeton d'invitation** : 32 octets de `crypto.randomBytes` encodés en base64url (43
   caractères, 256 bits) ; seule son empreinte **SHA-256** (base64url, 43 caractères) est
   stockée. Pas de hachage lent ni de sel : le secret a 256 bits d'entropie, aucune attaque par
   dictionnaire n'existe. La recherche se fait **par égalité sur l'empreinte** (index unique) :
   aucun secret n'est comparé en JavaScript, la comparaison à temps constant est sans objet (le
   temps de réponse ne renseigne que sur une empreinte, inexploitable sans préimage).
3. **Le jeton ne voyage que dans le fragment et dans un corps JSON** : le lien est
   `https://<origine>/invitation#<jeton>` (un fragment n'est jamais envoyé au serveur ni dans
   `Referer`) ; l'API le reçoit dans le corps de `POST /api/invitations/preview` et
   `POST /api/invitations/accept`, jamais dans un chemin ni une chaîne de requête. La page
   retire le fragment de l'historique dès sa lecture ; pour traverser la connexion (lien magique
   ouvert dans un autre onglet compris), elle garde le jeton en `localStorage` une heure au plus,
   et le `returnUrl` vaut `/invitation`, sans jeton.
4. **Toute écriture d'un groupe est une transaction interactive verrouillée** : port
   `Transact = <T>(work: (tx: AppDatabase) => Promise<T>) => Promise<T>` injecté dans le store
   Drizzle des groupes. En production, chaque appel ouvre un `Pool` WebSocket
   (`@neondatabase/serverless` + `drizzle-orm/neon-serverless`), exécute la transaction et ferme
   le pool ; en test, `db.transaction` de PGlite. **Les lectures restent sur le driver HTTP.**
   Ordre des verrous, fixe pour éviter tout interblocage : (a) verrou consultatif de quota de
   l'utilisateur (`pg_advisory_xact_lock(hashtextextended('group-quota:' || user_id, 0))`) pour
   créer et rejoindre ; (b) ligne du groupe `SELECT … FOR UPDATE` pour toute écriture du groupe ;
   puis relecture et décision. Les règles de décision sont des fonctions pures partagées par les
   implémentations mémoire et Drizzle.
5. **Succession** : quand le propriétaire part (départ, suppression de compte), dans la même
   transaction : retrait de son adhésion, promotion du membre de plus petit `seq`, suppression
   du lien d'invitation (émis par quelqu'un qui n'est plus membre) ; seul membre, il supprime le
   groupe (adhésions et lien en cascade). `eraseAccountData` gagne une étape
   `groups.leaveAll(userId)` (une transaction par groupe, idempotente) : la suppression par
   l'utilisateur et par l'admin en héritent. La cascade `group_members.user_id → users` reste la
   défense en profondeur.
6. **Non-membre = inexistant** : toute route d'un groupe répond 404 à qui n'en est pas membre,
   exactement comme pour un identifiant inconnu ; 403 seulement à un membre qui n'est pas
   propriétaire. Un lien inconnu, expiré ou révoqué répond une seule et même 404
   `INVITATION_INVALID`.

## Consequences

- Les plafonds tiennent en concurrence réelle (Neon) par construction : le compte est relu sous
  verrou, après l'attente du verrou, dans un nouvel instantané. PGlite étant mono-connexion, les
  tests prouvent la règle et le relu sous transaction, pas l'entrelacement ; une vérification
  sur branche Neon jetable (deux adhésions simultanées au 30ᵉ membre) complète la preuve.
- Une écriture de groupe coûte une poignée de main WebSocket (quelques dizaines de ms en
  `fra1`) : acceptable pour des actions rares. Le chemin WebSocket est nouveau en production ; il
  n'est pas exerçable en CI et se vérifie sur un déploiement de prévisualisation avant fusion.
- Un lien n'est **montrable qu'une fois** (à sa création) : le serveur ne peut pas le
  reconstituer. Le propriétaire voit « un lien actif jusqu'au … » et peut le révoquer ou en créer
  un nouveau (qui invalide l'ancien).
- Le jeton brut n'atteint jamais la base : seule l'empreinte peut apparaître dans une erreur SQL
  journalisée.
- Aucun « au moins un propriétaire » n'est garanti par la base (seulement « au plus un ») : il
  l'est par les transactions de départ ; une suppression d'utilisateur qui contournerait
  `eraseAccountData` laisserait un groupe sans propriétaire (aucun chemin de ce genre aujourd'hui).
- **Orientation pour la spec 014 (non décidée ici)** : une recette de groupe portera un
  `group_id` ; la portée `member` d'ADR-0017 s'étendra par un prédicat d'adhésion —
  `EXISTS (SELECT 1 FROM group_members WHERE group_id = recipes.group_id AND user_id = $userId)`,
  servi par la clé primaire — et, côté mémoire, par l'ensemble des groupes du lecteur, borné à
  10 par le quota. Le type `GroupId` (marqué) et l'index `(user_id)` existent dès 013.
- **Retour arrière** : migration additive, l'ancien code ignore les trois tables ; un revert
  rend les groupes inaccessibles sans rien exposer. Les retirer exige une migration destructive
  dédiée.

## Alternatives considered

- **Instruction unique avec CTE** (`INSERT … SELECT … WHERE (SELECT count(*) …) < 30`) sur le
  driver HTTP : l'instantané de l'instruction précède tout verrou pris en cours d'exécution ;
  dépassement possible en concurrence. Rejeté.
- **Compteurs dénormalisés** (`member_count` avec `CHECK <= 30`, mise à jour conditionnelle) :
  sûr pour le plafond par groupe, mais le plafond par utilisateur exigerait un compteur par
  utilisateur maintenu par chaque cascade (déclencheurs hors drizzle-kit), et la succession reste
  une décision sur plusieurs lignes. Rejeté.
- **`batch()` Neon en `SERIALIZABLE`** : liste d'instructions sans logique intermédiaire,
  spécifique au driver HTTP (absent de PGlite et d'`AppDatabase`), avec reprise sur `40001` à
  écrire. Rejeté.
- **Basculer toute l'API sur le `Pool` WebSocket** : poignée de main à chaque requête de lecture,
  Better Auth compris, pour un besoin limité aux écritures de groupe. Rejeté.
- **Propriétaire en colonne `groups.owner_id`** : « exactement un » par construction, mais une clé
  vers `users` doit choisir entre `CASCADE` (le groupe disparaît avec son propriétaire, contraire
  à CA8) et `RESTRICT` (une succession oubliée bloque l'effacement RGPD), et l'appartenance du
  propriétaire au groupe exigerait une clé composite différée (non générée par drizzle-kit).
  Rejeté au profit du rôle porté par l'adhésion.
- **Jeton dans le chemin** (`/invitation/:token`, `GET /api/invitations/:token`) : journalisé par
  le `logger` Hono, par la réécriture Vercel et par `Referer`. Rejeté. **Jeton dans le
  `returnUrl`** : envoyé à Better Auth puis dans un email (lien magique). Rejeté.
- **Jeton chiffré ou relisible** (pour réafficher le lien) : demande une clé de chiffrement et
  donne à une fuite de base la capacité d'adhérer. Rejeté.
- **Ordre d'arrivée par `(joined_at, user_id)`** : ex æquo fréquents sous horloge figée et ordre
  de `user_id` dépendant de la collation (PGlite et Neon peuvent différer de JavaScript). Rejeté
  au profit de `seq`.
