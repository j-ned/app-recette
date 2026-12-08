#!/usr/bin/env bash
# Éprouve la séparation des rôles Postgres (`deploy/postgres/roles.sql`) devant un Postgres 18
# jetable, avec les images réelles et les commandes des services du compose :
#   - le service `migrate` applique le schéma avec le rôle propriétaire ;
#   - l'application sert et écrit avec son rôle, qui ne peut ni créer, ni modifier, ni supprimer
#     une table ;
#   - le cron purge avec son rôle, qui ne lit pas les comptes et n'efface pas les recettes ;
#   - la sauvegarde exporte avec son rôle, qui n'écrit rien ;
#   - une table créée plus tard par une migration est ouverte à l'application sans nouvelle commande.
#   .github/scripts/roles.check.sh <image application> <image sauvegarde>
set -euo pipefail
app_image=${1:?image de l\'application attendue}
backup_image=${2:?image de sauvegarde attendue}
DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../deploy" && pwd)"
id="recetteflix-roles-$$"
db="$id-db"
app="$id-app"
origin=https://recetteflix.example.test
ENV_FILE="$(mktemp)"

cleanup() {
  docker rm -f "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  rm -f "$ENV_FILE"
}
trap cleanup EXIT
fail() { echo "ÉCHEC : $1" >&2; exit 1; }

sed -E 's/^([A-Z0-9_]+)=$/\1=valeur/' "$DEPLOY/env.production.example" > "$ENV_FILE"
rendered="$(docker compose --env-file "$ENV_FILE" -f "$DEPLOY/compose.yaml" config --format json)"
command_of() { jq -e ".services.$1.command | arrays" <<<"$rendered"; }
migrate_json="$(command_of migrate)" || fail "le compose n'a pas de service migrate"
app_json="$(command_of app)" || fail "le service app relance encore les migrations (pas de commande propre)"
mapfile -t migrate_command < <(jq -r '.[]' <<<"$migrate_json")
mapfile -t app_command < <(jq -r '.[]' <<<"$app_json")

docker network create "$id" >/dev/null
docker run -d --name "$db" --network "$id" -e POSTGRES_USER=owner -e POSTGRES_PASSWORD=owner-pw \
  -e POSTGRES_DB=recetteflix postgres:18-alpine >/dev/null
# Sondé en TCP : pendant son initialisation, Postgres répond déjà sur son socket local, puis
# redémarre avant d'accepter les connexions des autres conteneurs.
ready=0
for _ in $(seq 1 60); do docker exec "$db" pg_isready -h 127.0.0.1 -U owner -d recetteflix >/dev/null 2>&1 && { ready=1; break; }; sleep 1; done
test "$ready" = 1 || fail "Postgres ne répond pas en TCP"

url() { echo "postgresql://$1:$1-pw@$db:5432/recetteflix"; }
# Requête jouée sous un rôle, depuis le conteneur de la base.
as() { docker exec -e PGPASSWORD="$1-pw" "$db" psql -h 127.0.0.1 -U "$1" -d recetteflix -v ON_ERROR_STOP=1 -Atqc "$2"; }
allowed() { as "$1" "$2" >/dev/null 2>&1 || fail "$1 devrait pouvoir : $2"; }
denied() { ! as "$1" "$2" >/dev/null 2>&1 || fail "$1 ne devrait pas pouvoir : $2"; }
roles() {
  docker exec -i "$db" psql -U owner -d recetteflix -v ON_ERROR_STOP=1 -q \
    -v app_password=recetteflix_app-pw -v cron_password=recetteflix_cron-pw \
    -v backup_password=recetteflix_backup-pw < "$DEPLOY/postgres/roles.sql" >/dev/null
}

# Le service `migrate` du compose, sous le rôle propriétaire.
docker run --rm --network "$id" -e "DATABASE_URL=$(url owner)" "$app_image" "${migrate_command[@]}" >/dev/null
# Deux passes : le script se rejoue sans erreur (rotation d'un mot de passe, nouveau droit).
roles
roles

# --- Application : lit et écrit, ne touche pas au schéma ---------------------------------------
denied recetteflix_app 'CREATE TABLE intrus (id int)'
denied recetteflix_app 'ALTER TABLE users ADD COLUMN intrus text'
denied recetteflix_app 'DROP TABLE recipes'
denied recetteflix_app 'TRUNCATE recipes'
denied recetteflix_app 'CREATE ROLE intrus'
allowed recetteflix_app 'SELECT count(*) FROM recipes'

docker run -d --name "$app" --network "$id" --read-only --tmpfs /tmp -p 127.0.0.1::3000 \
  --cap-drop ALL --security-opt no-new-privileges:true \
  -e "DATABASE_URL=$(url recetteflix_app)" \
  -e "ALLOWED_ORIGINS=$origin" -e "BETTER_AUTH_URL=$origin" \
  -e BETTER_AUTH_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef \
  -e GOOGLE_CLIENT_ID=verify.apps.googleusercontent.com -e GOOGLE_CLIENT_SECRET=verify-secret \
  -e RESEND_API_KEY=re_verify_key -e 'EMAIL_FROM=RecetteFlix <noreply@example.test>' \
  -e S3_ENDPOINT=https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com \
  -e S3_ACCESS_KEY_ID=verify-key -e S3_SECRET_ACCESS_KEY=verify-secret -e S3_BUCKET=verify-bucket \
  -e "S3_PUBLIC_BASE_URL=$origin/photos" -e TRUST_PROXY=true -e CLIENT_IP_HEADER=cf-connecting-ip \
  "$app_image" "${app_command[@]}" >/dev/null
base="http://127.0.0.1:$(docker port "$app" 3000/tcp | head -1 | sed 's/.*://')"
up=0
for _ in $(seq 1 60); do curl -fsS -o /dev/null "$base/api/health" 2>/dev/null && { up=1; break; }; sleep 1; done
test "$up" = 1 || { docker logs "$app" >&2; fail "l'application ne démarre pas sous son rôle"; }
test "$(curl -s -o /dev/null -w '%{http_code}' "$base/api/recipes")" = 200 || fail "le catalogue ne se lit pas sous le rôle de l'application"
# Une connexion ratée écrit un compteur de débit : l'écriture passe sous le rôle de l'application.
login="$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/api/auth/sign-in/email" \
  -H 'Content-Type: application/json' -H "Origin: $origin" -H 'CF-Connecting-IP: 198.51.100.4' \
  -d '{"email":"inconnu@example.test","password":"mauvais-mot-de-passe"}')"
test "$login" = 401 || { docker logs "$app" >&2; fail "connexion ratée : $login, attendu 401"; }
test "$(as owner 'SELECT count(*) FROM rate_limits')" -ge 1 || fail "aucun compteur de débit écrit par l'application"

# --- Cron : purge ses tables, rien d'autre -----------------------------------------------------
for purge in purge-expired-messages purge-rate-limits purge-expired-rows; do
  docker run --rm --network "$id" -e NODE_ENV=production -e "DATABASE_URL=$(url recetteflix_cron)" \
    "$app_image" node "dist/server/$purge.mjs" >/dev/null || fail "$purge échoue sous le rôle du cron"
done
denied recetteflix_cron 'SELECT email FROM users'
denied recetteflix_cron 'SELECT password FROM accounts'
denied recetteflix_cron 'DELETE FROM recipes'
denied recetteflix_cron 'INSERT INTO sessions (id) VALUES (1)'
denied recetteflix_cron 'CREATE TABLE intrus (id int)'

# --- Sauvegarde : lit tout, n'écrit rien -------------------------------------------------------
docker run --rm --network "$id" --entrypoint pg_dump "$backup_image" --format=custom --no-owner \
  --no-privileges --no-sync --file /dev/null --dbname "$(url recetteflix_backup)" \
  || fail "pg_dump échoue sous le rôle de sauvegarde"
denied recetteflix_backup 'DELETE FROM recipes'
denied recetteflix_backup "UPDATE users SET role = 'admin'"
denied recetteflix_backup 'CREATE TABLE intrus (id int)'

# --- Migration future : la nouvelle table s'ouvre d'elle-même à l'application ------------------
as owner 'CREATE TABLE table_future (id int)' >/dev/null
allowed recetteflix_app 'INSERT INTO table_future VALUES (1)'
allowed recetteflix_backup 'SELECT * FROM table_future'
denied recetteflix_cron 'SELECT * FROM table_future'

echo "Rôles Postgres vérifiés : application sans DDL, cron borné à ses purges, sauvegarde en lecture seule."
