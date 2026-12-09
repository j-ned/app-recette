#!/usr/bin/env bash
# Cherche dans chaque image les vulnérabilités critiques qui ont un correctif publié : celles qu'une
# mise à jour de l'image de base ou d'une dépendance suffit à fermer. Une faille sans correctif ne
# bloque pas, on ne peut rien y faire. Le scanner lit une archive de l'image, montée en lecture
# seule : il n'a pas accès au démon Docker.
#   .github/scripts/scan-image.sh <image> [<image>…]
# Sortie : 0 aucune faille bloquante, 1 au moins une, 2 scan impossible (usage, base de
# vulnérabilités injoignable) : un scan qui n'a pas eu lieu ne vaut pas une image saine.
set -euo pipefail

test $# -gt 0 || { echo "usage: $0 <image> [<image>…]" >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCANNER="recetteflix-scan:$$"
# Code de sortie propre aux failles trouvées, distinct des erreurs du scanner lui-même.
FOUND=10
WORK="$(mktemp -d)"

cleanup() {
  docker image rm -f "$SCANNER" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT

docker build --quiet --tag "$SCANNER" "$HERE/../scan" >/dev/null
# Lisible par le scanner, qui tourne sans aucune capacité.
chmod 755 "$WORK"

vulnerable=0
for image in "$@"; do
  docker save "$image" --output "$WORK/image.tar" || {
    echo "$image : scan impossible, image absente du démon Docker." >&2
    exit 2
  }
  chmod 644 "$WORK/image.tar"
  status=0
  docker run --rm --cap-drop ALL --security-opt no-new-privileges:true \
    --volume "$WORK:/scan:ro" "$SCANNER" image --input /scan/image.tar \
    --scanners vuln --severity CRITICAL --ignore-unfixed --no-progress \
    --exit-code "$FOUND" || status=$?
  rm -f "$WORK/image.tar"
  case "$status" in
    0) echo "$image : aucune vulnérabilité critique corrigible." ;;
    "$FOUND")
      echo "$image : vulnérabilité critique corrigible, voir le tableau ci-dessus." >&2
      vulnerable=1
      ;;
    *)
      echo "$image : scan impossible (code $status)." >&2
      exit 2
      ;;
  esac
done
exit "$vulnerable"
