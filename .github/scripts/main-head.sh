#!/usr/bin/env bash
# Dit si le SHA d'un run est encore la tête de `main` : seul ce run peut promouvoir `latest` et
# déclencher Dokploy. Un run relancé après une fusion plus récente remettrait sinon une version
# plus ancienne en production (incident du 2026-12-11, #102 relancée après #103).
#   .github/scripts/main-head.sh <sha du run>
# Écrit `current=true|false` dans $GITHUB_OUTPUT ; échoue si la tête de main est illisible.
set -euo pipefail

RUN_SHA="${1:-}"
REMOTE="${MAIN_REMOTE:-origin}"
: "${GITHUB_OUTPUT:?}"

if [[ ! "$RUN_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::SHA de run invalide : « $RUN_SHA »" >&2
  exit 1
fi

HEAD_SHA="$(git ls-remote --exit-code "$REMOTE" refs/heads/main | cut -f1)"
if [[ ! "$HEAD_SHA" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::Tête de main illisible sur $REMOTE" >&2
  exit 1
fi

if [ "$RUN_SHA" = "$HEAD_SHA" ]; then
  echo "current=true" >>"$GITHUB_OUTPUT"
  echo "Ce run ($RUN_SHA) est la tête de main : il peut déployer."
else
  echo "current=false" >>"$GITHUB_OUTPUT"
  echo "::notice::Run dépassé : main est en $HEAD_SHA, ce run porte $RUN_SHA. La fusion la plus récente publie et déploie ; ni promotion de latest ni déploiement ici."
fi
