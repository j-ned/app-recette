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
- Juridiction du bucket : **UE** (hôte d'envoi `<compte>.eu.r2.cloudflarestorage.com`, CSP
  `connect-src` en conséquence ; `R2_JURISDICTION=eu`).
- Modification de la photo d'une recette existante : **API seulement** pour cette spec (pas
  d'écran de modification de recette).
- DNS : `nedellec-julien.fr` est géré chez **Gandi** (hébergement Vercel, images R2 sur d'autres
  projets) — le mode de branchement du sous-domaine sur R2 reste à préciser avant T7 ; T1 à T6 n'en
  dépendent pas (seule `R2_PUBLIC_BASE_URL` change).
- `ImageEncoder` (canvas navigateur) ajouté aux frontières doublables : accepté par défaut (jsdom
  n'a pas de canvas), à rappeler en revue.
