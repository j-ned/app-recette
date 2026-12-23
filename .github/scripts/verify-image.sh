#!/usr/bin/env bash
# Garanties de l'image de production, jugées sur un vrai démarrage devant un Postgres 18 jetable :
# refus de démarrer sans configuration, migrations appliquées au démarrage et rejouables, deep link
# servi par la coquille, 404 des fichiers absents, en-têtes de sécurité et de cache, limitation de
# débit par l'adresse du visiteur derrière le tunnel Cloudflare, import par URL dans son processus à
# part, utilisateur non root.
#   .github/scripts/verify-image.sh <image>
set -euo pipefail
image=${1:?image attendue}
id="recetteflix-verify-$$"
db="$id-db"
app="$id-app"
origin=https://recetteflix.example.test
password=verify

cleanup() {
  docker rm -f "$app" "$db" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
}
trap cleanup EXIT
fail() { echo "ÉCHEC : $1" >&2; exit 1; }

docker network create "$id" >/dev/null
docker run -d --name "$db" --network "$id" -e POSTGRES_PASSWORD="$password" -e POSTGRES_DB=recetteflix \
  postgres:18-alpine >/dev/null
# Sondé en TCP : pendant son initialisation, Postgres répond déjà sur son socket local, puis
# redémarre avant d'accepter les connexions des autres conteneurs.
ready=0
for _ in $(seq 1 60); do docker exec "$db" pg_isready -h 127.0.0.1 -U postgres -d recetteflix >/dev/null 2>&1 && { ready=1; break; }; sleep 1; done
test "$ready" = 1 || fail "Postgres ne répond pas en TCP"

database_url="postgresql://postgres:$password@$db:5432/recetteflix"
# Configuration de production factice : rien n'est envoyé (ni mail, ni photo, ni Google).
ENV=(
  -e "DATABASE_URL=$database_url"
  -e "ALLOWED_ORIGINS=$origin" -e "BETTER_AUTH_URL=$origin"
  -e BETTER_AUTH_SECRET=0123456789abcdef0123456789abcdef0123456789abcdef
  -e GOOGLE_CLIENT_ID=verify.apps.googleusercontent.com -e GOOGLE_CLIENT_SECRET=verify-secret
  -e RESEND_API_KEY=re_verify_key -e 'EMAIL_FROM=RecetteFlix <noreply@example.test>'
  -e S3_ENDPOINT=https://0123456789abcdef0123456789abcdef.eu.r2.cloudflarestorage.com
  -e S3_ACCESS_KEY_ID=verify-key -e S3_SECRET_ACCESS_KEY=verify-secret -e S3_BUCKET=verify-bucket
  -e "S3_PUBLIC_BASE_URL=$origin/photos"
  -e TRUST_PROXY=true -e CLIENT_IP_HEADER=cf-connecting-ip
)

# Une configuration de production incomplète arrête le conteneur au lieu de dégrader en silence.
if timeout 60 docker run --rm --network "$id" -e NODE_ENV=production -e "DATABASE_URL=$database_url" "$image" >/dev/null 2>&1; then
  fail "l'image démarre sans configuration de production complète"
fi

start() {
  # Resend détourné vers le conteneur lui-même : l'inscription de contrôle n'envoie rien dehors.
  # Mêmes restrictions que `deploy/compose.yaml` : l'image doit servir sans capacité ni privilège.
  docker run -d --name "$app" --network "$id" --read-only --tmpfs /tmp -p 127.0.0.1::3000 \
    --cap-drop ALL --security-opt no-new-privileges:true --memory 1g --pids-limit 256 \
    --add-host api.resend.com:127.0.0.1 \
    "${ENV[@]}" "$image" >/dev/null
  base="http://127.0.0.1:$(docker port "$app" 3000/tcp | head -1 | sed 's/.*://')"
  for _ in $(seq 1 60); do curl -fsS -o /dev/null "$base/api/health" 2>/dev/null && return 0; sleep 1; done
  docker logs "$app" >&2
  fail "l'API ne répond pas sur /api/health"
}

# Deux démarrages : les migrations se rejouent sans erreur sur une base déjà migrée.
start
docker rm -f "$app" >/dev/null
start
applied=$(docker exec "$db" psql -U postgres -d recetteflix -At -c 'select count(*) from drizzle.__drizzle_migrations')
expected=$(docker run --rm --entrypoint sh "$image" -c 'ls server/db/migrations/*.sql | wc -l')
test "$applied" = "$expected" || fail "$applied migration(s) appliquée(s) sur $expected"

status() { curl -s -o /dev/null -w '%{http_code}' "$base$1"; }
header() { curl -s -o /dev/null -D - "$base$1" | tr -d '\r' | awk -F': ' -v h="$2" 'tolower($1) == tolower(h) { sub(/^[^:]*: /, ""); print }'; }
expect() { test "$2" = "$3" || fail "$1 : « $2 », attendu « $3 »"; }

# Deep link servi par la coquille ; fichier absent : 404, jamais la coquille.
for page in / /connexion /inscription; do
  expect "statut de $page" "$(status "$page")" 200
  case "$(header "$page" Content-Type)" in text/html*) ;; *) fail "$page ne sert pas de HTML" ;; esac
done
expect "statut d'un bundle absent" "$(status /main-AAAAAAAA.js)" 404
expect "statut d'une route d'API inconnue" "$(status /api/inconnue)" 404
expect "statut du catalogue" "$(status /api/recipes)" 200

for path in / /api/health; do
  expect "X-Content-Type-Options de $path" "$(header "$path" X-Content-Type-Options)" nosniff
  test -n "$(header "$path" Strict-Transport-Security)" || fail "HSTS absent sur $path"
done
expect "cache de /api/recipes" "$(header /api/recipes Cache-Control)" no-store
# Politique de contenu appliquée, pas seulement observée, avec l'hôte R2 et la collecte des rapports.
csp="$(header / Content-Security-Policy)"
case "$csp" in *"script-src 'self'"*"frame-ancestors 'none'"*"report-uri /api/csp-reports"*) ;; *) fail "CSP appliquée absente ou incomplète sur / : « $csp »" ;; esac
test -z "$(header / Content-Security-Policy-Report-Only)" || fail "la CSP de / est encore en mode rapport"

# Limitation de débit de la connexion (10 essais / min) comptée par visiteur (CF-Connecting-IP),
# alors que le tunnel est le même dernier saut de X-Forwarded-For pour tout le monde.
login() {
  curl -s -o /dev/null -w '%{http_code}' -X POST "$base/api/auth/sign-in/email" \
    -H 'Content-Type: application/json' -H "Origin: $origin" \
    -H "CF-Connecting-IP: $1" -H 'X-Forwarded-For: 172.18.0.5' \
    -d '{"email":"inconnu@example.test","password":"mauvais-mot-de-passe"}'
}
# Les fenêtres de débit sont calées sur la minute d'horloge : une rafale à cheval sur deux minutes
# verrait son compteur repartir de zéro. Trop près de la fin, elle attend la minute suivante.
second=$((10#$(date +%S)))
if [ "$second" -ge 45 ]; then sleep $((61 - second)); fi
for _ in $(seq 1 10); do login 198.51.100.4 >/dev/null; done
expect "11e essai du même visiteur" "$(login 198.51.100.4)" 429
expect "premier essai d'un autre visiteur" "$(login 198.51.100.5)" 401

# L'import par URL, de la route au processus à part, avec les permissions que lui donne le serveur :
# le refus d'une adresse interne prouve que le processus démarre, lit sa demande, résout un nom et
# applique le garde. Un processus privé de réseau répondrait autre chose (« Impossible de joindre »).
api_post() {
  curl -s -X POST "$base$1" -H 'Content-Type: application/json' -H "Origin: $origin" \
    -H 'CF-Connecting-IP: 198.51.100.6' "${@:3}" -d "$2"
}
account='"email":"import@example.test","password":"verify-import-passphrase"'
api_post /api/auth/sign-up/email "{\"name\":\"Import\",$account}" -o /dev/null
docker exec "$db" psql -U postgres -d recetteflix -qc "update users set email_verified = true where email = 'import@example.test'"
# `|| true` : sans cookie, grep échoue et l'échec doit être celui, lisible, de la ligne suivante.
session=$(api_post /api/auth/sign-in/email "{$account}" -o /dev/null -D - | tr -d '\r' | grep -ioP '^set-cookie: \K__Secure-rf\.session_token=[^;]+' || true)
test -n "$session" || fail "connexion du compte de contrôle refusée"
imported=$(api_post /api/recipes/import-url '{"url":"http://localhost/recette"}' -H "Cookie: $session" -w ' %{http_code}')
case "$imported" in
  *'Adresse de destination non autorisée'*' 422') ;;
  *) fail "import par URL : « $imported »" ;;
esac

test "$(docker exec "$app" id -u)" != 0 || fail "le conteneur tourne en root"

echo "Image $image vérifiée."
