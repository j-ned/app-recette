# 008 — Photos de recettes et photo de profil sur Cloudflare R2

## Description

### Contexte

Aujourd'hui, la photo d'une recette est une URL saisie à la main (`imageUrl`, `z.url`) et
affichée telle quelle : un lien mort donne une carte vide (deux photos de démonstration
Unsplash l'étaient). La bannière (`bannerUrl`) est optionnelle. Il n'existe pas de photo de
profil : la colonne `users.image` de Better Auth n'est pas utilisée et l'espace `/compte`
affiche une pastille d'initiales. L'API refuse les corps de plus de 64 Ko ; une fonction
Vercel accepte au plus 4,5 Mo ; la CSP (`connect-src 'self'`) bloque tout envoi du navigateur
vers un autre domaine.

### Décisions de l'utilisateur (2026-11-09)

1. **Envoi direct navigateur → R2** : l'API signe une autorisation d'envoi à usage court,
   bornée en type et en taille ; le navigateur envoie la photo à R2 ; l'API vérifie l'objet
   reçu avant de l'associer à la recette ou au profil. Aucune photo ne transite par la
   fonction Vercel.
2. **Optimisation dans le navigateur** : avant l'envoi, la photo est redimensionnée (ordre de
   grandeur : 1600 px de large pour une recette, 512 px carré pour un avatar) et convertie en
   WebP ; l'API refuse tout objet trop lourd ou d'un autre type.
3. **Recettes : envoi de photo + URL gardée** : on peut envoyer une photo, ou toujours coller
   une URL / choisir une suggestion ; les recettes existantes ne changent pas.
4. **Domaine public à l'utilisateur** : les photos sont servies depuis un sous-domaine de
   `nedellec-julien.fr` branché sur le bucket R2 (cache Cloudflare). La configuration
   Cloudflare (bucket, jetons, domaine, CORS) est faite par l'utilisateur ; l'application ne lit
   que des variables d'environnement.

### Parcours utilisateur

- **Recette** : dans la fenêtre de création / modification, je choisis « Envoyer une photo »,
  je vois l'aperçu, la photo est envoyée, et la recette l'affiche dans le catalogue, la fiche
  et mes recettes. Je peux toujours coller une URL à la place.
- **Avatar** : dans `/compte/informations`, j'ajoute, je remplace ou je retire ma photo de
  profil ; elle remplace la pastille d'initiales dans l'en-tête du compte et dans la navbar.
- **Suppression** : quand je supprime une recette, son avatar ou mon compte, les photos
  envoyées sur R2 correspondantes sont supprimées.

### Critères d'acceptation

- **CA1 — Autorisation d'envoi** : seul un membre connecté obtient une autorisation ; elle
  est limitée à un type d'image (WebP, et au besoin JPEG/PNG), une taille maximale, une durée
  courte et une clé d'objet choisie par le serveur (jamais par le client) ; débit limité.
- **CA2 — Vérification** : avant d'associer un objet à une recette ou au profil, l'API vérifie
  qu'il existe, qu'il appartient à l'utilisateur (clé), que son type et sa taille sont
  conformes et que son contenu est bien une image du type annoncé ; sinon refus et objet
  supprimé.
- **CA3 — Recette** : `imageUrl` accepte une photo R2 du membre ou une URL externe comme
  aujourd'hui ; seul l'auteur peut changer la photo de sa recette ; l'ancienne photo R2
  remplacée est supprimée.
- **CA4 — Avatar** : ajouter, remplacer, retirer ; affiché dans `/compte` et la navbar avec un
  texte alternatif ; retiré → retour aux initiales ; l'ancienne photo est supprimée.
- **CA5 — Nettoyage** : suppression d'une recette, d'un avatar ou du compte (ADR-0009) →
  suppression des objets R2 associés ; un objet envoyé mais jamais associé ne reste pas
  indéfiniment.
- **CA6 — Optimisation** : redimensionnement et conversion WebP côté navigateur ; poids
  affiché et refus clair au-delà de la limite.
- **CA7 — Sécurité** : CSP mise à jour au plus juste (envoi vers le point R2, affichage depuis
  le domaine des photos) ; aucun secret R2 côté client ; aucune donnée personnelle dans la clé
  d'objet ; journal de sécurité pour les changements d'avatar si la spec 003 le prévoit.
- **CA8 — Accessibilité** : champ fichier accessible au clavier et aux lecteurs d'écran,
  progression et erreurs annoncées, aperçu avec texte alternatif.
- **CA9 — Sans R2 configuré** (développement, tests) : l'application démarre ; l'envoi de
  photo est indisponible et le dit ; la saisie d'URL reste possible.

### Hors périmètre

- Modération automatique du contenu des images.
- Recadrage interactif avancé (au-delà d'un recadrage centré pour l'avatar).
- Migration des photos externes existantes vers R2.

## Plan technique

> Préalables : aucun `CLAUDE.md` à la racine du dépôt (règles lues : `.claude/project-profile.md`,
> `~/.claude/CLAUDE.md`, `~/.claude/rules/*.md`). Décisions structurantes : **ADR-0010** (protocole
> d'envoi R2, `aws4fetch`) et **ADR-0011** (inventaire `uploads`, cycle de vie, avatar).
> Faits vérifiés le 2026-11-09 : doc R2 _presigned URLs_ et _S3 API compatibility_, _object
> lifecycles_ ; registre npm (`aws4fetch` 1.0.20, MIT, 0 dépendance, 65 541 o décompressés, dernière
> publication 2024-08-28 ; `@aws-sdk/client-s3` 3.1164.0, 3 312 142 o + ~10 dépendances) ; source
> `aws4fetch` 1.0.20 (`UNSIGNABLE_HEADERS`, `X-Amz-Expires` par défaut 86400) ; better-auth 1.7.18
> (`update-user` accepte `image` nullable ; Google renseigne `image: user.picture`).

### 1. Architecture

```mermaid
sequenceDiagram
  participant N as Navigateur
  participant A as API Hono (Vercel)
  participant D as Postgres (uploads)
  participant R as R2 (API S3)
  N->>N: décoder, redimensionner, encoder WebP (repli JPEG)
  N->>A: POST /api/uploads {purpose, contentType, size}
  A->>D: purge pending expirés ; plafond d'envois en attente ; INSERT pending
  A-->>N: {id, uploadUrl (PUT présigné tmp/<id>, 300 s), headers, publicUrl}
  N->>R: PUT tmp/<id> (Content-Type, If-None-Match: *) — progression XHR
  N->>A: POST /api/recipes {imageUrl: publicUrl} | PUT /api/me/avatar {uploadId}
  A->>D: lecture du ticket (owner, purpose, pending, non expiré)
  A->>R: HEAD tmp/<id> ; GET Range 0-15 (octets magiques)
  A->>D: réclamation atomique pending→attached
  A->>R: CopyObject tmp/<id> → recipes|avatars/<id>.<ext> (If-Match ETag)
  A->>D: écriture recette / users.image ; suppression de l'ancienne photo hébergée
```

- **Serveur** — nouveau domaine `server/images/` :
  - **Gateway / port `ImageStorage`** (frontière d'I/O R2) : `presignPut`, `head`, `readPrefix`,
    `copy`, `delete`. Adaptateur `createR2ImageStorage({ r2, fetch })` (aws4fetch, `fetch` injecté
    depuis `ComposeOptions.fetch`) ; doublure `InMemoryImageStorage` pour les tests (R2 = réseau
    sortant, frontière doublable du profil). Aucun état de vue, aucune coordination.
  - **Port de persistance `UploadStore`** (mémoire + Drizzle, suite de contrat partagée).
  - **Service `PhotoLibrary`** (`server/images/photo-library.ts`, fonctions sur ports injectés) :
    `issueTicket`, `attach`, `discard`, `eraseAllOf`. Logique pure séparée :
    `image-format.ts` (octets magiques), `photo-keys.ts` (clés, classification d'URL).
  - Routes : `server/images/upload-routes.ts` (`GET /api/uploads/availability`,
    `POST /api/uploads`), avatar dans `server/account/account-routes.ts`
    (`PUT|DELETE /api/me/avatar`), recettes dans `server/app.ts` (POST/PUT/DELETE).
  - `AppDeps.photos: PhotoLibrary | undefined` — `undefined` ⇔ R2 non configuré (CA9) : routes
    d'envoi → 503 `UPLOADS_UNAVAILABLE`, `availability` → `{ enabled: false }`, une URL hébergée
    dans `imageUrl` → 422 `UPLOAD_NOT_FOUND`, aucune suppression R2 tentée.
- **Front** — nouvelle feature `src/app/features/uploads/` :
  - **Gateway `ImageUploadGateway`** (+ `HttpImageUploadGateway`) : `availability()`,
    `requestTicket()`, `send(ticket, blob)` (PUT XHR vers R2, événements de progression).
  - **Port `ImageEncoder`** (+ `CanvasImageEncoder`) : décodage/redimensionnement/encodage par les
    API navigateur (`createImageBitmap`, `<canvas>.toBlob`) absentes de jsdom ⇒ doublé en test.
    **Extension de la liste fermée des frontières du profil** (cf. Risques).
  - **Facade `ImageUploadFacade`** (instance-scopée, `providers` du composant hôte) : enchaîne
    préparation → ticket → envoi, expose un état en lecture seule `Signal<UploadState>` dérivé par
    un réducteur pur `nextUploadState` (précédent : `two-factor-setup.ts` / `nextSetupState`).
    Ce n'est pas un store (état non partagé, effet rendu à l'hôte).
  - **Primitive présentationnelle `shared/ui/image-picker`** (aucun HTTP) et **`shared/ui/avatar`**.
  - Glue `features/uploads/ui/photo-upload-field.ts` (facade + picker), consommée par la fenêtre
    de recette et la section avatar.
- **Landmarks** : aucun landmark ajouté (champs dans des formulaires/sections existants).

### 2. Fichiers à créer / modifier

**Partagé front/API**

| Fichier                                           | Rôle                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/models/upload.model.ts` (neuf)      | `UploadPurposeSchema` (`recipe`/`avatar`), `UploadContentTypeSchema` (`image/webp`/`image/jpeg`), `UPLOAD_LIMITS` (`as const`), `CreateUploadSchema` (strict, taille ≤ plafond de l'usage), `UploadTicketSchema`, `UploadAvailabilitySchema`, `SetAvatarSchema` (strict `{ uploadId: z.uuid() }`) ; types `z.infer` |
| `src/app/core/models/upload.model.spec.ts` (neuf) | carve-out schémas                                                                                                                                                                                                                                                                                                   |

**Serveur**

| Fichier                                                                                                                                               | Rôle                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/env.ts` (mod.)                                                                                                                                | groupe `R2_ACCOUNT_ID` (`/^[0-9a-f]{32}$/`), `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (`/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/`), `R2_PUBLIC_BASE_URL` (`https:`, origine seule, sans `/` final) + `R2_JURISDICTION` facultatif (`eu`) ; tout-ou-rien via `requirePair` existant (réutilisé tel quel, il accepte N clés ; message « paire incomplète » conservé pour ne pas casser `env.spec.ts`) ; **requis en production à partir de T7** ; `ServerEnv.r2: { accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl, endpoint } \| undefined` (`endpoint` = `https://<id>[.eu].r2.cloudflarestorage.com`) |
| `server/env.spec.ts` (mod.)                                                                                                                           | groupe complet / absent / incomplet par étage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `server/images/image-storage.ts` (neuf)                                                                                                               | port `ImageStorage`, `ObjectHead { size, contentType, etag }`, `CopyOutcome = 'copied' \| 'source-changed' \| 'source-missing'`, `R2Failure extends Error` (avec `cause`)                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `server/images/r2-image-storage.ts` (neuf)                                                                                                            | adaptateur aws4fetch (`AwsClient` `service:'s3'`, `region:'auto'`) ; `sign()` puis `fetch` injecté ; URL style chemin `${endpoint}/${bucket}/${key}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `server/images/r2-image-storage.spec.ts` (neuf)                                                                                                       | adaptateur contre un `fetch` enregistreur (aucun réseau)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `server/testing/in-memory-image-storage.ts` (neuf)                                                                                                    | doublure : objets en mémoire + `receiveBrowserPut(ticket, bytes)` qui applique type/taille/`If-None-Match` signés                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `server/images/image-format.ts` (+ `.spec.ts`) (neuf)                                                                                                 | `sniffImageType(bytes: Uint8Array): 'image/webp' \| 'image/jpeg' \| 'image/png' \| null` (pur)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `server/images/photo-keys.ts` (+ `.spec.ts`) (neuf)                                                                                                   | `tmpKey(id)`, `finalKey(purpose, id, contentType)`, `publicUrlOf(base, key)`, `classifyImageUrl(url, base)` → `{ kind: 'external' } \| { kind: 'hosted'; purpose; id } \| { kind: 'hosted-unknown' }` (pur ; `hosted-unknown` = sous le domaine public mais pas une clé définitive, `tmp/` compris → refusé 422 `UPLOAD_NOT_FOUND`)                                                                                                                                                                                                                                                                                             |
| `server/images/upload-store.ts` (neuf)                                                                                                                | port `UploadStore` + `createInMemoryUploadStore()`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `server/db/drizzle-upload-store.ts` (neuf)                                                                                                            | implémentation Drizzle (réclamation par `UPDATE … RETURNING` conditionnel)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `server/upload-store.spec.ts` (neuf)                                                                                                                  | suite de contrat mémoire + PGlite (modèle `store.spec.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `server/images/photo-library.ts` (neuf)                                                                                                               | `issueTicket`, `attach`, `discard`, `eraseAllOf` ; résultats en unions discriminées                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `server/images/upload-routes.ts` (neuf)                                                                                                               | `GET /availability`, `POST /`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `server/images/uploads.spec.ts` (neuf)                                                                                                                | parcours HTTP `app.request()` (T1, T2)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `server/db/schema.ts` (mod.) + `server/db/migrations/0006_uploads.sql` + `meta/0006_snapshot.json` + `_journal.json` (générés par `pnpm db:generate`) | table `uploads`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `server/db/migrations.spec.ts` (mod.)                                                                                                                 | `uploads` présente ; migration depuis `0005` sans perte                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `server/app.ts` (mod.)                                                                                                                                | `AppDeps.photos` ; montage `/api/uploads` ; POST/PUT/DELETE recettes ; `photos` transmis à `accountRoutes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `server/account/account-routes.ts` (mod.)                                                                                                             | `PUT /avatar`, `DELETE /avatar`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `server/auth/auth-service.ts`, `server/auth/auth.ts` (mod.)                                                                                           | port `setImage(headers, image: string \| null): Promise<{ previous: string \| null }>` via `auth.api.getSession` + `auth.api.updateUser`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `server/account/account-erasure.ts` (mod.)                                                                                                            | port `photos?: Pick<PhotoLibrary,'eraseAllOf'>` appelé en premier                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `server/compose.ts` (mod.)                                                                                                                            | `photos` assemblé si `env.r2` (store Drizzle si base, sinon mémoire) ; transmis à `eraseAccountData`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `server/testing/test-app.ts` (mod.)                                                                                                                   | `buildTestApp` accepte `photos` ; helper `withPhotos()` (doublure + store mémoire + base publique de test `https://photos.test`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `server/testing/upload-builder.ts` (neuf)                                                                                                             | octets WebP/JPEG minimaux valides (en-têtes magiques + remplissage) et invalides                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `server/compose.spec.ts` (mod.)                                                                                                                       | assemblage avec / sans R2                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

**Front**

| Fichier                                                                                      | Rôle                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/features/uploads/domain/image-upload.gateway.ts` (neuf)                             | port abstrait `ImageUploadGateway` ; `UploadProgress = { kind: 'progress'; ratio } \| { kind: 'sent' }`                                                                                                                                              |
| `src/app/features/uploads/infra/http-image-upload.gateway.ts` (+ `.spec.ts`) (neuf)          | `GET /api/uploads/availability`, `POST /api/uploads` (validés Zod), `PUT ticket.uploadUrl` avec `reportProgress: true, observe: 'events'`, en-têtes du ticket, `withCredentials: false`                                                              |
| `src/app/features/uploads/domain/image-encoder.ts` (neuf)                                    | port `ImageEncoder { encode(file, target): Promise<EncodedImage> }`                                                                                                                                                                                  |
| `src/app/features/uploads/infra/canvas-image-encoder.ts` (neuf)                              | `createImageBitmap(file, { imageOrientation: 'from-image' })`, `<canvas>` + `toBlob('image/webp', q)` ; repli `image/jpeg` si le `Blob` rendu n'est pas WebP                                                                                         |
| `src/app/features/uploads/domain/image-sizing.ts` (+ `.spec.ts`) (neuf)                      | pur : `fitWithin(w, h, maxEdge)`, `centerSquare(w, h)`, `QUALITY_STEPS`                                                                                                                                                                              |
| `src/app/features/uploads/domain/upload-state.ts` (+ `.spec.ts`) (neuf)                      | union `UploadState` (`idle` \| `preparing` \| `uploading{ratio}` \| `ready{uploadId, publicUrl, previewUrl, bytes}` \| `failed{reason}`) + `nextUploadState` + `uploadFailureMessage(reason)`                                                        |
| `src/app/features/uploads/image-upload.facade.ts` (+ `.spec.ts`) (neuf)                      | facade instance-scopée ; `state: Signal<UploadState>` (`asReadonly`) ; `available` (`rxResource`) ; `choose(file)`, `reset()` ; révoque les `blob:` à la destruction                                                                                 |
| `src/app/features/uploads/ui/photo-upload-field.ts` (+ `.spec.ts`) (neuf)                    | glue : `input purpose`, `input label`, `output uploaded({ uploadId, publicUrl })`, `output cleared`                                                                                                                                                  |
| `src/app/features/uploads/testing/fake-image-encoder.ts`, `upload-http.ts` (neufs)           | doublure d'encodeur ; réponses HTTP de test                                                                                                                                                                                                          |
| `src/app/shared/ui/image-picker.ts` (+ `.spec.ts`) (neuf)                                    | présentationnel : `<input type="file" accept="image/*">` natif avec `<label>`, aperçu `<img alt>`, `<progress>` nommé, message d'erreur `role="alert"`, état indisponible ; entrées `state`, `label`, `previewAlt` ; sorties `fileChosen`, `cleared` |
| `src/app/shared/ui/avatar.ts` (+ `.spec.ts`) (neuf)                                          | présentationnel : `image`, `name`, `alt`, `size` → `<img referrerpolicy="no-referrer">` si `https:` sinon initiales                                                                                                                                  |
| `src/app/shared/ui/initials.ts` (déplacé depuis `features/account/domain/initials.ts`)       | `initialsOf` réutilisé par `avatar` ; imports mis à jour (`account-page.ts`)                                                                                                                                                                         |
| `src/app/components/add-recipe-modal/add-recipe-modal.ts` (mod.)                             | `app-photo-upload-field purpose="recipe"` au-dessus du champ URL ; `uploaded` → `imageUrl = publicUrl` + aperçu local ; l'aperçu `<img [src]="imageUrl">` est masqué tant que la photo est un envoi non associé ; pas d'autre refonte                |
| `src/app/core/services/recipe.service.ts` (mod. si besoin)                                   | message de refus `UPLOAD_*` / `IMAGE_*` via `failureMessage` existant                                                                                                                                                                                |
| `src/app/features/account/domain/account.gateway.ts`, `infra/http-account.gateway.ts` (mod.) | `setAvatar(uploadId)`, `removeAvatar()`                                                                                                                                                                                                              |
| `src/app/features/account/ui/avatar-section.ts` (neuf)                                       | section de `profile-info-page` : avatar courant, `photo-upload-field purpose="avatar"`, bouton « Retirer ma photo »                                                                                                                                  |
| `src/app/features/account/ui/profile-info-page.ts` (mod.)                                    | monte `avatar-section`                                                                                                                                                                                                                               |
| `src/app/features/account/ui/account-page.ts` (mod.)                                         | pastille → `app-avatar`                                                                                                                                                                                                                              |
| `src/app/components/navbar/navbar.ts` (mod.)                                                 | lien « Mon compte » : `app-avatar` (décoratif) à la place de l'icône `user` quand une image existe                                                                                                                                                   |
| `src/app/app.config.ts` (mod.)                                                               | `ImageUploadGateway` → `HttpImageUploadGateway` ; `ImageEncoder` → `CanvasImageEncoder`                                                                                                                                                              |

**Config & docs**

| Fichier                                  | Rôle                                                                                                                   |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `package.json` / `pnpm-lock.yaml` (mod.) | `aws4fetch` **1.0.20 exact** (dependencies)                                                                            |
| `vercel.json` (mod.)                     | CSP : `connect-src 'self' https://<R2_ACCOUNT_ID>[.eu].r2.cloudflarestorage.com` ; `img-src 'self' data: blob: https:` |
| `.env.example` (mod.)                    | variables R2 commentées                                                                                                |
| `docs/deploiement.md` (mod.)             | bucket, domaine public, jeton, CORS, cycle de vie, WAF, variables, recette                                             |

### 3. Modèles de données

- **Partagé** (`upload.model.ts`, immuable, `as const`) :
  - `UPLOAD_LIMITS = { recipe: { maxBytes: 1_572_864, maxEdge: 1600 }, avatar: { maxBytes: 262_144, edge: 512 } }`
    (1,5 Mio = 1 572 864 o ; 256 Kio = 262 144 o).
  - `CreateUploadSchema = z.strictObject({ purpose, contentType, size: z.number().int().positive() })`
    - `superRefine` : `size ≤ UPLOAD_LIMITS[purpose].maxBytes`.
  - `UploadTicketSchema = z.object({ id: z.uuid(), uploadUrl: z.url({ protocol: /^https$/ }),
headers: z.strictObject({ 'content-type': UploadContentTypeSchema, 'if-none-match': z.literal('*') }),
publicUrl: z.url(), expiresAt: z.iso.datetime() })`.
  - `SetAvatarSchema = z.strictObject({ uploadId: z.uuid() })` ; `UploadAvailabilitySchema = z.object({ enabled: z.boolean() })`.
  - `RecipeSchema.imageUrl`, `UpdateUserSchema`, `SessionUserSchema.image` **inchangés** (un
    durcissement de `image` ferait passer pour anonyme une session dont l'image ne valide pas).
- **Table `uploads`** (migration `0006`, purement additive : nouvelle table, aucune colonne
  existante touchée ⇒ l'ancien code l'ignore, rollback applicatif sans migration inverse) :
  `id text PK`, `owner_id text NOT NULL → users(id) ON DELETE CASCADE`, `purpose text NOT NULL
CHECK in ('recipe','avatar')`, `content_type text NOT NULL CHECK in ('image/webp','image/jpeg')`,
  `byte_size integer NOT NULL CHECK > 0`, `status text NOT NULL DEFAULT 'pending' CHECK in
('pending','attached')`, `created_at timestamptz NOT NULL DEFAULT now()`, `expires_at timestamptz
NOT NULL`, `attached_at timestamptz` ; index `uploads_owner_id_idx (owner_id)`, index partiel
  `uploads_pending_expires_at_idx (expires_at) WHERE status = 'pending'`.
- **Serveur** : `StoredUpload` dérivé d'un schéma Zod (lignes DB validées), `UploadId` brandé
  (`z.uuid().brand<'UploadId'>()`) ; contrainte structurelle encodée au type : `finalKey` n'accepte
  que `UploadPurpose`, `attach` prend un `purpose` littéral (`'recipe'` depuis les routes recettes,
  `'avatar'` depuis la route avatar) — une route ne peut pas associer l'usage de l'autre.
- **Résultats** (unions, `assertNever` dans les `switch` de route) :
  `AttachResult = { kind: 'attached'; publicUrl; key } | { kind: 'rejected'; reason: 'not-found' | 'incomplete' | 'too-large' | 'type-mismatch' | 'not-an-image' }`.
  Problem+json : `not-found` → 422 `UPLOAD_NOT_FOUND` (inconnu, expiré, d'un autre membre, déjà
  associé, mauvais usage : **même code**, aucun oracle) ; `incomplete` → 422 `UPLOAD_INCOMPLETE`
  (objet absent : ticket conservé jusqu'à expiration, renvoi possible) ; `too-large` → 422
  `IMAGE_TOO_LARGE` ; `type-mismatch` / `not-an-image` → 422 `IMAGE_REJECTED`. Les trois derniers
  suppriment l'objet `tmp/` et le ticket. 503 `UPLOADS_UNAVAILABLE` sans R2 ; 429
  `TOO_MANY_PENDING_UPLOADS` au-delà du plafond d'envois en attente.
- **Vérification (`attach`)**, dans cet ordre : ticket `pending`, du membre, du bon usage, non
  expiré (sinon `not-found`) → `HEAD tmp/<id>` (absent → `incomplete`) → `size === byte_size` et
  `size ≤ maxBytes` (sinon `too-large`) → `contentType === content_type` (sinon `type-mismatch`)
  → `readPrefix(16)` + `sniffImageType === content_type` (sinon `not-an-image`) → réclamation
  atomique (perdue → `not-found`) → `copy(tmp, final, { ifMatch: etag })` (`source-changed` /
  `source-missing` → suppression ticket + `tmp`, `not-found`).
- **Constantes de temps** : URL présignée 300 s ; ticket `expires_at = now + 3 h` (le temps de
  remplir la fiche après l'envoi) ; cycle de vie `tmp/` 1 jour (> 3 h, à respecter).

### 4. Réactivité (front)

- `ImageUploadFacade` : `signal<UploadState>` privé, exposé `asReadonly()` ; transitions
  uniquement par `nextUploadState` (pur) ; `available = rxResource(() => gateway.availability())`
  (pas de `subscribe` manuel) ; l'envoi R2 est un vrai flux (progression) consommé par
  `firstValueFrom`/`lastValueFrom` sur un `Observable` filtré, ou `takeUntilDestroyed` si
  souscription.
- Annulation : un nouveau `choose(file)` ou la destruction de l'hôte coupe l'envoi en cours
  (`takeUntilDestroyed` / `DestroyRef`), révoque l'URL `blob:` précédente.
- `photo-upload-field` : `computed` d'affichage (libellé de progression « Envoi : 42 % »,
  poids « 312 Ko »), aucune dérivation dans le template.
- Avatar : après `setAvatar`/`removeAvatar`, `SessionStore.refresh()` (précédent `saveName`) ;
  `account-page` et `navbar` lisent `session.user().image`.

### 5. État partagé & coordination

- Signals locaux + **facade `ImageUploadFacade`** (instance-scopée, `providers: [ImageUploadFacade]`
  dans `photo-upload-field`) : coordonne deux gateways et un port, rend l'issue à l'hôte via
  `output` — **pas** un store (aucun état partagé entre composants non liés).
- **Gateways** : `ImageUploadGateway` (front, HTTP API + PUT R2), `ImageStorage` (serveur, R2),
  `AccountGateway` étendu. Aucun `HttpClient` dans les composants.
- `SessionStore` reste la seule source de l'image de profil (pas de nouvel état).
- Immutabilité stricte : modèles `readonly`, `UPLOAD_LIMITS` `as const`, aucune mutation hors
  `signal.set/update`. Le formulaire legacy `add-recipe-modal` (champs mutables `ngModel`)
  n'est pas refondu : seule l'affectation `imageUrl = publicUrl` y est ajoutée.

### 6. Cross-platform

Aucune cible native. Le seul couplage navigateur (canvas, `createImageBitmap`, `URL.createObjectURL`)
est derrière `ImageEncoder` et dans la facade (révocation des `blob:`).

### 7. Bibliothèques

- **`aws4fetch` 1.0.20** (serveur uniquement) — justification et comparaison dans ADR-0010.
  Options imposées : `signQuery: true`, `allHeaders: true` (sinon `content-type`/`content-length`
  ne sont pas signés), `X-Amz-Expires=300` posé dans l'URL **avant** `sign()` (défaut 86400),
  `service: 's3'`, `region: 'auto'`.
- Front : aucune dépendance (canvas natif ; `HttpClient` existant — backend XHR par défaut,
  `withFetch()` n'est pas utilisé dans `app.config.ts`, donc les événements `UploadProgress`
  sont émis ; **ne pas** ajouter `withFetch()`).

### 8. Sécurité, configuration & CSP

- **Clés** : `tmp/<uuid>`, `recipes/<uuid>.webp|jpg`, `avatars/<uuid>.webp|jpg` ; uuid tiré par
  le serveur (`crypto.randomUUID`, précédent `store.ts`) ; jamais d'identifiant de membre, de nom
  de fichier ni de date.
- **Limites** : bucket de débit `upload` 20/min par IP (`limit('upload', 20)`) sur `POST
/api/uploads` ; plafond **10** envois `pending` non expirés par membre ; `writeLimit` sur
  `PUT|DELETE /api/me/avatar` ; `bodyLimit` 64 Ko inchangé ; CSRF par `Origin` couvre les
  nouvelles routes `/api/*`.
- **Journal de sécurité** : la spec 003 ne prévoit pas d'action avatar (union `SecurityAction`
  épinglée par `expectTypeOf`) ⇒ **pas** d'événement `avatar-change` (CA7 conditionnel non
  déclenché).
- **Env** : groupe R2 tout-ou-rien partout ; optionnel en `local`/`preview` jusqu'en T7, **requis
  en `production` à partir de T7** (posé en dernier pour que T1–T6 se déploient sans R2).
  `R2_SECRET_ACCESS_KEY` ne quitte jamais le serveur ; le ticket ne contient que l'URL signée.
- **CSP** (`vercel.json`, en-tête encore `Report-Only`) : `connect-src 'self'
https://<R2_ACCOUNT_ID>[.eu].r2.cloudflarestorage.com` (hôte exact, pas de joker
  `*.r2.cloudflarestorage.com` qui ouvrirait l'exfiltration vers n'importe quel bucket R2) ;
  `img-src 'self' data: blob: https:` — `blob:` pour l'aperçu local ; `https:` reste nécessaire
  (URL externes conservées, décision 3), le domaine des photos y est donc déjà inclus.
- **Bucket** (documenté, configuré par l'utilisateur) : CORS `[{ AllowedOrigins: [<origine prod>,
"http://localhost:4200"], AllowedMethods: ["PUT"], AllowedHeaders: ["content-type",
"if-none-match"], MaxAgeSeconds: 3600 }]` ; cycle de vie préfixe `tmp/` expiration 1 jour ;
  règle WAF sur le domaine public bloquant `starts_with(http.request.uri.path, "/tmp/")` ;
  jeton API « Object Read & Write » limité au bucket ; previews : bucket distinct ou R2 non
  configuré.

### Tranches

- **Tranche 1 — un membre obtient une autorisation d'envoi bornée (CA1, CA9 côté API)** :
  env R2 + `ServerEnv.r2` ; `compose` ; migration `0006` + `UploadStore` (mémoire, Drizzle) ;
  `ImageStorage` + adaptateur R2 (`presignPut` seul exercé) + doublure ;
  `PhotoLibrary.issueTicket` ; `GET /api/uploads/availability`, `POST /api/uploads`.
  Tests attendus :
  - `env.spec.ts` : groupe complet → `r2` (endpoint avec/sans `eu`) ; absent → `undefined` à
    tout étage ; incomplet → refus nommant les variables manquantes ; `R2_PUBLIC_BASE_URL` en
    `http:` ou avec chemin → refus ; secret absent du message d'erreur.
  - `upload-store.spec.ts` (mémoire + PGlite) : création ; réclamation `pending→attached` une seule
    fois sur deux appels concurrents (`Promise.all`) ; refus d'un autre membre / usage / expiré ;
    `countPending(owner, now)` ; `purgeExpiredPending(now, limit)` borné ; `listOwnedBy(owner)` ;
    `remove(id)` idempotent ; `migrations.spec.ts` : table et index présents.
  - `r2-image-storage.spec.ts` (`fetch` enregistreur, `datetime` figé) : URL
    `https://<id>.r2.cloudflarestorage.com/<bucket>/tmp/<id>` ; `X-Amz-Expires=300` ;
    `X-Amz-SignedHeaders=content-length;content-type;host;if-none-match` ; `X-Amz-Credential` se
    termine par `/auto/s3/aws4_request` ; signature stable pour entrées figées ; aucun appel
    réseau à la présignature.
  - `uploads.spec.ts` : 401 sans session ; 201 + ticket conforme à `UploadTicketSchema`, `publicUrl
= <base>/recipes/<id>.webp`, clé sans email/id membre ; 400 type `image/png`, taille 0,
    taille > plafond de l'usage, clé inconnue (strict) ; 415 corps non JSON ; 429 au 21ᵉ appel
    par minute (`Retry-After`) ; 429 `TOO_MANY_PENDING_UPLOADS` au 11ᵉ envoi en attente, accepté
    à nouveau après expiration (`Clock` injectée) ; 503 `UPLOADS_UNAVAILABLE` et `availability`
    `{ enabled: false }` sans `photos` ; `{ enabled: true }` avec ; 403 origine étrangère.

- **Tranche 2 — une recette créée avec une photo envoyée l'affiche depuis R2 (CA2, CA3 création)** :
  `image-format.ts`, `photo-keys.ts`, `PhotoLibrary.attach` (HEAD, préfixe, réclamation, copie)
  et `ImageStorage.head/readPrefix/copy/delete` ; `POST /api/recipes` classe `imageUrl`, associe
  puis crée, compense si la création lève.
  Tests attendus :
  - `image-format.spec.ts` : WebP, JPEG, PNG reconnus ; GIF, SVG (`<svg`), HTML, octets vides ou
    < 12 → `null` ; `RIFF…WAVE` → `null`.
  - `photo-keys.spec.ts` : externe ; hébergé valide ; `hosted-unknown` pour `<base>/tmp/<id>`,
    `<base>/autre/x`, `<base>/recipes/pas-un-uuid.webp` ; `<base>.evil.example/…` et
    `<base>@evil.example` → **externe** (préfixe comparé sur l'origine analysée + `/`) ;
    `finalKey` par usage et type.
  - `r2-image-storage.spec.ts` : `head` 200 → `{ size, contentType, etag }`, 404 → `null` ;
    `readPrefix` envoie `Range: bytes=0-15` ; `copy` envoie `x-amz-copy-source: /<bucket>/tmp/<id>`
    et `x-amz-copy-source-if-match`, 412 → `source-changed`, 404 → `source-missing` ; `delete`
    204 et 404 → succès ; 5xx → `R2Failure` (cause conservée, aucun secret dans le message).
  - `uploads.spec.ts` (doublure R2 + `receiveBrowserPut`) : 201, `imageUrl = <base>/recipes/<id>.webp`,
    objet définitif présent, ticket `attached` ; refus 422 + objet `tmp` supprimé pour : taille
    réelle ≠ annoncée, contenu HTML annoncé WebP, JPEG annoncé WebP ; 422 `UPLOAD_INCOMPLETE` sans
    PUT (ticket conservé, une seconde tentative après PUT réussit) ; 422 `UPLOAD_NOT_FOUND` pour :
    ticket d'un autre membre, ticket expiré, ticket avatar, `<base>/tmp/<id>` collée telle quelle, URL hébergée d'une recette déjà publiée
    (réutilisation), seconde création avec le même ticket ; URL externe → 201 inchangé ; URL
    hébergée sans `photos` → 422 ; création qui échoue après association (store qui lève) →
    500, objet définitif et ticket supprimés.

- **Tranche 3 — envoyer une photo depuis la fenêtre de création (CA6, CA8, CA9 côté front)** :
  `upload.model.ts` côté front, `ImageUploadGateway` + HTTP, `ImageEncoder` + canvas,
  `image-sizing`, `upload-state`, `ImageUploadFacade`, `shared/ui/image-picker`,
  `photo-upload-field`, intégration `add-recipe-modal`, `app.config.ts`.
  Tests attendus :
  - `image-sizing.spec.ts` : paysage/portrait/carré ramenés au côté long 1600 ; image plus petite
    non agrandie ; `centerSquare` centré ; arrondis entiers ≥ 1.
  - `upload-state.spec.ts` : transitions valides ; événement hors séquence ignoré ; message par
    raison (trop lourde avec poids et limite en Ko, format illisible, indisponible, refus serveur,
    réseau).
  - `http-image-upload.gateway.spec.ts` (`HttpTestingController`) : ticket validé par schéma ;
    PUT vers l'URL du ticket avec ses en-têtes, sans cookie ; progression 0 → 0,5 → `sent` ;
    réponse de ticket invalide → erreur typée.
  - `image-upload.facade.spec.ts` (encodeur doublé) : enchaîne préparation → ticket → envoi →
    `ready` ; encodage au-delà du plafond après tous les paliers de qualité → `failed('too-large')`
    sans appel HTTP ; fichier non décodable → `failed('unreadable')` ; 503 → `failed('unavailable')` ;
    un second fichier annule le premier envoi ; URL `blob:` révoquée au remplacement et à la
    destruction.
  - `image-picker.spec.ts` / `photo-upload-field.spec.ts` (ATL + axe) : champ fichier atteignable
    au clavier et nommé ; aperçu avec `alt` ; `progressbar` nommé avec valeur ; erreur annoncée
    (`role="alert"`) ; poids affiché ; indisponible → message « L'envoi de photo est indisponible,
    collez une URL » et champ fichier absent.
  - `add-recipe-modal` (spec neuve ciblée) : photo envoyée → la création poste `imageUrl =
publicUrl` ; la saisie d'URL reste possible et remplace la photo ; R2 indisponible → URL
    seule.

- **Tranche 4 — remplacer ou supprimer une recette supprime son ancienne photo (CA3, CA5 recette)** :
  `PUT /api/recipes/:id` (URL inchangée → aucune vérification ; nouvelle URL hébergée → `attach`
  puis mise à jour puis `discard` de l'ancienne) ; `DELETE` → `discard` après suppression ;
  `PhotoLibrary.discard` (clé + ligne, filtrée par propriétaire).
  Tests attendus : remplacement hébergé→hébergé, hébergé→externe, externe→hébergé (ancienne
  supprimée seulement si hébergée) ; mise à jour sans changer `imageUrl` → aucun appel R2 ;
  403 non-auteur sans rien supprimer ni associer ; suppression de recette → objet et ligne
  supprimés ; recette de démo / URL externe → aucune suppression ; échec R2 de `discard` → réponse
  inchangée (200/`{ id }`), `console.error` une fois avec la clé seule, ligne conservée.

- **Tranche 5 — ajouter, remplacer, retirer sa photo de profil (CA4)** :
  `AuthService.setImage` ; `PUT|DELETE /api/me/avatar` ; `AccountGateway.setAvatar/removeAvatar` ;
  `shared/ui/avatar` (+ déplacement `initials.ts`) ; `avatar-section` ; `account-page`, `navbar`.
  Tests attendus :
  - serveur : 204 + `get-session` renvoie `image = <base>/avatars/<id>.webp` ; remplacement →
    ancien objet supprimé ; retrait → `image: null`, objet supprimé ; retrait d'une image Google
    (non hébergée) → `null`, aucun appel R2 ; ticket `recipe` → 422 `UPLOAD_NOT_FOUND` ; 401 ;
    400 `uploadId` non uuid / clé en trop ; `/update-user` refuse toujours `image` (non-régression) ;
    mémoire **et** Drizzle (`users.image`).
  - front : `avatar` affiche l'image `https:` avec `alt`, initiales sinon (et pour une valeur non
    `https:`) ; en-tête du compte : image `alt="Photo de profil de <nom>"` ; navbar : image
    décorative (`alt=""`) dans le lien déjà nommé « Mon compte, <nom> » ; section : ajout → appel
    `setAvatar` puis rafraîchissement de session, annonce « Photo de profil mise à jour » ; retrait
    → initiales ; refus serveur rattaché à la section (`role="alert"`) ; axe sans violation.

- **Tranche 6 — le compte supprimé emporte ses photos ; les envois abandonnés ne restent pas (CA5)** :
  `PhotoLibrary.eraseAllOf` (objets `tmp/` des envois en attente + clés définitives, concurrence
  bornée à 10, puis lignes) ; `eraseAccountData({ recipes, favorites, photos })` ;
  `purgeExpiredPending` appelée par `issueTicket`.
  Tests attendus : `account-deletion.spec.ts` (mémoire + PGlite) — recette photographiée + avatar +
  envoi en attente → tous les objets supprimés, aucune ligne `uploads` restante, photos d'un autre
  membre intactes ; panne R2 pendant l'effacement → 5xx, compte **non** supprimé, nouvelle demande
  réussit ; sans `photos` → comportement actuel inchangé. `uploads.spec.ts` : une demande
  d'autorisation purge les tickets `pending` expirés (borne respectée) sans toucher aux
  `attached`.

- **Tranche 7 — mise en production (CA7)** : R2 requis en `production` (`env.ts`) ; `vercel.json`
  (CSP) ; `.env.example` ; `docs/deploiement.md` (§ 1 ressources Cloudflare, § 2 variables, § 5
  recette : envoi d'une photo, refus d'un fichier non image, suppression ; § 6 : CSP à passer en
  application après relevé).
  Tests attendus : `env.spec.ts` — production sans groupe R2 → refus nommant les 5 variables ;
  preview/local sans R2 → démarre ; test de configuration lisant `vercel.json` : `connect-src`
  contient exactement `'self'` et un seul hôte `https://<32 hex>[.eu].r2.cloudflarestorage.com`,
  `img-src` contient `blob:`, aucun joker `*.r2.cloudflarestorage.com`.

### 9. Risques & inconnues

- **Signature de `content-length` non documentée par R2** : la vérification après envoi (`HEAD`
  taille exacte) fait foi ; à confirmer en preview qu'un PUT de taille différente est refusé
  (sinon seule la vérification protège, le plafond d'envois en attente borne le volume).
  Idem pour `If-None-Match` sur URL présignée : POC en preview au premier déploiement de T1.
- **Calibrage** (intent « ordre de grandeur ») : 1,5 Mio / côté long 1600 et 256 Kio / 512 px
  supposent un WebP qualité ≤ 0,82 (photo culinaire 1600 px estimée 200–600 Ko) et un repli JPEG
  plus lourd (Safari) qui tient sous les plafonds avec les paliers `0.82 → 0.72 → 0.6` ; à
  mesurer sur 3 photos réelles iPhone/Android en T3. Plafond de 10 envois en attente, ticket de
  3 h et 20 autorisations/min : supposent un usage familial (une recette remplie en < 3 h).
- **Frontière de test** : l'encodage canvas n'existe pas dans jsdom ; le port `ImageEncoder` étend
  la liste fermée des frontières doublables du profil — à acter (ajout au profil). Le formulaire
  de **modification** de recette n'existe pas côté front : CA3 est livré côté API (PUT) et
  l'interface d'édition reste hors de cette spec. HEIC non décodable par certains navigateurs →
  refus clair (`unreadable`).

### Questions à l'utilisateur

1. **Bloquante pour T7 seulement** : identifiant de compte Cloudflare (non secret) et juridiction
   du bucket (standard ou `eu`) — l'hôte exact entre en dur dans la CSP de `vercel.json`.
2. **Bloquante pour T7 seulement** : `nedellec-julien.fr` est-il une zone DNS gérée par Cloudflare ?
   (Un domaine personnalisé R2 l'exige.) Nom du sous-domaine voulu (proposition :
   `photos.nedellec-julien.fr`).
3. Non bloquante : valider l'ajout de `ImageEncoder` (canvas navigateur) aux frontières doublables
   du profil, et que l'interface de modification de recette reste hors périmètre.

### Réponses de l'utilisateur (2026-11-09)

- Sous-domaine des photos : **`photos.nedellec-julien.fr`**.
- Bucket : **`recetteflix-img` existant**, juridiction **standard** avec indice d'emplacement
  **WEUR** (Europe de l'Ouest, sans garantie contractuelle UE) — choix de l'utilisateur
  (2026-11-09) ; hôte d'envoi `4fa4d17032737c20927372c0811fa55e.r2.cloudflarestorage.com`
  (identifiant de compte, non secret), `R2_JURISDICTION` non posé, CSP `connect-src` vers cet hôte.
- Modification de la photo d'une recette existante : **API seulement** pour cette spec (pas
  d'écran de modification de recette).
- DNS : `nedellec-julien.fr` est géré chez **Gandi** (hébergement Vercel, images R2 sur d'autres
  projets) — le mode de branchement du sous-domaine sur R2 reste à préciser avant T7 ; T1 à T6 n'en
  dépendent pas (seule `R2_PUBLIC_BASE_URL` change).
- `ImageEncoder` (canvas navigateur) ajouté aux frontières doublables : accepté par défaut (jsdom
  n'a pas de canvas), à rappeler en revue.

## Plan de test

### Tranche 1 — un membre obtient une autorisation d'envoi bornée (CA1, CA9 côté API)

Specs serveur (`pnpm test:server`). Base réelle (PGlite) pour le store Drizzle et les migrations ;
R2 doublé (`InMemoryImageStorage`) dans les parcours HTTP, `fetch` enregistreur pour l'adaptateur ;
horloge injectée (`Clock`) ou `Date` figée (`vi.useFakeTimers({ toFake: ['Date'] })`).

**Doublures et builders partagés (neufs, `server/testing/`)** :

- `upload-builder.ts` — `anUploadId(n)` (uuid déterministe), `aNewUpload(overrides)`,
  `aCreateUploadInput(overrides)` (`recipe`, `image/webp`, 245 760 o). Les octets WebP/JPEG du plan
  arrivent en T2.
- `in-memory-image-storage.ts` — `InMemoryImageStorage implements ImageStorage` : retient chaque
  demande (`presigned`) et rend `presignedUrlOf(key)` (`https://r2.test/photos/<key>?…`). Étendu en
  T2 (`receiveBrowserPut`, `head`, `copy`…).
- `test-photos.ts` — `withPhotos({ clock })` → `{ photos, storage, uploads }`, base publique
  `https://photos.test`. Placé hors de `test-app.ts` : l'importer depuis `test-app.ts` ferait tomber
  au chargement toutes les suites existantes tant que `photo-library.ts` n'existe pas.
- `sigv4.ts` — `expectedPresignature(…)` : signature SigV4 d'une URL présignée calculée avec
  `node:crypto` selon la spécification AWS (oracle indépendant d'`aws4fetch`). Recoupé le
  2026-11-09 contre `aws4fetch` 1.0.20 (copie locale d'un autre projet, hors dépôt) : identique en
  WebP 1 234 o et JPEG 1 572 864 o.

**`server/env.spec.ts`** (`parseEnv — photos sur R2`, + `r2: undefined` dans le défaut local) :

- `transmet le groupe R2 complet avec le point d'accès S3 du compte` — `r2` égal à
  `{ accountId, accessKeyId, secretAccessKey, bucket, publicBaseUrl, endpoint: https://<id>.r2.cloudflarestorage.com }`.
- `dirige vers le point d'accès européen pour un bucket de juridiction UE` — `R2_JURISDICTION=eu` →
  `endpoint = https://<id>.eu.r2.cloudflarestorage.com`.
- `démarre sans R2 en local | preview | production` — `r2` `undefined` (optionnel jusqu'en T7).
- `traite un groupe R2 déclaré vide comme absent` — 5 variables `''` → `undefined`.
- `en local | preview | production, groupe incomplet › lève en citant <variable>` — ×5 variables.
- `ne cite pas la clé secrète quand le groupe est refusé`.
- `refuse une base publique en http | avec un chemin | avec une barre finale | avec une requête | qui n'est pas une URL`.
- `refuse un identifiant de compte trop court | non hexadécimal | en majuscules`.
- `refuse le nom de bucket` `Recetteflix-Photos`, `ab`, `-photos`, `photos-`, `photos_famille`.
- `refuse une juridiction autre que l'UE`.

**`server/db/migrations.spec.ts`** :

- `créent l'inventaire des envois de photos depuis zéro` — colonnes exactes (types, nullabilité,
  défauts `'pending'::text` et `now()`), PK `id`, FK `owner_id → users(id) ON DELETE CASCADE`, index
  `uploads_owner_id_idx` et `uploads_pending_expires_at_idx` partiel `(expires_at) WHERE (status = 'pending'::text)`.
- `contraintes › acceptent un envoi en attente valide` ; `refusent un usage inconnu | un type PNG |
une taille nulle | un statut inconnu` — `violates check constraint`.
- `gardent … du schéma déployé (0000 → 0005), inventaire vide, effacé avec le compte` — données 2FA,
  recette, favori intactes ; `uploads` vide ; une ligne insérée disparaît avec le compte.

**`server/upload-store.spec.ts`** (contrat `UploadStore`, `mémoire` et `Postgres (Drizzle + migrations)`) :

- `enregistre un envoi en attente, sans date d'association` — `{ ...entrée, status: 'pending', attachedAt: null }`.
- `réclamation › associe l'envoi en attente du membre, pour son usage, avant expiration` —
  `status: 'attached'`, `attachedAt = now`.
- `réclamation › n'associe qu'une fois sous deux réclamations concurrentes` (`Promise.all`).
- `réclamation › refuse une seconde réclamation d'un envoi déjà associé` ; `refuse la réclamation
d'un autre membre | pour un autre usage | à l'instant d'expiration | après expiration, envoi laissé
en attente` ; `refuse un identifiant inconnu`.
- `comptage › à t+0/99/100/199/200 ms, compte 2/2/1/1/0 envois` — non expirés (`expires_at > now`),
  du membre, en attente seulement.
- `purge › supprime au plus la borne demandée et dit combien` (3 expirés, borne 2 → 2) ;
  `épargne les envois associés et ceux encore valides` ; `ne supprime rien avant l'expiration`.
- `liste tous les envois du membre, en attente comme associés, et seulement les siens`.
- `supprime un envoi, sans erreur s'il n'existe plus`.

**`server/images/r2-image-storage.spec.ts`** (`createR2ImageStorage({ r2, fetch })`, `Date` figée au
2026-11-09T12:00:00Z) :

- `vise la clé dans le bucket, en style chemin, sur le point d'accès S3 du compte` (UE) ; `suit le
point d'accès configuré, hors juridiction UE`.
- `expire au bout de 300 secondes` — `X-Amz-Expires=300`.
- `signe le type, la taille, l'hôte et l'écriture unique` — `X-Amz-SignedHeaders=content-length;content-type;host;if-none-match`.
- `signe pour R2 : région auto, service s3, à l'instant courant` — `X-Amz-Date`, `X-Amz-Credential=<keyId>/20261109/auto/s3/aws4_request`.
- `produit la signature SigV4 attendue pour un PUT WebP | JPEG plus lourd` — égale à l'oracle `sigv4.ts`.
- `reproduit une signature connue pour des entrées figées` — `f7f29dad…aacb9`.
- `n'expose jamais la clé secrète dans l'autorisation rendue` ; `présigne sans aucun appel réseau`.

**`server/images/uploads.spec.ts`** (`buildTestApp({ clock, photos })`, horloge réglable) :

- `rend une autorisation conforme au contrat partagé, vers une clé temporaire tirée par le serveur` —
  201, `UploadTicketSchema`, une seule présignature `{ key: tmp/<id>, contentType, byteSize }`,
  `uploadUrl` = URL rendue par R2, `headers = { content-type, if-none-match: * }`.
- `annonce pour une photo de recette WebP | JPEG, un avatar WebP | JPEG l'adresse publique définitive` —
  `publicUrl = <base>/recipes|avatars/<id>.webp|jpg`.
- `inscrit l'envoi en attente au nom du membre, valable trois heures` — ligne `pending`,
  `createdAt = now`, `expiresAt = now + 3 h`.
- `ne laisse fuir ni l'identifiant ni l'adresse du membre dans l'autorisation` ; `tire une clé
différente à chaque demande`.
- `accepte` recette à 1 572 864 o, avatar à 262 144 o, recette à 262 145 o.
- `401 sans session` (rien présigné) ; `400 pour` PNG, GIF, taille 0 / −1 / 1024,5, recette
  1 572 865 o, avatar 262 145 o, usage inconnu, `key` client, `ownerId` client, taille absente —
  rien présigné ni inscrit ; `415` corps `text/plain` ; `403` origine étrangère.
- `plafond › 429 TOO_MANY_PENDING_UPLOADS au 11ᵉ envoi en attente du membre` ; `accepte à nouveau
une demande une fois les envois en attente expirés` (horloge + 3 h) ; `compte chaque membre à part`.
- `429 avec Retry-After à la 21ᵉ demande de la minute depuis la même adresse` — 10 + 10 demandes
  acceptées de deux membres, la 21ᵉ (troisième membre) → 429, `Retry-After: 60`.
- `disponibilité › { enabled: true }` avec `photos` ; sans `photos` : `{ enabled: false }` et `503
UPLOADS_UNAVAILABLE`.

**`server/compose.spec.ts`** (`composeApp — photos sur R2`) :

- `signe en local, sans réseau, une autorisation d'envoi vers le bucket R2 configuré` — env R2 (UE)
  → 201, `uploadUrl` = `https://<id>.eu.r2.cloudflarestorage.com/recetteflix-photos/tmp/<id>`,
  `X-Amz-Expires=300`, `publicUrl` sur le domaine configuré, `fetch` jamais appelé.
- `annonce l'envoi de photo avec | sans R2 configuré` — `{ enabled: true | false }`.

**Contrats fixés par ces tests (scaffold dû au GREEN)** — seuls symboles manquants à la gate
typecheck/lint (vérifié : avec ces déclarations posées temporairement puis retirées, `tsc -p
tsconfig.server.json` et `eslint` sur les fichiers de la tranche sont verts) :

- `src/app/core/models/upload.model.ts` : `UploadTicketSchema`, `UploadAvailabilitySchema`,
  `CreateUploadInput` (`{ purpose, contentType, size }`), `UploadPurpose`, `UploadContentType`.
- `server/images/upload-store.ts` : `UploadIdSchema`/`UploadId`, `NewUpload` (`id, ownerId, purpose,
contentType, byteSize, createdAt: Date, expiresAt: Date`), `StoredUpload` (+ `status`,
  `attachedAt: Date | null`), `UploadStore` (`create`, `claim({ id, ownerId, purpose, now })` →
  `StoredUpload | null`, `countPending(owner, now)`, `purgeExpiredPending(now, limit)` → nombre,
  `listOwnedBy(owner)`, `remove(id)`), `createInMemoryUploadStore()`.
- `server/db/drizzle-upload-store.ts` : `createDrizzleUploadStore(db: AppDatabase)`.
- `server/images/image-storage.ts` : `ImageStorage` réduit en T1 à `presignPut({ key, contentType,
byteSize })` → `{ url }` (la doublure l'implémente ; T2 l'élargit avec elle).
- `server/images/r2-image-storage.ts` : `createR2ImageStorage({ r2, fetch })`, date de signature lue
  sur `Date` (pas d'option `datetime` exposée).
- `server/images/photo-library.ts` : `createPhotoLibrary({ storage, uploads, clock, publicBaseUrl })`.
- `server/env.ts` : `ServerEnv.r2` ; `server/app.ts` : `AppDeps.photos` **optionnel**
  (`photos?: PhotoLibrary | undefined`) pour que `buildTestApp`, `buildAuthApp` et `compose` restent
  valides sans adaptation.
- Routes : `POST /api/uploads` validé par `jsonBodyMatching` (415 hors JSON) ; `GET
/api/uploads/availability` appelé avec session (le test ne tranche pas l'accès anonyme).
- Non asserté : la valeur de `ticket.expiresAt` (URL à 300 s ou ticket à 3 h, le plan ne tranche pas).

**Preuve RED** — `pnpm test:server` le 2026-11-09 18:11 : `Test Files 6 failed | 27 passed (33)`,
`Tests 42 failed | 802 passed (844)`. Échecs d'assertion : `env.spec.ts` 32 (`r2` absent, aucune
levée), `migrations.spec.ts` 7 (`uploads` absente), `compose.spec.ts` 3 (404 au lieu de 201 /
`{ enabled }`). Trois fichiers ne se chargent pas faute des modules applicatifs ci-dessus
(`upload-store.spec.ts` 38 tests, `r2-image-storage.spec.ts` 10, `uploads.spec.ts` 32 — 80 tests
non collectés), qui tomberont en assertion dès le scaffold posé. Aucune suite existante en échec
(802 verts). `pnpm test:server:quick` : 35 failed | 590 passed | 199 skipped (824). `pnpm
typecheck` : 23 erreurs, `pnpm lint` : 197 erreurs `no-unsafe-*`, toutes dans les fichiers de la
tranche et dérivées des modules absents. `pnpm format:check` vert. Front non touché.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 18:11, 42 failed / 844 total).

#### Compléments après GREEN (tranche 1)

Décisions de la session principale fixées par test, sans nouveau RED attendu :

- `GET /api/uploads/availability` est **public** : les deux tests `annonce sans session…`
  (`uploads.spec.ts`, avec et sans `photos`) et `compose.spec.ts › annonce sans session l'envoi de
photo avec | sans R2 configuré` appellent la route sans cookie.
- `ticket.expiresAt` = expiration de l'URL présignée : `expiresAt = now + 300 s` (ISO) dans `rend une
autorisation conforme au contrat partagé…`. La ligne `uploads` reste à now + 3 h.
- Ordre des refus sans R2 : `401 sans session, avant de dire l'envoi indisponible` et `400 pour un
corps invalide, avant de dire l'envoi indisponible` (session → validation → 503).
- **Risque accepté** : le plafond de 10 envois en attente n'est pas atomique (lecture du compte puis
  insertion) ; des demandes concurrentes d'un même membre peuvent le dépasser de quelques unités,
  borné par le débit de 20 demandes/min/IP. Pas de test de concurrence.

**Décision de diffusion — contrat changé (RED)** : avec `R2_PUBLIC_BASE_URL =
https://recetteflix.nedellec-julien.fr/photos`, `env.ts` refusait la configuration décidée
(« origine https seule »). Le test `refuse une base publique avec un chemin` encodait un contrat
devenu faux : il est remplacé par `accepte une base publique sous un chemin de l'application, sans
barre finale`. Les refus `/` final, `…/photos/`, fragment, requête, `http:` et non-URL restent.
`withPhotos` sert désormais sous `${TEST_ORIGIN}/photos` (même origine que l'app) : les assertions
`publicUrl = <base>/recipes|avatars/<id>.<ext>` restent vertes, la concaténation de `photo-library`
gère la base à chemin. `compose.spec.ts` utilise la base décidée (`publicUrl =
https://recetteflix.nedellec-julien.fr/photos/recipes/<id>.webp`).

GREEN dû : `R2_PUBLIC_BASE_URL` = `https:`, chemin facultatif sans `/` final, ni requête ni
fragment. La classification hébergée/externe de T2 devra comparer origine + chemin de base.

Preuve RED — `pnpm test:server` le 2026-11-09 18:42 : 3 failed / 928 total (925 passed). Les trois
échecs viennent de `parseEnv`, qui refuse la base décidée (`Configuration invalide —
R2_PUBLIC_BASE_URL: origine https seule attendue`) : `env.spec.ts › accepte une base publique sous
un chemin…`, `compose.spec.ts › signe en local…` et `› annonce sans session… avec R2 configuré`.
`pnpm test` : 936 / 936. `pnpm typecheck`, `pnpm lint` et `pnpm format:check` sont verts.

**Mutations** : chaque fichier applicatif est muté seul, la suite ciblée est lancée, puis le fichier
est restauré (`cp -f`). Colonnes md5 : avant / mutant / restauré, 8 premiers caractères. Après la
campagne, les md5 de tous les fichiers applicatifs sont identiques à ceux d'avant (`md5sum -c`) et
le `git diff --stat` applicatif a les mêmes comptes. Aucun survivant. Pour M9 et M13, la liste des
tests qui échouent contient aussi le test RED ci-dessus ; chacun a un autre test qui le tue
(`… avec une barre finale`, `transmet le groupe R2 complet…`).

| Mutant                                        | Fichier                               | avant    | mutant   | restauré | Issue | Suite ciblée    | Tué par (3 premiers) |
| --------------------------------------------- | ------------------------------------- | -------- | -------- | -------- | ----- | --------------- | -------------------- |
| M1 clé client acceptée (schéma non strict)    | `src/app/core/models/upload.model.ts` | 086e7e24 | 270f7c49 | 086e7e24 | tué   | Tests 2 failed  | 32 passed (34)       | × 400 pour une clé choisie par le client, sans rien autoriser 114ms ; × 400 pour un propriétaire choisi par le client, sans rien autoriser 111ms                                                                                                                                                                          |
| M1b clé tirée sans uuid serveur (tmp/<owner>) | `server/images/photo-library.ts`      | 7683e4c3 | 58c688ab | 7683e4c3 | tué   | Tests 2 failed  | 32 passed (34)       | × rend une autorisation conforme au contrat partagé, vers une clé temporaire tirée par le serveur 186ms ; × ne laisse fuir ni l’identifiant ni l’adresse du membre dans l’autorisation 110ms                                                                                                                              |
| M2 X-Amz-Expires absent (86400)               | `server/images/r2-image-storage.ts`   | fcd74498 | 21edd0ad | fcd74498 | tué   | Tests 4 failed  | 14 passed (18)       | × expire au bout de 300 secondes 9ms ; × reproduit une signature connue pour des entrées figées 4ms ; × signe en local, sans réseau, une autorisation d’envoi vers le bucket R2 configuré 4ms                                                                                                                             |
| M3 allHeaders retiré                          | `server/images/r2-image-storage.ts`   | fcd74498 | 6c003f3b | fcd74498 | tué   | Tests 4 failed  | 6 passed (10)        | × signe le type, la taille, l’hôte et l’écriture unique 7ms ; × produit la signature SigV4 attendue pour un PUT WebP avec ses en-têtes signés 7ms ; × produit la signature SigV4 attendue pour un PUT JPEG plus lourd avec ses en-têtes signés 3ms                                                                        |
| M4 secret dans la réponse                     | `server/images/r2-image-storage.ts`   | fcd74498 | 0be51e4d | fcd74498 | tué   | Tests 1 failed  | 9 passed (10)        | × n’expose jamais la clé secrète dans l’autorisation rendue 10ms                                                                                                                                                                                                                                                          |
| M5a plafond > au lieu de >=                   | `server/images/photo-library.ts`      | 7683e4c3 | c36b2ae1 | 7683e4c3 | tué   | Tests 1 failed  | 33 passed (34)       | × 429 TOO_MANY_PENDING_UPLOADS au 11ᵉ envoi en attente du membre 114ms                                                                                                                                                                                                                                                    |
| M5b plafond >= 9                              | `server/images/photo-library.ts`      | 7683e4c3 | 2fd7b6f5 | 7683e4c3 | tué   | Tests 4 failed  | 30 passed (34)       | × 429 TOO_MANY_PENDING_UPLOADS au 11ᵉ envoi en attente du membre 111ms ; × accepte à nouveau une demande une fois les envois en attente expirés 107ms ; × compte chaque membre à part 105ms                                                                                                                               |
| M6 débit retiré                               | `server/images/upload-routes.ts`      | a9b7bab4 | 924289ed | a9b7bab4 | tué   | Tests 1 failed  | 33 passed (34)       | × 429 avec Retry-After à la 21ᵉ demande de la minute depuis la même adresse 305ms                                                                                                                                                                                                                                         |
| M7 requireUser retiré                         | `server/images/upload-routes.ts`      | a9b7bab4 | 10bb1e07 | a9b7bab4 | tué   | Tests 16 failed | 18 passed (34)       | × rend une autorisation conforme au contrat partagé, vers une clé temporaire tirée par le serveur 166ms ; × annonce pour une photo de recette WebP l’adresse publique définitive sur le domaine des photos 105ms ; × annonce pour une photo de recette JPEG l’adresse publique définitive sur le domaine des photos 101ms |
| M8a 503 avant validation                      | `server/images/upload-routes.ts`      | a9b7bab4 | ca7de057 | a9b7bab4 | tué   | Tests 1 failed  | 33 passed (34)       | × 400 pour un corps invalide, avant de dire l’envoi indisponible 99ms                                                                                                                                                                                                                                                     |
| M8b 503 avant session                         | `server/images/upload-routes.ts`      | a9b7bab4 | 78f4e9ef | a9b7bab4 | tué   | Tests 2 failed  | 32 passed (34)       | × 401 sans session, avant de dire l’envoi indisponible 99ms ; × 400 pour un corps invalide, avant de dire l’envoi indisponible 95ms                                                                                                                                                                                       |
| M9 base publique avec / final acceptée        | `server/env.ts`                       | 619928b0 | e6476b53 | 619928b0 | tué   | Tests 2 failed  | 93 passed (95)       | × refuse une base publique avec une barre finale 7ms ; × accepte une base publique sous un chemin de l’application, sans barre finale 1ms                                                                                                                                                                                 |
| M10 groupe R2 partiel accepté                 | `server/env.ts`                       | 619928b0 | 126939d0 | 619928b0 | tué   | Tests 17 failed | 78 passed (95)       | × lève en citant R2_ACCOUNT_ID 7ms ; × lève en citant R2_ACCESS_KEY_ID 1ms ; × lève en citant R2_SECRET_ACCESS_KEY 0ms                                                                                                                                                                                                    |
| M11a purge des attached (mémoire)             | `server/images/upload-store.ts`       | d45e33db | 46805786 | d45e33db | tué   | Tests 1 failed  | 37 passed (38)       | × épargne les envois associés et ceux encore valides 8ms                                                                                                                                                                                                                                                                  |
| M11b purge des attached (Drizzle)             | `server/db/drizzle-upload-store.ts`   | ebc7589b | d7a1974b | ebc7589b | tué   | Tests 1 failed  | 37 passed (38)       | × épargne les envois associés et ceux encore valides 345ms                                                                                                                                                                                                                                                                |
| M12a claim tout usage (mémoire)               | `server/images/upload-store.ts`       | d45e33db | 83279918 | d45e33db | tué   | Tests 1 failed  | 37 passed (38)       | × refuse la réclamation pour un autre usage, envoi laissé en attente 6ms                                                                                                                                                                                                                                                  |
| M12b claim tout usage (Drizzle)               | `server/db/drizzle-upload-store.ts`   | ebc7589b | 7dd550b1 | ebc7589b | tué   | Tests 1 failed  | 37 passed (38)       | × refuse la réclamation pour un autre usage, envoi laissé en attente 327ms                                                                                                                                                                                                                                                |
| M13 hôte .eu. sans R2_JURISDICTION            | `server/env.ts`                       | 619928b0 | a910dbe2 | 619928b0 | tué   | Tests 2 failed  | 93 passed (95)       | × transmet le groupe R2 complet avec le point d’accès S3 du compte 9ms ; × accepte une base publique sous un chemin de l’application, sans barre finale 1ms                                                                                                                                                               |

### Décision de diffusion (2026-11-09) — amendement du plan

La zone DNS `nedellec-julien.fr` est chez Gandi (aucun domaine dans le compte Cloudflare) : un
domaine personnalisé R2 est impossible. **Les photos sont servies par l'application** :

- Le bucket reste **privé** (ni domaine personnalisé ni `r2.dev`).
- `R2_PUBLIC_BASE_URL` = `https://recetteflix.nedellec-julien.fr/photos` (même origine que l'app ;
  en preview, l'origine de la preview). La classification « hébergée / externe » d'`imageUrl`
  reste fondée sur ce préfixe.
- Route **`GET /photos/:kind/:file`** (rewrite Vercel `/photos/:path*` → la fonction, avant le
  repli SPA), ajoutée en **T2** : `kind` ∈ `recipes | avatars` uniquement (jamais `tmp/`), `file`
  = `<uuid>.(webp|jpg)` validé par schéma ; lecture R2 par GET signé côté serveur (`aws4fetch`),
  réponse en flux avec `Content-Type` de l'objet, `Cache-Control: public, max-age=31536000,
immutable` (clés jamais réécrites), `X-Content-Type-Options: nosniff`, 404 si absent ; pas de
  session requise (photos publiques comme les recettes) ; débit non limité (le CDN Vercel absorbe
  les relectures).
- CSP : `img-src 'self'` couvre les photos hébergées ; seul `connect-src` s'ouvre vers l'hôte R2
  pour l'envoi. La règle WAF `/tmp/` et le domaine personnalisé sortent du runbook ; le CORS du
  bucket (PUT depuis l'origine de l'app et des previews) reste nécessaire.

### Tranche 2 — une recette créée avec une photo envoyée l'affiche depuis R2 (CA2, CA3 création) + diffusion `GET /photos/:kind/:file`

Specs serveur (`pnpm test:server`). R2 doublé (`InMemoryImageStorage`) dans les parcours HTTP,
`fetch` enregistreur pour l'adaptateur, horloge réglable (`Clock`).

**Doublures et builders étendus (`server/testing/`)** :

- `upload-builder.ts` — `photoBytes(format, size = 245 760)` : en-tête réel (`webp` RIFF/WEBP/VP8,
  `jpeg` FF D8 FF E0/JFIF, `png`, `gif`, `svg`, `html`) puis remplissage jusqu'à `size`.
- `in-memory-image-storage.ts` — implémente tout le port : `head`, `readPrefix`, `copy` (ETag
  comparé, `source-missing` / `source-changed`), `delete`, `get` ; `receiveBrowserPut(ticket, bytes)`
  impose le type signé et l'écriture unique (`precondition-failed`), **pas** la taille (R2 ne
  documente pas son contrôle : seule la vérification serveur la garantit) ; `put(key, bytes, type)`
  pour déposer un objet ; inspection `keys`, `objectAt(key)`, `operations` (`{ op, key }` de chaque
  lecture/copie/suppression, présignature exclue).

**`server/images/image-format.spec.ts`** (`sniffImageType`) :

- `reconnaît un WebP | un JPEG | un PNG | un WebP de 12 octets tout juste | un JPEG de 12 octets tout juste`.
- `ne reconnaît aucune image dans` GIF, SVG, HTML, fichier vide, WebP tronqué à 11 octets, JPEG
  < 12 octets, `RIFF…WAVE`, RIFF sans `WEBP` en 8–11, `WEBP` hors position, début JPEG incomplet
  (`FF D8 00`), signature PNG altérée → `null`.

**`server/images/photo-keys.spec.ts`** :

- `finalKey` : recette/avatar × WebP/JPEG → `recipes|avatars/<id>.webp|jpg` (vert, T1).
- `classifyImageUrl(url, base)`, pour une base **sous un chemin** (`https://recetteflix.nedellec-julien.fr/photos`)
  **et** une base **origine seule** (`https://photos.example`) :
  - `hosted { purpose, id }` : recette/avatar × WebP/JPEG ; port 443 explicite et hôte en majuscules
    (adresse analysée, pas le texte).
  - `hosted-unknown` : `tmp/<id>`, `autre/x`, `recipes/pas-un-uuid.webp`, extension `.png`, sans
    extension, sous-dossier, requête `?v=2`, `recipes/../tmp/<id>`, `recipes/%2e%2e/tmp/<id>`, `<base>/`.
  - `external` : autre site, `<base>.evil.example/…`, `<base>@evil.example/…`, `<base>x/…`,
    `<base>-autres/…`, même adresse en `http:`, autre origine au même chemin.
- base sous chemin seulement : `<base>/../recipes/<id>.webp` et `<origine>/recipes/<id>.webp` → `external`.

**`server/images/r2-image-storage.spec.ts`** (`lecture, copie et suppression d'objets`, `Date` figée) :

- `head` : HEAD signé (`Credential=<keyId>/20261109/auto/s3/aws4_request`) sur `<endpoint>/<bucket>/<clé>`
  → `{ size, contentType, etag }` (ETag tel que reçu, guillemets compris) ; 404 → `null`.
- `readPrefix(key, 16)` : GET signé avec `Range: bytes=0-15` → octets reçus (206) ; 404 → `null`.
- `copy({ from, to, ifMatch })` : PUT sur la clé définitive, `x-amz-copy-source: /<bucket>/<from>`,
  `x-amz-copy-source-if-match`, tous deux signés → `copied` ; 412 → `source-changed` ; 404 → `source-missing`.
- `delete` : DELETE signé, 204 et 404 → résolu.
- `get` (diffusion) : GET signé → `{ body, contentType }` (octets intacts) ; 404 → `null`.
- panne, pour chacune des 5 opérations : 503 → `R2Failure` sans le secret dans le message ;
  erreur réseau → `R2Failure` avec `cause` = l'erreur d'origine.

**`server/images/uploads.spec.ts`** (`Création d'une recette avec une photo envoyée`) :

- `publie la recette avec sa photo WebP | JPEG copiée à son adresse définitive` — 201, `imageUrl =

<base>/recipes/<id>.webp|jpg`, objet définitif = octets et type envoyés, ticket `attached` (`attachedAt = now`).
- `publie une recette à photo externe comme avant, sans solliciter R2` — 201, `operations = []`.
- `422 pour` plus lourde / plus légère qu'annoncé (`IMAGE_TOO_LARGE`), HTML / JPEG / PNG annoncés
  WebP (`IMAGE_REJECTED`) — bucket vide (tmp supprimé), ticket supprimé, aucune recette.
- `422 UPLOAD_INCOMPLETE en gardant l'autorisation en attente` ; `accepte la recette une fois la photo envoyée`.
- `422 UPLOAD_NOT_FOUND` : photo d'un autre membre (son tmp et son ticket intacts), ticket expiré,
  ticket avatar (resté `pending`), avatar présenté sous `/recipes/<id>.webp`, `<base>/tmp/<id>`
  collée (aucune opération R2), adresse hébergée sans envoi, photo d'une recette publiée par un
  autre membre (objet gardé), seconde recette avec la même photo (objet et ticket `attached` gardés).
- `500, photo définitive et autorisation supprimées` — store dont `create` lève après association.

**`server/images/photo-serving.spec.ts`** (diffusion) :

- `sert, sans session, la photo d'une recette publiée à son adresse publique` — parcours complet :
  ticket → PUT → création → `GET <pathname de imageUrl>` → 200, octets envoyés.
- `sert une photo de recette | un avatar WebP | JPEG avec son type, en cache définitif et sans
détection de type` — 200, `Content-Type` de l'objet, `Cache-Control: public, max-age=31536000,
immutable`, `X-Content-Type-Options: nosniff`, octets exacts, une seule opération `get` sur la clé.
- `404 sans cache définitif pour une photo absente du bucket` — `application/problem+json`, pas d'`immutable`.
- `404 sans lire le bucket pour` (objets `tmp/<id>` **et** `recipes/<id>.webp` déposés, pour qu'une
  route qui les lirait soit prise) : `tmp/<id>`, `tmp/<id>.webp`, `banners/…`, `Recipes/…`,
  nom non uuid, `.png`, `.webp.html`, sans extension, sous-dossier, `%2e%2e%2Ftmp%2F<id>`,
  `%2E%2E/tmp/<id>`, `..%2Ftmp%2F<id>`, `..%5Ctmp%5C<id>`, nom vide, dossier seul — `operations = []`.
- `Diffusion des photos sans R2 configuré › 404 sans cache définitif`.

**`server/vercel/vercel-routing.spec.ts`** (test de configuration lisant `vercel.json`, validé par
schéma, + `restoreApiPath`, la fonction que `api/index.ts` applique à chaque requête) :

- `envoie /photos à la fonction avant le repli sur l'application` — réécriture `source:
'/photos/:path*'` présente, d'indice inférieur à celle vers `/index.html`, destination sous `/api`.
- `la fonction retrouve le chemin /photos demandé à partir de la réécriture (barres encodées | telles quelles)`
  — `:path*` de la destination remplacé par `recipes/<id>.webp`, puis `restoreApiPath` → `/photos/recipes/<id>.webp`.
- `garde l'API hors cache` — `/api/recipes` reçoit exactement `Cache-Control: no-store` (preuve que
  le comparateur de motifs fonctionne).
- `ne pose sur une photo aucun Cache-Control qui contredise le cache définitif de la fonction`.

**Décisions prises en RED** :

- **Sans R2 → 404** (pas 503) : `photos` absent signifie qu'aucune photo hébergée n'existe dans cet
  environnement (preview sans bucket, développement) ; c'est la même lecture que le plan pour une URL
  hébergée sans R2 (`UPLOAD_NOT_FOUND`, « inconnue ») ; un 503 inviterait à réessayer une ressource
  qui n'apparaîtra pas. Tout 404 de `/photos` est sans `immutable` (un 404 caché un an par le CDN
  survivrait à la configuration de R2).
- **Routage Vercel par test de configuration + `restoreApiPath`** plutôt qu'en étendant
  `check:vercel-function` : sans R2, la route rend 404 comme `notFound` — le script ne distinguerait
  pas « route atteinte » de « route absente » ; et il ne peut pas configurer R2 sans réseau. Le
  test vérifie la chaîne observable réécriture → fonction → chemin Hono. Contrat imposé : la
  destination `/photos` passe par `restoreApiPath` (renommable avec le test).
- **`ImageStorage.get(key) → { body: ReadableStream<Uint8Array>, contentType } | null`** ajouté au
  port pour la diffusion (le plan T2 ne listait que `head/readPrefix/copy/delete`).
- **Plus légère qu'annoncé → `IMAGE_TOO_LARGE`** : suit la règle du plan (`size === byte_size`, sinon
  `too-large`) ; libellé à revoir si le code doit dire « taille non conforme ».
- **Non écrit** — `URL hébergée sans photos → 422` (plan T2) : sans R2, `env.r2` (donc
  `R2_PUBLIC_BASE_URL`) est absent, l'API ne connaît aucune base et ne peut pas reconnaître une URL
  hébergée ; elle est classée externe et acceptée. **Trou de contrat signalé** : à trancher par
  `architect`/la session (dériver la base de l'origine de l'app même sans R2, ou retirer ce cas).

**Tests verts dès le RED, assumés** (gardes qui ne discriminent qu'une fois la route posée) : les 17
cas `404` de `photo-serving.spec.ts` (aujourd'hui `notFound`), `garde l'API hors cache` et `ne pose
sur une photo aucun Cache-Control…` (`vercel.json` actuel), `publie une recette à photo externe…`
(comportement inchangé), les 4 `finalKey`.

**Contrats fixés par ces tests (scaffold dû au GREEN)** — vérifié : avec ces déclarations posées
temporairement puis retirées (md5 identiques), `tsc -p tsconfig.server.json` est vert et `eslint`
sur les 8 fichiers de la tranche est vert :

- `server/images/image-storage.ts` : `ImageStorage` + `head(key) → ObjectHead | null`,
  `readPrefix(key, length) → Uint8Array | null`, `copy({ from, to, ifMatch }) → CopyOutcome`,
  `delete(key) → void`, `get(key) → StoredObject | null` ; types `ObjectHead { size, contentType,
etag }`, `CopyOutcome`, `StoredObject { body, contentType }` ; classe `R2Failure extends Error`.
- `server/images/image-format.ts` (neuf) : `sniffImageType(bytes)`.
- `server/images/photo-keys.ts` : `classifyImageUrl(url, base)`.

**Preuve RED** — `pnpm test:server` le 2026-11-09 18:54 : `Test Files 6 failed | 31 passed (37)`,
`Tests 95 failed | 952 passed (1047)`. Échecs par fichier : `photo-keys.spec.ts` 48
(`classifyImageUrl is not a function`, export absent), `r2-image-storage.spec.ts` 21 (méthodes du
port absentes de l'adaptateur), `uploads.spec.ts` 18 (assertions : `expected 201 to be 422`,
objet définitif `undefined`, ticket non supprimé), `photo-serving.spec.ts` 5 (`expected 404 to be
200`), `vercel-routing.spec.ts` 3 (`expected -1 to be greater than or equal to 0`, `aucune
réécriture /photos/:path*`). `image-format.spec.ts` ne se charge pas (`image-format.js` absent, 16
tests non collectés). Aucune suite existante en échec (952 verts, dont les 924 de T1 et le front non
touché). `pnpm typecheck` : 21 erreurs, `pnpm lint` : 43 erreurs `no-unsafe-*` /
`no-redundant-type-constituents`, toutes dans les fichiers de la tranche et dérivées des trois
modules ci-dessus. `pnpm format:check` vert.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 18:54, 95 failed / 1047 total).

#### Compléments après GREEN (tranche 2)

**RED — traversée encodée dans `restoreApiPath`** (`server/vercel/api-request.spec.ts`, `réécriture
__photo | __path : un chemin encodé ne sort jamais de /photos | /api`) : le paramètre est décodé une
fois, puis WHATWG URL normalise `%2e%2e` en `..` ; `/api?__photo=%252e%252e%2Fapi%2Frecipes` donne
aujourd'hui `/api/recipes`, `/api?__path=%252e%252e%2Fphotos%2F…` donne `/photos/…`. Cas : `%252e%252e`,
`%252E%252E`, `.%252e`, `%252e.` (rouges, 4 × 2 réécritures) et `..%252f..` en un seul segment (vert :
WHATWG ne décode pas `%2f`, garde). Attendu : chemin resté sous sa racine, sinon ramené à `/api`
(prédicat `toSatisfy`, la forme exacte du correctif n'est pas imposée).

**Couverture ajoutée sur le comportement livré** (verte, prouvée par mutation ci-dessous) :

- `api-request.spec.ts` : `rattache chaque réécriture à sa racine /photos | /api` ; `ramène à /api une
réécriture de photo vide`.
- `photo-keys.spec.ts` (×2 bases) : `hosted-unknown` pour un fragment ajouté et pour des identifiants
  `ana:secret@` devant l'hôte.
- `r2-image-storage.spec.ts` : `head` lève `R2Failure` pour un objet sans taille, sans ETag, à la
  taille illisible ; `get` lève `R2Failure` pour une réponse 200 sans contenu.
- `uploads.spec.ts` (doublures locales sous-classant `InMemoryImageStorage` ; `withPhotos` accepte
  désormais `storage`) : `422 UPLOAD_INCOMPLETE si l'objet disparaît entre son examen et sa lecture`
  (ticket resté `pending`) ; `422 UPLOAD_NOT_FOUND quand la copie rend source-changed | source-missing`
  (bucket vide, ticket supprimé, aucune recette) ; `signale l'échec de la libération avec celui de
l'enregistrement, sans l'avaler` (500, erreur journalisée portant `errors: [échec du store, échec
R2]`). La construction du store défaillant est factorisée (`storeFailingOnCreate`), sans changer
  d'assertion.

**Mutations** : chaque fichier applicatif est muté seul, la suite ciblée est lancée, puis le fichier
est restauré (`cp -f`). Après la campagne, les md5 des 8 fichiers applicatifs sont identiques à ceux
d'avant (`md5sum -c`) et le `git diff --stat` applicatif est identique (`diff` vide). Aucun
survivant. Pour M14, la suite ciblée contient aussi les 8 RED ci-dessus ; le mutant est tué par
`ramène à /api une réécriture de photo vide`.

| Mutant                                   | Fichier                             | avant    | mutant   | restauré | Issue | Suite ciblée    | Tué par (3 premiers) |
| ---------------------------------------- | ----------------------------------- | -------- | -------- | -------- | ----- | --------------- | -------------------- |
| M1 classifyImageUrl en startsWith        | `server/images/photo-keys.ts`       | e70cf4a9 | 86abe828 | e70cf4a9 | tué   | Tests 7 failed  | 49 passed (56)       |
| M2 lecture R2 avant validation de la clé | `server/images/photo-library.ts`    | 47f9625a | 2b23c715 | 47f9625a | tué   | Tests 12 failed | 10 passed (22)       |
| M3 immutable sur un 404                  | `server/app.ts`                     | eea10f88 | 0f89875c | eea10f88 | tué   | Tests 14 failed | 8 passed (22)        |
| M4 tmp non supprimé après refus          | `server/images/photo-library.ts`    | 47f9625a | 9fa15ec3 | 47f9625a | tué   | Tests 5 failed  | 52 passed (57)       |
| M5 réclamation avant les vérifications   | `server/images/photo-library.ts`    | 47f9625a | 77b19233 | 47f9625a | tué   | Tests 11 failed | 46 passed (57)       |
| M6a copie sans if-match (bibliothèque)   | `server/images/photo-library.ts`    | 47f9625a | 86667b90 | 47f9625a | tué   | Tests 7 failed  | 50 passed (57)       |
| M6b copie sans if-match (adaptateur)     | `server/images/r2-image-storage.ts` | 55606be5 | 4f977d92 | 55606be5 | tué   | Tests 1 failed  | 34 passed (35)       |
| M7 fragment et identifiants ignorés      | `server/images/photo-keys.ts`       | e70cf4a9 | c829f40f | e70cf4a9 | tué   | Tests 4 failed  | 52 passed (56)       |
| M8a head sans ETag toléré                | `server/images/r2-image-storage.ts` | 55606be5 | 28d5c0b6 | 55606be5 | tué   | Tests 1 failed  | 34 passed (35)       |
| M8b head sans taille tolérée             | `server/images/r2-image-storage.ts` | 55606be5 | f0d4a886 | 55606be5 | tué   | Tests 2 failed  | 33 passed (35)       |
| M9 get sans corps → absent               | `server/images/r2-image-storage.ts` | 55606be5 | 2a1f9b41 | 55606be5 | tué   | Tests 1 failed  | 34 passed (35)       |
| M10 objet disparu → refus définitif      | `server/images/photo-library.ts`    | 47f9625a | 9777c48d | 47f9625a | tué   | Tests 1 failed  | 56 passed (57)       |
| M11 ticket gardé après copie refusée     | `server/images/photo-library.ts`    | 47f9625a | 80b827b0 | 47f9625a | tué   | Tests 2 failed  | 55 passed (57)       |
| M12 tmp gardé après copie refusée        | `server/images/photo-library.ts`    | 47f9625a | ce0d8179 | 47f9625a | tué   | Tests 2 failed  | 55 passed (57)       |
| M13 échec de libération avalé            | `server/app.ts`                     | eea10f88 | 2f02d8ec | eea10f88 | tué   | Tests 1 failed  | 56 passed (57)       |
| M14 réécriture vide ramenée à sa racine  | `server/vercel/api-request.ts`      | 8d087bbb | 8d641328 | 8d087bbb | tué   | Tests 9 failed  | 14 passed (23)       |

**Preuve RED** — `pnpm test:server` le 2026-11-09 19:23 : `Test Files 1 failed | 36 passed (37)`,
`Tests 8 failed | 1080 passed (1088)`. Les 8 échecs sont tous dans `api-request.spec.ts` (traversée
encodée, assertion `toSatisfy` : chemin hors racine). Aucune autre suite en échec. `pnpm typecheck`,
`pnpm lint` et `pnpm format:check` sont verts.

Tous les tests de ce complément échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 19:23, 8 failed / 1088 total).

### Tranche 3 — envoyer une photo depuis la fenêtre de création (CA6, CA8, CA9 côté front)

Specs front (`pnpm test`, zoneless, jsdom). Frontières doublées : HTTP (`HttpTestingController`,
API **et** PUT R2), encodage navigateur (`ImageEncoder`, absent de jsdom), URL `blob:`
(`URL.createObjectURL`/`revokeObjectURL`, absentes de jsdom). Facade, reducer, gateway HTTP et
composants tournent pour de vrai.

**Doublures et builders partagés (neufs, `src/app/features/uploads/testing/`)** :

- `fake-image-encoder.ts` — `FakeImageEncoder extends ImageEncoder` : retient chaque appel
  (`calls: { file, target }[]`), `producing((file, target) => EncodedImage | Error)` ;
  `encodedImage(size, contentType = 'image/webp')` ; `aPhotoFile(name, size)` (JPEG).
- `object-urls.ts` — `fakeObjectUrls()` → `{ created, revoke (vi.fn), restore }` :
  `blob:http://localhost/photo-<n>`.
- `upload-http.ts` — `AVAILABILITY`, `REQUEST_TICKET`, `anUploadTicket(n, overrides)` (validé par
  `UploadTicketSchema`, PUT vers l'hôte R2 du compte, `publicUrl = https://recetteflix.test/photos/recipes/<id>.webp`),
  `toR2(ticket)`, `anyPutToR2`, `announcedSize(req)`.
- `stub-image-upload.gateway.ts` — `StubImageUploadGateway` : disponibilité `{ enabled: true }`
  immédiate, envoi en erreur ; pour les écrans qui affichent le champ sans l'exercer.

**`features/uploads/domain/image-sizing.spec.ts`** (pur) :

- `réduit un paysage | un portrait | un carré | une photo 4032 × 3024 | un panorama 9000 × 2000 |
une image de 1600 × 900` → `fitWithin(w, h, 1600)` = `1600 × 1200`, `1200 × 1600`, `1600 × 1600`,
  `1600 × 1200`, `1600 × 356` (arrondi au plus proche), inchangée.
- `n'agrandit pas` 800 × 600, 512 × 512 ; `garde au moins un pixel` (10 000 × 1 → 1600 × 1, 3 × 20 000 →
  1 × 1600) ; `suit la limite demandée` (512 → 512 × 384).
- `centerSquare` : 4000 × 3000 → `{ x: 500, y: 0, size: 3000 }`, portrait, carré ; marge impaire →
  `x` entier ∈ {0, 1}.
- `QUALITY_STEPS` = `[0.82, 0.72, 0.6]`.

**`features/uploads/domain/upload-state.spec.ts`** (pur, entrées gelées) :

- 11 transitions : `chosen` depuis repos / prête / échec / envoi en cours → `preparing` ;
  `progress(0)` depuis `preparing` → `uploading{0}` ; `progress` ; `sent` → `ready{uploadId,
publicUrl, previewUrl, bytes}` ; `failed` depuis `preparing` / `uploading` ; `reset` → `idle`.
- 8 événements hors séquence ignorés (même référence rendue).
- `uploadFailureMessage` : voir libellés ci-dessous.

**`features/uploads/infra/http-image-upload.gateway.spec.ts`** (intercepteur de session réel) :

- disponibilité `{ enabled }` rendue telle quelle ; hors contrat → `ZodError`.
- autorisation : `POST /api/uploads` avec `{ purpose, contentType, size }` → ticket ; `ZodError` pour
  `uploadUrl` http, `id` non uuid, en-tête en trop (`cookie`), `publicUrl` absente ; refus 503 propagé.
- dépôt : `PUT ticket.uploadUrl`, corps = le `Blob`, `withCredentials === false`, en-têtes **exactement**
  `content-type`, `if-none-match` (aucun `authorization`/`cookie`) ; `reportUploadProgress === true` ;
  événements `[{ progress 0 }, { progress 0.5 }, { sent }]` ; 401 du stockage → `HttpErrorResponse`
  et session **toujours** `authenticated` (l'intercepteur ne la ferme pas).

**`features/uploads/image-upload.facade.spec.ts`** (facade dans un `EnvironmentInjector` enfant,
détruit pour simuler l'hôte) :

- nominal : `preparing` synchrone → encodeur appelé une fois `{ fit: 'within', edge: 1600, quality:
0.82 }` → ticket `{ recipe, image/webp, 319 488 }` → PUT du blob encodé → `uploading{0}`,
  `uploading{0.5}` → `ready` (`uploadId`, `publicUrl` du ticket, `previewUrl` = une URL `blob:` créée,
  `bytes`).
- repli JPEG : type annoncé = celui rendu par l'encodeur.
- paliers : 0,82 trop lourd, 0,72 = 1 572 864 o pile → envoyé, 0,6 jamais tenté ; trop lourd aux
  trois paliers → `failed{ too-large, bytes: 1 699 840, maxBytes: 1 572 864 }`, aucun ticket ni PUT.
- encodeur qui rejette → `failed{ unreadable }`, aucun appel HTTP.
- refus du ticket : 503 → `unavailable`, 429 / 400 → `rejected`, réseau → `network` (aucun PUT) ;
  refus du dépôt : 403 / 412 → `rejected`, réseau → `network`.
- seconde photo pendant le PUT → PUT précédent `cancelled`, `ready` sur le second ticket ; deux choix
  coup sur coup → seul le second aboutit (`ready`, 300 000 o), tout PUT du premier annulé.
- `blob:` : remplacé → révoqué, courant gardé, aucune autre URL créée non révoquée ; `reset()` →
  `idle` + révocation ; destruction de l'hôte → toutes les URL créées révoquées.

**`shared/ui/image-picker.spec.ts`** (entrées `state`, `label`, `previewAlt`, `available` ; sorties
`fileChosen`, `cleared` ; axe WCAG 2.2 AA sans contraste) :

- champ `type="file"`, `accept="image/*"`, nommé par `label`, premier arrêt de tabulation ; fichier
  choisi → `fileChosen(file)` une fois.
- `preparing` → « Préparation de la photo… » ; `uploading` → `progressbar` « Envoi de la photo »,
  `aria-valuenow="42"`, texte « Envoi : 42 % » ; mise à jour 0 → 50.
- `ready` → `img` nommée `previewAlt`, `src` = aperçu, « 312 Ko », bouton « Retirer la photo » →
  `cleared`.
- `failed` → une seule alerte (`role="alert"`, rendue seulement en échec) au texte du message, champ
  toujours présent ; `available = false` → message d'indisponibilité, aucun `input[type=file]`.
- axe sans violation au repos / en envoi / avec aperçu / après échec (élément attendu présent).

**`features/uploads/ui/photo-upload-field.spec.ts`** (facade, gateway HTTP et picker réels) :

- disponible → champ « Envoyer une photo » ; `{ enabled: false }`, 500 ou panne réseau sur
  `availability` → message d'indisponibilité, aucun champ.
- envoi : barre à 42 % pendant le PUT, `uploaded` non émis avant la fin puis émis une fois
  `{ uploadId, publicUrl }` ; aperçu `alt` « Aperçu de la photo choisie », « 312 Ko ».
- trop lourde → alerte, aucun ticket ni PUT, `uploaded` jamais émis.
- « Retirer la photo » → `cleared`, aperçu retiré, URL révoquée, champ de nouveau proposé ;
  destruction du champ → URL révoquée ; axe sans violation photo envoyée.

**`components/add-recipe-modal/add-recipe-modal.spec.ts`** (neuf ; app entière par
`openAccountApp` — `appConfig.providers` + `ImageEncoder` doublé ; la disponibilité est répondue à
l'arrivée) :

- `publie la recette avec l'adresse définitive de la photo envoyée` — import Marmiton, envoi, publication :
  `imageUrl` du `POST /api/recipes` = `ticket.publicUrl`.
- `montre l'aperçu local…` — images du dialogue : contient l'URL `blob:`, jamais `publicUrl`.
- `publie l'adresse saisie à la main à la place de la photo envoyée` — URL externe tapée → postée.
- `garde la saisie d'adresse seule quand l'envoi de photo est indisponible` — message, pas de champ
  photo, champ URL présent.
- `explique le refus <code> et garde la fenêtre remplie` — 422 `IMAGE_TOO_LARGE | IMAGE_REJECTED |
UPLOAD_NOT_FOUND | UPLOAD_INCOMPLETE` → alertes globales = `[message]`, dialogue ouvert, titre
  conservé.

**Libellés fixés par ce RED** :

| Cas                                   | Texte                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------- |
| trop lourde (navigateur)              | `Photo trop lourde : <Ko> Ko après optimisation, la limite est de <Ko> Ko.` |
| illisible                             | `Format de photo illisible. Choisissez une image JPEG, PNG ou WebP.`        |
| indisponible                          | `L’envoi de photo est indisponible, collez une URL.`                        |
| refus (ticket 400/429, dépôt 403/412) | `La photo a été refusée. Réessayez avec une autre image.`                   |
| réseau                                | `L’envoi de la photo a échoué. Vérifiez votre réseau et réessayez.`         |
| 422 `IMAGE_TOO_LARGE`                 | `La photo reçue ne correspond pas à celle envoyée.`                         |
| 422 `IMAGE_REJECTED`                  | `La photo a été refusée : ce n’est pas une image JPEG ou WebP valide.`      |
| 422 `UPLOAD_NOT_FOUND`                | `La photo envoyée n’est plus disponible. Envoyez-la à nouveau.`             |
| 422 `UPLOAD_INCOMPLETE`               | `La photo n’a pas fini d’arriver. Réessayez dans un instant.`               |

Ko = octets / 1024 (cas testés : multiples exacts). Autres libellés : champ « Envoyer une photo »,
barre « Envoi de la photo » + « Envoi : N % », « Préparation de la photo… », « N Ko », bouton
« Retirer la photo », aperçu « Aperçu de la photo choisie ».

**Contrats fixés (scaffold dû au GREEN)** — seuls symboles manquants à `pnpm typecheck` / `pnpm lint` :

- `features/uploads/domain/image-encoder.ts` : `abstract class ImageEncoder { encode(file: File,
target: EncodeTarget): Promise<EncodedImage> }`, `EncodeTarget { fit: 'within' | 'square'; edge;
quality }`, `EncodedImage { blob: Blob; contentType: UploadContentType }`.
- `features/uploads/domain/image-upload.gateway.ts` : `abstract class ImageUploadGateway {
availability(): Observable<UploadAvailability>; requestTicket(input: CreateUploadInput):
Observable<UploadTicket>; send(ticket, blob: Blob): Observable<UploadProgress> }`, `UploadProgress`.
- `features/uploads/infra/http-image-upload.gateway.ts` : `HttpImageUploadGateway` (option
  `reportUploadProgress: true` — `reportProgress` est déprécié en Angular 22).
- `features/uploads/domain/image-sizing.ts` : `fitWithin` → `{ width, height }`, `centerSquare` →
  `{ x, y, size }`, `QUALITY_STEPS`.
- `features/uploads/domain/upload-state.ts` : `UploadState` (discriminant `status`), `UploadFailure`
  (discriminant `kind` ; `too-large` porte `bytes`, `maxBytes`), `UploadEvent` (discriminant `type` :
  `chosen | progress | sent | failed | reset`), `INITIAL_UPLOAD`, `nextUploadState`,
  `uploadFailureMessage`.
- `features/uploads/image-upload.facade.ts` : `@Injectable()` `ImageUploadFacade` — `state`,
  `choose(file, purpose): void`, `reset(): void`, disponibilité lue par `GET /api/uploads/availability`.
- `features/uploads/ui/photo-upload-field.ts` : `PhotoUploadField` — entrées `purpose`, `label` ;
  sorties `uploaded({ uploadId, publicUrl })`, `cleared`.
- `shared/ui/image-picker.ts` : `ImagePicker` — entrées `state`, `label`, `previewAlt`, `available`
  (défaut `true`) ; sorties `fileChosen(File)`, `cleared`. Il dérive lui-même les textes (progression,
  poids, message) de `state` : les `computed` d'affichage du plan (§ 4) passent du champ au picker.
- `app.config.ts`, `add-recipe-modal.ts` (champ « Envoyer une photo » au-dessus de l'URL),
  `failureMessage` (422 par `code`).

**Sweep états seedés** : la fenêtre d'ajout monte désormais le champ photo, qui exige
`ImageUploadGateway` et `ImageEncoder` et lit la disponibilité. `grep` des suites qui montent la
vraie fenêtre (`/recettes/nouvelle` avec `app.routes`) : `app.spec.ts` seulement (les gardes et
`navbar`/`catalog-page`/`empty-catalogue` n'y testent que des liens ou une route factice). Les
suites sur `appConfig.providers` (`account-*`, `security-page`, `session-expired.interceptor`,
`favorites.store`) n'ouvrent pas la fenêtre. Aucune suite n'asserte un 422 avec `code` sur la création
(`recipe.service.spec.ts` : 422 sans corps → message générique, inchangé).

Adaptation mécanique : `src/app/app.spec.ts` — `bootAppAt` reçoit `StubImageUploadGateway` et
`FakeImageEncoder` (1 site, 4 imports), aucune valeur attendue modifiée, aucune assertion ajoutée ni
retirée. Le stub rend la disponibilité sans requête : aucune requête en vol ne retient `whenStable()`.

**Preuve** — le builder Angular refuse de compiler la suite tant qu'un module manque. Le RED est donc
pris avec un scaffold **inerte** posé temporairement (types et classes du contrat ci-dessus, méthodes
sans effet : gateway `NEVER`, reducer identité, messages vides, composants à gabarit vide), puis
retiré (fichiers supprimés, `git status` = seuls les fichiers de test). Avec le scaffold :
`pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts. Sans le scaffold : `tsc -p
tsconfig.spec.json` 23 erreurs, toutes `TS2307 Cannot find module` sur ces 8 modules ou `TS4112`
qui en dérive (doublures `override` sur une classe non résolue) ; `pnpm lint` 156 erreurs
`no-unsafe-*` dérivées ; `tsconfig.server.json` vert ; serveur non touché.

`pnpm test` (front, après `pnpm ng cache clean`, scaffold posé) : `Test Files 7 failed | 41 passed
(48)`, `Tests 94 failed | 946 passed (1040)` — 104 tests neufs dont 94 rouges : `image-sizing` 16,
`upload-state` 17, `facade` 17, `gateway` 12, `photo-upload-field` 9, `image-picker` 15,
`add-recipe-modal` 8. Nature : uniquement des assertions — `Expected one matching request for
criteria … found none` (gateway, facade, champ, fenêtre : disponibilité / ticket / PUT non émis),
`expected { … } to strictly equal { … }`, `expected '' to be '<libellé>'`, `Unable to find … label
"Envoyer une photo"` / `role "progressbar"…` ; aucune expiration de test, aucune erreur de zone ni
d'injection. Verts par construction (10) : les 8 événements ignorés et l'état initial du reducer, et
« part du repos » de la facade. Existants : 936 / 936 verts (`app.spec.ts` adapté compris).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 19:47, 94 failed / 1040 total).

#### Compléments après GREEN (tranche 3)

**Adaptation mécanique (état seedé)** : `features/account/testing/account-app.harness.ts` répond à
toute `GET /api/uploads/availability` en vol par `{ enabled: false }` dans `answerBackground`, à côté de
`LIST` et des favoris (1 site, 1 import). Cause : `my-recipes-page.spec.ts › invite à créer une
première recette…` ouvre la vraie fenêtre d'ajout, dont le champ photo lit la disponibilité ; la
requête en vol retenait `settle()` au-delà de 5 s. Aucune valeur attendue modifiée, aucune
assertion ajoutée ni retirée. Balayage des suites qui ouvrent la vraie fenêtre : `app.spec.ts`
(stub, déjà adapté), `add-recipe-modal.spec.ts` (répond lui-même à l'arrivée, avant `settle`),
`my-recipes-page.spec.ts` (harnais). Les suites d'authentification remplacent
`recettes/nouvelle` par une route vide (`auth-page.harness.ts`, gardes) ; `navbar`, `catalog-page`,
`empty-catalogue`, `return-url` n'assertent que des liens.

**Régression `withXhr()`** — `src/app/app.config.spec.ts` (neuf) : `envoie les requêtes par XHR pour
pouvoir suivre la progression du dépôt d'une photo` — `HttpBackend` résolu depuis
`appConfig.providers` est un `HttpXhrBackend` et pas un `FetchBackend`. Observable choisi : le
backend injecté, sans réseau et déterministe. Faire passer réellement un envoi à progression par le
backend de l'application exigerait un vrai XHR jsdom vers l'hôte R2 (réseau), et sous
`HttpTestingController` le backend est remplacé, ce qui masque justement `NG02824`.

**Tests ajoutés** :

- `add-recipe-modal.spec.ts` : `vide l'adresse de l'image quand on retire la photo envoyée` (URL
  = `''`) ; `garde l'adresse saisie à la main quand on retire ensuite la photo envoyée` (URL externe
  conservée).
- `image-upload.facade.spec.ts` : dépôt refusé `503 stockage indisponible` → `failed{ unavailable }`.
- `image-picker.spec.ts` : `transmet de nouveau le même fichier choisi une seconde fois` (champ vidé
  après chaque choix ; `userEvent.upload` ne redéclenche pas `change` pour une sélection identique,
  comme un navigateur).

**Mutations** : un fichier applicatif muté à la fois, suite ciblée `pnpm test --include …`, puis
restauration depuis une copie (script Python, chemins absolus). Après la campagne, `md5sum -c` des 12
fichiers applicatifs de la tranche est OK, et le `git diff --stat` applicatif est identique à celui
d'avant. Aucun survivant.

| Mutant                            | Fichier                               | avant    | mutant   | restauré | Issue | Suite ciblée  | Tué par                                                                 |
| --------------------------------- | ------------------------------------- | -------- | -------- | -------- | ----- | ------------- | ----------------------------------------------------------------------- |
| M1 `withXhr()` retiré             | `app.config.ts`                       | de0b20d2 | 95a9ef35 | de0b20d2 | tué   | 1 failed (1)  | envoie les requêtes par XHR…                                            |
| M2a `forgetPhoto` sans effet      | `add-recipe-modal.ts`                 | 040e79cc | 358baa02 | 040e79cc | tué   | 1 failed / 10 | vide l'adresse de l'image quand on retire la photo envoyée              |
| M2b `forgetPhoto` vide toute URL  | `add-recipe-modal.ts`                 | 040e79cc | 183dc517 | 040e79cc | tué   | 1 failed / 10 | garde l'adresse saisie à la main…                                       |
| M3 503 → `rejected`               | `image-upload.facade.ts`              | bedf38a2 | b0da9414 | bedf38a2 | tué   | 2 failed / 19 | autorisation 503 ; dépôt 503                                            |
| M4 champ fichier non vidé         | `shared/ui/image-picker.ts`           | 6c57f929 | 2a566baf | 6c57f929 | tué   | 1 failed / 16 | transmet de nouveau le même fichier…                                    |
| M5 `alt` de l'aperçu retiré       | `shared/ui/image-picker.ts`           | 6c57f929 | 37adbb1b | 6c57f929 | tué   | 4 failed / 25 | montre l'aperçu… ; envoie la photo choisie… ; retire la photo envoyée…  |
| M6 `withCredentials: true`        | `infra/http-image-upload.gateway.ts`  | 77b567e3 | d5b6309c | 77b567e3 | tué   | 1 failed / 12 | dépose la photo… sans cookie                                            |
| M7 en-tête `authorization` au PUT | `infra/http-image-upload.gateway.ts`  | 77b567e3 | de83ce29 | 77b567e3 | tué   | 1 failed / 12 | dépose la photo… avec ses seuls en-têtes signés                         |
| M8 révocation `blob:` retirée     | `image-upload.facade.ts`              | bedf38a2 | 1c8d96b7 | bedf38a2 | tué   | 5 failed / 28 | retire la photo… ; révoque l'aperçu quand le champ disparaît ; remplacé |
| M9 premier envoi non annulé       | `image-upload.facade.ts` (`mergeMap`) | bedf38a2 | 5fe50068 | bedf38a2 | tué   | 2 failed / 19 | abandonne l'envoi en cours… ; ne retient que la dernière…               |
| M10 palier 0,72 supprimé          | `domain/image-sizing.ts`              | 61e40c80 | 5bf23a56 | 61e40c80 | tué   | 3 failed / 35 | `QUALITY_STEPS` ; baisse la qualité palier par palier ; dernier palier  |
| M11 422 photo → message générique | `core/http/failure-message.ts`        | 29b42017 | ad85e167 | 29b42017 | tué   | 4 failed / 10 | explique le refus IMAGE_TOO_LARGE / IMAGE_REJECTED / UPLOAD_NOT_FOUND…  |

Gates finales (2026-11-09 20:13, après `pnpm ng cache clean`) : `pnpm test` 1045 passed / 1045
total (49 fichiers) ; `pnpm test:server:quick` 850 passed / 218 skipped (1068) ; `pnpm typecheck`,
`pnpm lint`, `pnpm format:check` verts.

### Tranche 4 — remplacer ou supprimer une recette supprime son ancienne photo (CA3, CA5 recette)

Fichier neuf : `server/images/recipe-photo-lifecycle.spec.ts` (routes `PUT|DELETE /api/recipes/:id`
par `app.request()`, `withPhotos({ clock, storage })`, store mémoire enveloppé d'une panne
déclenchable `storeWithFailingWrite()` — locale, l'état est partagé avec les recettes publiées avant
la panne ; doublure locale `FinalDeleteFailingStorage` qui rejette tout `delete` d'une clé
`recipes/`). Les photos passent par le vrai parcours (ticket → PUT navigateur → `POST /api/recipes`).
Le contrat de la fonction `PhotoLibrary.discard` n'est pas imposé : tout s'observe par la réponse,
les clés du bucket doublé, son journal d'opérations et l'inventaire `uploads`.

**Rouges (10)** :

- `remplace une photo hébergée par une autre et supprime l'ancienne, objet et inventaire` — 200,
  `imageUrl` = nouvelle adresse ; bucket = `[recipes/<nouvelle>.webp]` ; inventaire = la seule
  nouvelle ligne `attached` (`attachedAt` = T0).
- `remplace une photo hébergée par une adresse externe et supprime l'ancienne` — 200 ; bucket et
  inventaire vides.
- `remplace une adresse externe par une photo envoyée, sans rien supprimer d'autre` — 200 ; seule
  suppression R2 de l'écriture = `tmp/<nouvelle>` ; ligne `attached`.
- `refuse une nouvelle photo non conforme en gardant l'ancienne et la recette intactes` — page HTML
  annoncée WebP : 422 `IMAGE_REJECTED`, titre et `imageUrl` stockés inchangés, ancienne photo et sa
  ligne conservées.
- `422 UPLOAD_NOT_FOUND pour la photo d'une autre recette du membre, que celle-ci garde`
  (réutilisation) — recette cible inchangée, recette d'origine et objet intacts.
- `422 UPLOAD_NOT_FOUND pour la photo de la recette d'un autre membre, qui la garde` — idem, ligne
  de Bob `attached`.
- `supprime sa photo hébergée, objet et inventaire` — 200 `{ id }`, recette absente, bucket et
  inventaire vides.
- `libère la nouvelle photo associée et garde l'ancienne` — `store.update` en panne après
  l'association : 500 ; bucket = `[recipes/<ancienne>.webp]`, inventaire = la seule ancienne ligne
  (la nouvelle est supprimée, objet et ligne).
- `le remplacement | la suppression réussit, l'échec est signalé une fois par la seule clé et la
ligne reste` (×2) — R2 refuse la suppression : 200 (`imageUrl` externe / `{ id }` et recette
  absente) ; `console.error` appelé **une fois**, arguments exactement `[<message>, { key:
'recipes/<id>.webp' }]`, message sans email ni identifiant du membre ; ligne `attached` conservée.

**Gardes (11, vertes dès maintenant — elles cassent si l'implémentation déborde)** :

- `remplace une adresse externe par une autre sans solliciter R2` — aucune opération R2.
- `200 pour une adresse absente du corps | adresse hébergée renvoyée telle quelle` (×2) — aucune
  opération R2, ligne toujours `attached` (une ré-association de la photo actuelle rendrait 422).
- `ne sollicite pas R2 pour une recette à photo externe` (suppression).
- `ne supprime rien pour une recette de démonstration, que personne ne peut retirer` — 403, aucune
  opération R2.
- `403 pour le remplacement | la suppression, sans rien supprimer ni associer` (×2, Bob soumet sa
  propre photo en attente) — aucune opération R2 (ni `head` de la photo de Bob), photo d'Ana et
  ligne intactes, ticket de Bob `pending`.
- `pour le remplacement | la suppression, la photo de l'autre membre n'est jamais supprimée` (×2) —
  recette d'Ana semée par le store avec l'adresse de la photo de Bob : 200, objet et ligne de Bob
  intacts (`discard` filtré par propriétaire).
- `garde l'ancienne photo quand le remplacement | la suppression échoue` (×2) — `update`/`delete` en
  panne : 500, objet et ligne conservés (suppression seulement après l'écriture réussie).

**Balayage** : seules `uploads.spec.ts` et `photo-serving.spec.ts` montent l'application avec
`photos` ; aucune n'appelle `PUT|DELETE /api/recipes`. Les tests `PUT|DELETE` de `app.spec.ts`
tournent sans `photos` (R2 non configuré : aucune suppression, comportement inchangé). Aucune suite
existante à adapter. Pas de suite Postgres : aucune méthode de port nouvelle n'est exigée
(`listOwnedBy` + `remove` suffisent ; si le GREEN en ajoute une, la suite de contrat partagée
`upload-store.spec.ts` la couvre alors).

**Dette notée** : `FinalDeleteFailingStorage` existe aussi (paramétrée) dans `uploads.spec.ts` ;
3 tests dans 2 fichiers — candidate à une promotion dans `server/testing/` (décision `architect`).

**Sortie** — `pnpm test:server` le 2026-11-09 20:30 : `Test Files 1 failed | 37 passed (38)`,
`Tests 10 failed | 1099 passed (1109)`. Les 10 échecs sont tous dans
`recipe-photo-lifecycle.spec.ts` et sont des assertions comportementales (`expected 200 to be 422`,
bucket/inventaire non vidés, `console.error` appelé 0 fois) ; aucune erreur de harnais ; aucune
autre suite en échec. `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts (aucun scaffold
nécessaire).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 20:30, 10 failed / 1109 total).

#### Compléments après GREEN (tranche 4)

Décisions de la session principale (2026-11-09), jouées en RED dans
`server/images/recipe-photo-lifecycle.spec.ts` :

1. **Recette disparue entre lecture et écriture** — `store.update` rend `null` après l'association :
   `404 au remplacement, la nouvelle photo libérée et l'ancienne gardée` (bucket = l'ancienne clé,
   inventaire = l'ancienne ligne `attached`). Garde symétrique verte : `404 à la suppression, la
photo gardée` (`store.delete` rend `false`).
2. **Panne de l'inventaire après une écriture réussie** — `le remplacement | la suppression réussit
malgré la panne de listOwnedBy | remove, signalée une fois par la seule clé` (×4) : 200 / `{ id }`,
   `console.error` une fois avec `[<message>, { key }]` ; objet resté pour `listOwnedBy`, supprimé
   pour `remove` ; ligne `attached` conservée. Doublure locale `inventoryWithFailure()` (inventaire
   sain pour les constats, enveloppe en panne pour la bibliothèque).
3. **Contrat de log élargi (correction de contrat, égalité stricte conservée)** — l'assertion
   `[<message>, { key }]` du cas « R2 refuse la suppression » devient `[<message>, { key, status }]`
   quand R2 répond un statut, `{ key }` seul quand R2 est injoignable. La doublure
   `FinalDeleteFailingStorage` (qui levait une `R2Failure` construite à la main) est remplacée par
   `FinalDeleteThroughR2` : les suppressions de clés `recipes/` passent par le **vrai**
   `createR2ImageStorage` devant un `fetch` doublé (503, ou rejet `TypeError`) — le statut vient
   de l'adaptateur, sans imposer la forme de `R2Failure`. Cas : `{ statut 503, R2 injoignable } ×
{ remplacement, suppression }` ; seuls les deux cas 503 sont rouges.

**Tests ajoutés après mutation (survivants sans eux)** :

- `photo de profil portée par une recette › n'est jamais supprimée avec la recette qui la désigne
sous une adresse de recette` — avatar `attached` semé dans l'inventaire et le bucket, recette semée
  par le store avec `…/recipes/<id avatar>.webp` : 200, `avatars/<id>.webp` et sa ligne intacts (tue
  M1).
- `… sous son adresse d'avatar` — même scène avec `…/avatars/<id>.webp` : **rouge sur le GREEN
  livré** (`discard` supprime l'avatar, la cible ayant l'usage `avatar`). Constat hors des trois
  décisions : une route recette ne doit retirer que des photos d'usage `recipe` (pendant de `attach`
  à usage littéral). À trancher par la session principale ; inatteignable par l'API aujourd'hui
  (une telle adresse est refusée 422 à la création et au remplacement), donc défense en profondeur.
- `enregistre l'adresse canonique de la photo, quelle que soit la graphie envoyée` — hôte en
  majuscules soumis : `imageUrl` stockée = `publicUrl` du ticket (tue M2).

**Mutations** — un fichier applicatif muté à la fois (script Python, remplacement exact), suite
ciblée `vitest run server/images/recipe-photo-lifecycle.spec.ts`, restauration `command cp -f`
depuis une copie du scratchpad. Ligne de base de la suite : 8 failed / 32 (les RED ci-dessous).
« Tué par » = tests rouges sous le mutant et verts sur la ligne de base. Après la campagne :
`md5sum -c` OK sur les 2 fichiers, `git diff --stat` applicatif identique (`diff` vide).

| Mutant                                       | Fichier                          | avant    | mutant   | restauré | Issue | Suite ciblée   | Tué par                                                                         |
| -------------------------------------------- | -------------------------------- | -------- | -------- | -------- | ----- | -------------- | ------------------------------------------------------------------------------- |
| M1 condition d'usage retirée dans `discard`  | `server/images/photo-library.ts` | 5b013470 | d9c6f421 | 5b013470 | tué   | 9 failed / 32  | … sous une adresse de recette                                                   |
| M2 URL envoyée stockée au lieu de canonique  | `server/app.ts`                  | 91ee9710 | 84011fd1 | 91ee9710 | tué   | 9 failed / 32  | enregistre l'adresse canonique…                                                 |
| M3 `discard` avant la mise à jour            | `server/app.ts`                  | 91ee9710 | e13f4e77 | 91ee9710 | tué   | 10 failed / 32 | garde l'ancienne photo quand le remplacement échoue ; libère la nouvelle photo… |
| M4 `discard` sans filtre propriétaire        | `server/images/photo-library.ts` | 5b013470 | 28371006 | 5b013470 | tué   | 11 failed / 32 | photo de l'autre membre (×2) ; … sous une adresse de recette                    |
| M5 `attach` avant le contrôle d'auteur       | `server/app.ts`                  | 91ee9710 | 241b8912 | 91ee9710 | tué   | 14 failed / 32 | 403 pour le remplacement… ; refuse une nouvelle photo non conforme… ; +4        |
| M6 `DELETE` : `discard` avant `store.delete` | `server/app.ts`                  | 91ee9710 | 3cc0c263 | 91ee9710 | tué   | 10 failed / 32 | garde l'ancienne photo quand la suppression échoue ; 404 à la suppression…      |

**Sortie** — `pnpm test:server` le 2026-11-09 20:44 : `Test Files 1 failed | 37 passed (38)`,
`Tests 8 failed | 1112 passed (1120)`. Les 8 échecs sont dans `recipe-photo-lifecycle.spec.ts`,
tous des assertions : décision 1 (1, `expected [ …(2) ] to deeply equal [ Array(1) ]`), décision 2
(4, `expected 500 to be 200`), décision 3 (2, `[<message>, { key }]` reçu au lieu de `{ key,
status: 503 }`), avatar sous son adresse (1, bucket vidé). Toutes les autres suites vertes.
`pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts ; grep d'archéologie : 0.

Tous les tests de ce complément échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 20:44, 8 failed / 1120 total).

### Tranche 5 — ajouter, remplacer, retirer sa photo de profil (CA4)

**Serveur — `server/account/avatar.spec.ts`** (neuf ; `app.request()`, R2 doublé `InMemoryImageStorage`,
horloge figée T0). `describe.each` sur `mémoire` (auth mémoire + inventaire mémoire) et `Postgres
(Drizzle + migrations)` (auth Drizzle sur PGlite migré **et** `createDrizzleUploadStore` sur la même
base : `users.image` et `uploads` réels). Photos par le vrai parcours (ticket `avatar` → PUT navigateur
→ `PUT /api/me/avatar`). Compte Google : connexion par jeton d'identité signé, `picture` reprise par
Better Auth dans `users.image` (précondition vérifiée par `get-session`).

- `ajout › enregistre la photo WebP | JPEG envoyée, que la session renvoie à son adresse définitive` —
  204 corps vide ; `get-session.user.image = <base>/avatars/<id>.webp|jpg` ; bucket = la seule clé
  définitive, octets et type intacts ; ligne `attached` (`attachedAt = T0`).
- `ajout › remplace une photo Google sans rien supprimer d'autre que l'envoi temporaire` — 204 ;
  seule suppression R2 = `tmp/<id>`.
- `remplacement › remplace la photo hébergée et supprime l'ancienne, objet et inventaire` — bucket =
  `[avatars/<nouvelle>]`, inventaire = la seule nouvelle ligne.
- `remplacement › refuse une nouvelle photo non conforme en gardant l'ancienne` — page HTML annoncée
  WebP : 422 `IMAGE_REJECTED`, image, objet et ligne de l'ancienne inchangés.
- `retrait › retire la photo hébergée : plus d'image, objet et inventaire supprimés` — 204, `image:
null`, bucket et inventaire vides.
- `retrait › retire une photo Google non hébergée sans solliciter R2` — 204, `null`, aucune opération R2.
- `retrait › répond 204 sans solliciter R2 quand il n'y a aucune photo` (retrait idempotent).
- `envoi refusé › 422 UPLOAD_NOT_FOUND pour` un ticket `recipe` (laissé `pending`, `tmp` gardé), la
  photo d'un autre membre (la sienne intacte), un envoi inconnu ; `422 UPLOAD_INCOMPLETE` sans dépôt
  (ticket `pending`) ; `400` uuid invalide / clé en trop (`image`) / corps vide, sans opération R2 ;
  `415` hors JSON — image inchangée.
- `401 pour l'ajout | le retrait sans session, sans solliciter R2`.
- `refuse toujours qu'update-user écrive l'image, photo hébergée inchangée` — 400 (non-régression de
  `auth-nom.spec.ts`, ici avec une adresse hébergée d'un autre envoi).
- `sans R2 configuré` : `503 UPLOADS_UNAVAILABLE` pour l'ajout ; `400 avant 503` ; retrait d'une
  photo Google → 204, `null`.
- `limitation de débit` (mémoire) : 60 retraits 204 puis 429 `Retry-After: 60` à la 61ᵉ écriture de
  la minute depuis la même IP, autre IP 204 (`writeLimit`, bucket `write` partagé).

Doublure étendue : `server/testing/google.ts` — `GoogleProfile.picture` facultatif, ajouté aux
revendications seulement s'il est fourni (suites Google existantes inchangées).

**Front** (ATL + axe WCAG 2.2 AA sans contraste) :

- `src/app/shared/ui/avatar.spec.ts` (neuf, entrées `image`, `name`, `alt` liées par `inputBinding`) :
  photo `https:` avec `alt` et `referrerpolicy="no-referrer"`, sans initiales ; initiales hors de
  l'arbre d'accessibilité sans photo ; initiales pour `http:`, `javascript:`, `data:`, adresse
  relative, `''`, texte non URL ; initiales de « Ana Lefèvre » / « ana » / « Marie Anne Dupont » →
  `AL` / `A` / `MD` (contenu texte exact) ; `alt=""` → image décorative inaccessible ; bascule
  photo → initiales → photo par le signal source ; axe sans violation avec et sans photo.
- `account-page.spec.ts` : `montre la photo de profil hébergée | Google sous un texte alternatif au
nom du membre, à la place des initiales` — `img` « Photo de profil de Ana Lefèvre », `src` = image,
  `AL` absent du `main`.
- `navbar.spec.ts` (`NavbarComponent — photo de profil`) : photo décorative (`alt=""`, `src`) dans
  le lien « Mon compte, Ana Lefèvre », aucune icône `svg` dans ce lien ; garde verte : sans photo,
  l'icône reste et aucune `img`.
- `features/account/ui/avatar-section.spec.ts` (neuf, par `/compte/informations` avec
  `openAccountApp`, disponibilité `{ enabled: true }` à l'arrivée, `FakeImageEncoder` 40 960 o) :
  initiales sans bouton « Retirer ma photo » ; photo actuelle « Photo de profil actuelle » + bouton ;
  encodage `square` 512 et ticket `{ purpose: 'avatar', contentType: 'image/webp', size: 40960 }` ;
  ajout → `PUT /api/me/avatar { uploadId }` → 204 → relecture `get-session` → statut « Photo de
  profil mise à jour. », photo dans l'en-tête, la section et le lien de la barre ; refus 422
  `UPLOAD_NOT_FOUND` → alerte dans la section, aucune relecture de session, initiales gardées ;
  retrait → `DELETE` 204 → relecture → statut « Photo de profil retirée. », initiales, bouton
  absent ; double clic sur « Retirer ma photo » → une seule requête ; axe sans violation (photo +
  envoi disponible).

**Libellés fixés par ce RED** :

| Élément                                | Texte                                                                                                  |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| région de la section                   | `Photo de profil` (`section` nommée par son titre)                                                     |
| champ fichier                          | `Envoyer une photo de profil`                                                                          |
| photo dans la section                  | alt `Photo de profil actuelle`                                                                         |
| photo de l'en-tête du compte           | alt `Photo de profil de <nom>`                                                                         |
| photo de la barre                      | alt `""` (lien déjà nommé `Mon compte, <nom>`)                                                         |
| bouton de retrait                      | `Retirer ma photo`                                                                                     |
| statut après ajout / retrait           | `Photo de profil mise à jour.` / `Photo de profil retirée.`                                            |
| refus 422 `UPLOAD_NOT_FOUND` (section) | `La photo envoyée n’est plus disponible. Envoyez-la à nouveau.` (message existant de `failureMessage`) |

**Contrats fixés (scaffold dû au GREEN)** — seul module manquant à `pnpm typecheck` / `pnpm lint` :
`src/app/shared/ui/avatar.ts` : composant `Avatar` (sélecteur `app-avatar`), entrées `image: string
| null`, `name: string`, `alt: string`. Le reste est exigé par le DOM et le HTTP : routes `PUT|DELETE
/api/me/avatar` (204), ordre session → validation (`jsonBodyMatching`, 415) → 503 ; ajout envoyé
dès la photo déposée (pas de bouton de confirmation) ; section dans la page `/compte/informations`.

**Balayage (états seedés / contrat)** : la section, montée dans `/compte/informations`, affiche des
initiales et lit la disponibilité. `account-page.spec.ts › montre les initiales de « %s »…` cherchait
`getByText(initials)` dans tout le `main` de `/compte/informations` : avec les initiales de la
section, la requête trouverait deux éléments. **Adaptation mécanique** : `account-page.spec.ts` — 1
site, route `/compte/informations` → `/compte/favoris` (même en-tête), aucune valeur attendue
modifiée, aucune assertion ajoutée ni retirée. Les autres suites ouvrant `/compte/informations`
(`profile-info-page`, `app-icons`, `my-favorites-page`, `my-recipes-page`, `security-page`, axe de
`account-page`) : disponibilité déjà répondue `{ enabled: false }` par `settle()` du harnais, requêtes
scopées (région « Informations », navigation, alertes du `main` seulement après refus du nom) — à
revérifier au GREEN si la section rend une alerte vide hors refus. Serveur : aucune suite existante
n'appelle `/api/me/avatar` ; `aSessionBody` porte déjà `image: null`.

**Preuve** — scaffold **inerte** posé temporairement (`avatar.ts` à gabarit vide, entrées seules),
puis retiré (`git status` = seuls les fichiers de test). Avec le scaffold : `pnpm typecheck`,
`eslint` sur les fichiers de la tranche, `pnpm format:check` verts. Sans : `pnpm typecheck` 1 erreur
`TS2307 Cannot find module './avatar'` (`avatar.spec.ts`), `pnpm lint` 1 erreur
`no-unsafe-argument` qui en dérive ; `pnpm format:check` vert.

`pnpm test:server` (2026-11-09 21:05) : `Test Files 1 failed | 38 passed (39)`, `Tests 42 failed |
1120 passed (1162)` — les 42 dans `avatar.spec.ts` (21 × 2 bases), tous `expected 404 to be
204|400|401|415|422|503` (route absente) ; existants 1120 / 1120 verts ; aucune expiration.

`pnpm test` (après `pnpm ng cache clean`, scaffold posé, 2026-11-09 21:02) : `Test Files 4 failed |
47 passed (51)`, `Tests 25 failed | 1046 passed (1071)` — `avatar` 14, `avatar-section` 8,
`account-page` 2, `navbar` 1 (la garde « sans photo » est verte). Nature : assertions uniquement —
`Unable to find … role "img" name "Photo de profil…"`, `Unable to find … text: AL`, `expected '' to
be 'AL'`, `expected [] to deeply equal [[…]]`, et pour la section `Expected one matching request for
criteria "GET /api/uploads/availability", found none` (champ photo absent) ; aucune expiration de
test, aucune erreur de zone ni d'injection. Existants 1045 / 1045 verts (adaptation comprise).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 21:05, 67 failed / 2233 total — serveur 42 / 1162, front 25 / 1071).

#### Compléments après GREEN (tranche 5)

**Défaut de test corrigé** : `avatar.spec.ts › ne présente aucune violation axe, avec ou sans
photo`. Le second `TestBed.createComponent` retirait du document l'hôte du premier, et `axe.run`
levait alors `No elements found for include`. Chaque fixture est maintenant analysée avant la
création de la suivante. Assertions inchangées : `img` nommée présente, initiales présentes, aucune
violation dans les deux cas.

**RED UX décidés par la session principale** (`features/account/ui/avatar-section.spec.ts`) :

- **(a)** `dit dans la section que l'envoi de photo est indisponible, sans proposer de coller une
URL`. Arrivée avec `{ enabled: false }` : la section affiche `L’envoi de photo est indisponible
pour le moment.` et aucun champ « Envoyer une photo de profil ». La fenêtre de recette garde son
  libellé (`add-recipe-modal.spec.ts`, inchangé et vert).
- **(b)** `remet le champ d'envoi à zéro une fois la photo enregistrée`. Après le 204 et la relecture
  de session, la section ne montre ni aperçu « Aperçu de la photo choisie » ni bouton « Retirer la
  photo ». Le champ fichier est de nouveau proposé et la section ne contient qu'une seule image :
  celle de la session (`src` = `publicUrl`).
- **(c)** `place le focus sur le champ d'envoi une fois la photo retirée`. Après le `DELETE` 204 et
  la relecture de session, `document.activeElement` est le champ « Envoyer une photo de profil ».

Encore ouvert, non tranché : un 503 reçu pendant un envoi d'avatar affiche toujours le message
d'échec `unavailable` de `uploadFailureMessage` (« … collez une URL. »).

**Garde serveur ajoutée** (`server/account/avatar.spec.ts`, vert, tue S2) : `garde l'ancienne photo
et libère la nouvelle quand l'image ne peut être enregistrée`. L'authentification est réelle, mais
l'écriture d'une **nouvelle** image tombe en panne à la demande (doublure locale
`appWithFailingImageWrite`). Résultat attendu : 500, `image` égale à l'ancienne adresse, bucket =
`[avatars/<ancienne>.webp]`, inventaire = la seule ligne `attached` de l'ancienne. Le test
`update-user` envoie désormais `{ name, image }`, un nom valide accompagnant l'image, pour qu'un
schéma qui accepterait `image` soit refusé par ce test et pas seulement par `auth-nom.spec.ts`.
C'est un changement d'entrée : la valeur attendue reste 400.

**Mutations.** Un fichier applicatif est muté à la fois (script Python, remplacement exact, copie de
sauvegarde dans le scratchpad, restauration par `shutil.copyfile`). Suites ciblées :

- front : `pnpm test --include avatar.spec.ts --include avatar-section.spec.ts`, ligne de base
  3 failed / 25 (les RED a–c) ;
- serveur : `vitest run avatar.spec.ts auth-nom.spec.ts`, ligne de base 81 / 81.

« Tué par » = tests rouges sous le mutant et verts sur la ligne de base. Après la campagne, `md5sum
-c` est OK sur les 16 fichiers applicatifs de la branche et le `git diff --stat` applicatif est
identique (`diff` vide). Aucun survivant.

| Mutant                                     | Fichier                                | avant    | mutant   | restauré | Issue | Suite ciblée   | Tué par (3 premiers)                                                                                                      |
| ------------------------------------------ | -------------------------------------- | -------- | -------- | -------- | ----- | -------------- | ------------------------------------------------------------------------------------------------------------------------- |
| F1 `no-referrer` retiré                    | `shared/ui/avatar.ts`                  | 63811c16 | 277e1192 | 63811c16 | tué   | 4 failed / 25  | montre la photo https sous son texte alternatif, sans transmettre la page d'origine                                       |
| F2a initiales rendues avec la photo        | `shared/ui/avatar.ts`                  | 63811c16 | 07934cf9 | 63811c16 | tué   | 5 failed / 25  | montre la photo https… ; passe de la photo aux initiales…, et inversement                                                 |
| F2b initiales exposées (`aria-hidden` ôté) | `shared/ui/avatar.ts`                  | 63811c16 | 8d0c4aee | 63811c16 | tué   | 4 failed / 25  | montre les initiales hors de l'arbre d'accessibilité quand il n'y a pas de photo                                          |
| F3 image non `https:` affichée             | `shared/ui/avatar.ts`                  | 63811c16 | daf5f1fb | 63811c16 | tué   | 8 failed / 25  | montre les initiales plutôt que un texte qui n'est pas une adresse ; … une adresse http ; … une adresse javascript        |
| F4 double retrait non bloqué               | `account/ui/avatar-section.ts`         | a577b723 | d98fb35e | a577b723 | tué   | 4 failed / 25  | n'envoie qu'une demande de retrait quand on clique deux fois de suite                                                     |
| F5 relecture de session absente            | `account/ui/avatar-section.ts`         | a577b723 | ee6006b6 | a577b723 | tué   | 6 failed / 25  | enregistre la photo envoyée, relit la session… ; n'envoie qu'une demande de retrait… ; retire la photo, relit la session… |
| S1 `discard` de l'ancien avatar retiré     | `server/account/account-routes.ts`     | ac2a9685 | b84991e3 | ac2a9685 | tué   | 2 failed / 81  | remplace la photo hébergée et supprime l'ancienne, objet et inventaire (mémoire, Postgres)                                |
| S2 `discard` avant `setImage`              | `server/account/account-routes.ts`     | ac2a9685 | e14780e5 | ac2a9685 | tué   | 1 failed / 81  | garde l'ancienne photo et libère la nouvelle quand l'image ne peut être enregistrée                                       |
| S3 usage `recipe` accepté pour l'avatar    | `server/account/account-routes.ts`     | ac2a9685 | 83fcaa47 | ac2a9685 | tué   | 19 failed / 81 | enregistre la photo JPEG… ; enregistre la photo WebP… ; remplace une photo Google…                                        |
| S4 `/update-user` accepte `image`          | `src/app/core/models/account.model.ts` | 429cc89a | 7740b661 | 429cc89a | tué   | 4 failed / 81  | refuse 400 … un corps contenant une image (mémoire, Postgres) ; refuse toujours qu'update-user écrive l'image…            |

**Sortie.** Le 2026-11-09 21:53, après `pnpm ng cache clean` :

- `pnpm test` : `Test Files 1 failed | 50 passed (51)`, `Tests 3 failed | 1071 passed (1074)`. Les
  3 échecs sont les RED a–c, tous des assertions :
  - (a) `Unable to find an element with the text: L’envoi de photo est indisponible pour le moment.`
  - (b) `expected <img …> to be null`, l'aperçu restant affiché
  - (c) `expected <body> to be <input type="file">`

  Aucune expiration de test, axe de l'avatar vert, existants verts.

- `pnpm test:server` : `Test Files 39 passed (39)`, `Tests 1163 passed (1163)`.
- `pnpm typecheck`, `pnpm lint` et `pnpm format:check` sont verts.

Tous les tests de ce complément échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-09 21:53, 3 failed / 1074 total).

### Tranche 6 — le compte supprimé emporte ses photos ; les envois abandonnés ne restent pas (CA5)

**Serveur — `server/account/account-deletion.spec.ts`** (`describe.each` neuf `Suppression du compte
avec ses photos — mémoire | Postgres (Drizzle + migrations)` : auth + recettes + favoris + inventaire
`uploads` sur la même base PGlite migrée, R2 doublé par une sous-classe locale
`ObservedImageStorage` d'`InMemoryImageStorage` — panne à la demande par prédicat de clé, compteur
de suppressions en vol, chaque suppression rendue après un tour de boucle). Photos par le vrai
parcours (ticket → PUT navigateur → `POST /api/recipes` ou `PUT /api/me/avatar`).

- `efface avec le compte ses photos de recette, sa photo de profil et ses envois en attente, sans
toucher aux photos d’un autre membre` — Ana : recette photographiée, avatar, un envoi en attente
  déposé (`tmp/<id>` présent), un envoi en attente non déposé ; Bob : recette photographiée + avatar.
  `delete-user` 200 ; bucket = exactement `[avatars/<bob>.webp, recipes/<bob>.webp]` ; inventaire
  d'Ana vide ; inventaire de Bob = ses deux lignes `attached`.
- `refuse la suppression quand R2 est en panne en gardant le compte et ses recettes, puis la termine
à la demande suivante` — panne R2 (`R2Failure` 503) sur les clés `avatars/` : **500**, session
  d'Ana toujours valide, connexion 200, sa recette toujours au catalogue (photos effacées **avant**
  recettes et favoris) ; panne levée, nouvelle demande 200 : session anonyme, bucket vide, inventaire
  vide, catalogue = démos. (Statut 500 vérifié sur sonde jetable : un `beforeDelete` qui rejette
  donne 500 et laisse le compte ; sonde supprimée.)
- `supprime les photos du compte dix à la fois au plus` — 3 recettes photographiées + 10 envois en
  attente déposés (13 objets) : 200, bucket vide, **maximum de suppressions simultanées = 10**
  (égalité : tue aussi un plafond 9 ou 11 et une suppression séquentielle).
- Sans `photos` : les 14 tests existants du `describe.each` d'origine (montés sans photothèque)
  sont la garde « comportement actuel inchangé » ; ils restent verts.

**Serveur — `server/images/uploads.spec.ts`** (`describe('envois abandonnés')`, inventaire mémoire,
horloge injectée) :

- `efface à chaque demande d’autorisation les envois en attente expirés de tous les membres, sans
toucher aux envois associés ni aux envois encore valides` — inventaire semé à T0 : `pending`
  d'Ana et de Bob expirant à T0+1 h, `pending` d'Ana expirant **exactement** à T0+2 h, ligne
  `attached` (expiration passée), `pending` valide jusqu'à T0+5 h ; à T0+2 h, une demande 201 →
  inventaire = `[attached, pending valide, nouveau ticket]`.
- `n’efface qu’un nombre borné d’envois expirés par demande` — la demande appelle
  `UploadStore.purgeExpiredPending(now, limit)` avec `now` = horloge et `limit` entier dans
  `[1, 1000]` ; `limit + 2` lignes expirées semées, nouvelle demande → il en reste exactement 2.
  La valeur de la borne n'est pas fixée par le plan : le test lit celle de l'implémentation.

**Serveur — `server/compose.spec.ts`** (câblage, `composeApp — photos sur R2`) :

- `efface sur R2 l’envoi en attente d’un compte supprimé dans l’API assemblée` — `fetch` injecté qui
  répond 204 aux `DELETE` (refus réseau sinon) ; ticket émis puis `delete-user` 200 → appels `fetch`
  = exactement `[DELETE https://<compte>.eu.r2.cloudflarestorage.com/recetteflix-photos/tmp/<id>]`.
  Le helper `signedIn` reçoit le `fetch` en second paramètre (défaut inchangé : `refusingFetch`).

**Front — restes de la tranche 5** :

- `avatar-section.spec.ts › dit dans la section que l’envoi de photo est indisponible quand
l’autorisation est refusée en cours d’envoi` — photo déposée, ticket refusé 503
  `UPLOADS_UNAVAILABLE` → alertes de la section = `["L’envoi de photo est indisponible pour le
moment."]`, aucun `PUT /api/me/avatar`, aucune photo dans l'en-tête.
- `add-recipe-modal.spec.ts › propose de coller une URL quand l’autorisation d’envoi est refusée en
cours d’envoi` — même refus 503 dans la fenêtre → alertes = `["L’envoi de photo est indisponible,
collez une URL."]`, champ URL présent.
- `avatar-section.spec.ts › place le focus sur le titre de la section une fois la photo retirée
quand l’envoi est indisponible` — arrivée `{ enabled: false }` avec photo, retrait → `DELETE` 204
  → relecture de session : aucun champ fichier, `document.activeElement` = titre « Photo de
  profil » (`h3`, à rendre focalisable, p. ex. `tabindex="-1"`), jamais `body`.

Les deux tests 503 sont **verts dès l'écriture** : le comportement a été livré avec les compléments
UX de T5 sans test. Leur pouvoir de détection est prouvé par mutation de `image-picker.ts`
(`failure`, branche `unavailable`), copie de sauvegarde dans le scratchpad, restauration vérifiée
par `md5sum` (`873d364b…` avant/après) :

| Mutant                                                | Résultat (2 suites ciblées) | Tué par                                         |
| ----------------------------------------------------- | --------------------------- | ----------------------------------------------- |
| M1 message par défaut au lieu de `unavailableMessage` | 2 failed / 24               | section : « … indisponible … en cours d’envoi » |
| M2 message de la section imposé partout               | 2 failed / 24               | fenêtre : « propose de coller une URL … »       |

(Le second rouge de chaque ligne est le RED focus, rouge sur la ligne de base.)

**Contrats fixés par ce RED (dus au GREEN)** — aucun scaffold de type : `pnpm typecheck`,
`pnpm lint`, `pnpm format:check` verts. Attendus : `eraseAccountData` lit `photos` sur l'objet de
ports (le test lui passe `{ recipes, favorites, photos }` typé localement) et l'appelle avant
favoris et recettes ; `PhotoLibrary.eraseAllOf(ownerId)` (`tmp/` des `pending`, clés définitives
des `attached`, ≤ 10 suppressions R2 simultanées, puis lignes ; toute panne relancée) ;
`compose.ts` transmet `photos` à `eraseAccountData` ; `issueTicket` appelle
`purgeExpiredPending(now, limit)` ; titre `h3#avatar-title` focalisable et ciblé quand le champ
fichier est absent.

**Balayage** : `eraseAccountData` n'est appelé que par `compose.ts`, `account-deletion.spec.ts`
(helper `assemble` : paramètre retypé en `AccountData` à `photos` facultatif et `photos` transmis à
`createApp` — construction d'entrée seulement, aucune valeur attendue ni assertion touchée) et
`account-erasure.spec.ts` (inchangé, ports sans photos). `purgeExpiredPending` : `upload-store.spec.ts`
(contrat, inchangé), doublure de `recipe-photo-lifecycle.spec.ts` (délégation, inchangée).
`buildTestApp` ne câble pas `eraseAccountData` : aucune autre suite ne supprime de compte avec photos.

**Preuve** (après `pnpm ng cache clean`) :

- `pnpm test:server` (2026-11-09 22:27) : `Test Files 3 failed | 36 passed (39)`, `Tests 9 failed |
1163 passed (1172)` — `account-deletion` 6 (3 × 2 bases), `uploads` 2, `compose` 1 ; tous des
  assertions : `expected [ …(5) ] to deeply equal [ …(2) ]`, `expected 200 to be 500`, `expected
[ …(13) ] to deeply equal []`, `expected [] to deeply equal [ Array(1) ]`, `aucune purge à la
demande d’autorisation` ; existants 1163 / 1163 verts, aucune expiration.
- `pnpm test` (2026-11-09 22:25) : `Test Files 1 failed | 50 passed (51)`, `Tests 1 failed | 1076
passed (1077)` — seul rouge : focus, `expected <body>…(1)</body> to be <h3 id="avatar-title" …>` ;
  aucune erreur de zone, d'injection ni expiration.

Tous les tests de cette tranche échouent à ce stade, hors les deux gardes 503 vertes par construction (RED confirmé via la commande test du profil le 2026-11-09 22:27, 10 failed / 2249 total — serveur 9 / 1172, front 1 / 1077).

### Tranche 7 — mise en production (CA7)

**Changement de contrat (prévu au plan, § 8 « requis en `production` à partir de T7 »)** : jusqu'en
T6, l'API démarrait sans R2 à tout étage. En T7, la production refuse de démarrer sans le groupe R2
complet ; `local` et `preview` démarrent toujours sans R2 (`r2` `undefined`). La ligne
`production` du test existant `démarre sans R2 en %s, envoi de photo indisponible` est **retirée**
(cas qui n'existe plus) et remplacée par les refus ci-dessous ; ses lignes `local` et `preview`
restent, aucune autre assertion n'est relâchée.

**Serveur — `server/env.spec.ts`** :

- `parseEnv — photos sur R2 › en production (NODE_ENV=production | VERCEL_ENV=production), sans R2
› refuse de démarrer en citant %s` (`describe.each` × `it.each` sur les 5 variables) — configuration
  déployée complète hors R2 → `parseEnv` lève en nommant `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
  `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_BASE_URL` (les deux voies de l'étage production :
  un contrôle limité à `NODE_ENV` est tué).
- `… › ne cite aucune valeur secrète de la configuration refusée` — message du refus (lu par
  `refusalOf`, qui échoue si la configuration est acceptée) : ne contient ni `BETTER_AUTH_SECRET`, ni
  `GOOGLE_CLIENT_SECRET`, ni `RESEND_API_KEY`, ni `DATABASE_URL` → `[]`.
- `refuse en production un groupe R2 déclaré vide, en citant les cinq variables` — les 5 variables à
  `''` (variable Vercel déclarée vide) → refus, liste des variables non citées = `[]`.
- `démarre sans R2 en %s` — lignes `local` et `preview` (preview sur `deployedWithoutR2`) → `r2`
  `undefined` (garde, verte).
- `en %s, groupe incomplet › lève en citant %s` — inchangé : refusé en `local`, `preview` et
  `production` (garde, verte).
- `.env.example › documente %s sans valeur` (`it.each` sur les 5) — `dotenv.parse` →
  valeur `''` (présente, sans valeur réelle) ; `documente R2_JURISDICTION en commentaire, sans la
poser` — clé absente du parse, ligne `^#\s*R2_JURISDICTION=` présente (regex vérifiée sur
  chaînes concrètes : `# R2_JURISDICTION=eu` et `#R2_JURISDICTION=` matchent, `R2_JURISDICTION=eu`
  non commentée ne matche pas). **Choix : test léger** (pas de simple vérification documentée).

**Serveur — `server/vercel/vercel-routing.spec.ts`** (`describe('vercel.json — politique de sécurité
du contenu')`, lecture de `vercel.json` par le schéma existant, politique des règles qui
s'appliquent à `/`, directives analysées en table nom → sources, directive répétée refusée) :

- `reste en mode rapport, sans politique appliquée` — aucun `Content-Security-Policy`, exactement un
  `Content-Security-Policy-Report-Only` (garde, verte).
- `n’autorise l’envoi qu’à l’application et au point d’accès R2 du compte` — `connect-src` =
  `["'self'", "https://4fa4d17032737c20927372c0811fa55e.r2.cloudflarestorage.com"]` (juridiction
  standard, sans `.eu`).
- `ouvre connect-src à un seul hôte R2 nommé par l’identifiant du compte` — hors `'self'`, toutes les
  sources matchent `^https://[0-9a-f]{32}(?:\.eu)?\.r2\.cloudflarestorage\.com$` et il y en a
  exactement une (regex vérifiée : hôte réel et variante `.eu` matchent, joker et suffixe
  `….com.evil` non).
- `n’emploie aucun joker de source` — aucune source contenant `*` dans aucune directive (garde,
  verte : tue un `*.r2.cloudflarestorage.com` ajouté au GREEN).
- `affiche les photos de l’application, l’aperçu local et les adresses externes` — `img-src` =
  ensemble exact `'self' data: blob: https:`.
- `garde les autres directives inchangées` — golden `toEqual` des directives hors `connect-src` /
  `img-src` : `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'`,
  `font-src 'self'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'self'` (garde,
  verte).

Adaptation mécanique : `server/env.spec.ts` — constantes R2 remontées avant `deployed`, `deployed`
= `deployedWithoutR2` + groupe R2 complet (les 16 sites `...deployed` en production/preview
via `deployed` : auth, Google, Resend, Vercel), ligne preview de `démarre sans R2` repointée sur
`deployedWithoutR2` ; aucune valeur attendue modifiée, aucune assertion ajoutée ni retirée hors la
ligne `production` retirée au titre du changement de contrat ci-dessus.

**Balayage** (contrat « R2 requis en production ») : `parseEnv` n'est appelé hors `env.spec.ts` que
par `server/compose.spec.ts` (`parseEnv({})` et environnements locaux — étage `local`, non
impacté), `server/index.ts`, `api/index.ts` (code) et `scripts/check-vercel-function.mjs` (efface
`NODE_ENV`/`VERCEL_ENV` → `local`, non impacté). CSP : aucune autre suite ne lit `vercel.json` ni
`connect-src`/`img-src` (front compris).

**Dus au GREEN** : `env.ts` — groupe R2 `required` quand l'étage est `production` (message
« requis en production » par variable) ; `vercel.json` — `connect-src 'self'
https://4fa4d17032737c20927372c0811fa55e.r2.cloudflarestorage.com`, `img-src 'self' data: blob:
https:`, toujours en `Report-Only` ; `.env.example` — les 5 variables vides + `# R2_JURISDICTION=`
commentée ; `docs/deploiement.md` (non testé).

**Preuve** (après `pnpm ng cache clean` ; `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts) :

- `pnpm test:server` (2026-11-10 17:10) : `Test Files 2 failed | 37 passed (39)`, `Tests 22 failed |
1174 passed (1196)` — `env.spec.ts` 19 (10 « refuse de démarrer en citant … » : `expected [Function]
to throw an error` ; 3 refus lus par `refusalOf` : `expected "configuration acceptée" not to be
reached` ; 5 `.env.example` : `expected undefined to be ''` ; 1 `R2_JURISDICTION` : `expected '# development …' to match /^#\s*R2_JURISDICTION=/m`),
  `vercel-routing.spec.ts` 3 (`expected [ '\'self\'' ] to deeply equal [ '\'self\'', …(1) ]`,
  `expected [] to have a length of 1 but got +0`, `img-src` sans `blob:`) ; tous des assertions,
  aucune erreur de harnais ; existants 1171 / 1171 verts (1172 en T6, moins la ligne `production`
  retirée) + 3 gardes neuves vertes.
- `pnpm test` (2026-11-10 17:12) : `Test Files 51 passed (51)`, `Tests 1077 passed (1077)` — aucun
  fichier front touché.

Tous les tests de cette tranche échouent à ce stade, hors les gardes vertes par construction (RED confirmé via la commande test du profil le 2026-11-10 17:10, 22 failed / 2273 total — serveur 22 / 1196, front 0 / 1077).

### Tranche 7bis — corrective : Correctifs de revue — RED (revue de code finale, REJECTED)

Origine : `## Review code` (point 1, bloquant) et points #2, #3, #4, #7 de la même revue, transmis
par la session principale.

**Changements de contrat (décidés par l'utilisateur, 2026-11-10)** :

- **Cache de `/photos`** : le CDN Vercel ne met en cache une réponse de fonction qu'avec `s-maxage` ;
  sans lui, chaque affichage coûte une invocation et un GET R2 signé, alors que la décision « débit
  non limité, le CDN absorbe » repose sur ce cache. Un 200 porte désormais exactement
  `public, max-age=31536000, s-maxage=31536000, immutable` (égalité stricte conservée). Tout 404
  sous `/photos` (clé absente, clé invalide, chemin hors route `/photos/:folder/:file`, R2 non
  configuré) porte exactement `public, max-age=0, s-maxage=60` : une clé inconnue redemandée en
  rafale n'atteint R2 qu'une fois par minute, et n'est jamais `immutable`. L'assertion
  `cachedForever: false` est remplacée par l'égalité sur la valeur, plus forte.
- **Barre de progression** : le `<progress>` natif porte déjà sa valeur ; `aria-valuenow` y est
  redondant et retiré. La valeur se lit sur `HTMLProgressElement.value` (assertion conservée, même
  valeur 42 / 50), le nom accessible reste « Envoi de la photo ».
- **Journal de `discard`** : une panne sans statut HTTP est signalée par `{ key, error: <name> }`
  (nom de l'erreur seulement, jamais message ni pile) ; une panne R2 avec statut reste
  `{ key, status }`. **Choix `qa`** : la règle s'applique aussi à R2 injoignable (`R2Failure`, statut
  `null`), signalé `{ key, error: 'R2Failure' }` au lieu de `{ key }` — même règle « statut s'il
  existe, sinon nom de la panne » pour toute panne absorbée.
- **Lecture de l'en-tête liée à l'ETag** : l'objet qui a changé entre le HEAD et le GET Range est
  refusé **`422 UPLOAD_NOT_FOUND`**, objet `tmp/` et autorisation supprimés — même issue que la copie
  conditionnelle qui rend `source-changed` (l'objet examiné n'existe plus tel quel ; ce n'est pas un
  objet « incomplet » qu'un nouvel essai ferait aboutir).

**Serveur — `server/images/photo-serving.spec.ts`** (adapté, rouge) :

- `sert %s avec son type, en cache définitif navigateur et CDN, sans détection de type` (× 4) —
  `cache-control` = `public, max-age=31536000, s-maxage=31536000, immutable`.
- `404 en cache court partagé pour une photo absente du bucket`, `404 en cache court partagé, sans
lire le bucket › pour %s` (× 15, dont `/photos/recipes`, `/photos/recipes/`, sous-dossier : chemins
  hors route), `404 en cache court partagé : aucune photo n’existe dans cet environnement` —
  `{ status: 404, contentType: problem+json, cacheControl: 'public, max-age=0, s-maxage=60' }`.

**Serveur — `server/images/uploads.spec.ts`** (neuf, rouge) :

- `Lecture de l’en-tête d’une photo liée à l’objet examiné › 422 UPLOAD_NOT_FOUND quand l’objet a
changé depuis son examen, objet temporaire et autorisation supprimés` — vrai adaptateur R2 devant
  un réseau doublé (frontière) : le HEAD voit l'ETag de la page HTML, le GET sans `if-match` rend un
  en-tête WebP glissé le temps de la lecture (412 si `if-match` ≠ son ETag), la copie conditionnelle
  passe (ETag dépendant du contenu, objet rétabli). Assertions : 422 `UPLOAD_NOT_FOUND` ; requêtes
  exactement `HEAD tmp/<id>`, `GET tmp/<id>`, `DELETE tmp/<id>` (aucune copie) ; le GET porte
  `if-match` = ETag du HEAD et `range: bytes=0-15` ; aucun ticket, aucune recette.

**Serveur — `server/vercel/api-request.spec.ts`** (neuf, rouge) :

- `ramène à /api une requête qui porte les deux réécritures (%s)` (× 3 : `__path` puis `__photo`,
  ordre inverse, chemins sûrs) — origine conservée, `pathname` = `/api`.

**Serveur — `server/images/recipe-photo-lifecycle.spec.ts`** (adapté, rouge) :

- `quand l’inventaire tombe en panne … › $ecriture réussit malgré la panne de $panne, signalée une
fois par la clé et le nom de la panne, sans son message` (× 4) — journal exactement
  `[message, { key, error: 'InventoryOutage' }]` ; le message de la panne (`… db-secret.internal`)
  n'apparaît nulle part dans les appels.
- `quand R2 refuse de supprimer … › … par la clé et le statut ou le nom de la panne` — lignes
  `statut 503` : `{ key, status: 503 }` (vertes, inchangées) ; lignes `R2 injoignable` :
  `{ key, error: 'R2Failure' }` (× 2, rouges).

**Front — `src/app/shared/ui/image-picker.spec.ts`** (adapté + 1 neuf, rouge) :

- `annonce la préparation de la photo dans une région de statut polie` — une seule région
  `role="status"`, `aria-live="polite"`, texte `Préparation de la photo…`.
- `expose la progression de l’envoi dans une barre native nommée, sans ARIA redondant` — barre
  « Envoi de la photo », `value` = 42, pas d'attribut `aria-valuenow`, statut `Envoi : 42 %`.
- `suit l’avancée de l’envoi` — `value` = 50, statut `Envoi : 50 %`.
- `annonce chaque étape dans la même région de statut, présente dès le repos` — région présente
  et vide au repos (une région live insérée avec son contenu n'est pas annoncée), puis
  `Préparation de la photo…`, `Envoi : 42 %`, même élément tout du long.

Adaptation mécanique : `src/app/features/uploads/ui/photo-upload-field.spec.ts` — 1 site : la
progression est lue sur `HTMLProgressElement.value` au lieu de `aria-valuenow` (même valeur 42,
devenue nombre) ; `server/vercel/vercel-routing.spec.ts` — 1 littéral ré-ancré sur la nouvelle
valeur de cache des photos (`… s-maxage=31536000, immutable`), invariant « aucune règle Vercel ne
contredit le cache de la fonction » inchangé, vert. Aucune autre valeur attendue modifiée.

**Balayage** : `cache-control`/`max-age`/`immutable` (seuls `photo-serving.spec.ts` et
`vercel-routing.spec.ts` portent la valeur des photos ; `vercel.json` ne pose aucun en-tête sur
`/photos`) ; `aria-valuenow`/`Préparation de la photo`/`progressbar` (`image-picker.spec.ts`,
`photo-upload-field.spec.ts` seulement) ; journal « Photo retirée non supprimée » / `{ key }`
(`recipe-photo-lifecycle.spec.ts` seulement) ; `readPrefix`/`if-match`/`source-changed`
(`r2-image-storage.spec.ts`, `uploads.spec.ts`) ; `__path`/`__photo` (`api-request.spec.ts`,
`vercel-routing.spec.ts`, `scripts/check-vercel-function.mjs` non impacté).

**Dus au GREEN** : `server/app.ts` — cache 200 et 404 sous `/photos` (y compris les chemins hors
route `/photos/:folder/:file`) ; port `ImageStorage.readPrefix` reçoit l'ETag examiné et distingue
le 412 (adaptateur R2 : `if-match` sur le GET Range), `photo-library.ts` refuse alors
(`storage.delete(tmp)` + `uploads.remove`, raison `not-found`) ; `InMemoryImageStorage.readPrefix`
honore l'ETag ; `restoreApiPath` ramène à `/api` une requête aux deux paramètres ; `discard`
journalise `{ key, status }` ou `{ key, error: name }` ; `ImagePicker` — région `role="status"`
`aria-live="polite"` persistante portant l'étape, `aria-valuenow` retiré du `<progress>`. **Adaptation
mécanique due ensuite par `qa`** (le changement de signature du port est au GREEN, les tests RED
ne le nomment pas pour garder le typecheck vert) : appels `readPrefix(KEY, 16)` de
`r2-image-storage.spec.ts` (3 sites) et la surcharge de `VanishingBeforeReadStorage` dans
`uploads.spec.ts`.

**Preuve** (après `pnpm ng cache clean` ; `pnpm typecheck`, `pnpm lint`, `pnpm format:check` verts) :

- `pnpm test:server` (2026-11-10 17:42) : `Test Files 4 failed | 35 passed (39)`, `Tests 31 failed |
1169 passed (1200)` — `photo-serving.spec.ts` 21 (`expected 'public, max-age=31536000, immutable'
to be 'public, max-age=31536000, s-maxage=31…'` ; `expected { status: 404, …(2) } to deeply
equal …`), `recipe-photo-lifecycle.spec.ts` 6 (`expected [ 'Photo retirée non supprimée', …(1) ]
to deeply equal [ Any<String>, { …(2) } ]`), `api-request.spec.ts` 3 (`expected '/api/recipes' to
be '/api'`), `uploads.spec.ts` 1 (`expected 201 to be 422`) ; tous des assertions, aucune erreur de
  harnais ; les 1169 autres verts (dont les 2 lignes `statut 503` et `vercel-routing.spec.ts`).
- `pnpm test` (2026-11-10 17:43) : `Test Files 1 failed | 50 passed (51)`, `Tests 4 failed | 1074
passed (1078)` — `image-picker.spec.ts` 4 (3 `Unable to find an accessible element with the role
"status"`, 1 `expected true to be false` sur `aria-valuenow`) ; `photo-upload-field.spec.ts` vert.

Tous les tests de cette tranche échouent à ce stade, hors les gardes vertes citées (RED confirmé via la commande test du profil le 2026-11-10 17:43, 35 failed / 2278 total — serveur 31 / 1200, front 4 / 1078).

## Journal des tranches

- **Tranche 1 — un membre obtient une autorisation d'envoi bornée** : GREEN 924 passed / 924 total (`pnpm test:server`), front 936 / 936 · refactor : exports sans consommateur retirés (`IssueTicketResult`, `UploadClaim`, `PresignPutRequest`), URL d'objet R2 à usage unique inlinée · choix : `ticket.expiresAt` = expiration de l'URL présignée (300 s), le ticket en base vit 3 h ; `photo-keys.ts` créé avec `tmpKey`/`finalKey` seulement (classification d'URL due en T2) ; `GET /api/uploads/availability` sans session.
- **Tranche 2 — une recette créée avec une photo envoyée l'affiche depuis R2 + diffusion `GET /photos/:kind/:file`** : GREEN 1063 passed / 1063 total (`pnpm test:server`), front 936 / 936 · refactor : `ImageUrlKind` désexporté (aucun consommateur hors `photo-keys.ts`), commentaire inexact retiré de `attach` · choix : lecture du ticket par `listOwnedBy` (filtre propriétaire) sans étendre le port `UploadStore` ; `PhotoLibrary.attachImageUrl` (classification + association) et `release` (compensation) ; `photoAt(key)` valide la clé par `parseFinalKey` avant toute lecture R2 ; réécriture Vercel `/photos/:path*` → `/api?__photo=:path*`, reconstruite par `restoreApiPath` ; échec de compensation → `AggregateError` (cause = l'échec de libération), jamais avalé.
- **Tranche 3 — envoyer une photo depuis la fenêtre de création** : GREEN partiel 1039 passed / 1040 total (`pnpm test`) — les 104 tests de la tranche verts ; reste rouge `my-recipes-page.spec.ts › invite à créer une première recette…` (existant : il navigue vers `/recettes/nouvelle` avec la vraie fenêtre, la requête de disponibilité de la photo reste sans réponse et retient `whenStable` → expiration 5 s ; adaptation mécanique due par `qa`, test non modifié) ; serveur 850 passed / 218 skipped (`test:server:quick`) · refactor : disponibilité sortie de l'état de la facade vers `availability()` liée au contexte d'injection de l'appelant (une facade détruite n'annule plus une lecture qui ne lui appartient pas), émission `uploaded` gardée par le changement d'état · choix : **`withXhr()` dans `app.config.ts`** — `FetchBackend` est le défaut d'Angular 22 et lève `NG02824` sur `reportUploadProgress` (vu au navigateur, invisible aux tests qui doublent le backend) ; le plan supposait XHR par défaut ; `UPLOAD_LIMITS` exporté avec `edge` (1600 / 512) ; avatar encodé en carré (`fit: 'square'`, non exercé avant T5) ; refus non HTTP (ticket hors contrat) → `rejected` ; `forgetPhoto` vide l'URL de la fenêtre si elle était celle de la photo retirée.
- **Tranche 4 — remplacer ou supprimer une recette supprime son ancienne photo** : GREEN 1109 passed / 1109 total (`pnpm test:server`), front 1045 / 1045 · refactor : aucun · choix : `writeAsAuthor` passe la recette lue au rappel (l'ancienne `imageUrl` sans seconde lecture) ; `PUT` court-circuite toute opération R2 quand `imageUrl` est absente ou identique, sinon `attachImageUrl` (après le contrôle d'auteur) puis mise à jour sous `withPhotoReleasedOnFailure`, puis `discard` de l'ancienne ; `PhotoLibrary.discard(ownerId, url)` ne vise qu'une ligne `attached` du membre de même usage que l'adresse, sans extension du port `UploadStore`.
- **Tranche 4 — compléments après GREEN** : GREEN 1120 passed / 1120 total (`pnpm test:server`) · refactor : classification d'adresse hébergée factorisée (`locateUnderBase`, privée) entre `classifyImageUrl` et `hostedPhotoAt` · choix : `withPhotoReleasedOnFailure` libère aussi quand l'écriture rend `null` (recette disparue) ; `discard(ownerId, purpose, url)` — l'usage vient de la route (`'recipe'`), la clé de l'adresse, la ligne doit correspondre en id, usage, type et statut `attached` ; toute panne (inventaire ou R2) est signalée par `{ key }` ou `{ key, status }` et absorbée ; `R2Failure.status` (`number | null`) renseigné par l'adaptateur sur réponse HTTP en erreur.
- **Tranche 5 — ajouter, remplacer, retirer sa photo de profil** : GREEN partiel — serveur 1162 passed / 1162 total (`pnpm test:server`) ; front 1070 passed / 1071 total (`pnpm test`), seul rouge `avatar.spec.ts › ne présente aucune violation axe, avec ou sans photo` (`No elements found for include in page Context` : le second `TestBed.createComponent` du test détache l'hôte du premier — `DOMTestComponentRenderer.insertRootElement` retire toutes les racines précédentes — et `axe.run` reçoit un élément hors du document ; défaut du test, non modifié, à reprendre par `qa`) · refactor : refus 422, 503 `UPLOADS_UNAVAILABLE` et `withPhotoReleasedOnFailure` sortis de `app.ts` vers `server/images/photo-usage.ts` (consommés par `app.ts`, `upload-routes.ts` et `account-routes.ts`) · choix : `PhotoLibrary.attach(ownerId, purpose, id)` exposé (la route avatar reçoit un identifiant, pas une adresse) ; `AuthService.setImage` lit l'image courante puis écrit par `auth.api.updateUser` (`/update-user` reste strict) ; `DELETE` sans R2 écrit `null` sans `discard` ; `Avatar` sans entrée `size` (taille et typo portées par la classe de l'hôte) ; l'image décorative (`alt=""`) porte `aria-hidden` ; dans la barre, la photo remplace l'icône quand `image` est non nulle ; double retrait gardé par un signal `removing`.
- **Tranche 5 — compléments UX (indisponibilité, remise à zéro, focus)** : GREEN 1074 passed / 1074 total (`pnpm test`, test axe corrigé par `qa` compris), serveur 1163 / 1163 · refactor : aucun · choix : `ImagePicker` et `PhotoUploadField` reçoivent une entrée facultative `unavailableMessage` (défaut : message existant, donc fenêtre recette inchangée), utilisée à la fois pour l'état « indisponible » et pour un échec `unavailable` (503) pendant l'envoi ; `PhotoUploadField.reset()` (sans émettre `cleared`) appelé par la section après un enregistrement réussi ; `PhotoUploadField.focus()` → `ImagePicker.focus()` (champ fichier) appelé après un retrait réussi ; `apply` de la section rend un booléen de réussite.
- **Tranche 6 — le compte supprimé emporte ses photos ; les envois abandonnés ne restent pas (+ restes T5)** : GREEN 1172 passed / 1172 total (`pnpm test:server`), front 1077 / 1077 (`pnpm test`) · refactor : aucun · choix : `PhotoLibrary.eraseAllOf` supprime les objets (`tmp/<id>` pour `pending`, clé définitive pour `attached`) puis les lignes, chacune des deux passes par une file partagée entre 10 travailleurs au plus (`forEachAtMost`, privée) qui cesse de prendre des éléments au premier échec, attend la fin des suppressions en vol puis relance une `AggregateError` (cause : la panne R2) — le compte reste, la demande suivante termine (404 R2 = succès) ; `eraseAccountData` reçoit `photos?: Pick<PhotoLibrary, 'eraseAllOf'>` et l'appelle avant favoris et recettes ; `issueTicket` purge d'abord `EXPIRED_PURGED_PER_TICKET = 100` envois expirés ; **la purge ne supprime aucun objet `tmp/`** (ADR-0011 § 7 : cycle de vie R2 d'un jour, « ni appel R2 dans cette purge », et `purgeExpiredPending` ne rend qu'un nombre) ; `ImagePicker.focus()` et `PhotoUploadField.focus()` rendent un booléen (champ fichier présent), la section avatar met sinon le focus sur `h3#avatar-title` (`tabindex="-1"`, `focus:outline-none`).

### Décision (2026-11-09) — URL hébergée sans R2

Le cas « URL hébergée sans `photos` → 422 » est **retiré** du plan T2 : sans
`R2_PUBLIC_BASE_URL`, l'API ne connaît aucune base, aucune photo hébergée ne peut exister dans
l'environnement, et une telle URL est traitée comme externe (elle n'affiche rien, sans risque).
Une photo plus légère qu'annoncé reste refusée `IMAGE_TOO_LARGE` (règle `size === byte_size` du
plan) ; le libellé côté front sera neutre (« La photo reçue ne correspond pas à celle envoyée »).

- **Tranche 7 — mise en production** : GREEN par la session principale · R2 requis en `production` (`requirePair(…, stage === 'production')`), CSP `connect-src 'self' https://4fa4d17032737c20927372c0811fa55e.r2.cloudflarestorage.com` et `img-src` + `blob:` (toujours en Report-Only), `.env.example` (5 variables vides + `R2_JURISDICTION` commentée), `docs/deploiement.md` (§ 1 bis R2 : bucket privé, jeton limité, CORS `PUT`, cycle de vie `tmp/` 1 jour, previews ; § 2 variables ; § 5 recette photos ; § 6 CSP) · refactor : aucun.
- **Tranche 7bis — correctifs de revue** : GREEN partiel — serveur 1200 passed / 1200 total (`pnpm test:server`, complet) ; front 1075 passed / 1078 total (`pnpm test`), rouges `avatar-section.spec.ts:154`, `avatar-section.spec.ts:237`, `profile-info-page.spec.ts:119` (`Found multiple elements with the role "status"` : `getByRole('status')` sur la page entière voit désormais aussi la région persistante de l'`ImagePicker` exigée par CA8 ; adaptation mécanique due par `qa` — cibler la région par son texte ou par la section — tests non modifiés) · refactor : aucun · choix : 404 sous `/photos` par `photoNotFound` (route `/photos/:folder/:file` puis `app.all('/photos')` et `app.all('/photos/*')`), `readPrefix(key, length, ifMatch?)` rend `Uint8Array | 'changed' | null` (union compatible avec la doublure `InMemoryImageStorage` et les appels à deux arguments), 412 → `refuse(id, 'not-found')` ; région de statut de l'`ImagePicker` dernière enfant de l'hôte, `-mt-2` quand vide pour ne pas ajouter d'espace au repos ; texte « Envoi : N % » déplacé de la ligne de la barre vers la région.

## Verify

Tranche 3 — steps (API mémoire `PORT=3001`, sans R2, `ALLOWED_ORIGINS=http://localhost:4201` ;
`ng serve --port 4201`, proxy `/api` → 3001 ; compte de test créé et vérifié par le lien journalisé ;
navigateur de l'app) :

1. `/recettes/nouvelle` (API réelle, R2 non configuré) : message « L’envoi de photo est
   indisponible, collez une URL. », aucun champ fichier, champ URL et aperçu d'URL présents.
2. Même fenêtre, disponibilité, ticket et PUT R2 simulés dans la page (réécriture de
   `XMLHttpRequest.open` vers des URL `data:` — aucun bucket accessible sans réseau) ; l'encodeur
   **réel** (`CanvasImageEncoder`) reçoit un JPEG 3000 × 2000 généré (337 051 o).
3. « Retirer la photo » ; puis un faux JPEG (contenu HTML).

Résultat : **PASS**.

- Étape 2 : ticket demandé `{ purpose: 'recipe', contentType: 'image/webp', size: 42860 }` (WebP
  natif de Chromium, palier 0,82) ; PUT vers l'URL du ticket, corps `image/webp` 42 860 o,
  `withCredentials: false` ; aperçu `blob:` 1600 × 1067 nommé « Aperçu de la photo choisie »,
  « 42 Ko », bouton « Retirer la photo » ; champ URL = `publicUrl` du ticket, l'aperçu d'URL de la
  fenêtre est masqué.
- Étape 3 : aperçu retiré, champ URL vidé, champ fichier de nouveau proposé ; faux JPEG → alerte
  « Format de photo illisible. Choisissez une image JPEG, PNG ou WebP. », aucune requête de ticket.
- Avant `withXhr()`, la disponibilité simulée par XHR n'était pas prise en compte : l'app passait
  par `fetch`, qui refuse `reportUploadProgress` (`NG02824`) — d'où le changement de `app.config.ts`.
- Non observé au navigateur : la barre de progression pendant un vrai PUT (le PUT simulé n'a pas de
  corps transmis, seule la progression initiale à 0 est émise) et le parcours contre un bucket R2
  réel (CORS, signature) — à faire en preview.
- Console : aucune erreur après le passage à `withXhr()` (seule entrée en erreur : le 403 d'une
  première inscription avant d'autoriser l'origine 4201, sans lien avec la tranche).
- Captures (session de vérification, hors dépôt) : `scratchpad/verify-t3-indisponible.jpg`,
  `verify-t3-apercu.jpg`, `verify-t3-illisible.jpg`.

Tranche 5 — steps (API mémoire `PORT=3001`, sans R2, `ALLOWED_ORIGINS=http://localhost:4201` ;
`ng serve --port 4201`, proxy `/api` → 3001 ; compte de test créé par `sign-up/email` et vérifié
par le lien journalisé ; navigateur de l'app) :

1. `/compte/informations` sans photo : en-tête et section en initiales « AL », message
   « L’envoi de photo est indisponible, collez une URL. », aucun bouton « Retirer ma photo »,
   aucune alerte (vide ou non) dans la section.
2. Photo Google simulée : réponses `get-session` réécrites dans la page
   (`image = https://lh3.googleusercontent.com/a/default-user=s96-c`, impossible de lier un vrai
   compte Google en local), relues par « Enregistrer » du nom.
3. Réécriture coupée, clic « Retirer ma photo » — `DELETE /api/me/avatar` réel.

Résultat : **PASS**.

- Étape 2 : trois `img` chargées, toutes `referrerpolicy="no-referrer"` — barre (`alt=""`,
  `aria-hidden="true"`, l'icône `user` remplacée), en-tête « Photo de profil de Ana Lefèvre »,
  section « Photo de profil actuelle » + bouton « Retirer ma photo ».
- Étape 3 : `DELETE /api/me/avatar` → 204 (journal API), `get-session` relu, statut « Photo de
  profil retirée. », zéro `img` dans la page, initiales revenues, bouton absent, 0 alerte dans la
  section.
- Non observé : l'ajout et le remplacement contre un bucket R2 réel (aucun R2 en local ; couverts
  par `server/account/avatar.spec.ts` et `avatar-section.spec.ts`) ; le libellé « indisponible »
  dit « collez une URL » alors que la section avatar n'a pas de champ URL (message partagé de
  `ImagePicker`, non couvert par un test).
- Console : aucune erreur liée à la tranche (seule entrée : un 403 `sign-up/email` antérieur,
  historique du panneau).
- Captures (hors dépôt) : `scratchpad/verify-t5-initiales-indisponible.jpg`,
  `verify-t5-photo-google.jpg`, `verify-t5-retiree.jpg`.

Tranche 5 — compléments UX, steps (même montage : API mémoire 3001 sans R2, `ng serve` 4201,
nouveau compte de test vérifié par le lien journalisé) :

1. `/compte/informations` sans R2 (2a) ; puis `/recettes/nouvelle`.
2. Retour au compte par le lien de la barre, disponibilité simulée `{ enabled: true }` et photo
   Google simulée dans les réponses (réécriture XHR dans la page, relue par « Enregistrer » du nom),
   puis réécriture de l'image coupée et clic « Retirer ma photo » (2c) — `DELETE` réel.

Résultat : **PASS**.

- Étape 1 : section « Photo de profil » = initiales + « L’envoi de photo est indisponible pour le
  moment. », aucun champ fichier, 0 alerte ; la fenêtre recette garde « L’envoi de photo est
  indisponible, collez une URL. ».
- Étape 2 : avant le retrait, une seule `img` dans la section (« Photo de profil actuelle ») et le
  champ fichier présent ; après, `DELETE /api/me/avatar` → 204, statut « Photo de profil
  retirée. », `document.activeElement` = l'`input type="file"` du libellé « Envoyer une photo de
  profil », zéro `img` dans la page.
- Non observé au navigateur : 2b (remise à zéro après un enregistrement) — exige un envoi R2,
  couvert par `avatar-section.spec.ts` ; un 503 pendant un envoi (idem, couvert par la logique
  partagée de `ImagePicker`, non testé côté avatar).
- Console : aucune erreur liée à la tranche (seule entrée : le 403 `sign-up/email` historique).
- Captures (hors dépôt) : `scratchpad/verify-t5-2a-indisponible.jpg`, `verify-t5-2c-focus.jpg`.

Tranche 6 — steps (API mémoire `PORT=3001`, sans R2 ni base, variables R2/Google/Resend vidées,
`ALLOWED_ORIGINS=http://localhost:4201` ; `ng serve --port 4201`, proxy `/api` → 3001 ; compte de
test créé par `sign-up/email` et vérifié par le lien journalisé ; navigateur de l'app) :

1. `/compte/informations` sans R2 : section en initiales, « L’envoi de photo est indisponible pour
   le moment. », aucun champ fichier.
2. Photo Google simulée (réponses `get-session` réécrites dans la page, relues par « Enregistrer »
   du nom) : une `img` dans la section, bouton « Retirer ma photo », toujours aucun champ fichier.
3. Réécriture coupée, clic « Retirer ma photo » — `DELETE /api/me/avatar` réel.

Résultat : **PASS**.

- Étape 3 : `DELETE /api/me/avatar` → 204 (journal API), `get-session` relu, statut « Photo de
  profil retirée. », zéro `img` dans la section, bouton absent, 0 alerte ;
  `document.activeElement` = `<h3 id="avatar-title" tabindex="-1">Photo de profil</h3>`, contour
  calculé `none` (pas de contour permanent sur le titre).
- Non observé au navigateur : l'effacement des photos avec le compte et la purge des envois
  expirés (exigent un bucket R2 ; couverts par `account-deletion.spec.ts` mémoire + PGlite,
  `uploads.spec.ts` et `compose.spec.ts`, qui vérifie le `DELETE` signé vers R2 dans l'API
  assemblée).
- Console : une seule erreur, un 403 absent du journal de cette API (toutes les requêtes de la
  session ont répondu 2xx) — historique du panneau, sans lien avec la tranche.
- Capture (hors dépôt) : `scratchpad/verify-t6-focus-titre.jpg`.

### Reste à couvrir après la tranche 5 (traité en T6)

- 503 pendant un envoi d'avatar : géré (message propre à la section) mais sans test.
- Retrait de la photo de profil quand l'envoi est indisponible (pas de champ fichier) : le focus
  retombe sur le document ; cible attendue : le titre de la section « Photo de profil ».

### Revue de PR — verify runtime (2026-11-10, branche entière)

Steps (API mémoire `PORT=3001` lancée sous `env -i`, sans base, sans R2, sans secret,
`ALLOWED_ORIGINS=http://localhost:4201` ; `ng serve --port 4201`, proxy `/api` → 3001 ; compte de test
créé par `sign-up/email` et vérifié par le lien journalisé) : `/`, `/recettes/nouvelle`,
`/compte/informations`, `/compte/securite`, à 375 × 812 puis 1280 × 800 ; axe 4.14 (WCAG 2.0/2.1 A-AA +
best-practice, `color-contrast` actif) sur chaque écran ; `curl` sur `/photos/…`.

Résultat : **PASS**.

- `/recettes/nouvelle` : « L’envoi de photo est indisponible, collez une URL. », 0 champ fichier, champ
  URL présent ; contraste du message 6,75:1. `/compte/informations` : section « Photo de profil » en
  initiales « AR », « L’envoi de photo est indisponible pour le moment. », 0 champ fichier, 0 alerte ;
  contraste 6,81:1. Aucun débordement horizontal à 375 px.
- axe : 0 violation sur les 8 combinaisons écran × largeur (`color-contrast` incomplet uniquement sur
  fonds en dégradé/image : 41/50 sur catalogue et fenêtre, 5–13 sur le compte).
- `GET /photos/recipes/<uuid>.webp` sans R2 → 404 `application/problem+json`, `nosniff`, sans cache
  immuable ; `/photos/tmp/x` et `/photos/recipes/..%2F..%2Fapi%2Fhealth` → 404.
- Console : aucune erreur ni avertissement (seuls les messages Vite / mode développement).
- Non observé : envoi réel vers R2 (CORS, signature `content-length`, `If-None-Match`), diffusion par
  la fonction Vercel et en-têtes CDN — à faire en preview avec un bucket de preview.
- Captures : prises dans le panneau navigateur de la session de revue (hors dépôt).

## Review code

**Verdict** : REJECTED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅ — après `pnpm ng cache clean` : `pnpm icons:check` 0, `pnpm format:check` 0, `pnpm typecheck` 0, `pnpm lint` 0, `pnpm test` 0 (51 fichiers, 1077/1077), `pnpm test:server` 0 (39 fichiers, 1196/1196, complet avec PGlite), `pnpm build` 0, `pnpm check:vercel-function` 0
**Checks mécaniques** : 20 hit(s) — immutabilite altitude presenter ; `immutabilite` : doublures de test (`server/testing/*`, `features/uploads/testing/*`, escape hatch des fakes) et `add-recipe-modal.ts:602-621` hérité (lignes hors diff) ; `altitude`/`presenter` advisory
**Warnings de gate** : aucun (sortie entière lue ; la ligne « secret éphémère » de `check:vercel-function` est le message attendu du script, préexistant)
**Rendu compilé** : ✅ (composants `shared/ui` à sélecteur élément, encapsulation standard)
**Preuve de verify runtime** : ✅ (re-jouée par la revue, cf. `## Verify` › Revue de PR)
**Score de mutation** : N/A (profil sans outil — commande de mutation « à câbler » ; campagne manuelle T1 tracée dans la spec)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ❌
**Alignement spec** : ✅

**Risque résiduel** (advisory, § 8) :

- réversibilité : code `continu` ; migration Neon irréversible · monitoring : Vercel Observability (à mettre en place)
- `0006_uploads` non appliquée en prod : additive, à appliquer **avant** la fusion ; les 5 variables `R2_*` doivent être posées en Production **avant** le déploiement (l'API refuse sinon de démarrer)
- non couvert par les gates : `If-None-Match` et `content-length` réellement appliqués par R2 sur URL présignée, CORS du bucket

**Points à corriger** (si REJECTED) :

1. `server/app.ts:85` (`PHOTO_CACHE_CONTROL`) + `server/images/photo-serving.spec.ts:11` — sans `s-maxage`, le CDN Vercel ne met pas en cache une réponse de fonction : chaque affichage d'une photo coûte une invocation et un GET R2 signé, sans session ni limite de débit. La décision « débit non limité, le CDN absorbe » repose sur ce cache. Attendu : `public, max-age=31536000, s-maxage=31536000, immutable` (ou `CDN-Cache-Control`), épinglé par le test.

**Correctifs appliqués (Tranche 7bis, 2026-11-10)** :

- Point 1 : `server/app.ts` — 200 `public, max-age=31536000, s-maxage=31536000, immutable` ; tout 404 sous `/photos` (clé invalide, objet absent, chemins hors `/photos/:folder/:file`, sans R2) `public, max-age=0, s-maxage=60` + `nosniff` (`photoNotFound`).
- Lecture d'en-tête liée à l'ETag : `ImageStorage.readPrefix(key, length, ifMatch?)` ; l'adaptateur R2 envoie `if-match` et rend `changed` sur 412 ; `attach` passe l'ETag du HEAD et refuse `UPLOAD_NOT_FOUND` (objet `tmp/` et ticket supprimés).
- `restoreApiPath` : `__path` et `__photo` ensemble → `/api`.
- `discard` : `{ key, status }` si statut R2, sinon `{ key, error: <name> }` (inventaire en panne, R2 injoignable) — jamais message ni pile.
- `ImagePicker` (CA8) : région `role="status"` `aria-live="polite"` persistante (préparation, « Envoi : N % ») ; `aria-valuenow` retiré du `<progress>`.

**Dette acceptée** : points non bloquants 5, 6, 8, 9 et 10 de la revue finale (transmis par la session principale) — acceptés par l'utilisateur, non traités dans cette branche.

**Reste ouvert** : adaptation mécanique `qa` des 3 sites `getByRole('status')` (`avatar-section.spec.ts:154`, `:237`, `profile-info-page.spec.ts:119`) ; re-revue à rejouer.
