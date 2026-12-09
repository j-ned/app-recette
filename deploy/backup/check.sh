#!/usr/bin/env bash
# Juge l'image de sauvegarde de bout en bout, devant un Postgres et un stockage S3 (MinIO) jetables :
# une base témoin est sauvegardée, l'objet envoyé est chiffré, puis restauré dans une base vide dont
# le contenu doit être identique. Une mauvaise phrase ne restaure rien, une restauration sans base
# désignée non plus, et un dump en échec n'est jamais envoyé. Seule une sauvegarde envoyée date le
# dernier succès et remet le signal de vie ; la sonde du service `backup` de `deploy/compose.yaml`
# rougit sans succès depuis plus d'un jour et une heure. Même script en CI et en local, après
# `docker build -t recetteflix-backup:ci deploy/backup`.
#   deploy/backup/check.sh [image]
set -euo pipefail

IMAGE="${1:-recetteflix-backup:ci}"
NETWORK=recetteflix-backup-ci
DB=recetteflix-backup-db
S3=recetteflix-backup-s3
LOOP=recetteflix-backup-loop
BUCKET=backups
DEPLOY="$(cd "$(dirname "$0")/.." && pwd)"

STUBS="$(mktemp -d)"

cleanup() {
  docker rm -f "$DB" "$S3" "$LOOP" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
  rm -rf "$STUBS"
}
trap cleanup EXIT
cleanup
mkdir -p "$STUBS/bin" "$STUBS/tmp" "$STUBS/state"

# La boucle nocturne, jouée sans Docker devant des outils factices : `pg_dump` échoue, le chiffrement
# et l'envoi réussiraient. Un dump en échec ne doit ni partir vers le stockage ni être annoncé envoyé.
stub() {
  cat >"$STUBS/bin/$1"
  chmod +x "$STUBS/bin/$1"
}
# Premier tour sans attente ; au second, la boucle est arrêtée.
stub sleep <<'SH'
#!/bin/sh
if [ -e "$STUBS/slept" ]; then kill "$PPID"; exit 0; fi
: >"$STUBS/slept"
SH
stub pg_dump <<'SH'
#!/bin/sh
echo 'pg_dump: connexion refusée' >&2
exit 1
SH
stub gpgconf <<'SH'
#!/bin/sh
exit 0
SH
# Écrivent le fichier demandé par `--output`, comme un outil qui aurait réussi.
for tool in gpg curl; do
  stub "$tool" <<'SH'
#!/bin/sh
echo "$(basename "$0") $*" >>"$STUBS/calls"
while [ $# -gt 0 ]; do
  if [ "$1" = --output ]; then : >"$2"; fi
  shift
done
[ "$(basename "$0")" != curl ] || printf 200
SH
done
HEARTBEAT=http://surveillance.invalid/vie
# Un tour de boucle devant les outils factices du moment.
one_loop() {
  rm -f "$STUBS/slept"
  STUBS="$STUBS" PATH="$STUBS/bin:$PATH" TMPDIR="$STUBS/tmp" DATABASE_URL=postgresql://injoignable/base \
    BACKUP_S3_ENDPOINT=http://stockage.invalid BACKUP_S3_BUCKET=backups BACKUP_S3_ACCESS_KEY=cle \
    BACKUP_S3_SECRET_KEY=secret BACKUP_PASSPHRASE='phrase de test' \
    BACKUP_STATE_DIR="$STUBS/state" BACKUP_HEARTBEAT_URL="$HEARTBEAT" \
    sh "$(dirname "$0")/backup.sh" loop 2>&1 || true
}
loop_output="$(one_loop)"
grep -q 'sauvegarde en échec' <<<"$loop_output" || {
  echo "échec du dump non journalisé par la boucle : $loop_output" >&2
  exit 1
}
! grep -q 'sauvegarde envoyée' <<<"$loop_output" || {
  echo "dump en échec annoncé comme envoyé : $loop_output" >&2
  exit 1
}
! grep -q curl "$STUBS/calls" 2>/dev/null || {
  echo "dump en échec envoyé au stockage ou signalé vivant" >&2
  exit 1
}
test ! -e "$STUBS/state/backup-last-success" || { echo "dump en échec daté comme un succès" >&2; exit 1; }
test -s "$STUBS/state/backup-started" || { echo "démarrage de la boucle non daté" >&2; exit 1; }

# Même boucle, dump réussi : la sauvegarde part, le succès est daté, le signal de vie est remis.
stub pg_dump <<'SH'
#!/bin/sh
while [ $# -gt 0 ]; do
  if [ "$1" = --file ]; then echo dump >"$2"; fi
  shift
done
SH
loop_output="$(one_loop)"
grep -q 'sauvegarde envoyée' <<<"$loop_output" || {
  echo "sauvegarde réussie non annoncée : $loop_output" >&2
  exit 1
}
test -s "$STUBS/state/backup-last-success" || { echo "sauvegarde réussie non datée" >&2; exit 1; }
grep -q "^curl .*$HEARTBEAT\$" "$STUBS/calls" || {
  echo "signal de vie non remis après une sauvegarde réussie" >&2
  exit 1
}

docker network create "$NETWORK" >/dev/null
docker run -d --name "$DB" --network "$NETWORK" \
  -e POSTGRES_PASSWORD=it -e POSTGRES_DB=source postgres:18-alpine >/dev/null
docker run -d --name "$S3" --network "$NETWORK" \
  -e MINIO_ROOT_USER=backup-check -e MINIO_ROOT_PASSWORD=backup-check-secret \
  cgr.dev/chainguard/minio:latest server /data >/dev/null

# Client S3 du test : le curl de l'image jugée, signé comme le fait `backup.sh`.
s3() {
  docker run --rm --network "$NETWORK" --entrypoint curl "$IMAGE" \
    --fail --silent --show-error --aws-sigv4 'aws:amz:auto:s3' \
    --user backup-check:backup-check-secret -H 'x-amz-content-sha256: UNSIGNED-PAYLOAD' "$@"
}

for _ in $(seq 1 60); do
  if docker exec "$DB" psql -U postgres -d source -c 'select 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
for _ in $(seq 1 60); do
  if s3 -X PUT "http://$S3:9000/$BUCKET" >/dev/null 2>&1; then break; fi
  sleep 1
done
s3 "http://$S3:9000/$BUCKET?list-type=2" >/dev/null

psql_db() { docker exec -i "$DB" psql -U postgres -v ON_ERROR_STOP=1 -At "$@"; }
psql_db -d source <<'SQL' >/dev/null
create table article (id int primary key, title text not null);
insert into article select n, 'Article témoin ' || n from generate_series(1, 500) as n;
create index article_title on article (title);
-- Tables éphémères de l'application : leur contenu ne doit pas quitter le serveur.
create table sessions (token text primary key);
create table verifications (value text primary key);
create table rate_limits (key text primary key);
insert into sessions values ('jeton-de-session-témoin');
insert into verifications values ('lien-de-connexion-témoin');
insert into rate_limits values ('compteur-témoin');
SQL
psql_db -d postgres -c 'create database restored' -c 'create database refused' \
  -c 'create database undesignated' -c 'create database conflicting' >/dev/null
# Une relation déjà présente sous le nom de l'index fait échouer la restauration en cours de route.
psql_db -d conflicting -c 'create table article_title (id int)' >/dev/null

url_of() { echo "postgresql://postgres:it@$DB:5432/$1"; }

# Variables de `RUN_ENV` posées après les autres : elles les remplacent, le temps d'un cas d'erreur.
RUN_ENV=()
run() {
  local database="$1" passphrase="$2"
  shift 2
  # Mêmes restrictions que le service `backup` de `deploy/compose.yaml`.
  docker run --rm --network "$NETWORK" \
    --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --pids-limit 64 \
    -e DATABASE_URL="$(url_of "$database")" \
    -e BACKUP_S3_ENDPOINT="http://$S3:9000" -e BACKUP_S3_BUCKET="$BUCKET" \
    -e BACKUP_S3_ACCESS_KEY=backup-check -e BACKUP_S3_SECRET_KEY=backup-check-secret \
    -e BACKUP_PASSPHRASE="$passphrase" "${RUN_ENV[@]}" "$IMAGE" "$@"
}

# Un refus du stockage échoue en nommant sa cause : sans elle, un 403 ne dit pas s'il faut corriger
# la clé, les droits du jeton ou le nom du bucket.
refused_with() {
  local expected="$1" output
  shift
  RUN_ENV=("$@")
  if output="$(run source 'phrase de test' once 2>&1)"; then
    echo "sauvegarde acceptée alors qu'elle devait être refusée ($expected)" >&2
    exit 1
  fi
  RUN_ENV=()
  grep -q "$expected" <<<"$output" || {
    echo "cause du refus absente du message ($expected attendu) : $output" >&2
    exit 1
  }
  ! grep -q 'backup-check-secret\|clé-fausse' <<<"$output" || { echo "clé secrète dans le message" >&2; exit 1; }
}
refused_with SignatureDoesNotMatch -e BACKUP_S3_SECRET_KEY=clé-fausse
refused_with NoSuchBucket -e BACKUP_S3_BUCKET=bucket-absent

run source 'phrase de test' once
object="$(s3 "http://$S3:9000/$BUCKET?list-type=2" | sed -n 's/.*<Key>\([^<]*\)<\/Key>.*/\1/p')"
test -n "$object" || { echo "aucun objet dans le bucket" >&2; exit 1; }

# L'objet stocké est chiffré : ni l'en-tête de pg_dump ni une donnée en clair.
s3 "http://$S3:9000/$BUCKET/$object" >/tmp/recetteflix-backup-object
! grep -q 'PGDMP' /tmp/recetteflix-backup-object || { echo "dump stocké en clair" >&2; exit 1; }
! grep -q 'Article témoin' /tmp/recetteflix-backup-object || { echo "donnée en clair dans l'objet" >&2; exit 1; }
rm -f /tmp/recetteflix-backup-object

run source 'phrase de test' restore "$object" "$(url_of restored)"
fingerprint() { psql_db -d "$1" -c "select count(*), md5(string_agg(id || ':' || title, ',' order by id)) from article"; }
test "$(fingerprint source)" = "$(fingerprint restored)" || { echo "contenu restauré différent de la source" >&2; exit 1; }
test "$(psql_db -d restored -c "select count(*) from pg_indexes where indexname = 'article_title'")" = "1" || {
  echo "index non restauré" >&2
  exit 1
}

# Sessions, liens à usage unique et compteurs : la structure revient, pas le contenu. Une sauvegarde
# qui fuit ne rejoue aucune session, et une restauration déconnecte tout le monde.
for ephemeral in sessions verifications rate_limits; do
  test "$(psql_db -d restored -c "select count(*) from $ephemeral")" = "0" || {
    echo "contenu de $ephemeral présent dans la sauvegarde" >&2
    exit 1
  }
done

# Sans base désignée, rien n'est restauré : `DATABASE_URL` est la base de production du conteneur.
if run undesignated 'phrase de test' restore "$object" >/dev/null 2>&1; then
  echo "restauration acceptée sans base désignée" >&2
  exit 1
fi
test "$(psql_db -d undesignated -c "select count(*) from pg_tables where tablename = 'article'")" = "0" || {
  echo "base par défaut modifiée par une restauration sans base désignée" >&2
  exit 1
}

# Une restauration qui échoue en route ne laisse pas une base à moitié remplie.
if run source 'phrase de test' restore "$object" "$(url_of conflicting)" >/dev/null 2>&1; then
  echo "restauration acceptée dans une base en conflit" >&2
  exit 1
fi
test "$(psql_db -d conflicting -c "select count(*) from pg_tables where tablename = 'article'")" = "0" || {
  echo "base laissée à moitié restaurée après un échec" >&2
  exit 1
}

if run source 'mauvaise phrase' restore "$object" "$(url_of refused)" >/dev/null 2>&1; then
  echo "restauration acceptée avec une mauvaise phrase" >&2
  exit 1
fi
test "$(psql_db -d refused -c "select count(*) from pg_tables where tablename = 'article'")" = "0" || {
  echo "base modifiée malgré une mauvaise phrase" >&2
  exit 1
}

# --- Chiffrement par clé publique : le conteneur chiffre, il ne peut pas déchiffrer -------------
# Paire jetable créée par le gpg de l'image ; la clé privée reste dans un fichier hors du conteneur
# de sauvegarde, monté seulement pour la restauration.
ASYM_BUCKET=backups-asym
s3 -X PUT "http://$S3:9000/$ASYM_BUCKET" >/dev/null
psql_db -d postgres -c 'create database asym_restored' -c 'create database asym_refused' >/dev/null
docker run --rm --entrypoint sh "$IMAGE" -c '
  export GNUPGHOME="$(mktemp -d)"
  gpg --batch --quiet --pinentry-mode loopback --passphrase "phrase de la clé" \
    --quick-generate-key "Sauvegardes RecetteFlix (essai)" default default never
  gpg --batch --export | base64 | tr -d "\n"
  echo
  gpg --batch --pinentry-mode loopback --passphrase "phrase de la clé" --armor --export-secret-keys
' >"$STUBS/keys"
public_key="$(head -n 1 "$STUBS/keys")"
tail -n +2 "$STUBS/keys" >"$STUBS/private.asc"
chmod 644 "$STUBS/private.asc"
test -n "$public_key" || { echo "clé publique d'essai vide" >&2; exit 1; }

# Ni phrase ni clé publique : le conteneur refuse de démarrer plutôt que d'envoyer un dump en clair.
if run source '' once >/dev/null 2>&1; then
  echo "sauvegarde acceptée sans phrase ni clé publique" >&2
  exit 1
fi

# Avec la seule clé publique : sauvegarde envoyée, chiffrée.
RUN_ENV=(-e "BACKUP_PUBLIC_KEY=$public_key" -e "BACKUP_S3_BUCKET=$ASYM_BUCKET")
run source '' once
asym_object="$(s3 "http://$S3:9000/$ASYM_BUCKET?list-type=2" | sed -n 's/.*<Key>\([^<]*\)<\/Key>.*/\1/p')"
test -n "$asym_object" || { echo "aucun objet chiffré par clé publique dans le bucket" >&2; exit 1; }
s3 "http://$S3:9000/$ASYM_BUCKET/$asym_object" >/tmp/recetteflix-backup-object
! grep -q 'PGDMP\|Article témoin' /tmp/recetteflix-backup-object || { echo "dump stocké en clair" >&2; exit 1; }
rm -f /tmp/recetteflix-backup-object

# Ce que détient le conteneur de sauvegarde (clé publique, voire l'ancienne phrase) ne déchiffre rien.
for passphrase in '' 'phrase de test'; do
  if run source "$passphrase" restore "$asym_object" "$(url_of asym_refused)" >/dev/null 2>&1; then
    echo "objet chiffré par clé publique déchiffré sans la clé privée" >&2
    exit 1
  fi
done
test "$(psql_db -d asym_refused -c "select count(*) from pg_tables where tablename = 'article'")" = "0" || {
  echo "base modifiée sans la clé privée" >&2
  exit 1
}

# La clé privée est protégée par sa propre phrase : le fichier seul, volé, ne déchiffre rien.
RUN_ENV=(-e "BACKUP_S3_BUCKET=$ASYM_BUCKET" -e BACKUP_PRIVATE_KEY_FILE=/cle/private.asc
  -v "$STUBS/private.asc:/cle/private.asc:ro")
for passphrase in '' 'mauvaise phrase'; do
  if run source "$passphrase" restore "$asym_object" "$(url_of asym_refused)" >/dev/null 2>&1; then
    echo "clé privée utilisée sans sa phrase" >&2
    exit 1
  fi
done
test "$(psql_db -d asym_refused -c "select count(*) from pg_tables where tablename = 'article'")" = "0" || {
  echo "base modifiée sans la phrase de la clé privée" >&2
  exit 1
}

# Avec la clé privée, apportée pour l'occasion, et sa phrase : restauration identique.
run source 'phrase de la clé' restore "$asym_object" "$(url_of asym_restored)"
RUN_ENV=()
test "$(fingerprint source)" = "$(fingerprint asym_restored)" || {
  echo "contenu restauré par clé privée différent de la source" >&2
  exit 1
}

# --- Sonde du service `backup`, telle que le compose la décrit, dans la boucle réelle ------------
ENV_FILE="$STUBS/env"
sed -E 's/^([A-Z0-9_]+)=$/\1=valeur/' "$DEPLOY/env.production.example" >"$ENV_FILE"
# `config` garde l'échappement `$$` du compose : Docker le réduit à `$` au lancement, ici aussi.
probe="$(docker compose --env-file "$ENV_FILE" -f "$DEPLOY/compose.yaml" config --format json |
  jq -er '.services.backup.healthcheck.test | select(.[0] == "CMD-SHELL") | .[1] | gsub("\\$\\$"; "$")')" || {
  echo "le service backup n'a pas de sonde CMD-SHELL" >&2
  exit 1
}
docker run -d --name "$LOOP" --network "$NETWORK" \
  --cap-drop ALL --security-opt no-new-privileges:true --memory 512m --pids-limit 64 \
  -e DATABASE_URL="$(url_of source)" \
  -e BACKUP_S3_ENDPOINT="http://$S3:9000" -e BACKUP_S3_BUCKET="$BUCKET" \
  -e BACKUP_S3_ACCESS_KEY=backup-check -e BACKUP_S3_SECRET_KEY=backup-check-secret \
  -e BACKUP_PASSPHRASE='phrase de test' "$IMAGE" loop >/dev/null
healthy() { docker exec "$LOOP" sh -c "$probe" >/dev/null 2>&1; }
stamp() { docker exec "$LOOP" sh -c "echo \$(( \$(date +%s) - $2 )) > /tmp/$1"; }
started=0
for _ in $(seq 1 30); do
  if docker exec "$LOOP" test -s /tmp/backup-started; then started=1; break; fi
  sleep 1
done
test "$started" = 1 || { docker logs "$LOOP" >&2; echo "la boucle de sauvegarde ne démarre pas" >&2; exit 1; }
healthy || { echo "sonde rouge juste après le démarrage, avant la première sauvegarde due" >&2; exit 1; }
stamp backup-started 90001
! healthy || { echo "sonde verte sans aucune sauvegarde plus de 25 h après le démarrage" >&2; exit 1; }
stamp backup-last-success 60
healthy || { echo "sonde rouge après une sauvegarde réussie" >&2; exit 1; }
stamp backup-started 0
stamp backup-last-success 90001
! healthy || { echo "sonde verte alors que le dernier succès date de plus de 25 h" >&2; exit 1; }

echo "Image $IMAGE : dump en échec non envoyé, succès daté et signalé, sonde rouge sans succès depuis 25 h, sauvegarde chiffrée sans données éphémères, restauration identique et atomique, refus d'une mauvaise phrase ou d'une base non désignée, chiffrement par clé publique indéchiffrable sans la clé privée vérifiés."
