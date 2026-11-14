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
  facultative ; pas d’image.
- 2026-11-14, après le plan technique :
  - les écritures de groupe passent par une **transaction sur une connexion WebSocket Neon**
    (le pilote HTTP de prod n’en offre pas), essayée sur une preview avant la production ;
  - le lien d’invitation n’est **affiché qu’à sa création** (seule son empreinte est stockée) ;
    pour le repartager, le propriétaire en crée un nouveau, qui invalide l’ancien ;
  - le jeton traverse la connexion par **localStorage, une heure au plus** ;
  - réglages validés : description d’une ligne, 280 caractères au plus ; lien révoqué quand la
    propriété change de main ; les 10 groupes comptent ceux possédés et rejoints ; « Mes
    groupes » trié du plus récemment rejoint ; lien valable 7 jours par défaut ; phrase « vos
    groupes passent à leur membre le plus ancien » sur l’écran de suppression de compte.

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

## Plan technique

Décision structurante : cf. ADR-0018 (`docs/adr/0018-groupes-invitation-par-jeton-hache-et-transfert-de-propriete.md`).
S'appuie sur ADR-0004 (404 avant 403), ADR-0009 (`eraseAccountData`, étapes idempotentes),
ADR-0014 (`ModalDialog`, `ConfirmationFacade`), ADR-0016 (suppression par l'admin via
`eraseAccountData`), ADR-0017 (portée de lecture, que la spec 014 étendra aux groupes).

### 1. Architecture

```
Front (tout en chunks lazy)
  /groupes        (requireSession) ── groups.routes.ts ── GroupsPage ── GroupsFacade ──┐
  /groupes/:id    (requireSession) ── GroupPage ── GroupFacade ─────────────────────────┤
                    ├─ GroupMembers · InvitationPanel (propriétaire) · GroupActions       ├─ GroupsGateway
                    └─ GroupFormDialog (créer / modifier)                                 │  └ HttpGroupsGateway
  /invitation#<jeton> (sans garde) ── InvitationPage ── InvitationFacade ──────────────────┘
                    └─ PendingInvitationStorage (localStorage, 1 h) · retour par /connexion?returnUrl=/invitation
  AccountPage : rubrique « Mes groupes » → /groupes

API Hono  app.route('/api', groupRoutes(deps))
  GET|POST /groups · GET|PATCH|DELETE /groups/:id · DELETE /groups/:id/membership
  DELETE /groups/:id/members/:memberId · PUT|DELETE /groups/:id/invitation
  POST /invitations/preview · POST /invitations/accept          (jeton dans le corps seulement)
     │ décisions pures (group-rules.ts) · vues (group-view.ts) · jeton (invitation-token.ts)
     ▼
GroupStore ── mémoire (runtime dev + contrat) │ Drizzle : lectures sur `db` (HTTP),
                                              │ écritures dans `transact(tx => …)`
                                              │   verrou de quota (consultatif) → groupe FOR UPDATE
                                              ▼
groups · group_members · group_invitations (0010, additive)
eraseAccountData ── groups.leaveAll(userId) (suppression par l'utilisateur et par l'admin)
compose.ts : transact = neonTransactions(DATABASE_URL) (Pool WebSocket par transaction)
```

- **Serveur** : un sous-routeur `groupRoutes(deps)` (`server/groups/group-routes.ts`) monté sur
  `/api` comme `feedbackRoutes`. Les handlers valident, appellent **une** méthode du port
  `GroupStore` qui décide **sous verrou** et rend une issue typée (union discriminée), puis
  traduisent l'issue en réponse. Les règles (plafonds, succession, droits) sont des fonctions
  pures (`group-rules.ts`) appelées par les deux implémentations : le contrat partagé
  (mémoire + PGlite) prouve leur équivalence.
- **Transactions** (ADR-0018, décision 4) : `createDrizzleGroupStore(db, transact)` ; toute
  écriture passe par `transact`, qui reçoit un `tx` ; **aucun** appel à `db` à l'intérieur d'une
  transaction (PGlite tient une connexion exclusive : un appel à `db` dans `transact`
  interbloque le test).
- **Front** : `features/groups/` (domain / infra / ui), chargé uniquement par les routes
  `/groupes` et `/invitation` et par la rubrique du compte (déjà lazy). Le gateway est fourni au
  niveau des routes (`groups.routes.ts`, précédent `admin.routes.ts`) et de `InvitationPage`
  (fournisseurs de composant, précédent `RecipeModeration`) — jamais dans `app.config.ts`.
- **Frontière presenter / view-model** : fonctions pures de `features/groups/domain`
  (`toGroupCard`, `toGroupView`, `toMemberRow`, `invitationStatus`, `successorOf`) ; les facades
  portent les `computed` d'écran (précédent specs 004, 004 bis, 012 : pas de classe presenter).
  Les composants ne gardent que la glue DOM (focus, sélection du lien, dialogue).
- **Décomposition** (fichiers listés en § 2) : `GroupsPage` = en-tête + `GroupList` +
  `GroupFormDialog` ; `GroupPage` = en-tête + `GroupMembers` + `InvitationPanel` (propriétaire) +
  `GroupActions` (modifier, supprimer, quitter) + `GroupFormDialog`. Aucun composant ne mêle
  dérivation et interaction DOM.
- **Landmarks** : le shell (`app.html`) porte `main` et `footer` ; les pages rendent une
  `<section aria-labelledby>` avec un `h1` (précédent `AccountPage`), aucun `header` / `main` /
  `footer`.

### 2. Fichiers à créer / modifier

Serveur :

| Fichier                                                                              | Action        | Rôle                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------ | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `server/db/schema.ts`                                                                | modifier      | `groups`, `groupMembers`, `groupInvitations` (§ 3).                                                                                                                                        |
| `server/db/migrations/0010_*.sql` + `meta/0010_snapshot.json` + `meta/_journal.json` | générer       | `pnpm db:generate`, jamais écrits à la main ; SQL relu contre le contrat § 3.                                                                                                              |
| `server/db/migrations.spec.ts`                                                       | modifier (qa) | Tables, clés, contraintes, index, 0000 → 0010 sans perte.                                                                                                                                  |
| `server/db/transactions.ts`                                                          | créer         | `Transact` (type) ; `neonTransactions(databaseUrl): Transact` (`Pool` par appel, `pool.on('error', …)` journalisé, `pool.end()` en `finally`).                                             |
| `server/groups/group-store.ts`                                                       | créer         | Port `GroupStore`, schémas `Stored*` (Zod, `.readonly()`), `GroupId`, issues typées, `createInMemoryGroupStore()`.                                                                         |
| `server/groups/group-rules.ts`                                                       | créer         | Pur : `decideCreation`, `decideJoin`, `decideLeave`, `decideRemoval`, `decideOwnerAction` (§ 3).                                                                                           |
| `server/groups/invitation-token.ts`                                                  | créer         | `newInvitationToken(): { token; hash }`, `invitationTokenHash(token)` (`randomBytes(32)`, SHA-256, base64url).                                                                             |
| `server/groups/group-view.ts`                                                        | créer         | `toGroupSummaryView`, `toGroupDetailView(stored, viewerId, now)` (lien actif seulement pour le propriétaire).                                                                              |
| `server/groups/group-routes.ts`                                                      | créer         | Les 11 routes (§ 4).                                                                                                                                                                       |
| `server/db/drizzle-group-store.ts`                                                   | créer         | `createDrizzleGroupStore(db, transact)` ; verrous § 4.                                                                                                                                     |
| `server/account/account-erasure.ts`                                                  | modifier      | Port `groups: Pick<GroupStore, 'leaveAll'>` ; étape après les photos.                                                                                                                      |
| `server/app.ts`                                                                      | modifier      | `AppDeps.groups` ; montage `groupRoutes` ; budgets `group-create`, `group-invite`, `group-join`.                                                                                           |
| `server/compose.ts`                                                                  | modifier      | `groups = db ? createDrizzleGroupStore(db, neonTransactions(url)) : createInMemoryGroupStore()` ; passé à `createApp` et à `eraseAccountData`.                                             |
| `server/testing/test-app.ts`                                                         | modifier (qa) | `groups` par défaut : `createInMemoryGroupStore()`.                                                                                                                                        |
| `server/testing/groups.ts`                                                           | créer (qa)    | `groupScene(clock)` (PGlite : auth + store Drizzle des groupes, `transact = (work) => db.transaction(work)`, `eraseAccountData` composé), chemins, `createGroup`, `issueLink`, `joinWith`. |
| Specs (qa)                                                                           | créer         | `server/group-store.spec.ts` (contrat), `server/groups/*.spec.ts`.                                                                                                                         |

Partagé :

| Fichier                                             | Action | Rôle                                             |
| --------------------------------------------------- | ------ | ------------------------------------------------ |
| `src/app/core/models/group.model.ts` (+ `.spec.ts`) | créer  | Schémas et constantes § 3, partagés front / API. |

Front :

| Fichier                                                                                                         | Action     | Rôle                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/app/app.routes.ts`                                                                                         | modifier   | `groupes` (`canActivate: [requireSession]`, `loadChildren`) ; `invitation` (`loadComponent`, sans garde).                                                                                                                |
| `src/app/features/groups/groups.routes.ts`                                                                      | créer      | `''` → `GroupsPage`, `':id'` → `GroupPage` ; fournisseur `GroupsGateway`.                                                                                                                                                |
| `src/app/features/groups/domain/groups.gateway.ts`                                                              | créer      | Port abstrait `GroupsGateway` (§ 5).                                                                                                                                                                                     |
| `src/app/features/groups/infra/http-groups.gateway.ts` (+ spec)                                                 | créer      | `HttpGroupsGateway` : Zod sur chaque réponse, ids par `encodeURIComponent`, jeton dans le corps.                                                                                                                         |
| `src/app/features/groups/infra/pending-invitation.storage.ts` (+ spec)                                          | créer      | `PendingInvitationStorage` : `localStorage` `recetteflix_pending_invitation_v1`, `{ token, savedAt }` validé par Zod, expiré après 1 h (`Clock`), tolérant au stockage indisponible (précédent `LocalFavoritesStorage`). |
| `src/app/features/groups/infra/clipboard.ts`                                                                    | créer      | `copyText(text): Promise<boolean>` (`navigator.clipboard?.writeText`, `false` si absent ou refusé).                                                                                                                      |
| `src/app/features/groups/domain/group-card.ts` (+ spec)                                                         | créer      | `toGroupCard(summary)` : `{ id, name, membersLabel, roleLabel, link }`.                                                                                                                                                  |
| `src/app/features/groups/domain/group-view.ts` (+ spec)                                                         | créer      | `toGroupView(detail)`, `toMemberRow(member, viewerRole)`, `successorOf(members, viewerId)`, `invitationStatus(invitation)`.                                                                                              |
| `src/app/features/groups/domain/invitation-link.ts` (+ spec)                                                    | créer      | `invitationLink(origin, token)`, `tokenFromFragment(fragment)` (Zod, `null` si invalide).                                                                                                                                |
| `src/app/features/groups/domain/invitation-duration.ts`                                                         | créer      | `INVITATION_DURATIONS` (1, 7, 30 jours ; défaut 7), même forme que `ban-duration.ts`.                                                                                                                                    |
| `src/app/features/groups/domain/group-confirmations.ts` (+ spec)                                                | créer      | `leaveRequest`, `memberRemovalRequest`, `groupDeletionRequest`, `linkReplacementRequest`.                                                                                                                                |
| `src/app/features/groups/group-notices.ts` (+ spec)                                                             | créer      | Toasts de succès, `groupFailureNotice(cause)` (codes § 4, puis `failureNotice`).                                                                                                                                         |
| `src/app/features/groups/groups.facade.ts`                                                                      | créer      | `GroupsFacade` (liste, création).                                                                                                                                                                                        |
| `src/app/features/groups/group.facade.ts`                                                                       | créer      | `GroupFacade` (détail, actions, lien émis).                                                                                                                                                                              |
| `src/app/features/groups/invitation.facade.ts`                                                                  | créer      | `InvitationFacade` (jeton, aperçu, adhésion).                                                                                                                                                                            |
| `src/app/features/groups/ui/groups-page.ts` (+ spec)                                                            | créer      | « Mes groupes » : `h1`, statut, liste, état vide, « Créer un groupe ».                                                                                                                                                   |
| `src/app/features/groups/ui/group-list.ts`                                                                      | créer      | Liste présentationnelle des cartes (lien, nom, membres, rôle).                                                                                                                                                           |
| `src/app/features/groups/ui/group-form-dialog.ts` (+ spec)                                                      | créer      | Dialogue créer / modifier (Signal Forms, `validateStandardSchema`, précédent `BanDialog`).                                                                                                                               |
| `src/app/features/groups/ui/group-page.ts` (+ spec)                                                             | créer      | Page d'un groupe, état introuvable.                                                                                                                                                                                      |
| `src/app/features/groups/ui/group-members.ts`                                                                   | créer      | Liste des membres, « Retirer » (propriétaire).                                                                                                                                                                           |
| `src/app/features/groups/ui/invitation-panel.ts` (+ spec)                                                       | créer      | Durée, créer, copier (repli), révoquer, lien actif.                                                                                                                                                                      |
| `src/app/features/groups/ui/group-actions.ts`                                                                   | créer      | « Modifier », « Supprimer le groupe » (propriétaire), « Quitter le groupe ».                                                                                                                                             |
| `src/app/features/groups/ui/invitation-page.ts` (+ spec)                                                        | créer      | `/invitation` : lecture du fragment, aperçu, confirmation, états d'erreur.                                                                                                                                               |
| `src/app/features/account/ui/account-page.ts`                                                                   | modifier   | Rubrique « Mes groupes » (`/groupes`, icônes `users-three` / `users-three-fill`) après « Mes favoris ».                                                                                                                  |
| `src/app/shared/ui/icon/icons.manifest.json` + sprite généré                                                    | modifier   | `users-three`, `users-three-fill`, `copy` ; `pnpm icons:build`.                                                                                                                                                          |
| `src/app/features/account/ui/delete-account-section.ts`, `src/app/features/admin/domain/admin-confirmations.ts` | modifier   | Une phrase : les groupes passent au membre le plus ancien (question à l'utilisateur, cf. § 9).                                                                                                                           |
| `src/app/features/groups/testing/groups-http.ts`                                                                | créer (qa) | `aGroupSummary`, `aGroupDetail`, `aGroupMember`, `anIssuedInvitation`, `anInvitationPreview`, matchers.                                                                                                                  |

### 3. Modèles de données

**Base (`server/db/schema.ts`)** :

```ts
export const groups = pgTable(
  'groups',
  {
    id: text('id').primaryKey(), // randomUUID()
    name: text('name').notNull(),
    description: text('description'),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    check('groups_name_check', sql`char_length(${t.name}) BETWEEN 1 AND 60`),
    check(
      'groups_description_check',
      sql`${t.description} IS NULL OR char_length(${t.description}) BETWEEN 1 AND 280`,
    ),
  ],
);

export const groupMembers = pgTable(
  'group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<GroupRole>().notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true, precision: 3 }).notNull(),
    seq: bigint('seq', { mode: 'number' }).generatedAlwaysAsIdentity().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.groupId, t.userId] }),
    index('group_members_user_id_idx').on(t.userId),
    uniqueIndex('group_members_one_owner_idx')
      .on(t.groupId)
      .where(sql`${t.role} = 'owner'`),
    check('group_members_role_check', sql`${t.role} IN ('owner', 'member')`),
  ],
);

export const groupInvitations = pgTable(
  'group_invitations',
  {
    groupId: text('group_id')
      .primaryKey()
      .references(() => groups.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, precision: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [
    uniqueIndex('group_invitations_token_hash_idx').on(t.tokenHash),
    check('group_invitations_token_hash_check', sql`char_length(${t.tokenHash}) = 43`),
  ],
);
```

- **Contrat SQL attendu de `0010`** : trois `CREATE TABLE`, leurs clés étrangères en `ON DELETE
CASCADE`, la clé primaire composite, la colonne d'identité, deux index uniques (dont le partiel
  `WHERE role = 'owner'`), un index simple, quatre `CHECK`. **Aucun** `ALTER` ni `DROP` sur une
  table existante. Expand pur : l'ancien code ignore les tables.
- Horodatages en précision 3, fournis par la `Clock` injectée (précédent `recipe_comments`).
- Pas de défaut SQL sur les dates : le store les écrit toujours (horloge figée en test).

**Schémas partagés** (`src/app/core/models/group.model.ts`, types par `z.infer`, `.readonly()`
sur les sorties) :

- `GROUP_MAX_MEMBERS = 30`, `MAX_GROUPS_PER_USER = 10`, `GROUP_NAME_MAX = 60`,
  `GROUP_DESCRIPTION_MAX = 280`.
- `GroupNameSchema` : refus de tout caractère de contrôle **avant** `trim` (précédent
  `UserNameSchema`), `trim`, `min(1)`, `max(60)`. `max` compte en unités UTF-16, `char_length` en
  points de code : l'API n'accepte jamais ce que la base refuse (précédent `CommentBodySchema`).
- `GroupDescriptionSchema` : même refus des caractères de contrôle (une ligne), `trim`,
  `max(280)`, chaîne vide → `null`.
- `CreateGroupSchema = z.object({ name, description: GroupDescriptionSchema.nullable() })` ;
  `UpdateGroupSchema` = partiel, refus d'un patch vide (précédent `UpdateCommentSchema`).
- `GroupRoleSchema = z.enum(['owner', 'member'])`.
- `GroupSummarySchema = { id, name, memberCount: int 1..30, role }` ; liste : tableau `.readonly()`.
- `GroupMemberSchema = { id, name, role, joinedAt: z.iso.datetime(), isViewer: boolean }`.
- `GroupDetailSchema = z.discriminatedUnion('viewerRole', [owner, member])` — partie commune
  `{ id, name, description: string | null, members: array(GroupMemberSchema).max(30) }` ;
  la variante `owner` porte seule `invitation: { expiresAt } | null` (lien **actif** uniquement).
  Contrainte structurelle encodée dans le type : un membre ne reçoit aucune information de lien.
- `members` est **ordonné par arrivée** (contrat) ; le successeur affiché côté front est le
  premier membre de la liste autre que le lecteur.
- `InvitationTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)` ;
  `InvitationRequestSchema = z.object({ token })`.
- `InvitationDurationSchema = z.union([z.literal(1), z.literal(7), z.literal(30)])` ;
  `IssueInvitationSchema = z.object({ durationDays })` ; `IssuedInvitationSchema = { token, expiresAt }`.
- `InvitationPreviewSchema = z.discriminatedUnion('status', [{ status: 'invited', groupName,
memberCount }, { status: 'member', groupId, groupName }])`.
- `JoinedGroupSchema = { groupId }` ; `LeftGroupSchema = { outcome: 'left' | 'group-deleted' }`.

**Serveur** (`server/groups/group-store.ts`) :

- `GroupIdSchema = z.uuid().brand<'GroupId'>()` ; un paramètre de route qui ne le satisfait pas
  vaut 404 (même réponse qu'un groupe inconnu). Préparé pour la spec 014.
- `GroupMemberIdentity = Readonly<{ id: UserId; name: string }>` (le nom ne sert qu'à
  l'implémentation mémoire ; Drizzle joint `users.name`, précédent `CommentAuthor`).
- Port (toutes les écritures décident sous verrou ; `at: Date` vient de la `Clock`) :

```ts
interface GroupStore {
  listFor(userId: UserId): Promise<readonly StoredGroupSummary[]>; // joined_at DESC, seq DESC
  getForMember(id: GroupId, userId: UserId): Promise<StoredGroupDetail | null>; // null : inconnu ou non-membre
  create(owner: GroupMemberIdentity, input: CreateGroupInput, at: Date): Promise<CreationOutcome>;
  update(
    id: GroupId,
    actor: UserId,
    patch: UpdateGroupInput,
  ): Promise<OwnerActionOutcome<StoredGroupDetail>>;
  remove(id: GroupId, actor: UserId): Promise<OwnerActionOutcome<void>>;
  leave(id: GroupId, userId: UserId): Promise<LeaveOutcome>;
  removeMember(id: GroupId, actor: UserId, member: UserId): Promise<RemovalOutcome>;
  issueInvitation(
    id: GroupId,
    actor: UserId,
    invitation: Readonly<{ tokenHash: string; expiresAt: Date; at: Date }>,
  ): Promise<OwnerActionOutcome<void>>;
  revokeInvitation(id: GroupId, actor: UserId): Promise<OwnerActionOutcome<void>>;
  previewInvitation(tokenHash: string, userId: UserId, at: Date): Promise<PreviewOutcome>;
  join(tokenHash: string, member: GroupMemberIdentity, at: Date): Promise<JoinOutcome>;
  leaveAll(userId: UserId): Promise<void>; // idempotent, une transaction par groupe
}
```

- Issues (unions discriminées, `assertNever` dans les handlers) :
  - `CreationOutcome = { kind: 'created'; group: StoredGroupDetail } | { kind: 'quota-reached' }` ;
  - `OwnerActionOutcome<T> = { kind: 'done'; value: T } | { kind: 'not-found' } | { kind: 'not-owner' }` ;
  - `LeaveOutcome = { kind: 'left' } | { kind: 'transferred'; to: UserId } | { kind: 'group-deleted' } | { kind: 'not-found' }` ;
  - `RemovalOutcome = { kind: 'removed' } | { kind: 'not-found' } | { kind: 'not-owner' } | { kind: 'owner-target' }` ;
  - `PreviewOutcome = { kind: 'invited'; groupName; memberCount } | { kind: 'member'; groupId; groupName } | { kind: 'invalid' }` ;
  - `JoinOutcome = { kind: 'joined' | 'already-member'; groupId } | { kind: 'invalid' } | { kind: 'group-full' } | { kind: 'quota-reached' }`.
- `StoredGroupDetail` : `{ id, name, description, members (ordre seq), invitation: { expiresAt } | null }`
  (brut ; la vue décide de ce que voit le lecteur).
- **Règles pures** (`group-rules.ts`, carve-out unitaire) :
  - `decideCreation(groupsOfUser)` → `quota-reached` si `>= 10` ;
  - `decideJoin({ invitationValid, alreadyMember, memberCount, groupsOfUser })` dans cet ordre :
    `invalid` → `already-member` → `group-full` (`>= 30`) → `quota-reached` (`>= 10`) → `join` ;
  - `decideLeave(membersByArrival, leaver)` → `not-member` | `delete-group` (seul) |
    `leave` | `transfer(heir)` (propriétaire : premier membre par `seq` autre que lui) ;
  - `decideRemoval(members, actor, target)` → `not-found` (acteur ou cible non membre) |
    `not-owner` | `owner-target` | `remove`.
- **Calibrations** (pari explicite, cf. § 9) : le quota de 10 compte **toutes** les adhésions
  (possédées et rejointes) ; un lien expiré n'est pas purgé (remplacé à la création suivante,
  supprimé avec le groupe) ; description d'une seule ligne, 280 caractères.

**Immutabilité** : types `readonly` / `ReadonlyArray` ; facades exposées en `Signal<T>`
(`computed` / `.asReadonly()`), jamais `WritableSignal`.

### 4. API, réactivité et comportements

Chaîne de middlewares : débit → `signedIn` → `validate(param)` → `validate(json)` → store.
Toutes les réponses de lecture : `cache-control: no-store`. Erreurs RFC 9457 (`problem()`).

| Route                                      | Débit                 | Réponses                                                                                                                             |
| ------------------------------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/groups`                          | —                     | 200 `GroupSummary[]` ; 401.                                                                                                          |
| `POST /api/groups`                         | `group-create` 5/min  | 201 `GroupDetail` (propriétaire) ; 400 ; 401 ; 409 `GROUP_QUOTA_REACHED` ; 429.                                                      |
| `GET /api/groups/:id`                      | —                     | 200 `GroupDetail` ; 401 ; 404 (inconnu, non-membre, id non UUID).                                                                    |
| `PATCH /api/groups/:id`                    | `write`               | 200 `GroupDetail` ; 400 ; 401 ; 403 `GROUP_OWNER_ONLY` ; 404 ; 429.                                                                  |
| `DELETE /api/groups/:id`                   | `write`               | 204 ; 401 ; 403 `GROUP_OWNER_ONLY` ; 404 ; 429.                                                                                      |
| `DELETE /api/groups/:id/membership`        | `write`               | 200 `{ outcome: 'left' \| 'group-deleted' }` ; 401 ; 404 ; 429.                                                                      |
| `DELETE /api/groups/:id/members/:memberId` | `write`               | 204 ; 401 ; 403 `GROUP_OWNER_ONLY` ; 404 (acteur ou cible non membre) ; 409 `OWNER_NOT_REMOVABLE` ; 429.                             |
| `PUT /api/groups/:id/invitation`           | `group-invite` 10/min | 200 `IssuedInvitation` ; 400 ; 401 ; 403 ; 404 ; 429.                                                                                |
| `DELETE /api/groups/:id/invitation`        | `group-invite`        | 204 (idempotent) ; 401 ; 403 ; 404 ; 429.                                                                                            |
| `POST /api/invitations/preview`            | `group-join` 10/min   | 200 `InvitationPreview` ; 400 ; 401 ; 404 `INVITATION_INVALID` ; 429.                                                                |
| `POST /api/invitations/accept`             | `group-join`          | 200 `{ groupId }` (rejoint ou déjà membre) ; 400 ; 401 ; 404 `INVITATION_INVALID` ; 409 `GROUP_FULL` \| `GROUP_QUOTA_REACHED` ; 429. |

- **Codes de débit** : par IP comme les budgets existants (`limit(bucket, perMinute)`), le
  budget précède l'authentification (précédent `writeLimit, signedIn`). `group-join` est
  partagé par l'aperçu et l'adhésion.
- **Expiration** : `expiresAt = at + durationDays × 86 400 000 ms` ; un lien est valide si
  `expires_at > at` (strict).
- **Jeton** : `newInvitationToken()` à chaque `PUT` ; la réponse est le seul endroit où le jeton
  brut apparaît. Aperçu et adhésion hachent le jeton reçu puis cherchent l'empreinte.
- **Verrous Drizzle** (ADR-0018, décision 4), dans `transact` :
  - `create` : verrou de quota de l'utilisateur → compte des adhésions → `decideCreation` →
    insertion du groupe et de l'adhésion `owner`.
  - `join` : lecture du lien par empreinte (→ `groupId`) → verrou de quota → `SELECT … FOR
UPDATE` du groupe → **relecture** du lien (valide, même groupe) et des comptes → `decideJoin`
    → insertion `member`. Un lien révoqué entre la première lecture et le verrou donne `invalid`.
  - `leave`, `removeMember`, `update`, `remove`, `issueInvitation`, `revokeInvitation` :
    `SELECT … FOR UPDATE` du groupe → lecture des adhésions par `seq` → décision → écritures.
    Transfert : `DELETE` de l'adhésion du partant **puis** `UPDATE … SET role = 'owner'` de
    l'héritier (l'index partiel unique est respecté à chaque instruction), puis `DELETE` du lien.
  - `leaveAll` : identifiants des groupes du compte (lecture), puis `leave` par groupe, par
    identifiant croissant.
- **Mémoire** : mêmes règles pures, opérations synchrones (aucun `await` entre lecture et
  écriture), `seq` par compteur.
- **Vues** (`group-view.ts`) : `viewerRole` du lecteur, `isViewer` par membre ; la variante
  `owner` ne porte le lien que s'il est actif à `clock.now()`.
- **Effacement de compte** : `eraseAccountData` → `photos` → **`groups.leaveAll`** →
  favoris → votes → commentaires → recettes. Transmet ou supprime chaque groupe selon CA6.
- **Journaux** : aucun événement d'audit (aucune action d'administration) ; le jeton n'apparaît
  dans aucun chemin, aucune chaîne de requête, aucun message d'erreur ; seule l'empreinte atteint
  la base.

**Front — réactivité et comportements** (signals d'abord ; `rxResource` + `firstValueFrom`, le
gateway rend des `Observable`, précédent `AdminAccountsFacade`) :

- `GroupsFacade` (`@Injectable()`, fournie par `GroupsPage`) : `groups = rxResource(list)` ;
  `cards` (`toGroupCard`), `summary` (« 2 groupes » / « Vous ne faites partie d’aucun groupe. »),
  `readFailed`, `atQuota` (`>= 10`, information seule : le serveur décide) ; `create(input)` →
  toast « Groupe « X » créé. » puis navigation `/groupes/:id` ; 409 → toast, dialogue fermé.
- `GroupFacade` (`@Injectable()`, fournie par `GroupPage`, entrée `id` par
  `withComponentInputBinding`) : `group = rxResource(get(id))` ; `view` (`toGroupView`) ;
  `notFound` (404) ; `busy` ; `issued = signal<IssuedLink | null>` (lien à afficher, effacé à la
  révocation ou au départ de la page) ; actions `rename`, `deleteGroup`, `leave`,
  `removeMember(row)`, `issueLink(days)`, `revokeLink()`, `copyLink()`. Chaque action :
  exclusive, confirmation (`ConfirmationFacade`) si destructive, requête, effets et toast
  **dans** une tâche `PendingTasks` ouverte après la confirmation (précédent `ModerationFacade`,
  journal 004 bis T7 : sans elle, la stabilité précède la mise à jour), 404 → toast
  `warning` « Ce groupe n’existe plus ou vous n’en faites plus partie. » + `/groupes`.
- `InvitationFacade` (`@Injectable()`, fournie par `InvitationPage`) — état unique, union
  discriminée : `reading` | `signed-out` | `none` (aucun jeton) | `invalid` |
  `{ kind: 'invited'; groupName; memberCount }` | `{ kind: 'member'; groupId; groupName }` |
  `joining` | `refused` (`GROUP_FULL` / `GROUP_QUOTA_REACHED`, message) | `failed` (réseau,
  « Réessayer »). Séquence à l'arrivée :
  1. jeton lu dans le fragment (`tokenFromFragment`) ; s'il est valide, il est écrit dans
     `PendingInvitationStorage` ; le fragment est **toujours** retiré
     (`router.navigate([], { fragment: undefined, replaceUrl: true })`) ;
  2. sinon, jeton relu du stockage (≤ 1 h) ; aucun → `none` ;
  3. session inconnue → `await session.whenKnown()` ; visiteur → redirection
     `/connexion?returnUrl=/invitation` (`replaceUrl`), jeton gardé ;
  4. connecté → aperçu ; `invalid` → stockage vidé ; confirmer → adhésion → stockage vidé,
     toast « Vous avez rejoint « X ». », navigation `/groupes/:id`. « Plus tard » vide le
     stockage et mène à `/groupes`.
- `returnUrl` : `/invitation` et `/groupes…` passent par `safeReturnUrl` existant (anti
  open-redirect) ; la garde `requireSession` existante fournit `state.url`.
- `copyLink()` : `copyText(link)` ; succès → toast « Lien copié. » ; échec → le champ du lien
  reçoit le focus, son texte est sélectionné, message inline « Copie impossible : le lien est
  sélectionné, copiez-le avec Ctrl+C ou un appui long. » (pas de `document.execCommand`).
- **Session** : un lien gardé en stockage est consommé par la première personne connectée sur
  ce navigateur dans l'heure ; elle doit confirmer (aperçu explicite).

### 5. État partagé & coordination

- **`GroupsFacade`**, **`GroupFacade`**, **`InvitationFacade`** : **facades** instance-scopées
  à leur page ; elles coordonnent gateway, confirmation, notifications, routeur, stockage.
  Aucun état partagé entre composants non liés (seuil de store non atteint). Jamais suffixées
  `Store`.
- **`GroupsGateway`** (port, `features/groups/domain`) : `list()`, `create(input)`, `get(id)`,
  `update(id, patch)` → `Observable<GroupDetail>` ; `remove(id)`, `removeMember(id, memberId)`,
  `revokeInvitation(id)` → `Observable<void>` ; `leave(id)` → `Observable<LeftGroup>` ;
  `issueInvitation(id, durationDays)` → `Observable<IssuedInvitation>` ; `preview(token)` →
  `Observable<InvitationPreview>` ; `accept(token)` → `Observable<JoinedGroup>`.
  `HttpGroupsGateway` valide chaque réponse par Zod.
- **`PendingInvitationStorage`** : frontière de stockage (seul fake légitime côté front, liste
  fermée du profil) ; le jeton lu est revalidé par `InvitationTokenSchema`.
- **Serveur** : `GroupStore` est le gateway de persistance (port injecté dans `createApp`) ;
  `Transact` est un port d'infrastructure, injecté au store Drizzle seulement.

### 6. Accessibilité, sécurité, rendu

- **« Mes groupes »** : `h1` « Mes groupes » (`appFocusOnArrival` après création annulée ou
  départ d'un groupe), statut `<p role="status">`, liste `<ul>` de liens (nom, « 3 membres »,
  badge texte « Propriétaire » / « Membre » — jamais la seule couleur). État vide : phrase,
  bouton « Créer un groupe », aide « Pour rejoindre un groupe, ouvrez le lien d’invitation
  reçu. ». Erreur de lecture inline + « Réessayer » (pas de toast).
- **Page d'un groupe** : `h1` nom ; description en texte ; `h2` « Membres (3 sur 30) »
  (`tabindex="-1"`, focus après un retrait) ; liste `<ul>` : nom, « (vous) », rôle, « Membre depuis
  le 14 novembre 2026 » (`formatLongDate`) ; « Retirer » par membre non propriétaire
  (`aria-describedby` vers le nom). Introuvable : `h1` « Groupe introuvable », lien vers
  `/groupes`.
- **Invitation (propriétaire)** : `h2` « Inviter » ; groupe de boutons radio « Durée du lien »
  (`fieldset` / `legend`, 1, 7, 30 jours, 7 par défaut) ; « Créer le lien » ; lien émis dans un
  `<input readonly>` étiqueté « Lien d’invitation » + « Copier le lien » ; mention « Ce lien ne
  sera plus affiché après avoir quitté la page. » ; lien actif : « Un lien est actif jusqu’au
  … », « Révoquer le lien », « Créer un nouveau lien » (confirmation : l'ancien cesse de
  fonctionner).
- **Dialogues** : `GroupFormDialog` (`dialog[appModalDialog]`, `aria-labelledby`, focus initial
  sur le nom, compteurs `n/60` et `n/280`, erreurs par champ, `focusFirstInvalidField`) ;
  confirmations par `ConfirmationFacade` / `ConfirmDialog` (ADR-0014) — retour du focus à
  l'ouvreur à l'annulation.
- **Confirmations** (textes) : quitter, membre — « Quitter « X » ? » / « Vous n’y aurez plus
  accès. » ; quitter, propriétaire avec membres — « La propriété passera à {successeur}. » ;
  quitter, seul — « Vous êtes le dernier membre : le groupe sera supprimé. » ; retirer —
  « Retirer {nom} du groupe ? » ; supprimer — « Supprimer « X » ? Ses membres en perdront
  l’accès. Cette action est définitive. » ; nouveau lien — « Le lien actuel cessera de
  fonctionner. ».
- **Toasts** (`success`) : « Groupe « X » créé. », « Groupe modifié. », « Groupe supprimé. »,
  « Vous avez quitté « X ». », « « X » a été supprimé : vous en étiez le dernier membre. »,
  « {nom} a été retiré du groupe. », « Lien d’invitation créé. », « Lien copié. », « Lien
  révoqué. », « Vous avez rejoint « X ». ». Échecs : `groupFailureNotice` — `GROUP_QUOTA_REACHED`
  « Vous faites déjà partie de 10 groupes. », `GROUP_FULL` « Ce groupe a atteint 30 membres. »,
  `INVITATION_INVALID` « Ce lien d’invitation n’est plus valide. Demandez-en un nouveau. »,
  `GROUP_OWNER_ONLY` « Action réservée au propriétaire du groupe. », sinon `failureNotice`.
- **Page `/invitation`** : `h1` « Invitation » ; aperçu « Rejoindre « X » ? 3 membres » +
  « Rejoindre le groupe » / « Plus tard » ; déjà membre : « Vous faites déjà partie de « X ». »
  - lien vers le groupe ; invalide : `h1` + message `INVITATION_INVALID`, sans nom de groupe ;
    statut `role="status"` pendant la lecture, `aria-busy` pendant l'adhésion.
- **Contrastes** — paires **reprises du tableau calculé de la spec 004 § 6** (OKLCH de
  `node_modules/tailwindcss/theme.css` → sRGB → luminance WCAG, `(L1 + 0,05) / (L2 + 0,05)`) ;
  aucune nouvelle paire n'est introduite :

  | Usage                                       | Couleurs                            | Ratio        | Seuil |
  | ------------------------------------------- | ----------------------------------- | ------------ | ----- |
  | Boutons secondaires, badges de rôle         | `zinc-200` / `zinc-800`             | 11,74        | 4,5   |
  | Bouton principal / confirmation destructive | `white` / `red-600`                 | 4,77         | 4,5   |
  | Textes et dates des listes                  | `zinc-300` · `zinc-400` / `#141414` | 12,46 · 7,02 | 4,5   |

  Toute autre paire introduite au GREEN se calcule par la même formule et s'ajoute ici.

- `focus-visible:outline-2 outline-white` ; nouveaux `:hover` sous `@media (hover: hover)`.
- **Sécurité** : identité du `Viewer` serveur seule (jamais d'identifiant d'acteur dans un
  corps) ; 404 sans fuite (non-membre = inconnu, lien expiré = révoqué = inconnu) ; CSRF
  `Origin`, `bodyLimit` 64 Ko ; textes interpolés, jamais `[innerHTML]` (noms et descriptions
  saisis par des tiers) ; jeton jamais dans une URL HTTP, un `returnUrl`, un journal, ni
  l'historique (fragment retiré) ; `no-store`.
- **Poids** : `app.routes.ts` gagne deux entrées et l'URL du sprite change de hachage ; le reste
  (modèle, gateway, facades, pages) est en chunks. Mesure avant / après à chaque tranche front
  (`pnpm build`), écart toléré ≤ 1 kB sur le bundle initial (668,90 kB).

### 7. Bibliothèques

Aucun ajout de dépendance. Nouveaux points d'entrée de paquets déjà installés :
`drizzle-orm/neon-serverless` et `Pool` de `@neondatabase/serverless@1.2.0` (transactions
interactives, WebSocket global de Node 24, ADR-0018). Réutilisés : Zod 4, Hono,
`@angular/forms/signals`, `rxResource`, `ModalDialog`, `ConfirmationFacade`,
`NotificationStore`, `formatLongDate`, `safeReturnUrl`, `requireSession`, `FocusOnArrival`.

### 8. Stratégie de test (contrat pour `qa`)

- **Contrat `GroupStore`** (`server/group-store.spec.ts`, mémoire + Postgres via PGlite migré,
  `transact = (work) => db.transaction(work)`) : chaque règle (plafonds aux bornes 9/10 et 29/30,
  succession par ordre d'arrivée sous horloge figée, suppression du groupe vide, lien unique,
  expiration stricte, `leaveAll`), ensembles attendus écrits en clair. Concurrence : `Promise.all`
  de deux adhésions au 29ᵉ membre → exactement une `joined`, une `group-full` ; idem quota.
  PGlite sérialise : ces tests prouvent la relecture sous transaction, pas l'entrelacement (cf.
  § 9).
- **Pur** (carve-out) : `group-rules.ts` (`it.each` des tables de décision, ordre des refus),
  `invitation-token.ts` (43 caractères base64url, deux jetons distincts, empreinte déterministe
  et ≠ jeton), schémas Zod partagés, domain front (`toGroupCard`, `toGroupView`,
  `successorOf`, `invitationLink`, `tokenFromFragment`, `groupFailureNotice`, confirmations).
- **Routes** (`app.request()`, `groupScene`, sessions réelles, `Clock` figée) : chaque code du
  tableau § 4 ; 401 sur **chaque** route (`it.each`) ; 404 identiques pour un inconnu et un
  non-membre (corps comparés) ; débit : `it.each` × 3 budgets ; **jeton absent des journaux** :
  `vi.spyOn(console, 'log' | 'info' | 'error')` pendant émission, aperçu et adhésion, aucune
  sortie ne contient le jeton.
- **Effacement** : suppression de compte par l'utilisateur **et** par l'admin (scènes existantes
  d'`account-deletion.spec.ts` / `admin-account-delete.spec.ts`) → groupes transmis ou supprimés.
- **Migrations** : tables, contraintes, index, cascades, refus d'un second propriétaire et d'un
  doublon d'adhésion, 0000 → 0010.
- **UI** (Testing Library, `HttpTestingController`, `ConfirmDialog` et `ToastStack` rendus à
  côté, sessions par le builder) : listes, états vide / erreur / introuvable, dialogues,
  confirmations acceptées / annulées, toasts, focus, requêtes **sans jeton dans l'URL**
  (jeton dans le corps), fragment retiré, stockage lu / vidé, axe.
- **Hors suite** (fin T8) : clavier, 1280 et 375 px, chunks absents du chargement initial,
  bundle ± 1 kB ; répétition de `0010` sur branche Neon jetable **et** essai du chemin
  WebSocket (création, adhésion, deux adhésions simultanées au 30ᵉ membre) sur la
  prévisualisation Vercel, puis application en production avec l'accord de l'utilisateur,
  **avant** fusion.

### Tranches

- **Tranche 1 — créer un groupe et lister « Mes groupes » (serveur)** : `0010` (les trois
  tables, une seule migration), `group.model.ts` (création, résumé, détail), `GroupStore`
  (`create`, `listFor`, `getForMember`) mémoire + Drizzle, `Transact` + `neonTransactions`,
  `decideCreation`, `group-view.ts`, `POST` / `GET /api/groups`, `GET /api/groups/:id`, budget
  `group-create`, branchement `compose.ts` / `test-app.ts`. **Fin** : CA1, CA2 et CA3 côté
  serveur (quota 10, 404 sans fuite, ordre d'arrivée) ; `pnpm check:quick` vert.
- **Tranche 2 — inviter et rejoindre par lien (serveur)** : `invitation-token.ts`,
  `issueInvitation` / `revokeInvitation` / `previewInvitation` / `join`, `decideJoin`, `PUT` /
  `DELETE …/invitation`, `POST /api/invitations/preview|accept`, budgets `group-invite` /
  `group-join`, variante `owner` du détail avec lien actif. **Fin** : CA4 et CA5 côté serveur
  (lien unique, expiration, révocation, déjà membre, 30, 10, jeton jamais journalisé).
- **Tranche 3 — quitter, retirer, transmettre la propriété (serveur)** : `leave`,
  `removeMember`, `decideLeave`, `decideRemoval`, `DELETE …/membership`, `DELETE
…/members/:memberId`, lien supprimé au transfert. **Fin** : CA6 côté serveur (membre le plus
  ancien, groupe supprimé quand le dernier part, propriétaire non retirable).
- **Tranche 4 — modifier, supprimer un groupe, effacement du compte (serveur)** : `update`,
  `remove`, `PATCH` / `DELETE /api/groups/:id`, `leaveAll`, étape de `eraseAccountData`. **Fin** :
  CA7 et CA8 côté serveur (suppression par l'utilisateur et par l'admin) ; CA9 complet côté
  serveur.
- **Tranche 5 — « Mes groupes » et création (front)** : routes `/groupes` lazy + garde,
  `GroupsGateway` (`list`, `create`), `HttpGroupsGateway`, `GroupsFacade`, `toGroupCard`,
  `GroupsPage`, `GroupList`, `GroupFormDialog` (création), rubrique du compte, icônes. **Fin** :
  CA1 et CA2 côté UI (visiteur redirigé puis ramené) ; bundle initial mesuré.
- **Tranche 6 — consulter, quitter et retirer (front)** : `get`, `leave`, `removeMember`,
  `GroupFacade`, `toGroupView`, `toMemberRow`, `successorOf`, `GroupPage`, `GroupMembers`,
  `GroupActions` (quitter), confirmations, toasts, focus, état introuvable. **Fin** : CA3 et CA6
  côté UI.
- **Tranche 7 — inviter, modifier et supprimer (front)** : `issueInvitation`,
  `revokeInvitation`, `update`, `remove`, `InvitationPanel`, `copyText` + repli, `invitationLink`,
  `GroupFormDialog` (modification), `GroupActions` (modifier, supprimer). **Fin** : CA4 et CA7
  côté UI.
- **Tranche 8 — rejoindre par lien (front) et finitions** : route `/invitation`,
  `InvitationPage`, `InvitationFacade`, `PendingInvitationStorage`, `tokenFromFragment`,
  `preview` / `accept`, phrases de suppression de compte ; axe et clavier de bout en bout,
  1280 / 375 px, bundle. **Fin** : CA5, CA8 (textes), CA10 ; `pnpm check` complet vert ; puis,
  **avec l'accord de l'utilisateur et avant fusion**, `0010` répétée sur branche Neon jetable,
  chemin WebSocket essayé sur la prévisualisation, migration appliquée en production (CA9) —
  étape d'exploitation, hors agents.

### 9. Risques & retour arrière

- **Chemin WebSocket nouveau en production** (`Pool` par transaction) : non exerçable en CI
  (PGlite) ; à éprouver sur la prévisualisation Vercel (branche Neon) avant fusion. En cas
  d'échec, seules les écritures de groupe répondent 500 ; revert du code sans risque (tables
  ignorées). La concurrence réelle (verrous) n'est prouvée que par construction et par l'essai
  manuel sur Neon.
- **Calibrations à confirmer** (questions remontées à l'utilisateur) : quota de 10 compté sur toutes les
  adhésions ; description d'une ligne de 280 caractères ; lien supprimé au transfert de
  propriété. Changer l'une d'elles après la mise en production d'un groupe réel peut exiger une
  migration (contrainte `CHECK`).
- **Migration avant fusion** (incident PR #11) : `0010` additive, appliquée en prod **avant**
  fusion ; purger les branches Neon `preview/*` des PR fusionnées avant la répétition (limite
  10/10). Le repli du presse-papiers pourrait n'être testable qu'en doublant
  `navigator.clipboard` (hors liste fermée du profil) : renvoi de tranche T7 si c'est le cas.

## Plan de test

Conventions : noms de tests en français, comportement observable ; serveur par `app.request()`
(`groupScene` : PGlite migré, store Drizzle des groupes **et** auth sur la même base, sessions
réelles, `Clock` figée, `transact = (work) => db.transaction(work)`) ; suite de contrat sur
`mémoire` + `Postgres (Drizzle + migrations)` ; front par Testing Library + `HttpTestingController`,
requêtes par rôle et nom, `ConfirmDialog` et `ToastStack` rendus à côté. Personnes nommées : Ana
(propriétaire), Bob (arrivé en premier après Ana), Cléo (arrivée après Bob), Dan (étranger au
groupe), visiteur. Chaque tranche liste les **cas minimaux** ; qa les précise au RED, justifie
tout écart, et termine son bloc RED par une rubrique « À faire au GREEN » (scaffold attendu de
`angular-expert` : modules, signatures, erreurs de typecheck en cascade).

### Tranche 1 — créer un groupe et lister « Mes groupes » (serveur)

**Migrations** — `server/db/migrations.spec.ts` :

- `crée les tables des groupes, des adhésions et des invitations depuis zéro`.
- `supprime adhésions et lien avec leur groupe, et l’adhésion avec son compte` (cascades).
- `refuse un second propriétaire et une adhésion en double dans un même groupe`.
- `refuse un nom vide ou de plus de 60 caractères et une description de plus de 280`.
- `s’appliquent sur le schéma déployé (0000 → 0009) sans toucher aux données`.

**Schémas** — `src/app/core/models/group.model.spec.ts` : nom rogné, vide refusé, 60 acceptés /
61 refusés, saut de ligne refusé ; description vide → `null`, 280 / 281 ; détail `member` sans
champ `invitation`.

**Contrat** — `server/group-store.spec.ts` (mémoire + Postgres) :

- `crée un groupe dont la créatrice est propriétaire et seule membre, datée de l’horloge`.
- `liste les groupes d’une personne avec le nombre de membres et son rôle, du plus récent au plus
ancien`.
- `rend le détail aux seuls membres, membres par ordre d’arrivée, et null à un étranger ou pour
un groupe inconnu`.
- `refuse un 11ᵉ groupe et accepte le 10ᵉ`.
- `n’accepte qu’une création sur deux simultanées au 10ᵉ groupe` (`Promise.all`).

**Routes** — `server/groups/group-routes.spec.ts` (`groupScene`) :

- `crée un groupe et le rend à sa propriétaire (201)`, puis `GET /api/groups` le liste.
- `refuse 409 GROUP_QUOTA_REACHED au-delà de 10 groupes`.
- `refuse 400 un nom vide ou trop long, sans rien créer`.
- `répond 404 identique à un étranger, pour un groupe inconnu et pour un identifiant non UUID`.
- `refuse 401 sans session` (`it.each` × 3 routes).
- `limite les créations à 5 par minute (429)`.
- `ne laisse aucune lecture en cache` (`no-store`).

**RED (qa)** — 103 tests neufs (60 serveur, 43 front), aucun test existant modifié.

- `server/db/migrations.spec.ts` (+15) : `créent les tables des groupes, des adhésions et des
invitations depuis zéro` (colonnes, clés primaires, clés étrangères en cascade, `seq` identité
  `ALWAYS`, précision 3, trois index dont le partiel `WHERE role = 'owner'`, exactement quatre
  `CHECK` nommés) ; `contraintes des groupes` : acceptation aux bornes (60 / 280, ordre `seq`),
  `refusent un second propriétaire et une adhésion en double` (`group_members_one_owner_idx`,
  `group_members_group_id_user_id_pk`), `it.each` nom vide / 61, description vide / 281, rôle
  `admin` / `Owner` / vide, empreinte de 42 / 44 caractères, empreinte en double ; cascades
  (groupe → adhésions et lien ; compte → adhésion, groupe conservé) ; `0000 → 0009` sans perte,
  tables des groupes vides.
- `server/group-store.spec.ts` (+23 : 10 × mémoire / Postgres, + 3 Postgres seul) : création
  (propriétaire seule membre, `joinedAt` = horloge à la milliseconde, `invitation: null`, UUID,
  identifiants distincts, description nulle) ; liste (`{ id, name, memberCount, role }`, arrivée
  décroissante, ex æquo départagés par création la plus récente, liste vide) ; détail aux seuls
  membres, `null` à un étranger ou pour un groupe inconnu ; quota (10ᵉ accepté, 11ᵉ
  `{ kind: 'quota-reached' }` sans écriture, autre personne non concernée) ; deux créations
  simultanées au 10ᵉ → une `created`, une `quota-reached`. **Port `Transact`** : sans transaction
  disponible la création échoue sans trace ; transaction annulée après le travail → aucune ligne
  dans `groups` ni `group_members` (groupe et adhésion dans la même transaction, aucune écriture
  sur `db`) ; liste et détail répondent avec un `Transact` qui refuse tout (lectures hors
  transaction).
- `server/groups/group-rules.spec.ts` (+4) : `decideCreation` à 0 / 9 → `{ kind: 'create' }`,
  10 / 11 → `{ kind: 'quota-reached' }`.
- `server/groups/group-routes.spec.ts` (+18, `groupScene`, horloge figée) : 201 détail
  propriétaire (`viewerRole`, membre `isViewer`, `joinedAt`, `invitation: null`) puis liste ; nom
  rogné, description vide → `null` ; `ownerId` glissé dans le corps ignoré ; détail 200 ; 409
  `GROUP_QUOTA_REACHED` sans création (10 groupes posés par le store) ; 400 × 7 sans création ;
  404 identiques (statut, type, corps octet pour octet, sans nom du groupe) pour un étranger, un
  UUID inconnu et `pas-un-uuid` ; `no-store` sur liste et détail ; 401 × 3 sans création ; 429 au
  6ᵉ envoi depuis une IP (`Retry-After: 30`), autre IP acceptée.
- `src/app/core/models/group.model.spec.ts` (+43) : plafonds épinglés ; nom rogné, vide / espaces
  / 61 / saut de ligne (milieu et bord, avant rognage) / tabulation / NUL refusés, 60 acceptés ;
  description rognée, vide ou espaces → `null`, 280 / 281, saut de ligne et NUL refusés ;
  `CreateGroupSchema` (champs étrangers ôtés, nom requis) ; `GroupRoleSchema` ;
  `GroupSummarySchema` (1 et 30 acceptés, 0, 31, 2,5, rôle absent refusés) ; `GroupDetailSchema`
  (propriétaire avec lien `null` ou actif, membre **sans** champ `invitation` même s’il est
  envoyé, propriétaire sans champ refusé, date invalide, `isViewer` absent, 31 membres refusés).
- Harnais (qa) : `server/testing/groups.ts` (`groupScene(clock)`, `groupsPath`, `groupPath`,
  `jsonRequest`, `createGroup`) et `server/testing/group-builder.ts` (`aCreateGroupInput`, validé
  par `CreateGroupSchema`). `issueLink` / `joinWith` viendront avec la tranche 2.

Écarts au plan, justifiés : « membres par ordre d’arrivée » et « nombre de membres / rôle
`member` » ne sont observables qu’avec l’adhésion (tranche 2) ; ici l’ordre d’arrivée est prouvé
par la base (`seq`) et la liste par l’ordre de création. Le port `Transact` est prouvé par le
store Drizzle ; `neonTransactions` n’est pas exerçable sans Neon (essai sur la prévisualisation,
hors suite).

Sweep des signatures : `AppDeps` gagne `groups` → `createApp(` appelé hors du store par
`server/testing/test-app.ts`, `server/testing/auth-spec-harness.ts`,
`server/account/account-deletion.spec.ts` (et `server/compose.ts`, applicatif). Ces trois
adaptations mécaniques (`groups: createInMemoryGroupStore()`, aucune valeur attendue touchée) ne
peuvent précéder le module : l’import casserait les 67 fichiers serveur existants. Elles sont
dues au GREEN, dès `group-store.ts` créé. `server/db/migrations.spec.ts` : aucun test existant ne
fige la liste des tables ni le dernier tag (balayage `0009`, `publicTables`, `toEqual` sur index) ;
aucune adaptation.

À faire au GREEN :

- `src/app/core/models/group.model.ts` : constantes, `GroupNameSchema`, `GroupDescriptionSchema`,
  `CreateGroupSchema` / `CreateGroupInput`, `GroupRoleSchema`, `GroupSummarySchema`,
  `GroupMemberSchema`, `GroupDetailSchema` (plan § 3).
- `0010` par `pnpm db:generate` après `schema.ts` (noms de contraintes figés par les tests :
  `groups_name_check`, `groups_description_check`, `group_members_role_check`,
  `group_invitations_token_hash_check`, `group_members_one_owner_idx`,
  `group_members_user_id_idx`, `group_invitations_token_hash_idx`, clé
  `group_members_group_id_user_id_pk` par défaut de drizzle-kit).
- `server/db/transactions.ts` : `Transact` ; `neonTransactions`.
- `server/groups/group-store.ts` : `GroupIdSchema`, `GroupId`, `GroupMemberIdentity`, `GroupStore`
  (`create`, `listFor`, `getForMember`), `createInMemoryGroupStore()`. Formes figées : résumé
  `{ id, name, memberCount, role }` ; détail `{ id, name, description, members, invitation }` avec
  membre `{ id, name, role, joinedAt }` (`joinedAt` ISO) ; `CreationOutcome` du plan.
- `server/groups/group-rules.ts` : `decideCreation(n)` → `{ kind: 'create' }` |
  `{ kind: 'quota-reached' }`.
- `server/db/drizzle-group-store.ts` : `createDrizzleGroupStore(db, transact)`.
- `group-view.ts`, `group-routes.ts` (GET / POST `/api/groups`, GET `/api/groups/:id`, problème 409
  avec `code: 'GROUP_QUOTA_REACHED'`), `AppDeps.groups`, budget `group-create` 5/min, `compose.ts`,
  puis les trois adaptations mécaniques ci-dessus.
- Typecheck attendu sans scaffold : `tsconfig.server.json` 17 erreurs (`TS2307` des modules
  ci-dessus, `TS2353` `groups` absent d’`AppDeps` dans `groups.ts`, 7 `TS7006` en cascade) ;
  `tsconfig.spec.json` 1 `TS2307` (`./group.model`) ; `tsconfig.app.json` vert. Lint : 218
  `no-unsafe-*` en cascade dans les fichiers neufs, `migrations.spec.ts` propre ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-14 10:24, 15 failed / 1851 total, plus 3 fichiers en échec d’import attendu —
`group-store.spec.ts`, `groups/group-rules.spec.ts`, `groups/group-routes.spec.ts`, modules de la
tranche absents, 45 tests non collectés —, et `pnpm run test` le 2026-11-14 10:24 après
`pnpm ng cache clean` : échec de construction attendu, `Could not resolve "./group.model"`, 43 tests
non collectés). Nature des 15 échecs : `AssertionError` (`expected [Function] to throw error
matching /groups_name_check/ but got 'relation "groups" does not exist'`, `expected [ 'accounts',
… ] to deeply equal ArrayContaining{…}`, `expected [] to deeply equal [ { …(4) }, … ]`) et, pour
l’acceptation aux bornes, l’erreur SQL `relation "groups" does not exist` (table absente) ; aucune
erreur de harnais. Les 1836 tests serveur existants restent verts (référence avant RED : 1836 / 1836) ; front sans le nouveau fichier (`pnpm run test --exclude
src/app/core/models/group.model.spec.ts`, 10:26) : 2100 passed / 2100.

### Tranche 2 — inviter et rejoindre par lien (serveur)

**Pur** — `server/groups/invitation-token.spec.ts` : jeton de 43 caractères base64url ; deux
jetons distincts ; empreinte de 43 caractères, stable pour un jeton, différente du jeton.
`server/groups/group-rules.spec.ts` : `decideJoin` (`it.each` : invalide, déjà membre, plein à
30, quota à 10, ordre des refus quand plusieurs s'appliquent).

**Contrat** — `server/group-store.spec.ts` :

- `n’enregistre que l’empreinte du jeton`.
- `remplace le lien actif par un nouveau : l’ancien ne permet plus d’adhérer`.
- `refuse un lien révoqué, expiré (à l’instant exact d’expiration compris) ou inconnu`.
- `fait adhérer une personne par un lien valide, après les membres existants`.
- `ne crée aucun doublon pour un membre qui rouvre le lien`.
- `refuse un 31ᵉ membre et une personne qui a déjà 10 groupes`.
- `n’accepte qu’une adhésion sur deux simultanées au 30ᵉ membre` (`Promise.all`).

**Routes** — `server/groups/invitation-routes.spec.ts` :

- `crée un lien pour la durée choisie et rend le jeton une seule fois` (`it.each` 1, 7, 30 ;
  `expiresAt` = horloge + durée) ; le détail du propriétaire porte `invitation.expiresAt`, celui
  d'un membre n'a pas de champ `invitation`.
- `refuse 403 à un membre et 404 à un étranger de créer ou révoquer un lien`.
- `montre le nom et le nombre de membres d’un groupe à une personne connectée qui a le lien`.
- `signale à un membre qu’il en fait déjà partie, avec l’identifiant du groupe`.
- `répond la même 404 INVITATION_INVALID pour un lien inconnu, expiré ou révoqué` (corps
  identiques, aucun nom de groupe).
- `fait rejoindre le groupe (200 groupId), puis le membre voit le groupe dans sa liste`.
- `refuse 409 GROUP_FULL et GROUP_QUOTA_REACHED`.
- `refuse 401 sans session et 400 un jeton mal formé`.
- `limite émissions et adhésions par minute (429)` (`it.each` × 2 budgets).
- `n’écrit le jeton dans aucun journal` (`console` espionné pendant émission, aperçu,
  adhésion, adhésion refusée).

**RED (qa)** — 85 tests neufs, serveur seul (aucun fichier front touché).

- `server/groups/invitation-token.spec.ts` (+5) : jeton de 43 caractères base64url décodé en
  32 octets ; 50 jetons distincts ; empreinte de 43 caractères, ≠ jeton, égale à
  `invitationTokenHash(token)` ; vecteur connu (SHA-256 de `'a' × 43` en base64url) ; stable et
  distincte pour deux jetons.
- `server/groups/group-rules.spec.ts` (+9) : `decideJoin` (`it.each`) → `{ kind: 'join' }` à 1 / 0
  et 29 / 9 ; `invalid` avant tout autre motif ; `already-member` avant les plafonds (groupe plein
  et quota atteint) ; `group-full` à 30 et 31 ; `quota-reached` à 10 et 11 ; groupe plein signalé
  avant le quota.
- `server/group-store.spec.ts` (+33 : 15 × mémoire / Postgres, + 3 Postgres seul ; empreintes
  fictives de 43 caractères, Cléo et 29 comptes de foule ajoutés à la base semée) : émission
  (`{ kind: 'done' }`, expiration au détail) ; `not-owner` pour un membre, `not-found` pour un
  étranger et un groupe inconnu, à l’émission comme à la révocation, lien intact ; remplacement
  (ancien `invalid` à l’aperçu et à l’adhésion, nouveau `joined`) ; révocation idempotente ;
  expiration stricte (refus à l’instant exact, accord 1 ms avant) ; lien inconnu ; aperçu
  `invited` (sans adhésion) et `member` ; adhésion après les membres existants (détail complet,
  liste de Bob `memberCount: 3`, `role: 'member'`) ; ordre d’arrivée à la même milliseconde
  (Cléo puis Bob : ni nom ni identifiant) ; aucun doublon (`already-member`, date d’arrivée
  conservée, propriétaire compris) ; 30ᵉ accepté, 31ᵉ `group-full`, membre qui rouvre un groupe
  plein `already-member` ; 10ᵉ groupe par lien accepté, 11ᵉ `quota-reached` ; groupes rejoints
  comptés dans le quota de **création** ; deux adhésions simultanées au 30ᵉ membre puis au 10ᵉ
  groupe → une `joined`, un refus. **Port `Transact`** : sans transaction, émission, révocation et
  adhésion échouent sans rien changer ; adhésion et émission annulées après le travail ne
  laissent rien ; l’aperçu se lit sans transaction.
- `server/groups/invitation-routes.spec.ts` (+38, `groupScene`, horloge mobile) : `PUT` 1 / 7 /
  30 jours → 200 `{ token, expiresAt }`, jeton absent du détail du propriétaire qui porte
  `invitation.expiresAt` ; ligne en base `{ groupId, tokenHash: SHA-256(jeton), expiresAt,
createdAt }` sans le jeton ; remplacement ; `DELETE` 204 corps vide, idempotent ; lien expiré
  absent du détail du propriétaire (présent 1 ms avant) ; 403 `GROUP_OWNER_ONLY` au membre et
  404 identiques (étranger, UUID inconnu, `pas-un-uuid`) à l’émission et à la révocation, lien
  intact ; 400 × 4 durées (2, 0, `'7'`, absente) ; aperçu `invited` sans adhésion et `member`
  avec `groupId` ; même 404 `INVITATION_INVALID` (octet pour octet, sans nom de groupe) à
  l’aperçu et à l’adhésion pour un jeton inconnu, expiré et révoqué ; adhésion 200 `{ groupId }`
  puis listes de Bob (`member`, 2) et d’Ana (`owner`, 2) ; détail d’un membre par ordre
  d’arrivée, sans champ `invitation` ; adhésion répétée sans doublon ; 409 `GROUP_FULL` et
  `GROUP_QUOTA_REACHED` ; 401 × 4 sans rien changer ; 400 × 8 jetons mal formés ; jeton refusé
  dans la chaîne de requête (400) et le chemin (404) ; `no-store` sur l’émission et l’aperçu ;
  429 au 11ᵉ envoi (`Retry-After: 30`) pour `group-invite` (`PUT`/`DELETE` alternés) et
  `group-join` (aperçu / adhésion alternés), autre IP acceptée ; `console.log|info|warn|error|debug`
  espionnés pendant émission, aperçu, adhésion, révocation et adhésion refusée : le journal de
  requêtes est bien capté, aucune ligne ne contient le jeton.
- Harnais (qa) : `server/testing/groups.ts` gagne `invitationPath`, `invitationPreviewPath`,
  `invitationAcceptPath`, `fingerprintOf`, `issueLink`, `joinWith`, `addMembers` (comptes en base
  puis `groups.join`), et reçoit `mediaTypeOf`, `received`, `receivedProblem`, `problemResponse`
  déplacés de `group-routes.spec.ts` (imports seuls, aucune valeur attendue modifiée).

Reportés de T1, désormais observables : « membres par ordre d’arrivée » (contrat et route) et
« nombre de membres / rôle `member` » (liste du contrat et `GET /api/groups`).

Précisions fixées au RED (le plan les laissait ouvertes) : `decideJoin` rend `{ kind: 'join' }`
(symétrique de `decideCreation`) ; l’empreinte est le SHA-256 de la **chaîne** du jeton
(UTF-8), pas de ses 32 octets décodés ; `OwnerActionOutcome<void>` vaut `{ kind: 'done' }` (sans
`value` défini) ; le 403 des routes d’invitation porte `code: 'GROUP_OWNER_ONLY'` (le tableau § 4
ne donne que « 403 », le front l’attend par `groupFailureNotice`) ; les réponses d’émission et
d’aperçu sont `no-store` (le tableau ne l’impose qu’aux lectures ; l’une porte le jeton) ;
`IssueInvitationSchema` exige `durationDays` (le « 7 par défaut » est un défaut du front).

Sweep des signatures : `GroupStore` gagne quatre méthodes — aucune doublure partielle du port
dans les specs (seuls consommateurs : `createInMemoryGroupStore` / `createDrizzleGroupStore`) ;
`toGroupDetailView` (gagne `now`) et les dépendances de `groupRoutes` (deux budgets) n’ont aucun
appelant de test. Aucune adaptation d’un test existant.

À faire au GREEN :

- `server/groups/invitation-token.ts` : `newInvitationToken(): { token; hash }`,
  `invitationTokenHash(token)`.
- `server/groups/group-rules.ts` : `decideJoin({ invitationValid, alreadyMember, memberCount,
groupsOfUser })`.
- `group.model.ts` : `InvitationTokenSchema`, `InvitationRequestSchema`, `InvitationDurationSchema`,
  `IssueInvitationSchema`, `IssuedInvitationSchema`, `InvitationPreviewSchema`, `JoinedGroupSchema`
  (§ 3 ; aperçu en `status: 'invited' | 'member'`).
- `GroupStore` : `issueInvitation`, `revokeInvitation`, `previewInvitation`, `join` et leurs issues
  (`OwnerActionOutcome`, `PreviewOutcome`, `JoinOutcome`) ; mémoire (lien par groupe, `detailOf`
  qui rend le lien brut) et Drizzle (verrous § 4, `ON CONFLICT (group_id) DO UPDATE`, relecture
  du lien sous verrou, aperçu sur `db`).
- `toGroupDetailView(stored, viewerId, now)` (lien actif seulement) ; `PUT` / `DELETE
/api/groups/:id/invitation`, `POST /api/invitations/preview|accept` ; problèmes 403
  `GROUP_OWNER_ONLY`, 404 `INVITATION_INVALID`, 409 `GROUP_FULL` / `GROUP_QUOTA_REACHED` ;
  budgets `group-invite` et `group-join` à 10/min.
- Typecheck attendu sans scaffold : `tsconfig.server.json` 33 erreurs (29 `TS2339` des quatre
  méthodes dans `group-store.spec.ts` et `testing/groups.ts`, 2 `TS7006` en cascade, `TS2307`
  `./invitation-token.js`, `TS2305` `decideJoin`) ; `tsconfig.spec.json` et `tsconfig.app.json`
  inchangés. Lint : 76 `no-unsafe-*` en cascade dans les fichiers de la tranche ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-14 11:00, 80 failed / 1976 total, plus 1 fichier en échec d’import attendu —
`groups/invitation-token.spec.ts`, module absent, 5 tests non collectés). Nature des 80 échecs :
`AssertionError` côté routes (`émission de lien refusée (404)` du harnais, `expected { status:
404 … } to deeply equal { status: 400 | 200 … }` : routes absentes) ; `TypeError:
groups.issueInvitation is not a function` côté contrat et `decideJoin is not a function` côté
règles (méthodes et règle absentes du code applicatif) ; aucune erreur de harnais. Les 1896 tests
existants restent verts (référence GREEN de T1 : 1896 / 1896) ; `pnpm run test` non relancé
(aucun fichier front touché).

### Tranche 3 — quitter, retirer, transmettre la propriété (serveur)

**Pur** — `group-rules.spec.ts` : `decideLeave` (non-membre, seul, membre, propriétaire → premier
par arrivée autre que lui) ; `decideRemoval` (acteur non membre, cible non membre, acteur
membre, cible propriétaire, retrait).

**Contrat** — `server/group-store.spec.ts` :

- `un membre quitte le groupe ; les autres restent`.
- `la propriétaire qui part transmet la propriété au plus ancien membre restant` (Bob, pas Cléo).
- `supprime le groupe quand son dernier membre part, avec son lien`.
- `supprime le lien d’invitation quand la propriété change de main`.
- `le propriétaire retire un membre ; un membre ne retire personne ; le propriétaire ne se
retire pas lui-même`.
- `deux départs simultanés (propriétaire et plus ancien membre) laissent un seul propriétaire,
membre du groupe` (`Promise.all`).

**Routes** — `server/groups/membership-routes.spec.ts` :

- `quitter rend left, puis le groupe répond 404 à l’ancien membre`.
- `quitter en dernier rend group-deleted, puis le groupe n’existe plus pour personne`.
- `après le départ d’Ana, Bob est propriétaire et peut inviter`.
- `retirer un membre (204) ; 403 pour un membre ; 404 pour un étranger ou une cible non
membre ; 409 OWNER_NOT_REMOVABLE pour soi`.
- `refuse 401 sans session` (`it.each` × 2 routes).

**RED (qa)** — 57 tests neufs, serveur seul (aucun fichier front touché), aucun test existant modifié.

- `server/groups/group-rules.spec.ts` (+16) : `decideLeave(membersByArrival, leaver)` (`it.each`) →
  `{ kind: 'not-member' }` pour un étranger et un groupe vide, `{ kind: 'delete-group' }` pour la seule
  membre, `{ kind: 'leave' }` pour un membre (dernier arrivé compris), `{ kind: 'transfer', heir }` :
  premier par arrivée autre que le partant (Cléo arrivée avant Bob → Cléo ; seul autre membre ;
  propriétaire rangée au milieu → le premier de la liste) ; `decideRemoval(members, actor, target)` →
  `remove` ; `not-found` pour un acteur étranger (même visant la propriétaire), une cible étrangère, et
  une cible étrangère visée par un membre (`not-found` avant `not-owner`) ; `not-owner` pour un membre
  visant un membre, la propriétaire ou lui-même ; `owner-target` pour la propriétaire qui se vise.
- `server/group-store.spec.ts` (+28 : 12 × mémoire / Postgres, + 4 Postgres seul) : départ d’un
  membre (`{ kind: 'left' }`, détail complet sans lui, lien **intact**, sa liste vide) ; départ de la
  propriétaire → `{ kind: 'transferred', to: bob.id }`, Bob `owner` avec sa date d’arrivée conservée,
  liste de Bob `owner` / 2, liste d’Ana vide ; succession par `seq` à la même milliseconde (Cléo puis
  Bob → Cléo) ; lien supprimé au transfert (détail `invitation: null`, aperçu et adhésion `invalid`) ;
  le nouveau propriétaire émet un lien et retire un membre ; dernier membre → `{ kind: 'group-deleted' }`,
  lien invalide ; `not-found` pour un étranger, un groupe inconnu et un second départ, rien ne change ;
  un départ libère une place de quota ; retrait par la propriétaire (`removed`, détail complet, lien
  intact) ; refus `not-owner` × 2, `owner-target`, `not-found` × 3, membres inchangés ; deux départs
  simultanés (Ana, Bob) → issues dans l’un des deux ordres sérialisés, Cléo seule et propriétaire,
  `invitation: null` ; deux départs simultanés des deux seuls membres → groupe supprimé, lien invalide.
  **Port `Transact`** : sans transaction, `leave` et `removeMember` échouent sans rien changer ;
  transfert et retrait annulés après le travail → adhésions (`user_id`, `role` par `seq`) et lien
  intacts (retrait, promotion et suppression du lien dans **une** transaction) ; suppression du groupe
  annulée → groupe, adhésion et lien intacts ; dernier départ → `groups`, `group_members`,
  `group_invitations` vides.
- `server/groups/membership-routes.spec.ts` (+13, `groupScene`, horloge mobile ; Ana, Bob +1 min,
  Cléo +2 min) : `DELETE …/membership` → 200 `{ outcome: 'left' }`, puis 404 à Bob, sa liste vide ;
  dernier membre → 200 `{ outcome: 'group-deleted' }`, 404, liste vide, aperçu de l’ancien jeton 404
  `INVITATION_INVALID`, trois tables vides ; départ d’Ana → 200 `{ outcome: 'left' }`, détail de Bob
  `viewerRole: 'owner'` (Bob `owner`, Cléo `member`, `invitation: null`), 404 à Ana, ancien jeton
  `INVITATION_INVALID`, Bob émet un lien (200) ; 404 identiques (étranger, UUID inconnu, `pas-un-uuid`)
  avec témoin positif (Cléo part, 200) ; `DELETE …/members/:memberId` → 204 corps vide, 404 à Bob ;
  403 `GROUP_OWNER_ONLY` (`it.each` : Bob retire Cléo, Ana, lui-même), membres inchangés ; 404
  identiques (étranger acteur, cible étrangère, cible inconnue, groupe inconnu, `pas-un-uuid`) avec
  témoin positif (Ana retire Cléo, 204) ; 409 `OWNER_NOT_REMOVABLE` pour Ana qui se retire ; 401 × 2
  sans rien changer ; budget `write` : 60 × 404 alternant les deux routes, 61ᵉ → 429
  (`Retry-After: 60`), autre IP 404.

Précisions fixées au RED (le plan les laissait ouvertes) : `decideLeave` / `decideRemoval` prennent
des membres `{ id: UserId; role: GroupRole }` (ordre d’arrivée) et rendent les `kind` du § 3 (`transfer`
porte `heir`) ; un membre qui se vise par la route de retrait reçoit 403 (`not-owner` précède
`owner-target`), la propriétaire 409 `OWNER_NOT_REMOVABLE` ; la route de départ rend `left` pour un
transfert (`LeftGroupSchema` n’a que `left | group-deleted`) ; un retrait **ne** révoque **pas** le lien
(seul un changement de propriétaire le fait) ; un second départ rend `not-found` (404). Les 404 sans
fuite de ces deux routes passeraient seuls sur la route absente (même corps que `app.notFound`) : chaque
test de 404 porte un témoin positif dans le même scénario.

Écarts au plan : la concurrence (`Promise.all`) prouve, comme en T1–T2, la relecture sous verrou et
l’issue sérialisée, pas l’entrelacement (PGlite mono-connexion) ; elle accepte les deux ordres de
sérialisation, état final exact.

Sweep des signatures : `GroupStore` gagne `leave` et `removeMember` — aucune doublure partielle du
port (seuls `createInMemoryGroupStore` / `createDrizzleGroupStore`, consommés par `test-app.ts`,
`auth-spec-harness.ts`, `account-deletion.spec.ts` via la fabrique) ; `groupRoutes` gagne
vraisemblablement `writeLimit` (aucun appelant de test, `app.ts` seul). Aucune adaptation d’un test
existant.

À faire au GREEN :

- `server/groups/group-rules.ts` : `decideLeave(members, leaver)` → `not-member` | `delete-group` |
  `leave` | `{ kind: 'transfer'; heir: UserId }` ; `decideRemoval(members, actor, target)` →
  `not-found` | `not-owner` | `owner-target` | `remove`, dans cet ordre.
- `GroupStore` : `leave(id, userId): Promise<LeaveOutcome>` et `removeMember(id, actor, member):
Promise<RemovalOutcome>` (issues du § 3) ; mémoire (synchrone, lien supprimé au transfert et avec
  le groupe) et Drizzle (`lockGroup` → adhésions par `seq` → décision ; transfert : `DELETE` du
  partant, `UPDATE … role = 'owner'` de l’héritier, `DELETE` du lien ; groupe seul : `DELETE` du
  groupe, cascades), tout dans `transact`.
- `group.model.ts` : `LeftGroupSchema` (`{ outcome: 'left' | 'group-deleted' }`, § 3).
- `group-routes.ts` : `DELETE /groups/:id/membership` (200 `{ outcome }`) et `DELETE
/groups/:id/members/:memberId` (204, 403 `GROUP_OWNER_ONLY`, 404, 409 `OWNER_NOT_REMOVABLE`),
  `writeLimit` puis `signedIn` ; `app.ts` passe `writeLimit` à `groupRoutes`.
- Typecheck attendu sans scaffold : `tsconfig.server.json` 31 erreurs (29 `TS2339` `leave` /
  `removeMember` dans `group-store.spec.ts`, 2 `TS2305` `decideLeave` / `decideRemoval`) ;
  `tsconfig.spec.json` et `tsconfig.app.json` inchangés. Lint : 38 `no-unsafe-*` en cascade
  (`group-store.spec.ts`, `group-rules.spec.ts`), `membership-routes.spec.ts` propre ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-14 11:39, 57 failed / 2038 total). Nature des 57 échecs : `TypeError: groups.leave is not a
function` / `groups.removeMember is not a function` / `createDrizzleGroupStore(...).leave is not a
function` côté contrat, `decideLeave is not a function` / `decideRemoval is not a function` côté règles
(méthodes et règles absentes du code applicatif) ; `AssertionError` côté routes (`expected { status:
404 … } to deeply equal { status: 200 | 401 | 403 | 409 … }`, `expected 404 to be 204 | 200`,
`expected null to be '60'` : routes absentes) ; aucune erreur de harnais. Les 1981 tests existants
restent verts (référence GREEN de T2 : 1981 / 1981) ; `pnpm run test` non relancé (aucun fichier
front touché).

### Tranche 4 — modifier, supprimer un groupe, effacement du compte (serveur)

**Contrat** — `server/group-store.spec.ts` :

- `le propriétaire renomme le groupe et change ou retire sa description`.
- `le propriétaire supprime le groupe avec ses adhésions et son lien`.
- `quitte tous les groupes d’un compte, en transmettant ou supprimant chacun, et recommence sans
effet` (`leaveAll` idempotent).

**Routes** — `server/groups/group-routes.spec.ts` (suite) :

- `PATCH rend le détail modifié ; 400 patch vide ; 403 membre ; 404 étranger`.
- `DELETE supprime le groupe (204) ; 403 membre ; 404 étranger`.
- `refuse 401 sans session` (`it.each` × 2 routes).

**Effacement** — `server/account/account-deletion.spec.ts`, `server/admin/admin-account-delete.spec.ts`
(scènes Postgres) :

- `supprimer son compte transmet ses groupes au plus ancien membre et supprime ceux où elle était
seule`.
- `supprimer un compte depuis l’administration fait de même`.
- `server/account/account-erasure.spec.ts` : `quitte les groupes du compte effacé` (stores mémoire).

**RED (qa)** — 51 tests neufs, serveur seul (aucun fichier front touché), aucune valeur attendue d’un test
existant modifiée.

- `server/group-store.spec.ts` (+22 : 9 × mémoire / Postgres, + 4 Postgres seul) : `update` par la
  propriétaire → `{ kind: 'done', value: <détail complet> }` (nom et description changés, membres par
  arrivée et lien **intacts**), relu au détail de Bob et dans la liste de Cléo ; patch partiel (`it.each` :
  nom seul, description seule, `description: null`) qui ne touche que ses champs ; `not-owner` (Bob),
  `not-found` (Dan, groupe inconnu), rien ne change ; `remove` → `{ kind: 'done' }`, détail `null` et
  listes vides pour les trois membres, lien `invalid` à l’aperçu et à l’adhésion, second `remove` →
  `not-found` ; `not-owner` / `not-found` × 2 à la suppression, groupe intact ; `leaveAll(ana)` (Ana
  propriétaire d’un groupe à trois avec lien, seule dans un second avec lien, membre de celui de Bob) :
  sa liste vide, groupe à trois transmis à Bob **sans** lien, groupe de Bob intact (Bob propriétaire, Dan,
  lien actif), lien du groupe solitaire `invalid` (groupe supprimé) ; relance sans effet (même état,
  `undefined`) et appel pour un compte sans groupe. **Port `Transact`** : sans transaction, `update`,
  `remove` et `leaveAll` échouent sans rien changer ; modification et suppression annulées après le
  travail laissent nom, description, adhésions et lien ; suppression → trois tables vides ; `leaveAll`
  dont la 2ᵉ transaction échoue laisse exactement une adhésion d’Ana (une transaction par groupe), puis
  la relance termine (Bob propriétaire, Cléo, aucun lien).
- `server/groups/group-routes.spec.ts` (+23, describe `Groupes — modifier et supprimer`, horloge mobile ;
  Ana, Bob +1 min, Cléo +2 min, lien de 7 jours) : `PATCH` → 200 détail propriétaire complet (nom et
  description rognés, `invitation.expiresAt` = `NOW` + 7 j), vu de Bob et dans la liste de Cléo ; nom
  seul ; description retirée (`it.each` : `null`, `''`, espaces) ; 400 × 9 sans rien changer (patch vide,
  seul champ inconnu, nom vide / espaces / `null` / 61 / deux lignes, description 281 / deux lignes) ;
  bornes 60 / 280 acceptées ; 403 `GROUP_OWNER_ONLY` à Bob ; 404 identiques (Dan, UUID inconnu,
  `pas-un-uuid`) avec témoin positif ; `DELETE` → 204 corps vide, 404 aux trois membres, listes vides,
  ancien jeton `INVITATION_INVALID`, trois tables vides ; 403 à Bob, groupe intact ; 404 identiques
  (Dan, UUID inconnu, `pas-un-uuid`, groupe déjà supprimé) avec témoin 204 ; 401 × 2 sans rien changer ;
  budget `write` : 60 × 404 alternant `PATCH` / `DELETE`, 61ᵉ → 429, `Retry-After` calculé depuis
  l’instant figé, autre IP 404.
- `server/account/account-erasure.spec.ts` (+2, mémoire / Postgres) : effacement d’Ana → sa liste vide,
  liste de Bob (`Amis du jeudi` 1, `Famille Martin` 2, `owner`), Bob propriétaire et Cléo membre sans
  lien, lien du groupe de Bob conservé (date exacte), lien du groupe solitaire `invalid`.
- `server/account/account-deletion.spec.ts` (+3) : suppression par l’utilisateur (mémoire / Postgres,
  HTTP de bout en bout) → listes et détails de Bob et Cléo (rôles, lien retiré du groupe transmis,
  conservé dans celui de Bob), aperçu du lien du groupe solitaire 404 ; Postgres seul : table `groups`
  réduite aux deux groupes conservés, adhésions de Bob `owner` × 2.
- `server/admin/admin-account-delete.spec.ts` (+1) : suppression par l’admin (Bob dans trois groupes) →
  204, liste de Carl, détail complet de Dora (Carl `owner`, Dora `member`, sans champ `invitation`), lien
  du groupe de Carl conservé, table `groups` réduite, lien du groupe solitaire 404.

Adaptation mécanique : `account-erasure.spec.ts`, `account-deletion.spec.ts`,
`admin-account-delete.spec.ts` — 9 sites repointés (le port `groups` rejoint les harnais et l’appel
d’`eraseAccountData` ; dans `account-deletion.spec.ts`, `createApp` reçoit le **même** store que
l’effacement au lieu d’un store mémoire isolé), et `familyWithLink` remonté d’un niveau dans
`group-store.spec.ts` pour servir les deux `describe` ; aucune valeur attendue modifiée.

Sweep des signatures : `eraseAccountData(` → `compose.ts` (applicatif, GREEN), `account-erasure.spec.ts`
(harnais passé entier), `account-deletion.spec.ts` (`AccountData`, `assemble`, harnais photo × 2),
`admin-account-delete.spec.ts` ; `CreateAuthOptions['eraseAccountData']` (`auth.ts`, `test-app.ts`,
`better-auth-administration.ts`) inchangé (`(userId) => Promise<void>`). `GroupStore` gagne `update`,
`remove`, `leaveAll` — toujours aucune doublure partielle du port. `OwnerActionOutcome` : ses
consommateurs de test (`issueInvitation`, `revokeInvitation`) attendent `{ kind: 'done' }` sans `value`,
inchangé.

Précisions fixées au RED (le plan les laissait ouvertes) : `update` rend le détail **brut** du store
dans `value` (lien compris) ; une description faite d’espaces vaut `null` ; un patch dont tous les champs
sont inconnus est vide (400) ; `name: null` est refusé (400) ; un groupe déjà supprimé répond 404 ;
`leaveAll` résout `undefined`. Écarts au plan : `UpdateGroupSchema` est prouvé par les 400 / 200 des
routes, pas par `group.model.spec.ts` (tranche serveur, aucun fichier front touché ; le dialogue de
modification de T7 l’exercera côté front) ; `account-erasure.spec.ts` court sur mémoire **et** Postgres
(la suite y est déjà paramétrée) ; l’ordre « photos puis groupes » n’est pas épinglé (seul l’effet l’est).

À faire au GREEN :

- `group.model.ts` : `UpdateGroupSchema` (champs de `CreateGroupSchema` partiels, refus d’un patch
  vide, précédent `UpdateCommentSchema`) et `UpdateGroupInput`. `CreateGroupSchema` est `.readonly()` :
  dériver le partiel de l’objet **avant** `.readonly()`.
- `group-store.ts` : `OwnerActionOutcome<T>` générique (`done` porte `value` seulement pour un `T` non
  `void`) ; `update(id, actor, patch): Promise<OwnerActionOutcome<StoredGroupDetail>>`,
  `remove(id, actor): Promise<OwnerActionOutcome<void>>`, `leaveAll(userId): Promise<void>` ; mémoire
  (`decideOwnerAction`, suppression du groupe, des adhésions et du lien).
- `drizzle-group-store.ts` : `update` / `remove` dans `transact` (`lockGroup` → rôle → décision →
  écriture ; suppression par cascade) ; `leaveAll` : identifiants des groupes lus sur `db`, puis `leave`
  par groupe, par identifiant croissant, **une** transaction chacun.
- `account-erasure.ts` : port `groups: Pick<GroupStore, 'leaveAll'>`, étape après les photos ;
  `compose.ts` passe `groups` à `eraseAccountData`.
- `group-routes.ts` : `PATCH /groups/:id` (`writeLimit`, `signedIn`, `validate('json',
UpdateGroupSchema)`, 200 `toGroupDetailView`, 403 `GROUP_OWNER_ONLY`, 404) et `DELETE /groups/:id`
  (204, 403, 404).
- Typecheck attendu sans scaffold : `tsconfig.server.json` 24 erreurs (22 `TS2339` `update` / `remove` /
  `leaveAll` dans `group-store.spec.ts`, `TS2724` `UpdateGroupInput`, `TS2353` `groups` absent
  d’`ErasurePorts` dans `admin-account-delete.spec.ts`) ; `tsconfig.spec.json` et `tsconfig.app.json`
  verts. Lint : 25 `no-unsafe-*` en cascade (`group-store.spec.ts`) ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test:server` le
2026-11-14 12:14, 51 failed / 2089 total). Nature des 51 échecs : `TypeError: groups.update | remove |
leaveAll is not a function` et `createDrizzleGroupStore(...).leaveAll is not a function` côté contrat
(méthodes absentes du code applicatif) ; `AssertionError` côté routes (`expected { status: 404 … } to
deeply equal { status: 200 | 400 | 403 | 401 … }`, routes absentes) et côté effacement (`expected [ …(3) ]
to deeply equal []`, liste de Bob `member` au lieu d’`owner`, trois groupes au lieu de deux : aucune
étape de groupes dans `eraseAccountData`) ; aucune erreur de harnais. Les 2038 tests existants restent
verts (référence GREEN de T3 : 2038 / 2038) ; `pnpm run test` non relancé (aucun fichier front touché).

### Tranche 5 — « Mes groupes » et création (front)

**Pur** — `group-card.spec.ts` : « 1 membre » / « 3 membres », rôle, lien `/groupes/:id`.

**Infra** — `http-groups.gateway.spec.ts` : `GET /api/groups`, `POST /api/groups` (corps),
réponse non conforme rejetée.

**UI** — `features/groups/ui/groups-page.spec.ts` :

- `liste mes groupes avec nombre de membres et rôle, et annonce leur nombre`.
- `annonce l’état vide avec Créer un groupe et l’aide pour rejoindre`.
- `crée un groupe depuis le dialogue : toast et arrivée sur la page du groupe`.
- `signale les champs invalides sans requête` ; `ferme le dialogue sur 409 avec le toast du
quota`.
- `affiche l’erreur de lecture et Réessayer`.
- `redirige un visiteur vers la connexion avec returnUrl=/groupes`.
- `account-page.spec.ts` : rubrique « Mes groupes » vers `/groupes`.
- `n’a aucune violation axe`.

**RED (qa)** — 58 tests neufs (front seul), 4 tests existants recalibrés sur le nouveau contrat de
navigation du compte (valeurs attendues changées, rouges par assertion).

- `src/app/features/groups/domain/group-card.spec.ts` (+6) : `toGroupCard` rend
  `{ id, name, membersLabel, roleLabel, link }` (`link` = `/groupes/<id>`) ; « 1 membre », « 2 membres »,
  « 30 membres » ; `owner` → « Propriétaire », `member` → « Membre ».
- `src/app/features/groups/group-notices.spec.ts` (+5) : `groupFailureNotice` sur 409
  `GROUP_QUOTA_REACHED` → `{ kind: 'warning', text: 'Vous faites déjà partie de 10 groupes.' }` ;
  conflit sans code, code inconnu, 500, réseau → `failureNotice(cause)`. Les autres codes viendront
  avec les tranches qui les rencontrent.
- `src/app/features/groups/infra/http-groups.gateway.spec.ts` (+6) : `list()` en `GET /api/groups`
  sans paramètre, ordre servi conservé, liste vide, réponse non conforme → `ZodError` ; `create(input)`
  en `POST /api/groups` (corps `{ name, description }`, description nulle transmise), détail servi
  rendu, détail non conforme → `ZodError`.
- `src/app/features/groups/ui/groups-page.spec.ts` (+25, application complète par
  `openAccountApp`, `ToastStack` du shell, polyfill `<dialog>`) : visiteur → `/connexion?returnUrl=%2Fgroupes`
  puis retour sur `/groupes` après connexion ; seul `h1` « Mes groupes », focus d'arrivée sur lui ;
  cartes dans l'ordre reçu (lien `/groupes/<id>`, nom, « n membres », « Propriétaire » / « Membre ») ;
  clic sur le lien nommé par le groupe → `/groupes/<id>` ; statut « 1 groupe » / « 3 groupes » ;
  état vide (statut « Vous ne faites partie d’aucun groupe. », aucune liste, un seul « Créer un
  groupe », aide « Pour rejoindre un groupe, ouvrez le lien d’invitation reçu. ») ; un seul « Créer un
  groupe » avec une liste ; erreur de lecture inline « La liste de vos groupes n’a pas pu être
  chargée. » sans toast, « Réessayer » relit et affiche la liste ; axe (liste, vide, dialogue ouvert).
  Dialogue « Créer un groupe » : modale, focus sur « Nom », compteurs `0/60` et `0/280` en description
  des champs, boutons « Créer le groupe » / « Annuler » ; compteurs mis à jour ; nom requis, nom
  d'espaces, 61 caractères, description de 281 → message du schéma en description du champ,
  `aria-invalid`, focus sur le champ fautif, aucune requête, dialogue ouvert ; 60 / 280 acceptés ;
  nom rogné et description vide → `{ name: 'Les Dupont', description: null }` ; 201 → toast « Succès :
  Groupe « Les Dupont » créé. » et `/groupes/<id>` ; 409 `GROUP_QUOTA_REACHED` → dialogue fermé,
  toast « Avertissement : Vous faites déjà partie de 10 groupes. », reste sur `/groupes`, focus
  rendu à « Créer un groupe » ; Annuler / Échap → aucune requête, aucun toast, focus rendu.
- `src/app/app.routes.spec.ts` (+2) : `groupes` en `loadChildren`, sans `component` ni
  `loadComponent`, `canActivate` égal à `[requireSession]`, déclarée avant `**`.
- `src/app/features/account/ui/account-page.spec.ts` (+1, 2 recalibrés) : lien « Mes groupes »
  (icône `users-three`) qui mène à `/groupes` et à son `h1` ; recalibrés : liste des rubriques admin
  (`… 'Mes favoris', 'Mes groupes', 'Administration'`) et rubriques décorées (5 liens, `/groupes`).
- `src/app/app-icons.spec.ts` (2 recalibrés) : icônes de la navigation du compte avec
  `['users-three']` en cinquième rubrique (repos et après clic sur « Mes favoris »).
- `src/app/core/models/group.model.spec.ts` (+13, **verts dès l'écriture**, rattrapage des tranches
  serveur) : `UpdateGroupSchema` (nom seul rogné, description vidée → `null`, champs étrangers ôtés ;
  vide, sans champ connu, nom de 61, nom sur deux lignes, description de 281 refusés) ;
  `LeftGroupSchema` (`left`, `group-deleted` acceptés ; `transferred`, vide, absent refusés).
- Harnais (qa) : `src/app/features/groups/testing/groups-http.ts` (`isGroupsRead`, `isGroupCreation`,
  `aGroupSummary`, `aGroupMember`, `aGroupDetail`, `aCreateGroupInput` — validés par les schémas
  partagés —, `serveJson`, `groupsList`, `groupCreated`, `groupProblem`).

Sweep de contrat : la rubrique ajoutée change la liste des liens de « Rubriques du compte » ; balayage
de `Rubriques du compte`, `'Mes favoris'`, `/compte/favoris`, `toHaveLength(4)` dans `src/**` :
seuls `account-page.spec.ts` (2 tests) et `app-icons.spec.ts` (2 tests) figent la liste complète,
recalibrés ci-dessus ; `my-favorites-page.spec.ts`, `security-page.spec.ts` ciblent un lien par son nom,
non concernés.

Écarts au plan, justifiés :

- `GroupFormDialog` n'a pas de spec isolé (plan § 2 « + spec ») : comme `BanDialog`, il est couvert
  par sa page (création ici, modification en T7) ; sa validation est celle des schémas partagés.
- `group-notices.spec.ts` entre en T5 (le plan le liste sans tranche) : le toast du 409 en dépend.
- « La liste se met à jour » après création (brief) est inobservable : le plan mène à `/groupes/:id`.
  Le test de création s'arrête donc à l'URL et au toast (sans `settle`, pour rester vert quand
  `GroupPage` lira le détail en T6).
- `atQuota` (« information seule ») n'a pas de rendu spécifié : non testé.

Choix figés par les tests, absents du plan (à confirmer, sinon adapter avant le GREEN) : message
d'erreur de lecture « La liste de vos groupes n’a pas pu être chargée. » (calqué sur l'admin) ;
statut au singulier « 1 groupe » ; titre du dialogue « Créer un groupe », champs « Nom » et
« Description », bouton « Créer le groupe » ; toast du quota de nature `warning` ; un seul bouton
« Créer un groupe » quel que soit l'état ; focus rendu à l'ouvreur après un 409 (retour de
`ModalDialog`), focus d'arrivée sur le `h1`.

À faire au GREEN :

- `src/app/app.routes.ts` : `{ path: 'groupes', canActivate: [requireSession], loadChildren: () =>
import('./features/groups/groups.routes').then((m) => m.groupsRoutes) }` avant `**`.
- `features/groups/groups.routes.ts` : `''` → `GroupsPage`, `':id'` → page du groupe (au minimum
  une route résolue : les tests de création et de lien attendent `router.url` = `/groupes/<id>`),
  fournisseur `{ provide: GroupsGateway, useClass: HttpGroupsGateway }`.
- `domain/groups.gateway.ts` (`list()`, `create(input)`), `infra/http-groups.gateway.ts`
  (`@Injectable()`, Zod sur chaque réponse), `domain/group-card.ts` (`toGroupCard`),
  `group-notices.ts` (racine de la feature : dépend de `core/http`) (`groupFailureNotice`), `groups.facade.ts`, `ui/groups-page.ts`
  (`export default`), `ui/group-list.ts`, `ui/group-form-dialog.ts`.
- `account-page.ts` : rubrique « Mes groupes » (`/groupes`, `users-three` / `users-three-fill`)
  après « Mes favoris » ; `icons.manifest.json` + `pnpm icons:build` (`users-three`,
  `users-three-fill` ; `copy` attendra T7).
- Typecheck attendu sans scaffold : `tsconfig.spec.json` 3 `TS2307` (`./group-card`,
  `./group-notices`, `./http-groups.gateway`) ; `tsconfig.app.json` et `tsconfig.server.json` verts.
  Lint : 27 `no-unsafe-*` en cascade dans ces trois specs ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test` le 2026-11-14
12:49 après `pnpm ng cache clean` : échec de construction attendu, `Could not resolve "./group-card"`,
`"./group-notices"`, `"./http-groups.gateway"`, 17 tests non collectés ; puis `pnpm run test --exclude`
de ces trois specs le 2026-11-14 12:49 : 32 failed / 2184 total, 4 fichiers en échec —
`groups-page.spec.ts` 25, `account-page.spec.ts` 3, `app.routes.spec.ts` 2, `app-icons.spec.ts` 2).
Nature des 32 échecs : `AssertionError` (`expected '/' to be '/connexion?returnUrl=%2Fgroupes'`,
`expected 'undefined' to be 'function'`, `expected [ Array(4) ] to deeply equal [ Array(5) ]`),
`TestingLibraryElementError` (`Unable to find an accessible element with the role "link" and name
"Mes groupes"`) et `Expected one matching request for criteria "Match by function: isGroupsRead",
found none` (route `/groupes` absente, l'adresse retombe sur `/`) ; aucune erreur de harnais. Les
2152 autres passent : les 2139 tests front existants non recalibrés (référence GREEN de T4 : 2143 / 2143) et les 13 tests de rattrapage de `group.model.spec.ts`. Serveur non relancé (aucun fichier
serveur touché).

### Tranche 6 — consulter, quitter et retirer (front)

**Pur** — `group-view.spec.ts` : membres dans l'ordre reçu, « (vous) », rôle, date en
Europe/Paris, « Retirer » pour le seul propriétaire et jamais sur lui-même ; `successorOf`.
`group-confirmations.spec.ts` : trois variantes de départ, retrait, suppression.

**UI** — `features/groups/ui/group-page.spec.ts` :

- `montre nom, description et membres avec rôle et date d’arrivée`.
- `affiche Groupe introuvable sur 404, avec un lien vers Mes groupes`.
- `quitter après confirmation : toast, retour à Mes groupes, focus sur le titre` (`it.each` :
  membre, propriétaire avec successeur nommé, dernier membre).
- `annuler la confirmation ne quitte pas et rend le focus au bouton`.
- `retirer un membre : ligne retirée, toast, focus sur Membres`.
- `un membre ne voit ni Retirer, ni Inviter, ni Modifier, ni Supprimer`.
- `404 pendant une action : toast et retour à Mes groupes`.
- `n’a aucune violation axe`.

**RED (qa)** — 60 tests neufs (front seul), aucun test existant recalibré.

- `src/app/features/groups/domain/group-view.spec.ts` (+19) : `toMemberRow(member, viewerRole)` rend
  exactement `{ id, name, isViewer, roleLabel, joinedLabel, removable }` (« Propriétaire » / « Membre »,
  « Membre depuis le 3 octobre 2026 ») ; date à l'heure de Paris aux bascules d'hiver et d'été
  (`…T22:59:59.999Z` → 14 novembre, `…T23:00:00.000Z` → 15 novembre, `06-30T22:00Z` → 1 juillet) ;
  `removable` vrai pour la seule paire propriétaire → membre (5 cas). `toGroupView(detail)` : `id`, `name`,
  `description` (nulle gardée), `membersHeading` « Membres (3 sur 30) » / « Membres (1 sur 30) », `isOwner`,
  `members` dans l'ordre reçu (Ana, Zoé, Bob : ordre non alphabétique). `successorOf(members, viewerId)` :
  premier membre autre que le partant (même placé avant lui), `null` s'il est seul ; rend le membre.
- `src/app/features/groups/domain/group-confirmations.spec.ts` (+8) : `leaveRequest(detail)` — titre
  « Quitter « X » ? », bouton « Quitter » ; message « Vous n’y aurez plus accès. » (membre), « La propriété
  passera à {successeur}. » (propriétaire, 2 ordres de liste), « Vous êtes le dernier membre : le groupe
  sera supprimé. » (seule) ; `memberRemovalRequest(name)` (« Retirer {nom} du groupe ? », « Cette personne
  n’aura plus accès au groupe. », « Retirer ») ; `groupDeletionRequest(name)` (« Supprimer « X » ? », « Ses
  membres en perdront l’accès. Cette action est définitive. », « Supprimer »).
- `src/app/features/groups/group-notices.spec.ts` (+3) : 403 `GROUP_OWNER_ONLY` → `{ kind: 'warning', text:
'Action réservée au propriétaire du groupe.' }` ; 403 sans code et 409 `OWNER_NOT_REMOVABLE` →
  `failureNotice(cause)` (verts dès l'écriture).
- `src/app/features/groups/infra/http-groups.gateway.spec.ts` (+7) : `get(id)` en `GET /api/groups/<id>`
  (détail membre rendu tel que servi), identifiant encodé (`a/b?c` → `/api/groups/a%2Fb%3Fc`), détail non
  conforme → `ZodError` ; `leave(id)` en `DELETE /api/groups/<id>/membership` sans corps, issues `left` /
  `group-deleted` rendues, `transferred` → `ZodError` ; `removeMember(id, memberId)` en `DELETE
/api/groups/<id>/members/user%2Fbob` sans corps, 204 → émet `undefined`.
- `src/app/features/groups/ui/group-page.spec.ts` (+23, application complète par `openAccountApp`,
  `ConfirmDialog` et `ToastStack` du shell, polyfill `<dialog>`) : seul `h1` le nom, focalisé à l'arrivée ;
  description, `h2` « Membres (3 sur 30) », lignes dans l'ordre reçu (nom, « (vous) », rôle, « Membre depuis
  le … » à l'heure de Paris, « Retirer ») ; « Retirer » nommé par sa description (`aria-describedby` → nom)
  sur Bob et Cléo, jamais sur Ana ; vue membre : seul bouton de la page « Quitter le groupe », aucun titre
  « Inviter » ; 404 à l'arrivée → seul `h1` « Groupe introuvable » focalisé, ni liste, ni bouton, ni
  identifiant dans `main`, aucun toast, lien « Mes groupes » qui mène à `/groupes` ; 500 → « Ce groupe n’a pas
  pu être chargé. » sans toast, « Réessayer » relit et affiche le groupe. Quitter (`it.each` × 3 : membre,
  propriétaire avec successeur, dernière membre) : `alertdialog` modal « Quitter « Famille Martin » ? »
  décrit par le message adapté, « Quitter » → `DELETE …/membership`, toast « Succès : Vous avez quitté
  « Famille Martin ». » ou « Succès : « Famille Martin » a été supprimé : vous en étiez le dernier membre. »,
  `/groupes` relu, focus sur son `h1` ; Annuler / Échap → aucune requête, aucun toast, focus rendu à
  « Quitter le groupe » ; second clic pendant la requête → ni confirmation ni second `DELETE` ; 404 → toast
  « Avertissement : Ce groupe n’existe plus ou vous n’en faites plus partie. » et `/groupes` ; 429 → toast
  « Avertissement : Trop de requêtes. Réessayez dans quelques instants. », reste sur la page, départ
  redemandable. Retirer : `alertdialog` « Retirer Bob Martin du groupe ? », « Retirer » → `DELETE
…/members/user-bob` (204) puis **relecture** du détail, Bob absent, toast « Succès : Bob Martin a été retiré
  du groupe. », focus sur `h2` « Membres (2 sur 30) » ; Annuler → aucune requête, focus rendu au « Retirer »
  de Cléo ; 404 → reste sur la page, toast « Information : Cette personne ne fait plus partie du groupe. », détail relu sans Bob, focus sur `h2` « Membres (2 sur 30) » ; 403 `GROUP_OWNER_ONLY` → « Avertissement : Action réservée au propriétaire du groupe. », 409
  `OWNER_NOT_REMOVABLE` → avis générique de conflit, page inchangée sans relecture. Axe : vue propriétaire,
  vue membre, introuvable, confirmation de départ ouverte.
- Harnais (qa) : `testing/groups-http.ts` — `isGroupRead(id)`, `isGroupLeave(id)`, `isMemberRemoval(id,
memberId)` (chemins encodés), `groupLeft(outcome)`, `noContent`, type `GroupMemberBody` exporté ;
  `aGroupDetail` accepte `viewerRole` (`member` : sans champ `invitation`), appels existants inchangés.

Sweep : le changement de comportement touche `/groupes/:id` (la page lit désormais le détail). Balayage de
`/groupes/`, `GroupPage`, `aGroupDetail(` dans `src/**` : `groups-page.spec.ts` (création → `/groupes/<id>`,
lien d'une carte) s'arrête à l'URL sans `settle` : la lecture du détail restera en vol sans bloquer, vert
attendu au GREEN ; `http-groups.gateway.spec.ts` et `group-card.spec.ts` appellent `aGroupDetail()` /
`aGroupSummary()` sans `viewerRole` : défaut inchangé (propriétaire, `invitation: null`). Aucun autre
consommateur.

Écarts au plan, justifiés :

- `GroupMembers` et `GroupActions` sans spec isolé : présentationnels, couverts par `group-page.spec.ts`.
- `groupDeletionRequest` testé dès T6 (le plan T6 liste « suppression » au pur) ; son usage arrive en T7.
- 404 pendant un **retrait** (décision de la session principale, 2026-11-14) : l'API répond 404 aussi quand la **cible** n'est plus membre ; on reste sur le groupe, toast `info` « Cette personne ne fait plus partie du groupe. », détail relu, focus sur le `h2`. « Ce groupe n’existe plus… → `/groupes` » reste réservé au départ (et à la lecture). Testé au niveau page seulement : `groupFailureNotice` ne distingue pas ce 404 (aucun code), le message appartient à la facade.

Choix figés par les tests, absents du plan (à confirmer, sinon adapter avant le GREEN) : forme exacte de
`toMemberRow` (`isViewer` booléen, « (vous) » rendu par le gabarit) ; `toGroupView` expose `isOwner` et
`membersHeading` ; `successorOf` rend le membre (pas son nom) ; `leaveRequest` prend le détail entier ;
messages « Cette personne n’aura plus accès au groupe. » (retrait) et « Ce groupe n’a pas pu être
chargé. » (lecture) ; titre de suppression « Supprimer « X » ? » et message « Ses membres en perdront
l’accès. Cette action est définitive. » ; boutons de confirmation « Quitter » / « Retirer » ;
`GROUP_OWNER_ONLY` de nature `warning` ; message de propriétaire avec successeur **sans** « Vous n’y aurez
plus accès. » ; focus d'arrivée sur « Groupe introuvable » ; après 403 / 409 au retrait, pas de relecture
(une lecture en vol bloquerait la stabilité du test) ; relecture du détail après un retrait réussi.

À faire au GREEN :

- `domain/group-view.ts` (`toMemberRow`, `toGroupView`, `successorOf`, types `MemberRow` / `GroupView`) —
  `formatLongDate` de `account/domain/format-date`, aucun `@angular/*` ni `core/http` ;
  `domain/group-confirmations.ts` (`leaveRequest`, `memberRemovalRequest`, `groupDeletionRequest`,
  type `ConfirmationRequest` de `core/dialogs`, comme `admin-confirmations.ts`).
- `group-notices.ts` (racine) : `GROUP_OWNER_ONLY` → `warning` ; toasts de succès ; avis « Ce groupe n’existe plus… » (`warning`) au 404 du départ ; au 404 du retrait, `{ kind: 'info', text: 'Cette personne ne fait plus partie du groupe.' }` puis relecture du détail et focus sur le `h2`.
- `GroupsGateway` + `HttpGroupsGateway` : `get(id)`, `leave(id)` (`LeftGroupSchema`, exporter le type
  `LeftGroup`), `removeMember(id, memberId)` (`map(() => undefined)`, précédent `HttpModerationGateway`),
  ids par `encodeURIComponent`.
- `group.facade.ts` (`GroupFacade`, `@Injectable()`, fournie par `GroupPage`, entrée `id` par
  `withComponentInputBinding`) : `rxResource(get(id))`, `view`, `notFound`, `busy` ; `leave`,
  `removeMember(row)` exclusifs, confirmation **avant** la tâche `PendingTasks`, requête, effets et toast
  dans la tâche ; navigation `/groupes` dans la tâche (sinon la stabilité précède la navigation).
- `ui/group-page.ts` (remplace la page provisoire, `export default`), `ui/group-members.ts`,
  `ui/group-actions.ts` : `section aria-labelledby` + `h1` `appFocusOnArrival` (rendu **après** la lecture,
  y compris « Groupe introuvable ») ; `h2` `tabindex="-1"` focalisé après un retrait relu ; une seule `<ul>`
  dans `main` ; nom du membre dans un élément `id` référencé par `aria-describedby` du « Retirer ». Pas de
  `@defer` (comportement `Manual` des blocs différés en test) ; aucune requête en vol laissée après une
  action.
- Typecheck attendu sans scaffold : `tsconfig.spec.json` 2 `TS2307` (`./group-view`, `./group-confirmations`),
  6 `TS2339` (`get` × 3, `leave` × 2, `removeMember`), 2 `TS7006` en cascade ; `tsconfig.app.json` et
  `tsconfig.server.json` verts. Lint : 55 `no-unsafe-*` en cascade dans ces trois specs ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test` le 2026-11-14 13:30 après `pnpm ng cache clean` : échec de construction attendu — `Could not resolve "./group-view"`,
`"./group-confirmations"`, `TS2339` `get` / `leave` / `removeMember` sur `HttpGroupsGateway`, 40 tests non
collectés ; puis `pnpm run test --exclude` de ces trois specs le 2026-11-14 13:30 : 24 failed / 2221 total,
2 fichiers en échec — `group-page.spec.ts` 23, `group-notices.spec.ts` 1). Nature des 24 échecs : `Expected
one matching request for criteria "Match by function: ", found none. Requests received are: GET
/api/me/favorites, GET /api/recipes.` (23, dont le 404 du retrait : la page provisoire ne lit pas le détail du groupe) et
`AssertionError: expected { kind: 'error', … } to deeply equal { kind: 'warning', … }` (`GROUP_OWNER_ONLY`
retombe sur l'avis générique) ; aucune erreur de harnais. Les 2197 autres passent : les 2195 tests front de
la référence GREEN de T5 (2201, moins les 6 de la spec du gateway exclue) et les 2 cas génériques ajoutés à
`group-notices.spec.ts`. Serveur non relancé (aucun fichier serveur touché).

### Tranche 7 — inviter, modifier et supprimer (front)

**Pur** — `invitation-link.spec.ts` : `invitationLink` (`/invitation#<jeton>`).

**UI** — `features/groups/ui/invitation-panel.spec.ts` :

- `crée un lien pour la durée choisie (7 jours par défaut) et l’affiche dans un champ en
lecture seule`.
- `copie le lien : toast Lien copié`.
- `sans presse-papiers : sélectionne le lien et explique comment le copier`.
- `montre la date d’expiration du lien actif et le révoque`.
- `créer un nouveau lien demande confirmation`.

**UI** — `group-page.spec.ts` (suite) :

- `modifie nom et description depuis le dialogue : titre mis à jour, toast`.
- `supprime le groupe après confirmation : toast, retour à Mes groupes`.
- `n’a aucune violation axe avec le panneau d’invitation ouvert`.

**RED (qa)** — 56 tests neufs (front seul), aucun test existant recalibré.

- `src/app/features/groups/domain/invitation-link.spec.ts` (+3) : `invitationLink(origin, token)` rend
  `<origine>/invitation#<jeton>` pour deux origines ; l'URL obtenue a pour chemin `/invitation`, une chaîne de
  requête vide et le jeton en fragment seulement.
- `src/app/features/groups/domain/group-view.spec.ts` (+5) : `invitationStatus(null)` → `null` ;
  `invitationStatus({ expiresAt })` → « Un lien est actif jusqu’au 21 novembre 2026. », à l'heure de Paris
  (`…21T22:59:59.999Z` → 21, `…21T23:00:00.000Z` → 22 novembre, `06-30T22:00Z` → 1 juillet).
- `src/app/features/groups/domain/group-confirmations.spec.ts` (+2) : `linkReplacementRequest()` (« Remplacer le
  lien d’invitation ? », « Le lien actuel cessera de fonctionner. », « Remplacer le lien ») ;
  `linkRevocationRequest()` (« Révoquer le lien d’invitation ? », même message, « Révoquer »).
- `src/app/features/groups/infra/http-groups.gateway.spec.ts` (+8) : `update(id, patch)` en `PATCH /api/groups/<id>`
  (corps = patch, détail servi rendu, détail non conforme → `ZodError`) ; `remove(id)` en `DELETE` sur le chemin
  encodé (`a/b?c` → `/api/groups/a%2Fb%3Fc`), sans corps, 204 → `undefined` ; `issueInvitation(id, d)` en `PUT
/api/groups/<id>/invitation` corps `{ durationDays }` (`it.each` 1 / 7 / 30), lien servi rendu, jeton non conforme
  → `ZodError` ; `revokeInvitation(id)` en `DELETE …/invitation`, sans corps, 204 → `undefined`.
- `src/app/features/groups/ui/invitation-panel.spec.ts` (+22, application complète par `openAccountApp`, comme
  `group-page.spec.ts`) : région « Inviter » (`h2`) de la propriétaire ; sans lien : radios « 1 jour » / « 7 jours »
  / « 30 jours » du groupe « Durée du lien », 7 cochée, seul bouton « Créer le lien », aucun champ de lien ;
  création → `PUT` `{ durationDays: 7 }` (puis 1 et 30 choisis), champ `readonly` « Lien d’invitation » valant
  `${location.origin}/invitation#<jeton>`, mention « Ce lien ne sera plus affiché après avoir quitté la page. »,
  « Un lien est actif jusqu’au 21 novembre 2026. », « Copier le lien », « Révoquer le lien », toast « Succès : Lien
  d’invitation créé. », adresse inchangée ; second clic pendant l'émission → un seul `PUT` ; 403 `GROUP_OWNER_ONLY`
  / 429 → toast, aucun lien, seul « Créer le lien » ; 404 → toast « Ce groupe n’existe plus… » et `/groupes`.
  Secret : espion sur `HttpBackend.handle` posé avant l'émission (passant, rien n'est doublé) — `PUT` et `DELETE`
  d'invitation envoyés, **aucune** requête (URL ou corps) ne contient le jeton, ni `router.url`,
  `location.href`, `history.state` ; après `/groupes` puis retour, plus de champ ni de jeton dans le DOM ni dans
  une valeur d'`input`, seule la date reste. Copie : presse-papiers de `userEvent.setup()` → toast « Succès : Lien
  copié. » et lien relu par `navigator.clipboard.readText()` ; presse-papiers absent (propriété retirée, état
  natif de jsdom) ou écriture refusée (`writeText` rejeté `NotAllowedError`) → champ focalisé, texte entier
  sélectionné, décrit par « Copie impossible : le lien est sélectionné, copiez-le avec Ctrl+C ou un appui long. »,
  aucun toast de copie. Lien actif (détail `invitation`) : « Un lien est actif jusqu’au 22 novembre 2026. »
  (`…21T23:30Z`), aucun champ, boutons « Créer un nouveau lien », « Révoquer le lien » ; révoquer → `alertdialog`
  modal « Révoquer le lien d’invitation ? » décrit par « Le lien actuel cessera de fonctionner. », « Révoquer » →
  `DELETE` sans corps, toast « Succès : Lien révoqué. », seul « Créer le lien », focus sur `h2` « Inviter » ;
  Annuler → aucune requête, focus rendu ; révoquer un lien tout juste créé efface le champ et la mention ; 404 →
  `/groupes` ; nouveau lien → `alertdialog` « Remplacer le lien d’invitation ? », « Remplacer le lien » → `PUT`
  `{ durationDays: 30 }`, nouveau lien et « … jusqu’au 14 décembre 2026. » ; Échap → aucun `PUT`, focus rendu.
  Axe : lien tout juste créé, lien actif.
- `src/app/features/groups/ui/group-page.spec.ts` (+16) : la propriétaire voit « Modifier », « Supprimer le
  groupe », « Quitter le groupe ». Modifier : dialogue modal « Modifier le groupe », pré-rempli (« Famille Martin »,
  « Les recettes du dimanche »), focus sur « Nom », compteurs `14/60` et `24/280`, boutons « Enregistrer » /
  « Annuler » ; nom `  Famille Martin-Durand  ` et description vidée → `PATCH` `{ name: 'Famille Martin-Durand',
description: null }`, détail servi → dialogue fermé, seul `h1` « Famille Martin-Durand », description retirée,
  toast « Succès : Groupe modifié. », focus rendu à « Modifier » ; nom vide / description de 281 → erreur du schéma,
  `aria-invalid`, focus, aucun `PATCH` ; Annuler / Échap → aucun `PATCH`, titre inchangé, focus rendu ; 403 / 429
  → dialogue fermé, toast, titre inchangé ; 404 → `/groupes`. Supprimer : `alertdialog` modal « Supprimer « Famille
  Martin » ? » décrit par « Ses membres en perdront l’accès. Cette action est définitive. », « Supprimer » →
  `DELETE /api/groups/<id>` sans corps, `/groupes`, toast « Succès : Groupe supprimé. », focus sur « Mes groupes » ;
  Annuler → aucune requête, focus rendu ; 404 → toast « Ce groupe n’existe plus… » et `/groupes` ; 403 → toast,
  page inchangée ; second clic pendant la requête → un seul `DELETE`. Axe : dialogue de modification ouvert.
- Harnais (qa) : `testing/groups-http.ts` — `isGroupUpdate`, `isGroupDeletion`, `isInvitationIssue`,
  `isInvitationRevocation` (chemins encodés), `anIssuedInvitation` (validé par `IssuedInvitationSchema`), type
  `ActiveInvitationBody` ; `aGroupDetail` accepte `invitation` (propriétaire seulement, `null` par défaut : appels
  existants inchangés). Nouveau `testing/group-page.harness.ts` : personnes, sessions, `familleSeenBy` (lien actif
  en 3ᵉ paramètre), `notFound`, `AXE_OPTIONS`, `openGroup` (+ `confirmation(opener)`), extraits **tels quels** de
  `group-page.spec.ts` pour être partagés avec `invitation-panel.spec.ts`.

Adaptation mécanique : `src/app/features/groups/ui/group-page.spec.ts` — en-tête (constantes, personnes, `openGroup`)
déplacé dans `testing/group-page.harness.ts` et importé, 0 site d'appel modifié, aucune valeur attendue modifiée
(diff des 23 tests existants : en-tête seulement, lignes 1 à 116).

Sweep de contrat : `aGroupDetail` gagne `invitation` (défaut `null` inchangé) ; balayage de `aGroupDetail(`,
`invitation` et `familleSeenBy(` dans `src/**` : `http-groups.gateway.spec.ts`, `group-card.spec.ts`,
`group-view.spec.ts`, `group-confirmations.spec.ts`, `groups-page.spec.ts`, `group-page.spec.ts` appellent sans
`invitation` → détail inchangé ; les mentions « invitation » de `groups-page.ts` / `.spec.ts` (aide pour rejoindre),
`sign-up-page.spec.ts` et `recipe-feedback.spec.ts` sont étrangères aux groupes. Comportement modifié de la page
(nouveaux boutons, panneau) : `group-page.spec.ts` « un membre ne voit … que Quitter le groupe » reste vrai (vue
membre) ; « propose à la propriétaire de retirer… » compte les boutons nommés exactement « Retirer » (« Révoquer
le lien » ne correspond pas) ; `rows()` exige **une seule** `<ul>` dans `main` (le panneau n'en ajoute pas).

Écarts au plan, justifiés :

- `invitation-panel.spec.ts` monte l'application entière (comme `group-page.spec.ts`), pas le panneau seul : ses
  comportements traversent facade, confirmation, toasts et HTTP ; un montage isolé exigerait de doubler la facade.
- Repli du presse-papiers (risque § 9) : **pas de renvoi**. L'absence est l'état natif de jsdom (`navigator.clipboard`
  non défini ; la propriété est retirée en `afterEach` car `userEvent.setup()` y pose son presse-papiers) ; la copie
  réussie passe par le presse-papiers de `userEvent.setup()` (relu, non doublé par nous) ; seul le refus double la
  frontière, au plus près : `vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(NotAllowedError)` sur ce
  presse-papiers. `clipboard.ts` n'a pas de spec isolé : ses trois issues sont prouvées par la page.
- Révocation **confirmée** (brief de la session principale) alors que le plan ne prévoit de confirmation que pour
  « Créer un nouveau lien » : `linkRevocationRequest` ajouté aux confirmations.
- « Remplace le lien précédent » (brief) lu comme la confirmation du remplacement : titre « Remplacer le lien
  d’invitation ? », message du plan § 6 « Le lien actuel cessera de fonctionner. ».
- `invitation-duration.ts` sans spec (plan) : libellés, ordre et défaut prouvés par la page.

Choix figés par les tests, absents du plan (à confirmer, sinon adapter avant le GREEN) : panneau en
`<section aria-labelledby>` (région « Inviter ») ; `invitationStatus` rend `string | null` (aucun texte sans lien
actif) ; boutons du panneau exactement `['Créer le lien']` sans lien, `['Créer un nouveau lien', 'Révoquer le lien']`
avec lien actif ; libellé de confirmation « Remplacer le lien » ; après émission, la date affichée vient de la
réponse (aucune relecture du détail) ; message de repli relié au champ par `aria-describedby` ; focus sur `h2`
« Inviter » après révocation, rendu à « Modifier » après modification ; la modification envoie toujours nom **et**
description ; 403 / 429 à la modification ferment le dialogue (comme le 409 de création) ; bouton « Enregistrer ».

À faire au GREEN :

- `core/models/group.model.ts` : exporter les types `IssuedInvitation` (`z.infer<typeof IssuedInvitationSchema>`) et
  la durée (`1 | 7 | 30`, depuis `InvitationDurationSchema`) pour le port.
- `domain/invitation-link.ts` (`invitationLink(origin, token)`, `tokenFromFragment` attendra T8),
  `domain/invitation-duration.ts` (`INVITATION_DURATIONS`, forme de `ban-duration.ts`, défaut `'7'`),
  `domain/group-view.ts` (`invitationStatus`, `formatLongDate`), `domain/group-confirmations.ts`
  (`linkReplacementRequest()`, `linkRevocationRequest()`) — aucun `@angular/*` ni `core/http` dans `domain/**`.
- `GroupsGateway` + `HttpGroupsGateway` : `update(id, patch: UpdateGroupInput)` (`GroupDetailSchema`),
  `remove(id)` et `revokeInvitation(id)` (`map(() => undefined)`), `issueInvitation(id, durationDays)`
  (`IssuedInvitationSchema`), ids par `encodeURIComponent`.
- `infra/clipboard.ts` : `copyText(text): Promise<boolean>` (`navigator.clipboard?.writeText`, `false` si absent ou
  rejeté, jamais `document.execCommand`).
- `group-notices.ts` : « Groupe modifié. », « Groupe supprimé. », « Lien d’invitation créé. », « Lien copié. »,
  « Lien révoqué. » (`success`).
- `GroupFacade` : `rename`, `deleteGroup`, `issueLink(days)`, `revokeLink()`, `copyLink()` ; `issued` (lien affiché,
  effacé à la révocation, perdu au départ de la page) ; détail mis à jour **localement** après modification,
  émission et révocation (une relecture en vol bloque `settle`) ; confirmation avant la tâche `PendingTasks`,
  navigation `/groupes` dans la tâche ; 404 → `GROUP_NOTICES.groupGone` + `/groupes` ; origine du lien lue par
  `DOCUMENT` (`location.origin`).
- `ui/invitation-panel.ts` (nouveau), `ui/group-actions.ts` (« Modifier », « Supprimer le groupe » pour la
  propriétaire), `ui/group-form-dialog.ts` (mode modification : titre « Modifier le groupe », valeurs initiales,
  bouton « Enregistrer » ; la création garde « Créer un groupe » / « Créer le groupe »), `ui/group-page.ts`. Pas de
  `@defer` (blocs `Manual` en test) ; une seule `<ul>` dans `main` ; `h2` « Inviter » `tabindex="-1"` ; champ
  `readonly` ; repli : `focus()` + `select()` du champ, message `id` référencé par son `aria-describedby`.
- Icône `copy` (`icons.manifest.json` + `pnpm icons:build`) si le bouton en porte une ; son nom accessible reste
  « Copier le lien ».
- Typecheck attendu sans scaffold : `tsconfig.spec.json` 10 erreurs — `TS2307` `./invitation-link`, `TS2305`
  `linkReplacementRequest` / `linkRevocationRequest` / `invitationStatus`, `TS2339` `update` × 2, `remove`,
  `issueInvitation` × 2, `revokeInvitation` ; `tsconfig.app.json` et `tsconfig.server.json` verts. Lint : 19
  `no-unsafe-*` en cascade dans ces quatre specs ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test` le 2026-11-14 14:06 après
`pnpm ng cache clean` : échec de construction attendu — `Could not resolve "./invitation-link"`, `TS2305`
`linkReplacementRequest` / `linkRevocationRequest` / `invitationStatus`, `TS2339` `update` / `remove` /
`issueInvitation` / `revokeInvitation` sur `HttpGroupsGateway`, 18 tests neufs non collectés ; puis `pnpm run test
--exclude` de `invitation-link.spec.ts`, `group-view.spec.ts`, `group-confirmations.spec.ts` et
`http-groups.gateway.spec.ts` le 2026-11-14 14:06 : 38 failed / 2259 total, 2 fichiers en échec —
`invitation-panel.spec.ts` 22, `group-page.spec.ts` 16). Nature des 38 échecs : `TestingLibraryElementError`
uniquement — `Unable to find an accessible element with the role "region" and name "Inviter"` (20), `"button" and
name "Modifier"` (11), `"button" and name "Supprimer le groupe"` (5), `"heading" and name "Inviter"` (2) ; aucune
erreur de harnais. Les 2221 autres passent : la référence GREEN de T6 (2261) moins les 40 tests existants des quatre
specs exclues, dont les 23 tests existants de `group-page.spec.ts` après déplacement de leur en-tête. Serveur non
relancé (aucun fichier serveur touché).

Régression (vérification au navigateur du GREEN, correctif hors test dans `ui/invitation-panel.ts` : `copy()` remet
`copyFailed` à `false` avant d'émettre) — `invitation-panel.spec.ts` (+1) : `une copie réussie après un échec efface
le message de repli` (premier « Copier le lien » avec `writeText` rejeté une fois → message de repli ; second clic
accepté → toast « Succès : Lien copié. », message absent, champ sans `aria-describedby`, lien relu dans le
presse-papiers). RED confirmé via `pnpm run test --include src/app/features/groups/ui/invitation-panel.spec.ts` le
2026-11-14 14:49, ligne `this.copyFailed.set(false);` retirée temporairement : 1 failed / 23 total, `AssertionError:
expected <p …(2)></p> to be null` (message de repli resté affiché) ; fichier restauré à l'identique (SHA-256
`7213fe76…57b0` avant et après, fichier non suivi par git). Vert : `pnpm run test` complet le 2026-11-14 14:49 après
`pnpm ng cache clean`, 2318 passed / 2318 total (100 fichiers).

### Tranche 8 — rejoindre par lien (front) et finitions

**Pur** — `invitation-link.spec.ts` : `tokenFromFragment` (valide, vide, mal formé → `null`).
`pending-invitation.storage.spec.ts` : écrit, relit, oublie après 1 h, valeur corrompue ignorée,
stockage indisponible toléré.

**UI** — `features/groups/ui/invitation-page.spec.ts` :

- `retire le jeton de l’adresse dès l’arrivée`.
- `envoie le visiteur à la connexion avec returnUrl=/invitation, sans jeton dans l’URL`.
- `au retour de connexion, montre le nom du groupe et le nombre de membres, puis rejoint :
toast et page du groupe` (jeton dans le corps, stockage vidé).
- `annonce un lien invalide sans nom de groupe et vide le stockage`.
- `annonce Vous faites déjà partie de « X » avec un lien vers le groupe`.
- `explique le refus quand le groupe est plein ou le quota atteint`.
- `Plus tard vide le stockage et mène à Mes groupes`.
- `sans jeton : explique qu’aucune invitation n’est en attente`.
- `n’a aucune violation axe`.
- `delete-account-section` / `admin-confirmations` : mention de la transmission des groupes.

**Hors suite** (consigné au journal) : parcours clavier navigateur, rendu 1280 et 375 px, chunks
des groupes absents du chargement initial, mesure du bundle initial avant / après
(`pnpm build`) ; puis répétition de `0010` sur branche Neon jetable, essai du chemin WebSocket
sur la prévisualisation (création, adhésion, deux adhésions simultanées au 30ᵉ membre),
application en production avec l'accord de l'utilisateur, **avant** fusion.

**RED (qa)** — 60 tests neufs (front seul), 7 tests existants recalibrés par une seule constante (texte de
confirmation de suppression par l'admin, rouges par assertion).

- `src/app/features/groups/domain/invitation-link.spec.ts` (+7) : `tokenFromFragment(fragment: string | null)` rend
  le jeton d'un fragment de 43 caractères base64url ; `null` pour aucun fragment, vide, 42 et 44 caractères, `+`,
  espaces autour (`it.each`).
- `src/app/features/groups/infra/pending-invitation.storage.spec.ts` (+14, `Clock` figée, classe fournie dans le
  module de test) : `write(token)` garde `{ token, savedAt }` (`savedAt` = `clock.now()`, ms), `read()` le relit ;
  un second `write` remplace ; relu à `savedAt + 1 h − 1 ms`, oublié et clé effacée à `savedAt + 1 h` (même
  convention stricte que le serveur) ; valeur corrompue ignorée **et effacée** (non-JSON, tableau, jeton mal
  formé, `savedAt` absent, en texte, à venir) ; `clear()` n'efface que sa clé ; `getItem` / `setItem` /
  `removeItem` qui lèvent → aucune exception, aucun jeton relu.
- `src/app/features/groups/infra/http-groups.gateway.spec.ts` (+5) : `preview(token)` en `POST
/api/invitations/preview` (aucune chaîne de requête), corps `{ token }`, variantes `invited` et `member` rendues,
  aperçu non conforme → `ZodError` ; `accept(token)` en `POST /api/invitations/accept`, corps `{ token }`,
  `{ groupId }` rendu, `groupId` non UUID → `ZodError`.
- `src/app/features/groups/group-notices.spec.ts` (+2) : `groupFailureNotice` sur 409 `GROUP_FULL` → `warning`
  « Ce groupe a atteint 30 membres. » ; 404 `INVITATION_INVALID` → `warning` « Ce lien d’invitation n’est plus
  valide. Demandez-en un nouveau. ».
- `src/app/app.routes.spec.ts` (+2) : `invitation` en `loadComponent`, sans `component` / `loadChildren`, sans
  `canActivate` ni `canMatch`, déclarée avant `**`.
- `src/app/features/groups/ui/invitation-page.spec.ts` (+29, application complète par `openAccountApp`, `Clock`
  figée à `2026-11-14T10:00Z`, Bob invité, état de stockage posé **avant** la navigation) :
  - arrivée : `/invitation#<jeton>` → `router.url` `/invitation`, `Location.path(true)` sans fragment,
    `Location.getState()` et **toutes** les entrées de `PlatformNavigation.entries()` sans jeton (recalibré, cf.
    ci-dessous) ; jeton gardé `{ token, savedAt: NOW }` ; statut
    `role="status"` « Lecture de l’invitation… » pendant l'aperçu, seul `h1` « Invitation » ; un nouveau lien
    remplace le jeton gardé (aperçu avec le nouveau) ; fragment mal formé → adresse nettoyée, rien gardé, aucun
    aperçu, « Aucune invitation en attente : ouvrez le lien d’invitation reçu pour rejoindre un groupe. ».
  - visiteur : `/connexion?returnUrl=%2Finvitation`, jeton gardé, aucun aperçu ; après `signInAs`, retour sur
    `/invitation`, aperçu `{ token }` ; jeton gardé depuis `1 h − 1 ms` (autre onglet) → aperçu ; depuis 1 h →
    « Aucune invitation… », aucun aperçu, clé effacée ; visiteur sans jeton → reste sur `/invitation`, message,
    aucun bouton ; `localStorage` qui lève partout → aperçu et adhésion avec le jeton du fragment, page du groupe,
    toast.
  - aperçu : `h2` « Rejoindre « Famille Martin » ? », « 1 membre » / « 3 membres », boutons exactement
    `['Rejoindre le groupe', 'Plus tard']`, aucune adhésion ; rejoindre → `POST /api/invitations/accept` corps
    `{ token }`, `/groupes/<id>` (détail relu), toast « Succès : Vous avez rejoint « Famille Martin ». », `h1`
    du groupe, clé effacée ; bouton `aria-busy="true"` pendant la requête, second clic → un seul `POST` ; déjà
    membre → « Vous faites déjà partie de « Famille Martin ». », lien « Voir le groupe » (`/groupes/<id>`, suivi),
    aucun bouton, aucune adhésion, clé effacée ; « Plus tard » → `/groupes` (`h1` « Mes groupes »), clé effacée.
  - refus : 404 `INVITATION_INVALID` à l'aperçu → message `INVITATION_INVALID` dans la page, seul `h1`
    « Invitation », aucun bouton, aucun toast, clé effacée ; 404 à l'adhésion après un aperçu → message, **aucun**
    « Famille Martin » dans `main` (invariant : ne rien révéler), reste sur `/invitation`, clé effacée ; 409
    `GROUP_FULL` / `GROUP_QUOTA_REACHED` → message de `groupFailureNotice`, plus de « Rejoindre le groupe » ; aperçu
    en 429 (`Retry-After: 30`) ou coupure réseau → message de `failureNotice`, seul bouton « Réessayer », jeton
    gardé, « Réessayer » relit l'aperçu `{ token }` ; adhésion en 429 → message, seul « Réessayer », jeton gardé,
    « Réessayer » relit l'aperçu et rend `['Rejoindre le groupe', 'Plus tard']`.
  - secret (bout en bout visiteur → connexion → aperçu → adhésion → page du groupe) : espion passant sur
    `HttpBackend.handle` posé par `provideAppInitializer` **avant** la première requête ; les seules requêtes dont
    l'URL ou le corps contiennent le jeton sont exactement `POST /api/invitations/preview` et `POST
/api/invitations/accept`, corps `{ token }` (connexion, `callbackURL`, lectures : sans jeton) ; adresse,
    `history.state`, entrées d'historique sans jeton ; clé effacée.
  - axe : aperçu, déjà membre, lien invalide, aucune invitation en attente.
- `src/app/features/account/ui/security-page.spec.ts` (+1) : la région « Supprimer mon compte » affiche dès
  l'arrivée « Vos groupes passent à leur membre le plus ancien. ».
- Harnais (qa) : `testing/groups-http.ts` — `isInvitationPreview`, `isInvitationAccept`, `anInvitationPreview`,
  `aMembershipPreview` (validés par `InvitationPreviewSchema`), `aJoinedGroup` (`JoinedGroupSchema`), type
  `InvitationPreviewBody` ; `account-app.harness.ts` : `providers` accepte aussi `EnvironmentProviders` (type seul,
  pour `provideAppInitializer`).

Sweep de contrat (texte de la suppression par l'admin) : balayage de « Ses recettes, photos, favoris »,
`accountDeletionRequest` et `DELETE_MESSAGE` dans `src/**` : seul `admin-page.spec.ts` le fige (constante
`DELETE_MESSAGE`, nom accessible de description de l'`alertdialog`, utilisée par 7 tests), recalibrée en
« Ses recettes, photos, favoris, commentaires et votes seront supprimés. Ses groupes passent à leur membre le plus
ancien. Cette action est définitive. ». Écran du compte : « Vos informations, vos favoris », « Zone de danger » —
aucun test ne fige le texte complet de la région (`security-page.spec.ts` cible des textes par `getByText`,
inchangés). Sweep d'état seedé : aucun test existant ne pose `recetteflix_pending_invitation_v1` ni n'ouvre
`/invitation` (avant cette tranche, `**` y renvoyait vers `/`) ; le `Clock` figé n'est fourni qu'à cette page.

Écarts au plan, justifiés :

- `refused` et `failed` sont affichés **dans la page**, pas en toast (plan § 4 : états de la facade) ; seul
  `joined` produit un toast.
- `failed` couvre aussi l'échec de l'**adhésion** (429, réseau) : « Réessayer » relit l'aperçu (une seule action
  de reprise), plutôt que de renvoyer l'adhésion sans nouvelle confirmation.
- État `member` : le jeton est oublié (usage du lien, comme `invalid`, l'adhésion et « Plus tard ») ; `refused`
  et `failed` le gardent (non figé pour `refused`).
- Une heure d'enregistrement **future** est traitée comme corrompue (sinon une valeur forgée garderait le jeton
  au-delà d'une heure).
- Clavier / 1280 et 375 px / chunks / bundle : hors suite (verify navigateur, CA10).

Choix figés par les tests, absents du plan (à confirmer, sinon adapter avant le GREEN) : clé
`recetteflix_pending_invitation_v1` au format `{ token, savedAt }` (ms) ; API `write` / `read` / `clear` (comme
`LocalFavoritesStorage`) ; `read()` efface une valeur expirée ou corrompue ; textes « Lecture de l’invitation… »,
« Aucune invitation en attente : ouvrez le lien d’invitation reçu pour rejoindre un groupe. », `h2` « Rejoindre
« X » ? » et paragraphe « n membre(s) », lien « Voir le groupe » ; boutons exactement `['Rejoindre le groupe',
'Plus tard']`, `['Réessayer']` en échec, aucun bouton en `none` / `invalid` / `member` ; visiteur **sans** jeton
non redirigé ; phrases « Vos groupes passent à leur membre le plus ancien. » (affichée dès l'arrivée, avant
« Supprimer mon compte ») et, côté admin, phrase insérée avant « Cette action est définitive. ».

À faire au GREEN :

- `core/models/group.model.ts` : exporter `InvitationTokenSchema` (lecture du fragment et du stockage) et les types
  `InvitationPreview`, `JoinedGroup` (`z.infer`).
- `domain/invitation-link.ts` : `tokenFromFragment(fragment: string | null): string | null` (schéma partagé ; aucun
  `@angular/*` ni `core/http` dans `domain/**`).
- `infra/pending-invitation.storage.ts` : `PendingInvitationStorage` (`@Injectable`, `inject(Clock)`), clé et
  format ci-dessus, valeur `unknown` validée par Zod (`{ token: InvitationTokenSchema, savedAt: number }`), valide
  si `savedAt <= now < savedAt + 3 600 000`, chaque accès au stockage sous `try` (précédent
  `LocalFavoritesStorage`).
- `GroupsGateway` + `HttpGroupsGateway` : `preview(token)` (`InvitationPreviewSchema`), `accept(token)`
  (`JoinedGroupSchema`), corps `{ token }`, jamais de paramètre.
- `group-notices.ts` : `GROUP_FULL` (409) et `INVITATION_INVALID` (404) dans `groupFailureNotice` ; toast « Vous
  avez rejoint « X ». » (`success`).
- `invitation.facade.ts` (état unique en union discriminée, séquence du plan § 4 ; jeton du fragment gardé
  **en mémoire** même si le stockage refuse ; fragment retiré par `navigate([], { fragment: undefined, replaceUrl:
true })` ; redirection du visiteur `replaceUrl` ; adhésion exclusive dans une tâche `PendingTasks`) et
  `ui/invitation-page.ts` (`export default`, fournisseurs de composant `GroupsGateway` → `HttpGroupsGateway` et la
  facade) ; `app.routes.ts` : `{ path: 'invitation', loadComponent: () => import('./features/groups/ui/invitation-page') }`
  avant `**`. Pas de `@defer` (blocs `Manual` en test) ; aucune requête laissée en vol à l'arrivée hors l'aperçu.
- `account/ui/delete-account-section.ts` : paragraphe « Vos groupes passent à leur membre le plus ancien. » ;
  `admin/domain/admin-confirmations.ts` : message `accountDeletionRequest` recalibré ci-dessus.
- Typecheck attendu sans scaffold : `tsconfig.spec.json` 6 erreurs — `TS2307` `./pending-invitation.storage`,
  `TS2305` `tokenFromFragment`, `TS2339` `preview` × 2, `accept` × 2 ; `tsconfig.app.json` vert. Lint : 53
  `no-unsafe-*` en cascade dans ces trois specs ; format vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via `pnpm run test` le 2026-11-14 15:06 après
`pnpm ng cache clean` : échec de construction attendu — `Could not resolve "./pending-invitation.storage"`,
`TS2305` `tokenFromFragment`, `TS2339` `preview` / `accept` sur `HttpGroupsGateway`, 26 tests neufs non
collectés ; puis `pnpm run test --exclude` de `invitation-link.spec.ts`, `http-groups.gateway.spec.ts` et
`pending-invitation.storage.spec.ts` le 2026-11-14 15:06 : 41 failed / 2328 total, 5 fichiers en échec —
`invitation-page.spec.ts` 29, `admin-page.spec.ts` 7, `app.routes.spec.ts` 2, `group-notices.spec.ts` 2,
`security-page.spec.ts` 1). Nature des 41 échecs : `AssertionError` (`expected '/#q39H…' to be
'/connexion?returnUrl=%2Finvitation'`, `expected '/#pas-un-jeton' to be '/invitation'`, `expected 'undefined' to
be 'function'`, notices `error` / générique au lieu de `warning`), `TestingLibraryElementError` (`alertdialog`
« Supprimer le compte de Bob Martin ? » de description recalibrée, « Vos groupes passent… », « Aucune invitation
en attente… », `heading` « Invitation », `heading` « Connexion » absent puisque la route manque) et `Expected one
matching request for criteria "Match by function: isInvitationPreview", found none` (route `/invitation` absente,
l'adresse retombe sur `/`) ; aucune erreur de harnais. Les 2287 autres passent. Serveur non relancé (aucun
fichier serveur touché).

Recalibrage (après le GREEN, signalé par la session principale) — `invitation-page.spec.ts`, 3 tests : « retire le
jeton de l’adresse dès l’arrivée… », « envoie le visiteur à la connexion… » et « le jeton reste secret ». Ils lisaient
`window.location` / `window.history` ; sous `TestBed`, `BrowserTestingModule` fournit
`ɵprovideFakePlatformNavigation()` et le routeur n’écrit jamais dans `window.history` : ces assertions passaient sans
rien prouver (test défectueux, pas contrat changé). Elles lisent désormais l’adresse et l’historique **réellement
gérés par le routeur sous test** : `Location.path(true)`, `Location.getState()`, `PlatformNavigation.entries()` (la
dernière entrée doit valoir l’adresse attendue, preuve que l’historique lu est le bon). Valeurs attendues
inchangées sur le fond (`/invitation`, `/connexion?returnUrl=%2Finvitation`, `/groupes/<id>`, aucun jeton) ;
l’espion `pushState` / `replaceState` est retiré. Discriminance prouvée sur `invitation.facade.ts` (non suivi par
git, SHA-256 `7252d0b2…11ae6` avant et après, restauré à l’identique) via `pnpm run test --include` de la spec le
2026-11-14 15:35 :

- retrait du fragment supprimé : 6 failed / 30 total, `AssertionError: expected '/invitation#q39H…' to be
'/invitation'` (arrivée, nouveau lien, fragment mal formé, lien révoqué, 409 × 2) ;
- retrait **sans** `replaceUrl` : 30 passed — mutant équivalent : le routeur remplace de lui-même l’entrée quand
  seul le fragment change (`isCurrentPathEqualTo(path)` compare sans le fragment,
  `@angular/router/fesm2022/_router-chunk.mjs`), aucune entrée ne garde le jeton ; le `replaceUrl` explicite est
  redondant mais sans effet.

Régression (comportement corrigé au GREEN sans test : un nouveau lien ouvert sur `/invitation` déjà affichée ne
faisait rien, le composant étant réutilisé) — `invitation-page.spec.ts` (+1) : `un nouveau lien ouvert sur la page
d’invitation déjà affichée montre son propre aperçu` (arrivée par un premier lien, aperçu « Amis du jeudi » ;
`navigateByUrl('/invitation#<jeton>')` → nouvel aperçu `{ token: <jeton> }`, seul `h2` « Rejoindre « Famille
Martin » ? », adresse `/invitation`, jeton gardé remplacé). RED confirmé via `pnpm run test --include` de la spec le
2026-11-14 15:35, écoute des fragments suivants neutralisée temporairement (`filter(() => false)`) : 1 failed / 30
total, `Expected one matching request for criteria "Match by function: isInvitationPreview", found none` ; facade
restaurée (même empreinte). Vert : `pnpm run test` complet le 2026-11-14 15:37 après `pnpm ng cache clean`, 2379
passed / 2379 total (102 fichiers).

## Verify

**Tranche 1 — PASS** (2026-11-14, API seule, aucune surface front : la capture est la sortie `curl`).

Steps : `PORT=3001 DATABASE_URL= ALLOWED_ORIGINS=http://localhost:4201 BETTER_AUTH_URL=http://localhost:3001 pnpm exec tsx server/index.ts`
(« Store : mémoire ») ; inscription d’Ana et de Dan (`POST /api/auth/sign-up/email`), liens de vérification lus sur la
sortie du serveur et suivis (302, cookie de session) ; puis :

1. `POST /api/groups` (Ana, `{"name":"  Famille Martin  ","description":"Les recettes du dimanche"}`) → `201`,
   `{"viewerRole":"owner","id":"9b11bef1-…","name":"Famille Martin","description":"Les recettes du dimanche","members":[{"id":"E1pH…","name":"Ana","role":"owner","joinedAt":"2026-11-14T09:41:28.271Z","isViewer":true}],"invitation":null}`.
2. `GET /api/groups` (Ana) → `200`, `cache-control: no-store`,
   `[{"id":"9b11bef1-…","name":"Famille Martin","memberCount":1,"role":"owner"}]`.
3. `GET /api/groups/9b11bef1-…` (Ana) → `200`, `no-store`, même détail qu’en 1.
4. `GET /api/groups/:id` (Dan) pour le groupe d’Ana, un UUID inconnu et `pas-un-uuid` → trois `404` au corps identique
   `{"type":"about:blank","title":"Ressource introuvable","status":404}`, sans nom de groupe.
5. `GET /api/groups` sans session → `401` `Authentification requise`.
6. Créations 2 à 11 d’Ana : `201` × 9 (le budget `group-create` répond `429` au 6ᵉ envoi de la minute, réessayé après
   attente), 11ᵉ → `409` `{"…","title":"Nombre maximal de groupes atteint","status":409,"code":"GROUP_QUOTA_REACHED"}` ;
   la liste compte 10 groupes.

Console du serveur : aucune ligne `error` / `unhandled` (`grep -ci` → 0). Serveur arrêté (groupe de processus),
`ss -ltnp` : 3001 libre.

**Tranche 2 — PASS** (2026-11-14, API seule, aucune surface front : la capture est la sortie `curl`).

Steps : serveur de vérification hors dépôt (script du bloc-notes de session) sur le port 3001 : PGlite en mémoire migré
`0000 → 0010`, `createDrizzleGroupStore(db, (work) => db.transaction(work))`, authentification sur la même base
(`buildTestApp`), horloge système décalée par un fichier lu à chaque `now()`. Inscriptions d’Ana, Bob, Dan, Cléo et
27 comptes de foule (`POST /api/auth/sign-up/email`, lien de vérification suivi, 302 + cookie) ; puis, `Origin`
autorisée :

1. Ana crée « Famille Martin », `PUT /api/groups/:id/invitation {"durationDays":7}` → `200`, `cache-control: no-store`,
   `{"token":"q39H…Ckc","expiresAt":"2026-11-21T10:16:22.896Z"}` ; `GET /api/groups/:id` (Ana) → `"invitation":
{"expiresAt":"2026-11-21T10:16:22.896Z"}`, sans le jeton.
2. Bob : aperçu → `200` `{"status":"invited","groupName":"Famille Martin","memberCount":1}` ; adhésion → `200`
   `{"groupId":"1ffaf63a-…"}` ; adhésion répétée → `200` même `groupId` ; aperçu → `{"status":"member",…}` ; sa liste
   `[{…,"memberCount":2,"role":"member"}]` ; son détail `viewerRole: "member"`, Ana puis Bob, **sans** champ `invitation`.
3. Bob `PUT …/invitation` → `403` `GROUP_OWNER_ONLY` ; Dan `DELETE …/invitation` → `404` `Ressource introuvable`.
4. Révocation : Ana `DELETE …/invitation` → `204` ; Dan, aperçu et adhésion avec l’ancien jeton → `404`
   `{"type":"about:blank","title":"Ce lien d’invitation n’est plus valide","status":404,"code":"INVITATION_INVALID"}` ;
   détail d’Ana `"invitation":null`.
5. Expiration : nouveau lien d’1 jour ; aperçu de Dan → `200` ; horloge avancée de 86 400 000 ms → aperçu et adhésion
   `404 INVITATION_INVALID` (corps identique), détail d’Ana `"invitation":null`. Jeton inconnu (`Q × 43`) → même `404` ;
   jeton de 5 caractères → `400` ; jeton en chaîne de requête avec corps `{}` → `400`.
6. Plafond de membres : lien de 30 jours, Cléo et 27 comptes rejoignent (28 × `200`), liste d’Ana `memberCount: 30` ;
   Dan → `409` `{"…","title":"Groupe complet","status":409,"code":"GROUP_FULL"}` ; un membre qui rouvre le lien du
   groupe plein → `200` (`groupId`).
7. Quota : Dan crée 9 groupes (`201` × 9), rejoint « Amis du jeudi » (10ᵉ, `200`), puis « Voisins » → `409`
   `GROUP_QUOTA_REACHED` ; sa liste compte 10 groupes.
8. Débit, une IP : 11 aperçus → `200` × 10 puis `429` ; 11 révocations → `204` × 10 puis `429`.

Journal du serveur (342 lignes) : aucune ligne `error` / `unhandled` (`grep -ci` → 0) ; les jetons émis aux étapes 1 et
6 n’apparaissent sur **aucune** ligne (`grep -c` → 0) ; les requêtes d’invitation sont journalisées sans jeton
(`--> POST /api/invitations/accept 200 11ms`). Seul le jeton glissé volontairement dans la chaîne de requête à l’étape 5
y figure (2 lignes `<--` / `-->` du `logger()`, qui journalise l’URL complète) : l’API le refuse (`400`), mais un client
qui l’y mettrait le ferait journaliser — le front ne l’envoie que dans un corps JSON. Serveur arrêté (groupe de
processus), `ss -ltnp` : 3000, 3001, 4200, 4201 libres.

**Tranche 3 — PASS** (2026-11-14, API seule, aucune surface front : la capture est la sortie `curl`).

Steps : serveur de vérification hors dépôt (script du bloc-notes de session, même montage qu’en T2) sur le port 3001 :
PGlite en mémoire migré `0000 → 0010`, `createDrizzleGroupStore(db, (work) => db.transaction(work))`, authentification sur
la même base (`buildTestApp`). Inscriptions d’Ana, Bob, Cléo et Dan (lien de vérification suivi, 302 + cookie) ; puis,
`Origin` autorisée :

1. Ana crée « Famille Martin » et émet un lien de 7 jours ; Bob puis Cléo rejoignent (`200` × 2).
2. Cléo `DELETE /api/groups/:id/membership` → `200` `{"outcome":"left"}` ; son `GET` du groupe → `404` `Ressource
introuvable`, sa liste `[]` ; détail d’Ana : Ana `owner`, Bob `member`, lien **intact** (`"invitation":{"expiresAt":…}`).
3. Cléo rejoint à nouveau ; Ana part → `200` `{"outcome":"left"}` ; détail de Bob : `viewerRole: "owner"`, Bob `owner`
   (date d’arrivée conservée), Cléo `member`, `"invitation":null` ; `GET` d’Ana → `404`.
4. Ancien lien, aperçu et adhésion de Dan → `404` `{"…","title":"Ce lien d’invitation n’est plus valide","status":404,
"code":"INVITATION_INVALID"}`.
5. Retrait : Cléo retire Bob → `403` `GROUP_OWNER_ONLY` ; Dan retire Cléo → `404` `Ressource introuvable` ; Bob se retire →
   `409` `{"…","title":"Le propriétaire ne peut pas se retirer du groupe","status":409,"code":"OWNER_NOT_REMOVABLE"}` ;
   Bob retire Cléo → `204` corps vide ; `GET` de Cléo → `404` ; détail de Bob : lui seul.
6. Dernier membre : Bob émet un lien d’1 jour puis part → `200` `{"outcome":"group-deleted"}` ; `GET` → `404`, liste `[]` ;
   aperçu de Dan avec ce lien → `404 INVITATION_INVALID` ; second départ → `404`.
7. Départ sans session → `401` `Authentification requise`.

Journal du serveur (79 lignes) : aucune ligne `error` / `unhandled` (`grep -ci` → 0), aucun des deux jetons émis
(`grep -c` → 0). Serveur arrêté (groupe de processus), `ss -ltnp` : 3000, 3001, 4200, 4201 sans écouteur.

**Tranche 4 — PASS** (2026-11-14, API seule, aucune surface front : la capture est la sortie `curl`).

Steps : serveur de vérification hors dépôt (script du bloc-notes de session) sur le port 3001 : PGlite en mémoire migré
`0000 → 0010`, stores Drizzle des recettes, favoris, commentaires, votes et groupes
(`createDrizzleGroupStore(db, (work) => db.transaction(work))`), `eraseAccountData` composé de ces stores et branché sur
l’authentification de la même base (`buildTestApp`). Inscriptions d’Ana, Bob, Cleo et Dan (lien de vérification suivi,
302 + cookie) ; puis, `Origin` autorisée :

1. Ana crée « Famille Martin » et émet un lien de 7 jours ; Bob puis Cleo rejoignent.
2. Ana `PATCH /api/groups/:id {"name":"  Famille Martin-Durand  ","description":"   "}` → `200`, détail propriétaire
   `{"viewerRole":"owner",…,"name":"Famille Martin-Durand","description":null,"members":[Ana owner, Bob member, Cleo
member],"invitation":{"expiresAt":"2026-11-21T11:30:22.930Z"}}` ; liste de Bob → `"name":"Famille Martin-Durand",
"memberCount":3,"role":"member"`. Bob → `403 GROUP_OWNER_ONLY` ; Dan → `404 Ressource introuvable` ; `{}` → `400`
   `Rien à modifier.` ; nom sur deux lignes → `400` (`path: name`).
3. Bob `DELETE /api/groups/:id` → `403 GROUP_OWNER_ONLY` ; Ana → `204` corps vide ; `GET` de Bob → `404` ; liste de Cleo
   `[]` ; aperçu de Dan avec l’ancien jeton → `404 INVITATION_INVALID` ; second `DELETE` d’Ana → `404`.
4. Ana crée « Cousins » (lien, Bob puis Cleo rejoignent) et « Carnet d’Ana » (seule, lien), puis
   `POST /api/auth/delete-user {"password":…}` → `200` `{"success":true}` ; sa session → `401` ; liste de Bob
   `[{"name":"Cousins","memberCount":2,"role":"owner"}]` ; détail de Cleo : Bob `owner`, Cleo `member`, **sans** champ
   `invitation` ; aperçu de Dan avec le lien du groupe solitaire → `404 INVITATION_INVALID` (groupe supprimé).
5. `PATCH` et `DELETE` sans session → `401` × 2.

Journal du serveur (79 lignes) : aucune ligne `error` / `unhandled` (`grep -ci` → 0), aucun des trois jetons émis
(`grep -c` → 0). Serveur arrêté (groupe de processus), `ss -ltnp` : 3000, 3001, 4200, 4201 sans écouteur.

### Tranche 5 — PASS (angular-expert, 2026-11-14 ; reporté par la session principale)

Build de production servi en statique sur 4201 (repli SPA, `/api` relayé), API sur 3001 (PGlite en mémoire migré, stores
Drizzle, `DATABASE_URL` retirée, aucune base distante) ; comptes Ana et Dan inscrits et vérifiés.

1. Visiteur sur `/` : seuls les chunks initiaux ; le chunk `groups-routes` n’est pas chargé.
2. Visiteur sur `/groupes` → `/connexion?returnUrl=%2Fgroupes` ; après connexion d’Ana, retour sur `/groupes`, focus sur le
   `h1` « Mes groupes », statut « Vous ne faites partie d’aucun groupe. » et aide pour rejoindre.
3. Création : envoi vide → « Saisissez le nom du groupe. », `aria-invalid`, focus sur « Nom » ; « Famille Martin » (rogné)
   → `/groupes/<id>`, toast « Groupe « Famille Martin » créé. », page provisoire de la tranche 6.
4. Après 9 créations par l’API : statut « 10 groupes », 10 cartes, la plus récente en premier ; 1280 px sans défilement
   horizontal.
5. 375 px : 11ᵉ création → 409, dialogue fermé, toast « Vous faites déjà partie de 10 groupes. », focus rendu à « Créer un
   groupe » ; Échap ferme le dialogue et rend le focus ; pas de défilement horizontal.
6. Compte : 5ᵉ rubrique « Mes groupes » (`/groupes`, icône `users-three`).

Console : seules les lignes réseau attendues (2 × 429, 1 × 409). Journal de l’API : 0 erreur. Bundle initial 669,23 kB
(+0,33 kB) ; chunk lazy `groups-routes` 12,63 kB. Un visiteur qui ouvre **directement** `/groupes` télécharge ce chunk
avant la redirection (`canActivate` charge les enfants avant la garde) : dette notée. Serveurs arrêtés, `ss -ltnp` : 3000,
3001, 4200, 4201 sans écouteur.

### Tranche 6 — PASS (angular-expert, 2026-11-14)

Build de production (`pnpm run build`) servi en statique sur 4201 (repli SPA, `/api` relayé), API sur 3001 (script du
bloc-notes de session : PGlite en mémoire migré `0000 → 0010`, stores Drizzle, groupes par
`createDrizzleGroupStore(db, (work) => db.transaction(work))`, authentification sur la même base, `DATABASE_URL` retirée,
aucune base distante). Ana, Bob, Cléo, Dan inscrits et vérifiés ; Ana crée « Famille Martin » (lien, Bob puis Cléo
rejoignent) et « Carnet d’Ana » (seule). Navigateur intégré, 1280 px puis 375 px.

1. Vue propriétaire (Ana) : seul `h1` « Famille Martin », focalisé à l’arrivée ; description ; `h2` « Membres (3 sur 30) » ;
   lignes Ana « (vous) » Propriétaire, Bob, Cléo, « Membre depuis le 14 novembre 2026 » ; « Retirer » sur Bob et Cléo
   seulement ; « Quitter le groupe ».
2. Retrait sur 404 : Bob quitte par l’API derrière la page ; Ana « Retirer » Bob → `alertdialog` « Retirer Bob Martin du
   groupe ? » / « Cette personne n’aura plus accès au groupe. » → `DELETE …/members/…` 404 puis `GET` du groupe 200 ;
   on reste sur la page, toast « Information : Cette personne ne fait plus partie du groupe. », « Membres (2 sur 30) »
   focalisé, Bob absent.
3. Retrait réussi (Bob et Cléo de retour par un nouveau lien) : « Retirer » Cléo → `204` puis relecture ; toast « Succès :
   Cléo Durand a été retiré du groupe. », focus sur « Membres (2 sur 30) », Cléo absente.
4. Départ de la propriétaire avec succession (Cléo de retour) : confirmation « Quitter « Famille Martin » ? » / « La propriété
   passera à Bob Martin. » → `/groupes`, focus sur `h1` « Mes groupes », toast « Succès : Vous avez quitté « Famille
   Martin ». », la liste ne montre plus que « Carnet d’Ana ».
5. Dernière membre : « Carnet d’Ana » → « Vous êtes le dernier membre : le groupe sera supprimé. » → `/groupes`, toast
   « Succès : « Carnet d’Ana » a été supprimé : vous en étiez le dernier membre. », état vide.
6. Groupe introuvable : Ana (plus membre) ouvre « Famille Martin » → seul `h1` « Groupe introuvable », focalisé, lien « Mes
   groupes », aucun bouton, aucun toast, identifiant absent de `main`.
7. 375 px, vue membre (Cléo) : Bob désormais Propriétaire (succession confirmée), Cléo « (vous) » Membre, un seul bouton
   « Quitter le groupe », aucun « Retirer », `scrollWidth` = 375 (pas de défilement horizontal) ; confirmation « Vous n’y
   aurez plus accès. » ; Échap → aucune requête, focus rendu à « Quitter le groupe » ; « Quitter » → `/groupes`, toast
   « Succès : Vous avez quitté « Famille Martin ». », focus sur « Mes groupes ».

Console : deux lignes réseau attendues seulement (`404` du retrait de l’étape 2 et de la lecture de l’étape 6), aucune
autre erreur. Journal de l’API (172 lignes) : 0 ligne `error` / `unhandled`. Captures prises au navigateur intégré (vue
propriétaire, confirmation de retrait, toast d’information, introuvable, vue membre et confirmation à 375 px, toast de
départ). Bundle initial 669,49 kB (+0,26 kB, uniquement `styles.css` : nouvelles utilitaires Tailwind ; fichiers JS
initiaux identiques octet pour octet à HEAD) ; chunk lazy `groups-routes` 21,29 kB (+8,66 kB). Serveurs arrêtés (groupe
de processus), `ss -ltnp` : 3000, 3001, 4200, 4201 sans écouteur.

### Tranche 7 — PASS (angular-expert, 2026-11-14)

Build de production (`pnpm run build`, 0 avertissement) servi en statique sur 4201 (repli SPA, `/api` relayé), API sur 3001
(script du bloc-notes de session, même montage qu’en T6 : PGlite en mémoire migré `0000 → 0010`, stores Drizzle, groupes par
`createDrizzleGroupStore(db, (work) => db.transaction(work))`, `DATABASE_URL` retirée, aucune base distante). Ana et Bob
inscrits et vérifiés ; par l’API, Ana crée « Famille Martin », Bob rejoint par un lien d’1 jour, puis Ana révoque ce lien.
Navigateur intégré, Ana connectée, 800 px puis 375 px.

1. Panneau sans lien : `h2` « Inviter », « Durée du lien » 1 / 7 / 30 jours (7 coché), seul bouton « Créer le lien ».
2. Créer le lien → `PUT …/invitation` 200 ; champ `readonly` « Lien d’invitation » valant
   `http://localhost:4201/invitation#<jeton>`, « Un lien est actif jusqu’au 21 novembre 2026. », « Ce lien ne sera plus
   affiché après avoir quitté la page. », « Copier le lien », toast « Succès : Lien d’invitation créé. » ; `location.href`
   inchangé (`/groupes/<id>`), `history.state` = `{"navigationId":1}` (sans jeton).
3. Copier : le presse-papiers du navigateur intégré refuse l’écriture (`NotAllowedError: Write permission denied`, constaté
   par un appel direct) → repli observé tel quel : champ focalisé, sélection `[0, 76]` (lien entier), `aria-describedby` →
   « Copie impossible : le lien est sélectionné, copiez-le avec Ctrl+C ou un appui long. », aucun toast de copie. Branche de
   succès : `writeText` remplacé dans la page par une fonction qui résout (doublure de la console, le navigateur intégré
   n’accorde pas la permission) → toast « Succès : Lien copié. », lien reçu identique, message de repli retiré.
4. Rechargement de la page : aucun champ de lien, jeton absent du DOM (`innerHTML`), seule « Un lien est actif jusqu’au
   21 novembre 2026. » reste ; boutons « Créer un nouveau lien », « Révoquer le lien ».
5. Remplacer : « 30 jours » puis « Créer un nouveau lien » → `alertdialog` « Remplacer le lien d’invitation ? » / « Le lien
   actuel cessera de fonctionner. » → « Remplacer le lien » → `PUT` 200, nouveau lien affiché, « … jusqu’au 14 décembre 2026. », toast « Lien d’invitation créé. ».
6. Révoquer : `alertdialog` « Révoquer le lien d’invitation ? » → « Révoquer » → `DELETE …/invitation` 204 ; champ et
   mention retirés, seul « Créer le lien », focus sur `h2` « Inviter », toast « Succès : Lien révoqué. ».
7. Modifier : dialogue « Modifier le groupe » pré-rempli (« Famille Martin » `14/60`, « Les recettes du dimanche » `24/280`),
   focus sur « Nom », boutons « Enregistrer » / « Annuler » ; `  Famille Martin-Durand  ` → `PATCH` 200, dialogue fermé,
   `h1` « Famille Martin-Durand », toast « Succès : Groupe modifié. », focus rendu à « Modifier ».
8. 375 px : création d’un lien, refus puis succès de copie (le message de repli disparaît à la copie réussie),
   `scrollWidth` = 375 (pas de défilement horizontal) ; « Supprimer le groupe » → `alertdialog` « Supprimer « Famille
   Martin-Durand » ? » / « Ses membres en perdront l’accès. Cette action est définitive. » → « Supprimer » → `DELETE
/api/groups/<id>` 204, `/groupes`, focus sur « Mes groupes », statut « Vous ne faites partie d’aucun groupe. », toast
   « Succès : Groupe supprimé. », aucun `/invitation#` dans le DOM, `scrollWidth` = 375.

Console : seules deux lignes `404` réseau, issues de la vérification de T6 dans le même onglet (les requêtes de cette tranche
répondent toutes 2xx : `PUT` × 3, `DELETE …/invitation`, `PATCH`, `DELETE` du groupe). Journal de l’API (82 lignes) : 0 ligne
`error` / `unhandled` ; les deux jetons émis dans la page aux étapes 2 et 5 n’apparaissent sur aucune ligne (`grep -c` → 0),
les requêtes d’invitation sont journalisées sans jeton. Captures prises au navigateur intégré (lien émis, repli de copie,
confirmation de remplacement, révocation, dialogue de modification, 375 px avec lien, confirmation de suppression, « Mes
groupes » après suppression). Bundle initial 669,49 kB (±0,00 kB ; `main` identique à T6 hors noms de chunks, `styles.css`
de même hachage) ; chunk lazy `groups-routes` 30,50 kB (+9,21 kB). Serveurs arrêtés (groupe de processus), `ss -ltnp` :
3000, 3001, 4200, 4201 sans écouteur.

### Tranche 8 — PASS (angular-expert, 2026-11-14 ; test recalibré par qa ensuite)

Build de production (`pnpm run build`, 0 avertissement) servi en statique sur 4201 (repli SPA, `/api` relayé), API sur 3001
(script du bloc-notes de session, même montage qu’en T6/T7 : PGlite en mémoire migré `0000 → 0010`, stores Drizzle, groupes
par `createDrizzleGroupStore(db, (work) => db.transaction(work))`, `DATABASE_URL` retirée, aucune base distante). Ana et Bob
inscrits et vérifiés ; par l’API, Ana crée « Famille Martin » et émet un lien de 7 jours. Navigateur intégré, axe-core 4.14
injecté dans la page (WCAG 2.2 AA, **contraste compris**).

1. Visiteur sur `/` : chunks chargés = les 8 fichiers initiaux seulement ; ni `groups-routes`, ni `invitation-page`, ni le
   chunk partagé des groupes.
2. Visiteur ouvre `/invitation#<jeton>` → `/connexion?returnUrl=%2Finvitation`, `h1` « Connexion » ; adresse et
   `history.state` (`{"navigationId":3}`) sans jeton ; `recetteflix_pending_invitation_v1` = `{ token, savedAt }`.
3. Connexion de Bob → retour sur `/invitation`, `h1` « Invitation » focalisé, `h2` « Rejoindre « Famille Martin » ? »,
   « 1 membre », « Rejoindre le groupe » / « Plus tard » ; axe : 0 violation, pas de défilement horizontal.
4. Clavier : Tab depuis le titre → « Rejoindre le groupe », Entrée → `POST /api/invitations/accept` 200 →
   `/groupes/<id>`, focus sur `h1` « Famille Martin », « Membres (2 sur 30) », toast « Vous avez rejoint « Famille
   Martin ». », clé effacée ; axe : 0 violation. Réseau : `POST …/preview` et `POST …/accept` seuls, sans chaîne de
   requête. Les 4 entrées d’historique parcourues (retour puis avance) : aucune ne porte le jeton.
5. Bob rouvre le même lien → « Vous faites déjà partie de « Famille Martin ». », lien « Voir le groupe »
   (`/groupes/<id>`), aucun bouton, clé effacée ; axe : 0 violation.
6. Lien inconnu (`Q × 43`) ouvert **sur la page déjà affichée** (navigation de fragment dans le même document) → adresse
   nettoyée, « Ce lien d’invitation n’est plus valide. Demandez-en un nouveau. » focalisé, aucun bouton, aucun nom de
   groupe ; axe : 0 violation. Défaut trouvé ici puis corrigé : avant correction, la page réutilisée par le routeur
   ignorait le nouveau fragment (jeton laissé dans l’adresse, ancien aperçu affiché) ; la facade écoute désormais les
   fragments suivants.
7. 375 px : Bob (10 groupes, 9 créés par l’API) ouvre le lien d’Ana pour « Voisins » → aperçu, `scrollWidth` = 375, axe :
   0 violation ; « Rejoindre le groupe » → 409 → « Vous faites déjà partie de 10 groupes. » dans la page, focalisé, plus
   de « Rejoindre le groupe », jeton gardé. Groupe plein non joué au navigateur (même branche `refused`, couverte par la
   suite).
8. `/groupes` et `/groupes/<id>` à 375 et 1280 px, `/invitation` à 1280 px : axe 0 violation, aucun défilement horizontal.
   Clavier à 1280 px : Tab, Tab → « Plus tard » (contour visible), Entrée → `/groupes`, `h1` « Mes groupes », clé effacée.
9. `/compte/securite` : « Vos groupes passent à leur membre le plus ancien. » entre la phrase d’effacement et « Cette
   action est définitive… ».

Console : deux lignes réseau attendues seulement (404 de l’aperçu du lien inconnu, 409 du quota). Journal de l’API
(142 lignes) : 0 ligne `error` / `unhandled` ; aucun des trois jetons sur aucune ligne de l’API ni du serveur statique
(`grep -c` → 0) ; les requêtes d’invitation y figurent sans jeton. Captures au navigateur intégré (aperçu après connexion,
page du groupe et toast, lien invalide, refus à 375 px, focus sur « Plus tard »). Bundle initial 669,63 kB (+0,14 kB :
entrée de route dans `main` +0,10 kB, opérateur `skip` de RxJS dans le chunk partagé +0,04 kB ; `styles.css` identique) ;
lazy : `invitation-page` 6,6 kB, chunk partagé des groupes (gateway, notices, `group-card`) 4,9 kB, `groups-routes`
26,7 kB (30,5 kB avant, le partagé en sort). Serveurs arrêtés (groupe de processus), `ss -ltnp` : 3000, 3001, 4200, 4201
sans écouteur.

**Test RED recalibré par `qa` après ce Verify** : trois tests de `invitation-page.spec.ts` lisaient `window.location` /
`window.history`, que le routeur sous `TestBed` (`ɵprovideFakePlatformNavigation()`) ne modifie jamais. Ils lisent
désormais `Location.path(true)`, `Location.getState()` et `PlatformNavigation.entries()`, valeurs attendues inchangées,
discriminance prouvée par mutation (cf. bloc « RED (qa) » de la Tranche 8). Un test de régression couvre le nouveau lien
ouvert sur la page déjà affichée. Suite front : 2379 / 2379.

## Journal des tranches

- **Tranche 1 — créer un groupe et lister « Mes groupes » (serveur)** : GREEN 1896 passed / 1896 total (serveur), 2143 passed / 2143 total (front) · refactor : symboles sans consommateur hors de leur fichier rendus privés (`CreationOutcome`, `CreationDecision`, `GroupMemberSchema`, type `GroupSummary` retiré), tests inchangés
- **Tranche 2 — inviter et rejoindre par lien (serveur)** : GREEN 1981 passed / 1981 total (serveur), 2143 passed / 2143 total (front) · refactor : verrou de quota et verrou du groupe du store Drizzle extraits en `lockQuotaOf` / `lockGroup` (création, émission, révocation, adhésion), écriture d’adhésion mémoire extraite en `addMembership` (création, adhésion), problème `GROUP_QUOTA_REACHED` partagé par création et adhésion ; tests inchangés
- **Tranche 3 — quitter, retirer, transmettre la propriété (serveur)** : GREEN 2038 passed / 2038 total (serveur), 2143 passed / 2143 total (front) · assertion `Retry-After` de `membership-routes.spec.ts` corrigée de `'60'` en `'30'` par la session principale (fenêtre fixe à la minute, `NOW` à :30, comme les deux autres specs de groupes) · refactor : condition d’adhésion du store Drizzle extraite en `membershipOf` (départ, transfert, retrait, et `lockGroupForRoleOf`), membres mémoire triés par `seq` dans `membersOf` (détail, départ, retrait), retrait du lien mémoire partagé en `dropInvitationOf` (révocation, transfert, suppression) ; tests inchangés
- **Tranche 4 — modifier, supprimer un groupe, effacement du compte (serveur)** : GREEN 2089 passed / 2089 total (serveur), 2143 passed / 2143 total (front) · refactor : lecture du détail du store Drizzle extraite en `detailFor(executor, …)` (consultation sur `db`, modification relue dans `tx`), départ Drizzle sorti en `leave` local (route de départ et `leaveAll`), suppression d’un groupe mémoire partagée en `dropGroup` (dernier départ, suppression), refus du propriétaire mémoire en `ownerActionOn` (modification, suppression) ; tests inchangés
- **Tranche 5 — « Mes groupes » et création (front)** : GREEN 2201 passed / 2201 total (front), 1626 passed + 405 ignorés / 2031 (serveur, `test:server:quick`) · bundle initial 669,23 kB (+0,33 kB : entrée de route et hachage du sprite ; code des groupes dans le chunk lazy `groups-routes`, 12,63 kB) · refactor : erreur affichée et `aria-describedby` des champs du dialogue extraits en `shownError` / `describedBy` (nom, description) ; tests inchangés
- **Tranche 6 — consulter, quitter et retirer (front)** : GREEN 2261 passed / 2261 total (front), 1626 passed + 405 ignorés / 2031 (serveur, `test:server:quick`) · bundle initial 669,49 kB (+0,26 kB, `styles.css` seul) ; chunk lazy `groups-routes` 21,29 kB · refactor : classes du titre et des boutons secondaires des trois états de la page (introuvable, erreur, groupe) factorisées en `TITLE_CLASS` / `SECONDARY_CLASS`, paragraphe hors spécification retiré de « Groupe introuvable » ; tests inchangés
- **Tranche 7 — inviter, modifier et supprimer (front)** : GREEN 2317 passed / 2317 total (front), 1626 passed + 405 ignorés / 2031 (serveur, `test:server:quick`) · bundle initial 669,49 kB (±0,00 kB) ; chunk lazy `groups-routes` 30,50 kB · refactor : traitement d’échec commun de la facade extrait en `fail` (départ, modification, suppression, émission, révocation), classe des boutons secondaires partagée en `SECONDARY_BUTTON_CLASS` (`group-actions`, `group-members`, `invitation-panel`, `group-page`) ; tests inchangés · hors test, constaté au verify : le message de repli de copie est retiré quand une nouvelle copie est demandée (`InvitationPanel.copy`), sans test dédié (à couvrir par `qa`)
- **Tranche 8 — rejoindre par lien (front) et finitions** : GREEN 2377 passed / 2378 total (front ; 1 échec = test RED défectueux, cf. `## Verify` T8), 1626 passed + 405 ignorés / 2031 (serveur, `test:server:quick`) · bundle initial 669,63 kB (+0,14 kB) ; chunks lazy `invitation-page` 6,6 kB et partagé des groupes 4,9 kB · refactor : chemin d’un groupe et libellé « n membres » extraits de `toGroupCard` en `groupLink` / `membersLabel` (carte, aperçu, adhésion, déjà membre), texte `INVITATION_INVALID` partagé par `groupFailureNotice` et l’état `invalid` (`GROUP_NOTICES.invitationInvalid`), lien et libellé calculés dans la facade (page sans dérivation), `[routerLink]` en tableau remplacé par une chaîne (évite `ɵɵpureFunction1` dans le chunk initial partagé) ; tests inchangés · hors test, constaté au verify : nouveau lien ouvert sur `/invitation` déjà affichée (fragment seul) traité par la facade, sans test dédié (à couvrir par `qa`)

## Review code

**Verdict** : APPROVED (revue complète de `main...815c4ba`, 11 commits, 81 fichiers). La fusion reste soumise aux conditions d'exploitation listées dans « Risque résiduel ».
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Toutes les commandes sont en `pnpm run`, le 2026-11-14 à partir de 15:46 :

- `icons:check` : exit 0 ;
- `format:check` : exit 0 ;
- `typecheck` : exit 0. C'est la source de vérité : `tsconfig.app`, `spec` (specs incluses) et `server` ;
- `lint` : exit 0, aucune sortie ;
- `test:server` : exit 0, 73 fichiers, 2089 / 2089, PGlite inclus ;
- `test` : exit 0, 102 fichiers, 2379 / 2379 ;
- `build` : exit 0, bundle initial 669,63 kB. En lazy : `groups-routes` 26,69 kB et `invitation-page` 6,79 kB ;
- `check:vercel-function` : exit 0, bundle ESM chargé, `/api/health` → 200.

Le diff ne touche aucun système de cache des gates : aucune invalidation n'était requise.
**Checks mécaniques** : `aak-checks.sh --diff main...HEAD --zoneless --immutability --archaeology '<motif du profil>' --page-suffix '-page.ts'`. Résumé : « 7 hit(s) — securite immutabilite presenter irreversible ». Tri :

- `securite` : `server/app.ts:164`, `console.log(line)`. C'est le puits du `logger()` Hono, justifié par `guardrail-allow`. La sortie est identique au défaut, et la résolution à chaque ligne permet l'espion des tests « jeton jamais journalisé ». Hit levé.
- `immutabilite` × 4 : chaque `.sort` porte sur un tableau neuf (`filter(...)`, `[...x]`, `Object.keys`, `map`). Les deux hits du harnais sont hors diff. Aucune mutation partagée ; faux positifs.
- `presenter` : `account-page.ts` (advisory). Hit préexistant ; le diff n'ajoute qu'une rubrique.
- `irreversible` : `pending-invitation.storage.ts:56`, `removeItem` de la clé éphémère propre à la feature. Rien à restaurer.
- `archeologie`, `effect-nu`, `export-default`, `zoneless-helpers`, `tests-interdits`, `alias-nu`, `altitude` : aucun hit.

**Warnings de gate** : aucun. Les sorties test, test:server et build ne contiennent aucune ligne `warn`. Le build n'émet aucun avertissement de budget (669,63 kB pour un seuil de 750 kB).
**Rendu compilé** : ✅. Aucun composant à sélecteur attribut n'est ajouté. Les pages sont en chunks lazy, et le bundle initial ne prend que +0,73 kB depuis la base (668,90 kB), soit l'entrée de route et le hachage du sprite.
**Preuve de verify runtime** : ✅. La section `## Verify` porte T1 à T8, toutes PASS : steps, captures du navigateur intégré, console et journal API statués, axe à 0 violation, 375 et 1280 px. Elle est cohérente avec HEAD : après le Verify de T8, seuls des tests et la régression du fragment, couverte, ont bougé.
**Score de mutation** : N/A (profil sans outil — « Commande de mutation : <à câbler> », étape sautée)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅

Constats, par point du brief :

1. **Jeton d'invitation** : conforme.
   - Le jeton est tiré par `randomBytes(32)` en base64url ; seule l'empreinte SHA-256 (43 caractères, index unique, `CHECK`) est écrite. La recherche se fait par égalité sur l'empreinte.
   - Le jeton n'apparaît que dans la réponse du `PUT` et dans les corps des deux `POST`. Le front l'envoie en corps JSON seulement, retire le fragment, et ne le met ni dans `returnUrl` ni dans l'historique (preuves `PlatformNavigation.entries()`, `HttpBackend` espionné, Verify T8).
   - `localStorage` est borné à une heure : stricte, une date future est rejetée, la valeur est validée par Zod et effacée si elle est corrompue.
   - La même 404 `INVITATION_INVALID` répond pour un lien inconnu, expiré ou révoqué. Le lien est supprimé au transfert de propriété.
   - **`logger()` et chaîne de requête** : vérifié dans `node_modules/hono/dist/middleware/logger/index.js` (`url.slice(...)`), le journal écrit l'URL complète, query comprise. C'est **acceptable** : aucune route ne lit le jeton en query (400), le front ne l'y met jamais, et un client qui l'y glisse divulgue son propre secret. Vercel journalise de toute façon les chaînes de requête. Durcissement possible, non bloquant : journaliser `c.req.path` sans query dans le puits du logger.
2. **Autorisation et fuites** : conforme.
   - Une 404 unique (`notFound`) répond pour un non-membre, un groupe inconnu, un id non UUID ou une cible non membre. Les tests comparent les corps octet pour octet, avec témoin positif.
   - Le 403 `GROUP_OWNER_ONLY` n'est rendu qu'à un membre.
   - Chaque écriture relit le rôle sous `FOR UPDATE` ; chaque lecture passe par la jointure d'adhésion.
   - Le budget précède `signedIn` : 5/min pour la création, 10/min pour l'invitation, 10/min partagés par l'aperçu et l'adhésion, `write` pour le reste. Les 429 sont testés.
   - L'exhaustivité des `switch` est garantie par `noImplicitReturns`, équivalent du `assertNever` prévu au plan.
3. **Concurrence et transactions** : conforme.
   - `neonTransactions` ouvre un `Pool` par appel et le ferme par `pool.end()` en `finally`, donc sans fuite de connexion. Un écouteur `error` journalise le message seul.
   - Le WebSocket global est résolu par `@neondatabase/serverless@1.2.0` (`new WebSocket(l)`, vérifié). Il existe sur Node 22 et 24 (`engines`, cible `node24`).
   - L'ordre des verrous est fixe : quota consultatif, puis `FOR UPDATE` du groupe (`join`). `create` ne prend que le quota, les autres écritures que le groupe, et aucune transaction ne verrouille deux groupes : pas de cycle, donc pas d'interblocage.
   - La relecture du lien et des comptes se fait après le verrou, avec des instantanés neufs en `READ COMMITTED`. Les plafonds 30 et 10 sont relus sous verrou.
   - Succession : `DELETE` du partant, puis promotion du plus petit `seq`, puis suppression du lien ; l'index partiel est respecté à chaque instruction.
   - Mineur, non bloquant : si `pool.end()` levait, son erreur masquerait celle de la transaction.
4. **Suppression de compte** : conforme.
   - `groups.leaveAll` est la première étape métier après les photos, dans `eraseAccountData`, donc pour l'utilisateur comme pour l'admin, et avant la cascade `users`.
   - L'étape est idempotente, avec une transaction par groupe, et la relance a été testée après échec de la 2ᵉ.
   - Fenêtre résiduelle (cf. « Risque résiduel ») : l'ADR-0018 ne couvre que le contournement d'`eraseAccountData`, pas la course de session décrite plus bas.
5. **Migration 0010** : purement additive. Elle crée trois `CREATE TABLE`, trois clés étrangères `CASCADE`, une PK composite, l'identité `seq`, deux index uniques dont le partiel, un index simple et quatre `CHECK`. Aucun `ALTER` ni `DROP` sur l'existant, donc compatible en avant avec le code en production, qui ignore ces tables.
6. **Front** : conforme.
   - Chunks lazy (`loadChildren` / `loadComponent`) ; route par défaut inchangée.
   - `returnUrl` passe par `requireSession` et `safeReturnUrl`, déjà en place ; il vaut `/invitation` sans jeton.
   - `domain/` n'importe ni `@angular/*` ni `core/http` (imports relus).
   - Aucun `changeDetection`, `NgModule` ou `@Service`. Les formulaires sont en Signal Forms : `[formRoot]`, `validateStandardSchema`, sans collision d'attributs (le `[value]` des radios est la valeur d'option).
   - Facades instance-scopées, exposées en `asReadonly` ou `computed`. Le seul `subscribe` (fragments) est fermé par `takeUntilDestroyed`.
   - Copie : `navigator.clipboard`, avec repli par sélection, `aria-describedby` et message ; régression couverte.
   - a11y : axe sur toutes les vues, focus testé.
7. **Corrections hors plan** : justifiées et testées.
   - Le puits du `logger` : la sortie est inchangée et les tests d'absence de jeton le captent.
   - `Retry-After` 30 s : il s'agit d'une erreur de calcul du test. Fenêtre fixe à la minute et `NOW` à :30, comme les deux autres specs.
   - La régression de copie : RED tracé.
   - La régression du fragment sur la page réutilisée : RED tracé. Le recalibrage `window.history` → `PlatformNavigation` est prouvé discriminant par mutation.

**Tests notables** (§ 4bis) :

- ✨ `server/groups/invitation-routes.spec.ts` — `console.*` espionnés pendant émission, aperçu, adhésion et refus, avec témoin que le journal de requêtes est bien capté. Le test épingle un invariant de sécurité, pas une implémentation.
- ✨ `server/group-store.spec.ts` — le contrat mémoire + PGlite prouve l'atomicité par un `Transact` qui refuse ou annule. C'est la seule preuve possible en CI de « aucune écriture hors transaction ».
- ⚠️ La concurrence (`Promise.all`) ne prouve que la sérialisation sous PGlite mono-connexion, pas l'entrelacement. L'essai sur une branche Neon reste la seule preuve réelle (cf. conditions).

**Risque résiduel** (§ 8) :

- Réversibilité : code `continu` (rollback Vercel), migration `irréversible` en production. Monitoring : Vercel Observability (« à mettre en place »). Une 500 du chemin WebSocket ne serait donc vue que par un utilisateur ou par les journaux.
- **Conditions avant fusion** (étape d'exploitation, hors agents, accord de l'utilisateur), non faites à ce jour :
  1. purger les branches `preview/*` des PR fusionnées ;
  2. répéter `0010` sur une branche Neon jetable ;
  3. essayer le chemin WebSocket sur la prévisualisation Vercel (création, adhésion, deux adhésions simultanées au 30ᵉ membre) ;
  4. appliquer `0010` en production **avant** la fusion.
- ⚠️ `server/db/migrations/0010_groups.sql` : trois tables créées en production. Un revert du code les laisse en place, sans effet ; les retirer exige une migration destructive.
- ⚠️ **Fenêtre de suppression de compte** : entre `leaveAll` et la suppression de la ligne `users`, une requête concurrente de la même session peut agir.
  - Une **création** de groupe laisserait, après la cascade, une ligne `groups` sans membre : invisible et jamais purgée.
  - Une **adhésion** suivie d'un départ du propriétaire pourrait faire hériter la propriété au compte en cours d'effacement, puis laisser un groupe **sans propriétaire** après la cascade.

  La course est très étroite et sans fuite de données. À consigner dans l'ADR-0018 ou à traiter dans une spec ultérieure, par exemple en purgeant les groupes sans membre et en exigeant un propriétaire à la lecture.

- Mineur : `GroupFacade.issuedLink` n'est pas indexé par groupe. Si le routeur réutilisait `GroupPage` de `/groupes/A` vers `/groupes/B`, le lien émis pour A resterait affiché. Aucun chemin de l'interface ne fait aujourd'hui cette navigation directe.
- Non couvert par les gates : l'entrelacement réel des verrous sur Neon et le chemin WebSocket en production (cf. conditions).
- Dettes connues, acceptées par le brief :
  - un visiteur qui ouvre directement `/groupes` télécharge le chunk avant la redirection (`canActivate`) ;
  - la saisie est perdue si la création échoue autrement qu'en 409 ;
  - `aak-spec-lint.sh` est instable (vendoré, hors CI).
