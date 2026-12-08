#!/usr/bin/env bash
# Éprouve `publish-image.sh` devant un registre jetable : le digest qu'il annonce est celui que le
# registre sert pour l'étiquette poussée, et une image absente échoue au lieu d'annoncer un digest.
# La CI atteste et promeut ce digest : s'il était faux, la provenance porterait sur une autre image.
set -euo pipefail

cd "$(dirname "$0")/../.."
REGISTRY="recetteflix-publish-check-$$"
# Registre de référence de la distribution, épinglé par digest.
REGISTRY_IMAGE='registry:3@sha256:29172d09b5bc18e830ee72cb587f969766f6305b479daacab52575e1bbc27469'

cleanup() {
  docker rm -f "$REGISTRY" >/dev/null 2>&1 || true
  docker image rm -f "${image:-}" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --name "$REGISTRY" -p 127.0.0.1::5000 "$REGISTRY_IMAGE" >/dev/null
port="$(docker port "$REGISTRY" 5000/tcp | sed 's/.*://')"
for _ in $(seq 1 30); do
  curl --silent --fail "http://127.0.0.1:$port/v2/" >/dev/null && break
  sleep 1
done
curl --silent --fail "http://127.0.0.1:$port/v2/" >/dev/null || {
  echo "registre jetable injoignable" >&2
  exit 1
}

# Image minuscule construite sur place : rien à tirer d'un registre public.
image="127.0.0.1:$port/recetteflix-publish-check:sha-essai"
context="$(mktemp -d)"
printf 'essai\n' >"$context/essai"
printf 'FROM scratch\nCOPY essai /essai\n' >"$context/Dockerfile"
docker build -q -t "$image" "$context" >/dev/null
rm -rf "$context"

digest="$(.github/scripts/publish-image.sh "$image")"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  echo "digest annoncé mal formé : $digest" >&2
  exit 1
}

served="$(curl --silent --fail --head \
  -H 'Accept: application/vnd.oci.image.index.v1+json' \
  -H 'Accept: application/vnd.oci.image.manifest.v1+json' \
  -H 'Accept: application/vnd.docker.distribution.manifest.list.v2+json' \
  -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
  "http://127.0.0.1:$port/v2/recetteflix-publish-check/manifests/sha-essai" |
  tr -d '\r' | sed -n 's/^[Dd]ocker-[Cc]ontent-[Dd]igest: *//p')"
test "$digest" = "$served" || {
  echo "digest annoncé ($digest) différent de celui du registre ($served)" >&2
  exit 1
}

# L'image désignée par ce digest est bien celle qui a été construite.
built="$(docker image inspect --format '{{.Id}}' "$image")"
docker image rm -f "$image" >/dev/null
docker pull -q "127.0.0.1:$port/recetteflix-publish-check@$digest" >/dev/null
pulled="$(docker image inspect --format '{{.Id}}' "127.0.0.1:$port/recetteflix-publish-check@$digest")"
docker image rm -f "127.0.0.1:$port/recetteflix-publish-check@$digest" >/dev/null
test "$built" = "$pulled" || {
  echo "l'image tirée par digest ($pulled) n'est pas celle construite ($built)" >&2
  exit 1
}

if absent="$(.github/scripts/publish-image.sh "127.0.0.1:$port/recetteflix-publish-check:absente" 2>/dev/null)"; then
  echo "image absente publiée, digest annoncé : $absent" >&2
  exit 1
fi

echo "publish-image.sh : digest annoncé identique à celui du registre, image absente refusée."
