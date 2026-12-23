# Mise en production — RecetteFlix (Dokploy, Docker, PostgreSQL)

Un seul processus Node (`dist/server/index.mjs`, bundle de `server/index.ts`) sert l'API Hono,
les photos (`/photos/…`) et le front Angular compilé, sur **la même origine** : les cookies de
session restent `SameSite=Lax` et le CSRF repose sur l'en-tête `Origin` (ADR-0003).

La pile tourne sur le serveur **Dokploy** (`ssh srv-home`), comme les autres applications :
`deploy/compose.yaml` décrit `app`, `cron` (purges quotidiennes) et `backup` (dump chiffré
quotidien vers R2). PostgreSQL 18 est un service **Database** de Dokploy, hors de la pile, joint par
`dokploy-network`. Le trafic arrive par le **tunnel Cloudflare**, puis le Traefik de Dokploy.
Dokploy ne construit rien : il tire les images `recetteflix-app` et `recetteflix-backup` que la CI
publie sur GHCR, en paquets **publics** comme ceux des autres applications : Dokploy les tire sans
identifiant.

**Pas de Redis** : la limitation de débit et les sessions Better Auth sont déjà dans Postgres
(ADR-0002) ; un seul processus applicatif n'a pas besoin d'état partagé supplémentaire.

## 1. Ressources externes

| Ressource              | À vérifier pour le nouveau domaine                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| DNS                    | hôte public du tunnel Cloudflare (pas d'enregistrement `A` vers le serveur)                                                        |
| Resend                 | domaine d'expédition vérifié (SPF/DKIM) ; clé restreinte à l'envoi                                                                 |
| Google OAuth           | URI de redirection `https://<domaine>/api/auth/callback/google`                                                                    |
| Cloudflare R2 (photos) | bucket **privé** `recetteflx-storage` (UE), jeton limité au bucket, CORS `PUT` depuis `https://<domaine>`, cycle de vie `tmp/` 1 j |

### Cloudflare R2

1. **Jeton d'API** : R2 → _Gérer les jetons d'API_ → **Object Read & Write**, portée le seul bucket.
2. **CORS** (le navigateur n'y fait que des `PUT`) :

   ```json
   [
     {
       "AllowedOrigins": ["https://<domaine>"],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["content-type", "if-none-match"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

3. **Cycle de vie** : préfixe `tmp/`, suppression après **1 jour**.
4. `S3_ENDPOINT` doit porter l'hôte exact du bucket : pour un bucket UE,
   `https://<compte>.eu.r2.cloudflarestorage.com` ; sans `.eu`, R2 répond 403 au pré-vol CORS.

## 2. Dokploy (une fois)

1. Projet **RecetteFlix** : service **Database** PostgreSQL 18, sans port externe, mot de passe en
   hexadécimal (`openssl rand -hex 32`).
2. **Paquets GHCR publics** : le dépôt est public, ses paquets `recetteflix-app` et
   `recetteflix-backup` le sont aussi. Après le premier push sur `main`, vérifier qu'ils
   s'affichent _Public_ (GitHub → Packages) : un paquet privé ne se tire pas sans identifiant. Les
   images ne contiennent aucun secret (configuration lue à l'exécution).
3. Service **Compose** : fournisseur GitHub, dépôt `app-recette`, branche `main`, Compose Path
   `./deploy/compose.yaml`, **Auto Deploy désactivé** (c'est la CI qui déclenche).
4. **Environment** : coller `deploy/env.production.example` rempli. `DATABASE_URL` vient des Internal Credentials de la base ; l'hôte est le **nom complet** du
   service (`recetteflix-database-recetteflix-irwyww`). La valeur est stockée chiffrée par Dokploy :
   ne la modifier que par l'interface ou l'API, jamais dans sa base.
5. **Domains** : service `app`, port **3000**, HTTP (le TLS est celui de Cloudflare), hôte
   `recetteflix.nedellec-julien.fr`.
6. **Tunnel Cloudflare** (Zero Trust → tunnel du serveur → _Public Hostnames_) : l'hôte vers le
   Traefik du serveur. Un hôte ajouté avant que l'application réponde fait répondre le 404 de Traefik.
7. **Secrets du dépôt** (Settings → Secrets and variables → Actions) : `DOKPLOY_URL`,
   `DOKPLOY_API_KEY`, `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` (mêmes valeurs que les autres
   dépôts) et `DOKPLOY_COMPOSE_ID`, propre à ce service. Variable `DEPLOY_HEALTH_URL` :
   `https://recetteflix.nedellec-julien.fr/api/health`.

L'API **refuse de démarrer** si une variable requise manque ou si une paire est incomplète (le
message ne cite que les noms, par exemple `S3_PUBLIC_BASE_URL: paire incomplète`) : le conteneur
redémarre alors en boucle, à lire dans les journaux du service.

### Adresse du visiteur

Derrière le tunnel, Traefik remplace `X-Forwarded-For` par l'adresse du connecteur, la même pour
tous les visiteurs : un seul visiteur épuisant la limite de connexion bloquerait tout le monde. Le
compose pose donc `CLIENT_IP_HEADER=cf-connecting-ip`. Cet en-tête n'est digne de confiance que si
**rien d'autre que le tunnel ne joint Traefik** (ports 80/443 du serveur fermés côté Internet).

## 3. Reprendre des données existantes (une fois, fenêtre de maintenance)

Depuis un `pg_dump --format=custom --no-owner --no-acl` d'un Postgres 18 (`pg_restore` ne lit pas
une archive produite par un `pg_dump` plus récent que lui), restaurer dans la base vide, puis
vérifier que le schéma est à jour (ne doit rien appliquer) :

```bash
pg_restore --no-owner --no-acl --exit-on-error --single-transaction -d "$DATABASE_URL" recette.dump
docker compose run --rm migrate   # ou Deploy dans Dokploy : le service `migrate` rejoue les migrations
```

Comparer ensuite les comptes de lignes table par table avec la source. Garder `BETTER_AUTH_SECRET`
identique à l'ancien pour ne pas invalider les sessions. Supprimer le dump une fois la reprise validée.

## 4. Déployer / mettre à jour

Une fusion sur `main` suffit. La CI construit et vérifie les images sur chaque PR, sans droit
d'écriture sur le registre. Sur `main`, une fois toutes les gates vertes, le job `publish` pousse
ces mêmes images sous `sha-<commit>`, relève leur digest et leur attache une attestation de
provenance signée ; `deploy` promeut ce digest en `latest`, déclenche Dokploy (`compose.deploy`) et
sonde `DEPLOY_HEALTH_URL`. Sans les secrets Dokploy, les images sont publiées et le **Deploy** reste
manuel.

Seul le run dont le commit est encore la tête de `main` promeut `latest` et déploie
(`.github/scripts/main-head.sh`). Un run relancé après une fusion plus récente publie ses images
`sha-…` mais saute la promotion et le déploiement, avec une notice : la fusion la plus récente
contient déjà tout. Pour redéployer après un échec, relancer le run de la tête de `main`.

Les digests publiés figurent dans le résumé du run (job « Publication · provenance »). Contrôler
qu'une image sort bien de ce dépôt, depuis n'importe quel poste :

```bash
gh attestation verify oci://ghcr.io/j-ned/recetteflix-app@sha256:<digest> --repo j-ned/app-recette
```

Limite connue : Dokploy tire l'étiquette `latest`, que la CI ne déplace que vers un digest attesté,
mais qu'un autre détenteur d'un droit d'écriture sur les paquets pourrait déplacer. Pour figer une
version, désigner l'image par son digest dans Environment
(`APP_IMAGE=ghcr.io/j-ned/recetteflix-app@sha256:<digest>`).

Le service `migrate` applique les migrations puis s'arrête ; `app` ne démarre qu'après son succès.
Elles suivent expand → contract : l'ancienne image tolère le nouveau schéma pendant le
remplacement. Seule exception, `0016` retire la colonne `recipes.is_favorite` en même temps que le
code cesse de la citer : entre la migration et le démarrage de la nouvelle image, la création d'une
recette échoue ; les lectures ne sont pas touchées.

### Rôles Postgres séparés

Par défaut, les quatre services partagent le rôle de `DATABASE_URL`, propriétaire des tables. Pour
qu'une compromission de l'application ne donne ni le schéma ni la base entière, créer trois rôles
restreints avec `deploy/postgres/roles.sql` (commande en tête du fichier, à jouer une fois avec le
rôle de `DATABASE_URL`), puis renseigner dans Environment, sur le modèle de `DATABASE_URL` :

| Variable              | Rôle                 | Droits                                                     |
| --------------------- | -------------------- | ---------------------------------------------------------- |
| `DATABASE_URL`        | propriétaire         | service `migrate` seulement : migrations                   |
| `APP_DATABASE_URL`    | `recetteflix_app`    | lecture et écriture des données, aucun droit sur le schéma |
| `CRON_DATABASE_URL`   | `recetteflix_cron`   | lecture et effacement dans les seules tables des purges    |
| `BACKUP_DATABASE_URL` | `recetteflix_backup` | lecture seule de toute la base                             |

Puis **Deploy**. Une variable absente retombe sur `DATABASE_URL` : la bascule peut se faire service
par service, et le **retour arrière** consiste à retirer la variable puis redéployer. Les commandes
d'administration qui écrivent (`set-role.mjs`) fonctionnent sous `recetteflix_app` ; une
restauration (`backup.sh restore`) demande l'URL du rôle propriétaire. Une nouvelle purge planifiée
demande d'ajouter sa table aux droits du cron dans `roles.sql` et de rejouer le script.
`.github/scripts/roles.check.sh` et le job CI `postgres` éprouvent ces droits à chaque PR.

Commandes d'exploitation (dans l'image, sans pnpm) :

```bash
docker exec <conteneur app> node dist/server/seed.mjs                      # catalogue de démo (idempotent)
docker exec <conteneur app> node dist/server/set-role.mjs <email> <rôle>   # rôle d'un compte
```

Un redéploiement coupe le site quelques secondes (Dokploy recrée le conteneur). **Rollback** :
`APP_IMAGE=ghcr.io/j-ned/recetteflix-app:sha-<commit>` (ou `@sha256:<digest>`, relevé dans le
résumé du run) dans Environment, puis Deploy ; une migration
déjà appliquée ne se défait pas ainsi, mais l'ancienne image tolère le schéma.

## 5. Tâches planifiées et sauvegardes

- `cron` lance chaque jour `purge-expired-messages` (messages > 1 an, conversations vides) et
  `purge-rate-limits` (compteurs > 2 h) et `purge-expired-rows` (sessions, liens à usage unique et
  invitations expirés depuis plus d'un jour). Un échec s'écrit dans ses journaux, la boucle continue.
  Sa sonde passe à `unhealthy` sans cycle entièrement réussi depuis plus d'un jour et une heure ;
  avec `CRON_HEARTBEAT_URL`, chaque cycle réussi remet un signal de vie à un service de surveillance
  externe, qui alerte quand il n'en reçoit plus (`.github/scripts/cron.check.sh` l'éprouve en CI).
- `backup` envoie chaque nuit (3 h UTC) un dump chiffré par gpg dans le bucket `BACKUP_S3_BUCKET`.
  La conservation se règle par une règle de cycle de vie du bucket. Avec `BACKUP_PUBLIC_KEY`, le
  dump est chiffré pour une clé publique : le serveur ne détient rien qui le déchiffre (voir
  « Clé de chiffrement des sauvegardes » plus bas). Sans elle, `BACKUP_PASSPHRASE` chiffre et
  déchiffre (AES-256) ; le conteneur refuse de démarrer sans l'une des deux.
  Un échec s'écrit dans ses journaux, la boucle continue. Sa sonde passe à `unhealthy` sans
  sauvegarde envoyée depuis plus d'un jour et une heure, mais un redéploiement remet ce compte à
  zéro : seule `BACKUP_HEARTBEAT_URL` (signal de vie remis après chaque sauvegarde envoyée, alerte
  réglée à un jour + 1 h côté surveillance) prévient à coup sûr d'une sauvegarde manquée
  (`deploy/backup/check.sh` l'éprouve en CI).
  - Sauvegarde immédiate : `docker exec <conteneur backup> backup.sh once`
  - Restauration dans une base **vide** :
    `docker exec <conteneur backup> backup.sh restore <objet> <url de la base vide>`.
    L'URL est obligatoire (sans elle rien n'est restauré, la base en service n'est jamais la cible
    par défaut) et la restauration tient en une transaction : un échec laisse la base cible intacte.
    Un objet chiffré par clé publique demande en plus la clé privée, voir ci-dessous.
  - Sessions, liens à usage unique et compteurs de débit sont sauvegardés vides : après une
    restauration, chacun se reconnecte.

### Clé de chiffrement des sauvegardes

Le serveur ne reçoit que la clé publique : qui lit ses variables d'environnement et son bucket ne
déchiffre aucune sauvegarde. `deploy/backup/check.sh` l'éprouve en CI.

1. Sur un poste de confiance, **pas sur le serveur** (gpg demande une phrase qui protège la clé privée) :

   ```bash
   gpg --quick-generate-key "Sauvegardes RecetteFlix" default default never
   gpg --export "Sauvegardes RecetteFlix" | base64 -w0          # valeur de BACKUP_PUBLIC_KEY
   gpg --armor --export-secret-keys "Sauvegardes RecetteFlix" > recetteflix-sauvegardes-privee.asc
   ```

2. Ranger `recetteflix-sauvegardes-privee.asc` et sa phrase hors du serveur, en deux exemplaires
   (gestionnaire de mots de passe, support hors ligne). **Perdre l'un des deux rend toutes les
   sauvegardes illisibles.**
3. Dans Dokploy : renseigner `BACKUP_PUBLIC_KEY`, redéployer, lancer `backup.sh once`, puis
   **restaurer cet objet dans une base vide** avant de retirer `BACKUP_PASSPHRASE` du serveur.
   L'ancienne phrase reste à conserver hors du serveur tant que le bucket contient des objets
   chiffrés par elle (le temps du cycle de vie).

Restaurer un objet chiffré par clé publique : la clé privée est apportée le temps de l'opération,
dans un conteneur à part, lisible par l'utilisateur du conteneur (`chmod 644` sur un dossier
temporaire, effacé ensuite) ; `BACKUP_PASSPHRASE` porte alors la phrase de la clé privée.

```bash
docker run --rm --network <réseau de la base> --env-file <variables BACKUP_S3_* et DATABASE_URL> \
  -e BACKUP_PASSPHRASE -e BACKUP_PRIVATE_KEY_FILE=/cle/privee.asc \
  -v "$PWD/recetteflix-sauvegardes-privee.asc:/cle/privee.asc:ro" \
  ghcr.io/j-ned/recetteflix-backup:latest restore <objet> <url de la base vide>
```

Retour en arrière : vider `BACKUP_PUBLIC_KEY` et remettre `BACKUP_PASSPHRASE` ; les objets déjà
chiffrés par clé publique restent lisibles avec la clé privée.

**Tester une restauration** au moins une fois : une sauvegarde jamais restaurée n'est pas une sauvegarde.

## 6. Recette après déploiement

- [ ] `GET https://<domaine>/api/health` → `{"status":"ok"}` ; `GET /api/recipes` → 200.
- [ ] `GET https://<domaine>/api/health/ready` → 200 (la base répond) ; c'est l'adresse à donner à
      la surveillance externe, `/api/health` restant la sonde de vie du conteneur.
- [ ] `/connexion`, `/inscription` rechargées directement (deep link) → la page s'affiche.
- [ ] Inscription → email reçu (Resend) → lien → session ouverte (cookie `__Secure-rf.session_token`,
      `HttpOnly`, `Secure`, `SameSite=Lax`).
- [ ] Créer, modifier, supprimer sa recette ; favoris ; « Continuer avec Google ».
- [ ] 11 connexions ratées depuis la même IP en une minute → 429 ; une autre IP n'est pas bloquée (vérifie `CLIENT_IP_HEADER`).
- [ ] En-têtes : `Strict-Transport-Security`, `X-Content-Type-Options`, `Cache-Control: no-store`
      sur `/api/*`, cache immuable sur les fichiers hachés.
- [ ] Photos : envoi, affichage `/photos/recipes/<id>.webp`, suppression.

## Points vérifiés et limites

- Ce qu'une copie de la base ne livre pas : mots de passe, liens magiques et liens de
  réinitialisation (empreintes seulement), secrets TOTP et codes de secours (chiffrés), jetons
  d'invitation (empreintes), jetons Google (jamais écrits). Ce qu'elle livre encore : les jetons de
  session, que Better Auth 1.7 ne sait pas stocker hachés ; ils sont exclus des sauvegardes et
  purgés à expiration. Les secrets TOTP sont chiffrés avec `BETTER_AUTH_SECRET` : le changer
  oblige chacun à réactiver sa double authentification.

- L'import d'une recette par URL tourne dans un processus à part du conteneur `app`
  (`dist/server/import-worker.mjs`, lancé par `server/import/isolated-import.ts`) : aucune variable
  d'environnement (ni base, ni secrets), lecture limitée à `dist/server`, ni écriture ni lancement
  de processus, 128 Mo de tas, tué au bout de 12 s, quatre imports simultanés au plus
  (503 au-delà), un seul par compte (429). Il partage
  le réseau du conteneur : le garde anti-SSRF reste la seule barrière vers les adresses internes.
  Le serveur refuse de démarrer en production sans ce fichier ; `verify-image.sh` éprouve l'import
  dans l'image avant sa publication. À partir de Node 25, `--permission` coupe aussi le réseau : le
  passage à Node 26 demande d'ajouter `--allow-net` au lancement du processus.

- `server/node/site.ts` porte les règles du site (en-têtes de sécurité, CSP appliquée avec l'hôte
  S3 de R2 déduit de la configuration, cache, fallback SPA, 404 des fichiers absents) ; testé par
  `server/node/site.spec.ts`. Les navigateurs remontent les ressources refusées à
  `POST /api/csp-reports`, journalisées en `csp-violation` (directive et origine seulement).
- Les trois services tournent sans capacité Linux (`cap_drop: ALL`), sans élévation de privilèges
  et sous plafonds de mémoire, de CPU et de processus (`.github/scripts/compose.check.sh` le
  contrôle). Un conteneur tué pour mémoire (`OOMKilled`) se relance : relever alors `mem_limit`.
  Postgres restant un service Dokploy joint par `dokploy-network`, la pile n'a pas de réseau isolé.
- Une requête d'API est coupée à 30 s (504, `API_REQUEST_TIMEOUT_MS`), mais le travail en cours
  n'est pas interrompu.
- Le job CI `image` démarre l'image réelle devant un Postgres jetable (`.github/scripts/verify-image.sh` :
  migrations rejouables, deep links, en-têtes, limitation de débit par visiteur, non root) et
  éprouve la sauvegarde chiffrée jusqu'à la restauration (`deploy/backup/check.sh`).
- Les deux images sont scannées avant publication (`.github/scripts/scan-image.sh`) : une
  vulnérabilité critique qui a un correctif bloque la publication, donc le déploiement. Le remède
  est une PR qui met à jour l'image de base ou la dépendance. Les images en production sont
  rescannées chaque lundi (workflow « Scan des images publiées », lançable à la main) : un échec
  est notifié par GitHub.
- `pnpm check:server-bundle` construit le bundle et le démarre (`/api/health` → 200) ; le job CI
  `postgres` applique les migrations depuis zéro et éprouve transactions, verrous et purges sur un
  vrai Postgres 18.
- Chaque réponse de l'API porte un en-tête `x-request-id`. Le journal d'accès est une ligne JSON par
  réponse (`method`, `path` sans chaîne de requête, `status`, `durationMs`, `requestId`) et une
  erreur non gérée reprend le même `requestId` : `docker logs … | grep <identifiant>` relie un
  signalement à sa cause. Le 504 du délai d'API est journalisé sans identifiant.
- Les photos publiques portent `cdn-cache-control: max-age=3600` (plafond du cache CDN).
- Pas de SSR : l'app est servie en CSR.
