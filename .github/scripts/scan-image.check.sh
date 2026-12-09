#!/usr/bin/env bash
# Éprouve `scan-image.sh` : une image connue pour porter une vulnérabilité critique corrigée depuis
# est refusée, une image vide passe, une image absente est un scan impossible. Sans ce contrôle, un
# scanner mal réglé (mauvaise option, base vide) laisserait tout passer sans que rien ne le montre.
set -euo pipefail

cd "$(dirname "$0")/../.."
# Alpine 3.10.0 (2019) : sa bibliothèque C porte CVE-2019-14697, critique, corrigée par la 3.10.2.
VULNERABLE='alpine:3.10.0@sha256:ca1c944a4f8486a153024d9965aafbe24f5723c1d5c02f4964c045a16d19dc54'
EMPTY="recetteflix-scan-check:$$"
CONTEXT="$(mktemp -d)"

cleanup() {
  docker image rm -f "$EMPTY" >/dev/null 2>&1 || true
  rm -rf "$CONTEXT"
}
trap cleanup EXIT

outcome() {
  local status=0
  .github/scripts/scan-image.sh "$@" >/dev/null 2>&1 || status=$?
  echo "$status"
}

docker pull --quiet "$VULNERABLE" >/dev/null
test "$(outcome "$VULNERABLE")" = 1 || {
  echo "image vulnérable acceptée par le scan" >&2
  exit 1
}

# Image sans système ni dépendance, construite sur place : rien à y trouver.
echo 'témoin' >"$CONTEXT/temoin"
printf 'FROM scratch\nCOPY temoin /temoin\n' >"$CONTEXT/Dockerfile"
docker build --quiet --tag "$EMPTY" "$CONTEXT" >/dev/null
test "$(outcome "$EMPTY")" = 0 || {
  echo "image vide refusée par le scan" >&2
  exit 1
}

# Une image saine suivie d'une image vulnérable : le verdict est celui de la pire.
test "$(outcome "$EMPTY" "$VULNERABLE")" = 1 || {
  echo "image vulnérable acceptée derrière une image saine" >&2
  exit 1
}

test "$(outcome recetteflix-scan-check:absente)" = 2 || {
  echo "image absente non signalée comme un scan impossible" >&2
  exit 1
}

echo "Scan des images vérifié : image vulnérable refusée, image vide acceptée, image absente signalée."
