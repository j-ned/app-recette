#!/usr/bin/env bash
# Éprouve le service `cron` tel que `deploy/compose.yaml` le décrit (commande et sonde extraites du
# fichier rendu), avec l'image réelle devant un Postgres 18 jetable : un cycle de purges réussi rend
# la sonde verte et remet le signal de vie ; une purge en échec ou un dernier succès trop ancien la
# rendent rouge, sans signal de vie.
#   .github/scripts/cron.check.sh <image>
set -euo pipefail
image=${1:?image attendue}
DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../deploy" && pwd)"
id="recetteflix-cron-$$"
db="$id-db"
beacon="$id-beacon"
password=verify
ENV_FILE="$(mktemp)"

cleanup() {
  docker rm -f "$id-ok" "$id-ko" "$beacon" "$db" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  rm -f "$ENV_FILE"
}
trap cleanup EXIT
fail() { echo "ÉCHEC : $1" >&2; exit 1; }

sed -E 's/^([A-Z0-9_]+)=$/\1=valeur/' "$DEPLOY/env.production.example" > "$ENV_FILE"
rendered="$(docker compose --env-file "$ENV_FILE" -f "$DEPLOY/compose.yaml" config --format json)"
# `config` garde l'échappement `$$` du compose : Docker le réduit à `$` au lancement, ici aussi.
unescaped='gsub("\\$\\$"; "$")'
script="$(jq -er ".services.cron.command | last | $unescaped" <<<"$rendered")"
probe="$(jq -er ".services.cron.healthcheck.test | select(.[0] == \"CMD-SHELL\") | .[1] | $unescaped" <<<"$rendered")" \
  || fail "le service cron n'a pas de sonde CMD-SHELL"

docker network create "$id" >/dev/null
docker run -d --name "$db" --network "$id" -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=recetteflix \
  postgres:18-alpine >/dev/null
# Sondé en TCP : pendant son initialisation, Postgres répond déjà sur son socket local, puis
# redémarre avant d'accepter les connexions des autres conteneurs.
ready=0
for _ in $(seq 1 60); do docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d recetteflix >/dev/null 2>&1 && { ready=1; break; }; sleep 1; done
test "$ready" = 1 || fail "Postgres ne répond pas en TCP"
database_url="postgresql://postgres:$password@$db:5432/recetteflix"
docker run --rm --network "$id" -e "DATABASE_URL=$database_url" "$image" node dist/server/migrate.mjs >/dev/null

# Faux service de surveillance : note chaque signal de vie reçu.
docker run -d --name "$beacon" --network "$id" "$image" node -e \
  "require('node:http').createServer((q,s)=>{console.log('signal',q.url);s.end()}).listen(8080)" >/dev/null

cron() { # <nom> <url de base>
  docker run -d --name "$1" --network "$id" --read-only --tmpfs /tmp \
    --cap-drop ALL --security-opt no-new-privileges:true --memory 256m --pids-limit 64 \
    -e NODE_ENV=production \
    -e "DATABASE_URL=$2" -e "CRON_HEARTBEAT_URL=http://$beacon:8080/vie" "$image" sh -c "$script" >/dev/null
}
healthy() { docker exec "$1" sh -c "$probe" >/dev/null 2>&1; }
cycle_done() { # attend la fin du premier cycle : la boucle s'endort
  for _ in $(seq 1 60); do docker exec "$1" sh -c 'grep -qx sleep /proc/[0-9]*/comm' 2>/dev/null && return 0; sleep 1; done
  docker logs "$1" >&2
  fail "le premier cycle de $1 ne se termine pas"
}

cron "$id-ok" "$database_url"
cycle_done "$id-ok"
healthy "$id-ok" || { docker logs "$id-ok" >&2; fail "sonde rouge après un cycle réussi"; }
docker logs "$beacon" 2>&1 | grep -qx 'signal /vie' || fail "signal de vie non reçu après un cycle réussi"

# Dernier succès vieux de plus d'un jour et une heure : la boucle est arrêtée ou échoue depuis.
docker exec "$id-ok" sh -c 'echo $(( $(date +%s) - 90001 )) > /tmp/cron-last-success'
healthy "$id-ok" && fail "sonde verte alors que le dernier succès date de plus de 25 h"

signals_before="$(docker logs "$beacon" 2>&1 | grep -c '^signal' || true)"
cron "$id-ko" "postgresql://postgres:$password@$id-absent:5432/recetteflix"
cycle_done "$id-ko"
healthy "$id-ko" && fail "sonde verte alors que les purges échouent"
test "$(docker logs "$beacon" 2>&1 | grep -c '^signal' || true)" = "$signals_before" \
  || fail "signal de vie remis alors que les purges échouent"

echo "Service cron vérifié : sonde et signal de vie suivent le dernier cycle réussi."
