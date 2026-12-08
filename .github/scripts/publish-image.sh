#!/usr/bin/env bash
# Pousse une image déjà chargée dans Docker et écrit sur la sortie standard le digest que le registre
# lui a donné (`sha256:…`), rien d'autre. Ce digest désigne exactement l'image vérifiée par la CI :
# c'est lui qui est attesté puis promu, pas une étiquette qu'un autre envoi pourrait déplacer.
#   publish-image.sh <registre/nom:étiquette>
set -euo pipefail

image="${1:?usage: publish-image.sh <registre/nom:étiquette>}"
repository="${image%:*}"

docker push --quiet "$image" >&2

digest="$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image" |
  sed -n "s|^$repository@||p" | head -1)"
[[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || {
  echo "::error::digest introuvable après l'envoi de $image" >&2
  exit 1
}
echo "$digest"
