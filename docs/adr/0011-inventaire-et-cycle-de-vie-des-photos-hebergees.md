# ADR-0011 — Inventaire des photos hébergées (table `uploads`) et cycle de vie

- Statut : proposé (spec 008)
- Date : 2026-11-09

## Context

CA2 exige de prouver qu'un objet envoyé appartient à l'utilisateur qui l'associe ; CA3/CA4/CA5
exigent de supprimer les objets R2 quand une recette, un avatar ou un compte disparaît ; la clé
d'objet ne doit contenir aucune donnée personnelle (CA7). Décision 3 : `imageUrl` reste une URL
(photo hébergée ou URL externe) et les recettes existantes ne changent pas. L'avatar vit dans
`users.image` (Better Auth), que Google renseigne déjà à l'inscription (`image: user.picture`,
vérifié dans `@better-auth/core` 1.7.18) et que `/update-user` refuse côté client
(`UpdateUserSchema` strict). La base est atteinte par le driver `neon-http` : pas de transaction
interactive (ADR-0009).

## Decision

1. **Table `uploads`** (migration additive `0006`), inventaire de tout objet R2 créé pour un
   membre : `id` (uuid, seule partie variable des clés), `owner_id` (FK `users`, `ON DELETE
CASCADE`), `purpose` (`recipe` | `avatar`), `content_type` (`image/webp` | `image/jpeg`),
   `byte_size`, `status` (`pending` | `attached`), `created_at`, `expires_at`, `attached_at`.
   Clés dérivées, jamais stockées ni choisies par le client : `tmp/<id>` puis
   `<purpose>s/<id>.<webp|jpg>`.
2. **Association = réclamation atomique** : `UPDATE … SET status='attached' WHERE id=$1 AND
owner_id=$2 AND purpose=$3 AND status='pending' AND expires_at > $now RETURNING …` ; une
   seule requête, donc sûre sans transaction et contre deux associations concurrentes.
3. **Photo hébergée ⇔ URL commençant par `S3_PUBLIC_BASE_URL/`**, classée par une fonction pure
   (`classifyImageUrl`) ; toute autre URL est externe et suit le comportement actuel. Une URL
   hébergée dans `imageUrl` n'est acceptée que si elle est **inchangée** par rapport à la recette
   stockée, ou si elle désigne un envoi `pending` **du membre** pour l'usage `recipe` ; sinon 422.
   `bannerUrl` n'est pas concernée (jamais supprimée par l'application).
4. **Avatar** : `PUT /api/me/avatar { uploadId }` / `DELETE /api/me/avatar`, qui écrivent
   `users.image` par `auth.api.updateUser({ headers, body: { image } })` (API publique Better
   Auth, liée à la session, `image` nullable) via un nouveau port `AuthService.setImage`.
   `/update-user` reste strict. Une image non hébergée (photo Google) est affichée telle quelle,
   et retirée sans suppression R2.
5. **Suppression** : après une écriture réussie qui remplace ou retire une photo hébergée, l'objet
   définitif et sa ligne sont supprimés. Un échec de cette suppression **ne change pas** la
   réponse (l'écriture a eu lieu) : il est signalé sur `console.error` avec la seule clé d'objet,
   et la ligne reste dans l'inventaire, donc effacée au plus tard avec le compte.
   Si l'écriture de la recette échoue **après** l'association, l'objet copié et sa ligne sont
   supprimés (compensation) puis l'erreur est relancée.
6. **Effacement du compte** : `eraseAccountData` reçoit le port photos ; il supprime, **avant**
   recettes et favoris, tous les objets inventoriés du membre (`tmp/` des envois en attente et
   clés définitives), puis leurs lignes. Une panne R2 fait échouer la suppression du compte
   (5xx) : l'utilisateur relance, chaque étape étant idempotente (`DeleteObject` d'une clé absente
   réussit). Des photos personnelles ne doivent pas survivre au compte.
7. **Envois abandonnés** : objets `tmp/` supprimés par le cycle de vie R2 (ADR-0010) ; lignes
   `pending` expirées purgées par une requête SQL unique et bornée, exécutée à chaque demande
   d'autorisation. Ni cron Vercel ni appel R2 dans cette purge.

## Consequences

- Une seule source pour « quels objets appartiennent à ce membre » : effacement du compte sans
  parcourir recettes ni profil.
- Contrat `imageUrl` inchangé (`z.url`), aucune migration des recettes, aucun changement front
  pour l'affichage.
- Changer `S3_PUBLIC_BASE_URL` après coup fait passer les anciennes photos pour externes : elles
  ne seraient plus supprimées avec leur recette (elles le restent avec le compte, via
  l'inventaire). Le domaine public est donc à considérer comme définitif.
- Résidu accepté : objet définitif dont la suppression a échoué (décision 5), rattrapé à
  l'effacement du compte.
- Port `UploadStore` avec implémentations mémoire et Drizzle, soumis à une suite de contrat
  partagée (mémoire + PGlite), comme les autres stores.

## Alternatives considered

- **Ticket sans état signé par HMAC** (pas de table) : prouve l'appartenance au moment de
  l'association mais ne fournit aucun inventaire pour l'effacement du compte ; rejeté.
- **Nouvelle colonne `recipes.image_key`** distinguant hébergé et externe : migration et contrat
  modifiés pour une information déductible de l'URL ; rejeté.
- **Corps de recette discriminé `{ kind: 'upload', uploadId } | { kind: 'url', url }`** : contrat
  partagé cassé pour tous les clients ; rejeté.
- **Cron Vercel de purge** : secret supplémentaire, une exécution par jour en offre gratuite,
  inutile grâce au cycle de vie R2 ; rejeté.
- **Ne montrer que les avatars hébergés** (ignorer la photo Google) : surprenant pour les comptes
  Google, sans gain de sécurité (`img-src https:` reste requis pour les URL externes de recettes) ;
  rejeté.
