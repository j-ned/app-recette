# ADR-0010 — Envoi direct des photos vers Cloudflare R2 : PUT présigné en zone temporaire, vérification puis copie

- Statut : proposé (spec 008)
- Date : 2026-11-09

## Context

Décisions utilisateur de la spec 008 : le navigateur envoie la photo directement à R2 sur une
autorisation courte signée par l'API, bornée en type et en taille ; l'API vérifie l'objet avant
de l'associer ; aucune photo ne transite par la fonction Vercel (corps limité à 64 Ko par l'API,
4,5 Mo par Vercel).

Faits vérifiés (documentation Cloudflare R2, 2026-11-09) :

- R2 accepte les URL présignées pour `GET`, `HEAD`, `PUT`, `DELETE`. **`POST` (envoi par
  formulaire avec politique, donc `content-length-range`) n'est pas pris en charge.** Il est
  donc impossible de borner la taille par une condition de politique comme sur S3.
- Une URL présignée PUT peut signer `Content-Type` : un envoi avec un autre type échoue en
  `403 SignatureDoesNotMatch`. La documentation ne dit rien de `Content-Length` signé.
- Les URL présignées ne fonctionnent qu'avec le domaine d'API S3
  (`<ACCOUNT_ID>.r2.cloudflarestorage.com`), pas avec un domaine personnalisé ; durée de 1 s à
  7 jours.
- `PutObject` accepte `If-None-Match` ; `CopyObject` accepte `x-amz-copy-source-if-match` ;
  `HeadObject`, `GetObject` avec `Range`, `DeleteObject` sont implémentés ; les règles de cycle
  de vie suppriment par préfixe après N jours (suppression effective sous 24 h environ).

## Decision

1. **PUT présigné**, jamais de POST policy (non pris en charge). L'URL signe : `host`,
   `content-type` (`image/webp` ou `image/jpeg`), `content-length` (taille exacte annoncée par le
   client, plafonnée par usage) et `if-none-match: *` ; `X-Amz-Expires=300`. Le navigateur
   positionne lui-même `Content-Length` à la taille du `Blob`.
2. **Le serveur ne fait pas confiance à la signature pour la taille** : comme R2 ne documente
   pas la vérification de `content-length` signé, la borne qui fait foi est la **vérification
   après envoi** : `HEAD` (taille **égale** à la taille annoncée, ≤ plafond de l'usage, type égal
   au type annoncé) puis lecture des 16 premiers octets (`Range: bytes=0-15`) et contrôle des
   octets magiques (WebP : `RIFF` en 0–3 et `WEBP` en 8–11 ; JPEG : `FF D8 FF`). En cas d'échec :
   objet supprimé, ticket supprimé, refus 422.
3. **Zone temporaire + copie** : le navigateur écrit dans `tmp/<uuid>` ; à l'association, le
   serveur copie (`CopyObject`, côté R2, sans transit par Vercel) vers la clé définitive
   `recipes/<uuid>.<ext>` ou `avatars/<uuid>.<ext>`, avec `x-amz-copy-source-if-match: <ETag lu au
HEAD>` pour que l'objet copié soit exactement celui qui a été vérifié. Aucune URL présignée
   n'existe jamais pour une clé définitive : un objet associé ne peut pas être réécrit par le
   détenteur d'une ancienne autorisation.
4. **Écriture unique** : `if-none-match: *` signé empêche de remplacer `tmp/<uuid>` après un
   premier envoi (pas de substitution entre vérification et copie ; l'`If-Match` de la copie
   reste la défense en profondeur).
5. **Nettoyage des envois abandonnés par R2 lui-même** : règle de cycle de vie « préfixe `tmp/`,
   expiration 1 jour », configurée par l'utilisateur. Le serveur ne supprime `tmp/` que sur refus
   de vérification ; après une copie réussie, l'objet temporaire est laissé au cycle de vie.
   Le préfixe `tmp/` est bloqué sur le domaine public par une règle WAF (contenu non vérifié).
6. **Signature avec `aws4fetch` 1.0.20** (MIT, zéro dépendance, 65 Ko décompressé, exports ESM
   Node/Workers, cité par la documentation R2) plutôt que `@aws-sdk/client-s3` +
   `@aws-sdk/s3-request-presigner` 3.1164.0 (Apache-2.0, 3,3 Mo décompressé pour le client seul,
   une dizaine de dépendances `@smithy/*` / `@aws-sdk/*`). Utilisé **uniquement côté serveur** :
   `AwsClient.sign()` produit une `Request` signée exécutée par le `fetch` injecté
   (`ComposeOptions.fetch`), ce qui garde l'adaptateur testable sans réseau. Points vérifiés dans
   la source 1.0.20 : `content-type` et `content-length` ne sont signés qu'avec
   `allHeaders: true` ; en `signQuery`, `X-Amz-Expires` vaut **86400 par défaut** s'il n'est pas
   posé dans l'URL avant signature (à poser explicitement) ; option `datetime` pour des tests
   déterministes. URL en style chemin : `https://<compte>[.eu].r2.cloudflarestorage.com/<bucket>/<clé>`,
   `service: 's3'`, `region: 'auto'`.

## Consequences

- La fonction Vercel ne voit jamais d'octets d'image ; le coût serveur d'une association est
  `HEAD` + `GET` de 16 octets + `CopyObject` (+ `DELETE` en cas de refus).
- La CSP doit autoriser `connect-src` vers l'hôte d'API S3 du compte (pas vers le domaine public).
- Le bucket doit porter une règle CORS (origines de l'application, méthode `PUT`, en-têtes
  `content-type` et `if-none-match`), une règle de cycle de vie sur `tmp/` et une règle WAF sur
  le domaine public : configuration documentée dans `docs/deploiement.md`, faite par l'utilisateur.
- `aws4fetch` n'a pas publié depuis 2024-08 : risque de maintenance accepté (code court, sans
  dépendance, algorithme SigV4 stable) ; à revoir si une faille est publiée.
- Une image JPEG produite par le repli navigateur reste acceptée (Safari n'encode pas WebP de
  manière fiable depuis un canvas).

## Alternatives considered

- **POST policy avec `content-length-range`** : rejeté, non pris en charge par R2.
- **Envoi via la fonction Vercel** (multipart vers Hono puis `PutObject`) : rejeté par la
  décision utilisateur 1 (limite 4,5 Mo, coût et durée de fonction).
- **Clé définitive présignée directement + `If-None-Match`** : plus simple (pas de copie), mais
  le nettoyage des envois abandonnés exige alors un cron Vercel ou une purge opportuniste qui
  appelle R2 dans les requêtes, et le domaine public servirait des objets non vérifiés sous leur
  clé définitive. Rejeté au profit du cycle de vie R2 sur `tmp/`.
- **Worker Cloudflare devant le bucket** (vérification à l'écriture) : rejeté, nouvelle
  plateforme à déployer et tester, hors stack.
- **Content-MD5 signé** : borne le contenu exact, mais impose de hacher l'image avant de demander
  l'autorisation ; n'apporte rien de plus que la vérification après envoi.
