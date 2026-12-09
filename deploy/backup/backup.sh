#!/bin/sh
# Sauvegarde de la base de RecetteFlix vers un bucket S3 (Cloudflare R2), hors du serveur.
#   backup.sh loop                    (défaut) une sauvegarde par jour à BACKUP_HOUR_UTC (3 h UTC)
#   backup.sh once                    une sauvegarde tout de suite
#   backup.sh restore <objet> <url>   télécharge, déchiffre et restaure l'objet dans la base désignée
#                                     par <url>, qui doit exister et être vide ; sans <url>, rien n'est
#                                     restauré : DATABASE_URL est la base en service
# Dump au format personnalisé de pg_dump, chiffré par gpg avant de quitter le conteneur :
#   - pour la clé publique BACKUP_PUBLIC_KEY (export gpg en base64, une ligne) quand elle est fournie :
#     le serveur chiffre sans pouvoir déchiffrer, la clé privée n'y est jamais ;
#   - sinon par la phrase BACKUP_PASSPHRASE (AES-256), qui déchiffre aussi.
# La restauration lit la clé privée dans le fichier BACKUP_PRIVATE_KEY_FILE, monté pour l'occasion
# (BACKUP_PASSPHRASE la déverrouille si elle est protégée) ; sans ce fichier, BACKUP_PASSPHRASE
# déchiffre les objets chiffrés par phrase.
# La durée de conservation se règle sur le bucket (règle de cycle de vie).
# En boucle, seule une sauvegarde envoyée date BACKUP_STATE_DIR/backup-last-success (lu par la sonde
# du conteneur) et, si BACKUP_HEARTBEAT_URL est renseignée, remet un signal de vie au service de
# surveillance externe, qui alerte quand il n'en reçoit plus.
# Sessions, liens à usage unique et compteurs de débit sont sauvegardés vides : un dump qui fuit ne
# rejoue aucune session, et une restauration déconnecte tous les comptes.
set -eu

: "${DATABASE_URL:?}"
: "${BACKUP_S3_ENDPOINT:?}" "${BACKUP_S3_BUCKET:?}"
: "${BACKUP_S3_ACCESS_KEY:?}" "${BACKUP_S3_SECRET_KEY:?}"
HOUR="${BACKUP_HOUR_UTC:-3}"
STATE="${BACKUP_STATE_DIR:-/tmp}"
MODE="${1:-loop}"
# Sans de quoi chiffrer (ou déchiffrer), rien ne démarre : aucun dump ne part en clair.
if [ "$MODE" = restore ]; then
  [ -n "${BACKUP_PRIVATE_KEY_FILE:-}" ] ||
    : "${BACKUP_PASSPHRASE:?BACKUP_PRIVATE_KEY_FILE ou BACKUP_PASSPHRASE requis}"
else
  [ -n "${BACKUP_PUBLIC_KEY:-}" ] ||
    : "${BACKUP_PASSPHRASE:?BACKUP_PUBLIC_KEY ou BACKUP_PASSPHRASE requis}"
fi

WORK="$(mktemp -d)"
# gpg-agent retire ses sockets en s'arrêtant : il est arrêté avant d'effacer le dossier, sinon `rm`
# voit disparaître un fichier qu'il allait supprimer, échoue, et fait échouer une sauvegarde réussie.
# Le code de sortie reste celui du travail, pas celui du nettoyage.
cleanup() {
  status=$?
  gpgconf --kill gpg-agent 2>/dev/null || true
  rm -rf "$WORK" 2>/dev/null || true
  exit "$status"
}
trap cleanup EXIT
# État de gpg dans le dossier de travail : rien ne survit au conteneur.
export GNUPGHOME="$WORK/gnupg"
mkdir -m 700 "$GNUPGHOME"

# Clé publique décodée et lue dès le démarrage : une valeur illisible arrête le conteneur tout de
# suite, pas chaque nuit à l'heure de la sauvegarde.
if [ "$MODE" != restore ] && [ -n "${BACKUP_PUBLIC_KEY:-}" ]; then
  printf '%s' "$BACKUP_PUBLIC_KEY" | base64 -d >"$WORK/public.key"
  gpg --batch --quiet --show-keys "$WORK/public.key" >/dev/null
fi

# Phrase lue sur un descripteur : elle n'apparaît ni dans la ligne de commande ni dans un fichier.
encrypt() {
  if [ -n "${BACKUP_PUBLIC_KEY:-}" ]; then
    # `--trust-model always` : la clé vient de la configuration, pas d'un trousseau à certifier.
    gpg --batch --quiet --encrypt --trust-model always --recipient-file "$WORK/public.key" \
      --output "$2" "$1"
    return
  fi
  gpg --batch --quiet --symmetric --cipher-algo AES256 --pinentry-mode loopback \
    --passphrase-fd 3 --output "$2" "$1" 3<<EOF
$BACKUP_PASSPHRASE
EOF
}

decrypt() {
  if [ -n "${BACKUP_PRIVATE_KEY_FILE:-}" ]; then
    gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 \
      --import "$BACKUP_PRIVATE_KEY_FILE" 3<<EOF
${BACKUP_PASSPHRASE:-}
EOF
  fi
  gpg --batch --quiet --decrypt --pinentry-mode loopback \
    --passphrase-fd 3 --output "$2" "$1" 3<<EOF
${BACKUP_PASSPHRASE:-}
EOF
}

# Requête S3 signée (AWS v4) par curl : `s3 <fichier de réponse> <arguments de curl>`. Les clés passent
# par un fichier de configuration lu sur l'entrée standard, pas par la ligne de commande. Un refus du
# stockage échoue en nommant sa cause (`SignatureDoesNotMatch`, `AccessDenied`, `NoSuchBucket`…) : un
# code HTTP seul ne dit pas s'il faut corriger la clé, les droits du jeton ou le nom du bucket.
s3() {
  response="$1"
  shift
  status="$(curl --silent --show-error --retry 3 --aws-sigv4 'aws:amz:auto:s3' \
    -H 'x-amz-content-sha256: UNSIGNED-PAYLOAD' --config - \
    --output "$WORK/s3-response" --write-out '%{http_code}' "$@" <<EOF
user = "$BACKUP_S3_ACCESS_KEY:$BACKUP_S3_SECRET_KEY"
EOF
  )" || return 1
  case "$status" in
    2*)
      mv "$WORK/s3-response" "$response"
      return 0
      ;;
  esac
  cause="$(grep -oE '<(Code|Message)>[^<]*' "$WORK/s3-response" | sed 's/<[^>]*>//' | tr '\n' ' ' || true)"
  echo "$(date -u +%FT%TZ) stockage S3 : requête refusée ($status) ${cause:-sans détail}" >&2
  rm -f "$WORK/s3-response"
  return 1
}

# Étapes enchaînées par `&&` : appelée à gauche d'un `||` (mode loop), la fonction s'exécute sans
# `set -e`, et un dump en échec serait sinon chiffré, envoyé et annoncé comme réussi.
backup_once() {
  name="recetteflix-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
  outcome=0
  pg_dump --format=custom --no-owner --no-privileges \
    --exclude-table-data=sessions --exclude-table-data=verifications \
    --exclude-table-data=rate_limits --file "$WORK/dump" --dbname "$DATABASE_URL" &&
    encrypt "$WORK/dump" "$WORK/$name" &&
    s3 "$WORK/upload-response" --upload-file "$WORK/$name" "$BACKUP_S3_ENDPOINT/$BACKUP_S3_BUCKET/$name" &&
    echo "$(date -u +%FT%TZ) sauvegarde envoyée : $name ($(wc -c <"$WORK/$name") octets)" ||
    outcome=$?
  rm -f "$WORK/dump" "$WORK/$name" "$WORK/upload-response"
  return "$outcome"
}

restore() {
  object="${1:?usage: backup.sh restore <objet> <url de la base vide>}"
  target="${2:?usage: backup.sh restore <objet> <url de la base vide>}"
  s3 "$WORK/restore.gpg" "$BACKUP_S3_ENDPOINT/$BACKUP_S3_BUCKET/$object"
  decrypt "$WORK/restore.gpg" "$WORK/restore.dump"
  # Une seule transaction : un échec en route laisse la base cible telle qu'elle était.
  pg_restore --no-owner --no-privileges --exit-on-error --single-transaction \
    --dbname "$target" "$WORK/restore.dump"
  echo "$(date -u +%FT%TZ) restauration terminée : $object"
}

seconds_until_next_run() {
  now="$(date -u +%s)"
  wait=$(( (HOUR * 3600 - now % 86400 + 86400) % 86400 ))
  [ "$wait" -gt 0 ] || wait=86400
  echo "$wait"
}

# Un signal de vie non remis ne fait pas échouer une sauvegarde envoyée : il est journalisé, et son
# absence alerte côté surveillance.
record_success() {
  date -u +%s >"$STATE/backup-last-success"
  [ -n "${BACKUP_HEARTBEAT_URL:-}" ] || return 0
  curl --silent --show-error --fail --max-time 10 --retry 2 --output /dev/null \
    "$BACKUP_HEARTBEAT_URL" >/dev/null ||
    echo "$(date -u +%FT%TZ) signal de vie non remis" >&2
}

case "$MODE" in
  once) backup_once ;;
  restore) restore "${2:-}" "${3:-}" ;;
  loop)
    # Avant la première sauvegarde due, la sonde compte depuis le démarrage.
    date -u +%s >"$STATE/backup-started"
    while :; do
      sleep "$(seconds_until_next_run)"
      # Un échec est journalisé et la boucle continue : la sauvegarde du lendemain reste due.
      if backup_once; then
        record_success
      else
        echo "$(date -u +%FT%TZ) sauvegarde en échec" >&2
      fi
    done
    ;;
  *)
    echo "usage: $0 loop | once | restore <objet> <url de la base vide>" >&2
    exit 2
    ;;
esac
