#!/usr/bin/env bash
# Valide `deploy/compose.yaml` avant qu'il parte en production : Dokploy lit ce fichier dans le dépôt
# à chaque déploiement, donc un fichier invalide fusionné serait déployé tel quel. Les variables
# viennent du modèle `deploy/env.production.example`, les vides remplies d'une valeur factice : une
# variable obligatoire du compose absente du modèle fait échouer la commande. Vérifie aussi le
# durcissement de chaque service.
#   .github/scripts/compose.check.sh
set -euo pipefail

DEPLOY="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../deploy" && pwd)"
ENV_FILE="$(mktemp)"
trap 'rm -f "$ENV_FILE"' EXIT

sed -E 's/^([A-Z0-9_]+)=$/\1=valeur/' "$DEPLOY/env.production.example" > "$ENV_FILE"

services="$(docker compose --env-file "$ENV_FILE" -f "$DEPLOY/compose.yaml" config --services | sort | paste -sd' ')"
test "$services" = "app backup cron migrate" || { echo "services inattendus : $services" >&2; exit 1; }

# Chaque service tourne sans capacité Linux, sans élévation de privilèges et sous plafonds de
# mémoire, de CPU et de processus : un conteneur compromis ou emballé ne prend pas l'hôte avec lui.
unhardened="$(docker compose --env-file "$ENV_FILE" -f "$DEPLOY/compose.yaml" config --format json | jq -r '
  .services | to_entries[]
  | select(
      (.value.cap_drop != ["ALL"])
      or (((.value.security_opt // []) | index("no-new-privileges:true")) == null)
      or (.value.mem_limit == null) or (.value.cpus == null) or (.value.pids_limit == null)
    )
  | .key' | paste -sd' ')"
test -z "$unhardened" || { echo "services non durcis : $unhardened" >&2; exit 1; }
echo "compose.yaml valide et durci, services : $services"
