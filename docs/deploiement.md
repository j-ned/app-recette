# Mise en production — RecetteFlix (VPS, Docker, PostgreSQL)

Un seul processus Node (`dist/server/index.mjs`, bundle de `server/index.ts`) sert l'API Hono,
les photos (`/photos/…`) et le front Angular compilé, sur **la même origine** : les cookies de
session restent `SameSite=Lax` et le CSRF repose sur l'en-tête `Origin` (ADR-0003). Il tourne
dans une image Docker sans `node_modules`, à côté d'un PostgreSQL 18 (`deploy/compose.yaml`). Un proxy
HTTPS (Caddy fourni, ou nginx déjà présent sur l'hôte) termine TLS devant l'application.

**Pas de Redis** : la limitation de débit et les sessions Better Auth sont déjà dans Postgres
(ADR-0002) ; un seul processus applicatif n'a pas besoin d'état partagé supplémentaire.

## 1. Ressources externes (inchangées)

| Ressource              | À vérifier pour le nouveau domaine                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| DNS                    | enregistrement `A`/`AAAA` de `<domaine>` vers l'IP du VPS                                                                       |
| Resend                 | domaine d'expédition vérifié (SPF/DKIM) ; clé restreinte à l'envoi                                                              |
| Google OAuth           | URI de redirection `https://<domaine>/api/auth/callback/google`                                                                 |
| Cloudflare R2 (photos) | bucket **privé** `recetteflix-img` (UE), jeton limité au bucket, CORS `PUT` depuis `https://<domaine>`, cycle de vie `tmp/` 1 j |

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
4. `S3_ENDPOINT` doit porter l'hôte exact du bucket : pour `recetteflix-img` (UE),
   `https://<compte>.eu.r2.cloudflarestorage.com` ; sans `.eu`, R2 répond 403 au pré-vol CORS.

## 2. Préparer le VPS (une fois)

```bash
sudo mkdir -p /opt/recetteflix && sudo chown "$USER" /opt/recetteflix
git clone git@github.com:j-ned/app-recette.git /opt/recetteflix
cd /opt/recetteflix
cp deploy/env.production.example .env && chmod 600 .env   # puis remplir les valeurs
```

Variables : voir `deploy/env.production.example`. `deploy/compose.yaml` fixe `NODE_ENV=production`,
`TRUST_PROXY=true` et construit `DATABASE_URL` vers le service `db`. L'API **refuse de démarrer**
si une variable requise manque (le message ne cite que les noms). `APP_STAGE=preview` sert une
instance de recette (Google et R2 facultatifs) ; elle exige ses propres origines.

Postgres de l'hôte au lieu du conteneur `db` : retirer le service `db` et `depends_on`, et poser
`DATABASE_URL` dans `.env` (le conteneur joint l'hôte par `host.docker.internal` avec
`extra_hosts: ['host.docker.internal:host-gateway']`, ou par le réseau `host`).

## 3. Reprendre les données de Neon (une fois, fenêtre de maintenance)

Utiliser l'URL **directe** (non poolée) de la branche de prod Neon.

```bash
cd /opt/recetteflix
docker compose up -d db
# Dump au format custom depuis Neon (client 18 via l'image, rien à installer sur l'hôte)
docker run --rm -v "$PWD":/backup postgres:18-alpine \
  pg_dump --format=custom --no-owner --no-acl --file=/backup/neon.dump "$NEON_DIRECT_URL"
# Restauration dans une base vide, migrations comprises (drizzle.__drizzle_migrations).
# Le schéma neon_auth (auth intégrée de Neon, inutilisée par l'app) est écarté.
docker compose cp neon.dump db:/tmp/neon.dump
docker compose exec db sh -c 'pg_restore --list /tmp/neon.dump | grep -v neon_auth > /tmp/objets.list \
  && pg_restore --no-owner --no-acl --exit-on-error -L /tmp/objets.list \
       -U "$POSTGRES_USER" -d "$POSTGRES_DB" /tmp/neon.dump \
  && rm /tmp/neon.dump /tmp/objets.list'
```

Postgres du VPS en **version 18 au moins** : Neon tourne en 18, et `pg_restore` ne lit pas une
archive produite par un `pg_dump` plus récent que lui.

Puis, pour vérifier que le schéma est à jour (ne doit rien appliquer) :

```bash
docker compose run --rm app node dist/server/migrate.mjs
```

Garder `BETTER_AUTH_SECRET` identique à celui de Vercel pour ne pas invalider les sessions ; sinon
tout le monde est déconnecté (sans perte de données). Supprimer `neon.dump` une fois la reprise validée.

## 4. Déployer / mettre à jour

```bash
cd /opt/recetteflix
git pull
docker compose build app
docker compose run --rm app node dist/server/migrate.mjs   # migrations d'abord (additives)
docker compose up -d                                       # ou : --profile caddy up -d
```

Toutes les migrations sont additives (expand → contract) : l'ancienne image tourne pendant la
migration. **Rollback** : `git checkout <tag précédent> && docker compose up -d --build app` ;
le schéma reste compatible.

Commandes d'exploitation (dans l'image, sans pnpm) :

```bash
docker compose run --rm app node dist/server/seed.mjs                       # catalogue de démo (idempotent)
docker compose run --rm app node dist/server/set-role.mjs <email> <rôle>    # rôle d'un compte
```

## 5. Tâches planifiées (crontab de l'hôte)

Remplacent l'ancien workflow GitHub « Conservation des données » et la sauvegarde continue de Neon.

```cron
# Purge : messages > 1 an, conversations vides, compteurs de débit > 2 h
17 3 * * * cd /opt/recetteflix && docker compose run --rm app node dist/server/purge-expired-messages.mjs && docker compose run --rm app node dist/server/purge-rate-limits.mjs
# Sauvegarde quotidienne, 14 jours conservés — à copier aussi hors du VPS
40 3 * * * cd /opt/recetteflix && mkdir -p backups && docker compose exec -T db pg_dump -U recetteflix -Fc recetteflix > backups/recetteflix-$(date +\%F).dump && find backups -name '*.dump' -mtime +14 -delete
```

**Tester une restauration** au moins une fois : une sauvegarde jamais restaurée n'est pas une sauvegarde.

## 6. Proxy HTTPS

- **Caddy (fourni)** : `APP_DOMAIN=<domaine>` dans `.env`, puis `docker compose --profile caddy up -d`.
  Certificat Let's Encrypt automatique ; ports 80/443 ouverts sur le pare-feu.
- **nginx déjà sur l'hôte** : `proxy_pass http://127.0.0.1:3000;` avec
  `proxy_set_header Host $host;` et `proxy_set_header X-Forwarded-For $remote_addr;` (écraser,
  pas ajouter : l'IP client sert à la limitation de débit).

Ne jamais exposer le port 3000 ni 5432 publiquement (compose les lie à `127.0.0.1`).

## 7. Recette après déploiement

- [ ] `GET https://<domaine>/api/health` → `{"status":"ok"}` ; `GET /api/recipes` → 200.
- [ ] `/connexion`, `/inscription` rechargées directement (deep link) → la page s'affiche.
- [ ] Inscription → email reçu (Resend) → lien → session ouverte (cookie `__Secure-rf.session_token`,
      `HttpOnly`, `Secure`, `SameSite=Lax`).
- [ ] Créer, modifier, supprimer sa recette ; favoris ; « Continuer avec Google ».
- [ ] 11 connexions ratées depuis la même IP en une minute → 429 (vérifie `TRUST_PROXY` et l'en-tête du proxy).
- [ ] En-têtes : `Strict-Transport-Security`, `X-Content-Type-Options`, `Cache-Control: no-store`
      sur `/api/*`, cache immuable sur les fichiers hachés.
- [ ] Photos : envoi, affichage `/photos/recipes/<id>.webp`, suppression.

## Points vérifiés et limites

- `server/node/site.ts` reprend les règles de l'ancien `vercel.json` (en-têtes de sécurité, CSP en
  `Report-Only` avec l'hôte S3 de R2 déduit de la configuration, cache, fallback SPA, 404 des
  fichiers absents) ; testé par `server/node/site.spec.ts`.
- Une requête d'API est coupée à 30 s (504, `API_REQUEST_TIMEOUT_MS`), mais le travail en cours
  n'est pas interrompu comme le faisait `maxDuration` sur Vercel.
- `pnpm check:server-bundle` construit le bundle et le démarre (`/api/health` → 200) ; le job CI
  `postgres` applique les migrations depuis zéro et éprouve transactions, verrous et purges sur un
  vrai Postgres 18.
- Les en-têtes `vercel-cdn-cache-control` / `vercel-cache-tag` des photos sont inertes hors Vercel.
- Pas de SSR : l'app est servie en CSR.
